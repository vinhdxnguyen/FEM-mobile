//! Smaller cells where they are wanted, in a mesh of any kind of cells.
//!
//! 1. Every cell within a zone is cut in eight (a pyramid in ten), with a node in the middle of each side, of each face of four and of each brick. A brick stays bricks.
//! 2. A larger cell beside them stays whole. The new nodes on its sides and faces do not hang loose: each is tied to the nodes of that side or face by the shape functions
//!    the larger cell has there (`tied`), so that both move as one along all of it and nothing opens.
//! 3. A cell that touches a tied node is not cut again, so the sizes of neighbours differ by two at the most.
//! 4. A cell that would give a badly shaped one stays whole too: its small neighbours are tied to it all round.
//!    So does one that would move with more than twenty nodes in all.
//! 5. New nodes on the skin go onto the surface that was drawn, and those between two nodes of an edge onto the edge, unless they are tied.
use crate::cells::*;
use crate::geom::*;
use crate::hexmesh::{better, face_key, skin, Creases, Solid};
use crate::sort;
use crate::stl;
use std::collections::{HashMap, HashSet};

/// Where smaller cells are wanted: within r of points (x y z r), and within `edge` of the sharp edges and tight bends of the drawing (0: not there).
pub struct Zone<'a> { pub at: &'a [[f64; 4]], pub edge: f64 }
pub struct Near<'a> { at: &'a [[f64; 4]], tree: Tree, seg: Vec<[V3; 2]>, rim: Tree, edge: f64 }
impl<'a> Near<'a> {
    pub fn new(z: &Zone<'a>, s: &Surface, h: f64) -> Near<'a> {
        let bx = |a: V3, b: V3| ([a[0].min(b[0]), a[1].min(b[1]), a[2].min(b[2])], [a[0].max(b[0]), a[1].max(b[1]), a[2].max(b[2])]);
        let seg: Vec<[V3; 2]> = if z.edge > 0.0 { stl::bends(&s.v, &s.t, 1.5 * h).iter().filter(|q| q.2 > 1.0).map(|q| [s.v[q.0[0] as usize], s.v[q.0[1] as usize]]).collect() } else { Vec::new() };
        let at = z.at; Near { at, tree: Tree::new(at.len(), |i| { let q = at[i]; let p = [q[0], q[1], q[2]]; bx(p, p) }), rim: Tree::new(seg.len(), |i| bx(seg[i][0], seg[i][1])), seg, edge: z.edge }
    }
    /// Whether p lies in the zone when it is made `part` as wide.
    pub fn has(&self, p: V3, part: f64) -> bool {
        if self.edge > 0.0 { let r = self.edge * part; if self.rim.nearest(p, r * r, |i| { let [a, b] = self.seg[i as usize]; dist2(p, on_segment(p, a, b).0) }).is_some() { return true; } }
        if self.at.is_empty() { return false; } let most = self.at.iter().fold(0f64, |m, q| m.max(q[3])) * part;
        self.tree.nearest(p, most * most, |i| { let q = self.at[i as usize]; let d = dist2(p, [q[0], q[1], q[2]]); if d <= (q[3] * part) * (q[3] * part) { d } else { f64::INFINITY } }).is_some()
    }
}

/// Nodes that a cell of the solver moves with at the most.
pub const MOST_NODES: usize = 20;
/// The nodes in the middle of the sides and of the faces of four that were cut, of all rounds together.
#[derive(Default)] pub struct Halves { pub mid: HashMap<(u32, u32), u32>, pub face: HashMap<[u32; 4], u32> }
fn pair(a: u32, b: u32) -> (u32, u32) { (a.min(b), a.max(b)) }
fn good(x: &[V3], r: &[u32; 8]) -> f64 { shape(&place(x, r), kind(r)) }
fn middle(x: &[V3], r: &[u32; 8]) -> V3 { let l = seats(kind(r)); let mut p = [0.0; 3]; for &i in l { p = add(p, x[r[i] as usize]); } mul(p, 1.0 / l.len() as f64) }

impl Halves {
    fn side(&self, a: u32, b: u32) -> Option<u32> { self.mid.get(&pair(a, b)).copied() }
    /// The smaller faces that a face was cut into, as rows of four, the last corner twice for three; none when it was not cut. A face of three has no node of its own: it was cut when its inner piece is there.
    fn pieces(&self, r: &[u32; 8], f: &[usize; 4]) -> Option<Vec<[u32; 4]>> {
        if f[2] == f[3] { let q = [r[f[0]], r[f[1]], r[f[2]]]; let m = [self.side(q[0], q[1])?, self.side(q[1], q[2])?, self.side(q[2], q[0])?]; return Some(vec![[m[0], m[1], m[2], m[2]], [q[0], m[0], m[2], m[2]], [m[0], q[1], m[1], m[1]], [m[2], m[1], q[2], q[2]]]); }
        let c = *self.face.get(&face_key(r, f))?; let q = f.map(|i| r[i]); let mut m = [0; 4]; for i in 0..4 { m[i] = self.side(q[i], q[(i + 1) % 4])?; } Some((0..4).map(|i| [q[i], m[i], c, m[(i + 3) % 4]]).collect())
    }
}
fn key_of(q: &[u32; 4]) -> [u32; 4] { let mut k = if q[2] == q[3] { [q[0], q[1], q[2], u32::MAX] } else { *q }; sort::up(&mut k); k }

/// The cells of a cell cut in eight, or a pyramid in ten. `body`: a node in the middle of a brick.
fn eight(x: &[V3], hv: &Halves, r: &[u32; 8], body: u32) -> Vec<[u32; 8]> {
    let e = |a: usize, b: usize| hv.side(r[a], r[b]).unwrap(); let c4 = |f: [usize; 4]| hv.face[&face_key(r, &f)]; let t = |a: u32, b: u32, c: u32, d: u32| [a, b, c, c, d, d, d, d];
    let right = |mut c: [u32; 8]| { if good(x, &c) < 0.0 { let (a, b) = (c[0], c[1]); c = t(b, a, c[2], c[4]); } c };
    match kind(r) {
        HEX => {
            const C: [[usize; 3]; 8] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]; let mut at = [0u32; 27];
            for (i, a) in at.iter_mut().enumerate() { let q = [i % 3, i / 3 % 3, i / 9]; let l: Vec<usize> = (0..8).filter(|&s| (0..3).all(|k| q[k] == 1 || C[s][k] * 2 == q[k])).collect(); *a = match l.len() { 1 => r[l[0]], 2 => e(l[0], l[1]), 4 => c4([l[0], l[1], l[2], l[3]]), _ => body }; }
            (0..8).map(|i| { let o = [i & 1, i >> 1 & 1, i >> 2]; let mut q = [0u32; 8]; for s in 0..8 { q[s] = at[o[0] + C[s][0] + 3 * (o[1] + C[s][1]) + 9 * (o[2] + C[s][2])]; } q }).collect()
        }
        WEDGE => {
            let a = [r[0], r[1], r[2], e(0, 1), e(1, 2), e(2, 0)]; let b = [r[4], r[5], r[6], e(4, 5), e(5, 6), e(6, 4)]; let m = [e(0, 4), e(1, 5), e(2, 6), c4([0, 1, 5, 4]), c4([1, 2, 6, 5]), c4([2, 0, 4, 6])];
            let mut out = Vec::new(); for (lo, hi) in [(&a, &m), (&m, &b)] { for q in [[0, 3, 5], [3, 1, 4], [5, 4, 2], [3, 4, 5]] { out.push([lo[q[0]], lo[q[1]], lo[q[2]], lo[q[2]], hi[q[0]], hi[q[1]], hi[q[2]], hi[q[2]]]); } } out
        }
        PYRAMID => {
            let p = r[4]; let b = [0, 1, 2, 3].map(|i| e(i, (i + 1) % 4)); let s = [0, 1, 2, 3].map(|i| e(i, 4)); let c = c4([0, 3, 2, 1]);
            let mut out = Vec::new(); for i in 0..4 { let j = (i + 3) % 4; let mut q = [0u32; 4]; for (k, v) in [(i, r[i]), ((i + 1) % 4, b[i]), ((i + 2) % 4, c), ((i + 3) % 4, b[j])] { q[k] = v; } out.push([q[0], q[1], q[2], q[3], s[i], s[i], s[i], s[i]]); }
            out.push([s[0], s[1], s[2], s[3], p, p, p, p]); out.push([s[0], s[3], s[2], s[1], c, c, c, c]); for i in 0..4 { out.push(right(t(b[i], s[(i + 1) % 4], s[i], c))); } out
        }
        _ => {
            let v = [r[0], r[1], r[2], r[4]]; let (ab, bc, ca, ad, bd, cd) = (e(0, 1), e(1, 2), e(2, 0), e(0, 4), e(1, 4), e(2, 4));
            let mut out = vec![t(v[0], ab, ca, ad), t(ab, v[1], bc, bd), t(ca, bc, v[2], cd), t(ad, bd, cd, v[3])]; let mut best: (Vec<[u32; 8]>, f64) = (Vec::new(), f64::NEG_INFINITY);
            // the middle is cut round the one of its three long lines that gives the best cells
            for (p, q, ring) in [(ab, cd, [bc, bd, ad, ca]), (bc, ad, [ab, ca, cd, bd]), (ca, bd, [ab, bc, cd, ad])] { let l: Vec<[u32; 8]> = (0..4).map(|i| right(t(p, q, ring[i], ring[(i + 1) % 4]))).collect(); let w = l.iter().fold(1f64, |w, c| w.min(good(x, c))); if w > best.1 { best = (l, w); } }
            out.extend(best.0); out
        }
    }
}

