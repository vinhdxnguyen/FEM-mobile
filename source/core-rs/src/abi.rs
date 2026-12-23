//! The plain C interface used from JavaScript (no bindings generator, no runtime).
use crate::element::Mat;
use crate::model3s::{Model3s, ModesState, Opts, Fail};
use std::cell::RefCell;

thread_local! {
    static OUT: RefCell<Vec<Vec<f64>>> = RefCell::new(Vec::new());
    static M3S: RefCell<Vec<Option<Box<Model3s>>>> = RefCell::new(Vec::new());
}

pub(crate) fn put(slot: usize, v: Vec<f64>) { OUT.with(|o| { let mut o = o.borrow_mut(); while o.len() <= slot { o.push(Vec::new()); } o[slot] = v; }); }
pub(crate) fn clear_out() { OUT.with(|o| o.borrow_mut().iter_mut().for_each(|v| *v = Vec::new())); }

#[no_mangle] pub extern "C" fn out_ptr(slot: usize) -> *const f64 { OUT.with(|o| o.borrow().get(slot).map(|v| v.as_ptr()).unwrap_or(std::ptr::null())) }
#[no_mangle] pub extern "C" fn out_len(slot: usize) -> usize { OUT.with(|o| o.borrow().get(slot).map(|v| v.len()).unwrap_or(0)) }
#[no_mangle] pub extern "C" fn out_clear() { clear_out(); }

#[no_mangle] pub extern "C" fn walloc(bytes: usize) -> *mut u8 {
    let mut v: Vec<u64> = Vec::with_capacity((bytes + 7) / 8 + 1); let p = v.as_mut_ptr() as *mut u8; std::mem::forget(v); p
}
#[no_mangle] pub unsafe extern "C" fn wfree(p: *mut u8, bytes: usize) { drop(Vec::from_raw_parts(p as *mut u64, 0, (bytes + 7) / 8 + 1)); }

pub(crate) unsafe fn sl<'a, T>(p: *const T, n: usize) -> &'a [T] { if n == 0 { &[] } else { std::slice::from_raw_parts(p, n) } }

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" { fn progress(stage: i32, value: f64) -> i32; }
#[cfg(not(target_arch = "wasm32"))]
unsafe fn progress(_stage: i32, _value: f64) -> i32 { 1 }
pub(crate) fn report(stage: i32, v: f64) -> bool { unsafe { progress(stage, v) != 0 } }

/* ---------- single elements ---------- */
#[no_mangle] pub unsafe extern "C" fn shell_k(x: *const f64, e: f64, nu: f64, t: f64, kd: f64) {
    clear_out(); let s = crate::elem3s::shell_k(sl(x, 12), e, nu, t, kd);
    put(0, s.k); put(1, s.mm.to_vec());
    let mut m = vec![s.area, s.f.warp, if s.ok { 1.0 } else { 0.0 }]; m.extend_from_slice(&s.f.r); m.extend_from_slice(&s.f.x); m.extend_from_slice(&s.f.y); m.extend_from_slice(&s.f.c);
    put(2, m);
}
/// Areas of n shell elements, twelve coordinates each: slot 0, below zero for one that is badly shaped.
#[no_mangle] pub unsafe extern "C" fn shell_areas(x: *const f64, n: usize) { clear_out(); put(0, sl(x, 12 * n).chunks(12).map(crate::elem3s::shell_area).collect()); }
#[no_mangle] pub unsafe extern "C" fn solid_k(x: *const f64, e: f64, nu: f64) {
    clear_out(); let s = crate::elem3s::solid_k(sl(x, 24), e, nu);
    put(0, s.k); put(1, s.mm.to_vec()); put(2, vec![s.vol, 0.0, if s.ok { 1.0 } else { 0.0 }]);
}
#[no_mangle] pub unsafe extern "C" fn shell_centre(x: *const f64, ue: *const f64, e: f64, nu: f64, t: f64) {
    clear_out(); let (n, m, q, r) = crate::elem3s::shell_centre(sl(x, 12), sl(ue, 24), e, nu, t);
    let mut v = n.to_vec(); v.extend_from_slice(&m); v.extend_from_slice(&q); v.extend_from_slice(&r); put(0, v);
}
#[no_mangle] pub unsafe extern "C" fn solid_centre(x: *const f64, ue: *const f64, e: f64, nu: f64) {
    clear_out(); put(0, crate::elem3s::solid_centre(sl(x, 24), sl(ue, 24), e, nu).to_vec());
}
#[no_mangle] pub unsafe extern "C" fn dense_jacobi(a: *mut f64, n: usize, tol: f64, sweeps: usize) {
    clear_out(); let s = std::slice::from_raw_parts_mut(a, n * n); let (w, v) = crate::dense::jacobi(s, n, tol, sweeps); put(0, w); put(1, v);
}
#[no_mangle] pub unsafe extern "C" fn dense_chol(a: *mut f64, n: usize) -> i32 { crate::dense::chol(std::slice::from_raw_parts_mut(a, n * n), n) as i32 }
#[no_mangle] pub unsafe extern "C" fn dense_chol_solve(a: *const f64, n: usize, x: *mut f64, o: usize, st: usize, len: usize) {
    crate::dense::chol_solve(sl(a, n * n), n, std::slice::from_raw_parts_mut(x, len), o, st);
}

