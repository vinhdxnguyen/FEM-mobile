//! Plates, shells and solids: the model, linear static analysis and vibration modes.
use crate::amg::{thin_runs, Amg, RunSweep, Runs, SymBlocks};
use crate::bcsr::{pcg, BlockJacobi};
use crate::dense::{chol, jacobi, Lcg};
use crate::element::{by_kind, Element, ElemOut, Mat};
use crate::kern::{sub_atx_many, sub_ax_many};
use crate::mass::MassSym;
use crate::meter::{ops, span};
use crate::order::{min_degree, nested_dissection, neighbours, Graph};
use crate::skyline::{Numbering, Skyline};
use crate::spchol::SparseChol;
use std::rc::Rc;

pub const CAP: f64 = 1.2e9;
/// Memory a sparse factor may take before the automatic choice turns to the iterative solver (bytes).
pub const SOFT_MEM: f64 = 300e6;
/// A solid model whose profile has more entries than this (32 MB) goes to the multigrid solver when the choice is automatic:
/// from there on it is several times quicker than the profile solver and takes a fraction of its memory. Below it the
/// profile solver stays: it takes a fraction of a second there, and gives the app's own examples the numbers they always had.
pub const SOLID_PROFILE: usize = 4_000_000;
/// A model whose profile factor takes more multiplications than this is factored by the sparse solver, which then needs a fraction
/// of the time and of the memory. Under it the profile solver answers within a few hundredths of a second, and gives small
/// models the numbers they always had, to the last bit.
pub const PROFILE_WORK: f64 = 2e7;
/// A mixed model of solid cells whose sparse factor takes more operations or room than this goes to the multigrid solver.
pub const MIXED_WORK: f64 = 3e9;
pub const MIXED_MEM: f64 = 120e6;
/// A static solve needs every element matrix twice: to build K, and for the forces that go with the answer (residual and reactions).
/// Up to this many bytes the matrices of the first pass are kept for the second instead of being worked out again.
pub const KEEP_MEM: usize = 16_000_000;

pub struct Model3s {
    pub kind: i32, pub elem: Box<dyn Element>,
    pub x: Vec<f64>, pub conn: Vec<u32>, pub emat: Vec<u32>, pub mats: Vec<Mat>, pub kd: f64,
    pub modes: Option<ModesState>,
    pub bad: std::cell::Cell<bool>,
    /// Parts that are not elements of the mesh: beams, rods, springs and stiff links between two nodes,
    /// and springs from one node to the ground.
    pub ext: Vec<Ext>,
    /// Nodes of a mixed model that go with others, where its cells change size.
    pub ties: Option<Ties>,
    /// The distinct tables of those parts.
    tables: Tables,
}

/// Nodes on the sides and faces of larger cells that only the smaller ones beside them have: each moves as `w` of the nodes `to`, from start[i] to start[i + 1], says, none of them tied itself.
/// The tables of the cells that have such nodes are turned into tables over the nodes these go with, so a tied node has no unknowns of its own. `rows`: the nodes a cell joins then, twenty a cell, the
/// first repeated behind the last, and `n` how many.
pub struct Ties { at: Vec<u32>, start: Vec<u32>, to: Vec<u32>, w: Vec<f64>, rows: Vec<u32>, n: Vec<u8> }
impl Ties {
    /// nodes: the tied ones; None when a cell would join more than twenty nodes or a tied node goes with a tied one.
    pub fn new(nn: usize, conn: &[u32], nodes: &[u32], start: &[u32], to: &[u32], w: &[f64]) -> Option<Ties> {
        let mut at = vec![u32::MAX; nn]; for (i, &n) in nodes.iter().enumerate() { at[n as usize] = i as u32; } if to.iter().any(|&n| at[n as usize] != u32::MAX) { return None; }
        let mut t = Ties { at, start: start.to_vec(), to: to.to_vec(), w: w.to_vec(), rows: Vec::with_capacity(conn.len()), n: Vec::with_capacity(conn.len() / 20) }; let mut r = [0u32; 20];
        for c in conn.chunks(20) {
            let n = crate::cells::nodes(c, &mut r).0; let mut l: Vec<u32> = Vec::with_capacity(20); for &q in &r[..n] { t.of(q, &mut |m, _| if !l.contains(&m) { l.push(m); }); } if l.len() > 20 { return None; }
            t.n.push(l.len() as u8); let first = l[0]; l.resize(20, first); t.rows.extend(l);
        }
        Some(t)
    }
    /// What a node moves with: itself, or the nodes it is tied to.
    fn of(&self, n: u32, f: &mut dyn FnMut(u32, f64)) { let i = self.at[n as usize]; if i == u32::MAX { f(n, 1.0); } else { for k in self.start[i as usize] as usize..self.start[i as usize + 1] as usize { f(self.to[k], self.w[k]); } } }
    /// How much of the nodes a cell joins goes into each of its own: own x joined, or None where the two are the same.
    fn turn(&self, e: usize, own: &[u32]) -> Option<Vec<f64>> {
        if own.iter().all(|&q| self.at[q as usize] == u32::MAX) { return None; } let n = self.n[e] as usize; let r = &self.rows[20 * e..20 * e + n]; let mut t = vec![0.0; own.len() * n];
        for (i, &q) in own.iter().enumerate() { self.of(q, &mut |m, w| t[i * n + r.iter().position(|&v| v == m).unwrap()] += w); } Some(t)
    }
    /// T' K T of a table over a cell's own nodes with b unknowns each, in place.
    fn into(&self, t: &[f64], m: usize, b: usize, k: &mut [f64]) {
        let n = t.len() / m; let (mb, nb) = (m * b, n * b); let mut h = vec![0.0; mb * nb]; for i in 0..mb { for j in 0..m { for q in 0..n { let w = t[j * n + q]; if w != 0.0 { for d in 0..b { h[i * nb + q * b + d] += k[i * mb + j * b + d] * w; } } } } }
        k[..nb * nb].fill(0.0); for j in 0..m { for q in 0..n { let w = t[j * n + q]; if w != 0.0 { for d in 0..b { for c in 0..nb { k[(q * b + d) * nb + c] += w * h[(j * b + d) * nb + c]; } } } } }
    }
    /// The holds and loads without the tied nodes: these are held, their loads go to the nodes they are tied to.
    fn down(&self, fix: &[u8], f: &[f64]) -> (Vec<u8>, Vec<f64>) {
        let (mut fx, mut g) = (fix.to_vec(), f.to_vec()); for (n, &i) in self.at.iter().enumerate() { if i == u32::MAX { continue; } for d in 0..3 { let v = std::mem::take(&mut g[3 * n + d]); fx[3 * n + d] = 1; if v != 0.0 { self.of(n as u32, &mut |m, w| g[3 * m as usize + d] += w * v); } } } (fx, g)
    }
    /// The movements of the tied nodes from those of the others.
    pub fn up(&self, u: &mut [f64]) { for n in 0..self.at.len() { if self.at[n] == u32::MAX { continue; } let mut v = [0.0; 3]; self.of(n as u32, &mut |m, w| for d in 0..3 { v[d] += w * u[3 * m as usize + d]; }); u[3 * n..3 * n + 3].copy_from_slice(&v); } }
}

