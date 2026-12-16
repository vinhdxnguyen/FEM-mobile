//! The heat part of the plain C interface (see abi.rs for how results come back).
use crate::abi::{clear_out, put, report, sl, with_m};
use crate::heat::{thermal_centres, thermal_load, HMat, HeatModel, HeatOp, Patch, Theta};
use crate::transient::Op;
use std::cell::RefCell;

thread_local! {
    static HEAT: RefCell<Vec<Option<Box<HeatModel>>>> = RefCell::new(Vec::new());
    static HRUNS: RefCell<Vec<Option<Box<Theta>>>> = RefCell::new(Vec::new());
}
fn with_h<R>(h: usize, f: impl FnOnce(&mut HeatModel) -> R) -> R { HEAT.with(|m| { let mut m = m.borrow_mut(); let mm = m[h].as_mut().unwrap(); mm.bad.set(false); f(mm) }) }
fn with_run<R>(h: usize, f: impl FnOnce(&mut Theta) -> R) -> R { HRUNS.with(|s| f(s.borrow_mut()[h].as_mut().unwrap())) }

/// kind 0 shell, 1 solid. mats: 4 numbers each (conductivity, density x specific heat, thickness, heat made inside per volume). emat may be null.
#[no_mangle] pub unsafe extern "C" fn ht_new(kind: i32, nn: usize, ne: usize, x: *const f64, conn: *const u32, emat: *const u32, nmat: usize, mats: *const f64) -> usize {
    let nen = if kind == 0 { 4 } else { 8 };
    let ms: Vec<HMat> = sl(mats, nmat * 4).chunks(4).map(|c| HMat { k: c[0], rc: c[1], t: c[2], q: c[3] }).collect();
    let em = if emat.is_null() { Vec::new() } else { sl(emat, ne).to_vec() };
    let m = Box::new(HeatModel::new(nen, sl(x, nn * 3).to_vec(), sl(conn, ne * nen).to_vec(), em, ms));
    HEAT.with(|s| { let mut s = s.borrow_mut(); if let Some(i) = s.iter().position(|v| v.is_none()) { s[i] = Some(m); i } else { s.push(Some(m)); s.len() - 1 } })
}
#[no_mangle] pub extern "C" fn ht_free(h: usize) { HEAT.with(|s| { let mut s = s.borrow_mut(); if h < s.len() { s[h] = None; } while let Some(None) = s.last() { s.pop(); } }); }
/// The surface pieces where heat crosses: np of them, 4 node numbers each (two used for an edge) and 4 values each
/// (nodes used: 2 or 4, film coefficient h, heat in per area g = h T_fluid + direct input, width). Returns how many were refused.
#[no_mangle] pub unsafe extern "C" fn ht_surf(h: usize, np: usize, nodes: *const u32, vals: *const f64) -> usize {
    let (n, v) = (sl(nodes, np * 4), sl(vals, np * 4));
    let list: Vec<Patch> = (0..np).map(|i| Patch { n: [n[4 * i], n[4 * i + 1], n[4 * i + 2], n[4 * i + 3]], m: v[4 * i] as usize, h: v[4 * i + 1], g: v[4 * i + 2], w: v[4 * i + 3] }).collect();
    with_h(h, |m| m.set_patches(list))
}
/// Temperatures at rest. fix marks the nodes held at td. Returns 0, or a failure code (those of m3s_solve; 2: nothing sets the level).
/// Slot 0 T, slot 1 heat to put in at each held node, slot 2 [residual, unknowns, method, iterations, bytes], or on failure [at, value].
#[no_mangle] pub unsafe extern "C" fn ht_solve(h: usize, fix: *const u8, td: *const f64, method: i32, mem: f64, rtol: f64) -> i32 {
    clear_out(); with_h(h, |m| {
        let nn = m.nn();
        match m.steady(sl(fix, nn), sl(td, nn), method, mem, rtol, &mut |s, v| report(s, v)) {
            Ok(r) => { put(0, r.t); put(1, r.r); put(2, vec![r.residual, r.n as f64, r.method as f64, r.iterations as f64, r.bytes]); 0 }
            Err((code, at, x)) => { put(2, vec![at as f64, x]); code as i32 }
        }
    })
}
/// Slot 0: heat flow per area at every element's centre (3 each, global axes). Slot 1: heat kept per degree at every node.
#[no_mangle] pub unsafe extern "C" fn ht_flux(h: usize, t: *const f64) { clear_out(); with_h(h, |m| { let nn = m.nn(); put(0, m.flux(sl(t, nn))); put(1, m.capacity()); }) }

