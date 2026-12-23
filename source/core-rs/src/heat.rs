//! Heat conduction on the meshes of plates, shells and solids. One unknown per node: the temperature.
//!
//!   at rest:  K T = Q            conduction, heat carried off by a fluid at a surface, heat put in, temperatures that are held
//!   in time:  C T' + K T = Q     through `HeatOp`, which is the `Op` the steps in transient.rs ask for
//!
//! K is kept as one number per pair of neighbouring nodes. C is lumped at the nodes (one number per node): that takes no memory
//! to speak of and keeps a sudden change at a surface from undershooting, which the consistent table does on a coarse mesh.
//! A shell conducts in its own plane and has one temperature through its thickness.
//!
//! The last part is what a temperature does to the structure: `thermal_load` gives the nodal forces of the strain
//! alpha (T - T0) for the stress solve of the same mesh.
use crate::bcsr::BlockCsr;
use crate::dense::{chol, chol_solve};
use crate::elem3s::{btda, frame4, sh4, sh8, shell_d, solid_d};
use crate::elem3s::{Frame4, Sh4, Sh8};
use crate::meter::{aside, ops, span};
use crate::model3s::{Fail, Model3s, SOFT_MEM};
use crate::order::{min_degree, nested_dissection, neighbours, Graph};
use crate::spchol::SparseChol;
use crate::transient::Op;

/// Conductivity (W/m K), heat kept per volume and degree (density x specific heat, J/m3 K), thickness (shells, m), heat made inside (W/m3).
#[derive(Clone, Copy, Debug)]
pub struct HMat { pub k: f64, pub rc: f64, pub t: f64, pub q: f64 }

/// A piece of surface where heat crosses: a face of four nodes or an edge of two (m), times the width w (1 for a face, the
/// thickness for a shell's edge). The heat that comes in per area is g - h T: h is the film coefficient of a fluid (W/m2 K), and g
/// holds h times the fluid's temperature plus any heat put in directly (W/m2).
#[derive(Clone, Copy, Debug)]
pub struct Patch { pub n: [u32; 4], pub m: usize, pub h: f64, pub g: f64, pub w: f64 }

pub struct HeatModel {
    /// 4: flat shell elements, 8: bricks
    pub nen: usize,
    pub x: Vec<f64>, pub conn: Vec<u32>, pub emat: Vec<u32>, pub mats: Vec<HMat>, pub patches: Vec<Patch>,
    pub bad: std::cell::Cell<bool>,
}

const SG: [[f64; 3]; 8] = [[-1., -1., -1.], [1., -1., -1.], [1., 1., -1.], [-1., 1., -1.], [-1., -1., 1.], [1., -1., 1.], [1., 1., 1.], [-1., 1., 1.]];
const XI: [f64; 4] = [-1.0, 1.0, 1.0, -1.0];
const ET: [f64; 4] = [-1.0, -1.0, 1.0, 1.0];
fn gp() -> f64 { 1.0 / 3f64.sqrt() }
// the element routines are kept as calls here: the page is smaller for it, and none of this is where the time goes
#[inline(never)] fn s8(p: [f64; 3], x: &[f64]) -> Sh8 { sh8(p, x) }
#[inline(never)] fn s4(xi: f64, et: f64, x: &[f64; 4], y: &[f64; 4]) -> Sh4 { sh4(xi, et, x, y) }
#[inline(never)] fn fr4(x: &[f64]) -> Frame4 { frame4(x) }
#[inline(never)] fn bda(c: &mut [f64], n: usize, m: usize, b: &[f64], a: &[f64], r: usize, d: &[f64], w: f64, t: &mut [f64]) { btda(c, n, m, b, a, r, d, w, t) }
/// A factor is built when it costs no more than this (its own count of work); beyond it conjugate gradients are quicker for one unknown per node.
/// Timed on plates and blocks of 9,000 to 69,000 nodes (build/time-heat.js). Plates stepped in time: a step with the factor costs a third
/// of a step of conjugate gradients, which pays for the factor up to here. Plates at rest: one solve, so the factor only pays while it is small.
/// Solids: the factor of a block fills in so much that conjugate gradients win from a few thousand nodes on, at rest and in time.
const DIRECT_WORK: f64 = 6e8;
const DIRECT_WORK_REST: f64 = 1e8;
const DIRECT_WORK_SOLID: f64 = 3e7;
/// At rest a factor of a solid is only looked at up to this many nodes.
const TRY_FACTOR: usize = 3000;
/// A solid stepped in time: with this many rounds in a step or more the factor is looked at after all, and taken
/// when it earns back the work of making it within this many steps.
const MANY_ROUNDS: f64 = 25.0;
const PAYBACK: f64 = 30.0;

pub struct HeatOut { pub t: Vec<f64>, pub r: Vec<f64>, pub residual: f64, pub n: usize, pub method: i32, pub iterations: usize, pub bytes: f64 }

