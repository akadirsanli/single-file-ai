/* Test engine "eko" (echo): the smallest classic worker that speaks the SPEC worker protocol (used by the core tests and as a mock engine for other modules).
 * main → worker {id, op, args}   ·   worker → main {id, ev:'ilerleme'|'parca'|'bitti'|'hata', veri}   (progress | chunk | done | error) */
(function () {
  'use strict';
  var varliklar = {}, ayar = null, iptaller = {}, baslatSayisi = 0, tutulan = [];
  function yolla(id, ev, veri) { self.postMessage({ id: id, ev: ev, veri: veri }); }
  function bekle(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function hex(buf) { var d = new Uint8Array(buf), s = ''; for (var k = 0; k < d.length; k++) s += (d[k] < 16 ? '0' : '') + d[k].toString(16); return s; }
  var isler = {
    baslat: async function (id, a) {
      varliklar = a.varliklar || {}; ayar = a.ayar; baslatSayisi++;
      var adlar = Object.keys(varliklar);
      for (var k = 0; k < adlar.length; k++) yolla(id, 'ilerleme', { asama: 'yukle', ad: adlar[k], biten: k + 1, toplam: adlar.length });
      if (ayar && ayar.baslatHata) throw { mesaj: 'The echo engine could not start (test error).', kod: 'EKO_BASLAT' };
      return { motor: 'eko', varliklar: adlar.map(function (ad) { return { ad: ad, boyut: varliklar[ad].size, tur: varliklar[ad].type }; }), ayar: ayar };
    },
    eko: async function (id, a) { return a; },
    /* emits n chunks; when cancelled it answers 'bitti' (done) with the text so far (partial result) */
    say: async function (id, a) {
      var metin = '';
      for (var k = 0; k < a.n; k++) {
        if (iptaller[id]) return { metin: metin, iptal: true, adet: k };
        await bekle(a.ms || 5);
        metin += k + ' ';
        yolla(id, 'parca', k + ' ');
        if (k % 5 === 0) yolla(id, 'ilerleme', { biten: k + 1, toplam: a.n });
      }
      return { metin: metin, iptal: false, adet: a.n };
    },
    /* when cancelled it ends with an error (code IPTAL) */
    uzun: async function (id, a) {
      for (var k = 0; k < (a.n || 1000); k++) { if (iptaller[id]) throw { mesaj: 'Cancelled', kod: 'IPTAL' }; await bekle(a.ms || 5); }
      return { tamam: true };
    },
    hata: async function (id, a) { throw { mesaj: a && a.mesaj || 'Test error: invalid input.', kod: 'EKO_HATA', ayrinti: { a: 1 } }; },
    cok: async function () { setTimeout(function () { throw new Error('eko: crashed on purpose'); }, 0); await bekle(60000); },
    tak: async function () { var t = Date.now(); while (Date.now() - t < 60000) { /* tight loop that never hears the cancel */ } return {}; },
    varlik: async function (id, a) {
      var b = varliklar[a.ad];
      if (!b) throw { mesaj: 'Asset was not supplied: ' + a.ad, kod: 'EKO_VARLIK' };
      var dilim = a.son ? b.slice(a.bas || 0, a.son) : b;
      var buf = await dilim.arrayBuffer();
      return { ad: a.ad, boyut: b.size, tur: b.type, sha256: hex(await crypto.subtle.digest('SHA-256', buf)), okunan: buf.byteLength };
    },
    /* reads the Blob from start to end in 16 MiB slices (measures read speed for large models) */
    tara: async function (id, a) {
      var b = varliklar[a.ad], D = 16 << 20, t = performance.now(), top = 0, x = 0;
      for (var o = 0; o < b.size; o += D) { var u = new Uint8Array(await b.slice(o, o + D).arrayBuffer()); top += u.length; x ^= u[0] ^ u[u.length - 1]; yolla(id, 'ilerleme', { biten: top, toplam: b.size }); }
      return { boyut: top, ms: performance.now() - t, x: x };
    },
    ag: async function (id, a) {
      var s = {};
      try { await fetch(a.url || 'http://example.com/x'); s.fetch = 'OPEN'; } catch (e) { s.fetch = 'blocked'; }
      try { importScripts(a.url || 'http://example.com/x.js'); s.importScripts = 'OPEN'; } catch (e) { s.importScripts = 'blocked'; }
      try { var ws = new WebSocket('ws://example.com/'); s.ws = await new Promise(function (r) { ws.onopen = function () { r('OPEN'); }; ws.onerror = function () { r('blocked'); }; setTimeout(function () { r('timeout'); }, 1500); }); } catch (e) { s.ws = 'blocked'; }
      return s;
    },
    wasm: async function (id, a) {
      // (module (func (export "topla") (param i32 i32) (result i32) local.get 0 local.get 1 i32.add))
      var bayt = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0, 7, 9, 1, 5, 116, 111, 112, 108, 97, 0, 0, 10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11]);
      var s = {};
      s.instantiate = (await WebAssembly.instantiate(bayt)).instance.exports.topla(a.a, a.b);
      var url = URL.createObjectURL(new Blob([bayt], { type: 'application/wasm' }));
      s.streaming = (await WebAssembly.instantiateStreaming(fetch(url))).instance.exports.topla(a.a, a.b);
      try { s.eval = (0, eval)('1+1'); } catch (e) { s.eval = 'blocked'; }
      try { importScripts(URL.createObjectURL(new Blob(['self.__ic = 7;'], { type: 'text/javascript' }))); s.importBlob = self.__ic; } catch (e) { s.importBlob = 'blocked: ' + e.message; }
      try { var w2 = new Worker(URL.createObjectURL(new Blob(['postMessage(42)'], { type: 'text/javascript' }))); s.icWorker = await new Promise(function (r) { w2.onmessage = function (o) { r(o.data); }; w2.onerror = function () { r('error'); }; }); } catch (e) { s.icWorker = 'blocked: ' + e.message; }
      return s;
    },
    bellek: async function (id, a) { var u = new Uint8Array(a.mb << 20); for (var k = 0; k < u.length; k += 4096) u[k] = 1; tutulan.push(u); return { mb: a.mb }; },
    bilgi: async function () { return { baslatSayisi: baslatSayisi, ayar: ayar, varliklar: Object.keys(varliklar) }; }
  };
  self.onmessage = function (o) {
    var d = o.data || {}, id = d.id;
    if (d.op === 'iptal') { iptaller[d.args.hedefId] = true; yolla(id, 'bitti', { iptal: d.args.hedefId }); return; }
    var is = isler[d.op];
    if (!is) return yolla(id, 'hata', { mesaj: 'The echo engine does not know this operation: ' + d.op, kod: 'EKO_OP' });
    is(id, d.args || {}).then(function (v) { delete iptaller[id]; yolla(id, 'bitti', v); }, function (e) {
      delete iptaller[id];
      yolla(id, 'hata', e && e.mesaj ? e : { mesaj: String(e && e.message || e), kod: 'EKO_HATA' });
    });
  };
})();
