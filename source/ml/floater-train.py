"""Trains the model behind the ML Floater example on the floaters that floater-data.js solved, and writes it to ../src/ml-floater.json (ml-floater-normal.json for those of the Normal mesh).
   python3 floater-train.py            needs NumPy and nothing else
   python3 floater-train.py --steps 5000 --hidden 96 --layers 2 --shapes 60 --seed 1

What it learns. A floater obeys K u = f. With p = (n, hw, D, t1, t2, t3, E) (stiffeners across a pontoon, the height of their webs, the diameter of the outer
columns, the plates of the columns and bulkheads, of the pontoons, and of the ring and web frames, and Young's modulus) the change of shape, times E, is
   E u = (1 - w) A(p) + w B(p) + P C(p),   w = (d - 7.5 m) / 27 m
for a draft d and a level push P on the centre column: A is the floater at the least draft, 7.5 m, and B at the largest, 34.5 m. The draft and the push are therefore
exact and are not learned, nor is how the floater drifts, sinks and tilts as a rigid body: the app works that out from the balance of the loads and the springs.
   A = sum a_k(p) S_k,   B = sum b_k(p) S_k,   C = sum c_k(p) T_k         S, T: shapes of the floater, the first of them the mean of all
The shapes are the principal ones of the solved floaters (proper orthogonal decomposition), measured by how much they strain the plates and not only by how far they
move, because the stresses follow from the strain. The amounts are m(x) (W4 s(W3 s(W2 s(W1 x))) + Q q(x)):
   x: the seven values, brought to about -1 to 1, and which of the 13 counts of stiffeners it is;   s: x / (1 + e^-x)
   q: 1, x, and the squares and products of the seven;   m: how much the whole answer grows, e to a square polynomial of the seven, fitted first.
What is made small is the error's strain as a share of that floater's own, squared, the same for A, B and C."""
import argparse, base64, json, os, time
import numpy as np

here = os.path.dirname(os.path.abspath(__file__)); out = os.environ.get('FLOATERS', os.path.join(here, 'out'))      # where floater-data.js wrote


def inputs(P):
    """The seven values, each brought to about -1 to 1 by a rule the app repeats, and the count of stiffeners as one of 13."""
    n, hw, D, t1, t2, t3, E = P.T
    z = np.stack([n / 6 - 2.5, (hw - 310) / 110, (D - 12.5) / 2.5, np.log(t1 / 0.0316) / 0.46, np.log(t2 / 0.0285) / 0.46, np.log(t3 / 0.0205) / 0.535, (200e9 / E - 1.88) / 0.98], 1)
    return np.concatenate([z, np.eye(13)[(n - 9).astype(int)] - 1 / 13], 1)


EVEN = 0.036      # what makes the movements of an average floater as large as its strains


def pairs(z): i, j = np.triu_indices(7); return z[:, i] * z[:, j]


def strain(mesh, move):
    """What measures a shape: for every side of the plates' elements how much it gets longer or shears (the movement of one end against the other, less what the
    turn of the two carries it along), and how much it bends (half the plate's thickness times the change of turn), each over the length of the side.
    Beside them stand the movements of the nodes, times a number that gives them the weight that move asks for: 1 counts them about as much as the strains."""
    X = np.array(mesh['X']).reshape(-1, 3); c = np.array(mesh['conn']).reshape(-1, 4); of = np.array(mesh['of']); turn = np.array(mesh['turn'])
    e = np.concatenate([c[:, [k, (k + 1) % 4]] for k in range(4)] + [c[:, [0, 2]], c[:, [1, 3]]]); e = np.unique(np.sort(e[e[:, 0] != e[:, 1]], 1), axis=0)
    e = e[(turn[e] == 0).any(1)]                                                       # those of one third, with the seams
    C, S = np.array([1, -.5, -.5]), np.array([0, np.sqrt(3) / 2, -np.sqrt(3) / 2]); L = np.linalg.norm(X[e[:, 1]] - X[e[:, 0]], axis=1); d = X[e[:, 1]] - X[e[:, 0]]

    def at(Y, n):                                                                      # movement and turn at node n (of the whole) from those of the third
        v = Y[:, of[n]]; k = turn[n]; o = v.copy()
        for q in (0, 3): o[:, :, q] = C[k] * v[:, :, q] - S[k] * v[:, :, q + 1]; o[:, :, q + 1] = S[k] * v[:, :, q] + C[k] * v[:, :, q + 1]
        return o

    def of_shape(Y):
        a, b = at(Y, e[:, 0]), at(Y, e[:, 1]); m = (a[:, :, 3:] + b[:, :, 3:]) / 2; g = b[:, :, :3] - a[:, :, :3] - np.cross(m, d[None]); w = 0.015 * (b[:, :, 3:] - a[:, :, 3:])
        return np.hstack([(np.concatenate([g, w], 2) / np.sqrt(L)[None, :, None]).reshape(len(Y), -1), move * EVEN * Y[:, :, :3].reshape(len(Y), -1)])
    return of_shape


