//! Elements. Each element type is one struct that implements `Element`; a model holds one boxed element type
//! and asks it for stiffness, mass and stresses. To add an element: implement the trait and register it in `by_kind`.
use crate::elem3s;

/// Material of a plate, shell or solid: Young's modulus, Poisson's ratio, thickness (shells), density.
#[derive(Clone, Copy, Debug)]
pub struct Mat { pub e: f64, pub nu: f64, pub t: f64, pub rho: f64 }

/// What an element gives the assembler.
pub struct ElemOut {
    pub k: Vec<f64>,   // ned x ned stiffness, global axes
    pub mm: Vec<f64>,  // nen x nen consistent mass table (integral of Ni Nj)
    pub mt: f64,       // mass per unit area or volume on the movements
    pub mr: f64,       // mass per unit area on the turns (shells)
    pub nz: [f64; 3],  // element normal (shells)
    pub size: f64,     // area or volume
    pub warp: f64,     // largest distance of a corner from the element's plane
    pub ok: bool,
}

pub trait Element {
    /// nodes per element
    fn nen(&self) -> usize;
    /// unknowns per node
    fn nd(&self) -> usize;
    fn compute(&self, x: &[f64], m: &Mat, kd: f64) -> ElemOut;
    /// The stiffness alone into `k` (ned x ned), for the iterative solvers: equal to `compute` up to rounding, and quicker
    /// where the element has a short way. Returns (usable, warp).
    fn stiffness(&self, x: &[f64], m: &Mat, kd: f64, k: &mut [f64]) -> (bool, f64) { let o = self.compute(x, m, kd); k.copy_from_slice(&o.k); (o.ok, o.warp) }
    /// Six values at the element centre: shells Nx Ny Nxy Mx My Mxy in element axes, solids the six stresses in global axes.
    fn centre(&self, x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6];
}

pub struct ShellQ4;
impl Element for ShellQ4 {
    fn nen(&self) -> usize { 4 }
    fn nd(&self) -> usize { 6 }
    fn compute(&self, x: &[f64], m: &Mat, kd: f64) -> ElemOut {
        let s = elem3s::shell_k(x, m.e, m.nu, m.t, kd);
        ElemOut { k: s.k, mm: s.mm.to_vec(), mt: m.rho * m.t, mr: m.rho * m.t * m.t * m.t / 12.0, nz: [s.f.r[6], s.f.r[7], s.f.r[8]], size: s.area, warp: s.f.warp, ok: s.ok }
    }
    fn centre(&self, x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6] {
        let (n, mo, _, _) = elem3s::shell_centre(x, ue, m.e, m.nu, m.t);
        [n[0], n[1], n[2], mo[0], mo[1], mo[2]]
    }
}

pub struct Brick8;
impl Element for Brick8 {
    fn nen(&self) -> usize { 8 }
    fn nd(&self) -> usize { 3 }
    fn compute(&self, x: &[f64], m: &Mat, _kd: f64) -> ElemOut {
        let b = elem3s::solid_k(x, m.e, m.nu);
        ElemOut { k: b.k, mm: b.mm.to_vec(), mt: m.rho, mr: 0.0, nz: [0.0; 3], size: b.vol, warp: 0.0, ok: b.ok }
    }
    fn stiffness(&self, x: &[f64], m: &Mat, _kd: f64, k: &mut [f64]) -> (bool, f64) { (elem3s::solid_k_fast(x, m.e, m.nu, k), 0.0) }
    fn centre(&self, x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6] { elem3s::solid_centre(x, ue, m.e, m.nu) }
}

/// Shells and bricks in one model: eight nodes a row and six unknowns a node. A row whose material has a thickness is the flat
/// shell on its first four nodes (the other four repeat them). A row without one is the brick: it moves its nodes and does not
/// turn them, so the turns of a node that only bricks meet have no stiffness and are held by whoever builds the model.
pub struct Joined8;
impl Element for Joined8 {
    fn nen(&self) -> usize { 8 }
    fn nd(&self) -> usize { 6 }
    fn compute(&self, x: &[f64], m: &Mat, kd: f64) -> ElemOut {
        let mut k = vec![0.0; 48 * 48]; let mut mm = vec![0.0; 64];
        if m.t > 0.0 {
            let s = elem3s::shell_k(&x[..12], m.e, m.nu, m.t, kd);
            for a in 0..24 { k[a * 48..a * 48 + 24].copy_from_slice(&s.k[a * 24..a * 24 + 24]); }
            for a in 0..4 { mm[a * 8..a * 8 + 4].copy_from_slice(&s.mm[a * 4..a * 4 + 4]); }
            ElemOut { k, mm, mt: m.rho * m.t, mr: m.rho * m.t * m.t * m.t / 12.0, nz: [s.f.r[6], s.f.r[7], s.f.r[8]], size: s.area, warp: s.f.warp, ok: s.ok }
        } else {
            let b = elem3s::solid_k(x, m.e, m.nu);
            for a in 0..8 { for c in 0..3 { for j in 0..8 { let (r, q) = ((a * 6 + c) * 48 + j * 6, (a * 3 + c) * 24 + j * 3); k[r..r + 3].copy_from_slice(&b.k[q..q + 3]); } } }
            mm.copy_from_slice(&b.mm);
            ElemOut { k, mm, mt: m.rho, mr: 0.0, nz: [0.0; 3], size: b.vol, warp: 0.0, ok: b.ok }
        }
    }
    fn centre(&self, x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6] {
        if m.t > 0.0 {
            let (n, mo, _, _) = elem3s::shell_centre(&x[..12], &ue[..24], m.e, m.nu, m.t);
            [n[0], n[1], n[2], mo[0], mo[1], mo[2]]
        } else {
            let mut u = [0.0; 24];
            for a in 0..8 { u[3 * a..3 * a + 3].copy_from_slice(&ue[6 * a..6 * a + 3]); }
            elem3s::solid_centre(x, &u, m.e, m.nu)
        }
    }
}

/// The element registry: kind 0 is the flat shell, 1 the brick, 2 shells and bricks in one model.
pub fn by_kind(kind: i32) -> Box<dyn Element> {
    match kind { 0 => Box::new(ShellQ4), 2 => Box::new(Joined8), _ => Box::new(Brick8) }
}