/// A part joined to one or two nodes of the mesh, or to up to eight that only move (a beam on walls of bricks, each end on two or four nodes), given by its stiffness in the model's own axes:
/// `k` is square over the unknowns of its nodes (nodes x unknowns per node), node after node.
/// `m` is its mass in the same layout, or empty when it has none.
pub struct Ext { pub nodes: Vec<u32>, pub k: Table, pub m: Table }
/// Unknowns of a part at most: two nodes with six each, or twenty with three.
const PART: usize = 60;
/// A symmetric table of a part, kept as one half: row after row from the diagonal on. A hull with a beam along every stiffener has
/// tens of thousands of these, and whole they would take twice the room. Most of them are alike: parts with the same table hold it
/// together (see `Tables`), so it is never changed.
#[derive(Clone)]
pub struct Table { n: usize, v: Rc<[f64]> }
impl Table {
    pub fn is_empty(&self) -> bool { self.v.is_empty() }
    pub fn some(&self) -> bool { self.v.iter().any(|&v| v != 0.0) }
    pub fn at(&self, a: usize, b: usize) -> f64 { let (a, b) = if a <= b { (a, b) } else { (b, a) }; self.v[a * (2 * self.n - a + 1) / 2 + b - a] }
    /// The whole table into the first n x n numbers of `out`.
    pub fn whole<'a>(&self, out: &'a mut [f64; PART * PART]) -> &'a [f64] {
        let n = self.n; let mut i = 0;
        for a in 0..n { for b in a..n { let v = self.v[i]; i += 1; out[a * n + b] = v; out[b * n + a] = v; } }
        &out[..n * n]
    }
}
/// Every table of a model's parts once: a new part whose table is one of these, to the last bit, gets that one.
/// They are looked up by a number worked out from their bits, the ones with the same first bits of it chained one after the other.
#[derive(Default)]
struct Tables { held: Vec<(u64, u32, Table)>, head: Vec<u32> }
impl Tables {
    /// There are two to this power chains.
    const HEADS: u32 = 10;
    /// The table with one half of the whole one, n rows of n; an empty one stays empty.
    fn get(&mut self, n: usize, whole: &[f64]) -> Table {
        assert!(n <= PART); let mut half = [0.0f64; PART * (PART + 1) / 2]; let mut len = 0;
        if !whole.is_empty() { for a in 0..n { half[len..len + n - a].copy_from_slice(&whole[a * n + a..a * n + n]); len += n - a; } }
        let half = &half[..len]; let mut h = n as u64;
        for v in half { h = (h.rotate_left(5) ^ v.to_bits()).wrapping_mul(0x9e37_79b9_7f4a_7c15); }
        if self.head.is_empty() { self.head = vec![u32::MAX; 1 << Self::HEADS]; }
        let at = (h >> (64 - Self::HEADS)) as usize; let mut i = self.head[at];
        while i != u32::MAX {
            let (g, next, t) = &self.held[i as usize];
            if *g == h && t.n == n && t.v.len() == len && t.v.iter().zip(half).all(|(a, b)| a.to_bits() == b.to_bits()) { return t.clone(); }
            i = *next;
        }
        let t = Table { n, v: half.into() }; self.held.push((h, self.head[at], t.clone())); self.head[at] = self.held.len() as u32 - 1;
        t
    }
}
impl Ext {
    /// The mass that moves when the part is shifted along x as a whole.
    pub fn mass(&self, nd: usize) -> f64 {
        if self.m.is_empty() { return 0.0; }
        let mut t = 0.0;
        for a in 0..self.nodes.len() { for b in 0..self.nodes.len() { t += self.m.at(a * nd, b * nd); } }
        t
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Fail { Empty = 1, NoSupport = 2, NoLoad = 3, Held = 4, Unstable = 5, IllCond = 6, TooBig = 7, Cancelled = 8, BadElem = 9, Lines = 10 }

pub struct Opts { pub cap: f64, pub method: i32, pub mem: f64, pub rtol: f64 }

/// Rows of the trial shapes taken together in the small products of a round.
const SLICE: usize = 48;
/// Unknowns of the largest cell: a brick with a node in the middle of each side.
const WIDE: usize = 60;
/// What `solve_mg` hands back: the answer, the forces K U that go with it, and what it took.
struct Mg { u: Vec<f64>, fi: Vec<f64>, warp: f64, its: usize, bytes: f64 }
/// Memory the levels of the multigrid may take, as a share of the model's own matrix (they take about half of it).
const MG_SHARE: f64 = 0.75;
/// Steps multigrid is given before the simpler sweeps (or the profile solver) take over.
const MG_STEPS: usize = 2000;

pub struct SolveOut { pub u: Vec<f64>, pub r: Vec<f64>, pub residual: f64, pub n: usize, pub work: f64, pub size: f64, pub warp: f64, pub method: i32, pub iterations: usize, pub bytes: f64 }

pub enum Factored { Sky(Numbering, Vec<f64>), Sparse(SparseChol) }

/// What the rounds of the vibration modes keep. The q trial shapes are held row by row (row r, shape c at r * q + c) so that
/// one pass over the factor, the mass or the rows serves all of them. `row` gives the row of every unknown (-1 when held):
/// the equation number with the profile factor, the factor's own order with the sparse one, so nothing is renumbered in a round.
pub struct ModesState {
    pub fac: Factored, pub row: Vec<i32>, pub nr: usize, pub n: usize, pub work: f64, pub mass: MassSym, pub total: f64, pub sig: f64,
    pub want: usize, pub q: usize, pub y: Vec<f64>, pub z: Vec<f64>,
    pub mu: Vec<f64>, pub last: Option<Vec<f64>>, pub it: usize, pub conv: bool, pub tol: f64, pub max_it: usize, pub nt: usize,
    pub fix: Vec<u8>, pub moved: usize, pub moved_at: usize,
}

impl Model3s {
    pub fn new(kind: i32, x: Vec<f64>, conn: Vec<u32>, emat: Vec<u32>, mats: Vec<Mat>, kd: f64) -> Model3s {
        Model3s { kind, elem: by_kind(kind), x, conn, emat, mats, kd, modes: None, bad: std::cell::Cell::new(false), ext: Vec::new(), ties: None, tables: Tables::default() }
    }
    /// Add a part from its whole tables; `m` empty when it has no mass.
    pub fn part(&mut self, nodes: Vec<u32>, k: &[f64], m: &[f64]) { let n = nodes.len() * self.nd(); let (k, m) = (self.tables.get(n, k), self.tables.get(n, m)); self.ext.push(Ext { nodes, k, m }); }
    pub fn nen(&self) -> usize { self.elem.nen() }
    pub fn nd(&self) -> usize { self.elem.nd() }
    pub fn nn(&self) -> usize { self.x.len() / 3 }
    pub fn ne(&self) -> usize { self.conn.len() / self.nen() }
    pub fn mat(&self, e: usize) -> &Mat { &self.mats[if self.emat.is_empty() { 0 } else { self.emat[e] as usize }] }
    pub fn elem_x(&self, e: usize, out: &mut [f64]) {
        let nen = self.nen();
        for i in 0..nen { let n = self.conn[e * nen + i] as usize; out[3 * i..3 * i + 3].copy_from_slice(&self.x[3 * n..3 * n + 3]); }
    }
    pub fn elem_k(&self, e: usize) -> ElemOut { let mut xe = [0.0; 24]; self.elem_x(e, &mut xe); let o = self.elem.compute(&xe[..3 * self.nen()], self.mat(e), self.kd); if !o.ok { self.bad.set(true); } o }
    /// The stiffness alone, by the element's short way when it has one (see `Element::stiffness`). Returns the warp.
    pub fn elem_stiff(&self, e: usize, k: &mut [f64]) -> f64 { let mut xe = [0.0; 24]; self.elem_x(e, &mut xe); let (ok, warp) = self.elem.stiffness(&xe[..3 * self.nen()], self.mat(e), self.kd, k); if !ok { self.bad.set(true); } warp }
    /// The elements' nodes, followed by the nodes of the other parts written as if each were an element (its nodes repeated
    /// to fill the row), so that the node graph and the equation numbering see which nodes they join.
    pub fn conn_all(&self) -> std::borrow::Cow<'_, [u32]> {
        let own = self.ties.as_ref().map_or(&self.conn[..], |t| &t.rows[..]); if self.ext.is_empty() { return std::borrow::Cow::Borrowed(own); }
        let nen = self.nen(); let mut c = own.to_vec();
        for x in &self.ext { for i in 0..nen { c.push(x.nodes[i.min(x.nodes.len() - 1)]); } }
        std::borrow::Cow::Owned(c)
    }
    pub fn graph(&self) -> Graph { neighbours(self.nn(), self.nen(), &self.conn_all()) }
    /// The block matrices and the sparse factor work in blocks: a node with its unknowns. A joined model (kind 2) splits every
    /// node in two blocks of three, its movements (block 2n) and its turns (2n + 1). A brick then joins the movements of its
    /// nodes alone, so the bricks of a joined model cost what they cost in a solid model, not four times the memory.
    /// The unknowns keep their numbers either way: unknown i sits in block i / bd at place i % bd.
    pub fn bd(&self) -> usize { if self.kind == 2 { 3 } else { self.nd() } }
    pub fn bn(&self) -> usize { if self.kind == 2 { 2 * self.nn() } else { self.nn() } }
    /// The blocks an element joins, in the order of the rows of its `compact` matrix. Returns how many (4 or 8, 24 unknowns in all; a cell of a mixed model 4 to 20 of three).
    pub fn elem_blocks(&self, e: usize, out: &mut [u32; 20]) -> usize {
        let nen = self.nen(); let r = &self.conn[e * nen..e * nen + nen];
        if self.kind == 3 { if let Some(t) = &self.ties { out.copy_from_slice(&t.rows[20 * e..20 * e + 20]); return t.n[e] as usize; } return crate::cells::nodes(r, out).0; }
        if self.kind != 2 { out[..nen].copy_from_slice(r); return nen; }
        if self.mat(e).t > 0.0 { for i in 0..4 { out[2 * i] = 2 * r[i]; out[2 * i + 1] = 2 * r[i] + 1; } } else { for i in 0..8 { out[i] = 2 * r[i]; } }
        8
    }
    /// The blocks a part joins, in the order of the rows of its table.
    fn ext_blocks(&self, x: &Ext) -> Vec<u32> { if self.kind == 2 { x.nodes.iter().flat_map(|&n| [2 * n, 2 * n + 1]).collect() } else { x.nodes.clone() } }
    /// The graph of the blocks: the node graph, or for a joined model the graph of its split nodes.
    pub fn block_graph(&self) -> Graph {
        if self.kind != 2 { return self.graph(); }
        let mut c: Vec<u32> = Vec::with_capacity((self.ne() + self.ext.len()) * 8); let mut r = [0u32; 20];
        for e in 0..self.ne() { self.elem_blocks(e, &mut r); c.extend_from_slice(&r[..8]); }
        for x in &self.ext { let p = self.ext_blocks(x); for i in 0..8 { c.push(p[i % p.len()]); } }
        neighbours(self.bn(), 8, &c)
    }
    /// The 24 x 24 stiffness of an element over its own unknowns, by the short way. Returns the warp.
    fn elem_compact(&self, e: usize, k: &mut [f64]) -> f64 { if self.kind == 3 { self.cell_k(e, k); return 0.0; } let mut xe = [0.0; 24]; self.elem_x(e, &mut xe); let (ok, warp) = self.elem.compact(&xe[..3 * self.nen()], self.mat(e), self.kd, k); if !ok { self.bad.set(true); } warp }
    /// The corners of a cell of a mixed model, row of eight, with the kind of the cell and which of its sides have a node in the middle.
    pub fn cell(&self, e: usize) -> ([crate::geom::V3; 8], usize, u16) { let r = &self.conn[e * 20..e * 20 + 20]; let mut p = [[0.0; 3]; 8]; for i in 0..8 { let n = r[i] as usize; p[i] = [self.x[3 * n], self.x[3 * n + 1], self.x[3 * n + 2]]; } let k = crate::cells::kind(r); (p, k, crate::cells::curved(r)) }
    /// The table of a cell over the nodes it joins.
    pub fn cell_k(&self, e: usize, k: &mut [f64]) { self.cell_own(e, k); if let Some(t) = &self.ties { let mut r = [0u32; 20]; let n = crate::cells::nodes(&self.conn[20 * e..20 * e + 20], &mut r).0; if let Some(q) = t.turn(e, &r[..n]) { t.into(&q, n, 3, k); } } }
    fn cell_own(&self, e: usize, k: &mut [f64]) {
        let (p, kd, c) = self.cell(e); let m = self.mat(e);
        if m.wall && c == 0 && kd >= crate::cells::WEDGE {   // a cell of a thin wall: a wedge names its third corner twice, and what the two get goes to the one
            let mut xe = [0.0; 24]; for i in 0..8 { xe[3 * i..3 * i + 3].copy_from_slice(&p[i]); } if !(crate::element::wall_into(&xe, m, k)) { self.bad.set(true); } if kd == crate::cells::WEDGE { crate::cells::fold(k); } return;
        }
        let mut v = Vec::new(); if crate::cells::stiff(&p, kd, m.e, m.nu, c, crate::cells::own(kd, c), &mut v) == 0 { self.bad.set(true); } else { k[..v.len()].copy_from_slice(&v); }
    }
    /// The mass over nodes, with its rows in the given order of the nodes.
    pub fn mass_sym(&self, g: &Graph, order: Vec<u32>) -> MassSym {
        let turns: Option<Vec<u8>> = if self.kind == 2 { let mut t = vec![0u8; self.nn()]; for e in 0..self.ne() { if self.mat(e).t > 0.0 { for i in 0..4 { t[self.conn[e * 8 + i] as usize] = 1; } } } Some(t) } else { None };
        let mut m = MassSym::new(g, self.nd(), order, turns.as_deref()); let place = m.places(); let nen = self.nen(); let mut xe = [0.0; 24]; let mut mm = [0.0; 64];
        if self.kind == 3 { let mut r = [0u32; 20]; let mut t = Vec::new(); for e in 0..self.ne() { let n = self.elem_blocks(e, &mut r); let (p, k, c) = self.cell(e); crate::cells::masses(&p, k, c, &mut t); if let Some(ti) = &self.ties { let mut own = [0u32; 20]; let no = crate::cells::nodes(&self.conn[20 * e..20 * e + 20], &mut own).0; if let Some(q) = ti.turn(e, &own[..no]) { t.resize((n * n).max(no * no), 0.0); ti.into(&q, no, 1, &mut t); t.truncate(n * n); } } m.add(&r[..n], &t, self.mat(e).rho, 0.0, &[0.0; 3], &place); } return m; }
        for e in 0..self.ne() { self.elem_x(e, &mut xe); let (n, mt, mr, nz) = self.elem.mass(&xe[..3 * nen], self.mat(e), &mut mm); m.add(&self.conn[e * nen..e * nen + n], &mm[..n * n], mt, mr, &nz, &place); }
        m
    }
    /// K + shift M straight into the room of a sparse factor, the held unknowns left out. With a mass matrix and `shift` a function, the
    /// shift is asked for once the stiffness is in, from the sum of its free diagonal (of the elements and the parts with mass; of the parts without).
    /// `keep` gathers the element matrices, one half each. Returns the warp and the shift used.
    pub fn assemble_factor(&self, sc: &mut SparseChol, fix: &[u8], mass: Option<&MassSym>, shift: &dyn Fn(f64, f64) -> f64, mut keep: Option<&mut Vec<f64>>) -> (f64, f64) {
        let b = self.bd(); let of = sc.owners(); let mut k = vec![0.0f64; WIDE * WIDE]; let mut r = [0u32; 20]; let (mut warp, mut tk, mut light) = (0f64, 0.0, 0.0);
        sc.begin();
        for e in 0..self.ne() {
            let w = self.elem_compact(e, &mut k); if w > warp { warp = w; }
            let n = self.elem_blocks(e, &mut r); sc.add(&r[..n], &k, fix, &of);
            let ned = n * b; if mass.is_some() { for a in 0..ned { if fix[r[a / b] as usize * b + a % b] == 0 { tk += k[a * (ned + 1)]; } } }
            if let Some(v) = keep.as_mut() { for a in 0..ned { v.extend_from_slice(&k[a * ned + a..a * ned + ned]); } }
        }
        let mut whole = [0.0f64; PART * PART];
        for x in &self.ext {
            let p = self.ext_blocks(x); sc.add(&p, x.k.whole(&mut whole), fix, &of);
            for a in 0..p.len() * b { if fix[p[a / b] as usize * b + a % b] == 0 { if x.m.is_empty() { light += x.k.at(a, a); } else { tk += x.k.at(a, a); } } }
        }
        let mass = match mass { Some(m) => m, None => return (warp, 0.0) }; let sig = shift(tk, light); if sig == 0.0 { return (warp, sig); }
        let split = self.kind == 2; let place = sc.place.clone(); let later = |i: u32, j: u32| place[i as usize] >= place[j as usize];
        mass.each(|i, j, mt, mr| {
            // a block of the mass is symmetric, so it does not matter which of the two nodes gives the rows
            let mut m = [0.0f64; 36]; let mut t = [0.0f64; 9]; let mt = mt * sig;
            if let Some(r) = mr { t = [r[0], r[1], r[2], r[1], r[3], r[4], r[2], r[4], r[5]]; for v in t.iter_mut() { *v *= sig; } }
            if split {
                let (p, q) = if later(2 * i, 2 * j) { (2 * i, 2 * j) } else { (2 * j, 2 * i) }; let d = [mt, 0.0, 0.0, 0.0, mt, 0.0, 0.0, 0.0, mt]; if mt != 0.0 { sc.block(p, q, &d, 3, fix, &of); }
                if t.iter().any(|&v| v != 0.0) { let (p, q) = if later(2 * i + 1, 2 * j + 1) { (2 * i + 1, 2 * j + 1) } else { (2 * j + 1, 2 * i + 1) }; sc.block(p, q, &t, 3, fix, &of); }
            } else {
                for c in 0..3 { m[c * (b + 1)] = mt; } if b == 6 { for c in 0..3 { for h in 0..3 { m[(3 + c) * 6 + 3 + h] = t[c * 3 + h]; } } }
                let (p, q) = if later(i, j) { (i, j) } else { (j, i) }; sc.block(p, q, &m, b, fix, &of);
            }
        });
        for x in &self.ext { if !x.m.is_empty() { x.m.whole(&mut whole); for v in whole.iter_mut() { *v *= sig; } sc.add(&self.ext_blocks(x), &whole, fix, &of); } }
        (warp, sig)
    }
    /// K U of the parts that are not elements, added to f; with `only`, in the held unknowns alone.
    /// A part between nodes gives forces for how they move against each other (two of them, or the four to eight that carry a beam on thin walls). A stiff link is thousands of times stiffer than what
    /// it joins, and on a body that drifts on soft springs both its ends move far more than the link gives: the two large products would
    /// cancel and take the digits of the small force with them. So the movement of the first node comes off both, exactly, and goes in
    /// apart, against the sums of the table's columns for the two nodes, which are next to nothing.
    fn ext_forces(&self, u: &[f64], f: &mut [f64], only: Option<&[u8]>) {
        let nd = self.nd(); let mut ue: Vec<f64> = Vec::new(); let mut whole = [0.0f64; PART * PART];
        for x in &self.ext {
            if let Some(fx) = only { if x.nodes.iter().all(|&n| fx[n as usize * nd..n as usize * nd + nd].iter().all(|&v| v == 0)) { continue; } }
            let nx = x.nodes.len() * nd; let pair = x.nodes.len() >= 2; let mut c = [0.0f64; 3]; let k = x.k.whole(&mut whole);
            ue.clear(); for &n in &x.nodes { ue.extend_from_slice(&u[n as usize * nd..n as usize * nd + nd]); }
            if pair { for d in 0..3 { c[d] = ue[d]; ue[d] = 0.0; for q in 1..x.nodes.len() { ue[q * nd + d] -= c[d]; } } }
            for a in 0..nx {
                let qa = x.nodes[a / nd] as usize * nd + a % nd;
                if let Some(fx) = only { if fx[qa] == 0 { continue; } }
                let row = &k[a * nx..a * nx + nx]; let mut s = 0.0; for (k, v) in row.iter().zip(&ue) { s += k * v; }
                if pair { for d in 0..3 { let mut t = row[d]; for q in 1..x.nodes.len() { t += row[q * nd + d]; } s += t * c[d]; } }
                f[qa] += s;
            }
        }
    }
    /// Structure of the sparse factor, on whichever order needs less work: minimum degree, or nested dissection by coordinates.
    /// The second is given up as soon as it has come to the work of the first.
    pub fn sparse_symbolic(&self, g: &Graph) -> SparseChol {
        let (nn, nd) = (self.bn(), self.bd());
        let a = SparseChol::plan(g, nd, min_degree(nn, g));
        // a joined model: the two blocks of a node sit at the node's place
        let xs: std::borrow::Cow<'_, [f64]> = if self.kind == 2 { let mut v = Vec::with_capacity(2 * self.x.len()); for c in self.x.chunks(3) { v.extend_from_slice(c); v.extend_from_slice(c); } std::borrow::Cow::Owned(v) } else { std::borrow::Cow::Borrowed(&self.x[..]) };
        SparseChol::plan_under(g, nd, nested_dissection(nn, g, &xs), a.flops).unwrap_or(a)
    }
    pub fn numbering(&self, fix: &[u8]) -> Numbering { Numbering::best(self.nn(), self.nd(), self.nen(), &self.conn_all(), fix, &self.graph()) }

    /// Add shift * M to an element matrix (shells: no mass on the turn about the normal).
    fn add_mass(&self, el: &mut ElemOut, shift: f64) {
        let (nen, nd) = (self.nen(), self.nd()); let ned = nen * nd;
        for a in 0..nen { for b in 0..nen {
            let m = el.mm[a * nen + b] * shift;
            for c in 0..3 { el.k[(a * nd + c) * ned + b * nd + c] += m * el.mt; }
            if nd == 6 { for c in 0..3 { for d in 0..3 { el.k[(a * nd + 3 + c) * ned + b * nd + 3 + d] += m * el.mr * ((if c == d { 1.0 } else { 0.0 }) - el.nz[c] * el.nz[d]); } } }
        } }
    }
    /// Profile matrix for a numbering, with K + shift*M when shift is given. Returns (values, warp).
    pub fn assemble_skyline(&self, num: &Numbering, shift: Option<f64>, mut keep: Option<&mut Vec<f64>>) -> (Vec<f64>, f64) {
        let (nen, nd) = (self.nen(), self.nd()); let ned = nen * nd;
        let mut val = vec![0.0; num.size()]; let mut idx = vec![0i32; ned]; let mut warp = 0f64;
        for e in 0..self.ne() {
            let mut el = self.elem_k(e);
            if el.warp > warp { warp = el.warp; }
            if let Some(v) = keep.as_mut() { v.extend_from_slice(&el.k); }
            for a in 0..nen { for b in 0..nd { idx[a * nd + b] = num.eq[self.conn[e * nen + a] as usize * nd + b]; } }
            if let Some(s) = shift { if s != 0.0 { self.add_mass(&mut el, s); } }
            for a in 0..ned {
                let ia = idx[a]; if ia < 0 { continue; } let ia = ia as usize; let base = num.ptr[ia] - num.first[ia];
                for b in 0..ned { let ib = idx[b]; if ib >= 0 && (ib as usize) <= ia { val[base + ib as usize] += el.k[a * ned + b]; } }
            }
        }
        for x in &self.ext {
            let nx = x.nodes.len() * nd;
            for a in 0..nx {
                let ia = num.eq[x.nodes[a / nd] as usize * nd + a % nd]; if ia < 0 { continue; } let ia = ia as usize; let base = num.ptr[ia] - num.first[ia];
                for b in 0..nx {
                    let ib = num.eq[x.nodes[b / nd] as usize * nd + b % nd];
                    if ib >= 0 && (ib as usize) <= ia { val[base + ib as usize] += x.k.at(a, b) + if x.m.is_empty() { 0.0 } else { shift.unwrap_or(0.0) * x.m.at(a, b) }; }
                }
            }
        }
        (val, warp)
    }
    /// K (+ shift M) over the blocks with the held unknowns replaced by identity rows, upper triangle only, in another numbering of the
    /// blocks: `order[new] = old`, `place[old] = new`; `fix` goes by the new numbers. `keep` gathers the element matrices, one half each.
    pub fn assemble_sym(&self, g: &Graph, fix: &[u8], order: &[u32], place: &[u32], shift: Option<(&MassSym, f64)>, mut keep: Option<&mut Vec<f64>>) -> (SymBlocks<f64>, f64) {
        let mut k = vec![0.0f64; WIDE * WIDE]; let mut r = [0u32; 20]; let mut a = SymBlocks::from_graph(g, self.bn(), self.bd(), order, place); let mut warp = 0f64;
        for e in 0..self.ne() {
            let w = self.elem_compact(e, &mut k); if w > warp { warp = w; }
            let n = self.elem_blocks(e, &mut r); for v in r[..n].iter_mut() { *v = place[*v as usize]; }
            a.add(&r[..n], &k);
            if let Some(v) = keep.as_mut() { let ned = n * self.bd(); for a in 0..ned { v.extend_from_slice(&k[a * ned + a..a * ned + ned]); } }
        }
        let mut whole = [0.0f64; PART * PART];
        for x in &self.ext { let p: Vec<u32> = self.ext_blocks(x).iter().map(|&v| place[v as usize]).collect(); a.add(&p, x.k.whole(&mut whole)); }
        if let Some((m, s)) = shift {   // no part has mass here, and no model is joined: those are always factored in full
            let (nd, bb) = (self.nd(), self.nd() * self.nd());
            m.each(|i, j, mt, mr| {
                let (i, j) = (place[i as usize], place[j as usize]); let (i, j) = if i <= j { (i, j) } else { (j, i) }; let p = a.find(i as usize, j) * bb;
                for c in 0..3 { a.val[p + c * (nd + 1)] += s * mt; }
                if let Some(r) = mr { let t = [r[0], r[1], r[2], r[1], r[3], r[4], r[2], r[4], r[5]]; for c in 0..3 { for h in 0..3 { a.val[p + (3 + c) * 6 + 3 + h] += s * t[c * 3 + h]; } } }
            });
        }
        a.hold(fix);
        (a, warp)
    }
    /// Solids: conjugate gradients on K kept as one half, with multigrid as the preconditioner. Where multigrid does not fit
    /// the memory allowed, cannot be built or gets nowhere, Gauss-Seidel sweeps alone take over on the same matrix if
    /// `sweeps` allows; otherwise the answer is None, for the caller to turn to another solver.
    fn solve_mg(&self, g: Graph, fix: &[u8], f: &[f64], o: &Opts, sweeps: bool, progress: &mut dyn FnMut(i32, f64) -> bool) -> Result<Option<Mg>, Fail> {
        let nn = self.nn(); let nt = nn * 3;
        let ab = ((g.list.len() / 2 + nn) * 76 + nn * 8) as f64;
        let least = ab + (nn * 40) as f64 + (nt * 8 * 9) as f64;
        if least > o.mem { return Err(Fail::TooBig); }
        let levels = least + ab * MG_SHARE <= o.mem;
        if !levels && !sweeps { return Ok(None); }
        // the nodes through a thin wall are smoothed together: number them one after the other
        let (order, runs) = thin_runs(&g, &self.x);
        let mut place = vec![0u32; nn]; for (new, &old) in order.iter().enumerate() { place[old as usize] = new as u32; }
        let mut fx = vec![0u8; nt]; let mut fp = vec![0.0; nt]; let mut xp = vec![0.0; nt];
        for new in 0..nn { let old = order[new] as usize; for d in 0..3 { fx[new * 3 + d] = fix[old * 3 + d]; if fix[old * 3 + d] == 0 { fp[new * 3 + d] = f[old * 3 + d]; } xp[new * 3 + d] = self.x[old * 3 + d]; } }
        let (a, warp) = self.assemble_sym(&g, &fx, &order, &place, None, None);
        drop(g); drop(place);
        if !progress(2, 0.0) { return Err(Fail::Cancelled); }
        let runs = match Runs::new(&a, &runs) { Some(r) => r, None => return Err(Fail::Unstable) };
        let mut up = vec![0.0; nt]; let mut bytes = a.bytes() + (nt * 8 * 7) as f64; let mut its = 0;
        let built = if levels { Amg::build(&a, &xp, &fx, runs) } else { Err(runs) };
        drop(xp); drop(fx);
        let runs = match built {
            Ok(pre) => {
                bytes += pre.bytes;
                let mut cb = |it: usize, _rel: f64| progress(3, it as f64);
                let r = pcg(&a, &pre, &fp, &mut up, o.rtol, MG_STEPS, &mut cb);
                its = r.iterations;
                if r.ok { None } else if r.cancelled { return Err(Fail::Cancelled); } else { Some(pre.into_runs()) }
            }
            Err(runs) => Some(runs),
        };
        if let Some(runs) = runs {
            if !sweeps { return Ok(None); }
            bytes = bytes.max(a.bytes() + runs.bytes() + (nt * 8 * 9) as f64);
            let pre = RunSweep::new(&a, runs);
            let mut cb = |it: usize, _rel: f64| progress(3, (its + it) as f64);
            let r = pcg(&a, &pre, &fp, &mut up, o.rtol, 20 * nt + 1000, &mut cb);
            its += r.iterations;
            if !r.ok { return Err(if r.cancelled { Fail::Cancelled } else { Fail::IllCond }); }
        }
        crate::amg::trace("solved");
        // the forces that go with the answer: K U from the matrix in the free unknowns, from the elements in the held ones
        a.mul(&up, &mut fp); drop(a);
        let mut u = vec![0.0; nt]; let mut fi = vec![0.0; nt];
        for new in 0..nn { let old = order[new] as usize; for d in 0..3 { u[old * 3 + d] = up[new * 3 + d]; fi[old * 3 + d] = fp[new * 3 + d]; } }
        drop(up); drop(fp);
        self.internal_held(&u, fix, &mut fi);
        crate::amg::trace("forces");
        Ok(Some(Mg { u, fi, warp, its, bytes }))
    }

    /// The forces K U in the held unknowns only (the reactions before the loads are taken off): only the elements that touch one are worked out.
    pub fn internal_held(&self, u: &[f64], fix: &[u8], f: &mut [f64]) {
        let (nen, nd) = (self.nen(), self.nd()); let ned = nen * nd;
        let mut ue = vec![0.0; ned]; let mut idx = vec![0usize; ned]; let mut k = vec![0.0; ned * ned];
        for i in 0..u.len() { if fix[i] != 0 { f[i] = 0.0; } }
        if self.kind == 3 {
            let mut r = [0u32; 20];
            for e in 0..self.ne() {
                let ned = 3 * self.elem_blocks(e, &mut r); let (mut any, mut held) = (false, false); for a in 0..ned { idx[a] = r[a / 3] as usize * 3 + a % 3; ue[a] = u[idx[a]]; any |= ue[a] != 0.0; held |= fix[idx[a]] != 0; } if !any || !held { continue; }
                self.elem_compact(e, &mut k); for a in 0..ned { if fix[idx[a]] != 0 { let mut s = 0.0; for b in 0..ned { s += k[a * ned + b] * ue[b]; } f[idx[a]] += s; } }
            }
            self.ext_forces(u, f, Some(fix)); return;
        }
        for e in 0..self.ne() {
            let (mut any, mut heldhere) = (false, false);
            for a in 0..nen { for b in 0..nd { let q = self.conn[e * nen + a] as usize * nd + b; idx[a * nd + b] = q; ue[a * nd + b] = u[q]; if u[q] != 0.0 { any = true; } if fix[q] != 0 { heldhere = true; } } }
            if !any || !heldhere { continue; }
            self.elem_stiff(e, &mut k);
            for a in 0..ned { if fix[idx[a]] != 0 { let mut s = 0.0; for b in 0..ned { s += k[a * ned + b] * ue[b]; } f[idx[a]] += s; } }
        }
        self.ext_forces(u, f, Some(fix));
    }
    /// Forces in the nodes that go with nodal values U (K U), element by element.
    pub fn internal(&self, u: &[f64]) -> Vec<f64> { self.internal_with(u, None) }
    /// The same, with the element matrices kept from the assembly when there are any (the same numbers, not worked out twice).
    pub fn internal_with(&self, u: &[f64], kept: Option<&[f64]>) -> Vec<f64> {
        let (nen, nd) = (self.nen(), self.nd()); let ned = nen * nd;
        if self.kind == 3 { let mut f = vec![0.0; u.len()]; let mut k = vec![0.0f64; WIDE * WIDE]; let mut r = [0u32; 20]; for e in 0..self.ne() { let n = self.elem_blocks(e, &mut r); self.cell_k(e, &mut k); for a in 0..3 * n { let mut s = 0.0; for b in 0..3 * n { s += k[a * 3 * n + b] * u[r[b / 3] as usize * 3 + b % 3]; } f[r[a / 3] as usize * 3 + a % 3] += s; } } self.ext_forces(u, &mut f, None); return f; }
        let kept = match kept { Some(v) if v.len() == self.ne() * ned * ned => Some(v), _ => None };
        let mut f = vec![0.0; u.len()]; let mut ue = vec![0.0; ned]; let mut idx = vec![0usize; ned];
        for e in 0..self.ne() {
            let mut any = false;
            for a in 0..nen { for b in 0..nd { let q = self.conn[e * nen + a] as usize * nd + b; idx[a * nd + b] = q; ue[a * nd + b] = u[q]; if u[q] != 0.0 { any = true; } } }
            if !any { continue; }
            let fresh; let k: &[f64] = match kept { Some(v) => &v[e * ned * ned..(e + 1) * ned * ned], None => { fresh = self.elem_k(e).k; &fresh } };
            for a in 0..ned { let mut s = 0.0; for b in 0..ned { s += k[a * ned + b] * ue[b]; } f[idx[a]] += s; }
        }
        self.ext_forces(u, &mut f, None);
        f
    }
    /// K U by the short way of the element matrices, or from the halves kept from the assembly.
    fn internal_compact(&self, u: &[f64], kept: Option<&[f64]>) -> Vec<f64> {
        let b = self.bd(); let mut f = vec![0.0; u.len()]; let mut r = [0u32; 20]; let (mut idx, mut ue) = ([0usize; WIDE], [0.0f64; WIDE]); let mut k = vec![0.0f64; WIDE * WIDE]; let mut from = 0;
        for e in 0..self.ne() {
            let ned = self.elem_blocks(e, &mut r) * b; let at = from; from += ned * (ned + 1) / 2;
            for a in 0..ned { idx[a] = r[a / b] as usize * b + a % b; ue[a] = u[idx[a]]; }
            if ue[..ned].iter().all(|&v| v == 0.0) { continue; }
            let mut fe = [0.0f64; WIDE];
            match kept {
                Some(v) => { let v = &v[at..from]; let mut o = 0; for a in 0..ned { let row = &v[o..o + ned - a]; let ua = ue[a]; let mut s = row[0] * ua; for (h, &kv) in row.iter().enumerate().skip(1) { s += kv * ue[a + h]; fe[a + h] += kv * ua; } fe[a] += s; o += ned - a; } }
                None => { self.elem_compact(e, &mut k); for a in 0..ned { let row = &k[a * ned..a * ned + ned]; let mut s = 0.0; for h in 0..ned { s += row[h] * ue[h]; } fe[a] = s; } }
            }
            for a in 0..ned { f[idx[a]] += fe[a]; }
        }
        self.ext_forces(u, &mut f, None);
        f
    }
    /// The stresses at the corners of the cells of a mixed model, eight times six numbers a cell in the order of its row (see `cells::stresses`), and each cell's volume.
    pub fn corner_stress(&self, u: &[f64]) -> (Vec<f64>, Vec<f64>) {
        let mut out = vec![0.0; 48 * self.ne()]; let mut vol = vec![0.0; self.ne()]; let mut r = [0u32; 20]; let mut ue = [[0.0; 3]; 20];
        for e in 0..self.ne() {
            let n = crate::cells::nodes(&self.conn[20 * e..20 * e + 20], &mut r).0; for i in 0..n { let q = r[i] as usize; ue[i] = [u[3 * q], u[3 * q + 1], u[3 * q + 2]]; } let (p, k, c) = self.cell(e); let m = self.mat(e); vol[e] = crate::cells::volume(&p, k); let o = &mut out[48 * e..48 * e + 48];
            if m.wall && c == 0 && k >= crate::cells::WEDGE {
                let (mut xe, mut w) = ([0.0; 24], [0.0; 24]); let row = &self.conn[e * 20..e * 20 + 8]; for i in 0..8 { xe[3 * i..3 * i + 3].copy_from_slice(&p[i]); let q = row[i] as usize; w[3 * i..3 * i + 3].copy_from_slice(&u[3 * q..3 * q + 3]); }
                if let Some(l) = &m.lam { let f = crate::wall3s::lam_forces(&xe, &w, l); for i in 0..8 { o[6 * i..6 * i + 6].copy_from_slice(&f); } continue; }   // a layered wall gives its forces and moments, see lam_forces
                let s = crate::element::wall_faces(&xe, &w, m); for i in 0..8 { o[6 * i..6 * i + 6].copy_from_slice(&s[i / 4]); }
            } else { let s = crate::cells::stresses(&p, k, m.e, m.nu, c, crate::cells::own(k, c), &ue); for i in 0..8 { o[6 * i..6 * i + 6].copy_from_slice(&s[i]); } }
        }
        (out, vol)
    }
    /// The stresses at the corners' nodes of a mixed model (six numbers a node, not a number where no corner lies): the straight-line field that fits the cells round
    /// a node best, each by its volume, taken at the node. On the faces of thin walls the mean of the cells round it. Where materials meet, the mean of theirs.
    pub fn node_stress(&self, corner: &[f64], vol: &[f64]) -> Vec<f64> {
        use crate::{cells, geom::*}; let nn = self.nn(); let mut start = vec![0u32; nn + 1]; let each = |f: &mut dyn FnMut(usize, usize, usize)| for e in 0..self.ne() { let r = &self.conn[e * 20..e * 20 + 20]; for &s in cells::seats(cells::kind(r)) { f(r[s] as usize, e, s); } };
        each(&mut |n, _, _| start[n + 1] += 1); for i in 0..nn { start[i + 1] += start[i]; } let mut at = start.clone(); let mut list = vec![(0u32, 0u8); start[nn] as usize]; each(&mut |n, e, s| { list[at[n] as usize] = (e as u32, s as u8); at[n] += 1; });
        let mut out = vec![f64::NAN; 6 * nn]; let mut mats: Vec<u32> = Vec::new();
        for n in 0..nn {
            let l = &list[start[n] as usize..start[n + 1] as usize]; if l.is_empty() { continue; } let o = [self.x[3 * n], self.x[3 * n + 1], self.x[3 * n + 2]]; let of = |e: u32| if self.emat.is_empty() { 0 } else { self.emat[e as usize] };
            mats.clear(); for q in l { let m = of(q.0); if !mats.contains(&m) { mats.push(m); } } let mut sum = [0.0; 6]; let mut w = 0.0;
            for &m in &mats {
                let (mut v, mut c, mut mean) = (0.0, [0.0; 3], [0.0; 6]);
                if self.mats[m as usize].wall { for &(e, s) in l { if of(e) == m { let e = e as usize; v += vol[e]; for j in 0..6 { sum[j] += vol[e] * corner[48 * e + 6 * s as usize + j]; } } } w += v; continue; }
                let sample = |f: &mut dyn FnMut(f64, V3, &[f64])| for &(e, _) in l { if of(e) == m { let e = e as usize; for s in 0..8 { let q = self.conn[20 * e + s] as usize; f(vol[e] / 8.0, sub([self.x[3 * q], self.x[3 * q + 1], self.x[3 * q + 2]], o), &corner[48 * e + 6 * s..48 * e + 6 * s + 6]); } } };
                sample(&mut |a, p, t| { v += a; c = along(c, p, a); for j in 0..6 { mean[j] += a * t[j]; } }); c = mul(c, 1.0 / v); for q in mean.iter_mut() { *q /= v; }
                let mut mm = [0.0; 9]; let mut rh = [[0.0; 3]; 6]; sample(&mut |a, p, t| { let d = sub(p, c); for i in 0..3 { for j in 0..3 { mm[3 * i + j] += a * d[i] * d[j]; } } for j in 0..6 { rh[j] = along(rh[j], d, a * (t[j] - mean[j])); } });
                let tr = mm[0] + mm[4] + mm[8]; for i in 0..3 { mm[4 * i] += 1e-7 * tr; } if crate::dense::chol(&mut mm, 3) { for j in 0..6 { crate::dense::chol_solve(&mm, 3, &mut rh[j], 0, 1); mean[j] -= dot(rh[j], c); } }
                w += v; for j in 0..6 { sum[j] += v * mean[j]; }
            }
            for j in 0..6 { out[6 * n + j] = sum[j] / w; }
        }
        out
    }
    pub fn centres(&self, u: &[f64]) -> Vec<f64> {
        if self.kind == 3 { let (c, _) = self.corner_stress(u); let mut out = vec![0.0; 6 * self.ne()]; for e in 0..self.ne() { let l = crate::cells::seats(crate::cells::kind(&self.conn[e * 20..e * 20 + 20])); for &s in l { for j in 0..6 { out[6 * e + j] += c[48 * e + 6 * s + j] / l.len() as f64; } } } return out; }
        let (nen, nd) = (self.nen(), self.nd()); let mut out = vec![0.0; 6 * self.ne()]; let mut ue = vec![0.0; nen * nd]; let mut xe = [0.0; 24];
        for e in 0..self.ne() {
            self.elem_x(e, &mut xe);
            for a in 0..nen { for b in 0..nd { ue[a * nd + b] = u[self.conn[e * nen + a] as usize * nd + b]; } }
            let c = self.elem.centre(&xe[..3 * nen], &ue, self.mat(e));
            out[6 * e..6 * e + 6].copy_from_slice(&c);
        }
        out
    }

    /// The stresses on both faces of the cells of thin walls, twelve numbers an element (see `wall3s::wall_stress`); zero for the others.
    pub fn faces(&self, u: &[f64]) -> Vec<f64> {
        let (nen, nd) = (self.nen(), self.nd()); let mut out = vec![0.0; 12 * self.ne()]; let (mut ue, mut xe) = ([0.0; 24], [0.0; 24]);
        for e in 0..self.ne() {
            let m = self.mat(e); if !m.wall || m.lam.is_some() || (self.kind == 3 && crate::cells::kind(&self.conn[e * nen..e * nen + nen]) < crate::cells::WEDGE) { continue; }
            for a in 0..8 { let n = self.conn[e * nen + a] as usize; xe[3 * a..3 * a + 3].copy_from_slice(&self.x[3 * n..3 * n + 3]); ue[3 * a..3 * a + 3].copy_from_slice(&u[n * nd..n * nd + 3]); }
            let s = crate::wall3s::wall_stress(&xe, &ue, m.e, m.nu); out[12 * e..12 * e + 6].copy_from_slice(&s[0]); out[12 * e + 6..12 * e + 12].copy_from_slice(&s[1]);
        }
        out
    }

    /// Pick the solver: the profile solver for small models (the same numbers as the old app), a sparse factor in single
    /// precision under conjugate gradients for larger shells and solids of thin walls, multigrid under conjugate gradients for other larger solids.
    /// `method` forces one: 1 profile, 2 sparse, 3 conjugate gradients with block Jacobi, 4 mixed, 5 multigrid (solids).
    pub fn solve(&self, fix: &[u8], f: &[f64], o: &Opts, progress: &mut dyn FnMut(i32, f64) -> bool) -> Result<SolveOut, (Fail, i64, f64)> {
        match &self.ties { None => self.solve_free(fix, f, o, progress), Some(t) => { let (fx, g) = t.down(fix, f); let mut r = self.solve_free(&fx, &g, o, progress)?; t.up(&mut r.u); Ok(r) } }
    }
    fn solve_free(&self, fix: &[u8], f: &[f64], o: &Opts, progress: &mut dyn FnMut(i32, f64) -> bool) -> Result<SolveOut, (Fail, i64, f64)> {
        let (nn, nd) = (self.nn(), self.nd()); let nt = nn * nd;
        if nn == 0 || (self.ne() == 0 && self.ext.is_empty()) { return Err((Fail::Empty, -1, 0.0)); }
        let (mut held, mut loaded, mut any) = (0, false, false);
        for i in 0..nt { if f[i] != 0.0 { any = true; } if fix[i] != 0 { held += 1; } else if f[i] != 0.0 { loaded = true; } }
        // springs to the ground hold a model too: whether they hold it in every direction shows when it is factored
        if held == 0 && !self.ext.iter().any(|x| x.nodes.len() == 1 && x.k.some()) { return Err((Fail::NoSupport, -1, 0.0)); }
        if !loaded { return Err((if any { Fail::Held } else { Fail::NoLoad }, -1, 0.0)); }
        crate::amg::trace("solve");
        let g = self.graph();
        let gs = if self.kind == 2 { Some(self.block_graph()) } else { None }; let (bn, bd) = (self.bn(), self.bd());
        crate::amg::trace("graph");
        let num = Numbering::best(nn, nd, self.nen(), &self.conn_all(), fix, &g);
        crate::amg::trace("numbering");
        if o.cap > 0.0 && num.work > o.cap { return Err((Fail::TooBig, num.n as i64, num.work)); }
        let mut method = o.method; let mut auto5 = false; let mut g = g; let small = if self.kind == 3 { 2 } else { 1 };   // the profile solver takes whole rows of eight nodes, which a mixed model has not
        if method == 5 && nd != 3 { method = 0; }   // multigrid is for solids; anything else gets the automatic choice
        // beams, rods, springs and links make the matrix far stiffer in places: such a model is always factored, never iterated
        if !self.ext.is_empty() && method != 1 && method != 2 { method = if num.work <= PROFILE_WORK { small } else { 2 }; }
        if method == 1 { method = small; }
        let half = |g: &Graph| ((g.list.len() / 2 + bn) * bd * bd * 8) as f64;   // memory of the matrix, kept as one half
        let mut symb = None;
        if method == 0 {
            // bricks of thin walls fill little of the space between them, as plates do: a sparse factor stays small, while multigrid, made for
            // blocks, takes many times longer on them
            let block = nd == 3 && !self.mats.iter().any(|m| m.wall);
            method = if self.kind == 3 && block { let sc: SparseChol = self.sparse_symbolic(&g); if sc.flops < MIXED_WORK && sc.bytes() < MIXED_MEM { 2 } else { auto5 = num.work <= CAP; 5 } } else if block && num.size() > SOLID_PROFILE { auto5 = num.work <= CAP; 5 } else if num.work <= PROFILE_WORK { small } else if num.work <= CAP { 2 } else if block { 5 } else { 4 };
            if method == 4 {
                // a shell model whose sparse factor would not fit a phone comfortably goes to the iterative solver instead
                // big shell models: the sparse factor kept in single precision (half the memory) preconditions conjugate gradients,
                // which take it back to full precision in a few steps; if even that does not fit a phone comfortably, block Jacobi instead
                let gb = gs.as_ref().unwrap_or(&g);
                let sc = self.sparse_symbolic(gb); let ab = half(gb);
                let s32: SparseChol<f32> = sc.restore();
                method = if s32.bytes() + ab + (nt * 8 * 5) as f64 <= SOFT_MEM.min(o.mem) { symb = Some(s32); 4 } else { 3 };
            }
        }
        let mut u; let warp; let mut its = 0; let bytes; let mut fi5: Option<Vec<f64>> = None;
        // the profile solver keeps whole matrices, the others one half of each
        let room = |method: i32| { let k = if method == 1 { self.ne() * (self.nen() * nd) * (self.nen() * nd) } else if self.kind == 3 { let mut r = [0u32; 20]; (0..self.ne()).map(|e| { let n = 3 * self.elem_blocks(e, &mut r); n * (n + 1) / 2 }).sum() } else { self.ne() * 300 }; if method != 5 && k * 8 <= KEEP_MEM { Some(Vec::with_capacity(k)) } else { None } };
        let mut kept: Option<Vec<f64>> = room(method);
        let mut mg = None;
        // the factor of a model with parts is kept for a step of refinement: stiff links beside soft springs cost a direct solve digits
        let (mut sky, mut sp): (Option<Vec<f64>>, Option<SparseChol>) = (None, None);
        if method == 5 {
            progress(1, 0.0);
            // chosen automatically for a model the profile solver can also do, it hands over to that solver if it gets nowhere
            let gg = if auto5 { Graph { ptr: g.ptr.clone(), list: g.list.clone() } } else { std::mem::replace(&mut g, Graph { ptr: Vec::new(), list: Vec::new() }) };
            mg = match self.solve_mg(gg, fix, f, o, !auto5, progress) { Ok(m) => m, Err(e) => return Err(if e == Fail::TooBig { (e, num.n as i64, num.work) } else { (e, -1, 0.0) }) };
            if mg.is_none() { method = if num.work <= PROFILE_WORK { small } else { 2 }; kept = room(method); }
        }
        if let Some(m) = mg {
            u = m.u; warp = m.warp; its = m.its; bytes = m.bytes; fi5 = Some(m.fi);
        } else if method == 1 {
            u = vec![0.0; nt];
            bytes = num.size() as f64 * 8.0;
            if bytes > o.mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
            progress(1, 0.0);
            let (mut val, w) = self.assemble_skyline(&num, None, kept.as_mut()); warp = w;
            if !progress(2, 0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
            if let Err(bad) = Skyline::factor(&mut val, &num) { return Err((Fail::Unstable, eq_node(&num.eq, bad, nd), 0.0)); }
            let mut x = vec![0.0; num.n];
            for i in 0..nt { if num.eq[i] >= 0 { x[num.eq[i] as usize] = f[i]; } }
            Skyline::backsolve(&val, &num, &mut x);
            for i in 0..nt { if num.eq[i] >= 0 { u[i] = x[num.eq[i] as usize]; } }
            if !self.ext.is_empty() { sky = Some(val); }
        } else {
            let mut ff = f.to_vec(); for i in 0..nt { if fix[i] != 0 { ff[i] = 0.0; } }
            progress(1, 0.0);
            let gb = gs.unwrap_or(g); let per = (bn / nn.max(1)).max(1) as i64; let mut cb = |done: f64| progress(2, done);
            let failed = |e: i64| if e == -2 { (Fail::Cancelled, -1, 0.0) } else { (Fail::Unstable, e / per, 0.0) };
            if method == 2 {
                let mut sc: SparseChol = self.sparse_symbolic(&gb); drop(gb);
                bytes = sc.bytes(); if bytes > o.mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
                warp = self.assemble_factor(&mut sc, fix, None, &|_, _| 0.0, kept.as_mut()).0;
                if self.bad.get() { return Err((Fail::Unstable, -1, 0.0)); }
                if !cb(0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
                sc.factor_own(fix, &mut cb).map_err(failed)?;
                u = ff; sc.solve(&mut u);
                if !self.ext.is_empty() { sp = Some(sc); }
            } else {
                // conjugate gradients on one half of the matrix: under a sparse factor in single precision, in the factor's order, or under block Jacobi
                let mut sc: Option<SparseChol<f32>> = if method == 4 { Some(match symb.take() { Some(sc) => sc, None => self.sparse_symbolic(&gb).restore() }) } else { None };
                let (order, place) = match &sc { Some(sc) => (sc.perm.clone(), sc.place.clone()), None => { let v: Vec<u32> = (0..bn as u32).collect(); (v.clone(), v) } };
                let est = half(&gb) + (nt * 8 * 6) as f64 + sc.as_ref().map_or((bn * bd * bd * 4) as f64, |s| s.bytes());
                if est > o.mem { return Err((Fail::TooBig, num.n as i64, num.work)); }
                bytes = est;
                let turned = |v: &[u8]| -> Vec<u8> { order.iter().flat_map(|&n| v[n as usize * bd..n as usize * bd + bd].iter().copied()).collect() };
                let (a, w) = self.assemble_sym(&gb, &turned(fix), &order, &place, None, kept.as_mut()); warp = w; drop(gb); drop(place);
                let b: Vec<f64> = order.iter().flat_map(|&n| ff[n as usize * bd..n as usize * bd + bd].iter().copied()).collect(); drop(ff); let mut x = vec![0.0; nt];
                let r = if let Some(sc) = sc.as_mut() {
                    if !cb(0.0) { return Err((Fail::Cancelled, -1, 0.0)); }
                    sc.factor_sym(&a, &mut cb).map_err(failed)?;
                    pcg(&a, &*sc, &b, &mut x, o.rtol, 200, &mut |it, _| progress(3, it as f64))
                } else {
                    let pre = match BlockJacobi::new(&a) { Some(p) => p, None => return Err((Fail::Unstable, -1, 0.0)) };
                    pcg(&a, &pre, &b, &mut x, o.rtol, 20 * nt + 1000, &mut |it, _| progress(3, it as f64))
                };
                its = r.iterations;
                if !r.ok { return Err((if r.cancelled { Fail::Cancelled } else { Fail::IllCond }, -1, r.rel)); }
                u = vec![0.0; nt]; for (k, &n) in order.iter().enumerate() { let n = n as usize; u[n * bd..n * bd + bd].copy_from_slice(&x[k * bd..k * bd + bd]); }
            }
        }
        for i in 0..nt { if !u[i].is_finite() { return Err((Fail::IllCond, -1, 0.0)); } }
        let forces = |u: &[f64]| if method == 1 { self.internal_with(u, kept.as_deref()) } else { self.internal_compact(u, kept.as_deref()) };
        let mut fi = match fi5 { Some(v) => v, None => forces(&u) };
        let ndu = self.nd();
        let measure = |fi: &[f64], u: &[f64], r: &mut [f64]| -> (f64, f64) {
            let (mut res, mut scale) = (0f64, 0f64);
            for i in 0..nt {
                if fix[i] != 0 { r[i] = fi[i] - f[i]; if r[i].abs() > scale { scale = r[i].abs(); } }
                else { let d = (fi[i] - f[i]).abs(); if d > res { res = d; } if f[i].abs() > scale { scale = f[i].abs(); } }
            }
            // a spring to the ground is a support too: what it carries sets the scale as the pull of a held unknown does. One support may
            // be shared by many springs, as the water under a column by the wall round it, so what counts along an axis is all they carry
            let mut carried = [0.0f64; 3];
            for x in &self.ext {
                if x.nodes.len() != 1 || x.k.is_empty() { continue; }
                let q = x.nodes[0] as usize * ndu;
                for a in 0..ndu { let mut s = 0.0; for b in 0..ndu { s += x.k.at(a, b) * u[q + b]; } if a < 3 { carried[a] += s.abs(); } else if s.abs() > scale { scale = s.abs(); } }
            }
            for v in carried { if v > scale { scale = v; } }
            (res, if scale > 0.0 { res / scale } else { 0.0 })
        };
        let mut r = vec![0.0; nt];
        let (mut left, mut residual) = measure(&fi, &u, &mut r);
        // up to two steps of refinement with the factor at hand, kept only where they bring down what is left out of balance
        for _ in 0..2 {
            if residual <= 1e-8 || (sky.is_none() && sp.is_none()) { break; }
            let mut d = vec![0.0; nt]; for i in 0..nt { if fix[i] == 0 { d[i] = f[i] - fi[i]; } }
            let mut u2 = u.clone();
            if let Some(val) = &sky {
                let mut x = vec![0.0; num.n];
                for i in 0..nt { if num.eq[i] >= 0 { x[num.eq[i] as usize] = d[i]; } }
                Skyline::backsolve(val, &num, &mut x);
                for i in 0..nt { if num.eq[i] >= 0 { u2[i] += x[num.eq[i] as usize]; } }
            } else if let Some(sc) = sp.as_mut() {
                sc.solve(&mut d); for i in 0..nt { if fix[i] == 0 { u2[i] += d[i]; } }
            }
            if u2.iter().any(|v| !v.is_finite()) { break; }
            let fi2 = forces(&u2); let mut r2 = vec![0.0; nt];
            let (left2, res2) = measure(&fi2, &u2, &mut r2);
            if left2 >= left { break; }
            u = u2; fi = fi2; r = r2; left = left2; residual = res2;
        }
        drop(kept); drop(sky); drop(sp); drop(fi);
        if residual > 1e-5 { return Err((Fail::IllCond, -1, residual)); }
        Ok(SolveOut { u, r, residual, n: num.n, work: num.work, size: num.size() as f64, warp, method, iterations: its, bytes })
    }

    /* ---------- vibration modes: subspace iteration on K + shift M ---------- */
    pub fn modes_begin(&mut self, fix: &[u8], want: usize, o: &Opts, tol: f64, max_it: usize) -> Result<(), (Fail, i64, f64)> {
        let tied = self.ties.as_ref().map(|t| t.down(fix, &vec![0.0; fix.len()]).0); let fix = tied.as_deref().unwrap_or(fix);
        let (nn, nd, nen) = (self.nn(), self.nd(), self.nen()); let ned = nd * nen; let nt = nn * nd;
        if nn == 0 || (self.ne() == 0 && self.ext.is_empty()) { return Err((Fail::Empty, -1, 0.0)); }
        let g = self.graph();
        let num = Numbering::best(nn, nd, nen, &self.conn_all(), fix, &g); let n = num.n;
        if n == 0 { return Err((Fail::Empty, -1, 0.0)); }
        if o.cap > 0.0 && num.work > o.cap { return Err((Fail::TooBig, n as i64, num.work)); }
        let mut method = o.method; if method == 0 || method == 3 { method = if num.work <= PROFILE_WORK && self.kind != 3 { 1 } else { 2 }; }
        if self.kind == 3 { method = 2; }
        // the sparse factor first, for its order: the mass is kept in the same one
        let mut sc: Option<SparseChol> = None;
        if method != 1 { let gs = if self.kind == 2 { Some(self.block_graph()) } else { None }; let f = self.sparse_symbolic(gs.as_ref().unwrap_or(&g)); if f.bytes() > o.mem { return Err((Fail::TooBig, n as i64, num.work)); } sc = Some(f); }
        else if num.size() as f64 * 8.0 > o.mem { return Err((Fail::TooBig, n as i64, num.work)); }
        let order: Vec<u32> = match &sc { Some(f) if self.kind == 2 => f.perm.iter().filter(|&&v| v % 2 == 0).map(|&v| v / 2).collect(), Some(f) => f.perm.clone(), None => (0..nn as u32).collect() };
        let mass = self.mass_sym(&g, order); drop(g);
        // the mass on the diagonal of the free unknowns, and how many carry any: there are no more modes than those, and no more trial shapes may be used
        let mut dm = mass.diagonal(); for x in &self.ext { if x.m.is_empty() { continue; } let nx = x.nodes.len() * nd; for a in 0..nx { dm[x.nodes[a / nd] as usize * nd + a % nd] += x.m.at(a, a); } }
        let (mut tm, mut nm) = (0.0, 0); for i in 0..nt { if fix[i] == 0 { tm += dm[i]; if dm[i] > 0.0 { nm += 1; } } } drop(dm);
        if !(tm > 0.0) || nm == 0 { return Err((Fail::IllCond, -1, 0.0)); }
        // parts without mass (springs, stiff links) stay out of the sum that sets the shift: a link is thousands of times stiffer
        // than what it joins and would lift the shift far above the first modes. They count only when nothing else has stiffness.
        let first = |tk: f64, light: f64| 1e-7 * (if tk > 0.0 { tk } else { light }) / tm;
        let mut total = mass.total(); for x in &self.ext { total += x.mass(nd); }
        // A body that nothing but springs to the ground hold sways as a whole first, close to the square root of the springs over all the
        // mass. That is known before any round, so where it lies far below the first shift the rounds start at a hundred times that value,
        // the place they would move to anyway (see `modes_round`), and the costly factors on the way there are saved.
        // A held node that nothing is joined to, such as the anchor a mooring is drawn to, holds nothing.
        let mut sway = 0.0;
        let mut on = vec![false; nn]; for &n in self.conn_all().iter().take(self.conn.len()) { on[n as usize] = true; } for x in &self.ext { if x.nodes.len() >= 2 { for &n in &x.nodes { on[n as usize] = true; } } }
        if (0..nt).all(|i| i % nd > 2 || fix[i] == 0 || !on[i / nd]) {
            let mut g = [0.0f64; 3];
            for x in &self.ext { if x.nodes.len() == 1 && !x.k.is_empty() { for d in 0..3 { if fix[x.nodes[0] as usize * nd + d] == 0 { g[d] += x.k.at(d, d); } } } }
            for v in g { if v > 0.0 && (sway == 0.0 || v / total < sway) { sway = v / total; } }
        }
        let near = |sig: f64| if sway > 1e-5 * sig && sway < 1e-2 * sig { 100.0 * sway } else { sig };
        let (fac, sig) = match sc {
            None => {
                let (mut tk, mut light) = (0.0, 0.0);
                for e in 0..self.ne() { let el = self.elem_k(e); for a in 0..nen { for c in 0..nd { if fix[self.conn[e * nen + a] as usize * nd + c] == 0 { tk += el.k[(a * nd + c) * (ned + 1)]; } } } }
                for x in &self.ext { let nx = x.nodes.len() * nd; for a in 0..nx { if fix[x.nodes[a / nd] as usize * nd + a % nd] == 0 { if x.m.is_empty() { light += x.k.at(a, a); } else { tk += x.k.at(a, a); } } } }
                let high = first(tk, light); let mut sig = near(high); let (mut val, _) = self.assemble_skyline(&num, Some(sig), None);
                let mut ok = Skyline::factor(&mut val, &num).is_ok();
                if !ok && sig < high { sig = high; drop(val); val = self.assemble_skyline(&num, Some(sig), None).0; ok = Skyline::factor(&mut val, &num).is_ok(); }
                if !ok { return Err((Fail::IllCond, -1, 0.0)); }
                (Factored::Sky(Numbering { eq: num.eq.clone(), n: num.n, first: num.first.clone(), ptr: num.ptr.clone(), work: num.work }, val), sig)
            }
            Some(mut f) => {
                let (_, mut sig) = self.assemble_factor(&mut f, fix, Some(&mass), &|tk, light| near(first(tk, light)), None);
                let mut ok = f.factor_own(fix, &mut |_| true).is_ok();
                if !ok && sway > 0.0 { sig = self.assemble_factor(&mut f, fix, Some(&mass), &first, None).1; ok = f.factor_own(fix, &mut |_| true).is_ok(); }
                if !ok { return Err((Fail::IllCond, -1, 0.0)); }
                (Factored::Sparse(f), sig)
            }
        };
        // where every unknown sits in the trial shapes
        let (row, nr): (Vec<i32>, usize) = match &fac {
            Factored::Sky(..) => (num.eq.clone(), n),
            Factored::Sparse(sc) => {
                let mut row = vec![-1i32; nt];
                let bd = self.bd();   // the factor's own blocks: nodes, or the split nodes of a joined model
                for (k, &v) in sc.perm.iter().enumerate() { for d in 0..bd { if num.eq[v as usize * bd + d] >= 0 { row[v as usize * bd + d] = (k * bd + d) as i32; } } }
                (row, nt)
            }
        };
        // Trial shapes beyond the wanted ones carry off what lies just above them. Eight at least, as many again for up to 14 modes,
        // and 14 for more: a longer list then takes a few more rounds, each of them lighter, in the same time on a good deal less memory.
        let want = want.min(n).min(nm); let q = n.min(nm).min(want + want.clamp(8, 14));
        // the same starting shapes as ever: shape 0 all ones, the others from the fixed random sequence, in equation order
        let mut of_eq = vec![0usize; n]; for i in 0..nt { if num.eq[i] >= 0 { of_eq[num.eq[i] as usize] = row[i] as usize; } }
        let mut y = vec![0.0; nr * q]; let mut lcg = Lcg::new(12345);
        for c in 0..q { for i in 0..n { y[of_eq[i] * q + c] = lcg.next(); } }
        for i in 0..n { y[of_eq[i] * q] = 1.0; }
        drop(of_eq);
        let mut st = ModesState { fac, row, nr, n, work: num.work, mass, total, sig, want, q, y, z: vec![0.0; nr * q],
            mu: Vec::new(), last: None, it: 0, conv: false, tol, max_it, nt, fix: fix.to_vec(), moved: 0, moved_at: 0 };
        let mut z = std::mem::take(&mut st.z); self.mul_m(&st, &st.y, &mut z); st.z = z;
        self.modes = Some(st);
        Ok(())
    }
    /// y = M x for all the trial shapes at once (rows of q).
    fn mul_m(&self, st: &ModesState, x: &[f64], y: &mut [f64]) {
        let (nd, q) = (self.nd(), st.q); st.mass.mul_many(x, y, q, &st.row); let mut used = 0usize;
        // the parts that are not elements: their own mass tables, straight on the rows of their unknowns
        for p in &self.ext {
            if p.m.is_empty() { continue; }
            let nx = p.nodes.len() * nd;
            for a in 0..nx {
                let ia = st.row[p.nodes[a / nd] as usize * nd + a % nd]; if ia < 0 { continue; }
                for b in 0..nx {
                    let m = p.m.at(a, b); if m == 0.0 { continue; }
                    let ib = st.row[p.nodes[b / nd] as usize * nd + b % nd]; if ib < 0 { continue; }
                    let (ya, xb) = (&mut y[ia as usize * q..ia as usize * q + q], &x[ib as usize * q..ib as usize * q + q]);
                    for k in 0..q { ya[k] += m * xb[k]; } used += 1;
                }
            }
        }
        ops((2 * q * used) as f64);
    }
    /// One round. Ok(true) when settled or out of rounds; Err on breakdown.
    /// On entry y holds the trial shapes X and z holds M X. The round solves (K + shift M) Y = M X for all shapes in one pass,
    /// takes the small problem in the space of Y, and leaves the turned shapes in y and M times them in z (from M Y, turned
    /// the same way, so the mass is applied once a round). M Y takes the place of M X as soon as that has been used, so a round
    /// needs these two arrays and no third.
    pub fn modes_round(&mut self) -> Result<bool, Fail> {
        let mut st = self.modes.take().ok_or(Fail::Empty)?;
        let (nr, q) = (st.nr, st.q);
        let sprung = self.ext.iter().any(|x| x.nodes.len() == 1 && x.k.some());   // a body on springs to the ground
        let mut y = std::mem::take(&mut st.y); let mut z = std::mem::take(&mut st.z);
        let busy = span(); ops((8 * nr * q * q + 3 * q * q * q) as f64);   // the two small matrices, the turned shapes and the small problem; the solves and the mass count themselves
        y.copy_from_slice(&z);
        match &st.fac { Factored::Sky(num, val) => Skyline::backsolve_many(val, num, &mut y, q), Factored::Sparse(sc) => sc.solve_many(&mut y, q) }
        let mut kr = vec![0.0; q * q]; let mut mr = vec![0.0; q * q];
        // Y' M X, then Y' M Y, a few rows at a time so that they stay close to the processor (the loop takes the products off, hence the sign)
        let slices = |t: &mut [f64], y: &[f64], z: &[f64]| for r in (0..nr).step_by(SLICE) {
            let m = SLICE.min(nr - r); let at = r * q..(r + m) * q; sub_atx_many(t, &y[at.clone()], m, q, &z[at], q);
        };
        slices(&mut kr, &y, &z); self.mul_m(&st, &y, &mut z); slices(&mut mr, &y, &z);
        for i in 0..q { for j in i..q { let (a, b) = (-kr[i * q + j], -mr[i * q + j]); kr[i * q + j] = a; kr[j * q + i] = a; mr[i * q + j] = b; mr[j * q + i] = b; } }
        // The small problem in the space of Y, kr c = mu mr c, is taken by way of kr, the side that is always firmly positive:
        // kr = L L', then the modes of L^-1 mr L'^-1, whose values are 1 / mu. A heavy mass among light parts makes the shapes
        // nearly alike as the mass sees them (mr close to singular), while as the stiffness sees them they stay apart.
        if !chol(&mut kr, q) { st.y = y; st.z = z; self.modes = Some(st); return Err(Fail::IllCond); }
        let mut c = vec![0.0; q * q];
        for j in 0..q { for i in 0..q { let mut s = mr[i * q + j]; for k in 0..i { s -= kr[i * q + k] * c[k * q + j]; } c[i * q + j] = s / kr[i * q + i]; } }
        for i in 0..q { for j in 0..q { let mut s = c[i * q + j]; for k in 0..j { s -= kr[j * q + k] * c[i * q + k]; } c[i * q + j] = s / kr[j * q + j]; } }
        for i in 0..q { for j in i + 1..q { let v = (c[i * q + j] + c[j * q + i]) / 2.0; c[i * q + j] = v; c[j * q + i] = v; } }
        let (wv, v) = jacobi(&mut c, q, 1e-28, 60);
        let mut ord: Vec<usize> = (0..q).collect();
        ord.sort_by(|&p, &r| wv[r].partial_cmp(&wv[p]).unwrap_or(std::cmp::Ordering::Equal));   // the largest 1 / mu first: the lowest mode
        let top = wv[ord[0]];
        if !(top > 0.0) { st.y = y; st.z = z; self.modes = Some(st); return Err(Fail::IllCond); }
        // a shape with next to no mass in it has no mode of its own: it is kept as it is and sorted last
        let live = |t: f64| t > 1e-14 * top;
        let mut qm = vec![0.0; q * q];
        for j in 0..q {
            let src = ord[j];
            for i in (0..q).rev() { let mut s = v[i * q + src]; for k in i + 1..q { s -= kr[k * q + i] * qm[k * q + j]; } qm[i * q + j] = s / kr[i * q + i]; }
            if live(wv[src]) { let f = 1.0 / wv[src].sqrt(); for i in 0..q { qm[i * q + j] *= f; } }   // unit modal mass
        }
        // turn the shapes and M times them in place, a few rows at a time: y = Y Q, z = (M Y) Q
        for v in qm.iter_mut() { *v = -*v; }
        let mut t = vec![0.0; SLICE * q];
        for r in (0..nr).step_by(SLICE) {
            let m = SLICE.min(nr - r); let at = r * q..(r + m) * q; let t = &mut t[..m * q];
            for a in [&mut y, &mut z] { t.fill(0.0); sub_ax_many(t, &a[at.clone()], m, q, &qm, q); a[at.clone()].copy_from_slice(t); }
        }
        st.y = y; st.z = z; drop(busy);
        st.mu = ord.iter().map(|&o| if live(wv[o]) { 1.0 / wv[o] } else { 1e300 }).collect(); st.it += 1;
        if let Some(last) = &st.last {
            let mut worst = 0f64;
            for j in 0..st.want { worst = worst.max((st.mu[j] - last[j]).abs() / st.mu[j].abs().max(st.sig)); }
            if worst < st.tol { st.conv = true; }
        }
        st.last = Some(st.mu.clone());
        // The first shift is set from the stiffest parts, so that a body nothing holds can still be factored. Where the model
        // has parts far stiffer than the way it sways as a whole, such as thin solid cells in a tall tower, that shift lies far
        // above the wanted modes: seen through it they all look alike and the rounds hardly move. Once two rounds have shown
        // that, the shift moves down to the wanted modes as they are known by then, and the rounds go on from the shapes found
        // so far. The first guess of the modes is rough, so the shift may move a second time, and no more.
        // On a body on springs to the ground it also moves when the lowest mode is tiny beside the shift without being a free
        // movement of the whole body: seen from so high a shift, such a mode is hard to tell from one.
        if !st.conv && st.moved < 2 && st.it >= st.moved_at + 2 && st.it < st.max_it {
            let top = st.mu[st.want - 1] - st.sig; let low = st.mu[0] - st.sig;
            let far = top < (if st.moved == 0 { 0.05 } else { 0.3 }) * st.sig; let faint = sprung && low > 1e-5 * st.sig && low < 1e-2 * st.sig;
            if top > 1e-5 * st.sig && (far || faint) {
                // a faint lowest mode, as of a body on soft springs, sets the new shift: a hundred times its own value at most
                let to = if faint { top.min(100.0 * low) } else { top };
                if to < 0.5 * st.sig {   // a smaller step would not be worth a new factor
                    st.moved += 1; st.moved_at = st.it; let old = st.sig;
                    if !self.refactor(&mut st, to) && !self.refactor(&mut st, old) { self.modes = Some(st); return Err(Fail::IllCond); }
                    st.last = None;
                }
            }
        }
        let done = st.conv || st.it >= st.max_it;
        self.modes = Some(st);
        Ok(done)
    }
    /// Factor K + sig M anew for the rounds, in the factor's own kind and order. False when it cannot be factored.
    fn refactor(&self, st: &mut ModesState, sig: f64) -> bool {
        let ok = match &mut st.fac {
            Factored::Sky(num, val) => { *val = Vec::new(); let (v, _) = self.assemble_skyline(num, Some(sig), None); *val = v; Skyline::factor(val, num).is_ok() }   // the old factor goes first, so the two are never held together
            Factored::Sparse(sc) => {
                self.assemble_factor(sc, &st.fix, Some(&st.mass), &|_, _| sig, None);
                sc.factor_own(&st.fix, &mut |_| true).is_ok()
            }
        };
        if ok { st.sig = sig; }
        ok
    }
}

pub fn eq_node(eq: &[i32], q: usize, nd: usize) -> i64 { for (i, &e) in eq.iter().enumerate() { if e == q as i32 { return (i / nd) as i64; } } -1 }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::element::Mat;

    fn spring(k: f64, d: [f64; 3]) -> Vec<f64> {
        let mut m = vec![0.0; 36];
        for i in 0..3 { for j in 0..3 { let v = k * d[i] * d[j]; m[i * 6 + j] = v; m[(3 + i) * 6 + 3 + j] = v; m[i * 6 + 3 + j] = -v; m[(3 + i) * 6 + j] = -v; } }
        m
    }
    /// Two springs in a row, with nothing else in the model: the pull moves the middle by F / k1 and the end by F / k1 + F / k2,
    /// and the held end answers with -F. The same by the profile solver and by the sparse factor.
    #[test]
    fn springs_in_a_row() {
        let (k1, k2, f0) = (2000.0, 500.0, 30.0);
        for method in [1, 2] {
            let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 2.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0, lam: None, wall: false }], 0.0);
            m.part(vec![0, 1], &spring(k1, [1.0, 0.0, 0.0]), &[]);
            m.part(vec![1, 2], &spring(k2, [1.0, 0.0, 0.0]), &[]);
            let fix: Vec<u8> = vec![1, 1, 1, 0, 1, 1, 0, 1, 1]; let mut f = vec![0.0; 9]; f[6] = f0;
            let o = Opts { cap: 0.0, method, mem: 1e9, rtol: 1e-10 };
            let r = m.solve(&fix, &f, &o, &mut |_, _| true).ok().expect("solves");
            assert_eq!(r.method, method);
            assert!((r.u[3] - f0 / k1).abs() < 1e-12 && (r.u[6] - f0 / k1 - f0 / k2).abs() < 1e-12, "{:?}", r.u);
            assert!((r.r[0] + f0).abs() < 1e-9, "{:?}", r.r);
        }
    }
    /// Springs to the ground hold a model with nothing else held: two nodes joined by a spring, each on its own spring to the ground.
    #[test]
    fn held_by_ground_springs() {
        let (kg, kj, f0) = (1000.0, 4000.0, 60.0);
        for method in [1, 2] {
            let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0, lam: None, wall: false }], 0.0);
            m.part(vec![0, 1], &spring(kj, [1.0, 0.0, 0.0]), &[]);
            let ground = vec![kg, 0.0, 0.0, 0.0, kg, 0.0, 0.0, 0.0, kg];
            m.part(vec![0], &ground, &[]); m.part(vec![1], &ground, &[]);
            let fix = vec![0u8; 6]; let f = vec![0.0, 0.0, 0.0, f0, 0.0, 0.0];
            let r = m.solve(&fix, &f, &Opts { cap: 0.0, method, mem: 1e9, rtol: 1e-10 }, &mut |_, _| true).ok().expect("solves");
            // the load splits between the near ground spring and the way through the joining spring and the far one
            let far = 1.0 / (1.0 / kj + 1.0 / kg); let u1 = f0 / (kg + far); let u0 = u1 * far / kg;
            assert!((r.u[3] - u1).abs() < 1e-12 && (r.u[0] - u0).abs() < 1e-12, "{:?}", r.u);
        }
        let m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0, lam: None, wall: false }], 0.0);
        assert!(matches!(m.solve(&[0u8; 6], &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0], &Opts { cap: 0.0, method: 0, mem: 1e9, rtol: 1e-10 }, &mut |_, _| true), Err((Fail::Empty, _, _))));
    }
    /// A mass on a spring to the ground swings at the square root of k over m, each direction with its own spring; by both factors.
    #[test]
    fn a_mass_on_springs_swings() {
        let (k, mass) = ([400.0, 900.0, 2500.0], 4.0);
        for method in [1, 2] {
            let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0, lam: None, wall: false }], 0.0);
            m.part(vec![0], &[k[0], 0.0, 0.0, 0.0, k[1], 0.0, 0.0, 0.0, k[2]], &[mass, 0.0, 0.0, 0.0, mass, 0.0, 0.0, 0.0, mass]);
            m.modes_begin(&[0u8; 3], 3, &Opts { cap: 0.0, method, mem: 1e9, rtol: 0.0 }, 1e-10, 40).ok().expect("begins");
            while !m.modes_round().ok().expect("round") {}
            let st = m.modes.as_ref().unwrap();
            assert!((st.total - mass).abs() < 1e-12);
            for j in 0..3 { let lam = st.mu[j] - st.sig; assert!((lam - k[j] / mass).abs() < 1e-6 * k[j] / mass, "{} {}", lam, k[j] / mass); }
        }
    }
    /// A body on soft springs to the ground: the rounds start at a hundred times the square of its sway as a whole, which the springs and
    /// the mass give beforehand, and a held node that nothing is joined to does not count as a support. With a node of the body held they do not.
    #[test]
    fn a_floating_body_starts_near_its_sway() {
        let (kg, kj, mass) = (100.0, 1e12, 4.0);
        for method in [1, 2] { for held in [false, true] {
            let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 9.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0, lam: None, wall: false }], 0.0);
            let mut mm = vec![0.0; 36]; for i in 0..6 { mm[i * 7] = mass; }
            m.part(vec![0, 1], &spring(kj, [1.0, 0.0, 0.0]), &mm);
            for n in 0..3 { m.part(vec![n], &[kg, 0.0, 0.0, 0.0, kg, 0.0, 0.0, 0.0, kg], &[]); }
            let fix = [0, 0, held as u8, 0, 0, 0, 1, 1, 1];
            m.modes_begin(&fix, 3, &Opts { cap: 0.0, method, mem: 1e9, rtol: 0.0 }, 1e-10, 40).ok().expect("begins");
            let sig = m.modes.as_ref().unwrap().sig; let sway = 2.0 * kg / (2.0 * mass);
            if held { assert!(sig > 5000.0, "{}", sig); } else { assert!((sig - 100.0 * sway).abs() < 1e-9 * sig, "{}", sig); }
            while !m.modes_round().ok().expect("round") {}
            let st = m.modes.as_ref().unwrap(); for j in 0..3 { assert!((st.mu[j] - st.sig - sway).abs() < 1e-5 * sway, "{}", st.mu[j] - st.sig); }
        } }
    }
    /// The tables of the parts, kept as one half, give back the whole.
    #[test]
    fn a_table_gives_back_the_whole() {
        let n = 12; let whole: Vec<f64> = (0..n * n).map(|i| { let (a, b) = (i / n, i % n); (a.min(b) * 100 + a.max(b)) as f64 + 0.5 }).collect();
        let mut all = Tables::default(); let t = all.get(n, &whole); let mut out = [0.0; PART * PART];
        assert_eq!(t.whole(&mut out), &whole[..]); for a in 0..n { for b in 0..n { assert_eq!(t.at(a, b), whole[a * n + b]); } }
        assert!(all.get(n, &[]).is_empty() && !all.get(2, &[0.0; 4]).some() && t.some());
    }
    /// The same table is held once, however many parts have it; one that differs in a single bit, a zero's sign or its size is another.
    #[test]
    fn like_tables_are_held_once() {
        let mut all = Tables::default(); let a = [2.0, -1.0, -1.0, 2.0]; let t = all.get(2, &a);
        for _ in 0..5 { assert!(Rc::ptr_eq(&t.v, &all.get(2, &a).v)); } assert_eq!(all.held.len(), 1);
        let (mut b, mut c) = (a, [0.0; 4]); b[3] = f64::from_bits(2f64.to_bits() + 1); let (tb, tc) = (all.get(2, &b), all.get(2, &c)); c[0] = -0.0; let td = all.get(2, &c);
        assert!(tb.at(1, 1) == b[3] && t.at(1, 1) == 2.0 && tc.at(0, 0).is_sign_positive() && td.at(0, 0).is_sign_negative()); assert_eq!(all.held.len(), 4);
        assert!(all.get(1, &[]).is_empty() && all.get(2, &[]).n == 2); assert_eq!(all.held.len(), 6);
        // more tables than chains: each is still found, and is its own
        let many: Vec<Table> = (0..5000).map(|i| all.get(1, &[i as f64])).collect(); let n = all.held.len();
        for (i, t) in many.iter().enumerate() { assert!(t.at(0, 0) == i as f64 && Rc::ptr_eq(&t.v, &all.get(1, &[i as f64]).v)); } assert_eq!(all.held.len(), n);
    }
    /// The force of a stiff link on a body that has drifted: both ends moved by 0.3, the link gives a tiny bit more, and the force is that
    /// bit times its stiffness, to the last digits, as if the body had not moved.
    #[test]
    fn a_link_keeps_its_digits_on_a_drifting_body() {
        let (k, give) = (2f64.powi(44), 2f64.powi(-50));
        let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0, lam: None, wall: false }], 0.0);
        m.part(vec![0, 1], &spring(k, [0.6, 0.8, 0.0]), &[]);
        let f = m.internal(&[0.3, 0.3, 0.3, 0.3 + give, 0.3, 0.3]);
        let want = k * 0.36 * ((0.3 + give) - 0.3);
        assert!((f[3] - want).abs() < 1e-12 * want && (f[0] + want).abs() < 1e-12 * want, "{} {} {}", f[0], f[3], want);
    }
    /// A model with such parts is always factored, whatever solver is asked for.
    #[test]
    fn parts_force_a_factor() {
        let mut m = Model3s::new(1, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0], Vec::new(), Vec::new(), vec![Mat { e: 1.0, nu: 0.0, t: 0.0, rho: 0.0, lam: None, wall: false }], 0.0);
        m.part(vec![0, 1], &spring(100.0, [1.0, 0.0, 0.0]), &[]);
        let fix: Vec<u8> = vec![1, 1, 1, 0, 1, 1]; let f = vec![0.0, 0.0, 0.0, 5.0, 0.0, 0.0];
        for method in [0, 3, 4, 5] {
            let r = m.solve(&fix, &f, &Opts { cap: 0.0, method, mem: 1e9, rtol: 1e-10 }, &mut |_, _| true).ok().expect("solves");
            assert_eq!(r.method, 1); assert!((r.u[3] - 0.05).abs() < 1e-14);
        }
    }
}
