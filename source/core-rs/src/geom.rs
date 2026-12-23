//! Small vector tools, and the triangles of a closed surface with a tree of boxes over them: the nearest place on the surface to a
//! point, and where a straight line crosses it. The meshers stand on these.
pub type V3 = [f64; 3];
#[inline(always)] pub fn add(a: V3, b: V3) -> V3 { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
#[inline(always)] pub fn sub(a: V3, b: V3) -> V3 { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
#[inline(always)] pub fn mul(a: V3, s: f64) -> V3 { [a[0] * s, a[1] * s, a[2] * s] }
/// a + s b
#[inline(always)] pub fn along(a: V3, b: V3, s: f64) -> V3 { [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]] }
#[inline(always)] pub fn dot(a: V3, b: V3) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
#[inline(always)] pub fn cross(a: V3, b: V3) -> V3 { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
#[inline(always)] pub fn len(a: V3) -> f64 { dot(a, a).sqrt() }
#[inline(always)] pub fn dist2(a: V3, b: V3) -> f64 { let d = sub(a, b); dot(d, d) }
#[inline(always)] pub fn dist(a: V3, b: V3) -> f64 { dist2(a, b).sqrt() }
#[inline(always)] pub fn unit(a: V3) -> V3 { let l = len(a); if l > 0.0 { mul(a, 1.0 / l) } else { a } }
/// six times the volume of a tetrahedron, above zero when d lies on the side the normal of a, b, c points to
#[inline(always)] pub fn six(a: V3, b: V3, c: V3, d: V3) -> f64 { dot(cross(sub(b, a), sub(c, a)), sub(d, a)) }

/// The nearest place to p on the triangle a b c.
pub fn on_triangle(p: V3, a: V3, b: V3, c: V3) -> V3 {
    let (ab, ac, ap) = (sub(b, a), sub(c, a), sub(p, a)); let (d1, d2) = (dot(ab, ap), dot(ac, ap));
    if d1 <= 0.0 && d2 <= 0.0 { return a; }
    let bp = sub(p, b); let (d3, d4) = (dot(ab, bp), dot(ac, bp)); if d3 >= 0.0 && d4 <= d3 { return b; }
    let vc = d1 * d4 - d3 * d2; if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 { return along(a, ab, d1 / (d1 - d3)); }
    let cp = sub(p, c); let (d5, d6) = (dot(ab, cp), dot(ac, cp)); if d6 >= 0.0 && d5 <= d6 { return c; }
    let vb = d5 * d2 - d1 * d6; if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 { return along(a, ac, d2 / (d2 - d6)); }
    let va = d3 * d6 - d5 * d4; if va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0 { return along(b, sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6))); }
    let s = va + vb + vc; if !(s.abs() > 0.0) { return a; }
    along(along(a, ab, vb / s), ac, vc / s)
}
/// The nearest place to p on the line from a to b, and how far along it lies (0 to 1).
pub fn on_segment(p: V3, a: V3, b: V3) -> (V3, f64) { let ab = sub(b, a); let l = dot(ab, ab); let t = if l > 0.0 { (dot(sub(p, a), ab) / l).clamp(0.0, 1.0) } else { 0.0 }; (along(a, ab, t), t) }