impl HeatModel {
    pub fn new(nen: usize, x: Vec<f64>, conn: Vec<u32>, emat: Vec<u32>, mats: Vec<HMat>) -> HeatModel {
        HeatModel { nen, x, conn, emat, mats, patches: Vec::new(), bad: std::cell::Cell::new(false) }
    }
    pub fn nn(&self) -> usize { self.x.len() / 3 }
    pub fn ne(&self) -> usize { self.conn.len() / self.nen }
    pub fn mat(&self, e: usize) -> &HMat { &self.mats[if self.emat.is_empty() { 0 } else { self.emat[e] as usize }] }
    pub fn graph(&self) -> Graph { neighbours(self.nn(), self.nen, &self.conn) }
    fn elem_x(&self, e: usize, out: &mut [f64; 24]) {
        for i in 0..self.nen { let n = self.conn[e * self.nen + i] as usize; out[3 * i..3 * i + 3].copy_from_slice(&self.x[3 * n..3 * n + 3]); }
    }
    /// The surface pieces. One whose nodes do not all belong to one element is left out; the number left out is returned.
    pub fn set_patches(&mut self, list: Vec<Patch>) -> usize {
        let g = self.graph(); let nn = self.nn(); let mut out = Vec::with_capacity(list.len()); let mut dropped = 0;
        'next: for p in list {
            if p.m != 2 && p.m != 4 { dropped += 1; continue; }
            for a in 0..p.m { if p.n[a] as usize >= nn { dropped += 1; continue 'next; } }
            for a in 0..p.m { for b in 0..p.m { if a != b && !g.list[g.ptr[p.n[a] as usize]..g.ptr[p.n[a] as usize + 1]].contains(&p.n[b]) { dropped += 1; continue 'next; } } }
            out.push(p);
        }
        self.patches = out; dropped
    }
    /// Conduction table (nen x nen, in ke) and the integral of each shape function over the element (ce), the thickness of a shell included.
    fn elem(&self, e: usize, ke: &mut [f64; 64], ce: &mut [f64; 8]) {
        let nen = self.nen; let m = self.mat(e); let mut xe = [0.0; 24]; self.elem_x(e, &mut xe);
        ke.fill(0.0); ce.fill(0.0); let gpv = gp(); let mut ok = true;
        if nen == 8 {
            for g in 0..8 {
                let s = s8([SG[g][0] * gpv, SG[g][1] * gpv, SG[g][2] * gpv], &xe); let w = s.det; if !(w > 0.0) { ok = false; }
                for i in 0..8 { ce[i] += w * s.n[i]; for j in 0..8 { ke[i * 8 + j] += m.k * w * (s.g[0][i] * s.g[0][j] + s.g[1][i] * s.g[1][j] + s.g[2][i] * s.g[2][j]); } }
            }
        } else {
            let f = fr4(&xe[..12]);
            for g in 0..4 {
                let s = s4(XI[g] * gpv, ET[g] * gpv, &f.x, &f.y); let w = s.det * m.t; if !(w > 0.0) { ok = false; }
                for i in 0..4 { ce[i] += w * s.n[i]; for j in 0..4 { ke[i * 4 + j] += m.k * w * (s.nx[i] * s.nx[j] + s.ny[i] * s.ny[j]); } }
            }
        }
        if !ok { self.bad.set(true); }
    }
    /// What a fluid film on a surface piece adds to the table (m x m, in ms) and the integral of each Ni over it (rs), the width included.
    /// The film's share is gathered on the diagonal (row sums), so that a strongly cooled coarse mesh cannot dip below the fluid's temperature.
    fn patch_m(&self, p: &Patch, ms: &mut [f64; 16], rs: &mut [f64; 4]) {
        ms.fill(0.0); rs.fill(0.0); let x = &self.x;
        let pt = |a: usize| { let n = p.n[a] as usize; [x[3 * n], x[3 * n + 1], x[3 * n + 2]] };
        if p.m == 2 {
            let (a, b) = (pt(0), pt(1)); let l = ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt() * p.w;
            ms[0] = l / 2.0; ms[3] = l / 2.0; rs[0] = l / 2.0; rs[1] = l / 2.0;
            return;
        }
        let c = [pt(0), pt(1), pt(2), pt(3)]; let gpv = gp();
        for g in 0..4 {
            let (xi, et) = (XI[g] * gpv, ET[g] * gpv); let (mut n, mut a, mut b) = ([0.0; 4], [0.0; 3], [0.0; 3]);
            for i in 0..4 {
                n[i] = 0.25 * (1.0 + XI[i] * xi) * (1.0 + ET[i] * et);
                let (dx, de) = (0.25 * XI[i] * (1.0 + ET[i] * et), 0.25 * ET[i] * (1.0 + XI[i] * xi));
                for k in 0..3 { a[k] += dx * c[i][k]; b[k] += de * c[i][k]; }
            }
            let cr = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
            let w = (cr[0] * cr[0] + cr[1] * cr[1] + cr[2] * cr[2]).sqrt() * p.w;
            for i in 0..4 { rs[i] += w * n[i]; }
        }
        for i in 0..4 { ms[i * 5] = rs[i]; }
    }
    /// K T: the heat that leaves each node by conduction and into the fluids, for the temperatures T.
    pub fn k_mul(&self, t: &[f64]) -> Vec<f64> {
        let nen = self.nen; let mut f = vec![0.0; t.len()]; let (mut ke, mut ce) = ([0.0; 64], [0.0; 8]); let mut te = [0.0; 8];
        for e in 0..self.ne() {
            let c = &self.conn[e * nen..e * nen + nen]; let mut any = false;
            for a in 0..nen { te[a] = t[c[a] as usize]; if te[a] != 0.0 { any = true; } }
            if !any { continue; }
            self.elem(e, &mut ke, &mut ce);
            for a in 0..nen { let mut s = 0.0; for b in 0..nen { s += ke[a * nen + b] * te[b]; } f[c[a] as usize] += s; }
        }
        let (mut ms, mut rs) = ([0.0; 16], [0.0; 4]);
        for p in self.patches.iter() {
            if p.h == 0.0 { continue; }
            self.patch_m(p, &mut ms, &mut rs);
            for a in 0..p.m { let mut s = 0.0; for b in 0..p.m { s += ms[a * p.m + b] * t[p.n[b] as usize]; } f[p.n[a] as usize] += p.h * s; }
        }
        f
    }
    /// Q: the heat put into each node (made inside, through the surface pieces, and what the fluids bring).
    pub fn load(&self) -> Vec<f64> {
        let nen = self.nen; let mut q = vec![0.0; self.nn()]; let (mut ke, mut ce) = ([0.0; 64], [0.0; 8]);
        for e in 0..self.ne() {
            let src = self.mat(e).q; if src == 0.0 { continue; }
            self.elem(e, &mut ke, &mut ce);
            for a in 0..nen { q[self.conn[e * nen + a] as usize] += src * ce[a]; }
        }
        let (mut ms, mut rs) = ([0.0; 16], [0.0; 4]);
        for p in self.patches.iter() { if p.g == 0.0 { continue; } self.patch_m(p, &mut ms, &mut rs); for a in 0..p.m { q[p.n[a] as usize] += p.g * rs[a]; } }
        q
    }
    /// C: the heat each node keeps per degree.
    pub fn capacity(&self) -> Vec<f64> {
        let nen = self.nen; let mut c = vec![0.0; self.nn()]; let (mut ke, mut ce) = ([0.0; 64], [0.0; 8]);
        for e in 0..self.ne() { self.elem(e, &mut ke, &mut ce); let rc = self.mat(e).rc; for a in 0..nen { c[self.conn[e * nen + a] as usize] += rc * ce[a]; } }
        c
    }
    /// K + s C, with the held nodes replaced by identity rows.
    fn assemble(&self, g: &Graph, fix: &[u8], s: f64, cap: &[f64]) -> BlockCsr {
        let nen = self.nen; let mut a = BlockCsr::from_graph(g, self.nn(), 1); let (mut ke, mut ce) = ([0.0; 64], [0.0; 8]);
        for e in 0..self.ne() { self.elem(e, &mut ke, &mut ce); a.add(&self.conn[e * nen..e * nen + nen], &ke[..nen * nen]); }
        let (mut ms, mut rs) = ([0.0; 16], [0.0; 4]);
        for p in self.patches.iter() {
            if p.h == 0.0 { continue; }
            self.patch_m(p, &mut ms, &mut rs); for v in ms.iter_mut() { *v *= p.h; }
            a.add(&p.n[..p.m], &ms[..p.m * p.m]);
        }
        if s != 0.0 { for i in 0..self.nn() { let d = a.find(i, i as u32); a.val[d] += s * cap[i]; } }
        a.hold(fix);
        a
    }
    /// True when something sets the level of the temperature: a held node or a fluid at a surface.
    pub fn has_level(&self, fix: &[u8]) -> bool { fix.iter().any(|&f| f != 0) || self.patches.iter().any(|p| p.h > 0.0) }

    /// The temperatures at rest. fix marks the nodes whose temperature is held at td.
    /// r is K T - Q: at a held node the heat that has to be put in there to hold it (negative: taken out), elsewhere nothing but rounding.
    pub fn steady(&self, fix: &[u8], td: &[f64], method: i32, mem: f64, rtol: f64, progress: &mut dyn FnMut(i32, f64) -> bool) -> Result<HeatOut, (Fail, i64, f64)> {
        let nn = self.nn();
        if nn == 0 || self.ne() == 0 { return Err((Fail::Empty, -1, 0.0)); }
        if !self.has_level(fix) { return Err((Fail::NoSupport, -1, 0.0)); }
        let q = self.load();
        let mut t: Vec<f64> = (0..nn).map(|i| if fix[i] != 0 { td[i] } else { 0.0 }).collect();
        let lift = self.k_mul(&t);
        let mut rhs: Vec<f64> = (0..nn).map(|i| if fix[i] != 0 { 0.0 } else { q[i] - lift[i] }).collect();
        let free = fix.iter().filter(|&&f| f == 0).count();
        let (mut kind, mut its, mut bytes) = (0, 0, 0.0);
        if free > 0 && rhs.iter().any(|&v| v != 0.0) {
            let mut op = HeatOp::new(self, fix, 0.0, method, mem, rtol, progress)?;
            if !op.solve_with(&mut rhs, &mut |i, _| progress(3, i as f64)) { return Err((if op.cancelled { Fail::Cancelled } else { Fail::IllCond }, -1, 0.0)); }
            kind = op.kind; its = op.its; bytes = op.bytes;
            for i in 0..nn { if fix[i] == 0 { t[i] = rhs[i]; } }
        }
        if self.bad.get() { return Err((Fail::BadElem, -1, 0.0)); }
        for v in t.iter() { if !v.is_finite() { return Err((Fail::IllCond, -1, 0.0)); } }
        let kt = self.k_mul(&t); let mut r = vec![0.0; nn]; let (mut top, mut worst) = (0f64, 0f64);
        for i in 0..nn { r[i] = kt[i] - q[i]; top = top.max(kt[i].abs()).max(q[i].abs()).max(lift[i].abs()); if fix[i] == 0 { worst = worst.max(r[i].abs()); } }   // the heat the held nodes pass on is part of the scale: an even field has no other
        let residual = if top > 0.0 { worst / top } else { 0.0 };
        if residual > 1e-5 { return Err((Fail::IllCond, -1, residual)); }
        Ok(HeatOut { t, r, residual, n: free, method: kind, iterations: its, bytes })
    }
    /// The heat that flows at the centre of every element, per area (W/m2): three parts along the global axes for each element.
    pub fn flux(&self, t: &[f64]) -> Vec<f64> {
        let nen = self.nen; let mut out = vec![0.0; 3 * self.ne()]; let mut xe = [0.0; 24];
        for e in 0..self.ne() {
            self.elem_x(e, &mut xe); let k = self.mat(e).k; let c = &self.conn[e * nen..e * nen + nen]; let mut gr = [0.0; 3];
            if nen == 8 {
                let s = s8([0.0; 3], &xe);
                for i in 0..8 { let ti = t[c[i] as usize]; for d in 0..3 { gr[d] += s.g[d][i] * ti; } }
            } else {
                let f = fr4(&xe[..12]); let s = s4(0.0, 0.0, &f.x, &f.y); let (mut gx, mut gy) = (0.0, 0.0);
                for i in 0..4 { let ti = t[c[i] as usize]; gx += s.nx[i] * ti; gy += s.ny[i] * ti; }
                for d in 0..3 { gr[d] = gx * f.r[d] + gy * f.r[3 + d]; }
            }
            for d in 0..3 { out[3 * e + d] = -k * gr[d]; }
        }
        out
    }
}

/* ---------- K + s C, ready to solve with ---------- */
/// y = A x for one unknown per node.
fn mul1(a: &BlockCsr, x: &[f64], y: &mut [f64]) {
    ops((2 * a.col.len()) as f64);
    for i in 0..a.nn { let mut s = 0.0; for p in a.ptr[i]..a.ptr[i + 1] { s += a.val[p] * x[a.col[p] as usize]; } y[i] = s; }
}
/// Conjugate gradients with the diagonal as preconditioner, on A x = r from x = 0, until |r| <= tol. w: three vectors of work space.
/// Returns the iterations, and whether it got there (0 iterations and false: stopped from outside).
fn cg1(a: &BlockCsr, dinv: &[f64], r: &mut [f64], x: &mut [f64], w: &mut [f64], tol: f64, maxit: usize, progress: &mut dyn FnMut(usize, f64) -> bool) -> (usize, bool, bool) {
    let _busy = span(); let n = r.len(); ops((3 * n) as f64); let (z, rest) = w.split_at_mut(n); let (p, q) = rest.split_at_mut(n);
    for v in x.iter_mut() { *v = 0.0; }
    let mut rz = 0.0; for i in 0..n { z[i] = dinv[i] * r[i]; p[i] = z[i]; rz += r[i] * z[i]; }
    let mut it = 0;
    while it < maxit {
        ops((13 * n) as f64);   // the products and sums of whole vectors in one step
        mul1(a, p, q);
        let mut pq = 0.0; for i in 0..n { pq += p[i] * q[i]; }
        if !(pq > 0.0) { return (it, false, false); }
        let al = rz / pq; let mut rr = 0.0;
        for i in 0..n { x[i] += al * p[i]; r[i] -= al * q[i]; rr += r[i] * r[i]; }
        it += 1;
        if it % 50 == 0 && !progress(it, rr.sqrt()) { return (it, false, true); }
        if rr.sqrt() <= tol { return (it, true, false); }
        let mut rz2 = 0.0; for i in 0..n { z[i] = dinv[i] * r[i]; rz2 += r[i] * z[i]; }
        let be = rz2 / rz; rz = rz2;
        for i in 0..n { p[i] = z[i] + be * p[i]; }
    }
    (it, false, false)
}
enum HFac { Sparse(SparseChol), Cg(BlockCsr, Vec<f64>) }
/// What a second look at the solver needs: the nodes' places and the memory allowed.
struct Later { x: Vec<f64>, mem: f64 }
/// The structure of the factor, on whichever order needs less work: nested dissection by coordinates or minimum degree.
fn plan_factor(nn: usize, g: &Graph, x: &[f64]) -> SparseChol {
    let (a, b): (SparseChol, SparseChol) = (SparseChol::plan(g, 1, nested_dissection(nn, g, x)), SparseChol::plan(g, 1, min_degree(nn, g)));
    if b.flops < a.flops { b } else { a }
}
/// The operator of the steps in time, and of the solve at rest (s = 0). All vectors run over all the nodes; held ones stay zero.
pub struct HeatOp { n: usize, fix: Vec<u8>, cap: Vec<f64>, fac: HFac, rtol: f64, pub its: usize, pub kind: i32, pub bytes: f64, pub cancelled: bool, last: Vec<f64>, r: Vec<f64>, d: Vec<f64>, w: Vec<f64>, later: Option<Later>, solves: usize }
impl HeatOp {
    /// method 0 picks: the sparse factor while it is cheap to build and fits `mem`, else conjugate gradients. 2 sparse factor, 3 conjugate gradients.
    pub fn new(m: &HeatModel, fix: &[u8], s: f64, method: i32, mem: f64, rtol: f64, progress: &mut dyn FnMut(i32, f64) -> bool) -> Result<HeatOp, (Fail, i64, f64)> {
        let nn = m.nn();
        if nn == 0 || m.ne() == 0 { return Err((Fail::Empty, -1, 0.0)); }
        let g = m.graph(); let ab = ((g.list.len() + nn) * 12 + (nn + 1) * 8) as f64; let vecs = (nn * 8 * 8) as f64;
        let mem = if mem > 0.0 { mem } else { 1.5e9 };
        let mut kind = method; let mut symb: Option<SparseChol> = None;
        // A solid: conjugate gradients cost nothing to set up and need few rounds on a chunky mesh, where a factor is heavy. Stepped in
        // time it starts that way at any size and `rethink` looks again after three steps; at rest a factor is only planned on a small mesh.
        let later = kind == 0 && m.nen == 8 && s != 0.0;
        if kind == 0 && m.nen == 8 && (later || nn > TRY_FACTOR) { kind = 3; }
        if kind != 3 {
            let sc = plan_factor(nn, &g, &m.x);
            let fits = sc.bytes() + ab + vecs <= mem;
            let limit = if m.nen == 8 { DIRECT_WORK_SOLID } else if s != 0.0 { DIRECT_WORK } else { DIRECT_WORK_REST };
            if kind == 0 { kind = if fits && sc.flops <= limit && sc.bytes() <= SOFT_MEM { 2 } else { 3 }; }
            else if !fits { return Err((Fail::TooBig, nn as i64, sc.flops)); }
            if kind == 2 { symb = Some(sc); }
        }
        if ab + vecs > mem { return Err((Fail::TooBig, nn as i64, 0.0)); }
        progress(1, 0.0);
        let cap = if s != 0.0 { m.capacity() } else { vec![0.0; nn] };
        let a = m.assemble(&g, fix, s, &cap);
        if m.bad.get() { return Err((Fail::BadElem, -1, 0.0)); }
        if !progress(2, 0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
        let (fac, bytes) = if kind == 2 {
            let mut sc = symb.take().unwrap();
            let mut cb = |done: f64| progress(2, done);
            match sc.factor(&a, &mut cb) { Ok(()) => {}, Err(-2) => return Err((Fail::Cancelled, -1, 0.0)), Err(node) => return Err((Fail::Unstable, node, 0.0)) }
            let b = sc.bytes(); (HFac::Sparse(sc), b)
        } else {
            kind = 3; let mut dinv = vec![0.0; nn];
            for i in 0..nn { let d = a.val[a.find(i, i as u32)]; if !(d > 0.0) { return Err((Fail::Unstable, i as i64, 0.0)); } dinv[i] = 1.0 / d; }
            let b = a.bytes() + (nn * 8) as f64; (HFac::Cg(a, dinv), b)
        };
        let w = if kind == 3 { nn } else { 0 };
        Ok(HeatOp { n: nn, fix: fix[..nn].to_vec(), cap, fac, rtol: if rtol > 0.0 { rtol } else { 1e-9 }, its: 0, kind, bytes: bytes + vecs, cancelled: false, last: vec![0.0; w], r: vec![0.0; w], d: vec![0.0; w], w: vec![0.0; 3 * w],
            later: if later { Some(Later { x: m.x.clone(), mem }) } else { None }, solves: 0 })
    }
    /// The second look, three steps into a run on a solid (the first steps after a sudden change take more rounds than the rest, so
    /// the third is the one counted). By then the rounds a step takes are known. Few: conjugate gradients stay, and
    /// nothing more is worked out. Many (a thin or finely meshed solid, a long step): the factor is planned, and taken when a step with
    /// it is clearly lighter and the making is earned back within PAYBACK steps. Work is counted in multiplications, never timed, so a
    /// run takes the same turn on every device and in the background.
    fn rethink(&mut self, rounds: usize) {
        let l = match self.later.take() { Some(l) => l, None => return };
        let n = self.n; let avg = rounds as f64;
        if avg < MANY_ROUNDS { return; }
        let _plan = aside();
        let sc = {
            let a = match &self.fac { HFac::Cg(a, _) => a, _ => return };
            let mut ptr = Vec::with_capacity(n + 1); let mut list: Vec<u32> = Vec::with_capacity(a.col.len()); ptr.push(0);
            for i in 0..n { for p in a.ptr[i]..a.ptr[i + 1] { if a.col[p] as usize != i { list.push(a.col[p]); } } ptr.push(list.len()); }
            let mut sc = plan_factor(n, &Graph { ptr, list }, &l.x);
            let cg = avg * (a.col.len() + 6 * n) as f64; let direct = (2 * sc.fill + 2 * n) as f64;
            if 3.0 * direct > cg || sc.flops > PAYBACK * (cg - direct) || sc.bytes() > SOFT_MEM || self.bytes + sc.bytes() > l.mem { return; }
            if sc.factor(a, &mut |_| true).is_err() { return; }
            self.bytes += sc.bytes() - a.bytes() - (n * 8) as f64;
            sc
        };
        self.fac = HFac::Sparse(sc); self.kind = 2;
        self.last = Vec::new(); self.r = Vec::new(); self.d = Vec::new(); self.w = Vec::new();
    }
    /// x <- (K + s C)^-1 x, with a say in whether to go on.
    pub fn solve_with(&mut self, x: &mut [f64], progress: &mut dyn FnMut(usize, f64) -> bool) -> bool {
        let n = self.n; let before = self.its;
        for i in 0..n { if self.fix[i] != 0 { x[i] = 0.0; } }
        match &mut self.fac {
            HFac::Sparse(sc) => sc.solve(x),
            HFac::Cg(a, dinv) => {
                // temperatures change little from one step to the next: the last answer is the start, and only what is missing is asked for
                let bn = x.iter().map(|v| v * v).sum::<f64>().sqrt();
                ops((6 * n) as f64);
                if bn == 0.0 { for v in self.last.iter_mut() { *v = 0.0; } return true; }
                mul1(a, &self.last, &mut self.r);
                let mut rn = 0.0; for i in 0..n { self.r[i] = x[i] - self.r[i]; rn += self.r[i] * self.r[i]; }
                let tol = self.rtol * bn;
                if rn.sqrt() > tol {
                    let (its, ok, stopped) = cg1(a, dinv, &mut self.r, &mut self.d, &mut self.w, tol, 20 * n + 1000, &mut |i, r| progress(i, r / bn));
                    self.its += its;
                    if !ok { self.cancelled = stopped; return false; }
                    for i in 0..n { self.last[i] += self.d[i]; }
                }
                x.copy_from_slice(&self.last);
            }
        }
        if self.later.is_some() { self.solves += 1; if self.solves >= 3 { self.rethink(self.its - before); } }
        true
    }
}
impl Op for HeatOp {
    fn n(&self) -> usize { self.n }
    fn mul_m(&self, x: &[f64], y: &mut [f64]) { ops(self.n as f64); for i in 0..self.n { y[i] = if self.fix[i] != 0 { 0.0 } else { self.cap[i] * x[i] }; } }
    fn solve(&mut self, x: &mut [f64]) -> bool { self.solve_with(x, &mut |_, _| true) }
    fn bytes(&self) -> f64 { self.bytes }
    fn method(&self) -> i32 { self.kind }
    fn iterations(&self) -> usize { self.its }
}

/* ---------- the steps in time ---------- */
/// Steps of  C T' + K T = Q(t)  with the one-parameter rule: theta = 1 looks only at the end of the step (backward Euler: never
/// oscillates, first order), 1/2 is the trapezoidal rule (Crank-Nicolson: second order, can ripple after a sudden change).
/// Works on any `Op` built with s = 1 / (theta dt). The unknowns are T - base, base being the held temperatures.
pub struct Theta {
    pub op: Box<dyn Op>, pub dt: f64, pub theta: f64, pub n: usize,
    pub u: Vec<f64>, pub base: Vec<f64>, fix: Vec<u8>, pub step: usize,
    np: usize, pats: Vec<f64>, fnow: Vec<f64>,
    t: Vec<f64>, rhs: Vec<f64>, probes: Vec<u32>,
    every: usize, max_frames: usize,
    /// every `every`-th state (temperatures, the held ones included) in single precision, the start included
    pub frames: Vec<f32>,
}
impl Theta {
    pub fn s(dt: f64, theta: f64) -> f64 { 1.0 / (theta * dt) }
    /// fix marks the held nodes, base their temperatures (zero at the others).
    pub fn new(op: Box<dyn Op>, dt: f64, theta: f64, fix: Vec<u8>, base: Vec<f64>) -> Theta {
        let n = op.n();
        Theta { op, dt, theta, n, u: vec![0.0; n], base, fix, step: 0, np: 0, pats: Vec::new(), fnow: Vec::new(), t: vec![0.0; n], rhs: vec![0.0; n], probes: Vec::new(), every: 0, max_frames: 0, frames: Vec::new() }
    }
    /// The heat inputs: np vectors of n, one after the other. The input at a time is their sum with that time's factors.
    pub fn set_loads(&mut self, np: usize, pats: Vec<f64>) { self.np = np; self.pats = pats; }
    /// probes: nodes whose temperature is listed at every step. Every `every`-th state is kept, up to max_frames.
    pub fn watch(&mut self, probes: Vec<u32>, every: usize, max_frames: usize) { self.probes = probes; self.every = every; self.max_frames = max_frames; }
    /// The temperatures at the start (all nodes; the held ones are taken from base whatever is given), and the load factors then.
    pub fn start(&mut self, t0: &[f64], f0: &[f64]) {
        for i in 0..self.n { self.u[i] = if self.fix[i] != 0 { 0.0 } else { t0[i] }; }
        self.fnow = f0[..self.np].to_vec(); self.step = 0; self.frames = Vec::new(); self.keep();
    }
    fn keep(&mut self) {
        if self.every > 0 && self.step % self.every == 0 && self.frames.len() < self.max_frames * self.n { let b = &self.base; self.frames.extend(self.u.iter().zip(b.iter()).map(|(&x, &y)| (x + y) as f32)); }
    }
    pub fn nframes(&self) -> usize { if self.n == 0 { 0 } else { self.frames.len() / self.n } }
    pub fn temperature(&self) -> Vec<f64> { self.u.iter().zip(self.base.iter()).map(|(a, b)| a + b).collect() }
    /// Take `nsteps` steps. tab: the load factors, np for each step, for the times (step + 1) dt on.
    /// Returns for each step the temperatures of the probes, then the lowest and the highest of all. Err when a solve failed.
    pub fn run(&mut self, nsteps: usize, tab: &[f64]) -> Result<Vec<f64>, ()> {
        let (n, np, th) = (self.n, self.np, self.theta); let s = Theta::s(self.dt, th); let w = self.probes.len() + 2;
        let mut hist = Vec::with_capacity(nsteps * w); let _busy = span();
        for j in 0..nsteps {
            let f = &tab[j * np..j * np + np]; ops((n * (5 + 2 * np)) as f64);
            for i in 0..n { self.t[i] = s * self.u[i]; }
            self.op.mul_m(&self.t, &mut self.rhs);
            for k in 0..np { let fk = (1.0 - th) * self.fnow[k] + th * f[k]; if fk != 0.0 { let pk = &self.pats[k * n..k * n + n]; for i in 0..n { self.rhs[i] += fk * pk[i]; } } }
            if !self.op.solve(&mut self.rhs) { return Err(()); }
            let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY); let it = 1.0 / th;
            for i in 0..n {
                // a held node: the solve gives zero and the unknown is zero, so it stays
                let un = self.u[i] + (self.rhs[i] - self.u[i]) * it; self.u[i] = un;
                let tv = un + self.base[i]; if tv < lo { lo = tv; } if tv > hi { hi = tv; }
            }
            self.fnow.copy_from_slice(f); self.step += 1;
            if !(lo.is_finite() && hi.is_finite()) { return Err(()); }
            self.keep();
            for &q in self.probes.iter() { hist.push(self.u[q as usize] + self.base[q as usize]); }
            hist.push(lo); hist.push(hi);
        }
        Ok(hist)
    }
}

/* ---------- what a temperature does to the structure ---------- */
/// Nodal forces on the stress model `m` for the thermal strain alpha (T - T0): `alpha` per material, `dt` = T - T0 per node.
/// The forces are the consistent ones, the element's own extra shapes included, so a temperature that varies evenly
/// through a free body bends it without any stress, as it should. A shell takes the temperature of its mid-surface.
pub fn thermal_load(m: &Model3s, alpha: &[f64], dt: &[f64]) -> Vec<f64> {
    let (nen, nd) = (m.nen(), m.nd()); let mut f = vec![0.0; m.nn() * nd]; let mut xe = [0.0; 24]; let gpv = gp();
    let mut te = [0.0; 8];
    for e in 0..m.ne() {
        let c = &m.conn[e * nen..e * nen + nen]; let mi = if m.emat.is_empty() { 0 } else { m.emat[e] as usize }; let al = if mi < alpha.len() { alpha[mi] } else { 0.0 };
        let mut any = false;
        for a in 0..nen { te[a] = al * dt[c[a] as usize]; if te[a] != 0.0 { any = true; } }
        if !any { continue; }
        m.elem_x(e, &mut xe); let mt = m.mat(e);
        if nd == 3 {
            // brick: B' D e_th on the nodes, less what the nine extra shapes take of it
            let d = solid_d(mt.e, mt.nu); let beta = mt.e / (1.0 - 2.0 * mt.nu);
            let s0 = s8([0.0; 3], &xe); let (mut b, mut ga, mut tt) = ([0.0; 144], [0.0; 54], [0.0; 144]);
            let (mut kua, mut kaa, mut fu, mut fa) = ([0.0; 216], [0.0; 81], [0.0; 24], [0.0; 9]);
            for g in 0..8 {
                let p = [SG[g][0] * gpv, SG[g][1] * gpv, SG[g][2] * gpv]; let s = s8(p, &xe); let w = s.det; let q = s0.det / w;
                let mut dm = [[0.0; 8]; 3];
                for cc in 0..3 { for i in 0..3 { dm[cc][i] = s0.inv[cc * 3 + i] * (-2.0 * p[i]) * q; } }
                bmat(&mut b, 8, &s.g); bmat(&mut ga, 3, &dm);
                bda(&mut kua, 24, 9, &b, &ga, 6, &d, w, &mut tt); bda(&mut kaa, 9, 9, &ga, &ga, 6, &d, w, &mut tt);
                let mut th = 0.0; for i in 0..8 { th += s.n[i] * te[i]; }
                let sw = beta * th * w;
                for i in 0..8 { for cc in 0..3 { fu[3 * i + cc] += sw * s.g[cc][i]; } }
                for i in 0..3 { for cc in 0..3 { fa[3 * i + cc] += sw * dm[cc][i]; } }
            }
            take_off(&mut fu, &kua, &mut kaa, &mut fa);
            for a in 0..8 { let q = c[a] as usize * 3; for cc in 0..3 { f[q + cc] += fu[3 * a + cc]; } }
        } else if let Some(l) = &mt.lam {
            let q = crate::lam3s::lam_swell(&xe[..12], l, &te[..4]);
            for a in 0..4 { let o = c[a] as usize * 6; for cc in 0..6 { f[o + cc] += q[6 * a + cc]; } }
        } else {
            // shell: the membrane force E t e_th / (1 - nu) in both directions of its plane, less what the four extra membrane shapes take
            let fr = fr4(&xe[..12]); let d = shell_d(mt.e, mt.nu, mt.t); let nb = d.dm[0] + d.dm[1];
            let s0 = s4(0.0, 0.0, &fr.x, &fr.y); let (j0, jj0) = (s0.det, s0.j);
            let (mut bm, mut ba, mut tt) = ([0.0; 24], [0.0; 12], [0.0; 24]);
            let (mut kma, mut kaa, mut fm, mut fa) = ([0.0; 32], [0.0; 16], [0.0; 8], [0.0; 4]);
            for g in 0..4 {
                let (xi, et) = (XI[g] * gpv, ET[g] * gpv); let s = s4(xi, et, &fr.x, &fr.y); let w = s.det;
                bm.fill(0.0); ba.fill(0.0);
                for i in 0..4 { let o = 2 * i; bm[o] = s.nx[i]; bm[8 + o + 1] = s.ny[i]; bm[16 + o] = s.ny[i]; bm[16 + o + 1] = s.nx[i]; }
                let q = j0 / w; let m1 = -2.0 * xi * q / j0; let m2 = -2.0 * et * q / j0;
                let (d1x, d2x, d1y, d2y) = (jj0[3] * m1, -jj0[1] * m2, -jj0[2] * m1, jj0[0] * m2);
                ba[0] = d1x; ba[1] = d2x; ba[6] = d1y; ba[7] = d2y; ba[8] = d1y; ba[9] = d2y; ba[10] = d1x; ba[11] = d2x;
                bda(&mut kma, 8, 4, &bm, &ba, 3, &d.dm, w, &mut tt); bda(&mut kaa, 4, 4, &ba, &ba, 3, &d.dm, w, &mut tt);
                let mut th = 0.0; for i in 0..4 { th += s.n[i] * te[i]; }
                let sw = nb * th * w;
                for i in 0..4 { fm[2 * i] += sw * s.nx[i]; fm[2 * i + 1] += sw * s.ny[i]; }
                for j in 0..4 { fa[j] += sw * (ba[j] + ba[4 + j]); }
            }
            take_off(&mut fm, &kma, &mut kaa, &mut fa);
            let r = fr.r;
            for a in 0..4 { let q = c[a] as usize * 6; for cc in 0..3 { f[q + cc] += r[cc] * fm[2 * a] + r[3 + cc] * fm[2 * a + 1]; } }
            // a warped element: the forces act on the corners dropped onto its plane, so each real corner takes a moment with them
            if !fr.flat { for a in 0..4 { let q = c[a] as usize * 6; let (mx, my) = (fr.z[a] * fm[2 * a + 1], -fr.z[a] * fm[2 * a]); for cc in 0..3 { f[q + 3 + cc] += r[cc] * mx + r[3 + cc] * my; } } }
        }
    }
    f
}
/// What to take off the centre values of the stress solve (the six per element that `Model3s::centres` gives) for the same
/// temperatures: a solid's three direct stresses, a shell's two direct membrane forces.
pub fn thermal_centres(m: &Model3s, alpha: &[f64], dt: &[f64]) -> Vec<f64> {
    let (nen, nd) = (m.nen(), m.nd()); let mut out = vec![0.0; 6 * m.ne()];
    for e in 0..m.ne() {
        let mi = if m.emat.is_empty() { 0 } else { m.emat[e] as usize }; let al = if mi < alpha.len() { alpha[mi] } else { 0.0 };
        let mut th = 0.0; for a in 0..nen { th += dt[m.conn[e * nen + a] as usize]; }
        th *= al / nen as f64; let mt = m.mat(e);
        if nd == 3 { let v = mt.e / (1.0 - 2.0 * mt.nu) * th; out[6 * e] = v; out[6 * e + 1] = v; out[6 * e + 2] = v; }
        else if let Some(l) = &mt.lam { let mut xe = [0.0; 24]; m.elem_x(e, &mut xe); let q = l.swell(&crate::elem3s::frame4(&xe[..12]).r); for i in 0..6 { out[6 * e + i] = q[i] * th; } }
        else { let v = mt.e * mt.t / (1.0 - mt.nu) * th; out[6 * e] = v; out[6 * e + 1] = v; }
    }
    out
}
/// f -= Kua inv(Kaa) fa: the share of a load that the element's extra shapes carry.
#[inline(never)] fn take_off(f: &mut [f64], kua: &[f64], kaa: &mut [f64], fa: &mut [f64]) {
    let (n, m) = (f.len(), fa.len());
    if chol(kaa, m) { chol_solve(kaa, m, fa, 0, 1); for i in 0..n { let mut s = 0.0; for k in 0..m { s += kua[i * m + k] * fa[k]; } f[i] -= s; } }
}
#[inline(never)] fn bmat(b: &mut [f64], n: usize, g: &[[f64; 8]; 3]) {
    b.fill(0.0); let w = 3 * n;
    for i in 0..n {
        let o = 3 * i; let (gx, gy, gz) = (g[0][i], g[1][i], g[2][i]);
        b[o] = gx; b[w + o + 1] = gy; b[2 * w + o + 2] = gz; b[3 * w + o] = gy; b[3 * w + o + 1] = gx; b[4 * w + o + 1] = gz; b[4 * w + o + 2] = gy; b[5 * w + o] = gz; b[5 * w + o + 2] = gx;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::element::Mat;
    use crate::model3s::Opts;
    use std::f64::consts::PI;

    fn close(name: &str, got: f64, want: f64, rel: f64) { assert!((got - want).abs() <= rel * want.abs() + 1e-9, "{name}: got {got} want {want}"); }
    /// A block of bricks, nx x ny x nz elements over lx x ly x lz. Node (i, j, k) is i + (nx + 1) (j + (ny + 1) k).
    fn block(nx: usize, ny: usize, nz: usize, lx: f64, ly: f64, lz: f64) -> (Vec<f64>, Vec<u32>) {
        let (mx, my) = (nx + 1, ny + 1); let mut x = Vec::new(); let mut c = Vec::new();
        for k in 0..=nz { for j in 0..=ny { for i in 0..=nx { x.extend_from_slice(&[lx * i as f64 / nx as f64, ly * j as f64 / ny as f64, lz * k as f64 / nz as f64]); } } }
        let id = |i: usize, j: usize, k: usize| (i + mx * (j + my * k)) as u32;
        for k in 0..nz { for j in 0..ny { for i in 0..nx { c.extend_from_slice(&[id(i, j, k), id(i + 1, j, k), id(i + 1, j + 1, k), id(i, j + 1, k), id(i, j, k + 1), id(i + 1, j, k + 1), id(i + 1, j + 1, k + 1), id(i, j + 1, k + 1)]); } } }
        (x, c)
    }
    /// A flat sheet of shell elements in the plane z = 0.
    fn sheet(nx: usize, ny: usize, lx: f64, ly: f64) -> (Vec<f64>, Vec<u32>) {
        let mx = nx + 1; let mut x = Vec::new(); let mut c = Vec::new();
        for j in 0..=ny { for i in 0..=nx { x.extend_from_slice(&[lx * i as f64 / nx as f64, ly * j as f64 / ny as f64, 0.0]); } }
        let id = |i: usize, j: usize| (i + mx * j) as u32;
        for j in 0..ny { for i in 0..nx { c.extend_from_slice(&[id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]); } }
        (x, c)
    }
    /// The faces of a block at its x = lx end.
    fn end_faces(nx: usize, ny: usize, nz: usize, h: f64, g: f64) -> Vec<Patch> {
        let (mx, my) = (nx + 1, ny + 1); let id = |i: usize, j: usize, k: usize| (i + mx * (j + my * k)) as u32; let mut v = Vec::new();
        for k in 0..nz { for j in 0..ny { v.push(Patch { n: [id(nx, j, k), id(nx, j + 1, k), id(nx, j + 1, k + 1), id(nx, j, k + 1)], m: 4, h, g, w: 1.0 }); } }
        v
    }
    fn go(m: &HeatModel, fix: &[u8], td: &[f64], method: i32) -> HeatOut { m.steady(fix, td, method, 0.0, 1e-12, &mut |_, _| true).unwrap() }

    #[test]
    fn a_body_held_at_one_temperature_on_one_side_takes_that_temperature_everywhere() {
        // with no heat going in or out anywhere else, the only answer at rest is the held temperature itself
        let (x, c) = block(40, 1, 1, 1.0, 0.1, 0.1);
        for method in [2, 3] {
            let m = HeatModel::new(8, x.clone(), c.clone(), Vec::new(), vec![HMat { k: 45.0, rc: 1.0, t: 0.0, q: 0.0 }]);
            let nn = m.nn(); let mut fix = vec![0u8; nn]; let mut td = vec![0.0; nn];
            for i in 0..nn { if x[3 * i] < 1e-9 { fix[i] = 1; td[i] = 100.0; } }
            let r = go(&m, &fix, &td, method);
            for i in 0..nn { close("T", r.t[i], 100.0, 1e-7); }
        }
    }
    #[test]
    fn a_wall_between_two_held_temperatures_is_a_straight_line_and_carries_k_a_dt_over_l() {
        // Fourier's law for a plane wall (Incropera, Fundamentals of Heat and Mass Transfer, ch. 3)
        let (nx, l, a, k) = (10, 0.5, 0.2 * 0.3, 45.0);
        let (x, c) = block(nx, 2, 3, l, 0.2, 0.3);
        for method in [2, 3] {
            let m = HeatModel::new(8, x.clone(), c.clone(), Vec::new(), vec![HMat { k, rc: 1.0, t: 0.0, q: 0.0 }]);
            let nn = m.nn(); let mut fix = vec![0u8; nn]; let mut td = vec![0.0; nn];
            for i in 0..nn { if x[3 * i] < 1e-9 { fix[i] = 1; td[i] = 120.0; } if x[3 * i] > l - 1e-9 { fix[i] = 1; td[i] = 20.0; } }
            let r = go(&m, &fix, &td, method);
            assert_eq!(r.method, method);
            for i in 0..nn { close("T", r.t[i], 120.0 - 100.0 * x[3 * i] / l, 1e-9); }
            let (mut hot, mut cold) = (0.0, 0.0); for i in 0..nn { if x[3 * i] < 1e-9 { hot += r.r[i]; } if x[3 * i] > l - 1e-9 { cold += r.r[i]; } }
            close("heat in", hot, k * a * 100.0 / l, 1e-9); close("heat out", -cold, k * a * 100.0 / l, 1e-9);
            let f = m.flux(&r.t); for e in 0..m.ne() { close("flux", f[3 * e], k * 100.0 / l, 1e-9); assert!(f[3 * e + 1].abs() < 1e-6 && f[3 * e + 2].abs() < 1e-6); }
        }
    }

    #[test]
    fn a_wall_cooled_by_a_fluid_on_one_side_follows_the_two_resistances_in_a_row() {
        // conduction L/k in series with the film 1/h (Incropera ch. 3): q = (Th - Tf) / (L/k + 1/h)
        let (nx, l, k, h, tf) = (8, 0.3, 2.0, 25.0, 15.0);
        let (x, c) = block(nx, 2, 2, l, 0.1, 0.1);
        let mut m = HeatModel::new(8, x.clone(), c, Vec::new(), vec![HMat { k, rc: 1.0, t: 0.0, q: 0.0 }]);
        assert_eq!(m.set_patches(end_faces(nx, 2, 2, h, h * tf)), 0);
        let nn = m.nn(); let mut fix = vec![0u8; nn]; let mut td = vec![0.0; nn];
        for i in 0..nn { if x[3 * i] < 1e-9 { fix[i] = 1; td[i] = 200.0; } }
        let r = go(&m, &fix, &td, 0);
        let q = (200.0 - tf) / (l / k + 1.0 / h);
        for i in 0..nn { close("T", r.t[i], 200.0 - q * x[3 * i] / k, 1e-9); }
        let mut hot = 0.0; for i in 0..nn { if fix[i] != 0 { hot += r.r[i]; } }
        close("heat through", hot, q * 0.01, 1e-9);
    }

    #[test]
    fn heat_made_inside_a_wall_gives_the_parabola() {
        // T = q x (L - x) / 2k between two faces held at zero (Incropera ch. 3.5); the nodes of this element are exact for it
        let (nx, l, k, q) = (12, 0.4, 3.0, 5000.0);
        let (x, c) = block(nx, 1, 1, l, 0.05, 0.05);
        let m = HeatModel::new(8, x.clone(), c, Vec::new(), vec![HMat { k, rc: 1.0, t: 0.0, q }]);
        let nn = m.nn(); let fix: Vec<u8> = (0..nn).map(|i| (x[3 * i] < 1e-9 || x[3 * i] > l - 1e-9) as u8).collect();
        let r = go(&m, &fix, &vec![0.0; nn], 0);
        for i in 0..nn { let xx = x[3 * i]; close("T", r.t[i], q * xx * (l - xx) / (2.0 * k), 1e-9); }
        let out: f64 = (0..nn).filter(|&i| fix[i] != 0).map(|i| r.r[i]).sum();
        close("all the heat made leaves through the faces", -out, q * l * 0.05 * 0.05, 1e-9);
    }

    #[test]
    fn a_plate_heated_along_one_edge_and_held_at_the_other() {
        // heat q per area of edge in at x = L, T = 0 at x = 0: T = q x / k, whatever the thickness
        let (nx, l, k, t, q) = (6, 2.0, 50.0, 0.02, 3000.0);
        let (x, c) = sheet(nx, 3, l, 1.0);
        let mut m = HeatModel::new(4, x.clone(), c, Vec::new(), vec![HMat { k, rc: 1.0, t, q: 0.0 }]);
        let id = |i: usize, j: usize| (i + (nx + 1) * j) as u32;
        let edge: Vec<Patch> = (0..3).map(|j| Patch { n: [id(nx, j), id(nx, j + 1), 0, 0], m: 2, h: 0.0, g: q, w: t }).collect();
        assert_eq!(m.set_patches(edge), 0);
        let nn = m.nn(); let fix: Vec<u8> = (0..nn).map(|i| (x[3 * i] < 1e-9) as u8).collect();
        let r = go(&m, &fix, &vec![0.0; nn], 0);
        for i in 0..nn { close("T", r.t[i], q * x[3 * i] / k, 1e-9); }
        let f = m.flux(&r.t); close("flux", f[0], -q, 1e-9);
        // a patch between nodes that share no element is refused, not crashed on
        assert_eq!(m.set_patches(vec![Patch { n: [0, id(nx, 3), 0, 0], m: 2, h: 1.0, g: 0.0, w: t }]), 1);
    }

    #[test]
    fn a_plate_losing_heat_from_its_face_is_the_cooling_fin() {
        // a fin: k t T'' = h (T - Tf), tip insulated: (T - Tf) / (Tb - Tf) = cosh m (L - x) / cosh m L, m^2 = h / k t (Incropera ch. 3.6)
        let (nx, l, k, t, h, tf, tb) = (60, 0.5, 200.0, 0.004, 30.0, 25.0, 100.0);
        let (x, c) = sheet(nx, 1, l, 0.1);
        let mut m = HeatModel::new(4, x.clone(), c.clone(), Vec::new(), vec![HMat { k, rc: 1.0, t, q: 0.0 }]);
        let faces: Vec<Patch> = (0..nx).map(|e| Patch { n: [c[4 * e], c[4 * e + 1], c[4 * e + 2], c[4 * e + 3]], m: 4, h, g: h * tf, w: 1.0 }).collect();
        assert_eq!(m.set_patches(faces), 0);
        let nn = m.nn(); let fix: Vec<u8> = (0..nn).map(|i| (x[3 * i] < 1e-9) as u8).collect(); let td = vec![tb; nn];
        let r = go(&m, &fix, &td, 0); let mm = (h / (k * t)).sqrt();
        for i in 0..nn { let xx = x[3 * i]; close("T", r.t[i], tf + (tb - tf) * (mm * (l - xx)).cosh() / (mm * l).cosh(), 2e-4); }
        let base: f64 = (0..nn).filter(|&i| fix[i] != 0).map(|i| r.r[i]).sum();
        close("heat into the fin", base, (h * k * t).sqrt() * 0.1 * (tb - tf) * (mm * l).tanh(), 2e-3);
    }

    /// A quarter of a thick pipe: inner radius a, outer b, nr x nt x 1 bricks.
    fn pipe(nr: usize, nt: usize, a: f64, b: f64, hz: f64) -> (Vec<f64>, Vec<u32>) {
        let (mr, mt) = (nr + 1, nt + 1); let mut x = Vec::new(); let mut c = Vec::new();
        for k in 0..2 { for j in 0..=nt { for i in 0..=nr { let r = a + (b - a) * i as f64 / nr as f64; let th = 0.5 * PI * j as f64 / nt as f64; x.extend_from_slice(&[r * th.cos(), r * th.sin(), hz * k as f64]); } } }
        let id = |i: usize, j: usize, k: usize| (i + mr * (j + mt * k)) as u32;
        for j in 0..nt { for i in 0..nr { c.extend_from_slice(&[id(i, j, 0), id(i + 1, j, 0), id(i + 1, j + 1, 0), id(i, j + 1, 0), id(i, j, 1), id(i + 1, j, 1), id(i + 1, j + 1, 1), id(i, j + 1, 1)]); } }
        (x, c)
    }

    #[test]
    fn a_pipe_wall_follows_the_logarithm() {
        // T = Ti + (To - Ti) ln(r / a) / ln(b / a), heat per length 2 pi k (Ti - To) / ln(b / a) (Incropera ch. 3.3)
        let (a, b, k, ti, to) = (0.5, 1.0, 16.0, 150.0, 30.0);
        let (x, c) = pipe(16, 24, a, b, 0.1);
        let m = HeatModel::new(8, x.clone(), c, Vec::new(), vec![HMat { k, rc: 1.0, t: 0.0, q: 0.0 }]);
        let nn = m.nn(); let rad = |i: usize| (x[3 * i] * x[3 * i] + x[3 * i + 1] * x[3 * i + 1]).sqrt();
        let mut fix = vec![0u8; nn]; let mut td = vec![0.0; nn];
        for i in 0..nn { if rad(i) < a + 1e-9 { fix[i] = 1; td[i] = ti; } if rad(i) > b - 1e-9 { fix[i] = 1; td[i] = to; } }
        for method in [2, 3] {
            let r = go(&m, &fix, &td, method);
            for i in 0..nn { close("T", r.t[i], ti + (to - ti) * (rad(i) / a).ln() / (b / a).ln(), 5e-4); }
            let inn: f64 = (0..nn).filter(|&i| rad(i) < a + 1e-9).map(|i| r.r[i]).sum();
            close("heat through a quarter of the wall", inn, 0.25 * 2.0 * PI * k * (ti - to) / (b / a).ln() * 0.1, 2e-3);
        }
    }

    #[test]
    fn nothing_setting_the_level_is_told() {
        let (x, c) = block(2, 2, 2, 1.0, 1.0, 1.0);
        let mut m = HeatModel::new(8, x, c, Vec::new(), vec![HMat { k: 1.0, rc: 1.0, t: 0.0, q: 10.0 }]);
        m.set_patches(end_faces(2, 2, 2, 0.0, 5.0));
        let nn = m.nn();
        match m.steady(&vec![0u8; nn], &vec![0.0; nn], 0, 0.0, 0.0, &mut |_, _| true) { Err((Fail::NoSupport, _, _)) => {}, _ => panic!("expected no level") }
    }

    fn stepper(m: &HeatModel, fix: &[u8], td: &[f64], dt: f64, theta: f64, method: i32) -> Theta {
        let op = HeatOp::new(m, fix, Theta::s(dt, theta), method, 0.0, 1e-13, &mut |_, _| true).unwrap();
        let base: Vec<f64> = (0..m.nn()).map(|i| if fix[i] != 0 { td[i] } else { 0.0 }).collect();
        let lift = m.k_mul(&base); let q = m.load();
        let mut st = Theta::new(Box::new(op), dt, theta, fix.to_vec(), base);
        st.set_loads(1, (0..m.nn()).map(|i| if fix[i] != 0 { 0.0 } else { q[i] - lift[i] }).collect());
        st
    }

    #[test]
    fn a_sine_of_temperature_in_a_wall_dies_away_at_the_rate_the_rule_and_the_mesh_give_and_near_the_true_one() {
        // T = exp(-a pi^2 t / L^2) sin(pi x / L), a = k / rho c (Carslaw & Jaeger, Conduction of Heat in Solids, ch. 3)
        let (nx, l, k, rc) = (40, 1.0, 50.0, 3.6e6); let al = k / rc; let hx = l / nx as f64;
        let (x, c) = block(nx, 1, 1, l, 0.05, 0.05);
        let m = HeatModel::new(8, x.clone(), c, Vec::new(), vec![HMat { k, rc, t: 0.0, q: 0.0 }]);
        let nn = m.nn(); let fix: Vec<u8> = (0..nn).map(|i| (x[3 * i] < 1e-9 || x[3 * i] > l - 1e-9) as u8).collect();
        let t0: Vec<f64> = (0..nn).map(|i| (PI * x[3 * i] / l).sin()).collect();
        let tau = l * l / (al * PI * PI); let (steps, mid) = (200, nx / 2);
        // what the mesh itself does to the sine, with the heat kept at the nodes
        let lam = al * 2.0 / (hx * hx) * (1.0 - (PI * hx / l).cos());
        for (theta, method, tol) in [(1.0, 2, 6e-3), (0.5, 2, 6e-4), (1.0, 3, 6e-3)] {
            let dt = tau / steps as f64;
            let mut st = stepper(&m, &fix, &vec![0.0; nn], dt, theta, method);
            st.watch(vec![mid as u32], 50, 10); st.start(&t0, &[1.0]);
            let h = st.run(steps, &vec![1.0; steps]).unwrap();
            let got = h[(steps - 1) * 3];
            let per: f64 = if theta == 1.0 { 1.0 / (1.0 + lam * dt) } else { (1.0 - 0.5 * lam * dt) / (1.0 + 0.5 * lam * dt) };
            close("as the rule says", got, per.powi(steps as i32), 1e-8);
            close("as the wall does", got, (-1.0f64).exp(), tol);
            assert_eq!(st.nframes(), 5);
            close("frame", st.frames[4 * nn + mid] as f64, got, 1e-6);
            close("highest", h[(steps - 1) * 3 + 2], got, 1e-12);
        }
    }

    #[test]
    fn a_wall_suddenly_held_hot_on_one_face_follows_the_error_function() {
        // far from the other face: (T - T0) / (Ts - T0) = erfc(x / 2 sqrt(a t)) (Carslaw & Jaeger ch. 2; Incropera ch. 5.7)
        fn erfc(x: f64) -> f64 { let t = 1.0 / (1.0 + 0.3275911 * x); let p = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))); p * (-x * x).exp() }
        let (nx, l, k, rc) = (200, 1.0, 45.0, 3.9e6); let al = k / rc;
        let (x, c) = block(nx, 1, 1, l, 0.02, 0.02);
        let m = HeatModel::new(8, x.clone(), c, Vec::new(), vec![HMat { k, rc, t: 0.0, q: 0.0 }]);
        let nn = m.nn(); let fix: Vec<u8> = (0..nn).map(|i| (x[3 * i] < 1e-9) as u8).collect(); let td = vec![100.0; nn];
        let t_end = 0.1 * 0.1 / (4.0 * al) / 0.25; let steps = 400; let dt = t_end / steps as f64;
        for theta in [1.0, 0.5] {
            let mut st = stepper(&m, &fix, &td, dt, theta, 0);
            st.watch(vec![], 0, 0); st.start(&vec![20.0; nn], &[1.0]);
            let h = st.run(steps, &vec![1.0; steps]).unwrap();
            let t = st.temperature();
            for i in 0..nn { let xx = x[3 * i]; if xx > 0.02 && xx < 0.4 { let want = 20.0 + 80.0 * erfc(xx / (2.0 * (al * t_end).sqrt())); assert!((t[i] - want).abs() < 0.25, "x {xx}: got {} want {want}", t[i]); } }
            // with the heat kept at the nodes the backward rule never leaves the range between start and surface
            if theta == 1.0 { for j in 0..steps { assert!(h[2 * j] >= 20.0 - 1e-9 && h[2 * j + 1] <= 100.0 + 1e-9); } }
        }
    }

