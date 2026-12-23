//! Fills a closed surface with cells: bricks wherever they fit, and wedges, pyramids and tetrahedra where the surface cuts across.
//!
//! 1. A lattice of boxes is laid over the body. Its planes run through the large flat faces of the shape that lie square to it, so a body
//!    made of boxes comes out in bricks alone.
//! 2. Every lattice node is told in or out. Where a side of the lattice leaves the body, the nearer of its two ends is moved onto the
//!    surface, first those near the sharp corners and creases of the shape, onto them. After that no side runs from in to out: each node is
//!    in, on the surface, or out.
//! 3. A box keeps the corners that are in or on. With all eight it is a brick; with fewer it is what those corners span, split into
//!    wedges, pyramids and tetrahedra. A face of the lattice then has four corners left (a face of four), three (one triangle), or no
//!    face at all, and that is the same seen from both sides: neighbours always fit, without any rule for them to agree on.
//! 4. The nodes near the surface are moved, along it where they lie on it, to better the shape of the worst cells.
use crate::sort;
use crate::cells::*;
use crate::geom::*;
use crate::stl;
use std::collections::HashMap;

/// size: the length of a cell's side. angle: from which turn on a side of the drawing counts as sharp (radians). most: how many lattice nodes at most.
pub struct Want { pub size: f64, pub angle: f64, pub most: usize }
/// x: the nodes; rows: the cells (see cells.rs); on: 0 a node inside, 1 on the surface, 2 on a crease, 3 at a corner of the drawing.
pub struct Solid { pub x: Vec<V3>, pub rows: Vec<[u32; 8]>, pub on: Vec<u8>, pub left_out: usize, pub pieces: usize, pub peeled: usize, pub mended: usize }
#[derive(Debug, PartialEq, Clone, Copy)] pub enum Fault { TooMany(usize), Nothing }

const IN: u8 = 1; const ON: u8 = 2; const OUT: u8 = 0;
/// the corners of a box, in the brick's order
const C: [[usize; 3]; 8] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
fn apart(a: usize, b: usize) -> usize { (0..3).filter(|&k| C[a][k] != C[b][k]).count() }
fn at_unit(i: usize) -> V3 { [C[i][0] as f64, C[i][1] as f64, C[i][2] as f64] }

/// The planes of the lattice along axis k: the ends of the body, its large flat faces square to the axis, and even steps between.
fn planes(s: &Surface, k: usize, h: f64) -> Vec<f64> {
    let (lo, hi) = s.bounds(); let mut flat: Vec<(f64, f64)> = Vec::new();
    for i in 0..s.t.len() { let w = s.wide(i); let l = len(w); if l > 0.0 && w[k].abs() > 0.99999 * l { let q = s.tri(i); flat.push(((q[0][k] + q[1][k] + q[2][k]) / 3.0, l / 2.0)); } }
    sort::by(&mut flat, |a, b| a.0 < b.0);
    let mut group: Vec<(f64, f64)> = Vec::new(); for (c, a) in flat { match group.last_mut() { Some(g) if c - g.0 < 1e-4 * h => g.1 += a, _ => group.push((c, a)) } }
    sort::by(&mut group, |a, b| b.1 < a.1);
    let mut take = vec![lo[k], hi[k]];
    // two large faces close together are the two sides of a plate and both count; a small one gives way
    for (c, a) in group { if a < 0.25 * h * h { break; } let room = if a > 4.0 * h * h { 0.1 * h } else { 0.4 * h }; if take.iter().all(|t| (t - c).abs() >= room) { take.push(c); } }
    sort::up(&mut take);
    let mut out = vec![take[0]]; for w in take.windows(2) { let n = ((w[1] - w[0]) / h).round().max(1.0) as usize; for i in 1..=n { out.push(if i == n { w[1] } else { w[0] + (w[1] - w[0]) * i as f64 / n as f64 }); } }
    out
}

