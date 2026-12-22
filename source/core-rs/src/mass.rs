//! The mass matrix of a plate, shell or solid model over its nodes, one half of it: one number for a pair of neighbours for the
//! movements (the same in x, y and z), and where shells meet a symmetric 3 x 3 block for the turns (no mass on the turn about the
//! element normal). The parts that are not elements bring their own small tables and are not in here.
use crate::kern::give;
use crate::meter::ops;
use crate::order::Graph;

pub struct MassSym {
    pub nn: usize, pub nd: usize,
    /// the rows follow this order of the nodes; row k: its own entry first, then every neighbour that comes later in the order
    order: Vec<u32>, ptr: Vec<u32>, col: Vec<u32>, mt: Vec<f64>,
    /// where the block of the turns of an entry starts in `mr` (xx xy xz yy yz zz); empty when every entry has one
    at: Vec<u32>, mr: Vec<f64>,
    /// operations of one product with a vector
    work: f64,
}
const NONE: u32 = u32::MAX;

impl MassSym {
    /// Structure from the node graph; `turns(node)` tells whether a shell meets the node.
    pub fn new(g: &Graph, nd: usize, order: Vec<u32>, turns: Option<&[u8]>) -> MassSym {
        let nn = order.len(); let mut place = vec![0u32; nn]; for (k, &v) in order.iter().enumerate() { place[v as usize] = k as u32; }
        let mut ptr = Vec::with_capacity(nn + 1); ptr.push(0u32); let mut col: Vec<u32> = Vec::with_capacity(g.list.len() / 2 + nn);
        for (k, &v) in order.iter().enumerate() {
            col.push(v); let s = col.len(); for &m in &g.list[g.ptr[v as usize]..g.ptr[v as usize + 1]] { if place[m as usize] as usize > k { col.push(m); } }
            col[s..].sort_unstable(); ptr.push(col.len() as u32);
        }
        let n = col.len(); let mut at = Vec::new(); let mut nr = if nd == 6 { n } else { 0 };
        if let (6, Some(t)) = (nd, turns) { nr = 0; at = vec![NONE; n]; for k in 0..nn { if t[order[k] as usize] == 0 { continue; } for p in ptr[k] as usize..ptr[k + 1] as usize { if t[col[p] as usize] != 0 { at[p] = nr as u32; nr += 1; } } } }
        // an entry off the diagonal works both ways: 6 operations for the movements and 18 for the turns each time
        let own = if nr == 0 { 0 } else if at.is_empty() { nn } else { (0..nn).filter(|&k| at[ptr[k] as usize] != NONE).count() };
        let work = (6 * (2 * n - nn) + 18 * (2 * nr - own) + nn * nd) as f64;
        MassSym { nn, nd, order, ptr, col, mt: vec![0.0; n], at, mr: vec![0.0; nr * 6], work }
    }
    #[inline] fn turn(&self, p: usize) -> Option<&[f64]> { if self.mr.is_empty() { return None; } let k = if self.at.is_empty() { p } else if self.at[p] == NONE { return None; } else { self.at[p] as usize }; Some(&self.mr[6 * k..6 * k + 6]) }
    /// Every row's place by node, for `add`.
    pub fn places(&self) -> Vec<u32> { let mut place = vec![0u32; self.nn]; for (k, &v) in self.order.iter().enumerate() { place[v as usize] = k as u32; } place }
    /// Add an element: its nodes, its table of the integrals of Ni Nj, the mass per area or volume on the movements and on the turns, its normal.
    pub fn add(&mut self, nodes: &[u32], mm: &[f64], mt: f64, mr: f64, nz: &[f64; 3], place: &[u32]) {
        let nen = nodes.len(); let r = [1.0 - nz[0] * nz[0], -nz[0] * nz[1], -nz[0] * nz[2], 1.0 - nz[1] * nz[1], -nz[1] * nz[2], 1.0 - nz[2] * nz[2]];
        for a in 0..nen { for b in a..nen {
            let m = mm[a * nen + b]; if m == 0.0 { continue; }
            let (i, j) = if place[nodes[a] as usize] <= place[nodes[b] as usize] { (nodes[a], nodes[b]) } else { (nodes[b], nodes[a]) };
            let k = place[i as usize] as usize; let (s, e) = (self.ptr[k] as usize, self.ptr[k + 1] as usize);
            let p = if i == j { s } else { s + 1 + self.col[s + 1..e].binary_search(&j).unwrap() };
            let m = if i == j && a != b { 2.0 * m } else { m };   // an element of three corners names one node twice: the pair counts from both sides, and both land here
            self.mt[p] += m * mt;
            if mr != 0.0 { let q = 6 * if self.at.is_empty() { p } else { self.at[p] as usize }; for t in 0..6 { self.mr[q + t] += m * mr * r[t]; } }
        } }
    }
    /// The mass that moves when everything is shifted along one axis.
    pub fn total(&self) -> f64 { let mut t = 0.0; for k in 0..self.nn { let (s, e) = (self.ptr[k] as usize, self.ptr[k + 1] as usize); t += self.mt[s]; for p in s + 1..e { t += 2.0 * self.mt[p]; } } t }
    /// The diagonal over all unknowns.
    pub fn diagonal(&self) -> Vec<f64> {
        let nd = self.nd; let mut d = vec![0.0; self.nn * nd];
        for k in 0..self.nn { let p = self.ptr[k] as usize; let o = self.order[k] as usize * nd; for c in 0..3 { d[o + c] = self.mt[p]; } if let Some(r) = self.turn(p) { d[o + 3] = r[0]; d[o + 4] = r[3]; d[o + 5] = r[5]; } }
        d
    }
    /// Every entry: the two nodes (the same one on the diagonal), the number for the movements and the block for the turns.
    pub fn each(&self, mut f: impl FnMut(u32, u32, f64, Option<&[f64]>)) { for k in 0..self.nn { for p in self.ptr[k] as usize..self.ptr[k + 1] as usize { f(self.order[k], self.col[p], self.mt[p], self.turn(p)); } } }
    pub fn bytes(&self) -> f64 { (self.mt.len() * 8 + self.mr.len() * 8 + (self.col.len() + self.at.len() + self.ptr.len() + self.order.len()) * 4) as f64 }

