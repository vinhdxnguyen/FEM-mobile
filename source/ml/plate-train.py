"""Trains the model behind the ML Plate example on the plates that plate-data.js solved, and writes it to ../src/ml-plate.json.
   python3 plate-train.py            needs NumPy and nothing else
   python3 plate-train.py --steps 5000 --hidden 32 --rank 128 --shapes 12 --seed 1

What it learns. A plate of sides a >= b under a pressure p on a rectangle obeys K u = f, which is linear in f. With P the whole load and
D = E t^3 / 12 (1 - nu^2), the movement w D / (P b^2) depends only on the ratio of the sides r = b / a, on the slenderness
tau = (t / b) sqrt(0.7 / (1 - nu)) (the shear in the plate; it takes in Poisson's ratio), on how the edges are held, and on where the load is.
The load, the size and the stiffness are therefore exact by scaling and are not learned.

The answer is written in the shapes of a vibrating beam, phi_m across and psi_n along the plate, one set for each way two opposite edges are held:
   w = sum c_mn phi_m(eta) psi_n(xi) + a few sines for the part that shear adds,   and the same with their slopes for the two turns,
   where one more slope, sin(pi xi), serves edges that are fixed: with shear the turns between two such edges need not add up to nothing.
   l_mn = mean of phi_m psi_n over the loaded rectangle                      the share of the load that shape m, n takes
   h_mn = r l_mn / (r^4 a_n + 2 r^2 b_m b_n + a_m)                           what that shape would do if it were alone (Ritz, one term)
   c    = [h, h, h, 0] + s * W'( g(r, tau, edges) * L'(h / e) )              what the network adds: how the shapes work together
e is taken as 1 / sqrt(k_mn) of a plate from the middle, so that the network sees each shape by its share of the energy and not by its size. g is a small network of two hidden layers (SiLU); L, W and g are learned. The model is linear in the load, as K u = f is, whatever the weights are."""
import argparse, base64, json, os, time
import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
n, N = 32, 33                                   # elements and nodes along a side


def beams(M, fine=8):
    """The first M shapes of a vibrating beam of length 1 at the N nodes: both ends supported, fixed at the start, fixed at both.
    A values, B slopes with one more in front for a fixed edge, a = integral of phi''^2, b = integral of phi'^2, with integral of phi^2 = 1. Worked out with beam elements."""
    ne = n * fine; h = 1 / ne; nd = 2 * (ne + 1); K = np.zeros((nd, nd)); G = np.zeros((nd, nd))
    k = np.array([[12, 6*h, -12, 6*h], [6*h, 4*h*h, -6*h, 2*h*h], [-12, -6*h, 12, -6*h], [6*h, 2*h*h, -6*h, 4*h*h]]) / h**3
    m = np.array([[156, 22*h, 54, -13*h], [22*h, 4*h*h, 13*h, -3*h*h], [54, 13*h, 156, -22*h], [-13*h, -3*h*h, -22*h, 4*h*h]]) * h / 420
    for e in range(ne): i = slice(2*e, 2*e + 4); K[i, i] += k; G[i, i] += m
    out = []
    for q in range(3):
        held = [0, 2*ne] + ([1] if q > 0 else []) + ([2*ne + 1] if q > 1 else [])
        free = np.setdiff1d(np.arange(nd), held); C = np.linalg.inv(np.linalg.cholesky(G[np.ix_(free, free)]))
        a, V = np.linalg.eigh(C @ K[np.ix_(free, free)] @ C.T); U = np.zeros((nd, M)); U[free] = (C.T @ V)[:, :M]
        w, s = U[0::2], U[1::2]; sign = np.sign(w[1])
        out.append(dict(A=(w * sign)[::fine], B=np.c_[np.sin(np.pi*np.arange(N)/n) * (q > 0), (s * sign)[::fine]], a=a[:M], b=(np.diff(w, axis=0)**2 / h).sum(0)))
    return out


def turn(P, Y):
    """Mirrors the plates so that of two opposite edges held in two ways the fixed one comes first: 9 kinds of plate are left of 16."""
    P, Y = P.copy(), Y.copy()
    for s, e, x, flip, sign in ((2, 3, 6, np.s_[:, :, ::-1], [1, -1, 1]), (4, 5, 7, np.s_[:, ::-1], [1, 1, -1])):
        f = (P[:, e] == 1) & (P[:, s] == 0); Y[f] = Y[f][flip] * np.array(sign, np.float32); P[f, x] = 1 - P[f, x]; P[f, s], P[f, e] = 1, 0
    return P, Y


def kinds(P): return (P[:, 2] + P[:, 3]).astype(int), (P[:, 4] + P[:, 5]).astype(int)