    #[test]
    fn a_thin_solid_stepped_in_time_moves_to_the_factor_and_a_chunky_one_keeps_conjugate_gradients() {
        // thin and wide with a long step: many rounds a step, a light factor. The answer is that of the factor from the first step on.
        let (nx, k, rc) = (40, 45.0, 3.9e6);
        let (x, c) = block(nx, nx, 1, 1.0, 1.0, 0.01);
        let m = HeatModel::new(8, x.clone(), c, Vec::new(), vec![HMat { k, rc, t: 0.0, q: 0.0 }]);
        let nn = m.nn(); let fix: Vec<u8> = (0..nn).map(|i| (x[3 * i] < 1e-9 && x[3 * i + 1] < 0.26) as u8).collect(); let td = vec![100.0; nn];
        let dt = 0.05 * rc / k; let steps = 12;
        let mut res: Vec<Vec<f64>> = Vec::new();
        for method in [0, 2, 3] {
            let mut st = stepper(&m, &fix, &td, dt, 1.0, method);
            st.watch(vec![], 0, 0); st.start(&vec![20.0; nn], &[1.0]);
            assert_eq!(st.op.method(), if method == 2 { 2 } else { 3 });
            st.run(steps, &vec![1.0; steps]).unwrap();
            assert_eq!(st.op.method(), if method == 3 { 3 } else { 2 }, "method {method}");
            if method == 3 { assert!(st.op.iterations() as f64 / steps as f64 > MANY_ROUNDS); }
            res.push(st.temperature());
        }
        for i in 0..nn { assert!((res[0][i] - res[1][i]).abs() < 1e-6 && (res[2][i] - res[1][i]).abs() < 1e-6, "node {i}: {} {} {}", res[0][i], res[1][i], res[2][i]); }
        // chunky with a short step: few rounds, and no factor is ever planned
        let (x, c) = block(10, 10, 10, 1.0, 1.0, 1.0);
        let m = HeatModel::new(8, x.clone(), c, Vec::new(), vec![HMat { k, rc, t: 0.0, q: 0.0 }]);
        let nn = m.nn(); let fix: Vec<u8> = (0..nn).map(|i| (x[3 * i] < 1e-9) as u8).collect(); let td = vec![100.0; nn];
        let mut st = stepper(&m, &fix, &td, 0.002 * rc / k, 1.0, 0);
        st.watch(vec![], 0, 0); st.start(&vec![20.0; nn], &[1.0]);
        st.run(steps, &vec![1.0; steps]).unwrap();
        assert_eq!(st.op.method(), 3);
        assert!((st.op.iterations() as f64 / steps as f64) < MANY_ROUNDS);
    }

