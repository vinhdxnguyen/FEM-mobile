//! Elements. Each element type is one struct that implements `Element`; a model holds one boxed element type
//! and asks it for stiffness, mass and stresses. To add an element: implement the trait and register it in `by_kind`.
use crate::elem3s;
use crate::lam3s::{self, Lam};
use crate::wall3s;

/// Material of a plate, shell or solid: Young's modulus, Poisson's ratio, thickness (shells), density. `lam`: the layers of a
/// shell built of several; its thickness still says that the element is a shell, the rest comes from the laminate. `wall`: the bricks of
/// this material are cells of a thin wall, one through its thickness (see wall3s.rs).
#[derive(Clone, Debug)]
pub struct Mat { pub e: f64, pub nu: f64, pub t: f64, pub rho: f64, pub lam: Option<Box<Lam>>, pub wall: bool }
impl Mat {
    /// a shell's mass per area on the movements and on the turns
    pub fn area_mass(&self) -> (f64, f64) { if let Some(l) = &self.lam { (l.mt, l.mr) } else { (self.rho * self.t, self.rho * self.t * self.t * self.t / 12.0) } }
}
fn shell_whole(x: &[f64], m: &Mat, kd: f64) -> elem3s::ShellK { if let Some(l) = &m.lam { lam3s::lam_whole(x, l, kd) } else { elem3s::shell_k(x, m.e, m.nu, m.t, kd) } }
fn shell_fast(x: &[f64], m: &Mat, kd: f64, k: &mut [f64]) -> (bool, f64) { if let Some(l) = &m.lam { let (ok, f, _) = lam3s::lam_k(x, l, kd, k); (ok, f.warp) } else { elem3s::shell_k_fast(x, m.e, m.nu, m.t, kd, k) } }
fn shell_mid(x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6] {
    if let Some(l) = &m.lam { return lam3s::lam_centre(x, ue, l); }
    let (n, mo, _, _) = elem3s::shell_centre(x, ue, m.e, m.nu, m.t); [n[0], n[1], n[2], mo[0], mo[1], mo[2]]
}

/// A brick's stiffness into k, by the way its material asks for. False for one too badly shaped to use.
fn brick_fast(x: &[f64], m: &Mat, k: &mut [f64]) -> bool { if m.wall { wall3s::wall_k(x, m.e, m.nu, k) > 0.0 } else { elem3s::solid_k_fast(x, m.e, m.nu, k) } }
fn brick_whole(x: &[f64], m: &Mat) -> elem3s::SolidK {
    if !m.wall { return elem3s::solid_k(x, m.e, m.nu); }
    let mut k = vec![0.0; 576]; let vol = wall3s::wall_k(x, m.e, m.nu, &mut k); elem3s::SolidK { k, mm: elem3s::solid_mm(x), vol, ok: vol > 0.0 }
}
fn brick_mid(x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6] { if m.wall { wall3s::wall_stress(x, ue, m.e, m.nu)[2] } else { elem3s::solid_centre(x, ue, m.e, m.nu) } }

/// The stiffness of a cell of a thin wall into k, 24 x 24. False for one too badly shaped to use.
pub fn wall_into(x: &[f64], m: &Mat, k: &mut [f64]) -> bool { if let Some(l) = &m.lam { return wall3s::lam_wall(x, l, k); } wall3s::wall_k(x, m.e, m.nu, k) > 0.0 }
/// The stresses in the middle of the two faces of a cell of a thin wall.
pub fn wall_faces(x: &[f64], ue: &[f64], m: &Mat) -> [[f64; 6]; 2] { let s = wall3s::wall_stress(x, ue, m.e, m.nu); [s[0], s[1]] }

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
    /// The stiffness by the short way over the element's own unknowns alone, always 24 x 24: a shell's four nodes of six, a brick's
    /// eight of three. For the sparse factor, which has no room to waste on unknowns an element does not have.
    fn compact(&self, x: &[f64], m: &Mat, kd: f64, k: &mut [f64]) -> (bool, f64) { self.stiffness(x, m, kd, k) }
    /// The table of the integrals of Ni Nj into `mm` (its nodes squared, row by row): (nodes, mass per area or volume on the movements, on the turns, normal).
    fn mass(&self, x: &[f64], m: &Mat, mm: &mut [f64; 64]) -> (usize, f64, f64, [f64; 3]);
    /// Six values at the element centre: shells Nx Ny Nxy Mx My Mxy in element axes, solids the six stresses in global axes.
    fn centre(&self, x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6];
}

pub struct ShellQ4;
impl Element for ShellQ4 {
    fn nen(&self) -> usize { 4 }
    fn nd(&self) -> usize { 6 }
    fn compute(&self, x: &[f64], m: &Mat, kd: f64) -> ElemOut {
        let s = shell_whole(x, m, kd); let (mt, mr) = m.area_mass();
        ElemOut { k: s.k, mm: s.mm.to_vec(), mt, mr, nz: [s.f.r[6], s.f.r[7], s.f.r[8]], size: s.area, warp: s.f.warp, ok: s.ok }
    }
    fn stiffness(&self, x: &[f64], m: &Mat, kd: f64, k: &mut [f64]) -> (bool, f64) { shell_fast(x, m, kd, k) }
    fn mass(&self, x: &[f64], m: &Mat, mm: &mut [f64; 64]) -> (usize, f64, f64, [f64; 3]) { shell_mass(x, m, mm) }
    fn centre(&self, x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6] { shell_mid(x, ue, m) }
}

