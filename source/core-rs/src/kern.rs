//! The inner loops of the sparse factor and the vibration modes, two numbers at a time.
//!
//! `V2` is a pair of doubles worked on side by side: the processor's own vector where there is one (WebAssembly SIMD, x86-64),
//! two plain numbers elsewhere. Every kind does the same operations in the same order, so the answers are the same to the last
//! bit whichever is used. The loops are kept as functions of their own, called many times over: a browser that first runs a
//! page's code in a quick, plain translation swaps in the fast one between calls, not in the middle of one.
use crate::spchol::Store;

#[cfg(target_feature = "simd128")]
mod v {
    use core::arch::wasm32::*;
    #[derive(Clone, Copy)] pub struct V2(v128);
    impl V2 {
        #[inline(always)] pub fn zero() -> V2 { V2(f64x2_splat(0.0)) }
        #[inline(always)] pub fn splat(a: f64) -> V2 { V2(f64x2_splat(a)) }
        /// p must point at two numbers.
        #[inline(always)] pub unsafe fn load(p: *const f64) -> V2 { V2(v128_load(p as *const v128)) }
        #[inline(always)] pub unsafe fn load32(p: *const f32) -> V2 { V2(f64x2_promote_low_f32x4(v128_load64_zero(p as *const u64))) }
        #[inline(always)] pub unsafe fn store(self, p: *mut f64) { v128_store(p as *mut v128, self.0) }
        #[inline(always)] pub fn add(self, o: V2) -> V2 { V2(f64x2_add(self.0, o.0)) }
        #[inline(always)] pub fn sub(self, o: V2) -> V2 { V2(f64x2_sub(self.0, o.0)) }
        #[inline(always)] pub fn mul(self, o: V2) -> V2 { V2(f64x2_mul(self.0, o.0)) }
        #[inline(always)] pub fn sum(self) -> f64 { f64x2_extract_lane::<0>(self.0) + f64x2_extract_lane::<1>(self.0) }
    }
}
#[cfg(target_arch = "x86_64")]
mod v {
    use core::arch::x86_64::*;
    #[derive(Clone, Copy)] pub struct V2(__m128d);
    impl V2 {
        #[inline(always)] pub fn zero() -> V2 { unsafe { V2(_mm_setzero_pd()) } }
        #[inline(always)] pub fn splat(a: f64) -> V2 { unsafe { V2(_mm_set1_pd(a)) } }
        #[inline(always)] pub unsafe fn load(p: *const f64) -> V2 { V2(_mm_loadu_pd(p)) }
        #[inline(always)] pub unsafe fn load32(p: *const f32) -> V2 { V2(_mm_set_pd(*p.add(1) as f64, *p as f64)) }
        #[inline(always)] pub unsafe fn store(self, p: *mut f64) { _mm_storeu_pd(p, self.0) }
        #[inline(always)] pub fn add(self, o: V2) -> V2 { unsafe { V2(_mm_add_pd(self.0, o.0)) } }
        #[inline(always)] pub fn sub(self, o: V2) -> V2 { unsafe { V2(_mm_sub_pd(self.0, o.0)) } }
        #[inline(always)] pub fn mul(self, o: V2) -> V2 { unsafe { V2(_mm_mul_pd(self.0, o.0)) } }
        #[inline(always)] pub fn sum(self) -> f64 { unsafe { _mm_cvtsd_f64(self.0) + _mm_cvtsd_f64(_mm_unpackhi_pd(self.0, self.0)) } }
    }
}
#[cfg(not(any(target_feature = "simd128", target_arch = "x86_64")))]
mod v {
    #[derive(Clone, Copy)] pub struct V2(f64, f64);
    impl V2 {
        #[inline(always)] pub fn zero() -> V2 { V2(0.0, 0.0) }
        #[inline(always)] pub fn splat(a: f64) -> V2 { V2(a, a) }
        #[inline(always)] pub unsafe fn load(p: *const f64) -> V2 { V2(*p, *p.add(1)) }
        #[inline(always)] pub unsafe fn load32(p: *const f32) -> V2 { V2(*p as f64, *p.add(1) as f64) }
        #[inline(always)] pub unsafe fn store(self, p: *mut f64) { *p = self.0; *p.add(1) = self.1; }
        #[inline(always)] pub fn add(self, o: V2) -> V2 { V2(self.0 + o.0, self.1 + o.1) }
        #[inline(always)] pub fn sub(self, o: V2) -> V2 { V2(self.0 - o.0, self.1 - o.1) }
        #[inline(always)] pub fn mul(self, o: V2) -> V2 { V2(self.0 * o.0, self.1 * o.1) }
        #[inline(always)] pub fn sum(self) -> f64 { self.0 + self.1 }
    }
}
pub use v::V2;