/// The ways to split the corners that a box keeps into cells, as rows of seats 0 to 7 of the box; 8 stands for a node of its own in the middle.
fn ways(mask: u8) -> Vec<Vec<[u8; 8]>> {
    let kept: Vec<usize> = (0..8).filter(|&i| mask >> i & 1 == 1).collect(); let gone: Vec<usize> = (0..8).filter(|&i| mask >> i & 1 == 0).collect();
    let pos = |i: u8| if i == 8 { [0.5; 3] } else { at_unit(i as usize) };
    let tet = |a: usize, b: usize, c: usize, d: usize| -> Option<[u8; 8]> { let v = six(at_unit(a), at_unit(b), at_unit(c), at_unit(d)); let (a, b, c, d) = (a as u8, b as u8, c as u8, d as u8); if v > 0.5 { Some([a, b, c, c, d, d, d, d]) } else if v < -0.5 { Some([a, c, b, b, d, d, d, d]) } else { None } };
    let fan = |f: &[usize; 4], top: u8| -> [u8; 8] { let q = [f[0] as u8, f[1] as u8, f[2] as u8, f[3] as u8]; if six(pos(q[0]), pos(q[1]), pos(q[2]), pos(top)) > 0.0 { [q[0], q[1], q[2], q[3], top, top, top, top] } else { [q[0], q[3], q[2], q[1], top, top, top, top] } };
    let whole = |f: &&[usize; 4]| f.iter().all(|i| kept.contains(i));
    match kept.len() {
        8 => vec![vec![[0, 1, 2, 3, 4, 5, 6, 7]]],
        7 => {   // a corner cut off: from a node in the middle a pyramid on every whole face, a tetrahedron on every triangle
            let mut rows = Vec::new(); let g = gone[0]; let near: Vec<usize> = (0..8).filter(|&i| apart(i, g) == 1).collect(); let mid = |a: usize, b: usize, c: usize| -> [u8; 8] { let (a, b, c) = (a as u8, b as u8, c as u8); if six(pos(a), pos(b), pos(c), [0.45; 3]) * if g == 6 { 1.0 } else { 0.0 } > 0.0 { [a, b, c, c, 8, 8, 8, 8] } else { let m = pos(8); let o = at_unit(g); let m = along(m, sub(m, o), 0.1); if six(pos(a), pos(b), pos(c), m) > 0.0 { [a, b, c, c, 8, 8, 8, 8] } else { [a, c, b, b, 8, 8, 8, 8] } } };
            for f in faces(HEX) { if whole(&f) { rows.push(fan(f, 8)); } else { let l: Vec<usize> = f.iter().copied().filter(|&i| i != g).collect(); rows.push(mid(l[0], l[1], l[2])); } }
            rows.push(mid(near[0], near[1], near[2])); vec![rows]
        }
        6 if apart(gone[0], gone[1]) == 1 => {   // an edge cut off: a wedge
            let k = (0..3).find(|&k| C[gone[0]][k] != C[gone[1]][k]).unwrap(); let (mut a, b): (Vec<usize>, Vec<usize>) = kept.iter().partition(|&&i| C[i][k] == 0); let _ = &b;
            let up = |i: usize| (0..8).find(|&j| (0..3).all(|q| if q == k { C[j][q] == 1 } else { C[j][q] == C[i][q] })).unwrap();
            if six(at_unit(a[0]), at_unit(a[1]), at_unit(a[2]), at_unit(up(a[0]))) < 0.0 { a.swap(1, 2); }
            let b: Vec<usize> = a.iter().map(|&i| up(i)).collect();
            vec![vec![[a[0] as u8, a[1] as u8, a[2] as u8, a[2] as u8, b[0] as u8, b[1] as u8, b[2] as u8, b[2] as u8]]]
        }
        6 if apart(gone[0], gone[1]) == 2 => {   // two corners across a face: a pyramid under one of the two left there, and two tetrahedra
            let f = faces(HEX).iter().find(whole).unwrap(); let top: Vec<usize> = kept.iter().copied().filter(|i| !f.contains(i)).collect(); let mut out = Vec::new();
            for (p, q) in [(top[0], top[1]), (top[1], top[0])] { let foot = *f.iter().find(|&&i| apart(i, q) == 1).unwrap(); let mut rows = vec![fan(f, p as u8)]; for &n in f.iter() { if apart(n, foot) == 1 { rows.push(tet(foot, n, p, q).unwrap()); } } out.push(rows); }
            out
        }
        4 => tet(kept[0], kept[1], kept[2], kept[3]).map(|t| vec![vec![t]]).unwrap_or_default(),
        0..=3 => Vec::new(),
        _ => {
            if let Some(f) = faces(HEX).iter().find(whole) { let p = *kept.iter().find(|i| !f.contains(i)).unwrap(); return vec![vec![fan(f, p as u8)]]; }   // three corners of one face cut off: a pyramid
            // five corners, or six with two opposite ones cut off: every way to split them into tetrahedra that fill what they span
            let mut all: Vec<[usize; 4]> = Vec::new(); let n = kept.len();
            for a in 0..n { for b in a + 1..n { for c in b + 1..n { for d in c + 1..n { let q = [kept[a], kept[b], kept[c], kept[d]]; if tet(q[0], q[1], q[2], q[3]).is_some() { all.push(q); } } } } }
            let good = |set: &[[usize; 4]]| -> bool {   // each triangle belongs to two of them, one on either side, or has all corners on one side
                let mut tri: HashMap<[usize; 3], Vec<usize>> = HashMap::new();
                for q in set { for o in 0..4 { let mut f: Vec<usize> = (0..4).filter(|&i| i != o).map(|i| q[i]).collect(); sort::up(&mut f); tri.entry([f[0], f[1], f[2]]).or_default().push(q[o]); } }
                tri.iter().all(|(f, o)| { let v = |i: usize| six(at_unit(f[0]), at_unit(f[1]), at_unit(f[2]), at_unit(i)); if o.len() == 2 { v(o[0]) * v(o[1]) < 0.0 } else { o.len() == 1 && kept.iter().all(|&i| v(i) * v(o[0]) > -1e-9) } })
            };
            let mut out = Vec::new(); let m = all.len();
            for bits in 1u32..(1 << m) { let c = bits.count_ones(); if !(2..=4).contains(&c) { continue; } let set: Vec<[usize; 4]> = (0..m).filter(|&i| bits >> i & 1 == 1).map(|i| all[i]).collect(); if good(&set) { out.push(set.iter().map(|q| tet(q[0], q[1], q[2], q[3]).unwrap()).collect()); } }
            out
        }
    }
}

/// The creases of the drawing as straight pieces, with a tree over them, and its corners.
pub struct Creases { pub seg: Vec<[V3; 2]>, tree: Tree, pub corner: Vec<V3> }
impl Creases {
    pub fn new(s: &Surface, angle: f64) -> Creases {
        let e = stl::sharp(&s.v, &s.t, angle); let mut at: HashMap<u32, Vec<u32>> = HashMap::new(); for q in &e { at.entry(q[0]).or_default().push(q[1]); at.entry(q[1]).or_default().push(q[0]); }
        let mut c: Vec<u32> = at.iter().filter(|(i, l)| { if l.len() != 2 { return true; } let p = s.v[**i as usize]; dot(unit(sub(s.v[l[0] as usize], p)), unit(sub(s.v[l[1] as usize], p))) > -0.75 }).map(|(i, _)| *i).collect(); sort::up(&mut c);
        let seg: Vec<[V3; 2]> = e.iter().map(|q| [s.v[q[0] as usize], s.v[q[1] as usize]]).collect();
        let tree = Tree::new(seg.len(), |i| { let [a, b] = seg[i]; ([a[0].min(b[0]), a[1].min(b[1]), a[2].min(b[2])], [a[0].max(b[0]), a[1].max(b[1]), a[2].max(b[2])]) });
        Creases { seg, tree, corner: c.iter().map(|&i| s.v[i as usize]).collect() }
    }
    pub fn near(&self, p: V3, far: f64) -> Option<(V3, u32, f64)> { self.tree.nearest(p, far * far, |i| { let [a, b] = self.seg[i as usize]; dist2(p, on_segment(p, a, b).0) }).map(|(i, d)| { let [a, b] = self.seg[i as usize]; (on_segment(p, a, b).0, i, d.sqrt()) }) }
}