    #[test]
    fn a_small_hot_body_in_a_fluid_cools_as_the_exponential() {
        // lumped capacitance: (T - Tf) / (T0 - Tf) = exp(-h A t / rho c V) when the body conducts far better than the film (Incropera ch. 5.1)
        let (s, k, rc, h, tf) = (0.02, 4.0e4, 3.5e6, 60.0, 10.0);
        let (x, c) = block(2, 2, 2, s, s, s);
        let mut m = HeatModel::new(8, x, c, Vec::new(), vec![HMat { k, rc, t: 0.0, q: 0.0 }]);
        let id = |i: usize, j: usize, kk: usize| (i + 3 * (j + 3 * kk)) as u32; let mut ps = Vec::new();
        for a in 0..2 { for b in 0..2 { for &e in [0usize, 2].iter() {
            ps.push(Patch { n: [id(e, a, b), id(e, a + 1, b), id(e, a + 1, b + 1), id(e, a, b + 1)], m: 4, h, g: h * tf, w: 1.0 });
            ps.push(Patch { n: [id(a, e, b), id(a + 1, e, b), id(a + 1, e, b + 1), id(a, e, b + 1)], m: 4, h, g: h * tf, w: 1.0 });
            ps.push(Patch { n: [id(a, b, e), id(a + 1, b, e), id(a + 1, b + 1, e), id(a, b + 1, e)], m: 4, h, g: h * tf, w: 1.0 });
        } } }
        assert_eq!(m.set_patches(ps), 0);
        let nn = m.nn(); let fix = vec![0u8; nn]; let rate = h * 6.0 * s * s / (rc * s * s * s); let tau = 1.0 / rate;
        let steps = 400; let dt = tau / steps as f64;
        let mut st = stepper(&m, &fix, &vec![0.0; nn], dt, 0.5, 0);
        st.watch(vec![13], 0, 0); st.start(&vec![90.0; nn], &[1.0]);
        let hst = st.run(steps, &vec![1.0; steps]).unwrap();
        close("centre after one time constant", hst[(steps - 1) * 3], tf + 80.0 * (-1.0f64).exp(), 1e-4);
        // and at rest it is the fluid's temperature
        let r = go(&m, &fix, &vec![0.0; nn], 0); for v in r.t.iter() { close("at rest", *v, tf, 1e-9); }
    }

