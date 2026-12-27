/* Browser test driver: shared suite + browser-specific tests. Result: document.documentElement.dataset.durum = 'bitti' (done),
 * details as JSON inside #rapor. (The page is a test; the product rule "single global YZ" is checked separately for skills.js.) */
(function () {
  'use strict';
  var S = window.YZ.beceri, sahteMotor = S.sahteMotor, kur = window.__yzTestKur;
  var arama = new URLSearchParams(location.search), hizli = arama.has('hizli'), suzgec = arama.get('s');
  var fnYok = false; try { new Function('return 1'); } catch (e) { fnYok = true; }
  var ortam = { tarayici: true, fnYok: fnYok };
  function esit(a, b, m) { var x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m || 'not equal') + ': expected ' + y + ', got ' + x); }
  function dogru(k, m) { if (!k) throw new Error(m || 'condition not met'); }
  function tuval(renk, yazi) {
    var c = document.createElement('canvas'); c.width = 48; c.height = 48;
    var x = c.getContext('2d'); x.fillStyle = renk; x.fillRect(0, 0, 48, 48); x.fillStyle = '#fff'; x.fillRect(4 + (yazi % 5) * 3, 4, 6, 6);
    return c;
  }
  var testler = kur({ olustur: S.olustur, arac: S.arac, ornekHatlar: S.ornekHatlar, hatDogrula: S.hatDogrula }, sahteMotor, ortam);
  function t(ad, fn, yavas) { testler.push({ ad: ad, fn: fn, yavas: !!yavas }); }

  t('browser: skills.js adds only window.YZ; the SPEC functions are attached', function () {
    var ek = window.__yzEklenenGloballer;
    esit(ek, ['YZ'], 'added globals');
    ['benzerlik', 'esle', 'siniflandir', 'ogret', 'modeller', 'modelSil', 'modelDisaAktar', 'modelIceAktar', 'kumele', 'yonlendir', 'hat'].forEach(function (ad) { dogru(typeof window.YZ[ad] === 'function', 'YZ.' + ad); });
    dogru(typeof window.YZ.beceri.adEsle === 'function' && typeof window.YZ.beceri.arac.sade === 'function');
  });
  t('browser: the engine is resolved lazily through YZ (absent first → n-gram fallback, then present → embedding engine)', function () {
    var Y = window.YZ, m = sahteMotor(), eski = { gom: Y.gom, sohbet: Y.sohbet };
    delete Y.gom;
    return Y.siniflandir('elektrik faturası ödemesi', ['maaş', 'fatura', 'kira']).then(function (r0) {
      esit([r0[0].etiket, r0[0].yedek], ['fatura', true], 'character n-gram fallback when there is no embedding engine');
      Y.gom = m.gom; Y.sohbet = m.llm.sohbet;
      return Y.siniflandir('elektrik faturası ödemesi', ['maaş', 'fatura', 'kira']);
    }).then(function (r1) {
      dogru(r1[0].yedek === undefined, 'the fallback is not used once the engine arrives');
      return Y.esle(['kira ödemesi'], ['maaş', 'kira ödeme'], { k: 1 });
    }).then(function (r) {
      esit(r[0][0].i, 1);
      return Y.hat({ adimlar: [{ tur: 'sohbet', istem: 'Selam {metin}' }] }).calistir(['dünya']);
    }).then(function (s) { esit(s[0].yanit, '[sahte] Selam dünya'); if (eski.gom) Y.gom = eski.gom; else delete Y.gom; if (eski.sohbet) Y.sohbet = eski.sohbet; else delete Y.sohbet; });
  });
  t('browser: attaching through the kernel hook YZ.ekle("skills", …); placeholder engine = absent', function () {
    var kayit = {}, durumEk = {}, bos = function () { return Promise.reject(new Error('placeholder')); }; bos._yzBos = true;
    var sahteYZ = { gom: bos, sohbet: bos, durum: function () { return { roller: { embed: { id: 'deneme-gomme' } } }; },
      ekle: function (ad, api) { kayit[ad] = Object.keys(api); Object.keys(api).forEach(function (k) { sahteYZ[k] = api[k]; }); return sahteYZ; },
      durumEkle: function (ad, fn) { durumEk[ad] = fn; } };
    var b = S.bagla(sahteYZ, { depo: null, yedekGomme: false });      // yedekGomme:false → a Turkish error instead of falling back to n-grams when there is no engine
    dogru(kayit.skills.indexOf('hat') >= 0 && kayit.skills.indexOf('beceri') >= 0 && kayit.skills.indexOf('gom') < 0, 'gom belongs to the kernel and is not overwritten');
    dogru(typeof durumEk.gommeOnbellegi === 'function' && durumEk.gommeOnbellegi().boyut === 0);
    return sahteYZ.siniflandir(['x'], ['a', 'b']).then(function () { throw new Error('expected an error'); }, function (e) {
      dogru(/gömme motoru yok/i.test(e.message), 'a placeholder does not count as an engine: ' + e.message);
      var m = sahteMotor(); sahteYZ.gom = m.gom;
      return sahteYZ.ogret('kanca-deneme', [{ metin: 'kira ödemesi', etiket: 'kira' }, { metin: 'kira bedeli', etiket: 'kira' }, { metin: 'maaş ödemesi', etiket: 'maaş' }, { metin: 'maaş bordro', etiket: 'maaş' }]);
    }).then(function () { return sahteYZ.modelDisaAktar('kanca-deneme', { nesne: true }); }).then(function (k) {
      esit(k.gommeKimligi, 'deneme-gomme', 'the embedding model identity is recorded via YZ.durum()');
      return sahteYZ.modelSil('kanca-deneme');
    });
  });
  t('browser: IndexedDB "yz_ogrenme" — the model persists; a new instance sees the same model', function () {
    var ad = 'idb-deneme-' + Date.now(), b1 = S.olustur(sahteMotor()), b2 = S.olustur(sahteMotor());
    esit(b1.depo().tur, 'indexeddb');
    var veri = []; for (var i = 0; i < 8; i++) { veri.push({ metin: 'kira ödemesi daire ' + i, etiket: 'kira' }); veri.push({ metin: 'maaş bordro personel ' + i, etiket: 'maaş' }); }
    return b1.ogret(ad, veri, { yontem: 'lojistik' }).then(function (r) {
      esit(r.n, 16);
      return indexedDB.databases ? indexedDB.databases() : [{ name: 'yz_ogrenme' }];
    }).then(function (dbl) {
      dogru(dbl.some(function (d) { return d.name === 'yz_ogrenme'; }), 'database name');
      return b2.modeller();
    }).then(function (l) {
      dogru(l.some(function (m) { return m.ad === ad && m.n === 16; }), 'the second instance lists the model');
      return b2.siniflandir(['şubat maaş bordro'], { model: ad });
    }).then(function (r) {
      esit(r[0].tahmin || r[0].etiket, 'maaş');
      return b2.modelDisaAktar(ad);
    }).then(function (json) {
      return b1.modelIceAktar(json, { ad: ad + '-kopya' }).then(function () { return b1.modelSil(ad); }).then(function () { return b1.modelSil(ad + '-kopya'); });
    }).then(function () { return b2.modeller(); }).then(function (l) { dogru(!l.some(function (m) { return m.ad.indexOf(ad) === 0; }), 'deleted'); });
  });
  t('browser: persistent pipeline resume on IndexedDB (with Blob rows)', function () {
    var m = sahteMotor({ gecikme: 1 }), b = S.olustur(m), an = 'idb-kosu-' + Date.now();
    var tanim = { adimlar: [{ tur: 'oku' }, { tur: 'kural', girdi: 'metin', fn: 'tutar', cikti: 't' }, { tur: 'sohbet', istem: '{metin}' }] };
    var girdi = []; for (var i = 0; i < 12; i++) girdi.push(new Blob(['Tutar: ' + (i + 1) + '.000,00 TL'], { type: 'text/plain' }));
    var ac = new AbortController();
    return b.hat(tanim).calistir(girdi, { kayitAnahtari: an, yigin: 3, sinyal: ac.signal, ilerleme: function (o) { if (o.biten >= 6) ac.abort(); } }).then(function (k) {
      dogru(k.ozet.iptal && k.ozet.bekleyen > 0);
      var once = m.sayac.oku, b2 = S.olustur(m);
      return b2.hat(tanim).calistir(girdi, { kayitAnahtari: an, yigin: 3 }).then(function (s) {
        dogru(s.ozet.tamamlandi && s.ozet.basarili === 12, JSON.stringify(s.ozet)); esit(m.sayac.oku, 12, 'OCR 12 times in total (before the cancel: ' + once + ')');
        esit(s.map(function (x) { return x.t; }), [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000, 12000]);
        dogru(s[0].gorsel instanceof Blob, 'the Blob is preserved');
        return b2.depo().kosuAl('hat:' + an);
      }).then(function (meta) { esit(meta, null); });
    });
  });
  t('browser: teaching with canvas images (gorselGom)', function () {
    var b = S.olustur(sahteMotor(), { depo: 'bellek' }), veri = [], i;
    esit(b.depo().tur, 'bellek');
    for (i = 0; i < 8; i++) { veri.push({ gorsel: tuval('#c0392b', i), etiket: 'kırmızı' }); veri.push({ gorsel: tuval('#2980b9', i), etiket: 'mavi' }); }
    return b.ogret('tuval', veri, { yontem: 'knn' }).then(function (r) {
      dogru(r.dogruluk > 0.9, 'accuracy ' + r.dogruluk);
      return new Promise(function (coz) { tuval('#c0392b', 3).toBlob(coz, 'image/png'); });
    }).then(function (blob) { return b.siniflandir([blob, tuval('#2980b9', 9)], { model: 'tuval' }); })
      .then(function (r) { esit(r.map(function (x) { return x.tahmin || x.etiket; }), ['kırmızı', 'mavi']); });
  });
  t('browser: expression mode is consistent with the CSP state; WASM state', function () {
    var f = S.arac.ifadeDerle('1 + 1');
    esit(f.kip, fnYok ? 'yorumlayici' : 'function'); esit(f({}, {}), 2);
    var beklenenWasm = document.documentElement.dataset.wasmBeklenen;
    if (beklenenWasm) esit(String(S.arac.wasmVar()), beklenenWasm, 'WASM availability');
    return 'Function: ' + (fnYok ? 'no (CSP) → interpreter' : 'yes') + ', WASM SIMD: ' + (S.arac.wasmVar() ? 'yes' : 'no → pure JS');
  });
  t('browser: the main thread stays responsive during a long operation', function () {
    var d = 384, n = 12000, v = new Float32Array(n * d), i, r = 1;
    for (i = 0; i < v.length; i++) { r = (r * 1103515245 + 12345) & 0x7fffffff; v[i] = r / 0x7fffffff - 0.5; }
    var M = S.arac.paketle(Array.from({ length: n }, function (_, x) { return v.subarray(x * d, (x + 1) * d); }));
    var enUzun = 0, son = performance.now(), say = 0, dur = false;
    (function tik() { var z = performance.now(); enUzun = Math.max(enUzun, z - son); son = z; say++; if (!dur) setTimeout(tik, 0); })();
    return S.arac.enIyiK(M, M, { k: 3, kendiHaric: true }).then(function () { dur = true; dogru(say > 20, 'the timer ran ' + say + ' times'); dogru(enUzun < 400, 'longest freeze ' + enUzun + ' ms'); return n + '×' + n + ': longest main-thread freeze ' + Math.round(enUzun) + ' ms, ' + say + ' timer rounds'; });
  }, true);

  var rapor = { gecen: 0, kalan: 0, atlanan: 0, testler: [], ortam: { fnYok: fnYok, wasm: S.arac.wasmVar(), protokol: location.protocol, ua: navigator.userAgent } };
  var liste = document.getElementById('liste'), ozet = document.getElementById('ozet');
  function yaz(t2, ok, ms, not) {
    var li = document.createElement('li'); li.className = ok === null ? 'atla' : ok ? 'gecti' : 'kaldi';
    li.textContent = (ok === null ? '– ' : ok ? '✓ ' : '✗ ') + t2.ad + (ms != null ? ' (' + ms + ' ms)' : '') + (not ? ' — ' + not : '');
    liste.appendChild(li);
  }
  var t0 = performance.now();
  (function sira(i) {
    if (i >= testler.length) {
      rapor.sureMs = Math.round(performance.now() - t0);
      ozet.textContent = rapor.gecen + ' passed, ' + rapor.kalan + ' failed, ' + rapor.atlanan + ' skipped — ' + rapor.sureMs + ' ms';
      ozet.className = rapor.kalan ? 'kaldi' : 'gecti';
      document.getElementById('rapor').textContent = JSON.stringify(rapor);
      document.documentElement.dataset.durum = 'bitti';
      return;
    }
    var t3 = testler[i];
    if ((hizli && t3.yavas) || (suzgec && t3.ad.indexOf(suzgec) < 0)) { rapor.atlanan++; yaz(t3, null); return sira(i + 1); }
    var tb = performance.now();
    ozet.textContent = 'Running: ' + t3.ad + ' …';
    Promise.resolve().then(t3.fn).then(function (not) {
      var ms = Math.round(performance.now() - tb); rapor.gecen++; rapor.testler.push({ ad: t3.ad, ok: true, ms: ms, not: typeof not === 'string' ? not : null }); yaz(t3, true, ms, typeof not === 'string' ? not : '');
    }, function (e) {
      rapor.kalan++; rapor.testler.push({ ad: t3.ad, ok: false, hata: String(e && e.stack || e).slice(0, 1500) }); yaz(t3, false, null, e && e.message);
    }).then(function () { setTimeout(function () { sira(i + 1); }, 0); });
  })(0);
})();
