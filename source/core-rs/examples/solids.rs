// Times a static solve of a solid (brick) model with each solver and reports the largest memory in use (native build, for tuning only).
// Usage: solids <bar|beam|block|pipe|slab> <n> [methods, e.g. 3,5; 0 = the automatic choice] [modes wanted, 0 = none]
// TRACE=1 also prints the time and memory at each stage of the multigrid solver.
//   bar   4n x n x n cubes, held at one end          beam  n x n x n bricks eight times longer than wide, held at one end
//   slab  3n x 3n x 3 bricks five times wider than thick (a plate made of bricks), held along one edge, loaded across
//   block n x n x n cubes, held underneath           pipe  a quarter of a thick pipe (curved bricks), 2n x 4n x n, held on its cut faces
use femcore::element::Mat;
use femcore::model3s::{Model3s, Opts};
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::time::Instant;

struct Counting;
static NOW: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 { let p = System.alloc(l); if !p.is_null() { let n = NOW.fetch_add(l.size(), Relaxed) + l.size(); PEAK.fetch_max(n, Relaxed); } p }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) { System.dealloc(p, l); NOW.fetch_sub(l.size(), Relaxed); }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, new: usize) -> *mut u8 {
        let q = System.realloc(p, l, new);
        if !q.is_null() { if new >= l.size() { let n = NOW.fetch_add(new - l.size(), Relaxed) + new - l.size(); PEAK.fetch_max(n, Relaxed); } else { NOW.fetch_sub(l.size() - new, Relaxed); } }
        q
    }
}
#[global_allocator] static A: Counting = Counting;

pub fn build(kind: &str, n: usize) -> (Model3s, Vec<u8>, Vec<f64>) {
    let (mut x, mut conn, mut fix) = (Vec::new(), Vec::new(), Vec::new());
    let (nx, ny, nz) = match kind { "bar" => (4 * n, n, n), "pipe" => (2 * n, 4 * n, n), "slab" => (3 * n, 3 * n, 3), _ => (n, n, n) };
    let id = |i: usize, j: usize, k: usize| ((k * (ny + 1) + j) * (nx + 1) + i) as u32;
    for k in 0..=nz { for j in 0..=ny { for i in 0..=nx {
        let (a, b, c) = (i as f64 / nx as f64, j as f64 / ny as f64, k as f64 / nz as f64);
        let (p, held) = match kind {
            "bar" | "beam" => ([4.0 * a, 0.5 * b, 0.5 * c], i == 0),
            "block" => ([a, b, c], k == 0),
            "slab" => ([a, b, c * 3.0 / (5.0 * nx as f64)], i == 0),
            _ => { let r = 0.5 + 0.5 * a * a.sqrt(); let t = b * std::f64::consts::FRAC_PI_2; ([r * t.cos(), r * t.sin(), 0.5 * c], j == 0 || j == ny) }
        };
        x.extend_from_slice(&p);
        if kind == "pipe" { let t = b * std::f64::consts::FRAC_PI_2; let _ = t; fix.extend_from_slice(&[(j == ny) as u8, (j == 0) as u8, (k == 0) as u8]); } else { for _ in 0..3 { fix.push(held as u8); } }
    } } }
    for k in 0..nz { for j in 0..ny { for i in 0..nx { conn.extend_from_slice(&[id(i,j,k),id(i+1,j,k),id(i+1,j+1,k),id(i,j+1,k),id(i,j,k+1),id(i+1,j,k+1),id(i+1,j+1,k+1),id(i,j+1,k+1)]); } } }
    let ne = conn.len() / 8;
    let model = Model3s::new(1, x, conn, vec![0; ne], vec![Mat { e: 210e9, nu: 0.3, t: 1.0, rho: 7850.0, lam: None, wall: false }], 0.02);
    let nn = model.nn(); let mut f = vec![0.0; nn * 3];
    for i in 0..nn {
        if kind == "pipe" { let (px, py) = (model.x[3 * i], model.x[3 * i + 1]); let r = (px * px + py * py).sqrt(); if (r - 0.5).abs() < 1e-9 { f[3 * i] = px / r; f[3 * i + 1] = py / r; } }
        else { f[3 * i + 2] = -1.0; f[3 * i + 1] = 0.3; }
    }
    (model, fix, f)
}

