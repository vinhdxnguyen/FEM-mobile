// How stiff the cells round the bricks make a beam, and what curved sides (middle nodes) do for it (native build, for tuning only).
// A beam of length 4 (or 10) laid slantwise through the lattice, held at one end, bends under its own weight.
// Usage: cure <square|round|slim> <cell size> ...
use femcore::cells::*; use femcore::geom::*; use femcore::hexmesh::*; use femcore::order::{min_degree, nested_dissection, neighbours}; use femcore::spchol::SparseChol; use femcore::stl;
use std::collections::HashMap; use std::time::Instant;
const PI: f64 = std::f64::consts::PI;
fn turn(p: V3, a: f64, b: f64) -> V3 { let q = [p[0] * a.cos() - p[1] * a.sin(), p[0] * a.sin() + p[1] * a.cos(), p[2]]; [q[0] * b.cos() + q[2] * b.sin(), q[1], -q[0] * b.sin() + q[2] * b.cos()] }
/// a beam along x: its outline in y, z drawn as a polygon
fn beam(l: f64, round: bool) -> Vec<f64> {
    let m = if round { 64 } else { 4 }; let o: Vec<[f64; 2]> = (0..m).map(|i| if round { let t = 2.0 * PI * i as f64 / m as f64; [0.5 * t.cos(), 0.5 * t.sin()] } else { [[0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5]][i] }).collect(); let mut s = Vec::new();
    for i in 0..m { let (p, q) = (o[i], o[(i + 1) % m]); let v = |x: f64, p: [f64; 2]| [x, p[0], p[1]]; for t in [v(0.0, p), v(l, p), v(l, q), v(0.0, p), v(l, q), v(0.0, q)] { s.extend(t); } for t in [[0.0, 0.0, 0.0], v(0.0, p), v(0.0, q), [l, 0.0, 0.0], v(l, q), v(l, p)] { s.extend(t); } }
    let mut r = Vec::new(); for t in s.chunks(9) { r.extend_from_slice(&t[..3]); r.extend_from_slice(&t[6..9]); r.extend_from_slice(&t[3..6]); } r
}
/// solves and gives the mean movement of the far end across the beam
fn solve(m: &Solid, l: f64, mode: u8, a: f64, b: f64) -> (f64, usize, f64) {
    let t = Instant::now(); let back = |p: V3| { let q = [p[0] * b.cos() - p[2] * b.sin(), p[1], p[0] * b.sin() + p[2] * b.cos()]; [q[0] * a.cos() + q[1] * a.sin(), -q[0] * a.sin() + q[1] * a.cos(), q[2]] };
    let mut x = m.x.clone(); let mut mid: HashMap<(u32, u32), u32> = HashMap::new(); let key = |a: u32, b: u32| (a.min(b), a.max(b));
    if mode >= 2 { for r in &m.rows { let k = kind(r); if mode < 4 && k == HEX { continue; } for q in sides(k) { let (i, j) = (r[q[0]], r[q[1]]); mid.entry(key(i, j)).or_insert(0); } }
        if mode == 3 { for r in &m.rows { if kind(r) == HEX { for q in sides(HEX) { mid.remove(&key(r[q[0]], r[q[1]])); } } } }   // only sides that touch no brick
        let mut l: Vec<(u32, u32)> = mid.keys().copied().collect(); l.sort_unstable(); for e in l { mid.insert(e, x.len() as u32); x.push(mul(add(m.x[e.0 as usize], m.x[e.1 as usize]), 0.5)); } }
    let nn = x.len(); let mut conn = Vec::new(); let mut lists = Vec::new();
    for r in &m.rows { let k = kind(r); let mut c = 0u16; let mut l: Vec<u32> = seats(k).iter().map(|&s| r[s]).collect(); for (i, q) in sides(k).iter().enumerate() { if let Some(&n) = mid.get(&key(r[q[0]], r[q[1]])) { c |= 1 << i; l.push(n); } } for i in 0..20 { conn.push(l[i.min(l.len() - 1)]); } lists.push((l, c)); }
    let g = neighbours(nn, 20, &conn); let fa: SparseChol = SparseChol::plan(&g, 3, min_degree(nn, &g)); let xs: Vec<f64> = x.iter().flatten().copied().collect(); let fb: SparseChol = SparseChol::plan(&g, 3, nested_dissection(nn, &g, &xs)); let mut sc = if fb.flops < fa.flops { fb } else { fa };
    let mut fix = vec![0u8; 3 * nn]; for i in 0..nn { if back(x[i])[0] < 1e-6 { for c in 0..3 { fix[3 * i + c] = 1; } } }
    // the weight pulls along the beam's own z
    let d = turn([0.0, 0.0, 1.0], a, b); let mut f = vec![0.0; 3 * nn]; let of = sc.owners(); sc.begin(); let mut kk = Vec::new();
    for (r, (l, c)) in m.rows.iter().zip(&lists) { let k = kind(r); let p = place(&m.x, r); let own = if k == HEX { let mut o = 7u8; let s = sides(HEX); for ax in 0..3 { if s.iter().enumerate().filter(|(i, q)| c >> i & 1 == 1 && match ax { 0 => q[1] ^ q[0] == 1 && q[0] / 4 == q[1] / 4 && (q[0] % 4 + q[1] % 4) % 4 == 1, 1 => q[0] / 4 == q[1] / 4 && (q[0] % 4 + q[1] % 4) % 4 == 3, _ => q[0] / 4 != q[1] / 4 }).count() == 4 { o &= !(1 << ax); } } o } else if mode >= 1 && k == WEDGE && c >> 6 & 7 != 7 { 4 } else { 0 };
        assert!(stiff(&p, k, 1e6, 0.3, *c, own, &mut kk) > 0, "a cell is folded"); sc.add(l, &kk, &fix, &of);
        let w = shares(&p, k, *c); let nc = l.len(); let ns = seats(k).len(); let mut wt = [0.0; 20]; wt[..nc].copy_from_slice(&w[..nc]); let _ = ns; for (i, &n) in l.iter().enumerate() { for h in 0..3 { f[3 * n as usize + h] += wt[i] * d[h]; } } }
    for i in 0..3 * nn { if fix[i] != 0 { f[i] = 0.0; } }
    sc.factor_own(&fix, &mut |_| true).expect("factor"); sc.solve(&mut f);
    let (mut s, mut n) = (0.0, 0.0); for i in 0..m.x.len() { if back(x[i])[0] > l - 1e-6 { s += dot([f[3 * i], f[3 * i + 1], f[3 * i + 2]], d); n += 1.0; } }
    (s / n, 3 * nn, t.elapsed().as_secs_f64())
}
fn main() {
    let a: Vec<String> = std::env::args().collect(); let k = a[1].as_str(); let (l, round) = match k { "round" => (4.0, true), "slim" => (10.0, false), _ => (4.0, false) }; let soup = beam(l, round); let mesh = |s: &[f64], h: f64| { let (v, t, r) = stl::join(s, 1e-6); assert!(r.open == 0); let s = Surface::new(v, t); fill(&s, &Want { size: h, most: 4_000_000, turn: stl::TURN }).unwrap() };
    let (i, ar) = if round { (PI / 64.0, PI / 4.0) } else { (1.0 / 12.0, 1.0) }; let g = 1e6 / 2.6; let beam_theory = ar * l.powi(4) / (8.0 * 1e6 * i) + ar * l * l / 2.0 / (g * ar * if round { 0.886 } else { 0.851 });
    let straight = solve(&mesh(&soup, if l > 5.0 { 0.25 } else { 0.125 }), l, 4, 0.0, 0.0).0; println!("beam theory {:.6}, straight fine mesh with all sides curved {:.6}", beam_theory, straight);
    for h in &a[2..] { let h: f64 = h.parse().unwrap(); let (p, q) = (0.5, 0.35); let s: Vec<f64> = soup.chunks(3).flat_map(|v| turn([v[0], v[1], v[2]], p, q)).collect(); let m = mesh(&s, h); let mut n = [0; 9]; let mut low = f64::INFINITY; for r in &m.rows { n[kind(r)] += 1; low = low.min(shape(&place(&m.x, r), kind(r))); }
        println!("cells of {} ({:.1} across): bricks {} wedges {} pyramids {} tetrahedra {}, worst shape {:.2}", h, 1.0 / h, n[8], n[6], n[5], n[4], low);
        for (md, name) in [(0, "straight sides"), (1, "wedges bend along their axis"), (3, "curved sides that touch no brick"), (2, "curved sides on all but bricks"), (4, "all sides curved")] { let r = solve(&m, l, md, p, q); println!("   {:34} {:7} unknowns  {:.4} of the reference  {:.2} s", name, r.1, r.0 / straight, r.2); } }
}
