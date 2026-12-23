//! The mesher as a small WebAssembly module of its own, which the page starts when a shape is to be meshed. Its code is that of core-rs, where it is tested; only what
//! JavaScript calls is here.
#![allow(dead_code)]
#[path = "../../core-rs/src/dense.rs"] mod dense;
#[path = "../../core-rs/src/sort.rs"] mod sort;
#[path = "../../core-rs/src/geom.rs"] mod geom;
#[path = "../../core-rs/src/cells.rs"] mod cells;
#[path = "../../core-rs/src/stl.rs"] mod stl;
#[path = "../../core-rs/src/hexmesh.rs"] mod hexmesh;
#[path = "../../core-rs/src/refine.rs"] mod refine;
#[path = "../../core-rs/src/skinmesh.rs"] mod skinmesh;
/// The count of the solver's arithmetic (meter.rs), which has no use here.
mod meter { pub fn ops(_: f64) {} pub fn chol_ops(_: usize, _: usize) -> f64 { 0.0 } }
mod abi;
mod shape_abi;