/// The nodes on sides and faces that a whole cell shares with smaller ones, and the corners of these: none of them may move alone.
fn seam(rows: &[[u32; 8]], hv: &Halves) -> HashSet<u32> {
    let mut there: HashSet<[u32; 4]> = HashSet::new(); for r in rows { for f in faces(kind(r)) { if f[2] == f[3] { there.insert(face_key(r, f)); } } }
    let mut o = HashSet::new();
    for r in rows { let k = kind(r);
        for q in sides(k) { let (a, b) = (r[q[0]], r[q[1]]); if let Some(m) = hv.side(a, b) { o.extend([a, b, m]); } }
        for f in faces(k) { if let Some(l) = hv.pieces(r, f) { if f[2] != f[3] || there.contains(&key_of(&l[0])) { for q in l { o.extend(q); } } } } }
    o
}

/// One halving of the cells that `want` picks by their middle and size, but for those in `whole`. Gives how many were cut, and for every cell the number of the one it was or came from.
fn halve(m: &mut Solid, hv: &mut Halves, s: &Surface, cs: &Creases, want: impl Fn(V3, f32) -> bool, whole: &HashSet<u32>) -> (usize, Vec<u32>) {
    let ne = m.rows.len(); let still = seam(&m.rows, hv); let free: Vec<bool> = m.rows.iter().enumerate().map(|(e, r)| !whole.contains(&(e as u32)) && !r.iter().any(|v| still.contains(v))).collect();
    let mut on: Vec<bool> = (0..ne).map(|e| free[e] && want(middle(&m.x, &m.rows[e]), m.size[e])).collect(); if !on.iter().any(|v| *v) { return (0, Vec::new()); }
    // a cell that would be left over between cut ones goes with them
    { let mut l: Vec<([u32; 4], u32)> = Vec::new(); for (e, r) in m.rows.iter().enumerate() { for f in faces(kind(r)) { l.push((face_key(r, f), e as u32)); } } sort::up(&mut l); let mut p = Vec::new(); for w in l.windows(2) { if w[0].0 == w[1].0 { p.push((w[0].1, w[1].1)); p.push((w[1].1, w[0].1)); } } let beside = crate::hexmesh::Lists::from_pairs(ne, p);
      for _ in 0..4 { let add: Vec<usize> = (0..ne).filter(|&e| { let l = beside.of(e); !on[e] && free[e] && 3 * l.iter().filter(|&&q| on[q as usize]).count() >= 2 * l.len().max(1) }).collect(); if add.is_empty() { break; } for e in add { on[e] = true; } } }
    let skin0: Vec<[u32; 4]> = skin(&m.rows).iter().filter(|q| on[q.0 as usize]).map(|&(e, f)| { let r = &m.rows[e as usize]; faces(kind(r))[f as usize].map(|i| r[i]) }).collect();
    let was: Vec<f64> = (0..ne).map(|e| if on[e] { good(&m.x, &m.rows[e]) } else { 1.0 }).collect();
    let first = m.x.len(); let mut rows = Vec::with_capacity(ne); let mut size = Vec::with_capacity(ne); let mut from: Vec<u32> = Vec::with_capacity(ne);
    let node = |x: &mut Vec<V3>, on: &mut Vec<u8>, l: &[u32]| { let mut p = [0.0; 3]; for &i in l { p = add(p, x[i as usize]); } x.push(mul(p, 1.0 / l.len() as f64)); on.push(0); x.len() as u32 - 1 };
    for e in 0..ne { if !on[e] { continue; } let r = m.rows[e]; let k = kind(&r); for q in sides(k) { let p = pair(r[q[0]], r[q[1]]); if !hv.mid.contains_key(&p) { let n = node(&mut m.x, &mut m.on, &[p.0, p.1]); hv.mid.insert(p, n); } } for f in faces(k) { if f[2] != f[3] { let q = face_key(&r, f); if !hv.face.contains_key(&q) { let n = node(&mut m.x, &mut m.on, &q); hv.face.insert(q, n); } } } }
    let mut cut = 0; for e in 0..ne { let r = m.rows[e]; if !on[e] { rows.push(r); size.push(m.size[e]); from.push(e as u32); continue; } cut += 1; let body = if kind(&r) == HEX { node(&mut m.x, &mut m.on, &r) } else { 0 }; for c in eight(&m.x, hv, &r, body) { rows.push(c); size.push(m.size[e] * 0.5); from.push(e as u32); } }
    m.rows = rows; m.size = size;
    // the new nodes of the skin, but for the tied ones, go onto the surface, half the way back where that spoils a cell
    let still = seam(&m.rows, hv); let mut moved: HashMap<u32, (V3, V3)> = HashMap::new();
    for f in &skin0 {
        let n = if f[2] == f[3] { 3 } else { 4 };
        for i in 0..n { let (a, b) = (f[i], f[(i + 1) % n]); let c = hv.mid[&pair(a, b)]; if moved.contains_key(&c) { continue; } let p = m.x[c as usize]; let l = dist(m.x[a as usize], m.x[b as usize]); let mut to = p; m.on[c as usize] = 1;
            let line = if m.on[a as usize] > 1 && m.on[b as usize] > 1 { cs.near(p, 0.2 * l) } else { None }; if let Some((q, _, _)) = line { to = q; m.on[c as usize] = 2; } else if let Some((q, _, _)) = s.near(p, 0.35 * l) { to = q; } moved.insert(c, (p, if still.contains(&c) { p } else { to })); }
        if n == 4 { let c = hv.face[&key_of(f)]; let p = m.x[c as usize]; m.on[c as usize] = 1; let l = dist(m.x[f[0] as usize], m.x[f[2] as usize]); let to = if still.contains(&c) { p } else { s.near(p, 0.25 * l).map_or(p, |q| q.0) }; moved.insert(c, (p, to)); }
    }
    let mut part: HashMap<u32, f64> = moved.keys().map(|&c| (c, 1.0)).collect(); for (c, q) in &moved { m.x[*c as usize] = q.1; }
    for _ in 0..5 { let mut back: HashSet<u32> = HashSet::new(); for (e, r) in m.rows.iter().enumerate() { if on[from[e] as usize] && r.iter().any(|&v| v as usize >= first) && good(&m.x, r) < was[from[e] as usize].min(0.4) { back.extend(r.iter().filter(|v| part.get(v).map_or(false, |t| *t > 0.0))); } }
        if back.is_empty() { break; } for c in back { let t = part.get_mut(&c).unwrap(); *t = if *t > 0.1 { 0.5 * *t } else { 0.0 }; let (a, b) = moved[&c]; m.x[c as usize] = add(mul(a, 1.0 - *t), mul(b, *t)); } }
    (cut, from)
}