    fn solve3(m: &Model3s, fix: &[u8], f: &[f64]) -> Vec<f64> {
        m.solve(fix, f, &Opts { cap: 1.2e9, method: 0, mem: 1.5e9, rtol: 1e-12 }, &mut |_, _| true).unwrap().u
    }

    #[test]
    fn a_free_block_warmed_evenly_or_along_a_slope_grows_without_stress() {
        // strain alpha (T - T0) with T linear in space fits together without stress (Boley & Weiner, Theory of Thermal Stresses, ch. 3.3)
        let (e, nu, al) = (2.1e11, 0.3, 1.2e-5);
        let (x, c) = block(4, 3, 2, 2.0, 1.0, 0.5);
        let m = Model3s::new(1, x.clone(), c, Vec::new(), vec![Mat { e, nu, t: 0.0, rho: 7850.0, lam: None, wall: false }], 0.0);
        let nn = m.nn(); let mut fix = vec![0u8; 3 * nn];
        // hold just enough: node 0 fully, node at (2,0,0) in y and z, node at (0,1,0) in z
        fix[0] = 1; fix[1] = 1; fix[2] = 1; fix[3 * 4 + 1] = 1; fix[3 * 4 + 2] = 1; fix[3 * (5 * 3) + 2] = 1;
        for (a, b) in [(50.0, 0.0), (10.0, 30.0)] {
            let dt: Vec<f64> = (0..nn).map(|i| a + b * x[3 * i] + 0.5 * b * x[3 * i + 2]).collect();
            let f = thermal_load(&m, &[al], &dt);
            let u = solve3(&m, &fix, &f);
            let s = m.centres(&u); let th = thermal_centres(&m, &[al], &dt);
            for i in 0..s.len() { assert!((s[i] - th[i]).abs() < 1e-5 * e * al * 50.0, "stress {i}: {}", s[i] - th[i]); }
            if b == 0.0 { for i in 0..nn { for d in 0..3 { close("u", u[3 * i + d], al * a * x[3 * i + d], 1e-8); } } }
            else { // the far end tilts: du_x/dz at x = 2 is alpha * (0.5 b) * x ... checked through the lengthening of the axis
                close("axis grows by the mean warmth", u[3 * 4], al * (a * 2.0 + b * 2.0), 1e-8);
            }
        }
    }

