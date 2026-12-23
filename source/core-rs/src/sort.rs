//! A small stable sort. The library's own is quicker on large lists, but every kind of list sorted with it adds some five kilobytes to the core; this adds a few hundred bytes.

/// Sorts v so that `before(a, b)` never holds for a later a and an earlier b; equal entries keep their order. Runs of eight are put in order one by one, then merged in twos.
pub fn by<T: Copy>(v: &mut [T], before: impl Fn(&T, &T) -> bool) {
    let n = v.len(); for r in v.chunks_mut(8) { for i in 1..r.len() { let q = r[i]; let mut j = i; while j > 0 && before(&q, &r[j - 1]) { r[j] = r[j - 1]; j -= 1; } r[j] = q; } }
    if n <= 8 { return; }
    let mut t = v.to_vec(); let mut w = 8; let mut there = false;
    while w < n { if there { merge(&t, v, w, &before); } else { merge(v, &mut t, w, &before); } there = !there; w *= 2; }
    if there { v.copy_from_slice(&t); }
}
fn merge<T: Copy>(a: &[T], o: &mut [T], w: usize, before: &impl Fn(&T, &T) -> bool) {
    let n = a.len(); let mut s = 0;
    while s < n { let (m, e) = ((s + w).min(n), (s + 2 * w).min(n)); let (mut i, mut j) = (s, m); for q in o[s..e].iter_mut() { *q = if j == e || (i < m && !before(&a[j], &a[i])) { i += 1; a[i - 1] } else { j += 1; a[j - 1] }; } s = e; }
}
/// In rising order.
pub fn up<T: Copy + PartialOrd>(v: &mut [T]) { by(v, |a, b| a < b) }

#[cfg(test)]
mod tests {
    #[test]
    fn it_sorts_and_keeps_the_order_of_equals() {
        let mut s = 7u64; let mut rnd = move || { s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (s >> 40) as u32 };
        for n in [0usize, 1, 2, 7, 8, 9, 16, 17, 100, 1023, 5000] {
            let v: Vec<(u32, usize)> = (0..n).map(|i| (rnd() % 50, i)).collect(); let (mut a, mut b) = (v.clone(), v); super::by(&mut a, |x, y| x.0 < y.0); b.sort_by_key(|q| q.0); assert_eq!(a, b);
            let mut c: Vec<u32> = (0..n).map(|_| rnd()).collect(); let mut d = c.clone(); super::up(&mut c); d.sort(); assert_eq!(c, d);
        }
    }
}
