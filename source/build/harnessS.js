// Loads the trial page in jsdom with a real canvas behind each canvas element, and gives helpers that act like a finger on the 3D view of the examples.
// Run with NODE_PATH set to a folder that holds jsdom and @napi-rs/canvas.
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { createCanvas } = require('@napi-rs/canvas');

const texts = [];
function logText(g) {
  if (!g.__logged) { const ft = g.fillText; g.fillText = function (s) { texts.push(String(s)); if (texts.length > 800) texts.shift(); return ft.apply(g, arguments); }; g.__logged = true; }
  return g;
}
function open(opts) {
  opts = opts || {};
  let W = opts.w || 390, H = opts.h || 560; const TOP = opts.top === undefined ? 52 : opts.top, DPR = opts.dpr || 2;
  const html = fs.readFileSync(opts.file || path.join(__dirname, 'dist', 'index.html'), 'utf8');
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e && e.stack || e)));
  vc.on('error', (e) => errors.push('console.error: ' + (e && e.stack || e)));
  const surfaces = new Map();
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://app.test/' + (opts.hash || ''), virtualConsole: vc,
    beforeParse(window) {
      window.devicePixelRatio = DPR;
      if (opts.before) opts.before(window);   // for a test that adds something a browser has and jsdom lacks
      if (opts.storage) Object.keys(opts.storage).forEach((k) => window.localStorage.setItem(k, opts.storage[k]));
      window.matchMedia = (q) => ({ matches: /reduced-motion/.test(q) ? !!opts.calm : !!opts.dark, addEventListener() {}, addListener() {} });
      window.Element.prototype.getBoundingClientRect = function () {
        if (['stage', 'cv', 'cv3', 'cvS'].indexOf(this.id) >= 0) return { left: 0, top: TOP, right: W, bottom: TOP + H, width: W, height: H, x: 0, y: TOP };
        return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
      };
      window.HTMLCanvasElement.prototype.getContext = function () {
        let s = surfaces.get(this);
        if (!s) {
          s = createCanvas(300, 150); surfaces.set(this, s);
          Object.defineProperty(this, 'width', { get: () => s.width, set: (v) => { s.width = v; }, configurable: true });
          Object.defineProperty(this, 'height', { get: () => s.height, set: (v) => { s.height = v; }, configurable: true });
        }
        return logText(s.getContext('2d'));
      };
    }
  });
  const win = dom.window, doc = win.document;
  const api = () => win.FEMSketchS;
  function ev(type, id, x, y, extra) {
    const e = new win.MouseEvent(type, Object.assign({ bubbles: true, cancelable: true, clientX: x, clientY: y + TOP, button: 0 }, extra || {}));
    Object.defineProperty(e, 'pointerId', { value: id });
    Object.defineProperty(e, 'pointerType', { value: (extra && extra.ptype) || 'touch' });
    if (extra && extra.primary !== undefined) Object.defineProperty(e, 'isPrimary', { value: extra.primary });
    doc.getElementById(opts.canvas || 'cvS').dispatchEvent(e);
  }
  const t = {
    win, doc, errors, api, texts,
    size: () => [W, H],
    resizeTo(w, h) { W = w; H = h; win.dispatchEvent(new win.Event('resize')); },
    S: () => api().state(), ui: () => api().ui, cam: () => api().cam, ex: () => api().example(), cfg: () => api().cfg(),
    frame() { api().draw(Date.now()); },
    tapScreen(x, y) { ev('pointerdown', 1, x, y); ev('pointerup', 1, x, y); },
    // where a named edge or face can be tapped: the middle of what can be seen of it
    regionXY(name) { t.frame(); if (!t.ex().byName[name]) throw new Error('no region ' + name); const g = api().tagAt && api().tagAt(name); if (g) return g; const p = api().spot(name); return p ? [p.x, p.y] : null; },   // its name where one is shown, as a finger would, else its middle
    tapRegion(name) { const p = t.regionXY(name); if (!p) throw new Error('region not in view: ' + name); t.tapScreen(p[0], p[1]); },
    drag(a, b) { ev('pointerdown', 1, a[0], a[1]); for (let i = 1; i <= 8; i++) ev('pointermove', 1, a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8); ev('pointerup', 1, b[0], b[1]); },
    pinch(a0, b0, a1, b1) {
      ev('pointerdown', 1, a0[0], a0[1]); ev('pointerdown', 2, b0[0], b0[1]);
      for (let i = 1; i <= 6; i++) { const k = i / 6; ev('pointermove', 1, a0[0] + (a1[0] - a0[0]) * k, a0[1] + (a1[1] - a0[1]) * k); ev('pointermove', 2, b0[0] + (b1[0] - b0[0]) * k, b0[1] + (b1[1] - b0[1]) * k); }
      ev('pointerup', 1, a1[0], a1[1]); ev('pointerup', 2, b1[0], b1[1]);
    },
    rawEv: ev,
    click(sel) { const el = typeof sel === 'string' ? doc.querySelector(sel) : sel; if (!el) throw new Error('no element ' + sel); el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true })); },
    setInput(sel, v, evName) { const el = sel.charAt(0) === '[' || sel.charAt(0) === '#' ? doc.querySelector(sel) : doc.getElementById(sel); if (!el) throw new Error('no input ' + sel); el.value = String(v); el.dispatchEvent(new win.Event(evName || 'input', { bubbles: true })); },
    text(id) { return doc.getElementById(id).textContent; },
    hidden(id) { return doc.getElementById(id).hidden; },
    shown(sel) { const el = doc.querySelector(sel); return !!el && win.getComputedStyle(el).display !== 'none' && !el.hidden; },
    png(file, id) {   // the picture is two layers: the model, and the labels and symbols above it at the full sharpness of the screen
      let s = surfaces.get(doc.getElementById(id || 'cvS')); const o = !id && surfaces.get(doc.getElementById('ovS'));
      if (o) { const c = createCanvas(o.width, o.height), g = c.getContext('2d'); g.fillStyle = opts.dark ? '#0e1116' : '#f6f7f9'; g.fillRect(0, 0, c.width, c.height); g.drawImage(s, 0, 0, o.width, o.height); g.drawImage(o, 0, 0); s = c; }
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, s.toBuffer('image/png'));
    },
    surface(id) { return surfaces.get(doc.getElementById(id || 'cvS')); },
    wait(ms) { return new Promise((r) => setTimeout(r, ms)); },
    close() { win.close(); }
  };
  return t;
}
module.exports = { open };