/// The lattice with what is known of its nodes: in, on or out, where a node on the surface has moved to, and how firmly it is held there (1 on the surface, 2 on a crease, 3 at a corner).
struct Lattice<'a> { s: &'a Surface, g: [Vec<f64>; 3], n: [usize; 3], h: f64, st: Vec<u8>, was: Vec<u8>, x: HashMap<u32, V3>, lev: HashMap<u32, u8>, ways: Vec<Vec<Vec<[u8; 8]>>> }
/// What a box keeps: its corners' numbers and places (the ninth is a node of its own), the way it is split, what its cells cost by their shape, and their volume.
struct Look<'b> { c: [usize; 8], p: [V3; 9], rows: &'b [[u8; 8]], cost: f64, vol: f64 }
impl<'a> Lattice<'a> {
    #[inline] fn id(&self, q: [usize; 3]) -> usize { q[0] + self.n[0] * (q[1] + self.n[1] * q[2]) }
    #[inline] fn ijk(&self, i: usize) -> [usize; 3] { let n = &self.n; [i % n[0], i / n[0] % n[1], i / (n[0] * n[1])] }
    #[inline] fn home(&self, i: usize) -> V3 { let q = self.ijk(i); [self.g[0][q[0]], self.g[1][q[1]], self.g[2][q[2]]] }
    #[inline] fn at(&self, i: usize) -> V3 { if self.st[i] == ON { if let Some(p) = self.x.get(&(i as u32)) { return *p; } } self.home(i) }
    /// The box whose first corner is q; None when it keeps nothing.
    fn look(&self, q: [usize; 3]) -> Option<Look<'_>> {
        let mut mask = 0u8; let mut inner = 0; let mut c = [0usize; 8]; let i0 = self.id(q); let (a, b) = (self.n[0], self.n[0] * self.n[1]);
        for (k, d) in C.iter().enumerate() { let i = i0 + d[0] + a * d[1] + b * d[2]; c[k] = i; if self.st[i] != OUT { mask |= 1 << k; } if self.st[i] == IN { inner += 1; } }
        let w = &self.ways[mask as usize]; if w.is_empty() { return None; }
        let mut p = [[0.0; 3]; 9]; for k in 0..8 { p[k] = if mask == 255 && inner == 8 { self.home(c[k]) } else { self.at(c[k]) }; }
        if inner == 8 { return Some(Look { c, p, rows: &w[0], cost: 0.0, vol: 0.0 }); }
        let mut m = [0.0; 3]; for k in 0..8 { if mask >> k & 1 == 1 { m = add(m, p[k]); } } m = mul(m, 1.0 / mask.count_ones() as f64);
        // no corner inside: a box in a thin wall, or one that lies outside or flat in the surface
        if inner == 0 && (self.s.winds(m, 1e-6 * self.h) <= 0 || self.s.near(m, 0.04 * self.h).is_some()) { return None; }
        p[8] = m; if mask.count_ones() == 7 { let g = (0..8).find(|&b| mask >> b & 1 == 0).unwrap(); let o = (0..8).find(|&b| apart(b, g) == 3).unwrap(); p[8] = along(m, sub(p[o], m), 0.12); }
        let mut best: Option<Look> = None;
        for set in w {
            let (mut sum, mut vol) = (0.0, 0.0);
            for r in set { let mut z = [[0.0; 3]; 8]; let mut rr = [0u32; 8]; for b in 0..8 { z[b] = p[r[b] as usize]; rr[b] = r[b] as u32; } let k = kind(&rr); sum += cost(shape(&z, k)); vol += volume(&z, k); }
            if best.as_ref().map_or(true, |b| sum < b.cost) { best = Some(Look { c, p, rows: set, cost: sum, vol }); }
        }
        best
    }
    /// Cost and volume of the boxes round the given nodes, each box once.
    fn round(&self, nodes: &[usize]) -> (f64, f64) {
        let mut bx: [usize; 56] = [usize::MAX; 56]; let mut m = 0;
        for &i in nodes { let q = self.ijk(i); for d in C { let r = [(q[0] + d[0]).wrapping_sub(1), (q[1] + d[1]).wrapping_sub(1), (q[2] + d[2]).wrapping_sub(1)]; if (0..3).any(|k| r[k] >= self.n[k] - 1) { continue; } let b = self.id(r); if !bx[..m].contains(&b) && m < 56 { bx[m] = b; m += 1; } } }
        let (mut c, mut v) = (0.0, 0.0);
        for &b in &bx[..m] { let r = self.ijk(b); if let Some(l) = self.look(r) { c += l.cost; v += if l.cost == 0.0 && l.vol == 0.0 { let m = |k: usize| self.g[k][r[k] + 1] - self.g[k][r[k]]; m(0) * m(1) * m(2) } else { l.vol }; } }
        (c, v)
    }
    /// Whether node i can be moved onto the surface; its place there is worked out when it was not known.
    fn can(&mut self, i: usize) -> bool { let e = i as u32; if self.x.contains_key(&e) { return true; } match self.s.near(self.home(i), 0.62 * self.h) { Some((p, _, _)) => { self.x.insert(e, p); self.lev.insert(e, 1); true } None => false } }
    fn beside(&self, i: usize, mut f: impl FnMut(usize)) { let q = self.ijk(i); let step = [1, self.n[0], self.n[0] * self.n[1]]; for k in 0..3 { if q[k] > 0 { f(i - step[k]); } if q[k] + 1 < self.n[k] { f(i + step[k]); } } }
    /// Goes over the nodes on and next to the surface and tries for each whether the boxes round it are better shaped with it moved onto the surface or left where it was.
    /// It may only be left where none of its neighbours is on the other side; those that are, are moved onto the surface in its place.
    fn choose(&mut self) {
        let mut l: Vec<u32> = Vec::new(); for i in 0..self.st.len() { if self.st[i] == ON { l.push(i as u32); let mut near = [0usize; 6]; let mut m = 0; self.beside(i, |j| { near[m] = j; m += 1; }); for &j in &near[..m] { if self.st[j] != ON { l.push(j as u32); } } } }
        sort::up(&mut l); l.dedup();
        for _ in 0..4 {
            let mut turned = 0;
            for &e in &l {
                let i = e as usize; if self.lev.get(&e).map_or(false, |&v| v > 1) { continue; }
                let now = self.st[i]; if self.round(&[i]).0 < 2.0 { continue; }
                let mut set = [i, 0, 0, 0, 0, 0, 0]; let mut m = 1;
                if now == ON { let w = self.was[i]; let mut far = [0usize; 6]; let mut f = 0; self.beside(i, |j| if self.st[j] != ON && self.st[j] != w { far[f] = j; f += 1; }); if !far[..f].iter().all(|&j| self.can(j)) { continue; } for &j in &far[..f] { set[m] = j; m += 1; } }
                else if !self.can(i) { continue; }
                let (c0, v0) = self.round(&set[..m]); let mut old = [0u8; 7]; for k in 0..m { old[k] = self.st[set[k]]; self.st[set[k]] = ON; } if now == ON { self.st[i] = self.was[i]; }
                let (c1, v1) = self.round(&set[..m]);
                if c1 < 0.9 * c0 - 0.2 && (v1 - v0).abs() < 0.15 * self.h * self.h * self.h { turned += 1; } else { for k in 0..m { self.st[set[k]] = old[k]; } }
            }
            if turned == 0 { break; }
        }
    }
}

