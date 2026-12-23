//! Node graphs and orderings. An ordering returns a node order; to add one, write a function with the same shape.

/// For each node, the nodes that share an element with it (itself included), in the order the JS core found them.
pub struct Graph { pub ptr: Vec<usize>, pub list: Vec<u32> }

pub fn neighbours(nn: usize, nen: usize, conn: &[u32]) -> Graph {
    let ne = conn.len() / nen;
    let mut cnt = vec![0usize; nn + 1];
    for &c in conn { cnt[c as usize + 1] += 1; }
    for i in 0..nn { cnt[i + 1] += cnt[i]; }
    let mut pos: Vec<usize> = cnt[..nn].to_vec();
    let mut el = vec![0u32; conn.len()];
    for e in 0..ne { for k in 0..nen { let n = conn[e * nen + k] as usize; el[pos[n]] = e as u32; pos[n] += 1; } }
    let mut mark = vec![u32::MAX; nn];
    let mut ptr = vec![0usize; nn + 1];
    let mut list: Vec<u32> = Vec::new();
    for i in 0..nn {
        mark[i] = i as u32;
        for k in cnt[i]..cnt[i + 1] {
            let e = el[k] as usize;
            for q in 0..nen { let m = conn[e * nen + q] as usize; if mark[m] != i as u32 { mark[m] = i as u32; list.push(m as u32); } }
        }
        ptr[i + 1] = list.len();
    }
    Graph { ptr, list }
}

/// Reverse Cuthill-McKee, step for step as the JS core did it (same ties, same start nodes).
pub fn rcm(nn: usize, g: &Graph) -> Vec<u32> {
    let (ptr, list) = (&g.ptr, &g.list);
    let deg: Vec<usize> = (0..nn).map(|i| ptr[i + 1] - ptr[i]).collect();
    let mut order = vec![0u32; nn];
    let mut level = vec![0usize; nn];
    let mut done = vec![0u8; nn];
    let mut tmp = vec![0u32; nn];
    let mut count = 0usize;
    let mut nb: Vec<u32> = Vec::new();
    let mut bfs = |start: usize, out: &mut [u32], o0: usize, done: &mut [u8], level: &mut [usize], stamp: &mut Vec<u32>| -> usize {
        let (mut head, mut tail) = (o0, o0);
        out[tail] = start as u32; tail += 1; level[start] = 0; stamp.clear(); stamp.push(start as u32); done[start] = 2;
        while head < tail {
            let v = out[head] as usize; head += 1; nb.clear();
            for k in ptr[v]..ptr[v + 1] { let m = list[k] as usize; if done[m] == 0 { done[m] = 2; level[m] = level[v] + 1; nb.push(m as u32); stamp.push(m as u32); } }
            nb.sort_by(|&a, &b| deg[a as usize].cmp(&deg[b as usize]).then(a.cmp(&b)));
            for &m in nb.iter() { out[tail] = m; tail += 1; }
        }
        tail - o0
    };
    let mut stamp: Vec<u32> = Vec::new();
    loop {
        let mut start: i64 = -1;
        for i in 0..nn { if done[i] == 0 && (start < 0 || deg[i] < deg[start as usize]) { start = i as i64; } }
        if start < 0 { break; }
        let mut start = start as usize;
        let mut ecc: i64 = -1;
        for _round in 0..6 {
            let r = bfs(start, &mut tmp, 0, &mut done, &mut level, &mut stamp);
            let last = tmp[r - 1] as usize; let far = level[last]; let mut best = last;
            let mut i = r as i64 - 1;
            while i >= 0 && level[tmp[i as usize] as usize] == far { let t = tmp[i as usize] as usize; if deg[t] < deg[best] { best = t; } i -= 1; }
            for &s in stamp.iter() { done[s as usize] = 0; }
            if far as i64 <= ecc { break; }
            ecc = far as i64; start = best;
        }
        let n = bfs(start, &mut order, count, &mut done, &mut level, &mut stamp);
        for &s in stamp.iter() { done[s as usize] = 1; }
        count += n;
    }
    order.reverse();
    order
}