/// R rows of a (ra apart) times C rows of b (rb apart), n numbers long: s[r][c] = a_r . b_c.
#[inline(always)]
unsafe fn dots<const R: usize, const C: usize, T: Store>(a: *const T, ra: usize, b: *const T, rb: usize, n: usize) -> [[f64; C]; R] {
    let mut s = [[V2::zero(); C]; R]; let mut l = 0;
    while l + 2 <= n {
        let mut vb = [V2::zero(); C]; for c in 0..C { vb[c] = T::load2(b.add(c * rb + l)); }
        for r in 0..R { let va = T::load2(a.add(r * ra + l)); for c in 0..C { s[r][c] = s[r][c].add(va.mul(vb[c])); } }
        l += 2;
    }
    let mut o = [[0.0; C]; R];
    for r in 0..R { for c in 0..C { let mut t = s[r][c].sum(); if l < n { t += (*a.add(r * ra + l)).get() * (*b.add(c * rb + l)).get(); } o[r][c] = t; } }
    o
}
/// Two rows of a against k rows of b: two rows of c (w apart), c = a b'.
#[inline(never)]
fn two_rows<T: Store>(a: &[T], ra: usize, b: &[T], rb: usize, n: usize, k: usize, c: &mut [f64], w: usize) {
    assert!(k > 0 && a.len() >= ra + n && b.len() >= (k - 1) * rb + n && c.len() >= w + k);
    let (pa, pb) = (a.as_ptr(), b.as_ptr()); let mut j = 0;
    unsafe {
        while j + 4 <= k { let s = dots::<2, 4, T>(pa, ra, pb.add(j * rb), rb, n); for q in 0..4 { *c.get_unchecked_mut(j + q) = s[0][q]; *c.get_unchecked_mut(w + j + q) = s[1][q]; } j += 4; }
        if j + 2 <= k { let s = dots::<2, 2, T>(pa, ra, pb.add(j * rb), rb, n); for q in 0..2 { *c.get_unchecked_mut(j + q) = s[0][q]; *c.get_unchecked_mut(w + j + q) = s[1][q]; } j += 2; }
        if j < k { let s = dots::<2, 1, T>(pa, ra, pb.add(j * rb), rb, n); *c.get_unchecked_mut(j) = s[0][0]; *c.get_unchecked_mut(w + j) = s[1][0]; }
    }
}
#[inline(never)]
fn one_row<T: Store>(a: &[T], b: &[T], rb: usize, n: usize, k: usize, c: &mut [f64]) {
    assert!(k > 0 && a.len() >= n && b.len() >= (k - 1) * rb + n && c.len() >= k);
    let (pa, pb) = (a.as_ptr(), b.as_ptr()); let mut j = 0;
    unsafe {
        while j + 4 <= k { let s = dots::<1, 4, T>(pa, 0, pb.add(j * rb), rb, n); for q in 0..4 { *c.get_unchecked_mut(j + q) = s[0][q]; } j += 4; }
        while j < k { let s = dots::<1, 1, T>(pa, 0, pb.add(j * rb), rb, n); *c.get_unchecked_mut(j) = s[0][0]; j += 1; }
    }
}
/// c (m rows of k, w apart) = a (m rows of n, ra apart) times the turned b (k rows of n, rb apart).
/// With `lower` only what lies on and under the diagonal is asked for (a few numbers beyond it may be filled in too).
pub fn mul_abt<T: Store>(a: &[T], ra: usize, m: usize, b: &[T], rb: usize, k: usize, n: usize, c: &mut [f64], w: usize, lower: bool) {
    let mut i = 0;
    while i + 2 <= m { let kk = if lower { k.min(i + 2) } else { k }; two_rows(&a[i * ra..], ra, b, rb, n, kk, &mut c[i * w..], w); i += 2; }
    if i < m { let kk = if lower { k.min(i + 1) } else { k }; one_row(&a[i * ra..], b, rb, n, kk, &mut c[i * w..]); }
}

