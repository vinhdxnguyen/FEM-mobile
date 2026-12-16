# Reference for the hard cases, by a different method and in extended precision (x86 long double, about 19 digits):
# separately written element matrices, a small mass shift so that K can be factored, dense Cholesky and subspace iteration on everything,
# free-body motions included, which then show up as values at zero and are counted.
import json, sys, numpy as np
LD = np.longdouble
d = json.load(open('/tmp/xhard.json'))

def assemble(c):
    E, A, I, rho = LD(c['E']), LD(c['A']), LD(c['I']), LD(c['rho'])
    X = np.array(c['nodes'], LD); n = len(X); K = np.zeros((3*n, 3*n), LD); M = np.zeros((3*n, 3*n), LD)
    for a, b in c['elems']:
        dx, dy = X[b] - X[a]; L = np.sqrt(dx*dx + dy*dy); cs, sn = dx / L, dy / L
        EA, EI, m = E * A, E * I, rho * A * L
        k = np.zeros((6, 6), LD); mm = np.zeros((6, 6), LD)
        k[np.ix_([0, 3], [0, 3])] = EA / L * np.array([[1, -1], [-1, 1]], LD)
        k[np.ix_([1, 2, 4, 5], [1, 2, 4, 5])] = EI / L**3 * np.array([[12, 6*L, -12, 6*L], [6*L, 4*L*L, -6*L, 2*L*L], [-12, -6*L, 12, -6*L], [6*L, 2*L*L, -6*L, 4*L*L]], LD)
        mm[np.ix_([0, 3], [0, 3])] = m / 12 * np.array([[5, 1], [1, 5]], LD)          # along the member: the mean of the consistent and the lumped matrix, as in the app
        mm[np.ix_([1, 2, 4, 5], [1, 2, 4, 5])] = m / 420 * np.array([[156, 22*L, 54, -13*L], [22*L, 4*L*L, 13*L, -3*L*L], [54, 13*L, 156, -22*L], [-13*L, -3*L*L, -22*L, 4*L*L]], LD)
        R = np.array([[cs, sn, 0], [-sn, cs, 0], [0, 0, 1]], LD); T = np.zeros((6, 6), LD); T[:3, :3] = R; T[3:, 3:] = R
        idx = [3*a, 3*a+1, 3*a+2, 3*b, 3*b+1, 3*b+2]
        K[np.ix_(idx, idx)] += T.T @ k @ T; M[np.ix_(idx, idx)] += T.T @ mm @ T
    free = [i for i, f in enumerate(c['fix']) if not f]
    return K[np.ix_(free, free)], M[np.ix_(free, free)]

def chol(Am):
    n = Am.shape[0]; L = np.zeros_like(Am)
    for j in range(n):
        dj = Am[j, j] - L[j, :j] @ L[j, :j]
        if not dj > 0: raise ValueError('not positive definite at row %d' % j)
        L[j, j] = np.sqrt(dj)
        if j + 1 < n: L[j+1:, j] = (Am[j+1:, j] - L[j+1:, :j] @ L[j, :j]) / L[j, j]
    return L

def solve(L, B):
    n = L.shape[0]; Y = np.array(B, LD)
    for i in range(n): Y[i] = (Y[i] - L[i, :i] @ Y[:i]) / L[i, i]
    for i in range(n - 1, -1, -1): Y[i] = (Y[i] - L[i+1:, i] @ Y[i+1:]) / L[i, i]
    return Y