/// Minimum degree on the node graph. Returns the elimination order.
///
/// Works on the quotient graph: an eliminated node becomes an element that stands for the clique it leaves behind, so nothing
/// ever takes more room than the graph itself. Three things keep it quick (Amestoy, Davis and Duff, 1996):
/// - a node's degree is bounded from above by sums over its elements instead of being counted;
/// - nodes that have become alike (the same elements and the same neighbours) are taken as one from there on;
/// - an element all of whose nodes lie in the newest one is dropped, and a node left with nothing but the newest one goes with it.
pub fn min_degree(nn: usize, g: &Graph) -> Vec<u32> {
    const NONE: u32 = u32::MAX;
    // the list of node i: first elem[i] elements, then nodes, len[i] in all, from at[i] on; it only ever gets shorter
    let mut list: Vec<u32> = Vec::with_capacity(g.list.len()); let mut at = Vec::with_capacity(nn); let mut len = vec![0u32; nn]; let mut elem = vec![0u32; nn];
    for i in 0..nn { at.push(list.len()); for &m in &g.list[g.ptr[i]..g.ptr[i + 1]] { if m as usize != i { list.push(m); } } len[i] = (list.len() - at[i]) as u32; }
    let mut size = vec![1i32; nn];              // how many nodes it stands for; 0: gone; below 0 while it is in the element being made
    let mut deg: Vec<i32> = len.iter().map(|&l| l as i32).collect();   // of a node: its degree; of an element: the nodes in it
    let mut clique: Vec<Vec<u32>> = vec![Vec::new(); nn];              // of an element: its nodes
    let mut left = vec![0i32; nn];              // of an element: nodes of it outside the newest one, plus `mark` (0: dropped)
    let (mut same, mut last) = (vec![NONE; nn], (0..nn as u32).collect::<Vec<u32>>());   // nodes taken as one, chained
    // nodes by degree
    let (mut head, mut next, mut prev) = (vec![NONE; nn + 1], vec![NONE; nn], vec![NONE; nn]);
    for i in (0..nn).rev() { let d = deg[i] as usize; next[i] = head[d]; if head[d] != NONE { prev[head[d] as usize] = i as u32; } head[d] = i as u32; }
    let mut bucket = vec![NONE; nn]; let mut chain = vec![NONE; nn]; let mut hash = vec![0u32; nn];
    let mut order: Vec<u32> = Vec::with_capacity(nn); let mut low = 0usize; let mut mark = 1i32; let mut top = 0i32; let mut out = 0usize;
    let mut kept: Vec<u32> = Vec::new(); let mut stamp = vec![0u32; nn]; let mut tag = 0u32;
    while out < nn {
        while head[low] == NONE { low += 1; }
        let p = head[low] as usize; head[low] = next[p]; if next[p] != NONE { prev[next[p] as usize] = NONE; }
        let stands = size[p]; out += stands as usize; size[p] = -stands;
        // the new element: every live node of p's elements and of p's own list
        let mut nodes: Vec<u32> = Vec::new(); let mut total = 0i32;
        {
            let mut take = |i: u32, size: &mut [i32]| { let v = i as usize; let s = size[v]; if s <= 0 { return; }
                total += s; size[v] = -s; nodes.push(i);
                let (a, b) = (prev[v], next[v]); if a != NONE { next[a as usize] = b; } else { head[deg[v] as usize] = b; } if b != NONE { prev[b as usize] = a; } };
            let (o, ne, l) = (at[p], elem[p] as usize, len[p] as usize);
            for k in 0..ne { let e = list[o + k] as usize; if left[e] == 0 { continue; } for i in std::mem::take(&mut clique[e]) { take(i, &mut size); } left[e] = 0; }
            for k in ne..l { take(list[o + k], &mut size); }
        }
        if mark > i32::MAX / 2 { for v in left.iter_mut() { if *v != 0 { *v = 1; } } mark = 2; }
        left[p] = mark; deg[p] = total;
        // how much of every other element lies outside the new one
        for &i in &nodes { let i = i as usize; let s = -size[i]; for k in 0..elem[i] as usize { let e = list[at[i] + k] as usize; if left[e] == 0 { continue; } if left[e] >= mark { left[e] -= s; } else { left[e] = deg[e] + mark - s; } } }
        // the lists and degrees of its nodes
        kept.clear();
        for &iu in &nodes {
            let i = iu as usize; let o = at[i]; let (ne, l) = (elem[i] as usize, len[i] as usize); let mut w = o; let mut d = 0i32; let mut h = 0u32;
            for k in 0..ne { let e = list[o + k]; let x = left[e as usize]; if x == 0 { continue; } let over = x - mark; if over > 0 { d += over; list[w] = e; w += 1; h = h.wrapping_add(e); } else { left[e as usize] = 0; clique[e as usize] = Vec::new(); } }
            let e1 = w;
            for k in ne..l { let j = list[o + k]; let s = size[j as usize]; if s <= 0 { continue; } d += s; h = h.wrapping_add(j); list[w] = j; w += 1; }
            if d == 0 {
                // nothing but the new element: it goes out together with p
                let s = -size[i]; total -= s; out += s as usize; size[i] = 0; same[last[p] as usize] = iu; last[p] = last[i];
                continue;
            }
            deg[i] = deg[i].min(d);
            // the new element comes in as the first of the list; there is room, for p or an element with p in it has gone from it
            if w > e1 { list[w] = list[e1]; } if e1 > o { list[e1] = list[o]; } list[o] = p as u32; w += 1;
            elem[i] = (e1 - o + 1) as u32; len[i] = (w - o) as u32;
            h = h.wrapping_mul(2654435761) % nn as u32; hash[i] = h; chain[i] = bucket[h as usize]; bucket[h as usize] = iu; kept.push(iu);
        }
        top = top.max(total); mark += top + 1;
        // nodes that have become alike: the same number of elements and nodes, and the same ones
        for &iu in &kept {
            let h = hash[iu as usize] as usize; let mut i = bucket[h]; bucket[h] = NONE;
            while i != NONE && chain[i as usize] != NONE {
                let a = i as usize; let (ne, l) = (elem[a], len[a] as usize); tag += 1;
                for &x in &list[at[a] + 1..at[a] + l] { stamp[x as usize] = tag; }   // the first of every list is p
                let mut before = a; let mut j = chain[a];
                while j != NONE {
                    let b = j as usize;
                    if elem[b] == ne && len[b] as usize == l && list[at[b] + 1..at[b] + l].iter().all(|&x| stamp[x as usize] == tag) {
                        size[a] += size[b]; size[b] = 0; same[last[a] as usize] = j; last[a] = last[b]; j = chain[b]; chain[before] = j;
                    } else { before = b; j = chain[b]; }
                }
                i = chain[a];
            }
        }
        // back into the lists by degree
        let mut stay: Vec<u32> = Vec::with_capacity(kept.len());
        for &iu in &nodes {
            let i = iu as usize; let s = -size[i]; if s <= 0 { continue; } size[i] = s;
            let d = (deg[i] + total - s).min((nn - out) as i32 - s).max(0); deg[i] = d; let d = d as usize;
            next[i] = head[d]; prev[i] = NONE; if head[d] != NONE { prev[head[d] as usize] = iu; } head[d] = iu; if d < low { low = d; }
            stay.push(iu);
        }
        deg[p] = total; size[p] = 0; if stay.is_empty() { left[p] = 0; } clique[p] = stay;
        let mut i = p as u32; while i != NONE { order.push(i); i = same[i as usize]; }
    }
    order
}