def principal(F, M, w, k):
    """The first k principal shapes of the fields F (rows), measured by M (rows, the same fields as strains), each field weighted by w. Gives the shapes
    (the first is the mean), and the mean and the shapes as strains. Works through the columns in blocks, because M is large."""
    n = len(F); G = np.zeros((n, n)); blocks = lambda A: [slice(i, i + 20000) for i in range(0, A.shape[1], 20000)]; mid = lambda A: (A.T.astype(np.float64) @ w[:, 0]) / w.sum(); mu = np.concatenate([mid(F[:, b]) for b in blocks(F)]); mm = np.concatenate([mid(M[:, b]) for b in blocks(M)])
    for b in blocks(M): E = (M[:, b].astype(np.float64) - mm[b]) * w; G += E @ E.T
    l, V = np.linalg.eigh(G); l, V = l[::-1][:k], V[:, ::-1][:, :k]; back = lambda A, m: np.hstack([(V / np.sqrt(l)).T @ ((A[:, b].astype(np.float64) - m[b]) * w) for b in blocks(A)])
    return np.vstack([mu, back(F, mu)]), (mm, back(M, mm))                              # as strains the shapes are at right angles to each other


def b64(z, kind): return base64.b64encode(np.asarray(z).astype(kind).tobytes()).decode()


def tree(mesh):
    """For each node of the third a node beside it that comes earlier in the list (-1: none), and how far apart the two are (m, in whole mm)."""
    X = np.array(mesh['X']).reshape(-1, 3); c = np.array(mesh['conn']).reshape(-1, 4); of = np.array(mesh['of']); turn = np.array(mesh['turn']); n = of.max() + 1; pos = np.zeros((n, 3)); pos[of[turn == 0]] = X[turn == 0]
    near = [set() for _ in range(n)]
    for q in c:
        r = [of[v] for v in dict.fromkeys(q) if turn[v] == 0]
        for a in r: near[a].update(b for b in r if b != a)
    up = np.array([min((b for b in near[a] if b < a), key=lambda b: np.linalg.norm(pos[a] - pos[b]), default=-1) for a in range(n)]); d = np.where(up[:, None] >= 0, pos - pos[up], 0); return up, np.round(d * 1000) / 1000


def pack(z, step, up, dx):
    """One shape. Each node is written as what is left when the node before it carries it along as a rigid body, in steps that keep every movement within half a step and
    every turn within ten. Most of these are small, so they are written in halves of a byte: -7 to 7 as they are; else 8 and two halves, for -127 to 127; else 8, 0, 8
    and six halves. The low half of a byte comes first."""
    z = z.reshape(-1, 6); u = np.zeros_like(z); f = np.array([step] * 3 + [20 * step] * 3); out = []
    for n in range(len(z)):
        p = up[n]; q = np.zeros(6) if p < 0 else np.concatenate([u[p, :3] + np.cross(u[p, 3:], dx[n]), u[p, 3:]]); k = np.round((z[n] - q) / f); u[n] = q + k * f
        for v in k.astype(int).tolist():
            if -8 < v < 8: out.append(v & 15)
            elif -128 < v < 128: out += [8, v & 15, v >> 4 & 15]
            else: out += [8, 0, 8] + [v >> 4 * h & 15 for h in range(6)]
    b = np.array(out + [0] * (len(out) % 2), np.uint8); return dict(step=float('%.9g' % step), data=base64.b64encode((b[::2] | b[1::2] << 4).tobytes()).decode())


