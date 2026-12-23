//! A mesh of a shape's surface, mostly of four corners, for walls that are thin beside their cells: the skin of the solid mesh (hexmesh.rs), made better.
//! Its faces are moved along the surface until their corners are near to square; a face that stays bad is cut in two, two triangles that make a good
//! face of four corners become one, and the shortest side of a needle is drawn together to a point.
use crate::sort;
use crate::cells::{faces, kind};
use crate::geom::*;
use crate::hexmesh::{skin, Creases, Lists, Solid};
use std::collections::HashMap;

/// x: the nodes; q: the faces, four nodes round it as seen from outside, the last one twice for three corners.
pub struct Sheet { pub x: Vec<V3>, pub q: Vec<[u32; 4]>, pub on: Vec<u8> }
fn corners(f: &[u32; 4]) -> usize { if f[2] == f[3] { 3 } else { 4 } }
/// How square its corners are, seen along n: the least sine of them, 1 for a square and for a triangle of even sides; below zero for one that is folded.
fn good(x: &[V3], f: &[u32; 4], n: V3) -> f64 {
    let c = corners(f); let mut least = f64::INFINITY; let mut w = [[0.0; 3]; 4];
    for i in 0..c { let p = x[f[i] as usize]; let (a, b) = (sub(x[f[(i + 1) % c] as usize], p), sub(x[f[(i + c - 1) % c] as usize], p)); let l = len(a) * len(b); let z = cross(a, b); let v = if l > 0.0 { dot(z, n) / l } else { -1.0 }; if v < least { least = v; } w[i] = unit(z); }
    if c == 3 { return least / 0.75f64.sqrt(); }
    // a face folded along one of its ways across is worth less, down to nothing at a right angle
    if least > 0.0 { least * dot(w[0], w[2]).min(dot(w[1], w[3])).clamp(0.0, 1.0) } else { least }
}
fn cost(q: f64) -> f64 { if q > 0.05 { let a = 1.0 / q - 1.0; a * a } else { 361.0 + (0.05 - q) * 15200.0 } }

