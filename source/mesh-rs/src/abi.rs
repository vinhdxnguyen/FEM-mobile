//! Memory for JavaScript, and the numbered slots that results are read from, as core-rs/src/abi.rs has them.
use std::cell::RefCell;
thread_local! { static OUT: RefCell<Vec<Vec<f64>>> = RefCell::new(Vec::new()); }
pub fn put(slot: usize, v: Vec<f64>) { OUT.with(|o| { let mut o = o.borrow_mut(); while o.len() <= slot { o.push(Vec::new()); } o[slot] = v; }); }
pub fn clear_out() { OUT.with(|o| o.borrow_mut().iter_mut().for_each(|v| *v = Vec::new())); }
pub unsafe fn sl<'a, T>(p: *const T, n: usize) -> &'a [T] { if n == 0 { &[] } else { std::slice::from_raw_parts(p, n) } }
#[no_mangle] pub extern "C" fn out_ptr(slot: usize) -> *const f64 { OUT.with(|o| o.borrow().get(slot).map(|v| v.as_ptr()).unwrap_or(std::ptr::null())) }
#[no_mangle] pub extern "C" fn out_len(slot: usize) -> usize { OUT.with(|o| o.borrow().get(slot).map(|v| v.len()).unwrap_or(0)) }
#[no_mangle] pub extern "C" fn out_clear() { clear_out(); }
#[no_mangle] pub extern "C" fn walloc(bytes: usize) -> *mut u8 { let mut v: Vec<u64> = Vec::with_capacity((bytes + 7) / 8 + 1); let p = v.as_mut_ptr() as *mut u8; std::mem::forget(v); p }
#[no_mangle] pub unsafe extern "C" fn wfree(p: *mut u8, bytes: usize) { drop(Vec::from_raw_parts(p as *mut u64, 0, (bytes + 7) / 8 + 1)); }