pub fn fill(s: &Surface, w: &Want) -> Result<Solid, Fault> {
    let h = w.size; let g = [planes(s, 0, h), planes(s, 1, h), planes(s, 2, h)]; let n = [g[0].len(), g[1].len(), g[2].len()];
    let nn = n[0] * n[1] * n[2]; if nn > w.most { return Err(Fault::TooMany(nn)); }
    let step = [1usize, n[0], n[0] * n[1]]; let id = |q: [usize; 3]| q[0] + n[0] * (q[1] + n[1] * q[2]); let ijk = |i: usize| [i % n[0], i / n[0] % n[1], i / (n[0] * n[1])];
    let pos = |i: usize| { let q = ijk(i); [g[0][q[0]], g[1][q[1]], g[2][q[2]]] }; let hair = 1e-6 * h;
    // 1. in or out, along the lines of x
    let mut st = vec![OUT; nn]; let mut cr = Vec::new();
    for k in 0..n[2] { for j in 0..n[1] {
        s.crossings(0, [0.0, g[1][j], g[2][k]], hair, &mut cr); let (mut c, mut wind) = (0, 0);
        for i in 0..n[0] { while c < cr.len() && cr[c].0 < g[0][i] + hair { wind += cr[c].1; c += 1; } if wind > 0 { st[id([i, j, k])] = IN; } }
    } }
    // where the sides of the lattice cross the surface: how far each end is from it, as a part of the side; the least over a node's sides
    let mut cut: HashMap<(u32, u8), f32> = HashMap::new();
    for k in 0..3 {
        let (u, v) = ((k + 1) % 3, (k + 2) % 3);
        for b in 0..n[v] { for a in 0..n[u] {
            let mut q = [0; 3]; q[u] = a; q[v] = b; let i0 = id(q); if (1..n[k]).all(|c| st[i0 + c * step[k]] == st[i0]) { continue; }
            let mut p = [0.0; 3]; p[u] = g[u][a]; p[v] = g[v][b]; s.crossings(k, p, hair, &mut cr);
            for c in 0..n[k] - 1 {
                let i = i0 + c * step[k]; if st[i] == st[i + step[k]] { continue; }
                let (lo, hi) = (g[k][c], g[k][c + 1]); let enter = st[i] == OUT;   // the crossing that lets the line in, or out, nearest to the end inside
                let mut best = None; for q in cr.iter() { if q.0 >= lo - hair && q.0 <= hi + hair && (q.1 > 0) == enter { if enter { best = Some(q.0); } else if best.is_none() { best = Some(q.0); } } }
                let t = best.map(|x| (x - lo) / (hi - lo)).unwrap_or_else(|| { let d = |i: usize| s.near(pos(i), 2.0 * h).map_or(2.0 * h, |q| q.2); let (a, b) = (d(i), d(i + step[k])); a / (a + b).max(1e-300) });
                cut.insert((i as u32, k as u8), t.clamp(0.0, 1.0) as f32);
            }
        } }
    }
    let was = st.clone();
    // 2. the corners and creases of the drawing take the nodes nearest to them
    let cs = Creases::new(s, w.angle); let mut x: HashMap<u32, V3> = HashMap::new(); let mut lev: HashMap<u32, u8> = HashMap::new();
    let cell_of = |p: V3| -> [usize; 3] { let mut q = [0; 3]; for k in 0..3 { q[k] = g[k].partition_point(|&v| v <= p[k]).clamp(1, n[k] - 1) - 1; } q };
    let far_enough = |x: &HashMap<u32, V3>, lev: &HashMap<u32, u8>, i: usize, p: V3, room: f64| -> bool {
        let q = ijk(i); for dz in 0..5 { for dy in 0..5 { for dx in 0..5 { let r = [(q[0] + dx).wrapping_sub(2), (q[1] + dy).wrapping_sub(2), (q[2] + dz).wrapping_sub(2)]; if (0..3).any(|k| r[k] >= n[k]) { continue; } let j = id(r) as u32; if lev.get(&j).map_or(false, |&l| l >= 2) && dist(x[&j], p) < room { return false; } } } }
        true
    };
    for c in &cs.corner {
        let q = cell_of(*c); let mut best = (usize::MAX, f64::INFINITY);
        for d in C { let i = id([q[0] + d[0], q[1] + d[1], q[2] + d[2]]); let e = dist2(pos(i), *c); if e < best.1 && !x.contains_key(&(i as u32)) { best = (i, e); } }
        if best.0 != usize::MAX && far_enough(&x, &lev, best.0, *c, 0.45 * h) { x.insert(best.0 as u32, *c); lev.insert(best.0 as u32, 3); }
    }
    if !cs.seg.is_empty() {
        let mut near: HashMap<u32, (f64, V3)> = HashMap::new();
        for [a, b] in &cs.seg {   // the nodes of the boxes that a crease runs through
            let m = (dist(*a, *b) / (0.3 * h)).ceil().max(1.0) as usize;
            for t in 0..=m { let q = cell_of(along(*a, sub(*b, *a), t as f64 / m as f64)); for d in C { let i = id([q[0] + d[0], q[1] + d[1], q[2] + d[2]]); near.entry(i as u32).or_insert_with(|| { let p = pos(i); let (c, _, e) = cs.near(p, 4.0 * h).unwrap(); (e, c) }); } }
        }
        let mut l: Vec<(u32, f64, V3)> = near.into_iter().map(|(i, (d, c))| (i, d, c)).collect(); sort::by(&mut l, |a, b| (a.1, a.0) < (b.1, b.0));
        for (reach, room) in [(0.55, 0.55), (0.87, 0.8)] { for &(i, d, c) in &l { if d <= reach * h && !x.contains_key(&i) && far_enough(&x, &lev, i as usize, c, room * h) { x.insert(i, c); lev.insert(i, 2); } } }
    }
    for &i in x.keys() { st[i as usize] = ON; }
    // then every side that still runs from in to out moves its nearer end onto the surface
    let mut l: Vec<(f32, u32, u32, u8, bool)> = cut.iter().map(|(&(i, k), &t)| (t.min(1.0 - t), if t <= 0.5 { i } else { i + step[k as usize] as u32 }, i, k, t <= 0.5)).collect();
    sort::by(&mut l, |a, b| (a.0, a.1, a.3) < (b.0, b.1, b.3));
    for (_, e, i, k, _) in l { let j = i as usize + step[k as usize]; if st[i as usize] != ON && st[j] != ON { st[e as usize] = ON; if let Some((p, _, _)) = s.near(pos(e as usize), 2.0 * h) { x.insert(e, p); lev.insert(e, 1); } } }
    // a node inside that lies on the surface to begin with (at the ends of the lattice there is no side to show it)
    for k in 0..3 { for side in [0, n[k] - 1] { let (u, v) = ((k + 1) % 3, (k + 2) % 3); for b in 0..n[v] { for a in 0..n[u] { let mut q = [0; 3]; q[k] = side; q[u] = a; q[v] = b; let i = id(q); if st[i] == IN { if let Some((p, _, _)) = s.near(pos(i), h) { st[i] = ON; x.insert(i as u32, p); lev.insert(i as u32, 1); } } } } } }
    // which nodes had better stay where they were
    let mut la = Lattice { s, g, n, h, st, was, x, lev, ways: (0..256).map(|m| ways(m as u8)).collect() }; drop(cut); la.choose();
    // 3. what every box keeps
    let mut rows: Vec<[u32; 8]> = Vec::new(); let mut nx: Vec<V3> = Vec::new(); let mut on: Vec<u8> = Vec::new(); let mut num = vec![u32::MAX; nn];
    for k in 0..n[2] - 1 { for j in 0..n[1] - 1 { for i in 0..n[0] - 1 {
        let l = match la.look([i, j, k]) { Some(l) => l, None => continue }; let mut own = u32::MAX;
        for r in l.rows { let mut row = [0u32; 8]; for b in 0..8 { let q = r[b] as usize;
            row[b] = if q == 8 { if own == u32::MAX { own = nx.len() as u32; nx.push(l.p[8]); on.push(0); } own } else { let q = l.c[q]; if num[q] == u32::MAX { num[q] = nx.len() as u32; nx.push(la.at(q)); on.push(if la.st[q] == ON { la.lev.get(&(q as u32)).copied().unwrap_or(1) } else { 0 }); } num[q] };
        } rows.push(row); }
    } } }
    drop(num); drop(la);
    if rows.is_empty() { return Err(Fault::Nothing); }
    let mut m = Solid { x: nx, rows, on, left_out: 0, pieces: 1, peeled: 0, mended: 0 };
    // cells that reach across a gap: all their corners on the surface, and their middle outside it
    { let (x, on) = (&m.x, &m.on); m.rows.retain(|r| { let l = seats(kind(r)); if !l.iter().all(|&q| on[r[q] as usize] > 0) { return true; } let mut c = [0.0; 3]; for &q in l { c = add(c, x[r[q] as usize]); } let c = mul(c, 1.0 / l.len() as f64); s.winds(c, 1e-6 * h) > 0 || s.near(c, 0.1 * h).is_some() }); }
    if m.rows.is_empty() { return Err(Fault::Nothing); }
    let mut off = peel(&mut m, 0.12, h); whole(&mut m); better(&mut m, s, &cs, h, 6, None);
    for _ in 0..3 { let n = mend(&mut m, h); let q = peel(&mut m, 0.15, h); m.mended += n; off += q; if n + q == 0 { break; } whole(&mut m); better(&mut m, s, &cs, h, 6, None); }
    better(&mut m, s, &cs, h, 8, None); free(&mut m, s, &cs, h);
    // a cell that nothing unfolds, as where a gap is narrower than a cell, is left out
    for turn in 0..5 { let n = m.rows.len(); let x = &m.x; m.rows.retain(|r| { let k = kind(r); let p = place(x, r); shape(&p, k) > 0.03 && sound(&p, k) }); if m.rows.len() == n { break; } off += n - m.rows.len(); whole(&mut m); if turn < 4 { free(&mut m, s, &cs, h); } }
    m.peeled = off;
    Ok(m)
}