/// Nested dissection by coordinates: split the nodes at the median of their longest extent, order each half first and
/// the nodes that join the halves (the separator) last, recursively. x holds three coordinates per node.
pub fn nested_dissection(nn: usize, g: &Graph, x: &[f64]) -> Vec<u32> {
    let mut order = Vec::with_capacity(nn);
    let mut side = vec![0u8; nn];   // 1 left, 2 right, while one set is being split
    fn split(set: Vec<u32>, g: &Graph, x: &[f64], side: &mut [u8], order: &mut Vec<u32>) {
        if set.len() <= 48 { order.extend_from_slice(&set); return; }
        let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
        for &v in &set { for d in 0..3 { let c = x[3 * v as usize + d]; if c < lo[d] { lo[d] = c; } if c > hi[d] { hi[d] = c; } } }
        let mut ax = 0; for d in 1..3 { if hi[d] - lo[d] > hi[ax] - lo[ax] { ax = d; } }
        let mut cs: Vec<f64> = set.iter().map(|&v| x[3 * v as usize + ax]).collect();
        let mid = cs.len() / 2; cs.select_nth_unstable_by(mid, |a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let med = cs[mid];
        let mut nl = 0; for &v in &set { let left = x[3 * v as usize + ax] < med; side[v as usize] = if left { 1 } else { 2 }; if left { nl += 1; } }
        if nl == 0 || nl == set.len() {
            // all on one side of the median (many equal coordinates): split by position in the set instead
            for (i, &v) in set.iter().enumerate() { side[v as usize] = if i < set.len() / 2 { 1 } else { 2 }; }
        }
        // separator: on the smaller boundary, the nodes with a neighbour on the other side
        let (mut bl, mut br) = (Vec::new(), Vec::new());
        for &v in &set {
            let s = side[v as usize];
            let touches = g.list[g.ptr[v as usize]..g.ptr[v as usize + 1]].iter().any(|&m| { let t = side[m as usize]; t != 0 && t != s });
            if touches { if s == 1 { bl.push(v); } else { br.push(v); } }
        }
        let sep = if bl.len() < br.len() { bl } else { br };
        for &v in &sep { side[v as usize] = 3; }
        let (mut l, mut r) = (Vec::new(), Vec::new());
        for &v in &set { match side[v as usize] { 1 => l.push(v), 2 => r.push(v), _ => {} } }
        for &v in &set { side[v as usize] = 0; }
        split(l, g, x, side, order); split(r, g, x, side, order);
        order.extend_from_slice(&sep);
    }
    split((0..nn as u32).collect(), g, x, &mut side, &mut order);
    order
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::spchol::SparseChol;
    /// Every node comes once, and on a square sheet the fill stays close to what nested dissection gives; also with every node doubled.
    #[test]
    fn minimum_degree_orders_a_sheet() {
        let n = 40usize; let id = |i: usize, j: usize| (j * (n + 1) + i) as u32; let nn = (n + 1) * (n + 1);
        let (mut conn, mut twin, mut x) = (Vec::new(), Vec::new(), Vec::new());
        for j in 0..=n { for i in 0..=n { x.extend_from_slice(&[i as f64, j as f64, 0.0]); } }
        for j in 0..n { for i in 0..n { let e = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]; conn.extend_from_slice(&e); for k in e { twin.push(2 * k); twin.push(2 * k + 1); } } }
        let g = neighbours(nn, 4, &conn); let o = min_degree(nn, &g);
        let mut seen = vec![false; nn]; for &v in &o { assert!(!seen[v as usize]); seen[v as usize] = true; } assert!(seen.iter().all(|&s| s));
        let (a, b): (SparseChol, SparseChol) = (SparseChol::plan(&g, 6, o), SparseChol::plan(&g, 6, nested_dissection(nn, &g, &x)));
        assert!(a.flops < 1.6 * b.flops, "{:e} {:e}", a.flops, b.flops);
        // a plan with a limit on its work: given up where that is reached, the same as ever where it is not
        let again = |most: f64| SparseChol::<f64>::plan_under(&g, 6, min_degree(nn, &g), most);
        assert!(again(a.flops).is_none() && again(0.5 * a.flops).is_none()); let c = again(a.flops * (1.0 + 1e-12)).expect("fits"); assert!(c.flops == a.flops && c.perm == a.perm && c.bytes() == a.bytes());
        let g2 = neighbours(2 * nn, 8, &twin); let o2 = min_degree(2 * nn, &g2); let c: SparseChol = SparseChol::plan(&g2, 3, o2);
        assert!(c.flops < 1.6 * b.flops, "{:e} {:e}", c.flops, b.flops);
        for bad in [0usize, 1, 2] { let g = Graph { ptr: (0..=bad).map(|_| 0).collect(), list: Vec::new() }; assert_eq!(min_degree(bad, &g).len(), bad); }
    }
}