#[no_mangle] pub unsafe extern "C" fn dense_chol_tol(a: *mut f64, n: usize, tol: f64) -> i32 { crate::dense::chol_tol(std::slice::from_raw_parts_mut(a, n * n), n, tol) as i32 }

/* ---------- 3D frames (floater) ---------- */
#[no_mangle] pub unsafe extern "C" fn f3_solve(a: *mut f64, n: usize, x: *mut f64) -> i32 {
    crate::frame3d::solve(std::slice::from_raw_parts_mut(a, n * n), n, std::slice::from_raw_parts_mut(x, n)) as i32
}
/// Slot 0: eigenvalues of K + sig M (q), slot 1: vectors (n x q row-major), slot 2: [iterations]. Returns 0, or 6 when a factor fails.
#[no_mangle] pub unsafe extern "C" fn f3_modes(a: *mut f64, m: *const f64, n: usize, want: usize, q: usize, sig: f64) -> i32 {
    clear_out();
    match crate::frame3d::modes(std::slice::from_raw_parts_mut(a, n * n), sl(m, n * n), n, want, q, sig, 60) {
        Ok(r) => { put(0, r.mu); put(1, r.x); put(2, vec![r.iterations as f64]); 0 }
        Err(()) => 6,
    }
}

/* ---------- plates, shells and solids ---------- */
pub(crate) fn with_m<R>(h: usize, f: impl FnOnce(&mut Model3s) -> R) -> R { M3S.with(|m| { let mut m = m.borrow_mut(); let mm = m[h].as_mut().unwrap(); mm.bad.set(false); f(mm) }) }
/// 1 when an element met in the last call was too badly shaped to use.
#[no_mangle] pub extern "C" fn m3s_bad(h: usize) -> i32 { M3S.with(|m| m.borrow()[h].as_ref().unwrap().bad.get() as i32) }

