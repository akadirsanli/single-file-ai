#!/usr/bin/env node
/*
 * Regenerates the synthetic host pages used by the embedder tests and by test/e2e.cjs:
 *
 *   node test/fixtures/hosts/make-fixtures.mjs
 *
 * The generated files are committed; run this only when you change a template below. Output is deterministic.
 *
 *   plain.html       a small ordinary tool page: UTF-8 without BOM, LF line endings, lower-case closing tags.
 *   strict.html      a "difficult" host: UTF-8 BOM, CRLF line endings, upper-case </BODY>/</HTML>, its own Content-Security-Policy,
 *                    a large inline <script type="application/json"> payload whose SHA-256 the page checks on start-up, its own
 *                    IndexedDB database, a modal <dialog> opened on start-up, and the text "</body>" inside script strings both
 *                    before and after the real closing tag.
 *   demo-tool_v1.0.0.html
 *                    a host for the add-on mechanism: version strings that an add-on patches, a protected node (digest-checked by
 *                    the page) that no patch may touch, and a small plug-in registry the add-on hooks into (see demo-addon.js).
 *
 * Every page exposes exactly one global, window.DemoHost:
 *   DemoHost.ready       Promise that resolves once start-up checks are done
 *   DemoHost.snapshot()  Promise of a plain object describing the page's observable behaviour (the tests compare it between the
 *                        original file and the copy that has a kernel embedded)
 *   DemoHost.keys        every keydown / keyup / keypress / paste event that reached the document (the embedded chat must not leak any)
 * Document-level shortcuts: "?" toggles the help box, "1".."9" select a row, "j"/"k" move the selection, paste counts pastes.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** Deterministic pseudo-random bytes (SHA-256 chain). */
function bytes(n, seed) {
  const out = Buffer.alloc(n); let h = crypto.createHash('sha256').update(seed).digest();
  for (let o = 0; o < n; o += 32) { h = crypto.createHash('sha256').update(h).digest(); h.copy(out, o, 0, Math.min(32, n - o)); }
  return out;
}
const SC = 'script';   // closing tags inside this generator are written in pieces so that the file itself stays easy to inline

/* ---- shared page script: one global (DemoHost), document-level shortcuts, a deterministic snapshot ---- */
const COMMON = String.raw`
  var keys = [], state = { sel: 0, helpOpen: false, pastes: 0 };
  function rows() { return Array.prototype.slice.call(document.querySelectorAll('#rows tr')); }
  function paint() {
    rows().forEach(function (tr, i) { tr.className = i + 1 === state.sel ? 'row sel' : 'row'; });
    var h = document.getElementById('help'); if (h) h.hidden = !state.helpOpen;
  }
  ['keydown', 'keyup', 'keypress', 'paste'].forEach(function (t) {
    document.addEventListener(t, function (e) {
      keys.push(t + ':' + (e.key || ''));
      if (t === 'paste') { state.pastes++; return; }
      if (t !== 'keydown') return;
      if (e.key === '?') state.helpOpen = !state.helpOpen;
      else if (/^[1-9]$/.test(e.key)) state.sel = Math.min(rows().length, +e.key);
      else if (e.key === 'j') state.sel = Math.min(rows().length, state.sel + 1);
      else if (e.key === 'k') state.sel = Math.max(0, state.sel - 1);
      paint();
    });
  });
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join(''); }
  function sha(text) { return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(hex); }
  function amounts() { return rows().map(function (tr) { return parseFloat(tr.getAttribute('data-amount')); }); }
  function baseSnapshot() {
    var a = amounts(), main = document.getElementById('main');
    return sha(main.textContent.replace(/\s+/g, ' ').trim()).then(function (textSha) {
      return { title: document.title, lang: document.documentElement.lang, charset: document.characterSet, rows: a.length,
        total: Math.round(a.reduce(function (x, y) { return x + y; }, 0) * 100) / 100,
        sorted: rows().map(function (tr) { return tr.cells[0].textContent; }).sort(function (x, y) { return x.localeCompare(y, 'tr'); }).join('|'),
        mainElements: main.querySelectorAll('*').length, mainTextSha: textSha, sel: state.sel, helpOpen: state.helpOpen, pastes: state.pastes };
    });
  }`;