struct Work<'a> { s: &'a Surface, cs: &'a Creases, h: f64, m: Sheet, n: Vec<V3> }
impl<'a> Work<'a> {
    fn mid(&self, f: &[u32; 4]) -> V3 { let c = corners(f); mul(f[..c].iter().fold([0.0; 3], |t, &i| add(t, self.m.x[i as usize])), 1.0 / c as f64) }
    /// The way out at a face: of the drawing nearest to its middle, evened out by the face's own where they agree.
    fn normal(&self, f: &[u32; 4]) -> V3 {
        let x = &self.m.x; let p = |i: usize| x[f[i] as usize]; let own = unit(cross(sub(p(2), p(0)), sub(p(3), p(1)))); let own = if corners(f) == 3 { unit(cross(sub(p(1), p(0)), sub(p(2), p(0)))) } else { own };
        match self.s.near(self.mid(f), 4.0 * self.h) { Some((_, t, _)) => { let n = self.s.normal(t as usize); if dot(n, own) > 0.5 { own } else { n } } None => own }
    }
    fn normals(&mut self) { self.n = self.m.q.iter().map(|f| self.normal(f)).collect(); }
    fn lists(&self) -> Lists { let mut p = Vec::new(); for (i, f) in self.m.q.iter().enumerate() { for &v in &f[..corners(f)] { p.push((v, i as u32)); } } Lists::from_pairs(self.m.x.len(), p) }
    fn lay(&self, on: u8, p: V3, from: V3) -> V3 { match on { 0 | 1 => self.s.near(p, 4.0 * self.h).map_or(from, |q| q.0), 2 => self.cs.near(p, 4.0 * self.h).map_or(from, |q| q.0), _ => from } }
    /// Moves the nodes along the surface.
    fn move_nodes(&mut self, rounds: usize) {
        let l = self.lists(); let h = self.h; let mut step = vec![0.1f32; self.m.x.len()];
        for _ in 0..rounds {
            self.normals(); let mut gain = 0.0; let mut left = 0;
            for v in 0..self.m.x.len() {
                if self.m.on[v] >= 3 { continue; } let ring = l.of(v); if ring.is_empty() { continue; } let w = ring.iter().fold(1f64, |w, &f| w.min(good(&self.m.x, &self.m.q[f as usize], self.n[f as usize]))); if w > 0.8 { continue; } left += 1;
                // where it stands now, and the way the cost falls; a little weight on sides of one length keeps sizes even
                let old = self.m.x[v]; let n = self.n[ring[0] as usize]; let sum = |w: &mut Self| -> f64 { ring.iter().map(|&f| cost(good(&w.m.x, &w.m.q[f as usize], w.n[f as usize]))).sum() }; let c0 = sum(self);
                let e1 = unit(if n[0].abs() < 0.8 { cross(n, [1.0, 0.0, 0.0]) } else { cross(n, [0.0, 1.0, 0.0]) }); let e2 = cross(n, e1); let d = 1e-3 * h; let mut g = [0.0; 3];
                for e in [e1, e2] { self.m.x[v] = along(old, e, d); let a = sum(self); self.m.x[v] = along(old, e, -d); let b = sum(self); g = along(g, e, b - a); }
                let k = len(g); if !(k > 0.0) { self.m.x[v] = old; continue; } let g = mul(g, 1.0 / k); let mut t = step[v] as f64; let mut best = (c0, old);
                for _ in 0..5 { let p = self.lay(self.m.on[v], along(old, g, t * h), old); self.m.x[v] = p; let c = sum(self); if c < best.0 { best = (c, p); t *= 1.5; } else if best.0 < c0 { break; } else { t *= 0.4; } }
                self.m.x[v] = best.1; step[v] = t.clamp(0.002, 0.4) as f32; gain += c0 - best.0;
            }
            if left == 0 || gain < 1e-3 * left as f64 { break; }
        }
        self.normals();
    }
    /// Cuts a bad face of four corners along the way that leaves the better pair of triangles.
    fn cut(&mut self, least: f64) -> usize {
        let mut c = 0; for i in 0..self.m.q.len() { let f = self.m.q[i]; let n = self.n[i]; if corners(&f) == 3 { continue; } let q = good(&self.m.x, &f, n); if q > least { continue; }
            let two = |a: [u32; 4], b: [u32; 4]| (good(&self.m.x, &a, n).min(good(&self.m.x, &b, n)), a, b); let p = two([f[0], f[1], f[2], f[2]], [f[0], f[2], f[3], f[3]]); let r = two([f[1], f[2], f[3], f[3]], [f[1], f[3], f[0], f[0]]); let b = if p.0 >= r.0 { p } else { r };
            if b.0 > q { self.m.q[i] = b.1; self.m.q.push(b.2); self.n.push(n); c += 1; } } c
    }
    /// Two triangles side by side become one face where that is good enough, the best first; where their shared side is the wrong one, it is turned.
    fn pair(&mut self, least: f64) -> usize {
        let mut side: HashMap<(u32, u32), u32> = HashMap::new(); let mut l: Vec<(f64, u32, u32, [u32; 4])> = Vec::new();
        for (i, f) in self.m.q.iter().enumerate() { if corners(f) != 3 { continue; } for k in 0..3 { let (a, b) = (f[k], f[(k + 1) % 3]);
            if let Some(&j) = side.get(&(b, a)) { let g = self.m.q[j as usize]; let o = f[(k + 2) % 3]; let kk = (0..3).find(|&z| g[z] == b).unwrap(); let p = g[(kk + 2) % 3]; if p == o || self.sharp(a, b) || dot(self.n[i], self.n[j as usize]) < 0.7 { continue; }
                let q = [o, a, p, b]; let n = unit(add(self.n[i], self.n[j as usize])); l.push((good(&self.m.x, &q, n), i as u32, j, q)); }
            side.insert((a, b), i as u32); } }
        sort::by(&mut l, |a, b| (b.0, a.1, a.2) < (a.0, b.1, b.2)); let mut done = vec![false; self.m.q.len()]; let mut c = 0;
        for (g, i, j, q) in &l { if done[*i as usize] || done[*j as usize] { continue; } if *g > least { done[*i as usize] = true; done[*j as usize] = true; self.m.q[*i as usize] = *q; self.m.q[*j as usize] = [u32::MAX; 4]; c += 1; } }
        for (_, i, j, q) in &l { let (i, j) = (*i as usize, *j as usize); if done[i] || done[j] { continue; } let now = good(&self.m.x, &self.m.q[i], self.n[i]).min(good(&self.m.x, &self.m.q[j], self.n[j])); let (a, b) = ([q[0], q[1], q[2], q[2]], [q[0], q[2], q[3], q[3]]); let t = good(&self.m.x, &a, self.n[i]).min(good(&self.m.x, &b, self.n[j]));
            if t > now + 0.05 && now < 0.4 { done[i] = true; done[j] = true; self.m.q[i] = a; self.m.q[j] = b; c += 1; } }
        self.m.q.retain(|f| f[0] != u32::MAX); self.normals(); c
    }
    fn sharp(&self, a: u32, b: u32) -> bool { self.m.on[a as usize] >= 2 && self.m.on[b as usize] >= 2 && { let p = mul(add(self.m.x[a as usize], self.m.x[b as usize]), 0.5); self.cs.near(p, self.h).map_or(false, |q| q.2 < 0.05 * self.h) } }
    /// Draws a short side of a bad face together where all round it stays sound.
    fn draw(&mut self, least: f64) -> usize {
        let l = self.lists(); let mut touched = vec![false; self.m.x.len()]; let mut c = 0;
        for i in 0..self.m.q.len() { let f = self.m.q[i]; if f[0] == u32::MAX || good(&self.m.x, &f, self.n[i]) > least { continue; } let k = corners(&f); let mut d = [0.0; 4]; for z in 0..k { d[z] = dist(self.m.x[f[z] as usize], self.m.x[f[(z + 1) % k] as usize]); } let mut order: Vec<usize> = (0..k).collect(); sort::by(&mut order, |&a, &b| d[a] < d[b]);
            for z in order.into_iter().take(2) { let (mut a, mut b) = (f[z], f[(z + 1) % k]); if touched[a as usize] || touched[b as usize] || d[z] > 0.6 * self.h { continue; } if self.m.on[b as usize] > self.m.on[a as usize] { std::mem::swap(&mut a, &mut b); } if self.m.on[b as usize] >= 3 || (self.m.on[b as usize] == 2 && !self.sharp(a, b)) { continue; }
                let mut ring: Vec<u32> = l.of(a as usize).iter().chain(l.of(b as usize)).copied().collect(); sort::up(&mut ring); ring.dedup(); if ring.iter().any(|&q| self.m.q[q as usize][0] == u32::MAX) { continue; }
                let old = self.m.x[a as usize]; let p = if self.m.on[a as usize] == self.m.on[b as usize] { self.lay(self.m.on[a as usize], mul(add(old, self.m.x[b as usize]), 0.5), old) } else { old };
                let was = ring.iter().fold(1f64, |w, &q| w.min(good(&self.m.x, &self.m.q[q as usize], self.n[q as usize]))); let mut new: Vec<(u32, Option<[u32; 4]>)> = Vec::new(); let mut ok = true;
                for &q in &ring { let g = self.m.q[q as usize]; let kk = corners(&g); let mut v: Vec<u32> = Vec::new(); for &w in &g[..kk] { let w = if w == b { a } else { w }; if v.last() != Some(&w) { v.push(w); } } while v.len() > 1 && v[0] == v[v.len() - 1] { v.pop(); } let mut t = v.clone(); sort::up(&mut t); t.dedup(); if t.len() < v.len() { ok = false; break; } new.push((q, match v.len() { 4 => Some([v[0], v[1], v[2], v[3]]), 3 => Some([v[0], v[1], v[2], v[2]]), _ => None })); }
                if !ok { continue; }
                // every side round the point belongs to two faces, as before
                let mut sides: Vec<(u32, u32)> = Vec::new(); for (_, g) in &new { if let Some(g) = g { let kk = corners(g); for w in 0..kk { let (s, t) = (g[w], g[(w + 1) % kk]); if s == a || t == a { sides.push((s.min(t), s.max(t))); } } } } sort::up(&mut sides); if sides.chunks(2).any(|w| w.len() < 2 || w[0] != w[1]) || sides.windows(3).any(|w| w[0] == w[2]) { continue; }
                self.m.x[a as usize] = p; let now = new.iter().fold(1f64, |w, (q, g)| match g { Some(g) => w.min(good(&self.m.x, g, self.n[*q as usize])), None => w }); if now < was.max(0.05) { self.m.x[a as usize] = old; continue; }
                for (q, g) in &new { let o = self.m.q[*q as usize]; for &w in &o { touched[w as usize] = true; } self.m.q[*q as usize] = g.unwrap_or([u32::MAX; 4]); } c += 1; break; }
        }
        let mut k = 0; let n = std::mem::take(&mut self.n); self.n = n.into_iter().filter(|_| { k += 1; self.m.q[k - 1][0] != u32::MAX }).collect(); self.m.q.retain(|f| f[0] != u32::MAX); c
    }
}
/// The surface mesh of a shape from its solid mesh with cells of size h.
pub fn sheet(s: &Surface, cs: &Creases, m: &Solid, h: f64) -> Sheet {
    let mut num: HashMap<u32, u32> = HashMap::new(); let mut o = Sheet { x: Vec::new(), q: Vec::new(), on: Vec::new() };
    for (e, f) in skin(&m.rows) { let r = &m.rows[e as usize]; let q = faces(kind(r))[f as usize]; let g = q.map(|i| *num.entry(r[i]).or_insert_with(|| { o.x.push(m.x[r[i] as usize]); o.on.push(m.on[r[i] as usize]); o.x.len() as u32 - 1 })); o.q.push(g); }
    let mut w = Work { s, cs, h, m: o, n: Vec::new() }; for i in 0..w.m.x.len() { let p = w.m.x[i]; if w.m.on[i] < 2 { w.m.x[i] = w.lay(1, p, p); } }
    w.move_nodes(12); for t in 0..6 { let c = w.cut(0.35) + w.draw(0.3) + w.pair(0.5); w.move_nodes(if t < 2 { 8 } else { 5 }); if c == 0 { break; } }
    w.cut(0.2); w.normals();
    // the nodes in use, in the order the faces name them
    let mut num = vec![u32::MAX; w.m.x.len()]; let mut r = Sheet { x: Vec::new(), q: Vec::new(), on: Vec::new() }; for f in &w.m.q { r.q.push(f.map(|v| { if num[v as usize] == u32::MAX { num[v as usize] = r.x.len() as u32; r.x.push(w.m.x[v as usize]); r.on.push(w.m.on[v as usize]); } num[v as usize] })); } r
}
/// How square the corners of its faces are.
pub fn shapes(m: &Sheet) -> Vec<f64> { m.q.iter().map(|f| { let p = |i: usize| m.x[f[i] as usize]; let n = if corners(f) == 3 { cross(sub(p(1), p(0)), sub(p(2), p(0))) } else { cross(sub(p(2), p(0)), sub(p(3), p(1))) }; good(&m.x, f, unit(n)) }).collect() }