/// The dot product of two rows.
#[inline(always)]
pub fn dot<T: Store>(a: &[T], x: &[f64]) -> f64 {
    let n = a.len(); assert!(x.len() >= n); let (pa, px) = (a.as_ptr(), x.as_ptr()); let (mut s, mut t) = (V2::zero(), V2::zero()); let mut l = 0;
    unsafe {
        while l + 4 <= n { s = s.add(T::load2(pa.add(l)).mul(V2::load(px.add(l)))); t = t.add(T::load2(pa.add(l + 2)).mul(V2::load(px.add(l + 2)))); l += 4; }
        let mut o = s.add(t).sum(); while l < n { o += (*pa.add(l)).get() * *px.add(l); l += 1; }
        o
    }
}
/// y -= f a
#[inline(always)]
pub fn take<T: Store>(y: &mut [f64], a: &[T], f: f64) {
    let n = a.len(); assert!(y.len() >= n); let (pa, py) = (a.as_ptr(), y.as_mut_ptr()); let v = V2::splat(f); let mut l = 0;
    unsafe {
        while l + 2 <= n { V2::load(py.add(l)).sub(v.mul(T::load2(pa.add(l)))).store(py.add(l)); l += 2; }
        if l < n { *py.add(l) -= f * (*pa.add(l)).get(); }
    }
}
/// y -= a' x for four rows of a (n long, ra apart) and their four numbers x.
#[inline(always)]
fn take4<T: Store>(y: &mut [f64], a: &[T], ra: usize, x: &[f64]) {
    let n = y.len(); assert!(a.len() >= 3 * ra + n && x.len() >= 4); let (pa, py) = (a.as_ptr(), y.as_mut_ptr());
    let f = [V2::splat(x[0]), V2::splat(x[1]), V2::splat(x[2]), V2::splat(x[3])]; let mut l = 0;
    unsafe {
        while l + 2 <= n {
            let s = f[0].mul(T::load2(pa.add(l))).add(f[1].mul(T::load2(pa.add(ra + l)))); let t = f[2].mul(T::load2(pa.add(2 * ra + l))).add(f[3].mul(T::load2(pa.add(3 * ra + l))));
            V2::load(py.add(l)).sub(s.add(t)).store(py.add(l)); l += 2;
        }
        if l < n { let g = |r: usize| x[r] * (*pa.add(r * ra + l)).get(); *py.add(l) -= (g(0) + g(1)) + (g(2) + g(3)); }
    }
}
/// g -= a x for m rows of a, n long.
#[inline(never)]
pub fn sub_ax<T: Store>(g: &mut [f64], a: &[T], n: usize, x: &[f64]) {
    let m = g.len(); assert!(a.len() >= m * n && x.len() >= n); let pa = a.as_ptr(); let mut i = 0;
    while i + 4 <= m {
        let s = unsafe { dots_x::<T>(pa.add(i * n), n, x.as_ptr()) };
        for r in 0..4 { g[i + r] -= s[r]; }
        i += 4;
    }
    while i < m { g[i] -= dot(&a[i * n..i * n + n], x); i += 1; }
}
/// Four rows of a (n long, one after the other) times x.
#[inline(always)]
unsafe fn dots_x<T: Store>(a: *const T, n: usize, x: *const f64) -> [f64; 4] {
    let mut s = [V2::zero(); 4]; let mut l = 0;
    while l + 2 <= n { let vx = V2::load(x.add(l)); for r in 0..4 { s[r] = s[r].add(T::load2(a.add(r * n + l)).mul(vx)); } l += 2; }
    let mut o = [0.0; 4]; for r in 0..4 { o[r] = s[r].sum(); if l < n { o[r] += (*a.add(r * n + l)).get() * *x.add(l); } }
    o
}
/// y -= a' g for m rows of a, n long.
#[inline(never)]
pub fn sub_atx<T: Store>(y: &mut [f64], a: &[T], g: &[f64]) {
    let (n, m) = (y.len(), g.len()); let mut i = 0;
    while i + 4 <= m { take4(y, &a[i * n..], n, &g[i..i + 4]); i += 4; }
    while i < m { take(y, &a[i * n..i * n + n], g[i]); i += 1; }
}

/// Forwards through a lower triangle kept row by row without its upper half (row i: i + 1 numbers): x <- L^-1 x.
#[inline(never)]
pub fn tri_fwd<T: Store>(l: &[T], x: &mut [f64]) {
    let mut o = 0; for i in 0..x.len() { let (h, t) = x.split_at_mut(i); let s = t[0] - dot(&l[o..o + i], h); t[0] = s / l[o + i].get(); o += i + 1; }
}
/// Backwards: x <- L'^-1 x.
#[inline(never)]
pub fn tri_bwd<T: Store>(l: &[T], x: &mut [f64]) {
    let n = x.len(); let mut o = n * (n + 1) / 2;
    for i in (0..n).rev() { o -= i + 1; let (h, t) = x.split_at_mut(i); let v = t[0] / l[o + i].get(); t[0] = v; if v != 0.0 { take(h, &l[o..o + i], v); } }
}

