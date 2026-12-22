//! What the page can show of a run while it goes: the memory the core has taken, the most it had in use at once, and the
//! arithmetic of the solver with the time it took.
//!
//! Memory: every request for memory passes through `Counted`, which adds up what is in use and tells the page whenever the core
//! has had to take more from the browser. A WebAssembly memory only ever grows, so what is taken never goes down while the core lives.
//!
//! Speed: the loops that do the solver's arithmetic open a `span` and say with `ops` how many additions, subtractions,
//! multiplications, divisions and square roots of doubles they do. Only what is inside a span counts, and only the time inside it, so
//! operations over time is the speed of those loops. Setting up (numbering, assembly) is mostly looking things up and is left out.
use std::cell::Cell;

/* ---------- memory ---------- */
/// In the browser only: the native tools bring an allocator of their own.
#[cfg(target_arch = "wasm32")]
mod memory {
    use std::alloc::{GlobalAlloc, Layout, System};
    use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
    static USED: AtomicUsize = AtomicUsize::new(0);
    static MOST: AtomicUsize = AtomicUsize::new(0);
    static PAGES: AtomicUsize = AtomicUsize::new(0);
    /// The usual allocator with a count kept beside it.
    struct Counted;
    #[global_allocator] static ALLOC: Counted = Counted;
    #[inline(never)] fn took(bytes: usize) {
        let u = USED.load(Relaxed).wrapping_add(bytes); USED.store(u, Relaxed); if u > MOST.load(Relaxed) { MOST.store(u, Relaxed); }
        let p = core::arch::wasm32::memory_size::<0>(); if p != PAGES.load(Relaxed) { PAGES.store(p, Relaxed); unsafe { super::grew(p) } }
    }
    #[inline] fn gave(bytes: usize) { USED.store(USED.load(Relaxed).wrapping_sub(bytes), Relaxed); }
    unsafe impl GlobalAlloc for Counted {
        #[inline(never)] unsafe fn alloc(&self, l: Layout) -> *mut u8 { let p = System.alloc(l); if !p.is_null() { took(l.size()); } p }
        #[inline(never)] unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 { let p = System.alloc_zeroed(l); if !p.is_null() { took(l.size()); } p }
        #[inline(never)] unsafe fn dealloc(&self, p: *mut u8, l: Layout) { gave(l.size()); System.dealloc(p, l) }
        #[inline(never)] unsafe fn realloc(&self, p: *mut u8, l: Layout, n: usize) -> *mut u8 { let q = System.realloc(p, l, n); if !q.is_null() { gave(l.size()); took(n); } q }
    }
    pub fn restart() { MOST.store(USED.load(Relaxed), Relaxed); }
    pub fn most() -> f64 { MOST.load(Relaxed) as f64 }
}
#[cfg(not(target_arch = "wasm32"))]
mod memory { pub fn restart() {} pub fn most() -> f64 { 0.0 } }

/* ---------- speed ---------- */
#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "env")]
extern "C" {
    /// The page's clock, in milliseconds.
    fn clock() -> f64;
    /// The core's memory has grown to this many pages of 64 KB.
    fn grew(pages: usize);
}
#[cfg(not(target_arch = "wasm32"))]
unsafe fn clock() -> f64 { thread_local! { static T0: std::time::Instant = std::time::Instant::now(); } T0.with(|t| t.elapsed().as_secs_f64() * 1e3) }

