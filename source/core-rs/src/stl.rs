//! Reads a shape from an STL file (binary or text), joins its triangles at their corners and looks whether they close a body.
use crate::geom::*;
use std::collections::HashMap;

/// The corners of the triangles, nine numbers each, or None when the bytes are not an STL file.
pub fn read(b: &[u8]) -> Option<Vec<f32>> {
    let u32at = |i: usize| u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
    if b.len() >= 84 {
        let n = u32at(80) as usize;
        if n > 0 && b.len() >= 84 + 50 * n && (b.len() <= 84 + 50 * n + 512 || !b.starts_with(b"solid")) {
            let mut out = Vec::with_capacity(9 * n);
            for i in 0..n { for j in 0..9 { out.push(f32::from_bits(u32at(84 + 50 * i + 12 + 4 * j))); } }
            return if out.iter().all(|v| v.is_finite()) { Some(out) } else { None };
        }
    }
    let s = std::str::from_utf8(b).ok().map(|s| s.to_string()).unwrap_or_else(|| b.iter().map(|&c| c as char).collect());
    let mut out: Vec<f32> = Vec::new(); let mut w = s.split_ascii_whitespace();
    while let Some(q) = w.next() { if q.eq_ignore_ascii_case("vertex") { for _ in 0..3 { let v: f32 = w.next()?.parse().ok()?; if !v.is_finite() { return None; } out.push(v); } } }
    if out.is_empty() || out.len() % 9 != 0 { None } else { Some(out) }
}

/// What a set of triangles is: how many of its sides belong to one triangle alone (a hole's rim), or to more than two, and how many bodies it has.
#[derive(Default, Clone, Debug)]
pub struct Report { pub triangles: usize, pub open: usize, pub crowded: usize, pub parts: usize, pub turned: usize, pub dropped: usize, pub rim: f64 }

/// Joins corners that lie within `tol` of each other, drops triangles without area, turns the triangles so that neighbours agree and
/// closed parts look outwards (a closed part drawn inside out within another is a hollow in it, and stays one).
pub fn join(soup: &[f64], tol: f64) -> (Vec<V3>, Vec<[u32; 3]>, Report) {
    let mut v: Vec<V3> = Vec::new(); let mut cell: HashMap<[i64; 3], Vec<u32>> = HashMap::new(); let mut ix = Vec::with_capacity(soup.len() / 3); let t2 = tol * tol;
    for p in soup.chunks_exact(3) {
        let p = [p[0], p[1], p[2]]; let k = [(p[0] / (2.0 * tol)).floor() as i64, (p[1] / (2.0 * tol)).floor() as i64, (p[2] / (2.0 * tol)).floor() as i64]; let mut hit = None;
        'o: for dx in -1..=1 { for dy in -1..=1 { for dz in -1..=1 { if let Some(l) = cell.get(&[k[0] + dx, k[1] + dy, k[2] + dz]) { for &i in l { if dist2(v[i as usize], p) <= t2 { hit = Some(i); break 'o; } } } } } }
        ix.push(hit.unwrap_or_else(|| { let i = v.len() as u32; v.push(p); cell.entry(k).or_default().push(i); i }));
    }
    let mut r = Report::default(); let mut t: Vec<[u32; 3]> = Vec::new(); let mut seen = std::collections::HashSet::new();
    for q in ix.chunks_exact(3) {
        let q = [q[0], q[1], q[2]]; if q[0] == q[1] || q[1] == q[2] || q[2] == q[0] { r.dropped += 1; continue; }
        let mut s = q; crate::sort::up(&mut s); if !seen.insert((s, (q[0] == s[0] && q[1] == s[1]) || (q[1] == s[0] && q[2] == s[1]) || (q[2] == s[0] && q[0] == s[1]))) { r.dropped += 1; continue; }
        t.push(q);
    }
    r.triangles = t.len();
    // the triangles on every side, with the way they run along it
    let mut side: HashMap<(u32, u32), Vec<(u32, bool)>> = HashMap::new();
    for (i, q) in t.iter().enumerate() { for k in 0..3 { let (a, b) = (q[k], q[(k + 1) % 3]); side.entry((a.min(b), a.max(b))).or_default().push((i as u32, a < b)); } }
    for (s, l) in &side { if l.len() == 1 { r.open += 1; r.rim += dist(v[s.0 as usize], v[s.1 as usize]); } else if l.len() > 2 { r.crowded += 1; } }
    // walk over the sides from triangle to triangle: part by part, turning those that run against their neighbour
    let mut part = vec![u32::MAX; t.len()]; let mut flip = vec![false; t.len()]; let mut n = 0u32; let mut closed: Vec<bool> = Vec::new();
    for s in 0..t.len() {
        if part[s] != u32::MAX { continue; }
        part[s] = n; let mut st = vec![s]; let mut whole = true;
        while let Some(i) = st.pop() {
            for k in 0..3 {
                let (a, b) = (t[i][k], t[i][(k + 1) % 3]); let l = &side[&(a.min(b), a.max(b))]; if l.len() == 1 { whole = false; }
                if l.len() != 2 { continue; }   // where more than two meet the parts are kept apart: which goes on into which cannot be told
                let me = (a < b) != flip[i];
                for &(j, w) in l { let j = j as usize; if j == i || part[j] != u32::MAX { continue; } part[j] = n; flip[j] = w == me; st.push(j); }
            }
        }
        closed.push(whole); n += 1;
    }
    r.parts = n as usize;
    // a part looks outwards when its volume is above zero
    let mut vol = vec![0.0; n as usize]; let mut was = vec![0.0; n as usize];
    for (i, q) in t.iter().enumerate() { let s = dot(v[q[0] as usize], cross(v[q[1] as usize], v[q[2] as usize])); vol[part[i] as usize] += if flip[i] { -s } else { s }; was[part[i] as usize] += s; }
    let mut turn = vec![false; n as usize];
    for p in 0..n as usize { if closed[p] && vol[p] < 0.0 { turn[p] = true; } }
    let out: Vec<[u32; 3]> = t.iter().enumerate().map(|(i, q)| if flip[i] != turn[part[i] as usize] { [q[0], q[2], q[1]] } else { *q }).collect();
    let mut out = out;
    if n > 1 {   // a part drawn inside out that lies wholly within another is a hollow
        let inner: Vec<usize> = (0..n as usize).filter(|&p| closed[p] && was[p] < 0.0).collect();
        if !inner.is_empty() && inner.len() < n as usize {
            let s = Surface::new(v.clone(), out.iter().enumerate().filter(|(i, _)| !inner.contains(&(part[*i] as usize))).map(|(_, q)| *q).collect());
            for p in inner {
                let mine: Vec<usize> = (0..t.len()).filter(|&i| part[i] as usize == p).collect(); let step = (mine.len() / 50).max(1);
                if mine.iter().step_by(step).all(|&i| s.winds(v[out[i][0] as usize], tol * 1e-3) > 0) { for i in mine { out[i].swap(1, 2); } }
            }
        }
    }
    r.turned = out.iter().zip(&t).filter(|(a, b)| a[1] != b[1]).count();
    (v, out, r)
}