/// Boxes over boxes: node i holds a box and either two nodes that follow or a run of items.
#[derive(Clone)] struct Bx { lo: V3, hi: V3, a: u32, n: u32 }
pub struct Tree { boxes: Vec<Bx>, pub item: Vec<u32> }
const LEAF: usize = 4;
impl Tree {
    /// `lohi(i)`: the box of item i.
    pub fn new(n: usize, lohi: impl Fn(usize) -> (V3, V3)) -> Tree {
        let mut item: Vec<u32> = (0..n as u32).collect(); let bx: Vec<(V3, V3)> = (0..n).map(&lohi).collect(); let mut boxes = Vec::with_capacity(n);
        if n > 0 { boxes.push(Bx { lo: [0.0; 3], hi: [0.0; 3], a: 0, n: 0 }); split(&mut boxes, 0, &mut item, 0, &bx); }
        Tree { boxes, item }
    }
    fn far2(b: &Bx, p: V3) -> f64 { let mut s = 0.0; for k in 0..3 { let d = (b.lo[k] - p[k]).max(p[k] - b.hi[k]).max(0.0); s += d * d; } s }
    /// The item with the least `d2(item)`, the square of its distance to p, below `most`.
    pub fn nearest(&self, p: V3, most: f64, mut d2: impl FnMut(u32) -> f64) -> Option<(u32, f64)> {
        if self.boxes.is_empty() { return None; }
        let mut best = (u32::MAX, most); let mut st = [0u32; 64]; let mut n = 1;
        while n > 0 {
            n -= 1; let b = &self.boxes[st[n] as usize]; if Tree::far2(b, p) >= best.1 { continue; }
            if b.n > 0 { for &i in &self.item[b.a as usize..(b.a + b.n) as usize] { let d = d2(i); if d < best.1 { best = (i, d); } } }
            else { let (l, r) = (b.a, b.a + 1); let (dl, dr) = (Tree::far2(&self.boxes[l as usize], p), Tree::far2(&self.boxes[r as usize], p)); if dl < dr { st[n] = r; st[n + 1] = l; } else { st[n] = l; st[n + 1] = r; } n += 2; }
        }
        if best.0 == u32::MAX { None } else { Some(best) }
    }
    /// Every item whose box meets the box lo..hi.
    pub fn within(&self, lo: V3, hi: V3, mut f: impl FnMut(u32)) {
        if self.boxes.is_empty() { return; }
        let mut st = [0u32; 64]; let mut n = 1;
        while n > 0 {
            n -= 1; let b = &self.boxes[st[n] as usize]; if (0..3).any(|k| b.lo[k] > hi[k] || b.hi[k] < lo[k]) { continue; }
            if b.n > 0 { for &i in &self.item[b.a as usize..(b.a + b.n) as usize] { f(i); } } else { st[n] = b.a; st[n + 1] = b.a + 1; n += 2; }
        }
    }
}
fn split(boxes: &mut Vec<Bx>, at: usize, item: &mut [u32], from: usize, bx: &[(V3, V3)]) {
    let (mut lo, mut hi, mut cl, mut ch) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3], [f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
    for &i in item.iter() { let b = &bx[i as usize]; for k in 0..3 { lo[k] = lo[k].min(b.0[k]); hi[k] = hi[k].max(b.1[k]); let c = b.0[k] + b.1[k]; cl[k] = cl[k].min(c); ch[k] = ch[k].max(c); } }
    if item.len() <= LEAF { boxes[at] = Bx { lo, hi, a: from as u32, n: item.len() as u32 }; return; }
    let mut k = 0; for j in 1..3 { if ch[j] - cl[j] > ch[k] - cl[k] { k = j; } }
    let m = item.len() / 2; item.select_nth_unstable_by(m, |&p, &q| { let c = |i: u32| bx[i as usize].0[k] + bx[i as usize].1[k]; c(p).partial_cmp(&c(q)).unwrap_or(std::cmp::Ordering::Equal) });
    let l = boxes.len(); boxes.push(Bx { lo, hi, a: 0, n: 0 }); boxes.push(Bx { lo, hi, a: 0, n: 0 }); boxes[at] = Bx { lo, hi, a: l as u32, n: 0 };
    let (a, b) = item.split_at_mut(m); split(boxes, l, a, from, bx); split(boxes, l + 1, b, from + m, bx);
}