/// The mesh with cells of a half (`times` 2) or a quarter (4) of their size in the zone; the quarter in the inner half of it. Gives the nodes in the middle of what was cut, and how many cells were;
/// None when there would be more than `most` cells.
pub fn refine(m: &mut Solid, s: &Surface, h: f64, turn: f64, z: &Zone, times: usize, most: usize) -> Option<(Halves, usize)> {
    let cs = Creases::new(s, h, turn); let near = Near::new(z, s, h); m.size = vec![1f32; m.rows.len()]; let mut n = 0; let mut hv = Halves::default();
    for step in 0..(if times >= 4 { 2 } else { 1 }) {
        let part = if step == 0 { 1.0 } else { 0.5 }; let want = |p: V3, q: f32| q > 0.75 * 0.5f32.powi(step) && near.has(p, part); if m.rows.len() + 7 * m.rows.iter().zip(&m.size).filter(|(r, q)| want(middle(&m.x, r), **q)).count() > most + most / 10 { return None; }
        let mut whole = HashSet::new(); let mut cut = 0;
        for go in 0..12 {
            let mut t = m.clone(); let mut hw = Halves { mid: hv.mid.clone(), face: hv.face.clone() }; let (k, from) = halve(&mut t, &mut hw, s, &cs, &want, &whole); cut = k; if k == 0 { break; }
            let on = t.on.clone(); for c in seam(&t.rows, &hw) { t.on[c as usize] = 3; } better(&mut t, s, &cs, h, 8, None); for l in [(0.4, 0.03), (0.33, 0.06), (0.3, 0.1)] { better(&mut t, s, &cs, h, 8, Some(l)); } t.on = on;
            let had = whole.len(); if go < 3 { for (e, r) in t.rows.iter().enumerate() { let f = from[e]; if t.size[e] < m.size[f as usize] && good(&t.x, r) < 0.3 { whole.insert(f); } } }
            // a cell that would move with too many nodes: it stays whole, or where it was not cut now, those cut beside it
            let new = |e: usize| t.size[e] < m.size[from[e] as usize]; let many = crowded(&t, &hw); let mut round: HashSet<u32> = HashSet::new(); for e in many { if new(e) { whole.insert(from[e]); } else { round.extend(t.rows[e]); } }
            if !round.is_empty() { for (e, r) in t.rows.iter().enumerate() { if new(e) && r.iter().any(|v| round.contains(v)) { whole.insert(from[e]); } } }
            if whole.len() == had { *m = t; hv = hw; break; } cut = 0;
        }
        if cut == 0 { break; } n += cut;
    }
    if m.rows.len() > most { None } else { Some((hv, n)) }
}
/// The cells that would move with more nodes than a cell of the solver may have.
pub fn crowded(m: &Solid, hv: &Halves) -> Vec<usize> {
    let mut x = m.x.clone(); let j = join(&mut x, &m.rows, hv); let mut at = vec![u32::MAX; x.len()]; for (i, t) in j.ties.iter().enumerate() { at[t.0 as usize] = i as u32; } let mut out = Vec::new(); let mut l: Vec<u32> = Vec::new(); let mut own = [0u32; 20];
    for (e, r) in j.rows.iter().enumerate() { l.clear(); let n = nodes(r, &mut own).0; for q in &own[..n] { if at[*q as usize] == u32::MAX { l.push(*q); } else { l.extend(j.ties[at[*q as usize] as usize].1.iter().map(|t| t.0)); } } sort::up(&mut l); l.dedup(); if l.len() > MOST_NODES { out.push(e); } }
    out
}
/// About how many cells and nodes the mesh would have with smaller cells in the zone. A brick cut in eight adds seven nodes, most of them its own; another cell adds more, since it has nodes in the middle of its sides too.
pub fn forecast(m: &Solid, nodes: usize, s: &Surface, h: f64, z: &Zone, times: usize) -> [f64; 2] {
    let near = Near::new(z, s, h); let (mut c, mut n) = (m.rows.len() as f64, nodes as f64);
    for r in &m.rows { let p = middle(&m.x, r); if !near.has(p, 1.0) { continue; } let (dc, dn) = match kind(r) { HEX => (7.0, 7.5), WEDGE => (7.0, 22.0), PYRAMID => (9.0, 20.0), _ => (7.0, 11.0) }; let k = if times >= 4 && near.has(p, 0.5) { 9.0 } else { 1.0 }; c += k * dc; n += k * dn; } [c, n]
}
/// How much of the mesh's volume lies in the zone, and in its inner half.
#[cfg(not(target_arch = "wasm32"))]
pub fn share(m: &Solid, s: &Surface, h: f64, z: &Zone) -> [f64; 2] {
    let near = Near::new(z, s, h); let (mut all, mut v) = (0.0, [0.0; 2]); for r in &m.rows { let w = volume(&place(&m.x, r), kind(r)); let c = middle(&m.x, r); all += w; for (i, q) in [1.0, 0.5].iter().enumerate() { if near.has(c, *q) { v[i] += w; } } } [v[0] / all, v[1] / all]
}