/// The key of a face: its corners in rising order, with the last corner of a triangle named once more.
pub fn face_key(r: &[u32; 8], f: &[usize; 4]) -> [u32; 4] { let mut q = [r[f[0]], r[f[1]], r[f[2]], r[f[3]]]; if q[2] == q[3] { q[3] = u32::MAX; } sort::up(&mut q); q }
/// The faces that belong to one cell alone: (cell, face).
pub fn skin(rows: &[[u32; 8]]) -> Vec<(u32, u8)> {
    let mut l: Vec<([u32; 4], u32, u8)> = Vec::with_capacity(rows.len() * 6);
    for (e, r) in rows.iter().enumerate() { for (f, q) in faces(kind(r)).iter().enumerate() { l.push((face_key(r, q), e as u32, f as u8)); } }
    sort::up(&mut l); let mut out = Vec::new(); let mut i = 0;
    while i < l.len() { let mut j = i + 1; while j < l.len() && l[j].0 == l[i].0 { j += 1; } if j == i + 1 { out.push((l[i].1, l[i].2)); } i = j; }
    sort::up(&mut out); out
}
fn root(p: &mut [u32], mut i: u32) -> u32 { while p[i as usize] != i { p[i as usize] = p[p[i as usize] as usize]; i = p[i as usize]; } i }
/// Cells that hang together by a corner or a side alone would swing like a hinge: such nodes are parted. Pieces that then stand alone and are small go.
fn whole(m: &mut Solid) {
    let ne = m.rows.len();
    let mut l: Vec<([u32; 4], u32)> = Vec::with_capacity(ne * 6); for (e, r) in m.rows.iter().enumerate() { for q in faces(kind(r)) { l.push((face_key(r, q), e as u32)); } }
    sort::up(&mut l); let mut par: Vec<u32> = (0..ne as u32).collect(); let mut pairs: Vec<(u32, u32, [u32; 4])> = Vec::new();
    for w in l.windows(2) { if w[0].0 == w[1].0 { pairs.push((w[0].1, w[1].1, w[0].0)); let (a, b) = (root(&mut par, w[0].1), root(&mut par, w[1].1)); par[a as usize] = b; } }
    drop(l);
    // the pieces, by volume; what is less than a hundredth of the largest goes
    let mut vol: HashMap<u32, f64> = HashMap::new(); for e in 0..ne { let r = root(&mut par, e as u32); let row = m.rows[e]; *vol.entry(r).or_default() += volume(&place(&m.x, &row), kind(&row)).abs(); }
    let top = vol.values().fold(0f64, |a, &b| a.max(b)); let keep: Vec<bool> = (0..ne).map(|e| vol[&root(&mut par, e as u32)] >= 0.01 * top).collect(); m.pieces = vol.values().filter(|&&v| v >= 0.01 * top).count(); m.left_out = keep.iter().filter(|k| !**k).count();
    // round every node, the cells that go on into each other by a face with that node on it
    let mut start = vec![0u32; m.x.len() + 1]; for r in &m.rows { for &s in seats(kind(r)) { start[r[s] as usize + 1] += 1; } } for i in 0..m.x.len() { start[i + 1] += start[i]; }
    let mut fill = start.clone(); let mut who = vec![0u32; start[m.x.len()] as usize]; for (e, r) in m.rows.iter().enumerate() { for &s in seats(kind(r)) { let q = &mut fill[r[s] as usize]; who[*q as usize] = e as u32; *q += 1; } }
    let mut link: Vec<u32> = (0..who.len() as u32).collect(); let spot = |n: u32, e: u32| -> u32 { let (a, b) = (start[n as usize] as usize, start[n as usize + 1] as usize); (a + who[a..b].binary_search(&e).unwrap()) as u32 };
    for &(a, b, k) in &pairs { for n in k { if n == u32::MAX { continue; } let (p, q) = (spot(n, a), spot(n, b)); let (p, q) = (root(&mut link, p), root(&mut link, q)); link[p as usize] = q; } }
    let nn = m.x.len(); let mut new: HashMap<u32, u32> = HashMap::new();
    for n in 0..nn {
        let (a, b) = (start[n] as usize, start[n + 1] as usize); if a == b { continue; } let first = root(&mut link, a as u32);
        for p in a..b { let r = root(&mut link, p as u32); if r == first { continue; } let id = *new.entry(r).or_insert_with(|| { m.x.push(m.x[n]); m.on.push(m.on[n]); m.x.len() as u32 - 1 }); for v in m.rows[who[p] as usize].iter_mut() { if *v == n as u32 { *v = id; } } }
    }
    let mut it = keep.iter(); m.rows.retain(|_| *it.next().unwrap());
    let mut num = vec![u32::MAX; m.x.len()]; let (mut x, mut on) = (Vec::new(), Vec::new());
    for r in m.rows.iter_mut() { for v in r.iter_mut() { let q = &mut num[*v as usize]; if *q == u32::MAX { *q = x.len() as u32; x.push(m.x[*v as usize]); on.push(m.on[*v as usize]); } *v = *q; } }
    m.x = x; m.on = on;
    // a node that no face of the skin meets lies inside, whatever it was thought to be, and one on the skin lies on it
    let mut sk = vec![false; m.x.len()]; for (e, f) in skin(&m.rows) { let r = &m.rows[e as usize]; for &s in &faces(kind(r))[f as usize] { sk[r[s] as usize] = true; } }
    for i in 0..sk.len() { if !sk[i] { m.on[i] = 0; } else if m.on[i] == 0 { m.on[i] = 1; } }
}