    #[test]
    fn a_bar_kept_from_growing_takes_e_alpha_dt() {
        // sigma = -E alpha dT along the bar, free sideways (Timoshenko & Goodier, Theory of Elasticity, art. 148)
        let (e, nu, al, d) = (7.0e10, 0.33, 2.3e-5, 40.0);
        let (x, c) = block(6, 2, 2, 3.0, 0.2, 0.2);
        let m = Model3s::new(1, x.clone(), c, Vec::new(), vec![Mat { e, nu, t: 0.0, rho: 2700.0, lam: None, wall: false }], 0.0);
        let nn = m.nn(); let mut fix = vec![0u8; 3 * nn];
        for i in 0..nn { if x[3 * i] < 1e-9 || x[3 * i] > 3.0 - 1e-9 { fix[3 * i] = 1; } if x[3 * i + 1] < 1e-9 { fix[3 * i + 1] = 1; } if x[3 * i + 2] < 1e-9 { fix[3 * i + 2] = 1; } }
        let dt = vec![d; nn]; let f = thermal_load(&m, &[al], &dt); let u = solve3(&m, &fix, &f);
        let s = m.centres(&u); let th = thermal_centres(&m, &[al], &dt);
        for el in 0..m.ne() { close("sx", s[6 * el] - th[6 * el], -e * al * d, 1e-8); assert!((s[6 * el + 1] - th[6 * el + 1]).abs() < 1.0 && (s[6 * el + 2] - th[6 * el + 2]).abs() < 1.0); }
        for i in 0..nn { close("sideways", u[3 * i + 1], (1.0 + 0.0) * al * d * x[3 * i + 1] * (1.0 + nu), 1e-8); }
    }

