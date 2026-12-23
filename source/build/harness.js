// Loads the built page in jsdom with a real 2D canvas behind it, and gives helpers that act like a finger.
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { createCanvas } = require('@napi-rs/canvas');

// Text drawn on a canvas is kept, so that a test can read a label such as the value on a color bar.
const texts = [];
function logText(g) {
  if (!g.__logged) { const ft = g.fillText; g.fillText = function (s) { texts.push(String(s)); if (texts.length > 600) texts.shift(); return ft.apply(g, arguments); }; g.__logged = true; }
  return g;
}
function open(opts) {
  opts = opts || {};
  const W = opts.w || 390, H = opts.h || 560, TOP = opts.top === undefined ? 52 : opts.top, DPR = opts.dpr || 2;
  const html = fs.readFileSync(opts.file || path.join(__dirname, 'dist/index.html'), 'utf8');
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e && e.stack || e)));
  vc.on('error', (e) => errors.push('console.error: ' + e));
  let surface = null;
  // opts.each: every canvas of the page has a surface of its own, and one can be drawn on another. Without it all share one, which is enough for a page that shows one canvas at a time.
  const own = new Map();
  function surfaceOf(el) {
    let c = own.get(el);
    if (!c) {
      c = createCanvas(el.width || 300, el.height || 150); own.set(el, c);
      Object.defineProperty(el, 'width', { get: () => c.width, set: (v) => { c.width = v; }, configurable: true });
      Object.defineProperty(el, 'height', { get: () => c.height, set: (v) => { c.height = v; }, configurable: true });
      const g = c.getContext('2d'), put = g.drawImage; g.drawImage = function (im) { return put.apply(g, [own.get(im) || im].concat(Array.prototype.slice.call(arguments, 1))); };
    }
    return c;
  }
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://app.test/', virtualConsole: vc,
    beforeParse(window) {
      window.devicePixelRatio = DPR;
      if (opts.before) opts.before(window);   // for a test that adds something a browser has and jsdom lacks
      if (opts.storage) Object.keys(opts.storage).forEach((k) => window.localStorage.setItem(k, opts.storage[k]));
      if (opts.dark !== undefined) window.matchMedia = () => ({ matches: !!opts.dark, addEventListener() {}, addListener() {} });
      window.Element.prototype.getBoundingClientRect = function () {
        if (this.id === 'stage' || this.id === 'cv') return { left: 0, top: TOP, right: W, bottom: TOP + H, width: W, height: H, x: 0, y: TOP };
        return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
      };
      window.HTMLCanvasElement.prototype.getContext = function () {
        if (opts.each) return logText(surfaceOf(this).getContext('2d'));
        if (!surface) {
          surface = createCanvas(300, 150);
          const el = this;
          Object.defineProperty(el, 'width', { get: () => surface.width, set: (v) => { surface.width = v; }, configurable: true });
          Object.defineProperty(el, 'height', { get: () => surface.height, set: (v) => { surface.height = v; }, configurable: true });
        }
        return logText(surface.getContext('2d'));
      };
    }
  });
  const win = dom.window, doc = win.document;
  const cv = doc.getElementById('cv');
  const api = () => win.FEMSketch;
  function ev(type, id, x, y, extra) {
    const e = new win.MouseEvent(type, Object.assign({ bubbles: true, cancelable: true, clientX: x, clientY: y + TOP, button: 0 }, extra || {}));
    Object.defineProperty(e, 'pointerId', { value: id });
    Object.defineProperty(e, 'pointerType', { value: 'touch' });
    Object.defineProperty(e, 'isPrimary', { value: extra && extra.primary !== undefined ? extra.primary : id === 1 });
    cv.dispatchEvent(e);
  }
  const t = {
    win, doc, errors, W, H, texts,
    api, S: () => api().state(), ui: () => api().ui, view: () => api().view,
    w2s(p) { const v = api().view; return [v.ox + p[0] * v.s, v.oy - p[1] * v.s]; },
    // one finger stroke through screen points
    strokeScreen(pts) { ev('pointerdown', 1, pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ev('pointermove', 1, pts[i][0], pts[i][1]); const l = pts[pts.length - 1]; ev('pointerup', 1, l[0], l[1]); },
    strokeWorld(pts) { t.strokeScreen(pts.map((p) => t.w2s(p))); },
    tapWorld(p, off) { const s = t.w2s(p); off = off || [0, 0]; ev('pointerdown', 1, s[0] + off[0], s[1] + off[1]); ev('pointerup', 1, s[0] + off[0], s[1] + off[1]); },
    tapScreen(x, y) { ev('pointerdown', 1, x, y); ev('pointerup', 1, x, y); },
    drag(a, b) { ev('pointerdown', 1, a[0], a[1]); for (let i = 1; i <= 8; i++) ev('pointermove', 1, a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8); ev('pointerup', 1, b[0], b[1]); },
    pinch(a0, b0, a1, b1) {
      ev('pointerdown', 1, a0[0], a0[1]); ev('pointerdown', 2, b0[0], b0[1]);
      for (let i = 1; i <= 6; i++) { const k = i / 6; ev('pointermove', 1, a0[0] + (a1[0] - a0[0]) * k, a0[1] + (a1[1] - a0[1]) * k); ev('pointermove', 2, b0[0] + (b1[0] - b0[0]) * k, b0[1] + (b1[1] - b0[1]) * k); }
      ev('pointerup', 1, a1[0], a1[1]); ev('pointerup', 2, b1[0], b1[1]);
    },
    rawEv: ev,
    click(sel) { const el = typeof sel === 'string' ? doc.querySelector(sel) : sel; if (!el) throw new Error('no element ' + sel); el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true })); },
    clickText(scope, text) { const b = Array.from(doc.querySelectorAll(scope + ' button')).find((x) => x.textContent.trim() === text); if (!b) throw new Error('no button "' + text + '" in ' + scope); t.click(b); },
    setInput(id, v, evName) { const el = doc.getElementById(id); el.value = String(v); el.dispatchEvent(new win.Event(evName || 'input', { bubbles: true })); },
    text(id) { return doc.getElementById(id).textContent; },
    hidden(id) { return doc.getElementById(id).hidden; },
    buttons(scope) { return Array.from(doc.querySelectorAll(scope + ' button')).filter((b) => !b.hidden).map((b) => b.textContent.trim()); },
    canvas(id) { return opts.each ? surfaceOf(doc.getElementById(id)) : surface; },
    png(file, id) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, t.canvas(id || 'cv').toBuffer('image/png')); },
    wait(ms) { return new Promise((r) => setTimeout(r, ms)); },
    close() { win.close(); }
  };
  return t;
}
// a wobbly hand-drawn path through world points
function wobble(pts, amp, n, seed) {
  let s = seed || 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    for (let k = 0; k < n; k++) { const u = k / n; out.push([a[0] + (b[0] - a[0]) * u + rnd() * amp, a[1] + (b[1] - a[1]) * u + rnd() * amp + Math.sin(u * 9 + i) * amp * 0.6]); }
  }
  out.push(pts[pts.length - 1].slice());
  return out;
}
function roughCircle(c, r, amp, n, start, over) {
  const out = []; n = n || 60; start = start || 0.3; over = over === undefined ? 0.2 : over;
  for (let i = 0; i <= n; i++) { const a = start + (2 * Math.PI + over) * i / n, rr = r * (1 + amp * Math.sin(3 * a + 1) + amp * 0.5 * Math.cos(5 * a)); out.push([c[0] + rr * Math.cos(a), c[1] + rr * 0.94 * Math.sin(a)]); }
  return out;
}
module.exports = { open, wobble, roughCircle };
