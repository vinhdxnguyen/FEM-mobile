//! Response in time. Implicit Newmark steps on  M a + C v + K u = F(t)  with Rayleigh damping C = alpha M + beta K.
//!
//! One matrix, K + s M, is factored (or given a preconditioner) once for the whole run. Every step is then one product
//! with M and one solve, whatever the damping: the damping part beta K p of the right-hand side is taken from the
//! factored matrix itself, K p = ((ck K + cm M) p - cm M p) / ck, so K is never multiplied with and never kept.
//!
//! The matrices come in through `Op`, three kinds so far: banded (2D frames), dense (3D frames) and plates, shells
//! and solids (profile factor, sparse factor or conjugate gradients, whichever fits). A first-order problem in time
//! (heat conduction: C T' + K T = Q) needs the same two things from an `Op`, a solve with K + s C and a product with C.
use crate::band::Band;
use crate::amg::SymBlocks;
use crate::bcsr::{Precond, pcg, BlockJacobi};
use crate::dense::{chol_solve, chol_tol};
use crate::mass::MassSym;
use crate::meter::{ops, span};
use crate::model3s::{Fail, Model3s, CAP, PROFILE_WORK, SOFT_MEM};
use crate::skyline::{Numbering, Skyline};
use crate::spchol::SparseChol;

/// What a run in time needs from the matrices.
pub trait Op {
    /// Number of unknowns the vectors hold.
    fn n(&self) -> usize;
    /// y = M x
    fn mul_m(&self, x: &[f64], y: &mut [f64]);
    /// x <- (K + s M)^-1 x for the s the operator was built with. False when it could not be done.
    fn solve(&mut self, x: &mut [f64]) -> bool;
    /// Memory the operator holds, in bytes.
    fn bytes(&self) -> f64;
    /// 1 profile factor, 2 sparse factor, 3 conjugate gradients, 5 banded, 6 dense.
    fn method(&self) -> i32;
    /// Iterations used so far (conjugate gradients only).
    fn iterations(&self) -> usize { 0 }
}

/* ---------- banded (2D frames) ---------- */
pub struct BandOp { a: Band, m: Band }
impl BandOp {
    /// k, m: lower bands, row-major, neq rows of bw + 1. Err(row) when K + s M is not safely positive there.
    pub fn new(neq: usize, bw: usize, k: &[f64], m: Vec<f64>, s: f64) -> Result<BandOp, i64> {
        let w = bw + 1;
        let a: Vec<f64> = k.iter().zip(m.iter()).map(|(k, m)| k + s * m).collect();
        let d0: Vec<f64> = (0..neq).map(|i| a[i * w + bw]).collect();
        let mut a = Band::new(neq, bw, a);
        let bad = a.chol(&d0);
        if bad >= 0 { return Err(bad); }
        Ok(BandOp { a, m: Band::new(neq, bw, m) })
    }
}
impl Op for BandOp {
    fn n(&self) -> usize { self.a.neq }
    fn mul_m(&self, x: &[f64], y: &mut [f64]) { self.m.mul(x, y) }
    fn solve(&mut self, x: &mut [f64]) -> bool { self.a.solve(x); true }
    fn bytes(&self) -> f64 { ((self.a.a.len() + self.m.a.len()) * 8) as f64 }
    fn method(&self) -> i32 { 5 }
}

/* ---------- dense (3D frames) ---------- */
pub struct DenseOp { n: usize, a: Vec<f64>, m: Vec<f64> }
impl DenseOp {
    /// k, m: full symmetric n x n, row-major.
    pub fn new(n: usize, k: &[f64], m: Vec<f64>, s: f64) -> Result<DenseOp, i64> {
        let mut a: Vec<f64> = k.iter().zip(m.iter()).map(|(k, m)| k + s * m).collect();
        let bad = chol_tol(&mut a, n, 1e-12);
        if bad >= 0 { return Err(bad); }
        Ok(DenseOp { n, a, m })
    }
}
impl Op for DenseOp {
    fn n(&self) -> usize { self.n }
    fn mul_m(&self, x: &[f64], y: &mut [f64]) {
        let n = self.n; ops((2 * n * n) as f64);
        for i in 0..n { let r = &self.m[i * n..i * n + n]; let mut s = 0.0; for j in 0..n { s += r[j] * x[j]; } y[i] = s; }
    }
    fn solve(&mut self, x: &mut [f64]) -> bool { chol_solve(&self.a, self.n, x, 0, 1); true }
    fn bytes(&self) -> f64 { ((self.a.len() + self.m.len()) * 8) as f64 }
    fn method(&self) -> i32 { 6 }
}