pub struct Brick8;
impl Element for Brick8 {
    fn nen(&self) -> usize { 8 }
    fn nd(&self) -> usize { 3 }
    fn compute(&self, x: &[f64], m: &Mat, _kd: f64) -> ElemOut {
        let b = brick_whole(x, m);
        ElemOut { k: b.k, mm: b.mm.to_vec(), mt: m.rho, mr: 0.0, nz: [0.0; 3], size: b.vol, warp: 0.0, ok: b.ok }
    }
    fn stiffness(&self, x: &[f64], m: &Mat, _kd: f64, k: &mut [f64]) -> (bool, f64) { (brick_fast(x, m, k), 0.0) }
    fn mass(&self, x: &[f64], m: &Mat, mm: &mut [f64; 64]) -> (usize, f64, f64, [f64; 3]) { mm.copy_from_slice(&elem3s::solid_mm(x)); (8, m.rho, 0.0, [0.0; 3]) }
    fn centre(&self, x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6] { brick_mid(x, ue, m) }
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
            let s = shell_whole(&x[..12], m, kd); let (mt, mr) = m.area_mass();
            for a in 0..24 { k[a * 48..a * 48 + 24].copy_from_slice(&s.k[a * 24..a * 24 + 24]); }
            for a in 0..4 { mm[a * 8..a * 8 + 4].copy_from_slice(&s.mm[a * 4..a * 4 + 4]); }
            ElemOut { k, mm, mt, mr, nz: [s.f.r[6], s.f.r[7], s.f.r[8]], size: s.area, warp: s.f.warp, ok: s.ok }
        } else {
            let b = brick_whole(x, m);
            for a in 0..8 { for c in 0..3 { for j in 0..8 { let (r, q) = ((a * 6 + c) * 48 + j * 6, (a * 3 + c) * 24 + j * 3); k[r..r + 3].copy_from_slice(&b.k[q..q + 3]); } } }
            mm.copy_from_slice(&b.mm);
            ElemOut { k, mm, mt: m.rho, mr: 0.0, nz: [0.0; 3], size: b.vol, warp: 0.0, ok: b.ok }
        }
    }
    fn compact(&self, x: &[f64], m: &Mat, kd: f64, k: &mut [f64]) -> (bool, f64) { if m.t > 0.0 { shell_fast(&x[..12], m, kd, k) } else { (brick_fast(x, m, k), 0.0) } }
    fn mass(&self, x: &[f64], m: &Mat, mm: &mut [f64; 64]) -> (usize, f64, f64, [f64; 3]) { if m.t > 0.0 { shell_mass(&x[..12], m, mm) } else { mm.copy_from_slice(&elem3s::solid_mm(x)); (8, m.rho, 0.0, [0.0; 3]) } }
    fn centre(&self, x: &[f64], ue: &[f64], m: &Mat) -> [f64; 6] {
        if m.t > 0.0 { shell_mid(&x[..12], &ue[..24], m) } else {
            let mut u = [0.0; 24];
            for a in 0..8 { u[3 * a..3 * a + 3].copy_from_slice(&ue[6 * a..6 * a + 3]); }
            brick_mid(x, &u, m)
        }
    }
}

fn shell_mass(x: &[f64], m: &Mat, mm: &mut [f64; 64]) -> (usize, f64, f64, [f64; 3]) {
    mm[..16].copy_from_slice(&elem3s::shell_mm(x)); let r = elem3s::frame4(x).r; let (mt, mr) = m.area_mass(); (4, mt, mr, [r[6], r[7], r[8]])
}

/// Cells of all kinds side by side: a row of twenty nodes, first the eight corners as cells.rs names them, then the middles of the sides in the order of `cells::sides`,
/// the first corner standing for a side without one. The model works on them by cells.rs itself (see `Model3s::cell`); only the sizes are asked for here.
pub struct Mixed20;
impl Element for Mixed20 {
    fn nen(&self) -> usize { 20 }
    fn nd(&self) -> usize { 3 }
    fn compute(&self, _x: &[f64], m: &Mat, _kd: f64) -> ElemOut { ElemOut { k: Vec::new(), mm: Vec::new(), mt: m.rho, mr: 0.0, nz: [0.0; 3], size: 0.0, warp: 0.0, ok: false } }
    fn mass(&self, _x: &[f64], m: &Mat, _mm: &mut [f64; 64]) -> (usize, f64, f64, [f64; 3]) { (0, m.rho, 0.0, [0.0; 3]) }
    fn centre(&self, _x: &[f64], _ue: &[f64], _m: &Mat) -> [f64; 6] { [0.0; 6] }
}

/// The element registry: kind 0 is the flat shell, 1 the brick, 2 shells and bricks in one model, 3 cells of all kinds.
pub fn by_kind(kind: i32) -> Box<dyn Element> {
    match kind { 0 => Box::new(ShellQ4), 2 => Box::new(Joined8), 3 => Box::new(Mixed20), _ => Box::new(Brick8) }
}