/// Lists of lists, one behind the other.
/// The model rows of a mesh: the eight corners, then a middle node on every side of a cell that is no brick (see cells.rs). A brick beside such a side
/// takes the same middle node, so the two stay together all along it. The middles are added behind the corners' nodes.
pub fn with_middles(x: &mut Vec<V3>, rows: &[[u32; 8]]) -> Vec<[u32; 20]> {
    let mut p: Vec<(u32, u32)> = Vec::new(); for r in rows { let k = kind(r); if k != HEX { for q in sides(k) { let (a, b) = (r[q[0]], r[q[1]]); p.push((a.min(b), a.max(b))); } } } sort::up(&mut p); p.dedup();
    let n = x.len() as u32; for &(a, b) in &p { let m = mul(add(x[a as usize], x[b as usize]), 0.5); x.push(m); }
    rows.iter().map(|r| { let mut o = [r[0]; 20]; o[..8].copy_from_slice(r); for (i, q) in sides(kind(r)).iter().enumerate() { let (a, b) = (r[q[0]], r[q[1]]); if let Ok(j) = p.binary_search(&(a.min(b), a.max(b))) { o[8 + i] = n + j as u32; } } o }).collect()
}
pub struct Lists { pub start: Vec<u32>, pub list: Vec<u32> }
impl Lists { #[inline] pub fn of(&self, i: usize) -> &[u32] { &self.list[self.start[i] as usize..self.start[i + 1] as usize] }
    pub fn from_pairs(n: usize, mut p: Vec<(u32, u32)>) -> Lists { sort::up(&mut p); p.dedup(); let mut start = vec![0u32; n + 1]; for q in &p { start[q.0 as usize + 1] += 1; } for i in 0..n { start[i + 1] += start[i]; } Lists { start, list: p.into_iter().map(|q| q.1).collect() } } }