/* ---------- plates, shells and solids ---------- */
enum Fac {
    Sky(Numbering, Vec<f64>, Vec<f64>),
    Sparse(SparseChol),
    /// matrix, preconditioner, earlier answers made conjugate to one another (the next answer starts from its best mix of them), work vectors
    /// (all in the numbering `order` of the nodes, the factor's own where there is one)
    Cg { a: SymBlocks<f64>, pre: Box<dyn Precond>, order: Vec<u32>, basis: Vec<Vec<f64>>, b: Vec<f64>, x0: Vec<f64>, r: Vec<f64>, d: Vec<f64> },
}
/// How many earlier answers the iterative solver keeps to start the next one from.
const KEEP: usize = 8;
/// The factor of a solid is kept up to this size; above it the time run of a solid is iterative: slower, on a small part of the memory.
const FACTOR_MEM: f64 = 64e6;
pub struct M3sOp { nt: usize, fix: Vec<u8>, mass: MassSym, fac: Fac, rtol: f64, its: usize, solves: usize, kind: i32, bytes: f64 }
impl M3sOp {
    /// K + s M of the model, ready to solve with. method 0 picks: the factor with the fewest numbers that fits `mem`
    /// (a solve per step costs what the factor holds), else conjugate gradients. 1 profile, 2 sparse, 3 conjugate gradients.
    pub fn new(m: &Model3s, fix: &[u8], s: f64, method: i32, mem: f64, rtol: f64, progress: &mut dyn FnMut(i32, f64) -> bool) -> Result<M3sOp, (Fail, i64, f64)> {
        let (nn, nd, nen) = (m.nn(), m.nd(), m.nen()); let nt = nn * nd;
        if nn == 0 || m.ne() == 0 { return Err((Fail::Empty, -1, 0.0)); }
        if !m.ext.is_empty() || m.kind == 2 { return Err((Fail::Lines, -1, 0.0)); }   // parts and joined models have no run in time yet
        let g = m.graph();
        let num = Numbering::best(nn, nd, nen, &m.conn, fix, &g);
        if num.n == 0 { return Err((Fail::Held, -1, 0.0)); }
        let ab = ((g.list.len() / 2 + nn) * nd * nd * 8) as f64;   // the matrix, kept as one half
        let sky_bytes = num.size() as f64 * 8.0;
        let mut symb: Option<SparseChol> = None;
        let mut kind = method;
        let mut symb32: Option<SparseChol<f32>> = None;
        let vecs = (nt * 8 * (KEEP + 9)) as f64;
        if kind == 0 {
            let sky_ok = num.work <= CAP && sky_bytes <= mem && m.kind != 3;
            // the factor with the fewest numbers, for a step reads all of them: the profile while the model is small, the sparse factor beyond.
            // A solid whose factor would be large is stepped with conjugate gradients and block Jacobi, which suit K + s M: it is far better
            // conditioned than K alone. A shell takes thousands of their steps, so if its factor does not fit comfortably in double precision
            // it is kept in single, and conjugate gradients take each answer to full precision.
            let sc: SparseChol = m.sparse_symbolic(&g); let sb = sc.bytes();
            let sp_ok = sb <= mem.min(if nd == 3 { FACTOR_MEM } else { SOFT_MEM });
            kind = if sky_ok && (sky_bytes <= sb || num.work <= PROFILE_WORK) { 1 } else if sp_ok { 2 } else if nd == 3 { 3 } else { 4 };
            if kind == 2 { symb = Some(sc); }
            else if kind == 4 {
                let s32: SparseChol<f32> = sc.restore();
                if s32.bytes() + ab + vecs <= mem { symb32 = Some(s32); } else { kind = 3; }
            }
        }
        progress(1, 0.0);
        let natural: Vec<u32> = (0..nn as u32).collect();
        let (fac, mass, bytes) = if kind == 1 {
            if sky_bytes > mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
            let mass = m.mass_sym(&g, natural);
            let (mut val, _) = m.assemble_skyline(&num, Some(s), None);
            if !progress(2, 0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
            if let Err(bad) = Skyline::factor(&mut val, &num) { return Err((Fail::Unstable, crate::model3s::eq_node(&num.eq, bad, nd), 0.0)); }
            let n = num.n;
            (Fac::Sky(num, val, vec![0.0; n]), mass, sky_bytes)
        } else {
            let failed = |e: i64| if e == -2 { (Fail::Cancelled, -1, 0.0) } else { (Fail::Unstable, e, 0.0) };
            if kind == 2 {
                let mut sc: SparseChol = match symb.take() { Some(sc) => sc, None => m.sparse_symbolic(&g) };
                if sc.bytes() > mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
                let mass = m.mass_sym(&g, sc.perm.clone()); drop(g);
                m.assemble_factor(&mut sc, fix, Some(&mass), &|_, _| s, None);
                if !progress(2, 0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
                sc.factor_own(fix, &mut |done| progress(2, done)).map_err(failed)?;
                let b = sc.bytes();
                (Fac::Sparse(sc), mass, b)
            } else {
                if ab + vecs > mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
                let mut sc: Option<SparseChol<f32>> = if kind == 4 { Some(match symb32.take() { Some(sc) => sc, None => m.sparse_symbolic(&g).restore() }) } else { None };
                if let Some(f) = &sc { if f.bytes() + ab + vecs > mem { return Err((Fail::TooBig, num.n as i64, num.work)); } }
                let (order, place) = match &sc { Some(f) => (f.perm.clone(), f.place.clone()), None => (natural.clone(), natural) };
                let mass = m.mass_sym(&g, order.clone());
                let fp: Vec<u8> = order.iter().flat_map(|&v| fix[v as usize * nd..v as usize * nd + nd].iter().copied()).collect();
                let (a, _) = m.assemble_sym(&g, &fp, &order, &place, Some((&mass, s)), None); drop(g); drop(place);
                if !progress(2, 0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
                let (pre, pb): (Box<dyn Precond>, f64) = if let Some(mut f) = sc.take() {
                    f.factor_sym(&a, &mut |done| progress(2, done)).map_err(failed)?;
                    let b = f.bytes(); (Box::new(f), b)
                } else {
                    kind = 3;
                    match BlockJacobi::new(&a) { Some(p) => (Box::new(p), (nn * nd * nd * 4) as f64), None => return Err((Fail::Unstable, -1, 0.0)) }
                };
                let b = a.bytes() + pb + vecs; let w = || vec![0.0; nt];
                (Fac::Cg { a, pre, order, basis: Vec::new(), b: w(), x0: w(), r: w(), d: w() }, mass, b)
            }
        };
        if m.bad.get() { return Err((Fail::BadElem, -1, 0.0)); }
        let bytes = bytes + mass.bytes();
        Ok(M3sOp { nt, fix: fix[..nt].to_vec(), mass, fac, rtol: if rtol > 0.0 { rtol } else { 1e-8 }, its: 0, solves: 0, kind, bytes })
    }
}
impl Op for M3sOp {
    fn n(&self) -> usize { self.nt }
    fn mul_m(&self, x: &[f64], y: &mut [f64]) { self.mass.mul(x, y, &self.fix) }
    fn solve(&mut self, x: &mut [f64]) -> bool {
        let nt = self.nt;
        match &mut self.fac {
            Fac::Sky(num, val, w) => {
                for i in 0..nt { let q = num.eq[i]; if q >= 0 { w[q as usize] = x[i]; } }
                Skyline::backsolve(val, num, w);
                for i in 0..nt { let q = num.eq[i]; x[i] = if q >= 0 { w[q as usize] } else { 0.0 }; }
            }
            Fac::Sparse(sc) => { for i in 0..nt { if self.fix[i] != 0 { x[i] = 0.0; } } sc.solve(x); }
            Fac::Cg { a, pre, order, basis, b: x_in, x0, r, d } => {
                let (out, nd) = (x, nt / order.len()); let x = x_in;
                for (k, &v) in order.iter().enumerate() { let v = v as usize; x[k * nd..k * nd + nd].copy_from_slice(&out[v * nd..v * nd + nd]); for c in 0..nd { if self.fix[v * nd + c] != 0 { x[k * nd + c] = 0.0; } } }
                // Loads change smoothly from step to step, so the answers do too. The kept answers p_i are conjugate (p_i' A p_j = 0, p_i' A p_i = 1):
                // the best start in their span is the sum of (p_i' b) p_i, and conjugate gradients are asked only for what is missing (Fischer, 1998).
                let bn = x.iter().map(|v| v * v).sum::<f64>().sqrt();
                ops((nt * (2 + 4 * basis.len() + 4)) as f64);   // the start from the kept answers and what it leaves; the product and the iterations count themselves
                if bn == 0.0 { out.fill(0.0); return true; }
                for v in x0.iter_mut() { *v = 0.0; }
                for p in basis.iter() { let c: f64 = p.iter().zip(x.iter()).map(|(a, b)| a * b).sum(); for i in 0..nt { x0[i] += c * p[i]; } }
                if basis.is_empty() { r.copy_from_slice(x); } else { a.mul(x0, r); for i in 0..nt { r[i] = x[i] - r[i]; } }
                let rn = r.iter().map(|v| v * v).sum::<f64>().sqrt();
                if rn > self.rtol * bn {
                    let res = pcg(a, pre.as_ref(), r, d, self.rtol * bn / rn, 20 * nt + 1000, &mut |_, _| true);
                    self.its += res.iterations;
                    if !res.ok { return false; }
                    ops((4 * nt) as f64);
                    // what was missing joins the kept answers; it is conjugate to them already, up to the tolerance
                    let dad: f64 = d.iter().zip(r.iter()).map(|(a, b)| a * b).sum();
                    for i in 0..nt { x0[i] += d[i]; }
                    if basis.len() == KEEP {
                        // full: start again from the answer itself, as the method does
                        let xb: f64 = x0.iter().zip(x.iter()).map(|(a, b)| a * b).sum();
                        let mut first = basis.pop().unwrap(); basis.clear();
                        if xb > 0.0 { let k = 1.0 / xb.sqrt(); for i in 0..nt { first[i] = x0[i] * k; } basis.push(first); }
                    } else if dad > 0.0 {
                        let k = 1.0 / dad.sqrt(); basis.push(d.iter().map(|v| v * k).collect());
                    }
                }
                for (k, &v) in order.iter().enumerate() { let v = v as usize; out[v * nd..v * nd + nd].copy_from_slice(&x0[k * nd..k * nd + nd]); }
                self.solves += 1;
            }
        }
        true
    }
    fn bytes(&self) -> f64 { self.bytes }
    fn method(&self) -> i32 { self.kind }
    fn iterations(&self) -> usize { self.its }
}

/* ---------- the steps ---------- */
/// The numbers of the Newmark rule for a step dt (average acceleration unless told otherwise) with Rayleigh damping.
#[derive(Clone, Copy, Debug)]
pub struct Consts { pub dt: f64, pub gamma: f64, pub alpha: f64, pub beta: f64, pub a0: f64, pub a1: f64, pub a2: f64, pub a3: f64, pub a4: f64, pub a5: f64, pub ck: f64, pub cm: f64 }
impl Consts {
    /// alpha, beta: C = alpha M + beta K.
    pub fn new(dt: f64, alpha: f64, beta: f64) -> Consts { Consts::rule(dt, alpha, beta, 0.5, 0.25) }
    /// gamma, nb: the two numbers of the rule (1/2 and 1/4 give the average acceleration rule: stable for any step, no numerical damping).
    pub fn rule(dt: f64, alpha: f64, beta: f64, gamma: f64, nb: f64) -> Consts {
        let a0 = 1.0 / (nb * dt * dt); let a1 = gamma / (nb * dt); let a2 = 1.0 / (nb * dt); let a3 = 1.0 / (2.0 * nb) - 1.0;
        let a4 = gamma / nb - 1.0; let a5 = dt / 2.0 * (gamma / nb - 2.0);
        Consts { dt, gamma, alpha, beta, a0, a1, a2, a3, a4, a5, ck: 1.0 + beta * a1, cm: a0 + alpha * a1 }
    }
    /// The matrix to factor is K + s M.
    pub fn s(&self) -> f64 { self.cm / self.ck }
}

pub struct Newmark {
    pub op: Box<dyn Op>, pub c: Consts, pub n: usize,
    pub u: Vec<f64>, pub v: Vec<f64>, pub a: Vec<f64>, pub step: usize,
    np: usize, pats: Vec<f64>,
    p: Vec<f64>, t: Vec<f64>, rhs: Vec<f64>,
    probes: Vec<u32>,
    gs: usize, groups: Vec<i32>,
    /// largest movement of each group so far
    pub env: Vec<f32>,
    /// the largest movement of all, the step it came at, the group, and the state then
    pub peak: f64, pub peak_step: usize, pub peak_group: usize, pub u_peak: Vec<f64>,
    every: usize, max_frames: usize,
    /// every `every`-th state in single precision, the start included
    pub frames: Vec<f32>,
}

impl Newmark {
    pub fn new(op: Box<dyn Op>, c: Consts) -> Newmark {
        let n = op.n();
        Newmark { op, c, n, u: vec![0.0; n], v: vec![0.0; n], a: vec![0.0; n], step: 0, np: 0, pats: Vec::new(),
            p: vec![0.0; n], t: vec![0.0; n], rhs: vec![0.0; n], probes: Vec::new(), gs: 1, groups: Vec::new(), env: Vec::new(),
            peak: 0.0, peak_step: 0, peak_group: 0, u_peak: Vec::new(), every: 0, max_frames: 0, frames: Vec::new() }
    }
    /// The load shapes: np vectors of n, one after the other. The load at a step is their sum with that step's factors.
    pub fn set_loads(&mut self, np: usize, pats: Vec<f64>) { self.np = np; self.pats = pats; }
    /// The state at the start. Anything not given is zero.
    pub fn start(&mut self, u: Option<&[f64]>, v: Option<&[f64]>, a: Option<&[f64]>) {
        let n = self.n;
        match u { Some(x) => self.u.copy_from_slice(&x[..n]), None => self.u.iter_mut().for_each(|x| *x = 0.0) }
        match v { Some(x) => self.v.copy_from_slice(&x[..n]), None => self.v.iter_mut().for_each(|x| *x = 0.0) }
        match a { Some(x) => self.a.copy_from_slice(&x[..n]), None => self.a.iter_mut().for_each(|x| *x = 0.0) }
        self.step = 0; self.peak = 0.0; self.peak_step = 0; self.peak_group = 0; self.u_peak = Vec::new();
        for e in self.env.iter_mut() { *e = 0.0; }
        self.frames = Vec::new();
        self.look();
    }
    /// What to keep of the run. probes: unknowns whose value is listed at every step. groups: gs unknowns each (-1 for none),
    /// the parts of one point's movement; the largest movement is followed over them. Every `every`-th state is kept, up to max_frames.
    pub fn watch(&mut self, probes: Vec<u32>, groups: Vec<i32>, gs: usize, every: usize, max_frames: usize) {
        self.gs = gs.max(1); self.env = vec![0.0; groups.len() / self.gs]; self.groups = groups; self.probes = probes;
        self.every = every; self.max_frames = max_frames;
    }
    /// Largest movement over the groups now; keeps the envelope, the peak and the frames up to date.
    fn look(&mut self) -> (f64, usize) {
        let gs = self.gs; let (mut gm, mut gi) = (0.0f64, 0usize);
        for (g, e) in self.env.iter_mut().enumerate() {
            let mut s = 0.0; for k in 0..gs { let q = self.groups[g * gs + k]; if q >= 0 { let x = self.u[q as usize]; s += x * x; } }
            let s = s.sqrt();
            if s as f32 > *e { *e = s as f32; }
            if s > gm { gm = s; gi = g; }
        }
        if gm > self.peak || self.u_peak.is_empty() { self.peak = gm; self.peak_step = self.step; self.peak_group = gi; self.u_peak.clear(); self.u_peak.extend_from_slice(&self.u); }
        if self.every > 0 && self.step % self.every == 0 && self.frames.len() < self.max_frames * self.n { self.frames.extend(self.u.iter().map(|&x| x as f32)); }
        (gm, gi)
    }
    pub fn np(&self) -> usize { self.np }
    pub fn nframes(&self) -> usize { if self.n == 0 { 0 } else { self.frames.len() / self.n } }
    /// Take `nsteps` steps. tab: the load factors, np for each step, for the times (step + 1) dt on.
    /// Returns for each step the values of the probes, then the largest movement and the group it is in. Err when a solve failed.
    pub fn run(&mut self, nsteps: usize, tab: &[f64]) -> Result<Vec<f64>, ()> {
        let (n, np, c) = (self.n, self.np, self.c); let w = self.probes.len() + 2;
        let mut hist = Vec::with_capacity(nsteps * w);
        let kp = c.beta / c.ck; let kt = c.alpha - c.cm * kp; let damped = c.alpha != 0.0 || c.beta != 0.0;
        let _busy = span(); let vectors = if damped { 26 * n } else { 19 * n } + 2 * self.groups.len() + self.env.len();   // operations on whole vectors in one step
        for j in 0..nsteps {
            let f = &tab[j * np..j * np + np]; ops((vectors + 2 * n * f.iter().filter(|&&v| v != 0.0).count()) as f64);
            if damped {
                for i in 0..n {
                    let p = c.a1 * self.u[i] + c.a4 * self.v[i] + c.a5 * self.a[i];
                    self.p[i] = p; self.t[i] = c.a0 * self.u[i] + c.a2 * self.v[i] + c.a3 * self.a[i] + kt * p;
                }
            } else { for i in 0..n { self.t[i] = c.a0 * self.u[i] + c.a2 * self.v[i] + c.a3 * self.a[i]; } }
            self.op.mul_m(&self.t, &mut self.rhs);
            for k in 0..np { let fk = f[k]; if fk != 0.0 { let pk = &self.pats[k * n..k * n + n]; for i in 0..n { self.rhs[i] += fk * pk[i]; } } }
            if !self.op.solve(&mut self.rhs) { return Err(()); }
            let ick = 1.0 / c.ck;
            for i in 0..n {
                let un = self.rhs[i] * ick + if damped { kp * self.p[i] } else { 0.0 };
                let an = c.a0 * (un - self.u[i]) - c.a2 * self.v[i] - c.a3 * self.a[i];
                self.v[i] += c.dt * ((1.0 - c.gamma) * self.a[i] + c.gamma * an);
                self.a[i] = an; self.u[i] = un;
            }
            self.step += 1;
            if !self.u[0].is_finite() { return Err(()); }
            let (gm, gi) = self.look();
            for &q in self.probes.iter() { hist.push(self.u[q as usize]); }
            hist.push(gm); hist.push(gi as f64);
        }
        Ok(hist)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::PI;

    /// One mass on a spring, as a 1 x 1 band.
    fn sdof(k: f64, m: f64, dt: f64, alpha: f64, beta: f64) -> Newmark {
        let c = Consts::new(dt, alpha, beta);
        let mut nm = Newmark::new(Box::new(BandOp::new(1, 0, &[k], vec![m], c.s()).unwrap()), c);
        nm.set_loads(1, vec![1.0]); nm.watch(vec![0], vec![0], 1, 1, 100000);
        nm
    }
    fn close(name: &str, got: f64, want: f64, rel: f64) { assert!((got - want).abs() <= rel * want.abs() + 1e-14, "{name}: got {got} want {want}"); }

    #[test]
    fn free_vibration_keeps_its_energy_and_stretches_the_period_as_the_rule_says() {
        // average acceleration: amplitude kept exactly, tan(W dt / 2) = w dt / 2 gives the period it shows
        let (k, m) = (400.0, 1.0); let w = (k / m as f64).sqrt(); let dt = 2.0 * PI / w / 20.0;
        let mut nm = sdof(k, m, dt, 0.0, 0.0);
        nm.start(Some(&[1.0]), None, Some(&[-k / m]));
        let h = nm.run(2000, &vec![0.0; 2000]).unwrap();
        let e = 0.5 * k * nm.u[0] * nm.u[0] + 0.5 * m * nm.v[0] * nm.v[0];
        close("energy", e, 0.5 * k, 1e-10);
        // count the period from upward zero crossings
        let (mut first, mut last, mut cnt) = (0.0, 0.0, 0);
        for j in 1..2000 { let (a, b) = (h[(j - 1) * 3], h[j * 3]); if a < 0.0 && b >= 0.0 { let t = (j as f64 + a / (a - b)) * dt; if cnt == 0 { first = t; } last = t; cnt += 1; } }
        let shown = (last - first) / (cnt - 1) as f64;
        let wbar = 2.0 * ((w * dt / 2.0).atan()) / dt;
        close("period", shown, 2.0 * PI / wbar, 1e-3);
    }

    #[test]
    fn a_load_put_on_at_once_doubles_the_movement() {
        let (k, m, f) = (1000.0, 2.5, 7.0); let w = (k / m as f64).sqrt(); let dt = 2.0 * PI / w / 200.0;
        let mut nm = sdof(k, m, dt, 0.0, 0.0);
        nm.start(None, None, None);
        nm.run(400, &vec![f; 400]).unwrap();
        close("twice the static movement", nm.peak, 2.0 * f / k, 2e-3);
    }

    #[test]
    fn damped_and_driven_settles_on_the_textbook_amplitude() {
        // m x'' + c x' + k x = F sin(W t): amplitude F / sqrt((k - m W^2)^2 + (c W)^2), with c = alpha m + beta k
        let (k, m, f) = (900.0, 1.0, 3.0); let w = (k / m as f64).sqrt();
        for &(alpha, beta, r) in &[(2.0 * 0.05 * w, 0.0, 0.8), (0.0, 2.0 * 0.05 / w, 1.0), (0.6, 0.002, 1.3)] {
            let wf = r * w; let dt = 2.0 * PI / wf / 240.0; let ns = 240 * 60;
            let mut nm = sdof(k, m, dt, alpha, beta);
            nm.start(None, None, None);
            let tab: Vec<f64> = (1..=ns).map(|j| f * (wf * j as f64 * dt).sin()).collect();
            let h = nm.run(ns, &tab).unwrap();
            let amp = (ns - 480..ns).map(|j| h[j * 3].abs()).fold(0.0, f64::max);
            let c = alpha * m + beta * k;
            close("steady amplitude", amp, f / ((k - m * wf * wf).powi(2) + (c * wf).powi(2)).sqrt(), 2e-3);
        }
    }

    #[test]
    fn free_decay_follows_the_damping_ratio() {
        // log decrement over 10 cycles = 10 * 2 pi z / sqrt(1 - z^2), z = (alpha / w + beta w) / 2
        let (k, m) = (2500.0, 1.0); let w = (k / m as f64).sqrt(); let (alpha, beta) = (1.5, 0.0006);
        let z = (alpha / w + beta * w) / 2.0; let wd = w * (1.0 - z * z).sqrt(); let dt = 2.0 * PI / wd / 400.0;
        let mut nm = sdof(k, m, dt, alpha, beta);
        nm.start(Some(&[1.0]), None, Some(&[-k / m]));
        let h = nm.run(4000, &vec![0.0; 4000]).unwrap();
        close("ten cycles on", h[3999 * 3], (-z * w * 4000.0 * dt).exp(), 5e-3);
    }

    #[test]
    fn dense_and_band_give_the_same_two_mass_chain() {
        // two masses, three springs, wall to wall; a step load on the first
        let k = [2000.0, -1000.0, -1000.0, 2000.0]; let m = [1.0, 0.0, 0.0, 3.0]; let dt = 1e-3;
        let c = Consts::new(dt, 4.0, 1e-4);
        let mut d = Newmark::new(Box::new(DenseOp::new(2, &k, m.to_vec(), c.s()).unwrap()), c);
        // the same as a band: rows [off, diag]
        let kb = [0.0, 2000.0, -1000.0, 2000.0]; let mb = [0.0, 1.0, 0.0, 3.0];
        let mut b = Newmark::new(Box::new(BandOp::new(2, 1, &kb, mb.to_vec(), c.s()).unwrap()), c);
        for nm in [&mut d, &mut b] { nm.set_loads(1, vec![5.0, 0.0]); nm.watch(vec![0, 1], vec![0, 1], 1, 10, 50); nm.start(None, None, None); }
        let hd = d.run(3000, &vec![1.0; 3000]).unwrap(); let hb = b.run(3000, &vec![1.0; 3000]).unwrap();
        for i in 0..hd.len() { assert!((hd[i] - hb[i]).abs() <= 1e-12 * (1.0 + hd[i].abs())); }
        // damped, so it ends on the static answer: K u = F
        close("u1", d.u[0], 5.0 * 2000.0 / 3.0e6, 2e-2); close("u2", d.u[1], 5.0 * 1000.0 / 3.0e6, 2e-2);
        assert_eq!(d.nframes(), 50);
    }
}