/* ---------- many right-hand sides at once: rows of q numbers ---------- */
/// Two rows y0, y1 (one after the other, q long) -= the sums over l of a[l] x_l and a[ra + l] x_l; the rows x_l are q long.
#[inline(never)]
fn rows2<T: Store>(y: &mut [f64], q: usize, a: &[T], ra: usize, n: usize, step: usize, x: &[f64]) {
    assert!(n > 0 && y.len() >= 2 * q && a.len() >= ra + (n - 1) * step + 1 && x.len() >= n * q);
    let (pa, px, py) = (a.as_ptr(), x.as_ptr(), y.as_mut_ptr()); let mut c = 0;
    unsafe {
        while c + 4 <= q {
            let (mut s0, mut s1, mut t0, mut t1) = (V2::zero(), V2::zero(), V2::zero(), V2::zero()); let mut p = px.add(c); let mut b = pa;
            for _ in 0..n {
                let (u, v) = (V2::load(p), V2::load(p.add(2))); let (f, g) = (V2::splat((*b).get()), V2::splat((*b.add(ra)).get()));
                s0 = s0.add(f.mul(u)); s1 = s1.add(f.mul(v)); t0 = t0.add(g.mul(u)); t1 = t1.add(g.mul(v)); p = p.wrapping_add(q); b = b.wrapping_add(step);
            }
            V2::load(py.add(c)).sub(s0).store(py.add(c)); V2::load(py.add(c + 2)).sub(s1).store(py.add(c + 2));
            V2::load(py.add(q + c)).sub(t0).store(py.add(q + c)); V2::load(py.add(q + c + 2)).sub(t1).store(py.add(q + c + 2));
            c += 4;
        }
        while c < q {
            let (mut s, mut t) = (0.0, 0.0); for l in 0..n { let v = *px.add(l * q + c); s += (*pa.add(l * step)).get() * v; t += (*pa.add(ra + l * step)).get() * v; }
            *py.add(c) -= s; *py.add(q + c) -= t; c += 1;
        }
    }
}
#[inline(never)]
fn rows1<T: Store>(y: &mut [f64], q: usize, a: &[T], n: usize, step: usize, x: &[f64]) {
    assert!(n > 0 && y.len() >= q && a.len() >= (n - 1) * step + 1 && x.len() >= n * q);
    let (pa, px, py) = (a.as_ptr(), x.as_ptr(), y.as_mut_ptr()); let mut c = 0;
    unsafe {
        while c + 4 <= q {
            let (mut s0, mut s1) = (V2::zero(), V2::zero()); let mut p = px.add(c); let mut b = pa;
            for _ in 0..n { let f = V2::splat((*b).get()); s0 = s0.add(f.mul(V2::load(p))); s1 = s1.add(f.mul(V2::load(p.add(2)))); p = p.wrapping_add(q); b = b.wrapping_add(step); }
            V2::load(py.add(c)).sub(s0).store(py.add(c)); V2::load(py.add(c + 2)).sub(s1).store(py.add(c + 2));
            c += 4;
        }
        while c < q { let mut s = 0.0; for l in 0..n { s += (*pa.add(l * step)).get() * *px.add(l * q + c); } *py.add(c) -= s; c += 1; }
    }
}
/// g (m rows of q) -= a (m rows of n) times x (n rows of q).
pub fn sub_ax_many<T: Store>(g: &mut [f64], a: &[T], m: usize, n: usize, x: &[f64], q: usize) {
    let mut i = 0;
    while i + 2 <= m { rows2(&mut g[i * q..], q, &a[i * n..], n, n, 1, x); i += 2; }
    if i < m { rows1(&mut g[i * q..], q, &a[i * n..], n, 1, x); }
}
/// y (n rows of q) -= the turned a (m rows of n) times g (m rows of q).
pub fn sub_atx_many<T: Store>(y: &mut [f64], a: &[T], m: usize, n: usize, g: &[f64], q: usize) {
    if m == 0 { return; } let mut i = 0;
    while i + 2 <= n { rows2(&mut y[i * q..], q, &a[i..], 1, m, n, g); i += 2; }
    if i < n { rows1(&mut y[i * q..], q, &a[i..], m, n, g); }
}
/// `tri_fwd` for n rows of q.
pub fn tri_fwd_many<T: Store>(l: &[T], x: &mut [f64], n: usize, q: usize) {
    let mut o = 0;
    for i in 0..n { let (h, t) = x.split_at_mut(i * q); if i > 0 { rows1(t, q, &l[o..o + i], i, 1, h); } let d = l[o + i].get(); for v in t[..q].iter_mut() { *v /= d; } o += i + 1; }
}
/// `tri_bwd` for n rows of q.
#[inline(never)]
pub fn tri_bwd_many<T: Store>(l: &[T], x: &mut [f64], n: usize, q: usize) {
    let mut o = n * (n + 1) / 2;
    for i in (0..n).rev() {
        o -= i + 1; let (h, t) = x.split_at_mut(i * q); let d = l[o + i].get(); let xi = &mut t[..q]; for v in xi.iter_mut() { *v /= d; }
        for k in 0..i { let f = l[o + k].get(); if f != 0.0 { take(&mut h[k * q..k * q + q], xi, f); } }
    }
}
/// y += f x
#[inline(always)]
pub fn give(y: &mut [f64], x: &[f64], f: f64) { take(y, x, -f) }
