// Times the phases of the sparse direct solver on a square plate or a solid bar (native build, for tuning only).
use femcore::element::Mat;
use femcore::model3s::Model3s;
use femcore::order::{min_degree, nested_dissection};
use femcore::spchol::SparseChol;
use std::time::Instant;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let kind = a[1].as_str(); let n: usize = a[2].parse().unwrap();
    let (mut x, mut conn, mut fix) = (Vec::new(), Vec::new(), Vec::new());
    let model = if kind == "plate" {
        let id = |i: usize, j: usize| (j * (n + 1) + i) as u32;
        for j in 0..=n { for i in 0..=n { x.extend_from_slice(&[2.0 * i as f64 / n as f64, 2.0 * j as f64 / n as f64, 0.0]); let edge = i == 0 || j == 0 || i == n || j == n; for _ in 0..6 { fix.push(edge as u8); } } }
        for j in 0..n { for i in 0..n { conn.extend_from_slice(&[id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]); } }
        let ne = conn.len() / 4;
        Model3s::new(0, x, conn, vec![0; ne], vec![Mat { e: 210e9, nu: 0.3, t: 0.01, rho: 7850.0, lam: None, wall: false }], 0.02)
    } else {
        let (nx, ny, nz) = if kind == "cube" { (n, n, n) } else { (4 * n, n, n) }; let id = |i: usize, j: usize, k: usize| ((k * (ny + 1) + j) * (nx + 1) + i) as u32;
        for k in 0..=nz { for j in 0..=ny { for i in 0..=nx { x.extend_from_slice(&[4.0 * i as f64 / nx as f64, 0.5 * j as f64 / ny as f64, 0.5 * k as f64 / nz as f64]); for _ in 0..3 { fix.push((i == 0) as u8); } } } }
        for k in 0..nz { for j in 0..ny { for i in 0..nx { conn.extend_from_slice(&[id(i,j,k),id(i+1,j,k),id(i+1,j+1,k),id(i,j+1,k),id(i,j,k+1),id(i+1,j,k+1),id(i+1,j+1,k+1),id(i,j+1,k+1)]); } } }
        let ne = conn.len() / 8;
        Model3s::new(1, x, conn, vec![0; ne], vec![Mat { e: 210e9, nu: 0.3, t: 1.0, rho: 7850.0, lam: None, wall: false }], 0.02)
    };
    let nn = model.nn(); let nd = model.nd();
    let t = Instant::now(); let g = model.graph(); println!("graph {:?}", t.elapsed());
    let t = Instant::now(); let perm = min_degree(nn, &g); println!("min degree {:?}", t.elapsed());
    let t = Instant::now(); let pnd = nested_dissection(nn, &g, &model.x); println!("nested dissection {:?}", t.elapsed());
    let perm = if a.len() > 3 && a[3] == "nd" { pnd } else { perm };
    let t = Instant::now(); let (a, _) = { let v: Vec<u32> = (0..nn as u32).collect(); model.assemble_sym(&g, &fix, &v, &v, None, None) }; println!("assemble {:?}", t.elapsed()); drop(a);
    let t = Instant::now(); let mut sc: SparseChol = SparseChol::plan(&g, nd, perm); println!("symbolic {:?}  fill blocks {} flops {:.2e} MB {:.0}", t.elapsed(), sc.fill, sc.flops, sc.bytes() / 1e6);
    let t = Instant::now(); model.assemble_factor(&mut sc, &fix, None, &|_, _| 0.0, None); println!("assemble into the factor {:?}", t.elapsed());
    let t = Instant::now(); sc.factor_own(&fix, &mut |_| true).unwrap(); println!("factor {:?}", t.elapsed());
    let mut f = vec![1.0; nn * nd]; for i in 0..nn * nd { if fix[i] != 0 { f[i] = 0.0; } }
    let t = Instant::now(); sc.solve(&mut f); println!("solve {:?}", t.elapsed());
}