def inputs(P, top):
    """What the small network g sees: the sides, the slenderness and which of the nine kinds of plate it is."""
    r = P[:, 0].astype(np.float64); x, y = kinds(P)
    return np.concatenate([np.stack([3*r - 2, 2.25*r*r - 1.25, 1/r - 2, 2*(P[:, 1]/top)**2 - 1], 1), 2*np.eye(9)[3*x + y] - 0.5], 1).astype(np.float32)


def some(sh, m): return [dict(A=s['A'][:, :m], B=s['B'][:, :m + 1], a=s['a'][:m], b=s['b'][:m]) for s in sh]     # the first m shapes


def alone(P, sx, sy):
    """h_mn, what each shape would do if it were alone. sx: the shapes along the plate, sy: those across it."""
    x, y = kinds(P); Pd = P.astype(np.float64); r = Pd[:, 0][:, None, None]

    def mean(A, c, l):                          # of the shapes over the loaded length, straight between the nodes as the elements are
        I = np.vstack([0*A[:1], np.cumsum((A[1:] + A[:-1]) / 2, 0) / n])
        def to(u): k = np.clip((u*n).astype(int), 0, n - 1); f = (u*n - k)[:, None]; return I[k] + (A[k]*f + (A[k+1] - A[k])*f*f/2) / n
        return (to(np.minimum(c + l/2, 1)) - to(np.maximum(c - l/2, 0))) / l[:, None]
    X, E = np.empty((len(P), len(sx[0]['a']))), np.empty((len(P), len(sy[0]['a'])))
    for q in range(3): i = x == q; X[i] = mean(sx[q]['A'], Pd[i, 6], Pd[i, 8]); i = y == q; E[i] = mean(sy[q]['A'], Pd[i, 7], Pd[i, 9])
    ax, bx, ay, by = [np.array([s[k] for s in t]) for t in (sx, sy) for k in 'ab']
    k = r**4 * ax[x][:, None, :] + 2*r*r * by[y][:, :, None] * bx[x][:, None, :] + ay[y][:, :, None]
    return (r * E[:, :, None] * X[:, None, :] / k).reshape(len(P), -1).astype(np.float32)


def full(h, size, sines):
    """The coefficients [w, slope along x, slope along y, sines] when every shape is alone."""
    p, q = size; z = np.zeros((len(h), p + 1, q + 1), np.float32); z[:, 1:, 1:] = h.reshape(-1, p, q)
    return np.concatenate([h, z[:, 1:].reshape(len(h), -1), z[:, :, 1:].reshape(len(h), -1), np.zeros((len(h), sines**2), np.float32)], 1)


def split(c, p, q, k):
    i = np.cumsum([p*q, p*(q + 1), (p + 1)*q]); return c[:, :i[0]].reshape(-1, p, q), c[:, i[0]:i[1]].reshape(-1, p, q + 1), c[:, i[1]:i[2]].reshape(-1, p + 1, q), c[:, i[2]:].reshape(-1, k, k)