/// Where a surface bends: the sides whose two triangles turn against each other by more than 0.05 radians, and those that have not two triangles.
/// Gives for each its corners, its own turn, and how far the surface turns the same way in all within `far` of it, seen square to the side (infinite for a rim).
pub fn bends(v: &[V3], t: &[[u32; 3]], far: f64) -> Vec<([u32; 2], f64, f64)> {
    struct Side { a: u32, b: u32, n: V3, count: u32, turn: f64, out: bool }
    let mut at: HashMap<(u32, u32), usize> = HashMap::new(); let mut l: Vec<Side> = Vec::new(); let p = |i: u32| v[i as usize];
    for q in t {
        let n = cross(sub(p(q[1]), p(q[0])), sub(p(q[2]), p(q[0]))); if !(len(n) > 0.0) { continue; } let n = unit(n);
        for k in 0..3 { let (a, b, c) = (q[k], q[(k + 1) % 3], q[(k + 2) % 3]);
            let e = *at.entry((a.min(b), a.max(b))).or_insert_with(|| { l.push(Side { a: a.min(b), b: a.max(b), n, count: 0, turn: 0.0, out: false }); l.len() - 1 }); let e = &mut l[e]; e.count += 1;
            if e.count == 2 { e.turn = len(cross(e.n, n)).atan2(dot(e.n, n)); e.out = dot(e.n, sub(p(c), p(a))) < 0.0; } }
    }
    drop(at); l.retain(|e| e.count != 2 || e.turn > 0.05);
    let tree = Tree::new(l.len(), |i| { let (a, b) = (p(l[i].a), p(l[i].b)); let (mut lo, mut hi) = (a, a); for k in 0..3 { lo[k] = a[k].min(b[k]); hi[k] = a[k].max(b[k]); } (lo, hi) });
    l.iter().enumerate().map(|(i, e)| {
        if e.count != 2 { return ([e.a, e.b], 0.0, f64::INFINITY); }
        // every side that the plane square to this one in its middle runs through, near by and turning the same way
        let (a, b) = (p(e.a), p(e.b)); let m = mul(add(a, b), 0.5); let d = unit(sub(b, a)); let mut all = e.turn;
        tree.within([m[0] - far, m[1] - far, m[2] - far], [m[0] + far, m[1] + far, m[2] + far], |j| {
            let f = &l[j as usize]; if j as usize == i || f.count != 2 || f.out != e.out { return; } let (q, r) = (p(f.a), p(f.b)); let (x, y) = (dot(sub(q, m), d), dot(sub(r, m), d));
            if (x > 0.0) == (y > 0.0) { return; } if dist(along(q, sub(r, q), x / (x - y)), m) < far { all += f.turn * dot(unit(sub(r, q)), d).abs(); }
        });
        ([e.a, e.b], e.turn, all)
    }).collect()
}
/// The edges of the shape that a mesh with cells of `h` has to keep, as the two corners of each: rims, sides where two triangles meet at 75 degrees or more, and
/// flatter ones (from `turn`, in radians, 34 degrees when nothing else is asked for) that stand alone; with a `turn` above 75 degrees only those that reach it. A side stands alone when the surface about it hardly goes on turning the same way within a cell and a half: a
/// round face drawn with few triangles turns by steps that follow each other, however large its triangles are beside the cells, and is no row of edges.
/// Edges in all shorter than a cell and a half are roughness, and are left out; so are those shorter than six cells that end in the open, as where a rounding drawn with few triangles
/// looks like an edge for part of its way.
pub const TURN: f64 = 34.0 * std::f64::consts::PI / 180.0;
pub fn edges(v: &[V3], t: &[[u32; 3]], h: f64, turn: f64) -> Vec<[u32; 2]> {
    let far = 1.5 * h; let mut out: Vec<[u32; 2]> = bends(v, t, far).into_iter().filter(|q| q.2.is_infinite() || q.1 >= turn.max(1.3) || (q.1 >= turn && q.2 < 1.4 * q.1)).map(|q| q.0).collect();
    // what hangs together, by its length
    let mut up: HashMap<u32, u32> = HashMap::new(); fn top(up: &mut HashMap<u32, u32>, mut i: u32) -> u32 { loop { let q = *up.entry(i).or_insert(i); if q == i { return i; } let r = up[&q]; up.insert(i, r); i = r; } }
    for q in &out { let (a, b) = (top(&mut up, q[0]), top(&mut up, q[1])); up.insert(a, b); }
    let mut long: HashMap<u32, f64> = HashMap::new(); for q in &out { let r = top(&mut up, q[0]); *long.entry(r).or_default() += dist(v[q[0] as usize], v[q[1] as usize]); }
    let mut meet: HashMap<u32, u32> = HashMap::new(); for q in &out { for i in q { *meet.entry(*i).or_default() += 1; } } let mut open: std::collections::HashSet<u32> = Default::default(); for (&i, &n) in &meet { if n == 1 { open.insert(top(&mut up, i)); } }
    out.retain(|q| { let r = top(&mut up, q[0]); long[&r] >= if open.contains(&r) { 6.0 * h } else { far } }); crate::sort::up(&mut out); out
}