    /// y = M x over all unknowns; rows of held unknowns give zero.
    pub fn mul(&self, x: &[f64], y: &mut [f64], fix: &[u8]) {
        let nd = self.nd; for v in y.iter_mut() { *v = 0.0; } ops(self.work);
        for k in 0..self.nn {
            let i = self.order[k] as usize * nd; let (s, e) = (self.ptr[k] as usize, self.ptr[k + 1] as usize); let mut acc = [0.0f64; 6]; let mut xi = [0.0f64; 6]; xi[..nd].copy_from_slice(&x[i..i + nd]);
            for p in s..e {
                let j = self.col[p] as usize * nd; let m = self.mt[p]; let far = p > s;
                for c in 0..3 { acc[c] += m * x[j + c]; } if far { for c in 0..3 { y[j + c] += m * xi[c]; } }
                if let Some(r) = self.turn(p) {
                    let g = |a: f64, b: f64, c: f64| [r[0] * a + r[1] * b + r[2] * c, r[1] * a + r[3] * b + r[4] * c, r[2] * a + r[4] * b + r[5] * c];
                    let u = g(x[j + 3], x[j + 4], x[j + 5]); for c in 0..3 { acc[3 + c] += u[c]; }
                    if far { let u = g(xi[3], xi[4], xi[5]); for c in 0..3 { y[j + 3 + c] += u[c]; } }
                }
            }
            for c in 0..nd { y[i + c] += acc[c]; }
        }
        for i in 0..y.len() { if fix[i] != 0 { y[i] = 0.0; } }
    }
    /// The same for q vectors at once, kept row by row: row[u] is the row of unknown u (-1 when held), q numbers long.
    pub fn mul_many(&self, x: &[f64], y: &mut [f64], q: usize, row: &[i32]) {
        let nd = self.nd; for v in y.iter_mut() { *v = 0.0; } ops(self.work * q as f64);
        let mut xi = vec![0.0; nd * q]; let mut yi = vec![0.0; nd * q]; let mut xj = vec![0.0; 3 * q]; let mut yj = vec![0.0; 3 * q];
        for k in 0..self.nn {
            let i = self.order[k] as usize * nd; let (s, e) = (self.ptr[k] as usize, self.ptr[k + 1] as usize);
            if row[i..i + nd].iter().all(|&r| r < 0) { continue; }
            for c in 0..nd { let r = row[i + c]; if r >= 0 { xi[c * q..c * q + q].copy_from_slice(&x[r as usize * q..r as usize * q + q]); } else { xi[c * q..c * q + q].fill(0.0); } }
            yi.fill(0.0);
            for p in s..e {
                let j = self.col[p] as usize * nd; let far = p > s;
                pairs(&row[j..j + 3], x, y, q, &xi[..3 * q], &mut yi[..3 * q], &mut xj, &mut yj, far, |to, from| give(to, from, self.mt[p]));
                if let Some(r) = self.turn(p) { pairs(&row[j + 3..j + 6], x, y, q, &xi[3 * q..], &mut yi[3 * q..], &mut xj, &mut yj, far, |to, from| mix(to, from, r, q)); }
            }
            for c in 0..nd { let r = row[i + c]; if r >= 0 { give(&mut y[r as usize * q..r as usize * q + q], &yi[c * q..c * q + q], 1.0); } }
        }
    }
}
/// yi += B xj and, for another node, yj += B xi, for the three rows of node j; rows that do not follow each other go by way of xj and yj.
#[inline(always)]
fn pairs(rows: &[i32], x: &[f64], y: &mut [f64], q: usize, xi: &[f64], yi: &mut [f64], xj: &mut [f64], yj: &mut [f64], far: bool, op: impl Fn(&mut [f64], &[f64])) {
    let r0 = rows[0];
    if r0 >= 0 && rows[1] == r0 + 1 && rows[2] == r0 + 2 {
        let o = r0 as usize * q; op(yi, &x[o..o + 3 * q]); if far { op(&mut y[o..o + 3 * q], xi); }
        return;
    }
    for c in 0..3 { let r = rows[c]; if r >= 0 { xj[c * q..c * q + q].copy_from_slice(&x[r as usize * q..r as usize * q + q]); } else { xj[c * q..c * q + q].fill(0.0); } }
    op(yi, xj); if !far { return; }
    yj.fill(0.0); op(yj, xi);
    for c in 0..3 { let r = rows[c]; if r >= 0 { give(&mut y[r as usize * q..r as usize * q + q], &yj[c * q..c * q + q], 1.0); } }
}
/// Three rows of q += the symmetric block r times three rows of q.
#[inline(never)]
fn mix(y: &mut [f64], x: &[f64], r: &[f64], q: usize) {
    let (x0, rest) = x.split_at(q); let (x1, x2) = rest.split_at(q); let (y0, rest) = y.split_at_mut(q); let (y1, y2) = rest.split_at_mut(q);
    let (x2, y2) = (&x2[..q], &mut y2[..q]); let r = &r[..6];
    for k in 0..q { let (a, b, c) = (x0[k], x1[k], x2[k]); y0[k] += r[0] * a + r[1] * b + r[2] * c; y1[k] += r[1] * a + r[3] * b + r[4] * c; y2[k] += r[2] * a + r[4] * b + r[5] * c; }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::order::neighbours;
    /// Two elements, one of them of three corners with a node named twice: the half table multiplies as the whole one does.
    #[test]
    fn half_mass_matches_the_whole() {
        let conn = [0u32, 1, 2, 3, 1, 4, 2, 2]; let g = neighbours(5, 4, &conn); let nz = [0.6, 0.0, 0.8]; let (mt, mr) = (3.0, 0.7);
        let mm: Vec<f64> = (0..16).map(|k| { let (a, b) = (k / 4, k % 4); 1.0 + (a * b) as f64 + (a + b) as f64 * 0.1 }).collect();
        let mut whole = vec![0.0; 900];
        for el in conn.chunks(4) { for a in 0..4 { for b in 0..4 { let (i, j) = (el[a] as usize * 6, el[b] as usize * 6); let m = mm[a * 4 + b]; for c in 0..3 {
            whole[(i + c) * 30 + j + c] += m * mt; for d in 0..3 { whole[(i + 3 + c) * 30 + j + 3 + d] += m * mr * (if c == d { 1.0 } else { 0.0 } - nz[c] * nz[d]); }
        } } } }
        let mut half = MassSym::new(&g, 6, vec![3, 1, 4, 0, 2], None); let place = half.places();
        for el in conn.chunks(4) { half.add(el, &mm, mt, mr, &nz, &place); }
        let x: Vec<f64> = (0..30).map(|k| ((k * 7) % 11) as f64 - 4.0).collect(); let mut y = vec![0.0; 30]; half.mul(&x, &mut y, &[0u8; 30]);
        let row: Vec<i32> = (0..30).collect(); let mut z = vec![0.0; 30]; half.mul_many(&x, &mut z, 1, &row); let diag = half.diagonal();
        for i in 0..30 { let want: f64 = (0..30).map(|j| whole[i * 30 + j] * x[j]).sum(); assert!((y[i] - want).abs() < 1e-11 && (z[i] - want).abs() < 1e-11, "{} {} {} {}", i, y[i], z[i], want); assert!((diag[i] - whole[i * 31]).abs() < 1e-12); }
        let want: f64 = (0..5).map(|i| (0..5).map(|j| whole[i * 180 + j * 6]).sum::<f64>()).sum(); assert!((half.total() - want).abs() < 1e-11);
    }
}