    #[test]
    fn a_plate_warmed_evenly_grows_free_and_pushes_when_held() {
        let (e, nu, t, al, d) = (2.0e11, 0.3, 0.01, 1.1e-5, 60.0);
        let (x, c) = sheet(5, 4, 2.0, 1.0);
        let m = Model3s::new(0, x.clone(), c, Vec::new(), vec![Mat { e, nu, t, rho: 7850.0, lam: None, wall: false }], 1e-3);
        let nn = m.nn(); let dt = vec![d; nn]; let f = thermal_load(&m, &[al], &dt); let th = thermal_centres(&m, &[al], &dt);
        // free in its plane (held only against moving off as a whole)
        let mut fix = vec![0u8; 6 * nn];
        for i in 0..nn { fix[6 * i + 2] = 1; fix[6 * i + 3] = 1; fix[6 * i + 4] = 1; }
        fix[0] = 1; fix[1] = 1; fix[6 * 5 + 1] = 1; for i in 0..nn { fix[6 * i + 5] = 1; }
        let u = solve3(&m, &fix, &f); let s = m.centres(&u);
        for i in 0..nn { close("ux", u[6 * i], al * d * x[3 * i], 1e-8); close("uy", u[6 * i + 1], al * d * x[3 * i + 1], 1e-8); }
        for el in 0..m.ne() { for q in 0..3 { assert!((s[6 * el + q] - th[6 * el + q]).abs() < 1e-6 * e * t * al * d); } }
        // held at both ends in x, free in y: Nx = -E t alpha dT
        for i in 0..nn { if x[3 * i] < 1e-9 || x[3 * i] > 2.0 - 1e-9 { fix[6 * i] = 1; } }
        let u = solve3(&m, &fix, &f); let s = m.centres(&u);
        for el in 0..m.ne() { close("Nx", s[6 * el] - th[6 * el], -e * t * al * d, 1e-8); assert!((s[6 * el + 1] - th[6 * el + 1]).abs() < 1e-6 * e * t * al * d); }
    }

