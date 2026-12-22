// The Reference part of the menu: turns src/reference.txt into HTML. The formulas in it are written in a small part of TeX and become plain
// HTML (fractions, roots, tables), so every browser shows them with no library, in the text colour of the page, with a wide one scrolling by itself.
// A mark that is not known stops the build. exports.make(text) gives { html, entries: [{ id, name, group, uses, links }] }.
'use strict';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SPACE = { ',': '\u2009', quad: '\u2003', ';': '\u2005' };
const WORDS = ['text', 'm', 'frac', 'sqrt', 'mat', 'dot', 'ddot', 'bar', 'left', 'right'];

/* a formula as a tree: lists of { t: 'char' | 'text' | 'frac' | 'sqrt' | 'mat' | 'bold' | 'over' | 'group' | 'space' | 'big', ..., sub, sup } */
function parse(src) {
  let i = 0;
  const bad = (m) => { throw new Error('reference: ' + m + ' in the formula "' + src + '"'); };
  function group() { while (src[i] === ' ') i++; if (src[i] !== '{') { const c = src[i++]; if (c === undefined) bad('something is missing at the end'); if (c === '\\') { i--; return [atom()]; } return [{ t: 'char', c }]; } i++; const r = list('}'); i++; return r; }
  function raw() { while (src[i] === ' ') i++; if (src[i] !== '{') bad('{ expected'); let d = 1, s = ''; i++; while (i < src.length) { const c = src[i++]; if (c === '{') d++; if (c === '}' && !--d) return s; s += c; } bad('} missing'); }
  function atom() {
    const c = src[i++];
    if (c === '{') { const r = list('}'); i++; return { t: 'group', a: r }; }
    if (c !== '\\') return { t: 'char', c };
    if (src[i] === ',' || src[i] === ';') return { t: 'space', c: SPACE[src[i++]] };
    let w = ''; while (/[a-z]/i.test(src[i] || '')) w += src[i++];
    if (w === 'quad') return { t: 'space', c: SPACE.quad };
    if (WORDS.indexOf(w) < 0) bad('unknown mark \\' + w);
    if (w === 'text') return { t: 'text', c: raw() };
    if (w === 'm') { const g = group(); return { t: 'bold', a: g }; }
    if (w === 'frac') { const a = group(), b = group(); return { t: 'frac', a, b }; }
    if (w === 'sqrt') return { t: 'sqrt', a: group() };
    if (w === 'dot' || w === 'ddot' || w === 'bar') return { t: 'over', c: { dot: '\u0307', ddot: '\u0308', bar: '\u0304' }[w], a: group() };
    if (w === 'left') { const open = src[i++]; const r = list('\\right'); i += 6; return { t: 'big', open, close: src[i++], a: r }; }
    if (w === 'mat') { const s = raw(); return { t: 'mat', rows: s.split('\\\\').map((q) => split(q).map((x) => parse(x.trim()))) }; }
    bad('\\right without \\left');
  }
  function split(row) { const out = ['']; let d = 0; for (const c of row) { if (c === '{') d++; if (c === '}') d--; if (c === '&' && !d) out.push(''); else out[out.length - 1] += c; } return out; }
  function list(end) {
    const out = [];
    while (true) {
      if (i >= src.length) { if (end) bad(end + ' missing'); return out; }
      if (end && src.startsWith(end, i)) return out;
      if (src[i] === '_' || src[i] === '^') { const up = src[i++] === '^', g = group(), last = out[out.length - 1]; if (!last || last.t === 'gap') bad('an index with nothing before it'); if (last[up ? 'sup' : 'sub']) bad('two indices of one kind'); last[up ? 'sup' : 'sub'] = g; continue; }
      if (src[i] === ' ') { i++; out.push({ t: 'gap' }); continue; }
      out.push(atom());
    }
  }
  return list('');
}
/* as HTML: single letters are slanted, words, digits and signs upright, matrices and vectors bold */
const LETTER = /[A-Za-z\u03b1-\u03c9\u03d5]/;   // Greek capitals stand upright
function html(l) {
  let out = '';
  l.forEach((n, k) => {
    let s = '';
    if (n.t === 'gap') { out += ' '; return; }
    if (n.t === 'space') { out += n.c; return; }
    if (n.t === 'char') s = LETTER.test(n.c) ? '<i>' + n.c + '</i>' : esc(n.c);
    if (n.t === 'text') s = '<span class="tx">' + esc(n.c) + '</span>';
    if (n.t === 'bold') s = '<b>' + html(n.a).replace(/<\/?i>/g, '') + '</b>';
    if (n.t === 'group') s = html(n.a);
    if (n.t === 'over') s = html(n.a).replace(/([^<>])(<\/i>)?$/, (m, c, e) => c + n.c + (e || ''));
    if (n.t === 'frac') s = '<span class="fr"><span>' + html(n.a) + '</span><span>' + html(n.b) + '</span></span>';
    if (n.t === 'sqrt') { const a = html(n.a), tall = /class="fr"/.test(a); s = '<span class="sq' + (tall ? ' ta' : '') + '"><span>\u221a</span><span>' + a + '</span></span>'; }
    if (n.t === 'big') { const a = html(n.a); s = '<span class="bg"><span>' + esc(n.open) + '</span><span>' + a + '</span><span>' + esc(n.close) + '</span></span>'; }
    if (n.t === 'mat') s = '<span class="mx"><span>' + n.rows.map((r) => '<span>' + r.map((c) => '<span>' + html(c) + '</span>').join('') + '</span>').join('') + '</span></span>';
    if (n.sub && n.sup) s += '<span class="ss"><sup>' + html(n.sup) + '</sup><sub>' + html(n.sub) + '</sub></span>';
    else if (n.sub) s += '<sub>' + html(n.sub) + '</sub>';
    else if (n.sup) s += '<sup>' + html(n.sup) + '</sup>';
    out += s;
  });
  return out.replace(/<\/i><i>/g, '');
}
/* as one line of text, for a screen reader */
function text(l) {
  return l.map((n) => {
    const w = (a) => { const s = text(a).trim(); return s.length > 1 && /[^A-Za-z0-9\u0370-\u03ff.]/.test(s) ? '(' + s + ')' : s; };
    let s = n.t === 'gap' ? ' ' : n.t === 'space' ? ' ' : n.t === 'char' ? n.c : n.t === 'text' ? ' ' + n.c + ' ' : n.t === 'bold' || n.t === 'group' ? text(n.a) : n.t === 'over' ? text(n.a) + n.c : n.t === 'frac' ? w(n.a) + '/' + w(n.b)
      : n.t === 'sqrt' ? '\u221a(' + text(n.a) + ')' : n.t === 'big' ? n.open + text(n.a) + n.close : '[' + n.rows.map((r) => r.map((c) => text(c).trim()).join(', ')).join('; ') + ']';
    if (n.sub) s += '_' + w(n.sub); if (n.sup) s += '^' + w(n.sup);
    return s;
  }).join('').replace(/\s+/g, ' ');
}
function inline(s, entry) {
  return s.split('$').map((p, k) => {
    if (k % 2) return '<span class="fx">' + html(parse(p)) + '</span>';
    return esc(p).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\(#(\w+)\)/g, (m, w, id) => { entry.links.push(id); return '<button class="rl" data-ref="' + id + '">' + w + '</button>'; });
  }).join('');
}
exports.make = function (src) {
  const entries = [], groups = [];
  let g = null, e = null, open = '';
  const shut = () => { if (open && e) e.html += { li: '</ul>', eq: '</div>' }[open]; open = ''; };
  src.replace(/\r/g, '').split('\n').forEach((line, ln) => {
    const at = () => ' (line ' + (ln + 1) + ' of reference.txt)';
    if (/^%/.test(line)) return;
    if (!line.trim()) { shut(); return; }
    if (/^# /.test(line)) { shut(); g = { name: line.slice(2), list: [] }; groups.push(g); e = null; return; }
    if (/^## /.test(line)) {
      shut(); const p = line.slice(3).split('|').map((x) => x.trim()); if (p.length !== 3 || !g) throw new Error('reference: an entry needs an id, a name and a few words' + at());
      if (entries.some((x) => x.id === p[0])) throw new Error('reference: ' + p[0] + ' is there twice' + at());
      e = { id: p[0], name: p[1], what: p[2], group: g.name, html: '', links: [], src: 0, use: '', out: '' }; entries.push(e); g.list.push(e); return;
    }
    if (!e) throw new Error('reference: text outside an entry' + at());
    try {
      if (/^\$\$ /.test(line)) { if (open !== 'eq') { shut(); e.html += '<div class="eq">'; open = 'eq'; } const f = line.slice(3).trim(), t = parse(f);
        // the parts between wide gaps may go on a line of their own where the screen is narrow; a gap at the start sets the line in
        const parts = f.replace(/^\\quad /, '\u0001').split(' \\quad ').map((x) => '<span' + (x[0] === '\u0001' ? ' class="in"' : '') + '>' + html(parse(x.replace('\u0001', ''))) + '</span>');
        e.html += '<div role="math" aria-label="' + esc(text(t).trim()) + '">' + parts.join(' ') + '</div>'; return; }
      if (/^- /.test(line)) { if (open !== 'li') { shut(); e.html += '<ul>'; open = 'li'; } e.html += '<li>' + inline(line.slice(2), e) + '</li>'; return; }
      shut();
      const m = /^(use|where|out|src): (.+)$/.exec(line);
      if (!m) { e.html += '<p>' + inline(line, e) + '</p>'; return; }
      if (m[1] === 'use') { e.use = m[2]; e.html += '<p class="us"><b>Used in</b> ' + inline(m[2], e) + '</p>'; }
      if (m[1] === 'where') e.html += '<p><b>Symbols</b> ' + inline(m[2], e) + '</p>';
      if (m[1] === 'out') { e.out = m[2]; e.html += '<p><b>Assumes and leaves out</b> ' + inline(m[2], e) + '</p>'; }
      if (m[1] === 'src') { const q = m[2].split(' | '); e.html += '<p class="so">' + (e.src ? '' : '<b>Source</b> ') + esc(q[0]) + (q[1] ? ' <a href="https://doi.org/' + esc(q[1]) + '" target="_blank" rel="noopener">doi ' + esc(q[1]) + '</a>' : '') + '</p>'; e.src++; }
    } catch (x) { throw new Error(x.message + at()); }
  });
  shut();
  entries.forEach((x) => { if (!x.use || !x.src) throw new Error('reference: ' + x.id + ' needs a use: and a src: line'); x.links.forEach((q) => { if (!entries.some((y) => y.id === q)) throw new Error('reference: ' + x.id + ' links to ' + q + ', which is not there'); }); });
  const out = groups.map((q) => '<h3>' + esc(q.name) + '</h3>' + q.list.map((x) => '<details class="ref" id="ref-' + x.id + '"><summary><b>' + esc(x.name) + '</b><span>' + esc(x.what) + '</span></summary><div>' + x.html + '</div></details>').join('')).join('\n');
  return { html: out, entries: entries.map((x) => ({ id: x.id, name: x.name, what: x.what, group: x.group, use: x.use, out: x.out, sources: x.src, links: x.links })) };
};
if (require.main === module) { const fs = require('fs'), path = require('path'), r = exports.make(fs.readFileSync(path.join(__dirname, '..', 'src', 'reference.txt'), 'utf8')); console.log(r.entries.length + ' entries, ' + r.html.length + ' characters'); }