/// A run in time with step dt: theta 1 backward Euler, 0.5 trapezoidal. The heat inputs and held temperatures stay as they are set.
/// Returns its handle, or -code. Slot 2: [unknowns, method, bytes] or on failure [at, value].
#[no_mangle] pub unsafe extern "C" fn ht_run_new(h: usize, fix: *const u8, td: *const f64, dt: f64, theta: f64, method: i32, mem: f64, rtol: f64) -> i64 {
    clear_out(); with_h(h, |m| {
        let nn = m.nn(); let (fx, tdv) = (sl(fix, nn), sl(td, nn));
        let theta = if theta > 0.0 && theta <= 1.0 { theta } else { 1.0 };
        match HeatOp::new(m, fx, Theta::s(dt, theta), method, mem, rtol, &mut |s, v| report(s, v)) {
            Ok(op) => {
                let base: Vec<f64> = (0..nn).map(|i| if fx[i] != 0 { tdv[i] } else { 0.0 }).collect();
                let lift = m.k_mul(&base); let q = m.load();
                if m.bad.get() { put(2, vec![-1.0, 0.0]); return -9; }
                put(2, vec![fx.iter().filter(|&&f| f == 0).count() as f64, op.method() as f64, op.bytes()]);
                let mut st = Theta::new(Box::new(op), dt, theta, fx.to_vec(), base);
                st.set_loads(1, (0..nn).map(|i| if fx[i] != 0 { 0.0 } else { q[i] - lift[i] }).collect());
                HRUNS.with(|s| { let mut s = s.borrow_mut(); let b = Some(Box::new(st)); if let Some(i) = s.iter().position(|x| x.is_none()) { s[i] = b; i as i64 } else { s.push(b); s.len() as i64 - 1 } })
            }
            Err((code, at, x)) => { put(2, vec![at as f64, x]); -(code as i64) }
        }
    })
}
#[no_mangle] pub extern "C" fn ht_run_free(t: usize) { HRUNS.with(|s| { let mut s = s.borrow_mut(); if t < s.len() { s[t] = None; } while let Some(None) = s.last() { s.pop(); } }); }
/// What to keep: nodes to list at every step, and every `every`-th state up to max_frames. Then the temperatures at the start (all nodes).
#[no_mangle] pub unsafe extern "C" fn ht_start(t: usize, probes: *const u32, nprobe: usize, every: usize, max_frames: usize, t0: *const f64) {
    with_run(t, |r| { let n = r.n; r.watch(sl(probes, nprobe).to_vec(), every, max_frames); r.start(sl(t0, n), &[1.0]) })
}
/// nsteps steps. Slot 0: per step the probes' temperatures, then the lowest and the highest. Returns 0, or 6 when a solve failed.
#[no_mangle] pub extern "C" fn ht_run(t: usize, nsteps: usize) -> i32 {
    clear_out(); with_run(t, |r| match r.run(nsteps, &vec![1.0; nsteps]) { Ok(h) => { put(0, h); 0 } Err(()) => 6 })
}
/// Slot 0: temperatures now. Slot 1: [step, frames kept, iterations, bytes, method].
#[no_mangle] pub extern "C" fn ht_state(t: usize) {
    clear_out(); with_run(t, |r| { put(0, r.temperature()); put(1, vec![r.step as f64, r.nframes() as f64, r.op.iterations() as f64, r.op.bytes(), r.op.method() as f64]); })
}
/// Slot 0: kept state number i.
#[no_mangle] pub extern "C" fn ht_frame(t: usize, i: usize) { clear_out(); with_run(t, |r| { let n = r.n; if i < r.nframes() { put(0, r.frames[i * n..i * n + n].iter().map(|&x| x as f64).collect()); } }) }

/// What the temperatures do to a plate, shell or solid model `h` (a handle of m3s_new on the same mesh): alpha per material,
/// dt = T - T0 per node. Slot 0: nodal forces over all its unknowns. Slot 1: what to take off its centre values (6 per element).
#[no_mangle] pub unsafe extern "C" fn m3s_thermal(h: usize, alpha: *const f64, nmat: usize, dt: *const f64) {
    clear_out(); with_m(h, |m| { let (al, d) = (sl(alpha, nmat), sl(dt, m.nn())); put(0, thermal_load(m, al, d)); put(1, thermal_centres(m, al, d)); })
}