def reduce(o):
    """From the solved floaters to what is learned: the shapes S and T, how much of each every floater holds, and how large its strains are."""
    info = json.load(open(os.path.join(out, 'floaters.json'))); m = info['third']; mesh = json.load(open(os.path.join(out, 'floater-mesh.json'))); t0 = time.time(); P, part, at = [], [], []
    for w in range(info['shards']):
        p = np.array(json.load(open(os.path.join(out, 'floaters.%d.json' % w)))); P.append(p); part.append(np.memmap(os.path.join(out, 'floaters.%d.f32' % w), np.float32, 'r', shape=(len(p), 4, m, 6))); at += [(w, i) for i in range(len(p))]
    P = np.concatenate(P); q = np.argsort(P[:, 0]); P, at = P[q, 1:], [at[i] for i in q]; N = len(P); Y = lambda i, c: np.stack([part[at[j][0]][at[j][1], c] for j in i])      # read from the disk when it is asked for
    test = np.arange(N) % round(1 / o.keep) == 0; tr, te = np.where(~test)[0], np.where(test)[0]; of = strain(mesh, o.move)
    # the four cases of floater-data.js: weight and water at 20 m, a metre of draft more, a push along x, a push along y
    field = dict(A=lambda i: Y(i, 0) - 12.5 * Y(i, 1), B=lambda i: Y(i, 0) + 14.5 * Y(i, 1)); flat = lambda Y: Y.reshape(len(Y), -1).astype(np.float64); size = lambda M: np.linalg.norm(M, axis=1, keepdims=True)
    bend = lambda i, k: np.hstack([of(Y(i, c)) for c in (2, 3)]).astype(np.float64) if k == 'C' else of(field[k](i)).astype(np.float64)
    i = tr[np.unique(np.linspace(0, len(tr) - 1, min(o.fields, len(tr))).astype(int))]; many = lambda ks: np.vstack([bend(c, k).astype(np.float32) for k in ks for c in np.array_split(i, max(1, len(i) // 50))])        # the shapes come from some of the floaters, picked evenly from the list, and more of them change little; A and B share theirs
    M = many('AB'); S, KS = principal(np.vstack([flat(field['A'](i)), flat(field['B'](i))]), M, np.repeat([o.shallow, 1], len(i))[:, None] / size(M), o.most); del M; M = many('C'); T, KT = principal(flat(Y(i, slice(2, 4))), M, 1 / size(M), o.most // 4); del M
    d = dict(P=P, tr=tr, te=te, corners=np.int64(info.get('corners', 0)), S=S, T=T, mS=KS[0], KS=KS[1], mT=KT[0], KT=KT[1]); got = {a + k: [] for a in 'asl' for k in 'ABC'}
    for i in np.array_split(np.arange(N), max(1, N // 50)):
        for k, K in (('A', KS), ('B', KS), ('C', KT)):
            M = bend(i, k); E = M - K[0]; a = E @ K[1].T; got['a' + k].append(np.hstack([np.ones((len(i), 1)), a])); got['l' + k].append((E * E).sum(1, keepdims=True) - np.cumsum(a * a, 1))       # l: what the first 1, 2, 3 ... shapes leave out
            got['s' + k].append(size(M))
    d.update({k: np.concatenate(v) for k, v in got.items()}); d['info'] = json.dumps(info); np.savez(os.path.join(out, 'floater-amounts.npz'), **d); print('%d floaters, %d kept apart; shapes in %.0f s' % (N, len(te), time.time() - t0), flush=True); return d


SMOOTH = dict(silu=lambda z: (lambda g: (z * g, g + z * g * (1 - g)))(1 / (1 + np.exp(-z))), tanh=lambda z: (lambda y: (y, 1 - y * y))(np.tanh(z)), relu=lambda z: (np.maximum(z, 0), (z > 0) * 1.0))


def cubes(x): return np.stack([x[:, i] * x[:, j] * x[:, k] for i in range(7) for j in range(i, 7) for k in range(j, 7)], 1)


def train(d, o, talk=print):
    """The network, trained on the amounts of the shapes. Gives its numbers and its errors on the floaters kept apart. skip: from the second hidden layer on, each layer adds to what goes in."""
    P, tr, te = d['P'], d['tr'], d['te']; N = len(P); tr = tr[np.random.default_rng(0).permutation(len(tr))[:o.use]] if o.use else tr; nS, nT = o.shapes + 1, o.pushes + 1; cut = (nS, nS, nT); a_, s_ = [d['a' + k][:, :n] for k, n in zip('ABC', cut)], [d['s' + k] for k in 'ABC']; rng = np.random.default_rng(o.seed)
    x = inputs(P); one = np.ones((N, 1)); lin = np.hstack([one, x[:, :7], pairs(x)]); side = dict(square=lambda: np.hstack([one, x, pairs(x)]), straight=lambda: np.hstack([one, x]), cubic=lambda: np.hstack([one, x, pairs(x), cubes(x)]), none=lambda: one)[o.side]()
    grow = [np.linalg.lstsq(lin[tr], np.log(s[tr, 0] / s[tr, 0].mean()), rcond=None)[0] for s in s_]; g_ = [np.exp(lin @ l)[:, None] for l in grow]
    R = np.hstack([a / g for a, g in zip(a_, g_)]); wt = np.hstack([np.repeat(g / s, n, 1) for g, s, n in zip(g_, s_, cut)])                 # an error counts by its share of that floater's own answer
    def half(mean, K): Z = np.vstack([mean, K]); return np.linalg.cholesky(Z @ Z.T)                                                            # amounts to strains: the mean is not at right angles to the rest
    HS, HT = half(d['mS'], d['KS'][:nS-1]), half(d['mT'], d['KT'][:nT-1]); H = np.zeros((R.shape[1],) * 2); H[:nS, :nS] = HS; H[nS:2*nS, nS:2*nS] = HS; H[2*nS:, 2*nS:] = HT
    R0, sd = R[tr].mean(0), R[tr].std(0) + 1e-12; W0 = np.linalg.solve(side[tr].T @ side[tr] + 1e-3 * np.eye(side.shape[1]), side[tr].T @ ((R[tr] - R0) / sd))       # the side path first, by least squares; training goes on from it
    wd = [x.shape[1]] + [o.hidden] * o.layers + [R.shape[1]]; L = len(wd) - 1; W = [rng.standard_normal((a, b)) * np.sqrt((2 if i < L - 1 else .02) / a) for i, (a, b) in enumerate(zip(wd, wd[1:]))]; b = [np.zeros(w) for w in wd[1:-1]]
    one32 = lambda z: np.asarray(z, np.float32); x, side, sd, R0, R, wt, H = [one32(z) for z in (x, side, sd, R0, R, wt, H)]; W, b, W0 = [one32(z) for z in W], [one32(z) for z in b], one32(W0)
    par = W + b + [W0]; m1, m2 = [np.zeros_like(v) for v in par], [np.zeros_like(v) for v in par]; f = SMOOTH[o.smooth]
    def net(i):
        y = x[i]; ys, ds = [y], []
        for k in range(L - 1): h, g = f(y @ W[k] + b[k]); y = y + h if o.skip and k else h; ys.append(y); ds.append(g)
        return y @ W[-1] + side[i] @ W0, ys, ds
    left = [np.sqrt(np.maximum(d['l' + k][:, n - 2], 0))[:, None] / s for k, n, s in zip('ABC', cut, s_)]
    def errs(i):
        E = ((net(i)[0] * sd + R0 - R[i]) * wt[i]) @ H; return [100 * np.sqrt((E[:, a:c]**2).sum(1) + l[i, 0]**2) for (a, c), l in zip(((0, nS), (nS, 2*nS), (2*nS, None)), left)]
    three = lambda e: [float(np.median(e)), float(np.quantile(e, .95)), float(e.max())]; words = lambda i: ' | '.join('%s %.3f %.3f %.2f' % (k, *three(e)) for k, e in zip(('7.5 m', '34.5 m', 'push'), errs(i)))
    talk('error in the strains, % of the floater\'s own (middle, 95 of 100, worst)\n  shapes alone       ' + ' | '.join('%s %.3f %.3f %.2f' % (k, *three(100 * l[te, 0])) for k, l in zip(('7.5 m', '34.5 m', 'push'), left)) + '\n  side path alone    ' + words(te)); t1 = time.time()
    for k in range(1, o.steps + 1):
        j = tr[rng.integers(0, len(tr), o.batch)]; h, ys, ds = net(j); E = ((h * sd + R0 - R[j]) * wt[j]) @ H; D = 2 / o.batch * (E @ H.T) * wt[j] * sd; gW, gb = [None] * L, [None] * (L - 1); gW[-1] = ys[-1].T @ D; e = D @ W[-1].T
        for i in range(L - 2, -1, -1): v = e * ds[i]; gW[i] = ys[i].T @ v; gb[i] = v.sum(0); e = e + v @ W[i].T if o.skip and i else v @ W[i].T
        rate = float(o.rate * min(1, k / 300) * .5 * (1 + np.cos(np.pi * k / o.steps)) + 1e-7)
        for z, g, a1, a2 in zip(par, gW + gb + [side[j].T @ D], m1, m2): a1 += .1 * (g - a1); a2 += .001 * (g * g - a2); z -= rate * a1 / (1 - .9**k) / (np.sqrt(a2 / (1 - .999**k)) + 1e-12)
        if k % max(1, o.steps // 5) == 0: talk('  step %6d  seen %s\n        never seen  %s' % (k, words(tr[:400]), words(te)))
    numbers = int(sum(v.size for v in par)) if o.steps else W0.size
    if getattr(o, 'kernel', 0):                                                                                                                # for the study: what the squares leave is laid between all the floaters by a Gaussian of the distance, with the best of three widths
        z = x[:, :7]; far = ((z[:, None] - z[None, tr])**2).sum(2); rest = (R - R0) / sd - side @ W0; best = None
        for w in (1.5, 2.5, 4):
            G = np.exp(-far / (2 * w * w)); a = np.linalg.solve(G[tr] + 1e-6 * np.eye(len(tr)), rest[tr]); old = net; now = lambda i, a=a, G=G: (old(i)[0] + G[i] @ a, 0, 0); net, e = now, None; e = errs(te); net = old
            if best is None or np.median(e[1]) < np.median(best[1]): best = e
        return dict(numbers=W0.size + a.size, secs=time.time() - t1, errors=[three(e) for e in best])
    return dict(W=W, b=b, side=W0, grow=grow, R0=R0, sd=sd, secs=time.time() - t1, numbers=numbers, learned=len(tr), errors=[three(e) for e in errs(te)] if len(te) else None, seen=[three(e) for e in errs(tr[:: max(1, len(tr) // 400)])], corner=[three(e) for e in errs(te[te >= N - int(d['corners'])])] if int(d['corners']) else None, floor=[three(100 * l[te, 0]) for l in left], a=a_)


OPTIONS = dict(steps=40000, batch=256, hidden=192, layers=3, smooth='silu', side='square', shapes=100, pushes=12, rate=3e-3, seed=1, use=0, skip=0)


def study(d):
    """The same training with one option changed at a time. Printed are the errors in the strains on the floaters kept apart, and how many numbers there are to learn."""
    from multiprocessing import Pool
    todo = [('as it is', {})] + [('%d layers of %d' % (l, h), dict(layers=l, hidden=h)) for l, h in ((1, 192), (2, 96), (2, 128), (2, 192), (2, 256), (3, 96), (3, 128), (3, 256), (4, 128), (4, 256), (5, 128), (5, 256))]
    todo += [('%d of %d, skip' % (l, h), dict(layers=l, hidden=h, skip=1)) for l, h in ((4, 128), (4, 256), (5, 128), (5, 256))] + [('5 of %d, slower' % h, dict(layers=5, hidden=h, rate=1e-3)) for h in (128, 256)]
    todo += [('%s %s' % (k, v), {k: v}) for k, vs in (('smooth', ('tanh', 'relu')), ('side', ('none',)), ('shapes', (20, 60, 80, 130, 160)), ('use', (900, 1800)), ('seed', (2, 3))) for v in vs]
    todo += [('no network: squares', dict(steps=0)), ('no network: cubes', dict(steps=0, side='cubic')), ('no network: kernel', dict(steps=0, kernel=1))]
    print('error in the strains, % of the floater\'s own (middle, 95 of 100, worst), at 7.5 m, at 34.5 m and under the push', flush=True)
    with Pool(os.cpu_count()) as pool:
        for name, r in pool.imap(one_of, todo): print('%-20s %7d numbers %5.0f s   ' % (name, r['numbers'], r['secs']) + '  |  '.join('%.2f %.2f %.2f' % tuple(e) for e in r['errors']), flush=True)


def one_of(q):
    import types; d = dict(np.load(os.path.join(out, 'floater-amounts.npz'))); r = train(d, types.SimpleNamespace(**{**OPTIONS, **q[1]}), lambda *a: 0); return q[0], {k: r.get(k) for k in ('numbers', 'secs', 'errors', 'seen', 'corner', 'floor')}


def main():
    ap = argparse.ArgumentParser(); [ap.add_argument('--' + k, type=type(v), default=v) for k, v in dict(OPTIONS, keep=0.1, fields=1200, most=160, move=1.0, shallow=0.5, step=1e-6).items()]; ap.add_argument('--again', action='store_true', help='the shapes of the last run'); ap.add_argument('--study', action='store_true', help='one option changed at a time')
    o = ap.parse_args(); t0 = time.time(); d = dict(np.load(os.path.join(out, 'floater-amounts.npz'))) if o.again or o.study else reduce(o)
    if o.study: study(d); return
    r = train(d, o, lambda t: print(t, flush=True)); print('trained in %.0f s, %d numbers' % (r['secs'], r['numbers'])); info = json.loads(str(d['info'])); mesh = json.load(open(os.path.join(out, 'floater-mesh.json'))); S, T = d['S'][:o.shapes+1], d['T'][:o.pushes+1]
    if (o.smooth, o.side) != ('silu', 'square'): print('the app reads silu and the square side path only: nothing written'); return

    # ---------- the file ----------
    par, dx = tree(mesh); top = np.vstack(r['a'][:2]); step = o.step
    fS = [pack(v, step / a, par, dx) for v, a in zip(S, np.abs(top).max(0))]; fT = [pack(v, 2 * step / a, par, dx) for t, a in zip(T, 3e6 * np.abs(r['a'][2]).max(0)) for v in t.reshape(2, -1)]     # a push of up to 3 MN
    f7 = lambda z: [float('%.7g' % v) for v in np.ravel(z)]
    def dense(z): f = np.abs(z).max(0) / 32767 + 1e-300; return dict(shape=list(z.shape), scale=[float('%.6g' % v) for v in f], data=base64.b64encode(np.round(z / f).astype('<i2').tobytes()).decode())
    model = dict(about='The model of the ML Floater example. Made by source/ml/floater-train.py, which says what the numbers are.', nodes=info['nodes'], third=info['third'], range=info['range'], parts=b64(3 * np.array(mesh['of']) + np.array(mesh['turn']), '<i2'), tree=b64(par, '<i2'), dx=b64(np.round(dx * 1000), '<i2'), shapes=fS, pushes=fT, grow=[f7(l) for l in r['grow']],
        **{'W%d' % (k + 1): dense(w) for k, w in enumerate(r['W'])}, **{'b%d' % (k + 1): f7(b) for k, b in enumerate(r['b'])}, **({'skip': 1} if o.skip else {}), Q=dense(r['side']), mean=f7(r['R0']), sd=f7(r['sd']),
        level=info.get('level', 1), learned=dict(floaters=r['learned'], solved=len(d['P']), seed=info['seed'], steps=o.steps, batch=o.batch, rate=o.rate, train_seed=o.seed, seconds=round(r['secs']), numbers=r['numbers'], hidden=o.hidden, layers=o.layers, corners=int(d['corners'])))
    path = os.path.join(here, '..', 'src', {1: 'ml-floater-normal.json'}.get(model['level'], 'ml-floater.json')); open(path, 'w').write(json.dumps(model, separators=(',', ':')) + '\n')
    kb = lambda f: sum(len(s['data']) for s in f) * .75 / 1e3; print('%s: %.0f KB (shapes %.0f + %.0f KB as bytes), all in %.0f s' % (os.path.normpath(path), os.path.getsize(path) / 1e3, kb(fS), kb(fT), time.time() - t0))


if __name__ == '__main__': main()
