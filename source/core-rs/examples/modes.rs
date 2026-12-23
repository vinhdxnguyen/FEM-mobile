// Times a static solve and the vibration modes on a square plate, a solid bar or a cube (native build, for tuning only).
// Usage: modes <plate|bar|cube> <n> [modes wanted] [method 0 auto, 1 profile, 2 sparse]
use femcore::element::Mat;
use femcore::model3s::{Model3s, Opts};
use std::time::Instant;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let kind = a[1].as_str(); let n: usize = a[2].parse().unwrap();
    let want: usize = if a.len() > 3 { a[3].parse().unwrap() } else { 10 };
    let method: i32 = if a.len() > 4 { a[4].parse().unwrap() } else { 0 };
    let (mut x, mut conn, mut fix) = (Vec::new(), Vec::new(), Vec::new());
    let mut model = if kind == "plate" {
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
    let nt = model.nn() * model.nd();
    let mut f = vec![0.0; nt]; for i in 0..model.nn() { f[i * model.nd() + 2] = 1.0; }
    let o = Opts { cap: 0.0, method, mem: 1.5e9, rtol: 1e-10 };
    let t = Instant::now();
    match model.solve(&fix, &f, &o, &mut |_, _| true) {
        Ok(r) => { let t2 = Instant::now(); let fi = model.internal(&r.u); println!("  of which forces from the result (K u, element by element) {:?} ({} values)", t2.elapsed(), fi.len()); let mx = r.u.iter().fold(0f64, |m, v| m.max(v.abs())); println!("solve {:?}  n {} method {} its {} MB {:.1} max |u| {:e}", t.elapsed(), r.n, r.method, r.iterations, r.bytes / 1e6, mx); }
        Err(e) => println!("solve failed {:?} after {:?}", e.0, t.elapsed()),
    }
    let t = Instant::now();
    if let Err(e) = model.modes_begin(&fix, want, &o, 1e-6, 40) { println!("modes failed {:?} after {:?}", e.0, t.elapsed()); return; }
    println!("modes begin {:?}", t.elapsed());
    let t = Instant::now(); let mut rounds = 0;
    loop { rounds += 1; match model.modes_round() { Ok(true) => break, Ok(false) => {}, Err(e) => { println!("round failed {:?}", e); return; } } }
    let st = model.modes.as_ref().unwrap();
    println!("modes rounds {} in {:?}  q {}", rounds, t.elapsed(), st.q);
    let hz: Vec<f64> = st.mu.iter().take(want).map(|m| (m - st.sig).max(0.0).sqrt() / (2.0 * std::f64::consts::PI)).collect();
    println!("Hz {:?}", hz);
}