thread_local! { static DEEP: Cell<u32> = const { Cell::new(0) }; static SINCE: Cell<f64> = const { Cell::new(0.0) }; static TIME: Cell<f64> = const { Cell::new(0.0) }; static OPS: Cell<f64> = const { Cell::new(0.0) }; }
/// Open while the solver's arithmetic runs. A span inside another one adds its operations to it and does not look at the clock.
pub struct Span(());
#[inline(never)] pub fn span() -> Span { DEEP.with(|d| { if d.get() == 0 { SINCE.with(|s| s.set(unsafe { clock() })); } d.set(d.get() + 1); }); Span(()) }
impl Drop for Span {
    #[inline(never)] fn drop(&mut self) { DEEP.with(|d| { d.set(d.get() - 1); if d.get() == 0 { let t = unsafe { clock() } - SINCE.with(|s| s.get()); TIME.with(|m| m.set(m.get() + t.max(0.0))); } }) }
}
/// Setting up in the middle of a span: until this is dropped the clock of the span stands still.
pub struct Aside(u32);
pub fn aside() -> Aside { DEEP.with(|d| { let was = d.get(); if was > 0 { TIME.with(|m| m.set(m.get() + (unsafe { clock() } - SINCE.with(|s| s.get())).max(0.0))); d.set(0); } Aside(was) }) }
impl Drop for Aside { fn drop(&mut self) { if self.0 > 0 { SINCE.with(|s| s.set(unsafe { clock() })); DEEP.with(|d| d.set(self.0)); } } }
/// n operations done. Outside a span nothing is added.
#[inline(never)] pub fn ops(n: f64) { if DEEP.with(|d| d.get()) > 0 { OPS.with(|o| o.set(o.get() + n)); } }
/// Factoring a dense symmetric matrix of n, m rows in all with those under it: every entry on and under the diagonal of the n columns.
#[inline] pub fn chol_ops(n: usize, m: usize) -> f64 { let (n, m) = (n as f64, m as f64); m * n * n - n * (n - 1.0) * (4.0 * n + 1.0) / 6.0 }

/* ---------- what the page reads ---------- */
/// A new run starts here: the operations and the time from nought, the most in use from what is in use now.
#[no_mangle] pub extern "C" fn meter_reset() { OPS.with(|o| o.set(0.0)); TIME.with(|t| t.set(0.0)); memory::restart(); }
/// Operations so far.
#[no_mangle] pub extern "C" fn meter_ops() -> f64 { OPS.with(|o| o.get()) }
/// Milliseconds they took, an open span included.
#[no_mangle] pub extern "C" fn meter_ms() -> f64 { TIME.with(|t| t.get()) + if DEEP.with(|d| d.get()) > 0 { (unsafe { clock() } - SINCE.with(|s| s.get())).max(0.0) } else { 0.0 } }
/// The most memory that was in use at once since `meter_reset`, in bytes.
#[no_mangle] pub extern "C" fn meter_most() -> f64 { memory::most() }

#[cfg(test)]
mod tests {
    use super::*;
    /// Counted entry by entry, as the factor does them.
    #[test]
    fn chol_ops_is_the_sum_over_the_columns() {
        for (n, m) in [(1, 1), (2, 2), (5, 5), (7, 19), (12, 12), (30, 100)] {
            let mut want = 0u64; for j in 0..n as u64 { for i in j..m as u64 { let _ = i; want += 2 * j + 1; } }
            assert_eq!(chol_ops(n, m), want as f64, "{n} {m}");
        }
    }
    #[test]
    fn only_spans_count() {
        meter_reset(); ops(5.0); assert_eq!(meter_ops(), 0.0);
        { let _a = span(); ops(3.0); { let _b = span(); ops(4.0); std::thread::sleep(std::time::Duration::from_millis(20)); } assert!(meter_ms() >= 19.0); }
        let t = meter_ms(); assert_eq!(meter_ops(), 7.0); assert!(t >= 19.0); std::thread::sleep(std::time::Duration::from_millis(5)); assert_eq!(meter_ms(), t);
        meter_reset(); assert_eq!((meter_ops(), meter_ms()), (0.0, 0.0));
        { let _a = span(); ops(1.0); { let _w = aside(); ops(100.0); std::thread::sleep(std::time::Duration::from_millis(30)); { let _f = span(); ops(10.0); } } ops(1.0); }
        assert_eq!(meter_ops(), 12.0); assert!(meter_ms() < 25.0, "{}", meter_ms());
    }
}