/// Takes off cells that lie flat in the surface: all their corners on it, next to no volume, and a face to the outside. What was their inner face then is the skin.
fn peel(m: &mut Solid, least: f64, h: f64) -> usize {
    let mut gone = 0;
    loop {
        let sk = skin(&m.rows); let mut out = vec![false; m.rows.len()]; let mut any = 0;
        for (e, _) in sk {
            if out[e as usize] { continue; } let r = &m.rows[e as usize]; let k = kind(r); if k == HEX || !seats(k).iter().all(|&s| m.on[r[s] as usize] > 0) { continue; }
            let p = place(&m.x, r); if shape(&p, k) < least && volume(&p, k) < 0.03 * h * h * h { out[e as usize] = true; any += 1; }
        }
        if any == 0 { return gone; }
        gone += any; let mut i = 0; m.rows.retain(|_| { i += 1; !out[i - 1] });
    }
}
/// Mends cells that are folded because a corner lies flat in the surface with the three corners next to it. That corner is cut off, and with
/// it only what is flat: a pyramid then is a tetrahedron, a wedge a pyramid, and a brick is made anew from a node in its middle. A face of four that
/// loses a corner is two triangles from then on, so the cell on its other side is made anew too, from a node in its middle, with a
/// pyramid on every face of four and a tetrahedron on every triangle.
fn mend(m: &mut Solid, h: f64) -> usize {
    // the faces of four that are cut in two: by the key, their corners in turn, cut from the first to the third
    let mut cut: HashMap<[u32; 4], [u32; 4]> = HashMap::new(); let mut done = 0;
    let tet = |a: u32, b: u32, c: u32, d: u32| [a, b, c, c, d, d, d, d];
    for e in 0..m.rows.len() {
        let r = m.rows[e]; let k = kind(&r); if k == TET || shape(&place(&m.x, &r), k) > 0.15 { continue; }
        for &c in seats(k) {
            if k == PYRAMID && c == 4 { continue; }
            let near: Vec<usize> = sides(k).iter().filter(|q| q.contains(&c)).map(|q| if q[0] == c { q[1] } else { q[0] }).collect();
            if m.on[r[c] as usize] == 0 || near.iter().any(|&s| m.on[r[s] as usize] == 0) { continue; }
            let p = |s: usize| m.x[r[s] as usize]; let v = six(p(c), p(near[0]), p(near[1]), p(near[2])).abs() / 6.0; let l = near.iter().fold(1.0, |l, &s| l * dist(p(c), p(s))); if v > 0.03 * h * h * h || 6.0 * v > 0.2 * l { continue; }
            // the faces of four round the corner, cut between its two neighbours there
            let f: Vec<[u32; 4]> = faces(k).iter().filter(|f| f[2] != f[3] && f.contains(&c)).map(|f| { let at = (0..4).find(|&i| f[i] == c).unwrap(); let q = |i: usize| r[f[(at + i) % 4]]; [q(1), q(2), q(3), q(0)] }).collect();
            let key = |f: &[u32; 4]| { let mut q = *f; sort::up(&mut q); q };
            if f.iter().any(|f| cut.get(&key(f)).map_or(false, |g| g[0] != f[0] && g[0] != f[2])) { continue; }
            let new: Vec<[u32; 8]> = match k {
                PYRAMID => vec![tet(f[0][0], f[0][1], f[0][2], r[4])].into_iter().map(|t| if six(m.x[t[0] as usize], m.x[t[1] as usize], m.x[t[2] as usize], m.x[t[4] as usize]) < 0.0 { [t[0], t[2], t[1], t[1], t[4], t[4], t[4], t[4]] } else { t }).collect(),
                WEDGE => { let q = faces(k).iter().find(|f| f[2] != f[3] && !f.contains(&c)).unwrap(); let top = *near.iter().find(|s| !q.contains(s)).unwrap(); vec![[r[q[0]], r[q[3]], r[q[2]], r[q[1]], r[top], r[top], r[top], r[top]]] }
                _ => {
                    let o = m.x.len() as u32; let mut q = [0.0; 3]; for &s in seats(k) { if s != c { q = add(q, m.x[r[s] as usize]); } } m.x.push(mul(q, 1.0 / 7.0)); m.on.push(0); let mut l = Vec::new();
                    for f in faces(k) { if !f.contains(&c) { l.push([r[f[0]], r[f[3]], r[f[2]], r[f[1]], o, o, o, o]); } } for f in &f { l.push(tet(f[0], f[2], f[1], o)); }
                    let q = [r[near[0]], r[near[1]], r[near[2]]]; let in_front = six(m.x[q[0] as usize], m.x[q[1] as usize], m.x[q[2] as usize], m.x[o as usize]) > 0.0; l.push(if in_front { tet(q[0], q[1], q[2], o) } else { tet(q[0], q[2], q[1], o) }); l
                }
            };
            let was = shape(&place(&m.x, &r), k); if new.iter().any(|t| shape(&place(&m.x, t), kind(t)) <= was.max(0.0) + 1e-3) { if k == HEX { m.x.pop(); m.on.pop(); } continue; }
            for f in f { cut.insert(key(&f), f); } m.rows[e] = new[0]; m.rows.extend_from_slice(&new[1..]); done += 1; break;
        }
    }
    let mut new: Vec<[u32; 8]> = Vec::new(); let mut out = vec![false; m.rows.len()];
    for e in 0..m.rows.len() {
        let r = m.rows[e]; let k = kind(&r); if k == TET || !faces(k).iter().any(|f| f[2] != f[3] && cut.contains_key(&face_key(&r, f))) { continue; } out[e] = true;
        if k == PYRAMID { let f = cut[&face_key(&r, &faces(k)[0])]; let at = (0..4).find(|&i| r[i] == f[0] || r[i] == f[2]).unwrap(); let q = |i: usize| r[(at + i) % 4]; new.push(tet(q(0), q(1), q(2), r[4])); new.push(tet(q(0), q(2), q(3), r[4])); continue; }
        let c = m.x.len() as u32; let l = seats(k); let mut p = [0.0; 3]; for &s in l { p = add(p, m.x[r[s] as usize]); } m.x.push(mul(p, 1.0 / l.len() as f64)); m.on.push(0);
        for f in faces(k) {   // a face looks out, so seen from the middle its corners run the other way
            if f[2] == f[3] { new.push(tet(r[f[0]], r[f[2]], r[f[1]], c)); continue; }
            match cut.get(&face_key(&r, f)) { None => new.push([r[f[0]], r[f[3]], r[f[2]], r[f[1]], c, c, c, c]), Some(d) => { let at = (0..4).find(|&i| r[f[i]] == d[0] || r[f[i]] == d[2]).unwrap(); let q = |i: usize| r[f[(at + i) % 4]]; new.push(tet(q(0), q(2), q(1), c)); new.push(tet(q(0), q(3), q(2), c)); } }
        }
    }
    let mut i = 0; m.rows.retain(|_| { i += 1; !out[i - 1] }); m.rows.extend(new); done
}
/// What a cell costs by its shape: little when it is good, more and more as it folds.
#[inline] fn cost(q: f64) -> f64 { if q > 0.05 { let a = 1.0 / q - 1.0; a * a } else { 361.0 + (0.05 - q) * 15200.0 } }

