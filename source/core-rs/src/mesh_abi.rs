//! What JavaScript calls for models of cells of all kinds side by side.
use crate::abi::{clear_out, put, sl, with_m};
use crate::{cells, geom::*};

/// Loads on faces of a mixed model: `count` pairs of cell and face (0 to 5: the bottom, top, front, back, left and right of the brick that the row of eight makes); mode 0 a pressure v0, mode 1 [v0, v1, v2] a unit of area. Slot 0 the forces, slot 1 [area].
#[no_mangle] pub unsafe extern "C" fn m3s_press(h: usize, count: usize, ef: *const u32, mode: i32, v0: f64, v1: f64, v2: f64) {
    let ef = sl(ef, 2 * count); clear_out(); with_m(h, |m| {
        let mut f = vec![0.0; 3 * m.nn()]; let mut area = 0.0; let mut r = [0u32; 20];
        for q in ef.chunks(2) { let e = q[0] as usize; let (n, c) = cells::nodes(&m.conn[20 * e..20 * e + 20], &mut r); let (p, k, _) = m.cell(e);
            cells::on_face(&p, k, c, q[1] as usize, &mut |s, nr| { let da = len(nr); area += da; let t = if mode == 0 { mul(nr, -v0) } else { [v0 * da, v1 * da, v2 * da] }; for i in 0..n { for d in 0..3 { f[3 * r[i] as usize + d] += s[i] * t[d]; } } }); }
        put(0, f); put(1, vec![area]);
    });
}
/// The stresses of a mixed model: slot 0 six a node (not a number at the middles of sides), slot 1 six a cell, its mean.
#[no_mangle] pub unsafe extern "C" fn m3s_stress(h: usize, u: *const f64) {
    clear_out(); with_m(h, |m| { let (c, v) = m.corner_stress(sl(u, 3 * m.nn())); let n = m.node_stress(&c, &v); put(0, n);
        let mut o = vec![0.0; 6 * m.ne()]; for e in 0..m.ne() { let l = cells::seats(cells::kind(&m.conn[20 * e..20 * e + 20])); for &s in l { for j in 0..6 { o[6 * e + j] += c[48 * e + 6 * s + j] / l.len() as f64; } } } put(1, o); });
}