/// kind 0 shell, 1 solid, 2 shells and solids joined (rows of eight nodes; a shell repeats its four), 3 solid cells of all kinds (rows of twenty, see element.rs). mats: 4 numbers each (E, nu, t, rho). emat may be null.
#[no_mangle] pub unsafe extern "C" fn m3s_new(kind: i32, nn: usize, ne: usize, x: *const f64, conn: *const u32, emat: *const u32, nmat: usize, mats: *const f64, kd: f64) -> usize {
    let nen = if kind == 0 { 4 } else if kind == 3 { 20 } else { 8 };
    let ms: Vec<Mat> = sl(mats, nmat * 4).chunks(4).map(|c| Mat { e: c[0], nu: c[1], t: c[2], rho: c[3], lam: None, wall: false }).collect();
    let em = if emat.is_null() { Vec::new() } else { sl(emat, ne).to_vec() };
    let m = Model3s::new(kind, sl(x, nn * 3).to_vec(), sl(conn, ne * nen).to_vec(), em, ms, kd);
    M3S.with(|s| { let mut s = s.borrow_mut(); if let Some(i) = s.iter().position(|v| v.is_none()) { s[i] = Some(Box::new(m)); i } else { s.push(Some(Box::new(m))); s.len() - 1 } })
}
/// Add parts that are not elements of the mesh, all on the same number of nodes (1 or 2, or up to 8 of a solid): `count` of them, their nodes one
/// after the other, then their stiffness matrices one after the other (each square over nodes x unknowns per node),
/// and their mass matrices in the same layout (null when none of them has mass; a part whose table is all zero has none).
#[no_mangle] pub unsafe extern "C" fn m3s_ext(h: usize, count: usize, per: usize, nodes: *const u32, k: *const f64, mass: *const f64) {
    with_m(h, |m| {
        let nx = per * m.nd(); let (ns, ks) = (sl(nodes, count * per), sl(k, count * nx * nx));
        let ms: &[f64] = if mass.is_null() { &[] } else { sl(mass, count * nx * nx) };
        m.ext.reserve(count);
        for i in 0..count {
            let at = i * nx * nx..(i + 1) * nx * nx; let mm = if ms.is_empty() || ms[at.clone()].iter().all(|&x| x == 0.0) { &[] } else { &ms[at.clone()] };
            m.part(ns[i * per..(i + 1) * per].to_vec(), &ks[at], mm);
        }
    })
}
/// Give the materials from number `first` on their layers: `count` laminates of LAM numbers each (see lam3s.rs).
#[no_mangle] pub unsafe extern "C" fn m3s_lam(h: usize, first: usize, count: usize, v: *const f64) {
    let v = sl(v, count * crate::lam3s::LAM); with_m(h, |m| for i in 0..count { m.mats[first + i].lam = Some(Box::new(crate::lam3s::Lam::read(&v[i * crate::lam3s::LAM..]))); })
}
/// Say which materials are those of thin walls: `count` numbers, one a material from the first on, not zero for a wall (see wall3s.rs).
#[no_mangle] pub unsafe extern "C" fn m3s_wall(h: usize, count: usize, v: *const u8) { let v = sl(v, count); with_m(h, |m| for i in 0..count { m.mats[i].wall = v[i] != 0; }) }
/// Say which nodes of a mixed model go with others, where its cells change size: `count` of them, for each from start[i] to start[i + 1] the nodes it is tied to and how much of each. 0, or 1 when they cannot be tied so.
#[no_mangle] pub unsafe extern "C" fn m3s_tie(h: usize, count: usize, nodes: *const u32, start: *const u32, to: *const u32, w: *const f64) -> i32 {
    let s = sl(start, count + 1); let n = s[count] as usize; with_m(h, |m| { m.ties = crate::model3s::Ties::new(m.nn(), &m.conn, sl(nodes, count), s, sl(to, n), sl(w, n)); m.ties.is_none() as i32 })
}
#[no_mangle] pub extern "C" fn m3s_free(h: usize) { M3S.with(|s| { let mut s = s.borrow_mut(); if h < s.len() { s[h] = None; } while let Some(None) = s.last() { s.pop(); } }); }