    #[test]
    fn a_pipe_hot_inside_takes_the_stresses_of_the_books() {
        // long thick pipe, T by the logarithm, ends kept plane (Timoshenko & Goodier art. 151):
        //   hoop stress = E al dT / (2 (1 - nu) ln(b/a)) * (1 - ln(b/r) - a^2/(b^2 - a^2) (1 + b^2/r^2) ln(b/a))
        let (a, b, e, nu, al, ti) = (0.5, 1.0, 2.0e11, 0.3, 1.2e-5, 100.0);
        let (nr, nt) = (24, 16); let (x, c) = pipe(nr, nt, a, b, 0.05);
        let hm = HeatModel::new(8, x.clone(), c.clone(), Vec::new(), vec![HMat { k: 40.0, rc: 1.0, t: 0.0, q: 0.0 }]);
        let nn = hm.nn(); let rad = |i: usize| (x[3 * i] * x[3 * i] + x[3 * i + 1] * x[3 * i + 1]).sqrt();
        let mut hf = vec![0u8; nn]; let mut td = vec![0.0; nn];
        for i in 0..nn { if rad(i) < a + 1e-9 { hf[i] = 1; td[i] = ti; } if rad(i) > b - 1e-9 { hf[i] = 1; } }
        let temp = go(&hm, &hf, &td, 0).t;
        let m = Model3s::new(1, x.clone(), c, Vec::new(), vec![Mat { e, nu, t: 0.0, rho: 7850.0, lam: None, wall: false }], 0.0);
        let mut fix = vec![0u8; 3 * nn];
        for i in 0..nn { fix[3 * i + 2] = 1; if x[3 * i + 1] < 1e-9 { fix[3 * i + 1] = 1; } if x[3 * i] < 1e-9 { fix[3 * i] = 1; } }
        let f = thermal_load(&m, &[al], &temp); let u = solve3(&m, &fix, &f);
        let s = m.centres(&u); let th = thermal_centres(&m, &[al], &temp);
        let kk = e * al * ti / (2.0 * (1.0 - nu) * (b / a).ln()); let lg = (b / a).ln(); let g = a * a / (b * b - a * a);
        // elements along the x axis side (first row in the turn): hoop is y there, radial x
        let mut worst: f64 = 0.0;
        for i in 0..nr {
            let el = i; let r = a + (b - a) * (i as f64 + 0.5) / nr as f64; let thc = 0.25 * PI / nt as f64;
            let (sx, sy, sxy) = (s[6 * el] - th[6 * el], s[6 * el + 1] - th[6 * el + 1], s[6 * el + 3]);
            let (cs, sn) = (thc.cos(), thc.sin());
            let hoop = sx * sn * sn + sy * cs * cs - 2.0 * sxy * sn * cs; let radial = sx * cs * cs + sy * sn * sn + 2.0 * sxy * sn * cs;
            let want_h = kk * (1.0 - (b / r).ln() - g * (1.0 + b * b / (r * r)) * lg); let want_r = kk * (-(b / r).ln() - g * (1.0 - b * b / (r * r)) * lg);
            worst = worst.max((hoop - want_h).abs() / kk).max((radial - want_r).abs() / kk);
        }
        assert!(worst < 0.02, "worst {worst}");
    }
}