/// For the few cells that stay folded even so, their nodes may leave the surface: a little at first, and further only where that mends nothing.
fn free(m: &mut Solid, s: &Surface, cs: &Creases, h: f64) { for step in [(0.12, 0.1), (0.1, 0.2), (0.06, 0.45)] { better(m, s, cs, h, 8, Some(step)); } }
/// Moves the nodes near the surface so that the cells there are better shaped; nodes on the surface stay on it, those on a crease on the crease.
/// `loose`: only the nodes of cells worse than the first number move, and they may leave the surface by the second number of cells.
fn better(m: &mut Solid, s: &Surface, cs: &Creases, h: f64, rounds: usize, loose: Option<(f64, f64)>) {
    let nn = m.x.len(); let mut p = Vec::new(); for (e, r) in m.rows.iter().enumerate() { for &q in seats(kind(r)) { p.push((r[q], e as u32)); } } let cells = Lists::from_pairs(nn, p);
    let kinds: Vec<u8> = m.rows.iter().map(|r| kind(r) as u8).collect(); let mut x = std::mem::take(&mut m.x); let on = &m.on; let rows = &m.rows;
    let mut q: Vec<f64> = rows.iter().zip(&kinds).map(|(r, &k)| shape(&place(&x, r), k as usize)).collect();
    let sum = |x: &[V3], n: usize| -> f64 { let mut c = 0.0; for &e in cells.of(n) { c += cost(shape(&place(x, &rows[e as usize]), kinds[e as usize] as usize)); } c };
    let lay = |on: u8, p: V3, from: V3| -> V3 { match on { 0 => p, 1 => s.near(p, 4.0 * h).map_or(from, |q| q.0), 2 => cs.near(p, 4.0 * h).map_or(from, |q| q.0), _ => from } };
    let mut step = vec![0.1f32; nn]; let (aim, least, far) = match loose { Some((aim, far)) => (aim, 0, far * h), None => (0.55, 3, 0.0) }; let loose = loose.is_some();
    for _ in 0..rounds {
        let mut gain = 0.0; let mut left = 0;
        for n in 0..nn {
            if on[n] >= 3 && least > 0 { continue; } let w = cells.of(n).iter().fold(1f64, |l, &e| l.min(q[e as usize])); if w > aim { continue; } left += 1;
            let old = x[n]; let c0 = sum(&x, n); let d = 1e-3 * h; let mut g = [0.0; 3];
            for k in 0..3 { let mut p = old; p[k] += d; x[n] = p; let a = sum(&x, n); p[k] = old[k] - d; x[n] = p; let b = sum(&x, n); g[k] = (b - a) / (2.0 * d); }
            let l = len(g); if !(l > 0.0) { x[n] = old; continue; } let g = mul(g, 1.0 / l); let mut t = step[n] as f64; let mut best = (c0, old);
            for _ in 0..5 { let p = along(old, g, t * h); let p = if loose { if on[n] > 0 { let f = s.near(p, 4.0 * h).map_or(old, |q| q.0); let d = dist(p, f); if d > far { along(f, sub(p, f), far / d) } else { p } } else { p } } else { lay(on[n], p, old) }; x[n] = p; let c = sum(&x, n); if c < best.0 { best = (c, p); t *= 1.8; } else if best.0 < c0 { break; } else { t *= 0.35; } }
            x[n] = best.1; step[n] = t.clamp(0.002, 0.4) as f32;
            if best.0 < c0 { gain += c0 - best.0; for &e in cells.of(n) { q[e as usize] = shape(&place(&x, &rows[e as usize]), kinds[e as usize] as usize); } }
        }
        if left == 0 || gain < 1e-3 * left as f64 { break; }
    }
    m.x = x;
}
#[cfg(test)]
mod tests {
    use super::*;
    /// For every set of corners a box may keep: the cells fill what the corners span and no more, their faces inside the box match in pairs, and those on
    /// the box are the whole face where four corners are left and the triangle where three are.
    #[test]
    fn every_cut_box_is_filled_and_fits_its_neighbours() {
        for mask in 0..=255u8 { let all = ways(mask); let kept = mask.count_ones();
            for set in &all {
                let x: Vec<V3> = (0..9).map(|i| if i < 8 { at_unit(i) } else { let m = (0..8).filter(|&b| mask >> b & 1 == 1).fold([0.0; 3], |m, b| add(m, at_unit(b))); mul(m, 1.0 / kept as f64) }).collect();
                let rows: Vec<[u32; 8]> = set.iter().map(|r| { let mut o = [0; 8]; for i in 0..8 { o[i] = r[i] as u32; } o }).collect();
                for r in &rows { assert!(volume(&place(&x, r), kind(r)) > 0.1 / 6.0 && shape(&place(&x, r), kind(r)) > 0.05, "{:08b} {:?}", mask, r); }
                let sk = skin(&rows); let mut per = [0; 6];
                for (e, f) in sk { let r = &rows[e as usize]; let q = faces(kind(r))[f as usize]; let c: Vec<u32> = q.iter().map(|&s| r[s]).collect();
                    for (b, bf) in faces(HEX).iter().enumerate() { if c.iter().all(|i| bf.contains(&(*i as usize))) { let left = bf.iter().filter(|&&i| mask >> i & 1 == 1).count(); assert!(left == if c[2] == c[3] { 3 } else { 4 }, "{:08b}", mask); per[b] += 1; } } }
                for (b, bf) in faces(HEX).iter().enumerate() { let left = bf.iter().filter(|&&i| mask >> i & 1 == 1).count(); assert_eq!(per[b], if left >= 3 { 1 } else { 0 }, "{:08b} face {}", mask, b); }
            }
            let flat = kept == 4 && all.is_empty(); assert!(!all.is_empty() || kept < 4 || flat, "{:08b}", mask);
        }
    }
}