def fields(P, c, sx, sy, S):
    """The movement and the two slopes at the nodes from the coefficients c."""
    x, y = kinds(P); Y = np.empty((len(P), N, N, 3), np.float32); f = lambda z: z.astype(np.float32); e = lambda u, c, v: np.einsum('jm,kmn,in->kji', f(u), c, f(v), optimize=True)
    for q in range(9):
        i = np.where(3*x + y == q)[0]
        if not len(i): continue
        X, E = sx[q//3], sy[q % 3]; cw, cx, cy, cs = split(c[i], len(E['a']), len(X['a']), S.shape[1])
        Y[i, :, :, 0] = e(E['A'], cw, X['A']) + e(S, cs, S); Y[i, :, :, 1] = e(E['A'], cx, X['B']); Y[i, :, :, 2] = e(E['B'], cy, X['A'])
    return Y


def fit(P, Y, sx, sy, S):
    """The coefficients that come closest to the solver's fields."""
    x, y = kinds(P); out = [None] * len(P); f = lambda z: z.astype(np.float32); inv = lambda Z: f(np.linalg.pinv(Z, rcond=1e-6))
    e = lambda u, Z, v: np.einsum('mj,kji,ni->kmn', u, Z, v, optimize=True); back = lambda u, c, v: np.einsum('jm,kmn,in->kji', f(u), c, f(v), optimize=True)
    for q in range(9):
        i = np.where(3*x + y == q)[0]
        if not len(i): continue
        X, E = sx[q//3], sy[q % 3]; cx, cy = e(inv(E['A']), Y[i, :, :, 1], inv(X['B'])), e(inv(E['B']), Y[i, :, :, 2], inv(X['A'])); cb = (cx[:, :, 1:] + cy[:, 1:]) / 2
        W = Y[i, :, :, 0] - back(E['A'], cb, X['A']); cs = e(inv(S), W, inv(S)); cw = cb + e(inv(E['A']), W - back(S, cs, S), inv(X['A']))
        for k, *z in zip(i, cw, cx, cy, cs): out[k] = np.concatenate([v.ravel() for v in z])
    return np.array(out, np.float32)


def errors(H, Y, P):
    """Of each plate: the largest movement, and the largest von Mises stress on its faces, both against the solver's, in %.
    The stresses are brought from the element centres to the nodes as the app does it: the mean of two inside, the curve through the nearest three at an edge."""
    r = P[:, 0][:, None, None]; mid = lambda f, a, b: ((f[:, 1:, 1:] + a*f[:, 1:, :-1] + b*f[:, :-1, 1:] + a*b*f[:, :-1, :-1]) * n / 2)
    to = np.zeros((N, n), np.float32); k = np.arange(1, n); to[k, k - 1] = to[k, k] = .5; to[0, :3] = to[n, :-4:-1] = 15/8, -10/8, 3/8; at = lambda f: to @ f @ to.T

    def vm(Y): x = at(r*r*mid(Y[..., 1], -1, 1)); y = at(mid(Y[..., 2], 1, -1)); t = at(.35*r*(mid(Y[..., 1], 1, -1) + mid(Y[..., 2], -1, 1))); a, b = x + .3*y, y + .3*x; return np.sqrt(a*a - a*b + b*b + 3*t*t).max((1, 2))
    return 100*np.abs(H[..., 0].max((1, 2)) / Y[..., 0].max((1, 2)) - 1), 100*np.abs(vm(H) / vm(Y) - 1)


def words(e): return ', '.join('%s: middle %.2f %%, 95 of 100 within %.2f %%, worst %.1f %%' % (k, np.median(v), np.quantile(v, .95), v.max()) for k, v in zip(('movement', 'stress'), e))


def main():
    ap = argparse.ArgumentParser(); [ap.add_argument('--' + k, type=type(v), default=v) for k, v in dict(steps=40000, batch=256, hidden=32, rank=128, along=20, across=14, sines=6, rate=4e-3, seed=1, use=0).items()]
    o = ap.parse_args(); rng = np.random.default_rng(o.seed); t0 = time.time(); data = json.load(open(os.path.join(here, 'out', 'data.json'))); top = data['range']['tau'][1]
    rd = lambda f: turn(np.fromfile(os.path.join(here, 'out', f + '.P.f32'), np.float32).reshape(-1, 10), np.fromfile(os.path.join(here, 'out', f + '.Y.f32'), np.float32).reshape(-1, N, N, 3))
    P, Y = rd('learn'); T, YT = rd('test'); P, Y = (P[:o.use], Y[:o.use]) if o.use else (P, Y)
    p, q = size = o.across, o.along; sh = beams(max(size)); sx, sy = some(sh, q), some(sh, p); S = np.sin(np.pi / n * np.arange(N)[:, None] * np.arange(1, o.sines + 1))
    C, h, hT = fit(P, Y, sx, sy, S), alone(P, sx, sy), alone(T, sx, sy)
    print('shapes at their best   ', words(errors(fields(T, fit(T, YT, sx, sy, S), sx, sy, S), YT, T))); print('each shape alone       ', words(errors(fields(T, full(hT, size, o.sines), sx, sy, S), YT, T)))
    # the error that is made small: of the bending energy and of the movement, each plate measured by its own size
    x, y = kinds(P); ax, bx, ay, by = [np.array([s[k] for s in t]) for t in (sx, sy) for k in 'ab']; r = P[:, 0].astype(np.float64)[:, None, None]; mix = r*r * by[y][:, :, None] * bx[x][:, None, :]
    ex, ey = r**4 * ax[x][:, None, :] + mix, ay[y][:, :, None] + mix; one = np.full((len(P), 1, 1), np.pi**2 / 2); far = np.full((len(P), 1), 3600.)
    ex, ey = np.concatenate([r**4 * one.repeat(p, 1), ex], 2), np.concatenate([one.repeat(q, 2), ey], 1); V = np.concatenate([far.repeat(p*q, 1), ex.reshape(len(P), -1), ey.reshape(len(P), -1), far.repeat(o.sines**2, 1)], 1).astype(np.float32)
    big = np.sqrt((V*C*C).sum(1, keepdims=True)); R = (C - full(h, size, o.sines)) / big; e = 1 / np.sqrt(np.median(r**4 * ax[x][:, None, :] + 2*mix + ay[y][:, :, None], 0).ravel()); e *= np.sqrt(((h/big/e)**2).mean(0)).max(); In = h / big / e; s = R.std(0) + 1e-9; Vs = V * s; X = inputs(P, top)
    widths = [X.shape[1], o.hidden, o.hidden, o.rank]; g = [(rng.standard_normal((u, v)) * np.sqrt((2, 2, 1)[i] / u)).astype(np.float32) for i, (u, v) in enumerate(zip(widths, widths[1:]))]
    c = [np.zeros(v, np.float32) for v in widths[1:]]; c[2] += rng.standard_normal(o.rank).astype(np.float32); L = (rng.standard_normal((p*q, o.rank)) / np.sqrt(p*q)).astype(np.float32); W = (rng.standard_normal((o.rank, R.shape[1])) * .1 / np.sqrt(o.rank)).astype(np.float32)
    par = g + c + [L, W]; m1, m2 = [np.zeros_like(z) for z in par], [np.zeros_like(z) for z in par]; sig = lambda z: 1 / (1 + np.exp(-z)); t1 = time.time()

    def gate(X):
        z1 = X @ g[0] + c[0]; q1 = sig(z1); y1 = z1*q1; z2 = y1 @ g[1] + c[1]; q2 = sig(z2); y2 = z2*q2
        return y2 @ g[2] + c[2], y1, y2, q1 + y1*(1 - q1), q2 + y2*(1 - q2)
    for k in range(1, o.steps + 1):             # Adam, the rate falling along half a cosine
        j = rng.integers(0, len(P), o.batch); G, y1, y2, d1, d2 = gate(X[j]); u = In[j] @ L; H = G*u; D = 2/o.batch * Vs[j] * ((H @ W)*s - R[j])
        dH = D @ W.T; dG = dH*u; e2 = (dG @ g[2].T)*d2; e1 = (e2 @ g[1].T)*d1
        grads = [X[j].T @ e1, y1.T @ e2, y2.T @ dG, e1.sum(0), e2.sum(0), dG.sum(0), In[j].T @ (dH*G), H.T @ D]; rate = o.rate * min(1, k/200) * .5*(1 + np.cos(np.pi*k/o.steps)) + 1e-6
        for z, d, a1, a2 in zip(par, grads, m1, m2): a1 += .1*(d - a1); a2 += .001*(d*d - a2); z -= rate * a1/(1 - .9**k) / (np.sqrt(a2/(1 - .999**k)) + 1e-8)
        if k % (o.steps//5) == 0: i = slice(0, 1000); print('  step %d' % k, words(errors(fields(P[i], full(h[i], size, o.sines) + ((gate(X[i])[0]*(In[i]*big[i] @ L)) @ W)*s, sx, sy, S), Y[i], P[i])), flush=True)
    secs = time.time() - t1; answer = lambda P, h: full(h, size, o.sines) + ((gate(inputs(P, top))[0] * ((h/e) @ L)) @ W)*s; E = errors(fields(T, answer(T, hT), sx, sy, S), YT, T)
    print('trained in %.0f s, %d numbers learned' % (secs, sum(z.size for z in par))); print('plates never seen      ', words(E))

    def pack(z):                                # whole numbers of 16 bits and one factor for each column
        z = np.atleast_2d(np.asarray(z, np.float64)); f = np.abs(z).max(0) / 32767 + 1e-300
        return dict(shape=list(z.shape), scale=[float('%.6g' % v) for v in f], data=base64.b64encode(np.round(z / f).astype('<i2').tobytes()).decode())
    f6 = lambda z: [float('%.6g' % v) for v in np.ravel(z)]
    model = dict(about='The model of the ML Plate example. Made by source/ml/plate-train.py, which says what the numbers are.', n=n, along=q, across=p, sines=o.sines, range=data['range'],
        learned=dict(plates=len(P), seed=data['seed'], steps=o.steps, train_seed=o.seed, seconds=round(secs), numbers=int(sum(z.size for z in par)), hidden=o.hidden, rank=o.rank),
        beams=[{k: f6(v) for k, v in z.items()} for z in sh], g=[dict(W=pack(u), b=f6(v)) for u, v in zip(g, c)], e=f6(e), s=f6(s), L=pack(L), W=pack(W))
    out = os.path.join(here, '..', 'src', 'ml-plate.json'); open(out, 'w').write(json.dumps(model, separators=(',', ':')) + '\n'); print('%s: %.0f KB, all in %.0f s' % (os.path.normpath(out), os.path.getsize(out) / 1e3, time.time() - t0))


if __name__ == '__main__': main()