const STYLE = `
  body { font: 15px/1.5 system-ui, sans-serif; margin: 2rem auto; max-width: 46rem; padding: 0 1rem; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #bbb; padding: .3rem .6rem; text-align: left; }
  .row.sel { background: #fe9; }
  #help { border: 1px solid #888; padding: .6rem; margin-top: 1rem; }`;

const TABLE = `<table>
  <thead><tr><th>Description</th><th>Amount</th></tr></thead>
  <tbody id="rows">
    <tr class="row" data-amount="1284.35"><td>Elektrik faturası şubat</td><td>1.284,35</td></tr>
    <tr class="row" data-amount="18000"><td>Kira ödemesi</td><td>18.000,00</td></tr>
    <tr class="row" data-amount="42500"><td>Maaş ödemesi mart</td><td>42.500,00</td></tr>
    <tr class="row" data-amount="349.9"><td>Çarşı alışverişi</td><td>349,90</td></tr>
    <tr class="row" data-amount="75.5"><td>İnternet aboneliği</td><td>75,50</td></tr>
  </tbody>
</table>
<div id="help" hidden>Shortcuts: <kbd>?</kbd> help · <kbd>1</kbd>–<kbd>9</kbd> select a row · <kbd>j</kbd>/<kbd>k</kbd> move</div>`;

/* ---- 1. plain.html ---- */
const plain = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Demo host — plain page</title>
<style>${STYLE}
</style>
</head>
<body>
<main id="main">
<h1>Demo host: plain page</h1>
<p>A synthetic single-file tool used as an embedding target in the tests. Non-ASCII sample: İstanbul, ğüşiöç, ÇĞÖŞÜ.</p>
${TABLE}
</main>
<${SC}>
(function () {
  'use strict';${COMMON}
  window.DemoHost = { name: 'plain', keys: keys, state: state, ready: Promise.resolve(true),
    snapshot: function () { return baseSnapshot().then(function (s) { s.name = 'plain'; return s; }); } };
})();
</${SC}>
</body>
</html>
`;

/* ---- 2. strict.html ---- */
const PAYLOAD = bytes(192 * 1024, 'demo-host-payload').toString('base64');   // one line: no line break inside the node
const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:; worker-src blob: data:; child-src blob: data:; " +
  "connect-src blob: data:; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'";
const strictLf = `<!DOCTYPE HTML>
<HTML LANG="en">
<HEAD>
<META CHARSET="UTF-8">
<META HTTP-EQUIV="Content-Security-Policy" CONTENT="${CSP}">
<TITLE>Demo host — strict page</TITLE>
<STYLE>${STYLE}
  dialog { max-width: 28rem; }
