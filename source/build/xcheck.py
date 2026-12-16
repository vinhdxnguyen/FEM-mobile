# Independent check: assemble K and M from the exported mesh with separately written element matrices, solve densely with numpy.
import json, sys, numpy as np
d = json.load(open('/tmp/xcheck.json'))
worst = 0.0
for name, c in d.items():
    E, A, I, rho = c['E'], c['A'], c['I'], c['rho']
    X = np.array(c['nodes']); n = len(X); K = np.zeros((3*n, 3*n)); M = np.zeros((3*n, 3*n))
    for a, b in c['elems']:
        dx, dy = X[b] - X[a]; L = np.hypot(dx, dy); cs, sn = dx / L, dy / L
        EA, EI, m = E * A, E * I, rho * A * L
        k = np.zeros((6, 6))
        k[np.ix_([0, 3], [0, 3])] = EA / L * np.array([[1, -1], [-1, 1]])
        kb = EI / L**3 * np.array([[12, 6*L, -12, 6*L], [6*L, 4*L*L, -6*L, 2*L*L], [-12, -6*L, 12, -6*L], [6*L, 2*L*L, -6*L, 4*L*L]])
        k[np.ix_([1, 2, 4, 5], [1, 2, 4, 5])] = kb
        mm = np.zeros((6, 6))
        mm[np.ix_([0, 3], [0, 3])] = m / 12 * np.array([[5, 1], [1, 5]])          # along the member: the mean of the consistent and the lumped matrix, as in the app
        mb = m / 420 * np.array([[156, 22*L, 54, -13*L], [22*L, 4*L*L, 13*L, -3*L*L], [54, 13*L, 156, -22*L], [-13*L, -3*L*L, -22*L, 4*L*L]])
        mm[np.ix_([1, 2, 4, 5], [1, 2, 4, 5])] = mb
        R = np.array([[cs, sn, 0], [-sn, cs, 0], [0, 0, 1]]); T = np.zeros((6, 6)); T[:3, :3] = R; T[3:, 3:] = R
        idx = [3*a, 3*a+1, 3*a+2, 3*b, 3*b+1, 3*b+2]
        K[np.ix_(idx, idx)] += T.T @ k @ T; M[np.ix_(idx, idx)] += T.T @ mm @ T
    free = [i for i, f in enumerate(c['fix']) if not f]
    Kf, Mf = K[np.ix_(free, free)], M[np.ix_(free, free)]
    Lm = np.linalg.cholesky(Mf); Li = np.linalg.inv(Lm); C = Li @ Kf @ Li.T; C = (C + C.T) / 2
    w2 = np.linalg.eigvalsh(C); nrig = c['nrig']
    zero = int(np.sum(np.abs(w2) < 1e-6 * abs(w2[nrig])))
    f = np.sqrt(np.clip(w2[nrig:nrig + len(c['f'])], 0, None)) / (2 * np.pi)
    rel = np.abs(np.array(c['f']) - f) / f; worst = max(worst, rel.max())
    print(f"{name}: {len(free)} unknowns, zero-frequency motions found {zero} (app counted {nrig})")
    print("  app   Hz:", " ".join(f"{x:10.4f}" for x in c['f']))
    print("  numpy Hz:", " ".join(f"{x:10.4f}" for x in f))
    print(f"  largest difference {rel.max():.2e}")
    assert zero == nrig, 'count of free-body motions differs'
print('worst relative difference', f"{worst:.2e}")
sys.exit(0 if worst < 1e-6 else 1)
