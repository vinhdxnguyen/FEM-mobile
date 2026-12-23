//! FEM core compiled to WebAssembly. The JavaScript side copies inputs into memory it gets from `walloc`,
//! calls one of the exported functions, and reads the results back from the output slots (`out_ptr`, `out_len`).
pub mod meter;
pub mod geom;
pub mod sort;
#[cfg(not(target_arch = "wasm32"))] pub mod stl;
pub mod cells;
#[cfg(not(target_arch = "wasm32"))] pub mod hexmesh;
#[cfg(not(target_arch = "wasm32"))] pub mod skinmesh;
pub mod dense;
pub mod elem3s;
pub mod element;
pub mod order;
pub mod skyline;
pub mod bcsr;
pub mod kern;
pub mod lam3s;
pub mod spchol;
pub mod amg;
pub mod mass;
pub mod model3s;
pub mod frame3d;
pub mod band;
pub mod transient;
pub mod wall3s;
pub mod heat;
pub mod abi;
pub mod heat_abi;
pub mod mesh_abi;