</STYLE>
</HEAD>
<BODY>
<main id="main">
<h1>Demo host: strict page</h1>
<p>BOM, CRLF, upper-case closing tags, its own CSP, a digest-checked inline payload, its own IndexedDB and a modal dialog on start-up.</p>
<p id="status">checking…</p>
${TABLE}
</main>
<dialog id="welcome"><p>Welcome. This modal dialog is open when the page starts.</p><form method="dialog"><button>Close</button></form></dialog>
<${SC} type="application/json" id="payload">${PAYLOAD}</${SC}>
<${SC}>
(function () {
  'use strict';${COMMON}
  var EXPECTED = '${sha256(PAYLOAD)}';
  var trap = 'this string contains </body> and </html> before the real closing tags';
  var info = { payloadLength: 0, payloadSha: null, payloadOk: false, idb: null, welcomeShown: false, trap: trap.length };
  function idbRoundTrip() {
    return new Promise(function (resolve) {
      var q;
      try { q = indexedDB.open('demo_host_strict', 1); } catch (e) { return resolve('error: ' + e.name); }
      q.onupgradeneeded = function () { q.result.createObjectStore('kv'); };
      q.onerror = function () { resolve('error: ' + (q.error && q.error.name)); };
      q.onsuccess = function () {
        var db = q.result, tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv'), got = null;
        st.put('merhaba dünya', 'greeting');
        st.get('greeting').onsuccess = function (e) { got = e.target.result; };
        tx.oncomplete = function () { db.close(); resolve(got); };
        tx.onerror = tx.onabort = function () { db.close(); resolve('error: ' + (tx.error && tx.error.name)); };
      };
    });
  }
  var ready = new Promise(function (resolve) {
    document.addEventListener('DOMContentLoaded', function () {
      var d = document.getElementById('welcome');
      try { d.showModal(); info.welcomeShown = d.open; } catch (e) { info.welcomeShown = false; }
      var text = document.getElementById('payload').textContent;
      info.payloadLength = text.length;
      Promise.all([sha(text), idbRoundTrip()]).then(function (r) {
        info.payloadSha = r[0]; info.payloadOk = r[0] === EXPECTED; info.idb = r[1];
        document.getElementById('status').textContent = info.payloadOk ? 'payload verified' : 'PAYLOAD CORRUPT';
        resolve(true);
      });
    });
  });
  window.DemoHost = { name: 'strict', keys: keys, state: state, ready: ready,
    snapshot: function () { return ready.then(baseSnapshot).then(function (s) { s.name = 'strict'; for (var k in info) s[k] = info[k]; return s; }); } };
})();
</${SC}>
</BODY>
<${SC}>
/* A script after the real closing tag: the embedder must skip the "</body>" below and insert before the real one above. */
(function () { var late = 'late script: </body> inside a string'; document.documentElement.setAttribute('data-late-script', String(late.length)); })();
</${SC}>
</HTML>
`;
const strict = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(strictLf.replace(/\n/g, '\r\n'), 'utf8')]);

/* ---- 3. demo-tool_v1.0.0.html ---- */
const PROTECTED = JSON.stringify({ kind: 'demo-tool-data', builtWith: 'Demo Tool 1.0.0', notes: ['Elektrik faturası', 'Kira', 'Maaş'], weights: bytes(96, 'demo-protected').toString('base64') });
const addon = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Demo Tool v1.0.0</title>
<style>${STYLE}
</style>
</head>
<body data-demo-tool="notes">
<main id="main">
<h1>Demo Tool <span id="versionTag">v1.0.0</span></h1>
<p>A synthetic host for the add-on mechanism. An add-on registered with the embedder patches the visible version strings
(the footer below and the tag above) and plugs an extra feature into <code>DemoHost.register</code>.</p>
${TABLE}
<ul id="plugins"></ul>
<footer>Demo Tool v1.0.0 — synthetic test fixture</footer>
</main>
<${SC} type="application/json" id="protected-data">${PROTECTED}</${SC}>
<${SC}>
(function () {
  'use strict';${COMMON}
  var EXPECTED = '${sha256(PROTECTED)}';
  var plugins = {}, info = { protectedOk: false, protectedSha: null };
  function register(name, plugin) {
    plugins[name] = plugin;
    var li = document.createElement('li'); li.setAttribute('data-plugin', name); li.textContent = name + ' ' + (plugin.version || '');
    document.getElementById('plugins').appendChild(li);
  }
  var ready = new Promise(function (resolve) {
    document.addEventListener('DOMContentLoaded', function () {
      sha(document.getElementById('protected-data').textContent).then(function (h) { info.protectedSha = h; info.protectedOk = h === EXPECTED; resolve(true); });
    });
  });
  window.DemoHost = { name: 'demo-tool', keys: keys, state: state, ready: ready, plugins: plugins, register: register,
    snapshot: function () {
      return ready.then(baseSnapshot).then(function (s) {
        s.name = 'demo-tool'; s.protectedOk = info.protectedOk; s.protectedSha = info.protectedSha;
        s.versionTag = document.getElementById('versionTag').textContent; s.footer = document.querySelector('footer').textContent;
        s.plugins = Object.keys(plugins).sort().map(function (n) { return n + '@' + (plugins[n].version || ''); });
        return s;
      });
    } };
})();
</${SC}>
</body>
</html>
`;

fs.writeFileSync(path.join(HERE, 'plain.html'), plain);
fs.writeFileSync(path.join(HERE, 'strict.html'), strict);
fs.writeFileSync(path.join(HERE, 'demo-tool_v1.0.0.html'), addon);
for (const f of ['plain.html', 'strict.html', 'demo-tool_v1.0.0.html']) { const b = fs.readFileSync(path.join(HERE, f)); console.log(f.padEnd(16), String(b.length).padStart(7), 'bytes  sha256', sha256(b).slice(0, 16)); }