/// Element values of one element: slot 0 K, slot 1 mass table, slot 2 [mt, mr, nz0, nz1, nz2, size, warp, ok].
#[no_mangle] pub extern "C" fn m3s_elem(h: usize, e: usize) {
    clear_out(); if with_m(h, |m| m.kind) == 3 { with_m(h, |m| { let mut r = [0u32; 20]; let n = 3 * m.elem_blocks(e, &mut r); let mut k = vec![0.0; 3600]; m.cell_k(e, &mut k); k.truncate(n * n); put(0, k); put(1, r[..n / 3].iter().map(|&v| v as f64).collect()); }); return; }   // a cell of a mixed model: its table, and the nodes in the order of its rows
    clear_out(); with_m(h, |m| { let el = m.elem_k(e); put(0, el.k); put(1, el.mm); put(2, vec![el.mt, el.mr, el.nz[0], el.nz[1], el.nz[2], el.size, el.warp, if el.ok { 1.0 } else { 0.0 }]); });
}
/// Equation numbers and profile: slot 0 eq, slot 1 first, slot 2 ptr, slot 3 [n, size, work]. order: null for the best of natural and RCM, else a node order.
#[no_mangle] pub unsafe extern "C" fn m3s_number(h: usize, fix: *const u8, order: *const u32, best: i32) {
    clear_out(); with_m(h, |m| {
        let nt = m.nn() * m.nd(); let fx = sl(fix, nt);
        let num = if best != 0 { m.numbering(fx) } else { crate::skyline::Numbering::new(m.nn(), m.nd(), m.nen(), &m.conn_all(), fx, if order.is_null() { None } else { Some(sl(order, m.nn())) }) };
        put(0, num.eq.iter().map(|&v| v as f64).collect()); put(1, num.first.iter().map(|&v| v as f64).collect()); put(2, num.ptr.iter().map(|&v| v as f64).collect());
        put(3, vec![num.n as f64, num.size() as f64, num.work]);
    })
}
fn num_from(eq: &[f64], first: &[f64], ptr: &[f64], n: usize) -> crate::skyline::Numbering {
    let mut work = 0.0; for i in 0..n { let h = (i as f64) - first[i]; work += h * h / 2.0; }
    crate::skyline::Numbering { eq: eq.iter().map(|&v| v as i32).collect(), n, first: first.iter().map(|&v| v as usize).collect(), ptr: ptr.iter().map(|&v| v as usize).collect(), work }
}
/// Profile matrix for a given numbering: slot 0 values, slot 1 [warp].
#[no_mangle] pub unsafe extern "C" fn m3s_assemble(h: usize, eq: *const f64, first: *const f64, ptr: *const f64, n: usize, shift: f64, has_shift: i32) {
    clear_out(); with_m(h, |m| {
        let nt = m.nn() * m.nd(); let num = num_from(sl(eq, nt), sl(first, n), sl(ptr, n + 1), n);
        let (val, warp) = m.assemble_skyline(&num, if has_shift != 0 { Some(shift) } else { None }, None);
        put(0, val); put(1, vec![warp]);
    })
}
/// Factor profile values in place. Returns -1 or the failing equation.
#[no_mangle] pub unsafe extern "C" fn sky_factor(val: *mut f64, first: *const f64, ptr: *const f64, n: usize) -> i64 {
    let num = num_from(&[], sl(first, n), sl(ptr, n + 1), n); let size = num.ptr[n];
    match crate::skyline::Skyline::factor(std::slice::from_raw_parts_mut(val, size), &num) { Ok(()) => -1, Err(i) => i as i64 }
}
#[no_mangle] pub unsafe extern "C" fn sky_backsolve(val: *const f64, first: *const f64, ptr: *const f64, n: usize, x: *mut f64) {
    let num = num_from(&[], sl(first, n), sl(ptr, n + 1), n);
    crate::skyline::Skyline::backsolve(sl(val, num.ptr[n]), &num, std::slice::from_raw_parts_mut(x, n));
}
#[no_mangle] pub unsafe extern "C" fn m3s_internal(h: usize, u: *const f64) { clear_out(); with_m(h, |m| { let nt = m.nn() * m.nd(); put(0, m.internal(sl(u, nt))); }) }
#[no_mangle] pub unsafe extern "C" fn m3s_centres(h: usize, u: *const f64) { clear_out(); with_m(h, |m| { let nt = m.nn() * m.nd(); put(0, m.centres(sl(u, nt))); }) }

/// The stresses on the two faces of every cell of a thin wall: slot 0, twelve numbers an element (xx yy zz xy yz zx on the face of its first four
/// nodes, then on that of the other four), zero for any other element.
#[no_mangle] pub unsafe extern "C" fn m3s_faces(h: usize, u: *const f64) { clear_out(); with_m(h, |m| { let nt = m.nn() * m.nd(); put(0, m.faces(sl(u, nt))); }) }