static T0: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
fn tr(s: &str) { eprintln!("   {:8.3} s  now {:6.1} MB  peak {:6.1} MB  {}", T0.get().unwrap().elapsed().as_secs_f64(), NOW.load(Relaxed) as f64 / 1e6, PEAK.load(Relaxed) as f64 / 1e6, s); }
fn main() {
    T0.set(Instant::now()).ok();
    if std::env::var("TRACE").is_ok() { *femcore::amg::TRACE.lock().unwrap() = Some(tr); }
    let a: Vec<String> = std::env::args().collect();
    let kind = a[1].as_str(); let n: usize = a[2].parse().unwrap();
    let methods: Vec<i32> = if a.len() > 3 { a[3].split(',').map(|s| s.parse().unwrap()).collect() } else { vec![0] };
    let want: usize = if a.len() > 4 { a[4].parse().unwrap() } else { 0 };
    let (mut model, fix, f) = build(kind, n);
    let nt = model.nn() * 3; let free = fix.iter().filter(|&&v| v == 0).count();
    println!("{} {}: {} nodes, {} bricks, {} unknowns", kind, n, model.nn(), model.ne(), free);
    let base = NOW.load(Relaxed);
    let mut first: Option<Vec<f64>> = None;
    for &m in &methods {
        PEAK.store(NOW.load(Relaxed), Relaxed);
        let o = Opts { cap: 0.0, method: m, mem: 1.5e9, rtol: 1e-10 };
        let t = Instant::now(); let mut marks: Vec<(i32, f64)> = Vec::new();
        let r = model.solve(&fix, &f, &o, &mut |s, _| { if marks.last().map(|l| l.0) != Some(s) { marks.push((s, t.elapsed().as_secs_f64())); } true });
        let el = t.elapsed().as_secs_f64(); let peak = (PEAK.load(Relaxed) - base) as f64 / 1e6;
        match r {
            Ok(r) => {
                let mx = r.u.iter().fold(0f64, |m, v| m.max(v.abs()));
                let diff = match &first { Some(u0) => { let mut d = 0f64; for i in 0..nt { d = d.max((r.u[i] - u0[i]).abs()); } d / mx } None => 0.0 };
                println!("method {} -> {}: {:.3} s  its {}  peak {:.1} MB (reported {:.1})  residual {:.1e}  max|u| {:.9e}  diff to first {:.1e}  stages {:?}", m, r.method, el, r.iterations, peak, r.bytes / 1e6, r.residual, mx, diff, marks);
                if first.is_none() { first = Some(r.u); }
            }
            Err(e) => println!("method {}: failed {:?} at {} ({:.3e}) after {:.3} s, peak {:.1} MB", m, e.0, e.1, e.2, el, peak),
        }
    }
    if want > 0 {
        for &m in &methods {
            PEAK.store(NOW.load(Relaxed), Relaxed);
            let o = Opts { cap: 0.0, method: m, mem: 1.5e9, rtol: 1e-10 };
            let t = Instant::now();
            if let Err(e) = model.modes_begin(&fix, want, &o, 1e-6, 40) { println!("modes method {}: failed {:?} after {:.3} s", m, e.0, t.elapsed().as_secs_f64()); continue; }
            let tb = t.elapsed().as_secs_f64(); let mut rounds = 0;
            loop { rounds += 1; match model.modes_round() { Ok(true) => break, Ok(false) => {}, Err(e) => { println!("round failed {:?}", e); break; } } }
            let st = model.modes.as_ref().unwrap();
            let hz: Vec<f64> = st.mu.iter().take(want.min(4)).map(|m| (m - st.sig).max(0.0).sqrt() / (2.0 * std::f64::consts::PI)).collect();
            println!("modes method {}: begin {:.3} s, {} rounds, total {:.3} s, peak {:.1} MB, Hz {:?}", m, tb, rounds, t.elapsed().as_secs_f64(), (PEAK.load(Relaxed) - base) as f64 / 1e6, hz);
            model.modes = None;
        }
    }
}