def lowest(K, M, count):
    n = K.shape[0]
    s = 1 / np.sqrt(np.diag(M)); K = K * s[:, None] * s[None, :]; M = M * s[:, None] * s[None, :]     # unit mass diagonal
    q = min(n, count + 24)          # wide, so that a cluster of near-equal values is passed in one go
    # a first guess of where the elastic values start, only to size the shift
    Mi = np.linalg.inv(np.linalg.cholesky(M.astype(float))); C = Mi @ K.astype(float) @ Mi.T
    guess = np.sort(np.abs(np.linalg.eigvalsh((C + C.T) / 2)))
    sigma = LD(max(guess[min(count, n - 1)] * 1e-3, guess[-1] * 1e-17))
    Lc = chol(K + sigma * M)
    rng = np.random.default_rng(7); X = rng.standard_normal((n, q)).astype(LD); prev = None; best = np.inf; stall = 0; change = np.inf
    for it in range(300):
        Y = solve(Lc, M @ X); Y /= np.sqrt(np.einsum('ij,ij->j', Y, Y))
        KY = K @ Y; MY = M @ Y
        # the small problem is solved in ordinary precision; the values themselves are then taken again in extended precision
        Kr = (Y.T @ KY).astype(float); Mr = (Y.T @ MY).astype(float)
        Li = np.linalg.inv(np.linalg.cholesky((Mr + Mr.T) / 2)); Cr = Li @ ((Kr + Kr.T) / 2) @ Li.T
        w, Z = np.linalg.eigh((Cr + Cr.T) / 2); Z = (Li.T @ Z).astype(LD)
        X = Y @ Z; KX = KY @ Z; MX = MY @ Z
        lam = np.einsum('ij,ij->j', X, KX) / np.einsum('ij,ij->j', X, MX)
        o = np.argsort(lam.astype(float)); lam = lam[o]; X = X[:, o]
        if prev is not None:
            el = np.abs(lam[:count]) > 1e-7 * np.abs(lam[count - 1])          # the values at zero only wobble: leave them out of the measure
            change = float(np.max(np.abs(lam[:count][el] - prev[:count][el]) / np.abs(lam[:count][el])))
            if change < 1e-16: break
            if change < best: best = change; stall = 0
            else: stall += 1
            if it >= 6 and stall >= 6: break          # no new low for six rounds: this is what extended precision gives
        prev = lam.copy()
    return lam.astype(float), it + 1, max(change, 0.0) if np.isfinite(best) else change, float(best)

bad = 0; worst_ok = 0.0; saved = {}
for name, c in d.items():
    if not c['ok']:
        print(f"{name}\n  app refused: {c['msg']}", flush=True); saved[name] = {'refused': True}; continue
    K, M = assemble(c); want = len(c['f']); nrig = c['nrig']
    lam, its, last, best = lowest(K, M, nrig + want + 3)
    top = lam[min(nrig + want, len(lam) - 1)]
    zero = int(np.sum(np.abs(lam[:nrig + want + 3]) < 1e-7 * top))
    f = np.sqrt(lam[zero:zero + want]) / (2 * np.pi); fa = np.array(c['f'])
    rel = np.abs(fa - f) / f; claim = np.array(c['err']) / 2          # the app's err is on w^2, so half of it on f
    refunc = max(best, 1e-17) * 5
    honest = bool(np.all(rel <= np.maximum(10 * claim, max(refunc, 1e-9))))          # 1e-9 is what rounding alone can leave on the finer mesh, and is the floor the app's own tests use
    flag = 'settled' if c['converged'] else 'marked rough by the app'
    verdict = 'ok'
    if zero != nrig: verdict = 'WRONG COUNT of free-body motions'; bad += 1
    elif c['converged'] and rel.max() > 1e-5: verdict = 'WRONG and not flagged'; bad += 1
    elif not honest: verdict = 'error larger than the app estimates'; bad += 1
    if c['converged']: worst_ok = max(worst_ok, rel.max())
    saved[name] = {'zero': zero, 'f': [float('%.12g' % x) for x in f], 'floor': best}
    print(f"{name}  [{K.shape[0]} unknowns, {zero} at zero (app {nrig}), app {c['iters']} rounds {c['ms']} ms, {flag}; reference {its} rounds, its own floor {best:.0e}]")
    print("  app Hz:", " ".join(f"{x:11.6g}" for x in fa))
    print("  ref Hz:", " ".join(f"{x:11.6g}" for x in f))
    print(f"  largest difference {rel.max():.1e}, app's own estimate {claim.max():.1e}  -> {verdict}", flush=True)
print(f"\nworst difference among results the app calls settled: {worst_ok:.1e}; problems: {bad}")
if '--save' in sys.argv: json.dump(saved, open('hard-ref.json', 'w'), indent=1); print('reference values written to hard-ref.json')
sys.exit(1 if bad else 0)
