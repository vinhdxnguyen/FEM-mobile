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

/// Minimum degree on the node graph (quotient graph with element absorption, exact external degree,
/// mass elimination of indistinguishable nodes is not needed for correctness). Returns the elimination order.
pub fn min_degree(nn: usize, g: &Graph) -> Vec<u32> {
    // adjacency without self
    let mut adj: Vec<Vec<u32>> = (0..nn).map(|i| g.list[g.ptr[i]..g.ptr[i + 1]].iter().cloned().filter(|&m| m as usize != i).collect()).collect();
    // element lists: for each node, the eliminated nodes (elements) it touches; for each element, its node set
    let mut elems_of: Vec<Vec<u32>> = vec![Vec::new(); nn];
    let mut evars: Vec<Vec<u32>> = vec![Vec::new(); nn];
    let mut gone = vec![false; nn];
    let mut absorbed = vec![false; nn];
    let mut deg: Vec<usize> = adj.iter().map(|a| a.len()).collect();
    // bucket queue on degree
    let maxd = nn + 1;
    let mut head = vec![u32::MAX; maxd + 1];
    let mut next = vec![u32::MAX; nn];
    let mut prev = vec![u32::MAX; nn];
    let ins = |v: usize, d: usize, head: &mut [u32], next: &mut [u32], prev: &mut [u32]| {
        let h = head[d]; next[v] = h; prev[v] = u32::MAX; if h != u32::MAX { prev[h as usize] = v as u32; } head[d] = v as u32;
    };
    let del = |v: usize, d: usize, head: &mut [u32], next: &mut [u32], prev: &mut [u32]| {
        let (p, n) = (prev[v], next[v]);
        if p != u32::MAX { next[p as usize] = n; } else { head[d] = n; }
        if n != u32::MAX { prev[n as usize] = p; }
    };
    for v in 0..nn { ins(v, deg[v], &mut head, &mut next, &mut prev); }
    let mut order = Vec::with_capacity(nn);
    let mut mind = 0usize;
    let mut mark = vec![0u32; nn];
    let mut stamp = 1u32;
    let mut reach: Vec<u32> = Vec::new();
    while order.len() < nn {
        while head[mind] == u32::MAX { mind += 1; }
        let p = head[mind] as usize;
        del(p, deg[p], &mut head, &mut next, &mut prev);
        gone[p] = true; order.push(p as u32);
        // the new element p: its variables are the union of p's live neighbours and the variables of p's elements
        stamp += 1; reach.clear(); mark[p] = stamp;
        for &m in adj[p].iter() { let m = m as usize; if !gone[m] && mark[m] != stamp { mark[m] = stamp; reach.push(m as u32); } }
        let pe = std::mem::take(&mut elems_of[p]);
        for &e in pe.iter() {
            let e = e as usize; if absorbed[e] { continue; }
            for &m in evars[e].iter() { let m = m as usize; if !gone[m] && mark[m] != stamp { mark[m] = stamp; reach.push(m as u32); } }
            absorbed[e] = true; evars[e] = Vec::new();
        }
        evars[p] = reach.clone();
        adj[p] = Vec::new();
        // update the neighbours: drop absorbed elements and edges now covered by the element, recompute degree
        let mut st2 = stamp;
        for &v in reach.iter() {
            let v = v as usize;
            elems_of[v].retain(|&e| !absorbed[e as usize]);
            elems_of[v].push(p as u32);
            adj[v].retain(|&m| { let m = m as usize; !gone[m] && mark[m] != stamp });
            // external degree: union of adj[v] and all its elements' variables, minus v
            st2 += 1; let mut d = 0usize;
            for &m in adj[v].iter() { let m = m as usize; if mark[m] != st2 && mark[m] != stamp { mark[m] = st2; d += 1; } }
            // reach itself counts (excluding v)
            d += reach.len() - 1;
            for &e in elems_of[v].iter() {
                let e = e as usize; if e == p { continue; }
                for &m in evars[e].iter() { let m = m as usize; if m != v && !gone[m] && mark[m] != st2 && mark[m] != stamp { mark[m] = st2; d += 1; } }
            }
            del(v, deg[v], &mut head, &mut next, &mut prev);
            deg[v] = d; ins(v, d, &mut head, &mut next, &mut prev);
            if d < mind { mind = d; }
        }
        // the marks above re-used reach's stamp; move the stamp past every value handed out
        stamp = st2 + 1;
        // restore reach marks for later rounds (not needed: stamps only grow)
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