/// A surface of triangles. `v`: its corners; `t`: three of them a triangle, turning so that the normal looks out.
pub struct Surface { pub v: Vec<V3>, pub t: Vec<[u32; 3]>, tree: Tree }
impl Surface {
    pub fn new(v: Vec<V3>, t: Vec<[u32; 3]>) -> Surface {
        let tree = Tree::new(t.len(), |i| { let q = t[i]; let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]); for c in q { for k in 0..3 { lo[k] = lo[k].min(v[c as usize][k]); hi[k] = hi[k].max(v[c as usize][k]); } } (lo, hi) });
        Surface { v, t, tree }
    }
    #[inline] pub fn tri(&self, i: usize) -> [V3; 3] { let q = self.t[i]; [self.v[q[0] as usize], self.v[q[1] as usize], self.v[q[2] as usize]] }
    /// The normal of a triangle, as long as twice its area.
    pub fn wide(&self, i: usize) -> V3 { let [a, b, c] = self.tri(i); cross(sub(b, a), sub(c, a)) }
    pub fn normal(&self, i: usize) -> V3 { unit(self.wide(i)) }
    pub fn area(&self) -> f64 { (0..self.t.len()).map(|i| 0.5 * len(self.wide(i))).sum() }
    pub fn volume(&self) -> f64 { (0..self.t.len()).map(|i| { let [a, b, c] = self.tri(i); dot(a, cross(b, c)) / 6.0 }).sum() }
    pub fn bounds(&self) -> (V3, V3) { let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]); for p in &self.v { for k in 0..3 { lo[k] = lo[k].min(p[k]); hi[k] = hi[k].max(p[k]); } } (lo, hi) }
    /// The nearest place on the surface no farther than `far`: the place, its triangle and the distance.
    pub fn near(&self, p: V3, far: f64) -> Option<(V3, u32, f64)> { self.near_if(p, far, |_| true) }
    /// The same among the triangles that `ok` lets through.
    pub fn near_if(&self, p: V3, far: f64, ok: impl Fn(u32) -> bool) -> Option<(V3, u32, f64)> {
        self.tree.nearest(p, far * far, |i| if ok(i) { let [a, b, c] = self.tri(i as usize); dist2(p, on_triangle(p, a, b, c)) } else { f64::INFINITY })
            .map(|(i, d)| { let [a, b, c] = self.tri(i as usize); (on_triangle(p, a, b, c), i, d.sqrt()) })
    }
    /// Where a line along axis k through p (its own k-th place left out) crosses the surface: (place along the axis, +1 on the way in, -1 on the way out, triangle), in order.
    /// The line is moved aside by a hair, the same for all lines, so that it never runs through an edge or a corner of a drawn shape.
    pub fn crossings(&self, k: usize, p: V3, hair: f64, out: &mut Vec<(f64, i32, u32)>) {
        out.clear(); let (u, w) = ((k + 1) % 3, (k + 2) % 3); let (pu, pw) = (p[u] + hair * 0.7548776662, p[w] + hair * 0.5698402910);
        let (mut lo, mut hi) = ([f64::NEG_INFINITY; 3], [f64::INFINITY; 3]); lo[u] = pu; hi[u] = pu; lo[w] = pw; hi[w] = pw;
        self.tree.within(lo, hi, |i| {
            let [a, b, c] = self.tri(i as usize); let e = |p: V3, q: V3| (q[u] - p[u]) * (pw - p[w]) - (q[w] - p[w]) * (pu - p[u]);
            let (x, y, z) = (e(b, c), e(c, a), e(a, b)); let s = x + y + z;
            if (x >= 0.0 && y >= 0.0 && z >= 0.0 || x <= 0.0 && y <= 0.0 && z <= 0.0) && s != 0.0 { out.push(((x * a[k] + y * b[k] + z * c[k]) / s, if s > 0.0 { -1 } else { 1 }, i)); }
        });
        crate::sort::by(out, |a, b| a.0 < b.0);
    }
    /// How far it is from p along d (length 1) to the next triangle that looks that way, triangle `not` left out; `most` when there is none so near.
    pub fn across(&self, p: V3, d: V3, most: f64, not: u32) -> f64 {
        let mut best = most; let mut from = 0.0; let step = most / 4.0;
        while from < best { let (a, b) = (along(p, d, from), along(p, d, (from + step).min(most))); let (mut lo, mut hi) = (a, a); for k in 0..3 { lo[k] = a[k].min(b[k]); hi[k] = a[k].max(b[k]); }
            self.tree.within(lo, hi, |i| { if i == not { return; } let [q, r, s] = self.tri(i as usize); let (e, f) = (sub(r, q), sub(s, q)); let n = cross(e, f); let k = dot(n, d); if !(k > 0.0) { return; } let t = dot(sub(q, p), n) / k; if t < 0.0 || t >= best { return; }
                let w = sub(along(p, d, t), q); let nn = dot(n, n); let (u, v) = (dot(cross(w, f), n) / nn, dot(cross(e, w), n) / nn); if u > -1e-9 && v > -1e-9 && u + v < 1.0 + 1e-9 { best = t; } });
            from += step; }
        best
    }
    /// How many times the surface winds round p, by a line along x: 1 inside a body, 0 outside, 2 where two bodies overlap.
    pub fn winds(&self, p: V3, hair: f64) -> i32 { let mut c = Vec::new(); self.crossings(0, p, hair, &mut c); c.iter().filter(|q| q.0 < p[0]).map(|q| q.1).sum() }
}
#[cfg(test)]
mod tests {
    use super::*;
    pub fn cube(a: V3, b: V3) -> (Vec<V3>, Vec<[u32; 3]>) {
        let v = (0..8).map(|i| [if i & 1 > 0 { b[0] } else { a[0] }, if i & 2 > 0 { b[1] } else { a[1] }, if i & 4 > 0 { b[2] } else { a[2] }]).collect();
        (v, vec![[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]])
    }
    #[test]
    fn a_cube_is_measured() {
        let (v, t) = cube([0.0; 3], [2.0, 1.0, 1.0]); let s = Surface::new(v, t);
        assert!((s.volume() - 2.0).abs() < 1e-12 && (s.area() - 10.0).abs() < 1e-12);
        let (q, _, d) = s.near([1.0, 0.5, 1.75], 9.0).unwrap(); assert!((d - 0.75).abs() < 1e-12 && (q[2] - 1.0).abs() < 1e-12);
        assert!(s.near([1.0, 0.5, 9.0], 1.0).is_none());
        assert_eq!((s.winds([1.0, 0.5, 0.5], 1e-7), s.winds([3.0, 0.5, 0.5], 1e-7), s.winds([-1.0, 0.5, 0.5], 1e-7)), (1, 0, 0));
    }
}