/// Linear static solve. Returns 0, or a failure code. Slot 0 U, slot 1 R,
/// slot 2 [residual, n, work, size, warp, method, iterations, bytes], or on failure [at, work_or_residual].
#[no_mangle] pub unsafe extern "C" fn m3s_solve(h: usize, fix: *const u8, f: *const f64, cap: f64, method: i32, mem: f64, rtol: f64) -> i32 {
    clear_out(); with_m(h, |m| {
        let nt = m.nn() * m.nd();
        let o = Opts { cap, method, mem: if mem > 0.0 { mem } else { 1.5e9 }, rtol: if rtol > 0.0 { rtol } else { 1e-10 } };
        match m.solve(sl(fix, nt), sl(f, nt), &o, &mut |s, v| report(s, v)) {
            Ok(r) => { put(0, r.u); put(1, r.r); put(2, vec![r.residual, r.n as f64, r.work, r.size, r.warp, r.method as f64, r.iterations as f64, r.bytes]); 0 }
            Err((code, at, x)) => { put(2, vec![at as f64, x]); code as i32 }
        }
    })
}
#[no_mangle] pub unsafe extern "C" fn m3s_modes_begin(h: usize, fix: *const u8, want: usize, cap: f64, method: i32, mem: f64, tol: f64, max_it: usize) -> i32 {
    clear_out(); with_m(h, |m| {
        let nt = m.nn() * m.nd(); let o = Opts { cap, method, mem: if mem > 0.0 { mem } else { 1.5e9 }, rtol: 0.0 };
        match m.modes_begin(sl(fix, nt), want, &o, tol, max_it) {
            Ok(()) => { let st = m.modes.as_ref().unwrap(); put(2, vec![st.n as f64, st.work, st.sig, st.total, st.want as f64, st.q as f64]); 0 }
            Err((code, at, x)) => { put(2, vec![at as f64, x]); code as i32 }
        }
    })
}
/// 0 go on, 1 done, 6 broke down.
#[no_mangle] pub extern "C" fn m3s_modes_round(h: usize) -> i32 { with_m(h, |m| match m.modes_round() { Ok(true) => 1, Ok(false) => 0, Err(f) => f as i32 }) }
/// Slot 0: mu (all q), slot 1: the wanted vectors over all unknowns (want x nt, held ones zero, not scaled), slot 2 [it, conv, n, work, sig, total, want].
/// The rounds are over with this. What only they needed goes first, so that its memory serves for the vectors.
#[no_mangle] pub extern "C" fn m3s_modes_end(h: usize) {
    clear_out(); with_m(h, |m| {
        let ModesState { fac, mass, z, y, row, q, want, nt, mu, it, conv, n, work, sig, total, .. } = m.modes.take().unwrap(); drop((fac, mass, z));
        let mut sh = vec![0.0; want * nt];
        for i in 0..nt { let r = row[i]; if r >= 0 { for j in 0..want { sh[j * nt + i] = y[r as usize * q + j]; } } }
        if let Some(t) = &m.ties { for v in sh.chunks_mut(nt) { t.up(v); } }
        put(0, mu); put(1, sh); put(2, vec![it as f64, if conv { 1.0 } else { 0.0 }, n as f64, work, sig, total, want as f64]);
    });
}
#[no_mangle] pub extern "C" fn m3s_modes_free(h: usize) { with_m(h, |m| m.modes = None) }
#[allow(dead_code)] fn _f(_: Fail) {}

/// Mass tables only (integrals of Ni Nj) of a shell (kind 0, 12 coordinates) or brick (kind 1, 24).
#[no_mangle] pub unsafe extern "C" fn elem_mm(kind: i32, x: *const f64) { clear_out(); put(0, if kind == 0 { crate::elem3s::shell_mm(sl(x, 12)).to_vec() } else { crate::elem3s::solid_mm(sl(x, 24)).to_vec() }); }
/// Weight of every element times g: slot 0 nodal forces over all unknowns, slot 1 [mass].
#[no_mangle] pub extern "C" fn m3s_weight(h: usize, g0: f64, g1: f64, g2: f64) {
    clear_out(); with_m(h, |m| {
        let (nen, nd) = (m.nen(), m.nd()); let mut f = vec![0.0; m.nn() * nd]; let mut mass = 0.0; let mut xe = [0.0; 24];
        if m.kind == 3 { let mut r = [0u32; 20]; for e in 0..m.ne() { let (n, c) = crate::cells::nodes(&m.conn[20 * e..20 * e + 20], &mut r); let (p, k, _) = m.cell(e); let s = crate::cells::shares(&p, k, c); let rho = m.mat(e).rho; for i in 0..n { let w = rho * s[i]; mass += w; let q = r[i] as usize * 3; f[q] += w * g0; f[q + 1] += w * g1; f[q + 2] += w * g2; } } put(0, f); put(1, vec![mass]); return; }
        for e in 0..m.ne() {
            m.elem_x(e, &mut xe); let mt = m.mat(e);
            // a joined model keeps a shell on the first four nodes of its row of eight
            let shell = nd == 6 && (nen == 4 || mt.t > 0.0); let ns = if shell { 4 } else { 8 };
            let (mm, rho): (Vec<f64>, f64) = if shell { (crate::elem3s::shell_mm(&xe[..12]).to_vec(), mt.area_mass().0) } else { (crate::elem3s::solid_mm(&xe).to_vec(), mt.rho) };
            for i in 0..ns { let mut s = 0.0; for j in 0..ns { s += mm[i * ns + j]; } s *= rho; mass += s; let q = m.conn[e * nen + i] as usize * nd; f[q] += s * g0; f[q + 1] += s * g1; f[q + 2] += s * g2; }
        }
        put(0, f); put(1, vec![mass]);
    })
}