/// The model rows of a mesh with cells of several sizes, as `with_middles` gives them for one size, and what ties the nodes on the seams.
/// rows: eight corners and twelve middles a cell. ties: for a tied node, the nodes it goes with and how much of each. inner: the faces, large and small, along the seams (corners in order of
/// their numbers, u32::MAX last for three), which are no part of the skin though each belongs to one cell alone.
pub struct Joined { pub rows: Vec<[u32; 20]>, pub ties: Vec<(u32, Vec<(u32, f64)>)>, pub inner: Vec<[u32; 4]> }
pub fn join(x: &mut Vec<V3>, rows: &[[u32; 8]], hv: &Halves) -> Joined {
    // sides that bend: all those of the cells that are no bricks
    let mut have: HashSet<(u32, u32)> = HashSet::new(); let mut bent: HashSet<(u32, u32)> = HashSet::new(); let mut tri: HashSet<[u32; 4]> = HashSet::new();
    for r in rows { let k = kind(r); for q in sides(k) { let p = pair(r[q[0]], r[q[1]]); have.insert(p); if k != HEX { bent.insert(p); } } for f in faces(k) { if f[2] == f[3] { tri.insert(face_key(r, f)); } } }
    // the sides and faces of whole cells that smaller cells share
    let mut long: Vec<((u32, u32), u32)> = hv.mid.iter().filter(|(p, _)| have.contains(p)).map(|(p, m)| (*p, *m)).collect(); sort::up(&mut long);
    let mut wide: Vec<Vec<[u32; 4]>> = Vec::new(); let mut whole: Vec<[u32; 4]> = Vec::new(); let mut inner = Vec::new();
    for r in rows { for f in faces(kind(r)) { if let Some(l) = hv.pieces(r, f) { if f[2] != f[3] || tri.contains(&key_of(&l[0])) { inner.push(face_key(r, f)); inner.extend(l.iter().map(key_of)); whole.push(f.map(|i| r[i])); wide.push(l); } } } }
    // where a long side bends its halves do too, and where a side of a face of four does, all sides within the face
    for (p, m) in &long { if bent.contains(p) { bent.insert(pair(p.0, *m)); bent.insert(pair(p.1, *m)); } }
    for (q, l) in whole.iter().zip(&wide) { if q[2] != q[3] && (0..4).any(|i| bent.contains(&pair(q[i], q[(i + 1) % 4]))) { for p in l { for i in 0..4 { bent.insert(pair(p[i], p[(i + 1) % 4])); } } } }
    // the middle of a bent side: of a long one the node that is there already
    let mut list: Vec<(u32, u32)> = bent.into_iter().collect(); sort::up(&mut list); let there: HashMap<(u32, u32), u32> = long.iter().copied().collect(); let mut mid: HashMap<(u32, u32), u32> = HashMap::new();
    for p in list { let m = match there.get(&p) { Some(&m) => m, None => { x.push(mul(add(x[p.0 as usize], x[p.1 as usize]), 0.5)); x.len() as u32 - 1 } }; mid.insert(p, m); }
    // the ties
    let mut ties: HashMap<u32, Vec<(u32, f64)>> = HashMap::new(); let mut tie = |n: u32, l: Vec<(u32, f64)>| { ties.entry(n).or_insert_with(|| l.into_iter().filter(|q| q.1.abs() > 1e-12).collect()); };
    for &((a, b), m) in &long {
        if mid.contains_key(&(a, b)) { for (a, b) in [(a, b), (b, a)] { if let Some(&q) = mid.get(&pair(a, m)) { tie(q, vec![(a, 0.375), (m, 0.75), (b, -0.125)]); } } }
        else { tie(m, vec![(a, 0.5), (b, 0.5)]); for (a, b) in [(a, b), (b, a)] { if let Some(&q) = mid.get(&pair(a, m)) { tie(q, vec![(a, 0.75), (b, 0.25)]); } } }
    }
    for (q, l) in whole.iter().zip(&wide) {
        if q[2] == q[3] {   // three corners: the six shape functions of a face that bends
            let e = [mid[&pair(q[0], q[1])], mid[&pair(q[1], q[2])], mid[&pair(q[2], q[0])]];
            for i in 0..3 { let j = (i + 1) % 3; if let Some(&n) = mid.get(&pair(e[i], e[j])) { let mut c = [0.25; 3]; c[j] = 0.5; let mut w = Vec::new(); for k in 0..3 { w.push((q[k], c[k] * (2.0 * c[k] - 1.0))); w.push((e[k], 4.0 * c[k] * c[(k + 1) % 3])); } tie(n, w); } }
            continue;
        }
        let e = [0, 1, 2, 3].map(|i| mid.get(&pair(q[i], q[(i + 1) % 4])).copied()); let c = l[0][2];
        let at = |u: f64, v: f64| { let b = [(1.0 - u) * (1.0 - v), (1.0 + u) * (1.0 - v), (1.0 + u) * (1.0 + v), (1.0 - u) * (1.0 + v)]; let s = [(1.0 - u * u) * (1.0 - v), (1.0 + u) * (1.0 - v * v), (1.0 - u * u) * (1.0 + v), (1.0 - u) * (1.0 - v * v)]; let mut w: Vec<(u32, f64)> = Vec::new();
            for i in 0..4 { let mut n = 0.25 * b[i]; for j in [i, (i + 3) % 4] { if e[j].is_some() { n -= 0.25 * s[j]; } } w.push((q[i], n)); if let Some(m) = e[i] { w.push((m, 0.5 * s[i])); } } w };
        tie(c, at(0.0, 0.0)); for (i, (u, v)) in [(0.0, -0.5), (0.5, 0.0), (0.0, 0.5), (-0.5, 0.0)].into_iter().enumerate() { if let Some(&n) = mid.get(&pair(c, l[i][1])) { tie(n, at(u, v)); } }
    }
    let out = rows.iter().map(|r| { let mut o = [r[0]; 20]; o[..8].copy_from_slice(r); for (i, q) in sides(kind(r)).iter().enumerate() { if let Some(&m) = mid.get(&pair(r[q[0]], r[q[1]])) { o[8 + i] = m; } } o }).collect();
    let mut ties: Vec<(u32, Vec<(u32, f64)>)> = ties.into_iter().collect(); ties.sort_by_key(|q| q.0); inner.sort(); inner.dedup(); Joined { rows: out, ties, inner }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hexmesh::{fill, Want};
    fn bar(turned: f64) -> Surface {
        let (a, b, c) = (4.0, 1.0, 1.0); let p: Vec<V3> = (0..8).map(|i| [if i & 1 == 1 { a } else { 0.0 }, if i & 2 == 2 { b } else { 0.0 }, if i & 4 == 4 { c } else { 0.0 }]).map(|q: V3| { let (s, k) = turned.sin_cos(); let r = [q[0] * k - q[1] * s, q[0] * s + q[1] * k, q[2]]; [r[0], r[1] * k - r[2] * s, r[1] * s + r[2] * k] }).collect();
        Surface::new(p, vec![[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]])
    }
    /// The seams of a bar cut finer about one end: the volume stays, every tie gives back the place of its node and passes on whole weights, no node is tied to a tied one,
    /// and what is left of the faces closes round the body.
    #[test]
    fn the_seams_close_and_the_ties_give_the_place() {
        for turned in [0.0, 0.3] { for times in [2, 4] {
            let s = bar(turned); let mut m = fill(&s, &Want { size: 0.26, most: 100_000, turn: stl::TURN }).unwrap(); let vol = |m: &Solid| m.rows.iter().map(|r| volume(&place(&m.x, r), kind(r))).sum::<f64>(); let v0 = vol(&m);
            let at = [[0.0, 0.0, 0.0, 1.3]]; let (hv, n) = refine(&mut m, &s, 0.26, stl::TURN, &Zone { at: &at, edge: 0.0 }, times, 100_000).unwrap(); assert!(n > 10); assert!((vol(&m) - v0).abs() < 2e-3 * v0, "volume {} {}", vol(&m), v0);
            let j = join(&mut m.x, &m.rows, &hv); assert!(!j.ties.is_empty()); let tied: HashSet<u32> = j.ties.iter().map(|q| q.0).collect();
            for (n, l) in &j.ties { let mut p = [0.0; 3]; let mut w = 0.0; for q in l { assert!(!tied.contains(&q.0)); p = along(p, m.x[q.0 as usize], q.1); w += q.1; } assert!((w - 1.0).abs() < 1e-12 && dist(p, m.x[*n as usize]) < 1e-9, "node {} {:?} off by {}", n, l, dist(p, m.x[*n as usize])); }
            let inner: HashSet<[u32; 4]> = j.inner.iter().copied().collect(); let mut a = [0.0; 3]; let mut v = 0.0;
            for (e, f) in skin(&m.rows) { let r = &m.rows[e as usize]; let f = faces(kind(r))[f as usize]; if inner.contains(&face_key(r, &f)) { continue; } let p = f.map(|i| m.x[r[i] as usize]); let n = mul(cross(sub(p[2], p[0]), sub(p[3], p[1])), 0.5); a = add(a, n); v += dot(n, mul(add(add(p[0], p[1]), add(p[2], p[3])), 1.0 / 12.0)); }
            assert!(len(a) < 1e-9 && (v - vol(&m)).abs() < 0.02 * v0, "skin {:?} {} {}", a, v, vol(&m));
        } }
    }
    fn model(m: &mut Solid, hv: &Halves) -> crate::model3s::Model3s {
        let j = join(&mut m.x, &m.rows, hv); let mat = crate::element::Mat { e: 1000.0, nu: 0.3, t: 0.0, rho: 1.0, lam: None, wall: false }; let conn: Vec<u32> = j.rows.iter().flat_map(|r| *r).collect(); let mut o = crate::model3s::Model3s::new(3, m.x.iter().flat_map(|p| *p).collect(), conn, Vec::new(), vec![mat], 0.0);
        let (mut n, mut s, mut to, mut w) = (Vec::new(), vec![0u32], Vec::new(), Vec::new()); for (q, l) in &j.ties { n.push(*q); for k in l { to.push(k.0); w.push(k.1); } s.push(to.len() as u32); } if !n.is_empty() { o.ties = crate::model3s::Ties::new(m.x.len(), &o.conn, &n, &s, &to, &w); assert!(o.ties.is_some()); } o
    }
    /// An even strain leaves no force at any node inside, tied or not: the cells of two sizes pull and push as one body along the seams. And a bar cut finer at its foot bends as beam theory says.
    #[test]
    fn an_even_strain_passes_the_seams_and_a_bar_bends_right() {
        for (turned, times) in [(0.0, 1), (0.0, 2), (0.3, 1), (0.3, 2), (0.3, 4)] {
            let s = bar(turned); let mut m = fill(&s, &Want { size: 0.26, most: 100_000, turn: stl::TURN }).unwrap(); let at = [[0.0, 0.0, 0.0, 1.3], [2.0, 1.0, 1.0, 0.8]];
            let hv = if times > 1 { refine(&mut m, &s, 0.26, stl::TURN, &Zone { at: &at, edge: 0.0 }, times, 100_000).unwrap().0 } else { Halves::default() }; let on = m.on.clone(); let o = model(&mut m, &hv);
            let g = [[1.0, 0.4, -0.3], [0.2, -0.7, 0.5], [0.6, 0.1, 0.3]]; let u: Vec<f64> = m.x.iter().flat_map(|p| [dot(g[0], *p), dot(g[1], *p), dot(g[2], *p)]).collect(); let f = o.internal(&u); let most = f.iter().fold(0f64, |a, v| a.max(v.abs()));
            let mut skin1: HashSet<u32> = HashSet::new(); for (n, v) in on.iter().enumerate() { if *v > 0 { skin1.insert(n as u32); } } for r in o.conn.chunks(20) { for (i, q) in sides(kind(r)).iter().enumerate() { if skin1.contains(&r[q[0]]) && skin1.contains(&r[q[1]]) { skin1.insert(r[8 + i]); } } }
            for n in 0..m.x.len() { if !skin1.contains(&(n as u32)) { for d in 0..3 { assert!(f[3 * n + d].abs() < 1e-9 * most, "{} {}: node {} at {:?}, {} of {}", turned, times, n, m.x[n], f[3 * n + d], most); } } }
            // held at one end, pushed at the other
            let (q, k) = f64::sin_cos(turned); let along_bar = |p: V3| p[0] * k + (p[1] * k + p[2] * q) * q; let nt = 3 * m.x.len(); let mut fix = vec![0u8; nt]; let mut p = vec![0.0; nt]; let end: Vec<usize> = (0..m.x.len()).filter(|&n| along_bar(m.x[n]) > 4.0 - 1e-6).collect();
            for n in 0..m.x.len() { if along_bar(m.x[n]) < 1e-6 { for d in 0..3 { fix[3 * n + d] = 1; } } } for &n in &end { p[3 * n] = -q * 0.0; p[3 * n + 1] = -q / end.len() as f64; p[3 * n + 2] = k / end.len() as f64; }
            let r = o.solve(&fix, &p, &crate::model3s::Opts { cap: 0.0, method: 0, mem: 1e9, rtol: 1e-10 }, &mut |_, _| true).map_err(|e| e.0).unwrap(); let tip = end.iter().map(|&n| -q * r.u[3 * n + 1] + k * r.u[3 * n + 2]).sum::<f64>() / end.len() as f64;
            let theory = 64.0 / (3.0 * 1000.0 / 12.0) + 4.0 / (1000.0 / 2.6 * 5.0 / 6.0); println!("{} {}: {} cells, tip {:.5} theory {:.5} left {:e}", turned, times, m.rows.len(), tip, theory, r.residual); assert!((tip / theory - 1.0).abs() < 0.03);
            let sum: f64 = (0..m.x.len()).map(|n| -q * r.r[3 * n + 1] + k * r.r[3 * n + 2]).sum(); assert!((sum + 1.0).abs() < 1e-6, "carried {}", sum);
        }
    }
}
