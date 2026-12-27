/*! YZ kernel — FAKE (deterministic) engines for the skills. For tests/experiments only; never embedded in the product.
 *  node:      const sahteMotor = require('./mock.js');  const motor = sahteMotor({boyut:256});
 *  browser:   loaded AFTER skills.js → YZ.beceri.sahteMotor(ayar)
 *  Interface: {gom(metinler,{tur}), gorselGom(gorseller), llm:{sohbet,cikar,gor}, ocr:{oku}, sayac}
 */
(function (kok, fabrika) {
  if (typeof module === 'object' && module && module.exports) module.exports = fabrika(require('./skills.js').arac);
  else { var b = kok.YZ && kok.YZ.beceri; if (!b) throw new Error('mock.js: önce skills.js yüklenmeli'); b.sahteMotor = fabrika(b.arac); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (arac) {
  'use strict';
  function fnv(s, tohum) { var h = (0x811c9dc5 ^ tohum) >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
  function bekle(ms, sinyal) {
    return new Promise(function (coz, red) {
      if (sinyal && sinyal.aborted) return red(iptal());
      var t = setTimeout(function () { coz(); }, ms || 0);
      if (sinyal) sinyal.addEventListener('abort', function () { clearTimeout(t); red(iptal()); }, { once: true });
    });
  }
  function iptal() { var e = new Error('İşlem iptal edildi.'); e.name = 'AbortError'; return e; }

  // Character n-gram (2,3,4) + word-hash embedding over Turkish-folded text. L2-normalised.
  function metinGom(metin, d) {
    var v = new Float32Array(d), s = arac.sade(metin), kel = s.match(/[a-z0-9]+/g) || [];
    function ekle(oz, w) { var h = fnv(oz, 17); v[h % d] += (h & 0x80000000) ? -w : w; }
    kel.forEach(function (k) {
      ekle('w:' + k, 2);
      var t = '^' + k + '$';
      for (var n = 2; n <= 4; n++) for (var i = 0; i + n <= t.length; i++) ekle(n + ':' + t.substr(i, n), 1);
    });
    var top = 0, i; for (i = 0; i < d; i++) top += v[i] * v[i];
    if (top === 0) { v[0] = 1; return v; }
    top = Math.sqrt(top); for (i = 0; i < d; i++) v[i] /= top;
    return v;
  }
  // Image → 4×4 grid mean RGB (48) + 16-bin brightness histogram = 64 dimensions
  function pikselGom(veri, w, h) {
    var v = new Float32Array(64), say = new Float32Array(16), x, y, i;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var o = (y * w + x) * 4, g = (Math.min(3, Math.floor(y * 4 / h)) * 4 + Math.min(3, Math.floor(x * 4 / w)));
      v[g * 3] += veri[o]; v[g * 3 + 1] += veri[o + 1]; v[g * 3 + 2] += veri[o + 2]; say[g]++;
      var l = (veri[o] * 0.299 + veri[o + 1] * 0.587 + veri[o + 2] * 0.114) | 0;
      v[48 + (l >> 4)] += 1;
    }
    for (i = 0; i < 16; i++) { var s = say[i] || 1; v[i * 3] /= s * 255; v[i * 3 + 1] /= s * 255; v[i * 3 + 2] /= s * 255; v[48 + i] /= (w * h) / 4; }
    var top = 0; for (i = 0; i < 64; i++) top += v[i] * v[i];
    top = Math.sqrt(top) || 1; for (i = 0; i < 64; i++) v[i] /= top;
    return v;
  }
  function baytGom(bayt) {
    var v = new Float32Array(64), i; for (i = 0; i < bayt.length; i++) v[bayt[i] & 63] += 1;
    var top = 0; for (i = 0; i < 64; i++) top += v[i] * v[i];
    top = Math.sqrt(top) || 1; for (i = 0; i < 64; i++) v[i] /= top;
    return v;
  }
  function gorselGomTek(g) {
    if (g && g.data && g.width && g.height) return Promise.resolve(pikselGom(g.data, g.width, g.height));
    if (g && g.veri && g.en && g.boy) return Promise.resolve(pikselGom(g.veri, g.en, g.boy));
    if (typeof HTMLCanvasElement !== 'undefined' && g instanceof HTMLCanvasElement) { var c = g.getContext('2d').getImageData(0, 0, g.width, g.height); return Promise.resolve(pikselGom(c.data, c.width, c.height)); }
    if (typeof Blob !== 'undefined' && g instanceof Blob) {
      if (typeof createImageBitmap === 'function' && /^image\//.test(g.type)) {
        return createImageBitmap(g).then(function (bm) {
          var cv = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(bm.width, bm.height) : Object.assign(document.createElement('canvas'), { width: bm.width, height: bm.height });
          var cx = cv.getContext('2d'); cx.drawImage(bm, 0, 0); var d = cx.getImageData(0, 0, bm.width, bm.height);
          return pikselGom(d.data, d.width, d.height);
        });
      }
      return g.arrayBuffer().then(function (ab) { return baytGom(new Uint8Array(ab)); });
    }
    if (g instanceof Uint8Array) return Promise.resolve(baytGom(g));
    return Promise.reject(new Error('sahte gorselGom: desteklenmeyen girdi'));
  }

  var ANAHTAR = {};
  ('havale eft fast gelen giden gonderen alici odeme odemesi tl try iban aciklama tutar tarih sayin dekont no nolu hesap sube atm nakit cekim ' +
   'yatirma kira maas fatura borc alacak islem masraf komisyon bsmv bedeli mart nisan ocak subat mayis haziran temmuz agustos eylul ekim kasim aralik yatirim').split(' ').forEach(function (k) { ANAHTAR[k] = 1; });
  // the longest run of capitalised words in the text that looks like a person/company name
  function adBul(metin, ipucu) {
    var m = String(metin);
    if (ipucu) { var r = new RegExp('(?:' + ipucu + ')\\s*[:\\-]\\s*([^\\n:;]+?)(?=\\s+(?:TR\\d{2}|\\d|[A-ZÇĞİÖŞÜ]+\\s*:)|\\s*$|\\n)', 'i').exec(m); if (r) return temizle(r[1]); }
    var kel = m.split(/\s+/), enIyi = [], su = [];
    function bitir() { if (su.length > enIyi.length) enIyi = su; su = []; }
    kel.forEach(function (k) {
      var y = k.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü.&]/g, '');
      if (y.length >= 2 && /^[A-ZÇĞİÖŞÜ]/.test(y) && !ANAHTAR[arac.sade(y).replace(/[^a-z]/g, '')] && !/\d/.test(k)) su.push(y); else bitir();
    });
    bitir();
    return enIyi.join(' ');
  }
  function temizle(s) { return s.replace(/\s+/g, ' ').trim(); }
  function semadanCikar(metin, sema) {
    function deger(ad, s) {
      var a = arac.sade(ad), tur = s.type || 'string';
      if (s.enum) {
        var sm = arac.sade(metin);
        for (var i = 0; i < s.enum.length; i++) if (s.enum[i] != null && sm.indexOf(arac.sade(String(s.enum[i]))) >= 0) return s.enum[i];
        return s.enum[s.enum.length - 1];
      }
      if (tur === 'object') return nesne(s);
      if (tur === 'array') return [];
      if (tur === 'boolean') return false;
      if (tur === 'number' || tur === 'integer') { var n = /tutar|miktar|bedel/.test(a) ? arac.tutar(metin) : arac.sayi(metin); n = n == null ? 0 : n; return tur === 'integer' ? Math.round(n) : n; }
      if (/iban/.test(a)) return arac.iban(metin) || '';
      if (/tarih/.test(a)) return arac.tarih(metin) || '';
      if (/tutar|miktar/.test(a)) { var t = arac.tutar(metin); return t == null ? '' : String(t); }
      if (/gonderen/.test(a)) return adBul(metin, 'g[öo]nderen');
      if (/alici/.test(a)) return adBul(metin, 'al[ıi]c[ıi]');
      if (/karsitaraf|unvan|isim|^ad$|adsoyad/.test(a)) return adBul(metin, 'g[öo]nderen|al[ıi]c[ıi]');
      return temizle(String(metin)).slice(0, 60);
    }
    function nesne(s) { var c = {}; Object.keys(s.properties || {}).forEach(function (k) { c[k] = deger(k, s.properties[k]); }); return c; }
    return (sema.type || 'object') === 'object' ? nesne(sema) : deger('deger', sema);
  }

  return function sahteMotor(ayar) {
    ayar = ayar || {};
    var d = ayar.boyut || 256, gecikme = ayar.gecikme || 0;
    var sayac = { gom: 0, gomMetin: 0, gorselGom: 0, sohbet: 0, cikar: 0, gor: 0, oku: 0 };
    var m = {
      sayac: sayac, boyut: d,
      gom: function (metinler, s) {
        var l = typeof metinler === 'string' ? [metinler] : metinler;
        sayac.gom++; sayac.gomMetin += l.length;
        return bekle(gecikme, s && s.sinyal).then(function () { return l.map(function (t) { return metinGom(t, d); }); });
      },
      gorselGom: function (gorseller) {
        var l = Array.isArray(gorseller) ? gorseller : [gorseller]; sayac.gorselGom += l.length;
        return Promise.all(l.map(gorselGomTek));
      },
      llm: {
        sohbet: function (mesajlar, s) {
          sayac.sohbet++; s = s || {};
          var son = mesajlar[mesajlar.length - 1], metin = '[sahte] ' + (son ? son.icerik : '');
          if (ayar.sohbetHata && ayar.sohbetHata(son)) return Promise.reject(new Error('sahte LLM hatası'));
          return bekle(gecikme, s.sinyal).then(function () { if (s.parca) metin.split(' ').forEach(function (p) { s.parca(p + ' '); }); return { metin: metin, tokenSn: 100 }; });
        },
        cikar: function (metin, sema, s) {
          sayac.cikar++;
          if (ayar.cikarHata && ayar.cikarHata(metin)) return Promise.reject(new Error('sahte çıkarım hatası'));
          return bekle(gecikme, s && s.sinyal).then(function () { return semadanCikar(metin, sema); });
        },
        gor: function (gorsel, soru, s) { sayac.gor++; return bekle(gecikme, s && s.sinyal).then(function () { return { metin: '[sahte görsel yanıtı] ' + soru }; }); }
      },
      ocr: {
        // fake OCR: "reads" the content of a text/plain Blob, the text of an object carrying {_metin}, or canvas.dataset.metin
        oku: function (gorsel, s) {
          sayac.oku++;
          var p;
          if (gorsel && typeof gorsel._metin === 'string') p = Promise.resolve(gorsel._metin);
          else if (gorsel && gorsel.dataset && gorsel.dataset.metin != null) p = Promise.resolve(gorsel.dataset.metin);
          else if (typeof Blob !== 'undefined' && gorsel instanceof Blob && /^text\//.test(gorsel.type)) p = gorsel.text();
          else p = Promise.resolve('');
          return bekle(gecikme, s && s.sinyal).then(function () { return p; }).then(function (metin) {
            var satirlar = metin.split(/\r?\n/).filter(function (x) { return x.trim(); }).map(function (x, i) { return { metin: x, kutu: [10, 10 + i * 24, x.length * 9, 20], guven: 0.93 }; });
            var kelimeler = [];
            satirlar.forEach(function (st) { st.metin.split(/\s+/).forEach(function (k, j) { kelimeler.push({ metin: k, kutu: [10 + j * 60, st.kutu[1], k.length * 9, 20], guven: 0.93 }); }); });
            return { metin: metin, satirlar: satirlar, kelimeler: kelimeler };
          });
        }
      }
    };
    if (ayar.gomYok) delete m.gom;
    if (ayar.llmYok) m.llm = {};
    if (ayar.ocrYok) m.ocr = {};
    return m;
  };
});
