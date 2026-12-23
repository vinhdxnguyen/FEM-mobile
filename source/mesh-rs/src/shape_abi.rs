//! What JavaScript calls to read a shape from an STL file and mesh it.
use crate::abi::{clear_out, put, sl};
use crate::{cells, geom::*, hexmesh, skinmesh, stl};
use std::cell::RefCell;

thread_local! { static SOUP: RefCell<Vec<f64>> = RefCell::new(Vec::new()); static SHAPE: RefCell<Option<Surface>> = RefCell::new(None); }

/// Read an STL file, binary or text. Gives how many triangles it holds, -1 when it is none.
#[no_mangle] pub unsafe extern "C" fn stl_open(p: *const u8, n: usize) -> i32 {
    SHAPE.with(|s| *s.borrow_mut() = None); match stl::read(sl(p, n)) { Some(v) => { let c = v.len() / 9; SOUP.with(|s| *s.borrow_mut() = v.iter().map(|&q| q as f64).collect()); c as i32 } None => { SOUP.with(|s| *s.borrow_mut() = Vec::new()); -1 } }
}
/// The same from triangles that are at hand: n numbers, nine a triangle.
#[no_mangle] pub unsafe extern "C" fn shape_put(p: *const f64, n: usize) { SHAPE.with(|s| *s.borrow_mut() = None); SOUP.with(|s| *s.borrow_mut() = sl(p, n).to_vec()); }
/// Join the triangles into a surface, every length times `scale`; corners closer than `tol` of its size are one. Slot 0 the corners, slot 1 the triangles, slot 2
/// [triangles, open sides, sides with more than two triangles, separate parts, triangles turned round, triangles dropped, length of the open rim, volume, area, low corner (3), high corner (3)].
#[no_mangle] pub extern "C" fn shape_join(tol: f64, scale: f64) -> i32 {
    clear_out(); let soup: Vec<f64> = SOUP.with(|s| s.borrow().iter().map(|v| v * scale).collect()); if soup.is_empty() || soup.iter().any(|v| !v.is_finite()) { return 0; }
    let (lo, hi) = soup.chunks(3).fold(([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]), |mut b, p| { for k in 0..3 { b.0[k] = b.0[k].min(p[k]); b.1[k] = b.1[k].max(p[k]); } b }); if !(dist(lo, hi) > 0.0) { return 0; }
    let (v, t, r) = stl::join(&soup, tol * dist(lo, hi)); if t.is_empty() { return 0; } let s = Surface::new(v, t);
    put(0, s.v.iter().flat_map(|p| *p).collect()); put(1, s.t.iter().flat_map(|q| q.map(|i| i as f64)).collect());
    let mut o = vec![r.triangles as f64, r.open as f64, r.crowded as f64, r.parts as f64, r.turned as f64, r.dropped as f64, r.rim, s.volume(), s.area()]; o.extend(lo); o.extend(hi); put(2, o);
    let n = s.t.len() as i32; SHAPE.with(|q| *q.borrow_mut() = Some(s)); n
}
/// How thick the shape is, measured straight in from the middle of each of its triangles. Slot 0 the thickness there (`most` where it is more), slot 1 the triangles' areas.
#[no_mangle] pub extern "C" fn shape_thick(most: f64) {
    clear_out(); SHAPE.with(|q| if let Some(s) = q.borrow().as_ref() {
        let mut th = Vec::with_capacity(s.t.len()); let mut ar = Vec::with_capacity(s.t.len());
        for i in 0..s.t.len() { let [a, b, c] = s.tri(i); let n = s.normal(i); let p = mul(add(add(a, b), c), 1.0 / 3.0); ar.push(0.5 * len(s.wide(i))); th.push(s.across(p, mul(n, -1.0), most, i as u32)); }
        put(0, th); put(1, ar);
    });
}
/// Fill the shape with cells of `size`; an edge of it is kept where the surface turns by `turn` radians or more. 0, or 1 for too many cells, 2 for nothing inside. Slot 0 the nodes (those of the cells' corners first, then the middles of sides), slot 1 the rows of eight
/// corners, slot 2 the middles, twelve a cell (its first corner where a side has none), slot 3 how well each cell is shaped, slot 4 [corners' nodes, cells, bricks, wedges, pyramids,
/// tetrahedra, volume of the bricks, volume of all, pieces left out, peeled off, mended, cells that reach across a gap].
#[no_mangle] pub extern "C" fn shape_fill(size: f64, most: usize, turn: f64) -> i32 {
    clear_out(); SHAPE.with(|q| { let q = q.borrow(); let s = match q.as_ref() { Some(s) => s, None => return 2 };
        let mut m = match hexmesh::fill(s, &hexmesh::Want { size, most, turn }) { Ok(m) => m, Err(hexmesh::Fault::TooMany(_)) => return 1, Err(hexmesh::Fault::Nothing) => return 2 };
        let nc = m.x.len(); let (mut c, mut vh, mut va) = ([0usize; 9], 0.0, 0.0); let mut good = Vec::with_capacity(m.rows.len()); let mut bridged = 0;
        for r in &m.rows { let k = cells::kind(r); let p = cells::place(&m.x, r); let v = cells::volume(&p, k); c[k] += 1; va += v; if k == cells::HEX { vh += v; } good.push(cells::shape(&p, k));
            let l = cells::seats(k); let mut o = [0.0; 3]; for &q in l { o = add(o, m.x[r[q] as usize]); } let o = mul(o, 1.0 / l.len() as f64); if s.near(o, 0.15 * size).is_none() && s.near(o, 1.5 * size).is_some() && s.winds(o, 1e-6 * size) <= 0 { bridged += 1; } }
        let rows = hexmesh::with_middles(&mut m.x, &m.rows);
        put(0, m.x.iter().flat_map(|p| *p).collect()); put(1, m.rows.iter().flat_map(|r| r.map(|v| v as f64)).collect()); put(2, rows.iter().flat_map(|r| r[8..].iter().map(|&v| v as f64)).collect()); put(3, good);
        put(4, vec![nc as f64, m.rows.len() as f64, c[8] as f64, c[6] as f64, c[5] as f64, c[4] as f64, vh, va, m.left_out as f64, m.peeled as f64, m.mended as f64, bridged as f64]); 0
    })
}

/// The surface of the shape as faces of four corners, and of three where it must be, for walls thinner than the cells. 0, 1 or 2 as `shape_fill`. Slot 0 the nodes, slot 1 the
/// faces, four nodes each as seen from outside (the last twice for three corners), slot 2 how square each is.
#[no_mangle] pub extern "C" fn shape_skin(size: f64, most: usize, turn: f64) -> i32 {
    clear_out(); SHAPE.with(|q| { let q = q.borrow(); let s = match q.as_ref() { Some(s) => s, None => return 2 };
        let m = match hexmesh::fill(s, &hexmesh::Want { size, most, turn }) { Ok(m) => m, Err(hexmesh::Fault::TooMany(_)) => return 1, Err(hexmesh::Fault::Nothing) => return 2 };
        let cs = hexmesh::Creases::new(s, size, turn); let k = skinmesh::sheet(s, &cs, &m, size); drop(m);
        put(2, skinmesh::shapes(&k)); put(0, k.x.iter().flat_map(|p| *p).collect()); put(1, k.q.iter().flat_map(|r| r.map(|v| v as f64)).collect()); 0
    })
}
