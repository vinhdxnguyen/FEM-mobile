// The Auto range of the stresses and the pin on the highest one, on the plates, shells and solids and on the floater: what 99 % of the surface stays below against
// a sorted list, the rules for a peak and for a signed stress, that turning and cutting change no colour, the button Peak, the way to the pin and back, and the one
// range that the trained model and the solver share. Run with NODE_PATH set to a folder that holds jsdom and @napi-rs/canvas, after build.js.
'use strict';
const HS = require('./harnessS'), H3 = require('./harness3d'), H2 = require('./harness'), HOT = require('../src/hotspot.js');
let pass = 0, fail = 0;
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const rel = (a, b) => Math.abs(a - b) / Math.max(1e-30, Math.abs(b));
async function until(f, n) { for (let i = 0; i < (n || 1500); i++) { if (f()) return true; await new Promise((r) => setTimeout(r, 10)); } return false; }
const pick = (t, id, v) => { const s = t.doc.getElementById(id); s.value = v; s.dispatchEvent(new t.win.Event('change', { bubbles: true })); };
const mid = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], tapPin = (t) => { const p = mid(t.api().pin().box[0]); t.tapScreen(p[0], p[1]); t.frame(); };
const peak = (t, on, id) => { const b = t.doc.getElementById(id || 'bSPeak'); if (b.classList.contains('on') !== on) t.click('#' + b.id); t.texts.length = 0; t.frame(); };
const view = (t) => JSON.stringify([t.cam().az, t.cam().el, t.cam().s, t.cam().ox, t.cam().oy].map((v) => +v.toFixed(6)).concat(Object.values(t.S().clip)));

