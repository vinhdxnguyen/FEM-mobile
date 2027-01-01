/* The Reference part of the menu, and the lines that lead to it.
   Reference holds the theories and formulas that the app uses, one entry each, made from reference.txt by build/reference.js. It is read when it is
   first opened: from the page itself where it is on it, else from reference.html beside the page, which the offline copy keeps too.
   An example's lines under Parameters and Details say what its parts are worked out in. A tap on a theory there opens its entry, with a way back. */
var FEMRef = (function () {
  'use strict';
  if (typeof document === 'undefined') return null;
  var FILE = 'reference.html', state = '', want = '', from = null;   // state: '' not read yet, 'wait', 'here', 'none'; want: the entry to open once it is there; from: the sheet a tap came from, { id, top }
  /* what the lines call an entry */
  var NAME = { eb: 'Euler-Bernoulli beam', tim: 'Timoshenko beam', shell: 'Reissner-Mindlin shell (MITC4)', lam: 'Classical lamination theory', hex8: 'Eight-node brick', mixed: 'Wedges, pyramids, tetrahedra', wall: 'Solid-shell brick', fill: 'Filling a shape', sizes: 'Two sizes of cell', link: 'Stiff links and joints', bar: 'Bars, springs and point masses',
    float: 'Water and mooring springs', seas: 'NREL wave loads', airy: 'Airy wave', morison: 'Morison\u2019s equation', fk: 'Water pressure and Froude-Krylov force', ml: 'ML Plate, the trained model', mlf: 'ML Floater, the trained model', heat: 'Heat conduction', heatt: 'Heat in time', thermal: 'Stresses from temperature', newmark: 'Response in time', modes: 'Vibration modes', mass: 'Mass of the elements', kplate: 'Thin plates (Kirchhoff)', kshell: 'Thin shells', kbeam: 'Beam theory for whole parts', ksolid: 'Hole in a strip and thick pipe' };
  /* the screens: the button that opens the menu there, and what their two sheets are called */
  var HOME = { params2: ['bMenu', 'Parameters'], details: ['bMenu', 'Details'], modelS: ['bSMenu', 'Parameters'], detailsS: ['bSMenu', 'Details'], model3: ['b3Menu', 'Parameters'], details3: ['b3Menu', 'Details'] };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function link(id, words) { return '<button class="rl" data-ref="' + id + '">' + esc(words || NAME[id] || id) + '</button>'; }
  /* The lines of an example. list: [{ part, kind, refs }, ...]. A kind that a line above has said already is left to the name of its theory. */
  function lines(list) {
    if (!list || !list.length) return '';
    var said = {};
    return '<h3>Elements and their theory</h3><ul class="els">' + list.map(function (q) { var k = said[q.kind] && q.refs.length ? '' : esc(q.kind) + '. '; said[q.kind] = 1; return '<li><b>' + esc(q.part) + ':</b> ' + k + q.refs.map(function (r) { return link(r); }).join(' ') + '</li>'; }).join('') + '</ul>';
  }
  function take(html) { $('refList').innerHTML = html; state = 'here'; note(''); if (want) show(want); }
  function note(t) { $('refNote').textContent = t; $('refNote').hidden = !t; }
  function none() { state = 'none'; note('The Reference could not be read. Open it once with a connection; it is then kept for use without one.'); }
  function read() {
    if (state === 'here' || state === 'wait') return;
    var el = $('refText');
    if (el) { take(el.textContent); return; }
    if (!window.fetch) { none(); return; }
    state = 'wait'; note('Opening the Reference\u2026');
    window.fetch(FILE).then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.text(); }).then(take).catch(function (e) { if (window.console) console.warn('The Reference could not be read (' + (e && e.message) + ').'); none(); });
  }
  /* opens an entry and brings it to the top of the sheet; the others fold away */
  function show(id) {
    want = '';
    var d = $('ref-' + id), all = document.querySelectorAll('#refList details[open]'), i; if (!d) return;
    for (i = 0; i < all.length; i++) if (all[i] !== d) all[i].open = false;
    d.open = true;
    var old = $('refBack'); if (old) old.parentNode.removeChild(old);
    if (from) { var b = document.createElement('button'); b.id = 'refBack'; b.className = 'chip'; b.textContent = '\u2039 Back to ' + HOME[from.id][1]; d.querySelector('summary').insertAdjacentElement('afterend', b); }
    if (d.scrollIntoView) d.scrollIntoView({ block: 'start' });
  }
  function open(id, at) {
    var sheet = at; while (sheet && !(sheet.classList && sheet.classList.contains('sheet'))) sheet = sheet.parentNode;
    if (sheet && HOME[sheet.id]) {   // from the lines of an example: the menu takes the place of that sheet
      from = { id: sheet.id, top: sheet.scrollTop }; sheet.hidden = true;
      $(HOME[sheet.id][0]).click(); document.querySelector('#menuTabs [data-tab="ref"]').click();
    }
    want = id; if (state === 'here') show(id); else read();
  }
  function back() {
    var f = from, d = $(f.id); forget();
    $('menu').hidden = true; window.FEMSketch.menuTab('');
    d.hidden = false; d.scrollTop = f.top;   // the cloth behind the sheets stays
  }
  function forget() { from = null; want = ''; var b = $('refBack'); if (b) b.parentNode.removeChild(b); }
  document.addEventListener('click', function (e) {
    var t = e.target; while (t && t !== document && !(t.getAttribute && (t.getAttribute('data-ref') || t.id === 'refBack'))) t = t.parentNode;
    if (!t || t === document) return;
    if (t.id === 'refBack') back(); else open(t.getAttribute('data-ref'), t);
  });
  return { read: read, open: open, lines: lines, link: link, closed: forget, names: NAME, state: function () { return state; } };
})();
