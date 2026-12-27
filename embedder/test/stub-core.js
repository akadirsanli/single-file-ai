/*
 * Stub kernel FOR TESTS. Stands in for the real core; implements, in its smallest form, the contract the embedder expects
 * from the core (README, "What the embedder expects from the core"). build-stub.mjs concatenates it with embedder.js.
 * One global: window.YZ. No id/class/global CSS.
 */
(function () {
  'use strict';
  var w = window, d = document, ben = d.currentScript;
  var kaynakJs = ben ? ben.textContent : '';
  function jsonOku(sec) { var n = d.querySelector(sec); if (!n) return null; try { return JSON.parse(n.textContent); } catch (e) { return null; } }
  var manifest = jsonOku('script[data-yz-manifest]') || { surum: '0.0.0', roller: {} };
  var gomme = jsonOku('script[data-yz-gomme]');
  var stilDugum = d.querySelector('[data-yz-stil]'), css = stilDugum ? stilDugum.textContent : '';
  var varlik = new Map(), yarim = {}, dogrulama = [], bekleyen = [], sonCagrildi = false, hazirCoz, hatalar = [];
  var hazir = new Promise(function (r) { hazirCoz = r; });
  function onalti(buf) { var x = new Uint8Array(buf), s = ''; for (var k = 0; k < x.length; k++) s += (x[k] < 16 ? '0' : '') + x[k].toString(16); return s; }
  function coz(s) { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }

  // ---- store: IndexedDB (shared by all file:// pages) ----
  var DB = 'yz_depo_stub_test';
  function db() { return new Promise(function (res, rej) { var q = indexedDB.open(DB, 1); q.onupgradeneeded = function () { q.result.createObjectStore('v', { keyPath: 'ad' }); }; q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); }; }); }
  function islem(kip, fn) { return db().then(function (x) { return new Promise(function (res, rej) { var t = x.transaction('v', kip), r = fn(t.objectStore('v')); t.oncomplete = function () { x.close(); res(r && r.result); }; t.onerror = t.onabort = function () { x.close(); rej(t.error); }; }); }); }
  var depo = {
    koy: function (ad, blob) { return blob.arrayBuffer().then(function (ab) { return islem('readwrite', function (s) { return s.put({ ad: ad, boyut: ab.byteLength, veri: ab }); }); }); },
    al: function (ad) { return islem('readonly', function (s) { return s.get(ad); }).then(function (r) { return r ? new Blob([r.veri]) : null; }); },
    liste: function () { return islem('readonly', function (s) { return s.getAll(); }).then(function (rs) { return rs.map(function (r) { return { ad: r.ad, boyut: r.boyut }; }); }); },
    sil: function (ad) { return islem('readwrite', function (s) { return s.delete(ad); }); },
    temizle: function () { return islem('readwrite', function (s) { return s.clear(); }); }
  };

  var YZ = w.YZ = {
    surum: manifest.surum,
    hazir: hazir,
    durum: function () { var r = {}; Object.keys(manifest.roller || {}).forEach(function (k) { r[k] = { var: true, yuklu: false }; }); return { surum: manifest.surum, roller: r, cihaz: 'cpu', bellek: null, stub: true }; },
    // payload hook: called by the inline script that follows every payload tag
    _c: function () {
      var me = d.currentScript, el = me && me.previousElementSibling;
      if (!el || !el.hasAttribute('data-bp')) return;
      var ad = el.getAttribute('data-bp'), i = +el.getAttribute('data-i'), len = +el.getAttribute('data-len'), sha = el.getAttribute('data-sha256');
      var p = yarim[ad] = yarim[ad] || { parcalar: [], n: 0, toplam: 0, var: 0 };
      if (el.hasAttribute('data-chunks')) { p.n = +el.getAttribute('data-chunks'); p.toplam = +el.getAttribute('data-total'); }
      var c = el.firstChild, u = coz(c && c.nodeType === 8 ? c.data : ''), gz = el.hasAttribute('data-gz');
      if (c) c.data = '';
      el.remove(); me.remove();
      if (u.length !== len) hatalar.push(ad + '#' + i + ': length ' + u.length + ' != ' + len);
      if (gz) YZ._test.gzParca++;
      var ham = gz ? new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().then(function (b) { return new Uint8Array(b); }) : Promise.resolve(u);
      bekleyen.push(ham.then(function (h8) {
        p.parcalar[i] = h8; p.var++;
        if (p.var === p.n) { var b = new Blob(p.parcalar); if (b.size !== p.toplam) hatalar.push(ad + ': total ' + b.size + ' != ' + p.toplam); varlik.set(ad, b); delete yarim[ad]; }
        return crypto.subtle.digest('SHA-256', h8);
      }).then(function (h) { var ok = onalti(h) === sha; dogrulama.push({ ad: ad, i: i, ok: ok }); if (!ok) hatalar.push(ad + '#' + i + ': SHA-256 mismatch'); }, function (e) { hatalar.push(ad + '#' + i + ': ' + e); }));
    },
    _son: function () { if (sonCagrildi) return; sonCagrildi = true; Promise.all(bekleyen).then(function () { hazirCoz({ varliklar: Array.from(varlik.keys()), hatalar: hatalar }); }); },
    _cekirdek: {
      varliklar: function () { return Promise.all(bekleyen).then(function () { return varlik; }); },
      kaynak: function () { return { kernelJs: kaynakJs, css: css, manifest: manifest }; },
      manifestYaz: function (m) { manifest = m; return Promise.resolve(); },
      depo: depo
    },
    arayuz: {
      sohbetAc: function () {
        YZ._test.sohbetAcildi++;
        if (d.querySelector('[data-yz-sohbet]')) return Promise.resolve();
        var h = d.createElement('div'); h.setAttribute('data-yz-sohbet', ''); h.style.cssText = 'all:initial;position:fixed;right:18px;bottom:76px;z-index:2147483000';
        var s = h.attachShadow({ mode: 'open' }), t = d.createElement('textarea'); t.placeholder = 'Stub chat window'; s.appendChild(t); d.body.appendChild(h);
        return Promise.resolve();
      },
      kapat: function () { var h = d.querySelector('[data-yz-sohbet]'); if (h) h.remove(); }
    },
    _test: {
      sohbetAcildi: 0, gzParca: 0, gomme: gomme, dogrulama: dogrulama, hatalar: hatalar,
      // Under the CSP: do a blob worker + fetch of a blob: URL (created inside the worker) + wasm work?
      // sayfaBlobu: fetching, from inside the worker, a blob: URL created on the page (informational; this can fail on file://)
      isciDene: function () {
        var wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0, 7, 7, 1, 3, 97, 100, 100, 0, 0, 10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11]);
        var wu = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
        var kod = 'onmessage=async function(e){var o={ok:false};try{var u=URL.createObjectURL(new Blob([e.data.bayt],{type:"application/wasm"}));var m=await WebAssembly.instantiateStreaming(fetch(u));o.ok=true;o.toplam=m.instance.exports.add(20,22)}catch(x){o.hata=String(x)}' +
          'try{var r=await fetch(e.data.url);o.sayfaBlobu=(await r.arrayBuffer()).byteLength}catch(x){o.sayfaBlobu=String(x)}postMessage(o)}';
        var is = new Worker(URL.createObjectURL(new Blob([kod], { type: 'text/javascript' })));
        return new Promise(function (res) { is.onmessage = function (e) { is.terminate(); res(e.data); }; is.onerror = function (e) { res({ ok: false, hata: 'worker: ' + (e.message || 'could not start') }); }; is.postMessage({ bayt: wasm, url: wu }); });
      }
    }
  };
  // ---- standalone mode: a minimal page + the Embed panel (in embedded mode nothing is drawn on the page) ----
  if (!gomme) d.addEventListener('DOMContentLoaded', function () {
    var kap = d.createElement('div'); kap.setAttribute('data-yz-uygulama', ''); kap.style.cssText = 'max-width:860px;margin:24px auto;padding:0 16px;font:14px system-ui,sans-serif';
    var b = d.createElement('h1'); b.textContent = 'YZ Çekirdek (stub) v' + manifest.surum + ' — embedder panel'; b.style.cssText = 'font-size:18px';
    kap.appendChild(b); d.body.appendChild(kap);
    YZ._test.panel = YZ.gomucu.panel(kap);
  });
})();