/* ---------- 2D frames: banded matrices kept in wasm memory between calls ---------- */
thread_local! { static BANDS: RefCell<Vec<Option<crate::band::Band>>> = RefCell::new(Vec::new()); }
/// Copy a band (neq rows of bw + 1) in and give its handle.
#[no_mangle] pub unsafe extern "C" fn band_new(neq: usize, bw: usize, a: *const f64) -> usize {
    let b = crate::band::Band::new(neq, bw, sl(a, neq * (bw + 1)).to_vec());
    BANDS.with(|s| { let mut s = s.borrow_mut(); if let Some(i) = s.iter().position(|x| x.is_none()) { s[i] = Some(b); i } else { s.push(Some(b)); s.len() - 1 } })
}
#[no_mangle] pub extern "C" fn band_free(h: usize) { BANDS.with(|s| { let mut s = s.borrow_mut(); if h < s.len() { s[h] = None; } while let Some(None) = s.last() { s.pop(); } }); }
#[no_mangle] pub unsafe extern "C" fn band_chol(h: usize, d0: *const f64) -> i32 {
    BANDS.with(|s| { let mut s = s.borrow_mut(); let b = s[h].as_mut().unwrap(); let n = b.neq; b.chol(sl(d0, n)) as i32 })
}
#[no_mangle] pub unsafe extern "C" fn band_solve(h: usize, x: *mut f64) {
    BANDS.with(|s| { let s = s.borrow(); let b = s[h].as_ref().unwrap(); b.solve(std::slice::from_raw_parts_mut(x, b.neq)) })
}
#[no_mangle] pub unsafe extern "C" fn band_mul(h: usize, x: *const f64, y: *mut f64) {
    BANDS.with(|s| { let s = s.borrow(); let b = s[h].as_ref().unwrap(); b.mul(sl(x, b.neq), std::slice::from_raw_parts_mut(y, b.neq)) })
}