#[cfg(test)]
mod tests {
    use super::*;
    fn soup(a: f64, b: f64, inside_out: bool) -> Vec<f64> {
        let v: Vec<V3> = (0..8).map(|i| [if i & 1 > 0 { b } else { a }, if i & 2 > 0 { b } else { a }, if i & 4 > 0 { b } else { a }]).collect();
        let t = [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]];
        t.iter().flat_map(|q: &[usize; 3]| { let q = if inside_out { [q[0], q[2], q[1]] } else { *q }; q.into_iter().flat_map(|i| v[i]).collect::<Vec<f64>>() }).collect()
    }
    /// A cube with a hollow in it, one with a triangle turned round, one with a triangle missing, and the same cube by way of both kinds of file.
    #[test]
    fn a_body_is_told_from_an_open_one() {
        let mut s = soup(0.0, 3.0, false); s.extend(soup(1.0, 2.0, true)); let (v, t, r) = join(&s, 1e-6);
        assert_eq!((v.len(), r.open, r.parts), (16, 0, 2)); assert!((Surface::new(v, t).volume() - 26.0).abs() < 1e-12);
        let mut s = soup(0.0, 1.0, false); for k in 0..3 { s.swap(3 + k, 6 + k); } let (v, t, r) = join(&s, 1e-6); assert_eq!((r.turned, r.open), (1, 0)); assert!((Surface::new(v, t).volume() - 1.0).abs() < 1e-12);
        let s = soup(0.0, 1.0, false); let (_, _, r) = join(&s[9..], 1e-6); assert_eq!((r.open, r.triangles), (3, 11));
        let mut text = String::from("solid cube\n"); let mut bin = vec![0u8; 80]; bin.extend(12u32.to_le_bytes());
        for q in s.chunks(9) { text += "facet normal 0 0 0\nouter loop\n"; for p in q.chunks(3) { text += &format!("vertex {} {} {}\n", p[0], p[1], p[2]); } text += "endloop\nendfacet\n"; bin.extend([0u8; 12]); for v in q { bin.extend((*v as f32).to_le_bytes()); } bin.extend([0u8; 2]); }
        let (a, b) = (read(text.as_bytes()).unwrap(), read(&bin).unwrap()); assert_eq!(a, b); assert_eq!(a.len(), 108); assert!(read(b"not a shape").is_none());
        let (v, t, _) = join(&soup(0.0, 1.0, false), 1e-6); assert_eq!((edges(&v, &t, 0.1, TURN).len(), edges(&v, &t, 1.4, TURN).len(), edges(&v, &t, 0.1, 1.6).len()), (12, 12, 0));
    }
}
