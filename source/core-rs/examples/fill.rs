// Fills drawn shapes with cells and says what came out (native build, for tuning only).
// Usage: fill <box|turned|ball|pipe|ring|cone|elbow|file.stl> <cell size> [file to write the mesh to]
use femcore::cells::*; use femcore::geom::*; use femcore::hexmesh::*; use femcore::stl;
use std::time::Instant;
const PI: f64 = std::f64::consts::PI;
fn quad(s: &mut Vec<f64>, a: V3, b: V3, c: V3, d: V3) { for p in [a, b, c, a, c, d] { s.extend(p); } }
/// a surface turned about z: the outline (r, z) from bottom to top, m steps round
fn turned(out: &[[f64; 2]], m: usize, closed: bool) -> Vec<f64> { let mut s = Vec::new(); let n = out.len(); for i in 0..if closed { n } else { n - 1 } { let (p, q) = (out[i], out[(i + 1) % n]); for j in 0..m { let (a, b) = (2.0 * PI * j as f64 / m as f64, 2.0 * PI * ((j + 1) % m) as f64 / m as f64); let f = |q: [f64; 2], t: f64| [q[0] * t.cos(), q[0] * t.sin(), q[1]]; quad(&mut s, f(p, a), f(p, b), f(q, b), f(q, a)); } } s }
pub fn turn(p: V3, a: f64, b: f64) -> V3 { let q = [p[0] * a.cos() - p[1] * a.sin(), p[0] * a.sin() + p[1] * a.cos(), p[2]]; [q[0] * b.cos() + q[2] * b.sin(), q[1], -q[0] * b.sin() + q[2] * b.cos()] }
fn bx(l: V3) -> Vec<f64> { let v = |i: usize| [if i & 1 > 0 { l[0] } else { 0.0 }, if i & 2 > 0 { l[1] } else { 0.0 }, if i & 4 > 0 { l[2] } else { 0.0 }]; let mut s = Vec::new(); for q in [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]] { for i in q { s.extend(v(i)); } } s }
pub fn shape_of(k: &str) -> Vec<f64> {
    match k {
        "box" => bx([4.0, 1.0, 1.0]),
        "turned" => bx([4.0, 1.0, 1.0]).chunks(3).flat_map(|p| turn([p[0], p[1], p[2]], 0.5, 0.35)).collect(),
        "ball" => { let o: Vec<[f64; 2]> = (0..=48).map(|i| { let t = PI * i as f64 / 48.0; [if i == 0 || i == 48 { 0.0 } else { t.sin() }, -t.cos()] }).collect(); turned(&o, 96, false) }
        "pipe" => turned(&[[0.6, 0.0], [1.0, 0.0], [1.0, 3.0], [0.6, 3.0]], 96, true),
        "cone" => turned(&[[0.0, 0.0], [1.0, 0.0], [0.4, 2.0], [0.0, 2.0]], 96, false),
        "ring" => { let o: Vec<[f64; 2]> = (0..32).map(|i| { let t = 2.0 * PI * i as f64 / 32.0; [1.0 + 0.35 * t.cos(), 0.35 * t.sin()] }).collect(); turned(&o, 96, true) }
        f => { let b = std::fs::read(f).expect("file"); stl::read(&b).expect("not an STL file").iter().map(|&v| v as f64).collect() }
    }
}
fn main() {
    let a: Vec<String> = std::env::args().collect(); let h: f64 = a[2].parse().unwrap(); let soup = shape_of(&a[1]);
    let t = Instant::now(); let (lo, hi) = soup.chunks(3).fold(([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]), |mut b, p| { for k in 0..3 { b.0[k] = b.0[k].min(p[k]); b.1[k] = b.1[k].max(p[k]); } b });
    let (v, tr, rep) = stl::join(&soup, 1e-6 * dist(lo, hi)); let s = Surface::new(v, tr); println!("{:?}  volume {:.6}  read in {:.3} s", rep, s.volume(), t.elapsed().as_secs_f64());
    let t = Instant::now(); let m = match fill(&s, &Want { size: h, most: 4_000_000, turn: stl::TURN }) { Ok(m) => m, Err(e) => { println!("{:?}", e); return; } }; let sec = t.elapsed().as_secs_f64();
    let (mut n, mut vk, mut hist, mut low, mut sum) = ([0usize; 9], [0.0; 9], [0usize; 11], f64::INFINITY, 0.0);
    for r in &m.rows { let k = kind(r); let p = place(&m.x, r); let q = shape(&p, k); n[k] += 1; vk[k] += volume(&p, k); low = low.min(q); sum += q; hist[if q <= 0.0 { 10 } else { (q * 9.999) as usize }] += 1; }
    let vt: f64 = vk.iter().sum(); let ne = m.rows.len();
    println!("{} cells, {} nodes ({} unknowns) in {:.3} s; pieces {}, left out {}, peeled {}, mended {}", ne, m.x.len(), 3 * m.x.len(), sec, m.pieces, m.left_out, m.peeled, m.mended);
    println!("bricks {} ({:.1} % by count, {:.1} % by volume), wedges {}, pyramids {}, tetrahedra {}", n[8], 100.0 * n[8] as f64 / ne as f64, 100.0 * vk[8] / vt, n[6], n[5], n[4]);
    println!("volume {:.6} ({:+.3} %)  shape: worst {:.3}, mean {:.3}, by tenths {:?} folded {}", vt, 100.0 * (vt / s.volume() - 1.0), low, sum / ne as f64, &hist[..10], hist[10]);
    if std::env::var("BAD").is_ok() { bad(&m); }
    // how far the drawing lies from the skin of the mesh
    let sk = skin(&m.rows); let mut st = Vec::new(); for (e, f) in &sk { let r = &m.rows[*e as usize]; let q = faces(kind(r))[*f as usize]; st.push([r[q[0]], r[q[1]], r[q[2]]]); if q[2] != q[3] { st.push([r[q[0]], r[q[2]], r[q[3]]]); } }
    let ms = Surface::new(m.x.clone(), st); let (mut far, mut mean, mut w) = (0f64, 0.0, 0.0);
    for i in 0..s.t.len() { let [a, b, c] = s.tri(i); let ar = len(s.wide(i)); let k = ((ar.sqrt() / h).ceil() as usize).clamp(1, 40); for u in 0..k { for v in 0..k - u { let (x, y) = ((u as f64 + 0.33) / k as f64, (v as f64 + 0.33) / k as f64); let p = add(a, add(mul(sub(b, a), x), mul(sub(c, a), y))); let d = ms.near(p, 1e9).unwrap().2; far = far.max(d); mean += d * ar / (k * k) as f64; w += ar / (k * k) as f64; } } }
    println!("skin: {} faces ({} of four corners), the drawing is {:.3} cells from it on average, {:.3} at most; volume by the skin {:.6}", sk.len(), sk.iter().filter(|(e, f)| { let q = faces(kind(&m.rows[*e as usize]))[*f as usize]; q[2] != q[3] }).count(), mean / w / h, far / h, ms.volume());
    if let Some(f) = a.get(3) { let mut o = String::new(); o += &format!("{} {}\n", m.x.len(), ne); for p in &m.x { o += &format!("{} {} {}\n", p[0], p[1], p[2]); } for r in &m.rows { o += &r.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(" "); o += "\n"; } std::fs::write(f, o).unwrap(); }
}
#[allow(dead_code)] pub fn bad(m: &Solid) { let sk = skin(&m.rows); for (e, r) in m.rows.iter().enumerate() { let k = kind(r); let p = place(&m.x, r); let q = shape(&p, k); if q < 0.12 { println!("  cell {} kind {} shape {:.3} volume {:.2e} on {:?} outside faces {}", e, k, q, volume(&p, k), seats(k).iter().map(|&s| m.on[r[s] as usize]).collect::<Vec<_>>(), sk.iter().filter(|f| f.0 == e as u32).count()); } } }