/* ---------- response in time (Newmark steps), on any of the three kinds of matrices ---------- */
use crate::transient::{BandOp, Consts, DenseOp, M3sOp, Newmark};
thread_local! { static RUNS: RefCell<Vec<Option<Box<Newmark>>>> = RefCell::new(Vec::new()); }
fn keep_run(r: Newmark) -> i64 { RUNS.with(|s| { let mut s = s.borrow_mut(); let b = Some(Box::new(r)); if let Some(i) = s.iter().position(|x| x.is_none()) { s[i] = b; i as i64 } else { s.push(b); s.len() as i64 - 1 } }) }
fn with_run<R>(h: usize, f: impl FnOnce(&mut Newmark) -> R) -> R { RUNS.with(|s| f(s.borrow_mut()[h].as_mut().unwrap())) }
/// A run on banded K and M (lower bands, neq rows of bw + 1) with step dt and damping C = alpha M + beta K.
/// Returns its handle, or -1 - row when K + s M is not safely positive at that row.
#[no_mangle] pub unsafe extern "C" fn tr_band(neq: usize, bw: usize, k: *const f64, m: *const f64, dt: f64, alpha: f64, beta: f64) -> i64 {
    let c = Consts::new(dt, alpha, beta); let len = neq * (bw + 1);
    match BandOp::new(neq, bw, sl(k, len), sl(m, len).to_vec(), c.s()) { Ok(op) => keep_run(Newmark::new(Box::new(op), c)), Err(bad) => -1 - bad }
}
/// The same on full symmetric n x n matrices.
#[no_mangle] pub unsafe extern "C" fn tr_dense(n: usize, k: *const f64, m: *const f64, dt: f64, alpha: f64, beta: f64) -> i64 {
    let c = Consts::new(dt, alpha, beta);
    match DenseOp::new(n, sl(k, n * n), sl(m, n * n).to_vec(), c.s()) { Ok(op) => keep_run(Newmark::new(Box::new(op), c)), Err(bad) => -1 - bad }
}
/// The same on a plate, shell or solid model; the vectors run over all its unknowns, held ones zero.
/// Returns the handle, or -code (the codes of m3s_solve). Slot 2: [unknowns, method, bytes] or on failure [at, value].
#[no_mangle] pub unsafe extern "C" fn tr_m3s(h: usize, fix: *const u8, dt: f64, alpha: f64, beta: f64, method: i32, mem: f64, rtol: f64) -> i64 {
    clear_out(); with_m(h, |m| {
        let nt = m.nn() * m.nd(); let c = Consts::new(dt, alpha, beta);
        match M3sOp::new(m, sl(fix, nt), c.s(), method, if mem > 0.0 { mem } else { 1.5e9 }, rtol, &mut |s, v| report(s, v)) {
            Ok(op) => { use crate::transient::Op; put(2, vec![nt as f64, op.method() as f64, op.bytes()]); keep_run(Newmark::new(Box::new(op), c)) }
            Err((code, at, x)) => { put(2, vec![at as f64, x]); -(code as i64) }
        }
    })
}
#[no_mangle] pub extern "C" fn tr_free(t: usize) { RUNS.with(|s| { let mut s = s.borrow_mut(); if t < s.len() { s[t] = None; } while let Some(None) = s.last() { s.pop(); } }); }
#[no_mangle] pub extern "C" fn tr_n(t: usize) -> usize { with_run(t, |r| r.n) }
/// Load shapes: np vectors over the unknowns. The load at a step is their sum with that step's np factors.
#[no_mangle] pub unsafe extern "C" fn tr_loads(t: usize, np: usize, pats: *const f64) { with_run(t, |r| { let n = r.n; r.set_loads(np, sl(pats, np * n).to_vec()) }) }
/// What to keep: unknowns to list at every step, groups of gs unknowns (-1 for none) whose joint size is the movement of a point,
/// and every `every`-th state up to max_frames of them.
#[no_mangle] pub unsafe extern "C" fn tr_watch(t: usize, probes: *const u32, nprobe: usize, groups: *const i32, ngroups: usize, gs: usize, every: usize, max_frames: usize) {
    with_run(t, |r| r.watch(sl(probes, nprobe).to_vec(), sl(groups, ngroups * gs).to_vec(), gs, every, max_frames))
}
/// The state at the start; a null pointer stands for zeros. Call after tr_watch.
#[no_mangle] pub unsafe extern "C" fn tr_start(t: usize, u: *const f64, v: *const f64, a: *const f64) {
    with_run(t, |r| { let n = r.n; let f = |p: *const f64| if p.is_null() { None } else { Some(sl(p, n)) }; r.start(f(u), f(v), f(a)) })
}
/// nsteps steps with their load factors (np each). Slot 0: per step the probes, the largest movement and its group. Returns 0, or 6 when a solve failed.
#[no_mangle] pub unsafe extern "C" fn tr_run(t: usize, nsteps: usize, tab: *const f64) -> i32 {
    clear_out(); with_run(t, |r| { let np = r.np(); match r.run(nsteps, sl(tab, nsteps * np)) { Ok(h) => { put(0, h); 0 } Err(()) => 6 } })
}
/// Slot 0 u, 1 v, 2 a, 3 [step, peak, peak step, peak group, frames kept, iterations, bytes, method].
#[no_mangle] pub extern "C" fn tr_state(t: usize) {
    clear_out(); with_run(t, |r| { put(0, r.u.clone()); put(1, r.v.clone()); put(2, r.a.clone());
        put(3, vec![r.step as f64, r.peak, r.peak_step as f64, r.peak_group as f64, r.nframes() as f64, r.op.iterations() as f64, r.op.bytes(), r.op.method() as f64]); })
}
/// Slot 0: the state at the step of the largest movement. Slot 1: the largest movement of every group over the run.
#[no_mangle] pub extern "C" fn tr_peak(t: usize) { clear_out(); with_run(t, |r| { put(0, r.u_peak.clone()); put(1, r.env.iter().map(|&x| x as f64).collect()); }) }
/// Slot 0: kept state number i.
#[no_mangle] pub extern "C" fn tr_frame(t: usize, i: usize) { clear_out(); with_run(t, |r| { let n = r.n; if i < r.nframes() { put(0, r.frames[i * n..i * n + n].iter().map(|&x| x as f64).collect()); } }) }