(async () => {
  // ---------- 1. the numbers ----------
  { let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 40; k++) {
      const n = 1 + Math.floor(rnd() * 5000), V = new Float32Array(n), W = new Float32Array(n), pow = 1 + 9 * rnd(), scale = Math.pow(10, 9 * rnd());
      for (let i = 0; i < n; i++) { V[i] = rnd() < 0.05 ? NaN : (rnd() < 0.5 ? -1 : 1) * scale * Math.pow(rnd(), pow); W[i] = rnd(); }
      const L = Array.from(V, (v, i) => [Math.abs(v), W[i]]).filter((q) => q[0] === q[0]).sort((a, b) => b[0] - a[0]); if (!L.length) continue;
      let left = 0.01 * L.reduce((a, q) => a + q[1], 0), i = 0; while (i < L.length - 1 && left >= L[i][1]) left -= L[i++][1];
      const q = HOT.below(V, W, n); ok(q >= L[i][0] * (1 - 1e-6) && q - L[i][0] <= 2e-7 * L[0][0] + 1e-6 * L[i][0], 'what 99 % stays below, as in a sorted list of ' + n, [q, L[i][0]].join(' '));
    }
    ok(HOT.below(new Float32Array(4), new Float32Array(4).fill(1), 4) === 0 && HOT.below(new Float32Array(4).fill(NaN), new Float32Array(4).fill(1), 4) === 0, 'nothing but zeros, or no values: 0'); }
  { // a closed box round the point needs a section; with its lid off it is seen from above
    const P = [], T = [], face = (a, b, c, d) => { const o = P.length / 3; P.push(...a, ...b, ...c, ...d); T.push(o, o + 1, o + 2, o, o + 2, o + 3); }, v = (x, y, z) => [x, y, z];
    face(v(-1, -1, -1), v(1, -1, -1), v(1, 1, -1), v(-1, 1, -1)); face(v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1)); face(v(-1, 1, -1), v(1, 1, -1), v(1, 1, 1), v(-1, 1, 1)); face(v(-1, -1, -1), v(-1, 1, -1), v(-1, 1, 1), v(-1, -1, 1)); face(v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), v(1, -1, 1));
    const q = () => ({ p: [0, 0, -0.9], n: null, d: HOT.dirOf(0.3, 0.2), size: 3.4, near: 0.05, box: [[-1, 1], [-1, 1], [-1, 1]], sets: [{ P, T: Int32Array.from(T), cut: true }] });
    const open = HOT.look(q()); ok(open && !open.clip && open.el > 0.8, 'with the lid off: seen from above, no section', JSON.stringify(open));
    face(v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)); const shut = HOT.look(q());
    ok(shut && shut.clip && shut.clip.sgn * (q().p[shut.clip.axis] - shut.clip.at) < 0 && HOT.dirOf(shut.az, shut.el)[shut.clip.axis] * shut.clip.sgn > 0.1 && shut.clip.axis === 2 && shut.clip.sgn === -1, 'closed: a section, looked at from the side it cuts away, which is the smallest part', JSON.stringify(shut)); }

  // ---------- 2. the plate with a hole ----------
  let t = HS.open({ calm: true, storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, id: 'hole', open: true, level: 1, mesh: false, field: 'vm' }) } }); await t.wait(20);
  t.api().solve(); t.texts.length = 0; t.frame();
  const R = t.win.FEMRange, f0 = { signed: false }, f1 = { signed: true };
  ok(R.scale(f0, 's', 'MPa', [0, 151], undefined, 100).cut && !R.scale(f0, 's', 'MPa', [0, 149], undefined, 100).cut && R.scale(f0, 's', 'MPa', [0, 140], undefined, 100, true).cut && !R.scale(f0, 's', 'MPa', [0, 134], undefined, 100, true).cut, 'a peak: above 1.5 times what 99 % stays below; while a slider moves it goes back only under 1.35');
  ok(JSON.stringify(R.scale(f1, 's', 'MPa', [-400, 90], undefined, 100).R) === '[-100,100]' && JSON.stringify(R.scale(f1, 's', 'MPa', [-120, 90], undefined, 100).R) === '[-120,120]' && JSON.stringify(R.scale(f1, 's', 'MPa', [-400, 90], 'full', 100).R) === '[-400,400]' && JSON.stringify(R.scale(f1, 's', 'MPa', [-400, 90], [1, 2], 100).R) === '[1,2]', 'signed: the same both ways, with 0 in the middle');
  let sc = t.api().scale(), hot = t.api().hot();
  ok(sc.cut && sc.how === 'auto' && rel(sc.R[1], 140.5e6) < 0.02 && rel(hot.d[1], 312.5e6) < 0.01, 'the scale ends at 140 MPa, the largest is 312', JSON.stringify(sc.R));
  // Peak is off at first: no pin, no text of it, and the highest place can be read with a tap
  { const b = t.doc.getElementById('bSPeak'), r = t.ui().result; ok(!b.hidden && !b.classList.contains('on') && b.getAttribute('aria-pressed') === 'false' && !t.api().pin() && !t.texts.some((q) => /tap to|^312 MPa$/.test(q)) && t.texts.indexOf('≥ 140 MPa') >= 0 && !t.texts.some((q) => /^Highest/.test(q)) && t.text('resSMax') === 'Largest stress 312 MPa', 'Peak is there and off: the scale has its ends alone, and the row its largest', t.texts.join('|'));
    let at = -1; for (let i = 0; i < t.ex().model.X.length / 3; i++) if (t.api().visible(i) && (at < 0 || t.ui().nodeVm[i] > t.ui().nodeVm[at])) at = i; const p = t.api().screen(at), was = view(t); t.tapScreen(p[0], p[1]); t.frame(); ok(t.ui().probe >= 0 && rel(t.ui().nodeVm[t.ui().probe], r.maxVm) < 1e-6 && view(t) === was, 'a tap on the highest place reads it, and the view stays'); t.ui().probe = -1;
    peak(t, true); ok(b.getAttribute('aria-pressed') === 'true' && !!t.api().pin(), 'a press shows the pin'); }
  ok(t.texts.indexOf('≥ 140 MPa') >= 0 && t.texts.indexOf('Highest 312 MPa') >= 0 && t.texts.indexOf('312 MPa') >= 0 && t.texts.indexOf('highest, tap to zoom in') >= 0, 'the scale says so, and the pin has the value', t.texts.join('|'));
  { const c = t.api().tints(); let red = 0; c.forEach((x) => { if (x === 1) red++; }); ok(red > 0 && red < 0.2 * c.length, 'only the peak is red', red + ' of ' + c.length); }
  const pin = t.api().pin(), ex = t.ex(), X = ex.model.X; ok(rel(pin.v, t.ui().result.maxVm) < 1e-6 && Math.abs(Math.hypot(X[3 * pin.i] , X[3 * pin.i + 1]) - Math.hypot(X[3 * t.ui().result.maxVmAt], X[3 * t.ui().result.maxVmAt + 1])) < 1e-6, 'the pin is where the largest stress is, or at its twin on another side');
  const c0 = Array.from(t.api().tints()), v0 = view(t);
  t.drag([200, 300], [120, 260]); t.click('#tSClip'); t.frame(); t.api().ui.rg.sync(); ok(JSON.stringify(t.api().scale().R) === JSON.stringify(sc.R) && Array.from(t.api().tints()).every((x, i) => x === c0[i]), 'turning the model and cutting it change no colour'); t.click('#tSClip'); t.click('#bSFit'); t.frame(); ok(view(t).slice(0, 40) === v0.slice(0, 40), 'fit goes back');
  // to the pin and back
  { const was = view(t), s0 = t.cam().s; tapPin(t); let p = t.api().pin(); ok(p.spot.seen && Math.abs(p.spot.x - 195) < 0.5 && Math.abs(p.spot.y - 280) < 0.5 && t.cam().s > 3 * s0, 'a tap brings it to the middle, seen and larger', JSON.stringify(p.spot) + t.cam().s / s0);
    ok(t.texts.indexOf('tap to go back') >= 0 && t.ui().probe === -1, 'its label offers the way back'); tapPin(t); ok(view(t) === was, 'and another tap goes back', view(t) + ' ' + was);
    tapPin(t); pick(t, 'resSField', 'xx'); t.frame(); ok(Array.from(t.texts.slice(-14)).some((q) => /^largest, |tap to go back/.test(q)), 'another stress has a pin of its own'); const q = t.api().pin(); if (!/go back/.test(t.texts.slice(-14).join())) tapPin(t); tapPin(t); ok(view(t) === was && !!q, 'from which the way back is still to the first view', view(t)); }
  // switched off on the way it goes back too, with the section, from any stress; and it takes no tap any more
  { pick(t, 'resSField', 'vm'); t.frame(); const was = view(t); tapPin(t); ok(view(t) !== was, 'at the pin'); const b = mid(t.api().pin().box[0]); peak(t, false); ok(view(t) === was && !t.ui().look && !t.api().pin() && !t.texts.some((q) => /tap to/.test(q)), 'Peak off: back to the view from before, and nothing of it left', view(t)); ok(!t.texts.some((q) => /^Highest/.test(q)), 'the scale no longer names the highest'); t.tapScreen(b[0], b[1]); t.frame(); ok(view(t) === was, 'and a tap there moves nothing'); t.ui().probe = -1;
    peak(t, true); tapPin(t); pick(t, 'resSField', 'u'); t.frame(); ok(!t.hidden('bSPeak'), 'with the movement on show it stays for the way back'); peak(t, false); ok(view(t) === was && t.hidden('bSPeak'), 'and goes then: the movement has none'); pick(t, 'resSField', 'vm'); ok(!t.hidden('bSPeak') && !t.api().pin(), 'back at a stress it is there, still off');
    t.drag([200, 300], [330, 260]); peak(t, true); ok(t.api().pin().spot.seen, 'after a turn it marks the one of the alike places that is seen'); t.click('#bSFit'); t.frame(); }
  // the row of Range
  pick(t, 'resSField', 'vm'); t.click('#rgSRangeBtn'); const on = (id) => t.doc.getElementById(id).classList.contains('on');
  ok(!t.hidden('rgSAuto') && on('rgSAuto') && !on('rgSFull') && Math.abs(+t.doc.getElementById('rgSMax').value - 140.5) < 2, 'Range has Auto, and it is on', t.doc.getElementById('rgSMax').value);
  t.click('#rgSFull'); t.texts.length = 0; t.frame(); ok(on('rgSFull') && !on('rgSAuto') && t.texts.indexOf('312 MPa') >= 0 && !t.texts.some((q) => /^≥|^Highest/.test(q)) && Math.abs(t.api().tints().reduce((a, b) => Math.max(a, b), 0) - 1) < 1e-6, 'Full range runs to the largest', t.texts.join('|'));
  t.doc.getElementById('rgSMax').value = '50'; t.click('#rgSApply'); ok(!on('rgSFull') && !on('rgSAuto') && t.api().scale().own, 'a typed range lights neither'); t.click('#rgSAuto'); ok(on('rgSAuto') && rel(t.api().scale().R[1], sc.R[1]) < 1e-9, 'Auto is one tap away');
  pick(t, 'resSField', 'u'); t.frame(); ok(t.hidden('rgSAuto') && !t.api().pin() && t.doc.getElementById('rgSFull').disabled, 'the movement keeps its full range and has no pin');
  // a signed stress
  pick(t, 'resSField', 'yy'); t.texts.length = 0; t.frame(); sc = t.api().scale(); ok(sc.cut && sc.R[0] === -sc.R[1] && t.texts.indexOf('0') >= 0 && t.texts.some((q) => /^Lowest -[\d.]+, highest [\d.]+$/.test(q)) && t.texts.some((q) => /^≤ -/.test(q)) === (sc.d[0] < sc.R[0]), 'σyy: both ways to the same size, 0 in the middle, and what the lowest and highest are', t.texts.join('|'));
  ok(rel(Math.abs(t.api().pin().v), Math.max(-sc.d[0], sc.d[1])) < 1e-6, 'its pin is on the largest size, with its sign'); peak(t, false); ok(t.texts.indexOf('0') >= 0 && t.texts.some((q) => /^[≤≥]/.test(q)) && !t.texts.some((q) => /^Lowest/.test(q)), 'with Peak off the scale has its ends and its 0 alone', t.texts.join('|')); peak(t, true);
  ok(t.errors.length === 0, 'without an error', t.errors.join('|')); t.close();

  // ---------- 3. the view goes there in steps, and a finger stops it ----------
  t = HS.open({ storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, id: 'hole', open: true, level: 0, mesh: false, field: 'vm' }) } }); await t.wait(20); t.api().solve(); t.ui().anim = 1; peak(t, true);
  { const s0 = t.cam().s, p = mid(t.api().pin().box[0]); t.tapScreen(p[0], p[1]); await t.wait(120); t.frame(); const s1 = t.cam().s; await t.wait(600); t.frame(); const s2 = t.cam().s; ok(s1 > s0 && s1 < s2 && Math.abs(t.api().pin().spot.x - 195) < 1, 'half a second on the way', [s0, s1, s2].join()); ok(t.api().buffers().bw > 300, 'and sharp when it is there', t.api().buffers().bw);
    const b = mid(t.api().pin().box[0]); t.tapScreen(b[0], b[1]); await t.wait(100); t.frame(); t.drag([60, 500], [70, 500]); const s3 = t.cam().s; await t.wait(500); t.frame(); ok(t.cam().s === s3 && s3 < s2, 'a finger on the picture stops it where it is', [s2, s3, t.cam().s].join()); }
  t.close();

  // ---------- 4. inside the floater: a section opens it ----------
  t = HS.open({ calm: true, storage: { 'femmobile3s.v1': JSON.stringify({ v: 1, id: 'inside', open: true, level: 0, mesh: false, field: 'vm' }) } }); await t.wait(20); t.api().solve(); peak(t, true);
  { const was = view(t), h = t.api().hot(), r = t.ui().result; ok(h.d[1] > r.maxVm * 1.001 && rel(t.api().pin().v, h.d[1]) < 1e-6 && t.api().pin().k === 's', 'the largest is in a stiffener, and the pin is on it'); ok(/^Largest stress in the plates /.test(t.text('resSMax')), 'the row says that its number is for the plates', t.text('resSMax'));
    ok(!t.api().pin().spot.seen && t.texts.indexOf('highest, hidden: tap to see') >= 0, 'hidden, and it says so'); tapPin(t); ok(t.S().clip.on && t.api().pin().spot.seen && /section plane opens/.test(t.text('toastS')), 'the section shows it', JSON.stringify(t.S().clip)); tapPin(t); ok(view(t) === was, 'and goes again with it', view(t));
    tapPin(t); ok(t.S().clip.on, 'cut open once more'); peak(t, false); ok(view(t) === was && !t.S().clip.on, 'Peak off closes the section it opened', view(t)); peak(t, true); }
  { const h = JSON.stringify([t.S().clip, t.cam().s]); tapPin(t); ok(t.S().clip.on, 'on the way to the pin again'); t.api().pick('hull'); ok(!t.S().clip.on, 'another example does not start cut open'); t.api().pick('inside'); t.api().solve(); t.frame(); tapPin(t); t.api().close(); ok(!JSON.parse(t.win.localStorage.getItem('femmobile3s.v1')).clip.on && !!h, 'nor does the next visit'); ok(!/peak/i.test(t.win.localStorage.getItem('femmobile3s.v1')), 'and Peak is off again then'); }
  ok(t.errors.length === 0, 'without an error', t.errors.join('|')); t.close();

  // ---------- 5. the trained model and the solver share one range ----------
  const line = () => t.text('mlLine'), checked = () => until(() => /^Model against solver/.test(line()));
  for (const id of ['mlplate', 'mlfloater']) {
    t = HS.open({ hash: '#' + id, calm: true }); await t.wait(20); if (id === 'mlfloater') { t.api().level(1); } t.frame(); t.click('#bMLPredict'); ok(!t.hidden('bSPeak') && !t.api().pin(), id + ': Peak is off'); peak(t, true);
    const A = t.api().scale(), pa = t.api().pin(), h = t.api().hot(); ok(A.cut === (id === 'mlfloater'), id + ': a peak in the floater, none in the plate', JSON.stringify(A.R)); ok(await checked(), id + ': the solver checks it');
    t.click('[data-ml="fe"]'); t.frame(); const B = t.api().scale(), pb = t.api().pin(), hb = t.api().hot(); ok(hb.d[1] !== h.d[1], id + ': two answers'); ok(A.cut ? A.R[1] === B.R[1] : B.R[1] === Math.max(h.d[1], hb.d[1]), id + ': Solver keeps the range of Model', [A.R[1], B.R[1]].join()); ok(pa.i === pb.i && pa.k === pb.k, id + ': and the pin stays', [pa.i, pb.i].join());
    t.click('[data-ml="ml"]'); ok(t.api().scale().R[1] === B.R[1], id + ': and back');
    if (!t.ui().rg.isOpen()) t.click('#rgSRangeBtn'); t.click('#rgSFull'); const F1 = t.api().scale().R[1]; t.click('[data-ml="fe"]'); ok(t.api().scale().R[1] === F1 && F1 === Math.max(h.d[1], hb.d[1]), id + ': so does Full range', F1); t.click('#rgSAuto');
    t.click('[data-ml="diff"]'); t.texts.length = 0; t.frame(); const D = t.api().scale(); ok(D.R[1] < 0.2 * B.R[1] && D.d[1] < 0.2 * hb.d[1] && t.texts.some((q) => /^largest error/.test(q)), id + ': Difference has its own', JSON.stringify(D.R));
    t.doc.getElementById('rgSMax').value = '1'; t.click('#rgSApply'); t.click('[data-ml="ml"]'); ok(!t.api().scale().own, id + ': a range typed for Difference is for that alone');
    // the slider: the colours go on without a jump, and the pin stays on its member
    const key = id === 'mlplate' ? 't' : 't1', vals = id === 'mlplate' ? [0.021, 0.022, 0.023] : [0.033, 0.034, 0.035]; let last = t.api().scale(), jump = 0, moved = 0;
    for (const v of vals) { t.win.FEMMLUI.move(key, v); t.frame(); const s = t.api().scale(), p = t.api().pin(); if (s.cut !== last.cut || rel(s.R[1], last.R[1]) > 0.15) jump++; if (p.i !== pa.i) moved++; last = s; } ok(!jump && !moved && t.ui().result.kind === 'ml', id + ': with the slider the scale goes on smoothly', jump + ' ' + moved);
    ok(t.errors.length === 0, id + ': without an error', t.errors.join('|')); t.close();
  }

  // ---------- 6. the 3D floater ----------
  t = H3.open({ calm: true }); await t.wait(60); if (!t.ui().on) { t.click('#pl3'); await t.wait(80); } t.click('#b3Solve'); t.frame(); ok(!t.api().pin() && t.hidden('b3Peak'), 'floater: no pin and no Peak on the movement');
  pick(t, 'res3Field', 'vm'); t.texts.length = 0; t.frame(); ok(!t.hidden('b3Peak') && !t.api().pin() && !t.texts.some((q) => /tap to/.test(q)), 'floater: Peak is there and off');
  for (const f of ['vm', 'xx', 'tau', 'p1', 'p3']) { pick(t, 'res3Field', f); const line = () => t.texts.some((q) => /^Highest|^Lowest .*, highest/.test(q)), cut = t.api().scale().cut; peak(t, false, 'b3Peak'); const a = line(); peak(t, true, 'b3Peak'); ok(!a && line() === cut, 'floater ' + f + ': the scale names the highest with Peak alone', [a, line(), cut].join()); } pick(t, 'res3Field', 'vm');
  peak(t, true, 'b3Peak'); ok(!!t.api().pin(), 'floater: a press shows the pin');
  { const was = view(t); tapPin(t); ok(view(t) !== was, 'floater: at the pin'); peak(t, false, 'b3Peak'); ok(view(t) === was && !t.api().pin() && !t.ui().look, 'floater: Peak off goes back', view(t)); peak(t, true, 'b3Peak'); }
  for (const f of ['vm', 'xx', 'tau', 'p1', 'p3']) {
    pick(t, 'res3Field', f); t.texts.length = 0; t.frame(); const s = t.api().scale(), m = Math.max(-s.d[0], s.d[1]), q = t.ui().ss.q, p = t.api().pin();
    ok(s.how === 'auto' && q > 0 && q <= m && s.cut === (m > 1.5 * q) && rel(s.R[1], s.cut ? q : m) < 1e-9, 'floater ' + f + ': Auto', [q, m, s.R[1]].join()); ok(p && rel(Math.abs(p.v), m) < 1e-9, 'floater ' + f + ': the pin has the largest'); if (s.f.signed) ok(t.texts.indexOf('0') >= 0, 'floater ' + f + ': 0 stands in the middle', t.texts.join('|'));
    const was = view(t); tapPin(t); ok(Math.abs(t.api().pin().spot.x - 195) < 1 && t.cam().s > JSON.parse(was)[2], 'floater ' + f + ': the view goes there'); tapPin(t); ok(view(t) === was, 'floater ' + f + ': and back', view(t) + was);
  }
  t.click('#rg3RangeBtn'); ok(!t.hidden('rg3Auto'), 'floater: Auto is in its Range'); ok(t.errors.length === 0, 'floater: without an error', t.errors.join('|')); t.close();

  // ---------- 7. the 2D sketch is as it was ----------
  t = H2.open(); await t.wait(100); t.api().example('cantilever'); t.click('#bSolve'); await t.wait(900); pick(t, 'resField', 'bend'); t.click('#rgRangeBtn'); ok(t.hidden('rgAuto') && t.doc.getElementById('rgFull').disabled && t.doc.getElementById('rgMax').value === '205.9', '2D keeps its full range'); t.close();
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
