/* YZ skills — shared test suite (node and Chromium run the same file).
 * usage: testleriKur(S, sahteMotor, ortam) → [{ad, fn, yavas}]    S = the skills.js export ({olustur, arac, …}) */
(function (kok, fabrika) {
  if (typeof module === 'object' && module && module.exports) module.exports = fabrika();
  else kok.__yzTestKur = fabrika();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function esit(a, b, m) { var x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m || 'not equal') + ': expected ' + y + ', got ' + x); }
  function dogru(k, m) { if (!k) throw new Error(m || 'condition not met'); }
  function yakin(a, b, e, m) { if (!(Math.abs(a - b) <= (e || 1e-6))) throw new Error((m || 'not close') + ': ' + a + ' ≠ ' + b); }
  function firlatir(fn, re, m) {
    return Promise.resolve().then(fn).then(function () { throw new Error((m || 'expected an error') + ' (no error thrown)'); }, function (e) {
      if (/no error thrown/.test(e.message)) throw e;
      if (re && !re.test(e.message)) throw new Error((m || 'error message') + ': /' + re.source + '/ expected, got: ' + e.message);
      return e;
    });
  }
  function rastgele(tohum) { var a = tohum >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  var SABLON = {
    kira: ['kira ödemesi {ay}', 'ev kirası {ay} ayı {ad}', 'işyeri kira bedeli {ay}', 'daire kirası ödeme {ad}', '{ay} kira ve aidat', 'kira {ad} {ay} dönemi'],
    'maaş': ['maaş ödemesi {ay}', '{ay} ayı personel maaşı', 'bordro ücret ödemesi {ad}', 'maaş avansı {ad}', 'ücret bordrosu {ay}', 'personel maaş {ad}'],
    fatura: ['elektrik faturası ödemesi {ay}', 'doğalgaz fatura {ay}', 'su faturası tahsilat', 'telefon faturası {ay}', 'internet fatura ödemesi', 'fatura tahsilatı elektrik {ad}'],
    kripto: ['kripto varlık alımı', 'bitcoin alım satım {ad}', 'kripto borsası para yatırma', 'usdt alımı {ad}', 'kripto platform transfer', 'bitcoin kripto cüzdan {ay}'],
    nakit: ['nakit çekim atm', 'atm nakit yatırma {ad}', 'gişe nakit çekim', 'kasa nakit teslim {ad}', 'nakit avans çekimi atm', 'atm nakit işlem {ay}']
  };
  var AYLAR = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
  var ADLAR = ['Ahmet Yılmaz', 'Ayşe Kaya', 'Mehmet Öztürk', 'Fatma Çelik', 'Deniz İnşaat', 'Kuzey Gıda', 'Işık Tekstil', 'Gül Şahin', 'Okan Güneş', 'Çınar Lojistik'];
  function veriUret(adetler, tohum) {
    var r = rastgele(tohum || 1), l = [];
    Object.keys(adetler).forEach(function (et) {
      for (var i = 0; i < adetler[et]; i++) {
        var s = SABLON[et][Math.floor(r() * SABLON[et].length)];
        l.push({ metin: s.replace('{ay}', AYLAR[Math.floor(r() * 12)]).replace('{ad}', ADLAR[Math.floor(r() * ADLAR.length)]) + ' ' + Math.floor(r() * 9000 + 100), etiket: et });
      }
    });
    return l;
  }
  var KONU = {
    kira: 'kira kirası daire ev işyeri aidat kiracı konut depozito kontrat'.split(' '),
    kripto: 'kripto bitcoin usdt borsa cüzdan token coin ethereum platform varlık'.split(' '),
    nakit: 'nakit atm çekim yatırma gişe kasa banknot vezne elden para'.split(' '),
    fatura: 'fatura elektrik doğalgaz su telefon internet tahsilat abone sayaç tüketim'.split(' ')
  };
  function konuUret(adet, tohum) {     // each text: 5 words from the topic vocabulary + a number
    var r = rastgele(tohum), l = [];
    Object.keys(KONU).forEach(function (k) {
      for (var i = 0; i < adet; i++) { var w = []; for (var j = 0; j < 5; j++) w.push(KONU[k][Math.floor(r() * 10)]); l.push({ metin: w.join(' ') + ' ' + Math.floor(r() * 900 + 100), etiket: k }); }
    });
    return l;
  }
  function gorselUret(renk, tohum) {     // 16×16 ImageData-like object
    var r = rastgele(tohum), w = 16, h = 16, d = new Uint8ClampedArray(w * h * 4);
    for (var i = 0; i < w * h; i++) { d[i * 4] = renk[0] + r() * 40 - 20; d[i * 4 + 1] = renk[1] + r() * 40 - 20; d[i * 4 + 2] = renk[2] + r() * 40 - 20; d[i * 4 + 3] = 255; }
    return { data: d, width: w, height: h };
  }
  function bellekDepo() {
    var m = new Map(), k = new Map(), kop = function (x) { return JSON.parse(JSON.stringify(x)); };
    return { tur: 'test', al: function (a) { return Promise.resolve(m.has(a) ? kop(m.get(a)) : null); }, koy: function (x) { m.set(x.ad, kop(x)); return Promise.resolve(); },
      sil: function (a) { m.delete(a); return Promise.resolve(true); }, liste: function () { return Promise.resolve(Array.from(m.values()).map(kop)); },
      kosuAl: function (a) { return Promise.resolve(k.has(a) ? k.get(a) : null); }, kosuKoy: function (a, v) { k.set(a, v); return Promise.resolve(); }, kosuSil: function (a) { k.delete(a); return Promise.resolve(); }, _k: k };
  }

  return function testleriKur(S, sahteMotor, ortam) {
    ortam = ortam || {};
    var A = S.arac, T = [];
    function t(ad, fn, yavas) { T.push({ ad: ad, fn: fn, yavas: !!yavas }); }
    function yeni(motorAyar, ayar) { var m = sahteMotor(motorAyar); var b = S.olustur(m, Object.assign({ depo: bellekDepo() }, ayar)); b._m = m; return b; }

    // ------------------------------------------------------------------ Turkish helpers
    t('tr: İ/ı upper/lower case and diacritic folding', function () {
      esit(A.trKucuk('IŞIK İNCİ DİYARBAKIR'), 'ışık inci diyarbakır');
      esit(A.trBuyuk('ışık inci'), 'IŞIK İNCİ');
      esit(A.trBaslik('ahmet YILMAZ ığdır'), 'Ahmet Yılmaz Iğdır');
      esit(A.sade('  İSTANBUL   Iğdır ŞÇÖĞÜ ışık âlâ '), 'istanbul igdir scogu isik ala');
      dogru(A.trEsit('ISPARTA', 'ısparta') && A.trEsit('İzmir', 'IZMIR'));
      esit(A.kelimeler('Çok-güzel, 3 ŞEY!'), ['cok', 'guzel', '3', 'sey']);
    });
    t('tr: name normalisation (title / company suffix)', function () {
      esit(A.adNormal('AHMET YILMAZ İNŞ. SAN. VE TİC. LTD. ŞTİ.'), 'ahmet yilmaz ins');
      esit(A.adNormal('Kuzey Gıda A.Ş.'), 'kuzey gida');
      esit(A.adNormal('Sn. Dr. Ayşe KAYA'), 'ayse kaya');
      esit(A.adNormal('A.Ş.'), 'as', 'not removed when only the suffix would remain');
      esit(A.adNormal('Kuzey Gıda A.Ş.', { unvanAt: false }), 'kuzey gida as');
    });
    t('benzerlik: Jaro-Winkler / Levenshtein known values', function () {
      yakin(A.jaroWinkler('MARTHA', 'MARHTA'), 0.9611, 1e-3);
      yakin(A.jaroWinkler('DIXON', 'DICKSONX'), 0.8133, 1e-3);
      yakin(A.jaro('CRATE', 'TRACE'), 0.7333, 1e-3);
      esit(A.levenshtein('kitten', 'sitting'), 3);
      esit(A.jaroWinkler('', 'a'), 0); esit(A.jaroWinkler('abc', 'abc'), 1);
    });
    t('benzerlik: person/company name ranking is sensible', function () {
      var f = A.adBenzerligi;
      dogru(f('Ahmet Yılmaz', 'YILMAZ AHMET') > 0.97, 'word order swap');
      dogru(f('Ahmet Yılmaz', 'A. Yılmaz') > 0.85, 'initial');
      dogru(f('Öz Yapı', 'Ozyapi') > 0.9, 'fused spelling + diacritics');
      esit(f('Deniz İnşaat San. Tic. Ltd. Şti.', 'Deniz Insaat Sanayi ve Ticaret Limited Şirketi'), 1);
      dogru(f('Ahmet Yılmaz', 'Mehmet Yılmaz') < f('Ahmet Yılmaz', 'Ahmet Yilmaz'), 'a different first name scores lower');
      dogru(f('Ahmet Yılmaz', 'Ayşe Kaya') < 0.6);
      dogru(f('Deniz İnşaat', 'Deniz Gıda') < 0.75);
      dogru(f('Daire 12 Sitesi', 'Daire 21 Sitesi') < f('Daire 12 Sitesi', 'Daire 12 Sites'), 'numbers must match exactly');
      esit(f('', 'x'), 0);
    });
    t('extractors: number and amount', function () {
      esit(A.sayilar('Toplam 1.234.567,89 TL ve 12,5 ile 1,234.50 ve 42 adet 3.5'), [1234567.89, 12.5, 1234.5, 42, 3.5]);
      esit(A.sayiCoz('(1.250,00)'), -1250); esit(A.sayiCoz('-3,5'), -3.5); esit(A.sayiCoz('abc'), null); esit(A.sayiCoz('1.2.3'), null);
      esit(A.tutarlar('₺1.250,00 ödendi; 300 USD, 45,5 EUR 12 adet').map(function (x) { return [x.deger, x.paraBirimi]; }), [[1250, 'TRY'], [300, 'USD'], [45.5, 'EUR']]);
      esit(A.tutar('18.500,00 TL'), 18500); esit(A.tutar(42), 42); esit(A.tutar('ref 12345 tutar 99,90'), 99.9); esit(A.tutar('yok'), null);
    });
    t('extractors: date', function () {
      esit(A.tarihler('12.03.2024 ve 2023-11-05, 5 Mart 2021; 31/02/2024 01-01-24, 29.02.2024, 29.02.2023'), ['2024-03-12', '2023-11-05', '2021-03-05', '2024-01-01', '2024-02-29']);
      esit(A.tarih('İşlem tarihi: 7 AĞUSTOS 2022'), '2022-08-07'); esit(A.tarih('yok'), null);
    });
    t('extractors: IBAN / TCKN / VKN / phone / card / mask', function () {
      var l = A.ibanlar('IBAN: TR33 0006 1005 1978 6457 8413 26 ve tr330006100519786457841327, GB82 WEST 1234 5698 7654 32');
      esit(l.map(function (x) { return [x.iban, x.gecerli]; }), [['TR330006100519786457841326', true], ['TR330006100519786457841327', false], ['GB82WEST12345698765432', true]]);
      esit(A.iban('x TR330006100519786457841327 y TR33 0006 1005 1978 6457 8413 26'), 'TR330006100519786457841326', 'the valid one takes precedence');
      dogru(A.ibanGecerli('DE89370400440532013000') && !A.ibanGecerli('DE89370400440532013001') && !A.ibanGecerli('TR12'));
      esit(A.tcknler('TCKN 10000000146 ve 12345678901, 100000001461'), ['10000000146']);
      var gecerliVkn = 0; for (var i = 0; i < 10; i++) if (A.vknGecerli('123456789' + i)) gecerliVkn++;
      esit(gecerliVkn, 1, 'exactly one value of the last digit is valid');
      esit(A.telefonlar('0532 123 45 67, +90 (212) 555 12 34, 12345'), ['5321234567', '2125551234']);
      esit(A.kartNolar('4111 1111 1111 1111 ve 4111 1111 1111 1112'), ['4111111111111111']);
      esit(A.epostalar('a.b@ornek.com.tr, x@y'), ['a.b@ornek.com.tr']);
      esit(A.maskele('TR33 0006 1005 1978 6457 8413 26 / 10000000146'), 'TR33****1326 / 100*****146');
    });

    // ------------------------------------------------------------------ matrix kernel
    function rastMatris(n, d, tohum) {
      var r = rastgele(tohum), v = [];
      for (var i = 0; i < n; i++) { var f = new Float32Array(d); for (var j = 0; j < d; j++) f[j] = r() - 0.5; v.push(f); }
      return A.paketle(v);
    }
    function kabaKuvvet(Q, C, k, esik) {
      var c = [];
      for (var q = 0; q < Q.n; q++) {
        var l = [];
        for (var i = 0; i < C.n; i++) { var s = 0; for (var j = 0; j < Q.d; j++) s += Q.veri[q * Q.d + j] * C.veri[i * C.d + j]; if (esik == null || s >= esik) l.push({ i: i, skor: s }); }
        l.sort(function (x, y) { return y.skor - x.skor; }); c.push(l.slice(0, k));
      }
      return c;
    }
    function topkKarsilastir(wasm) {
      return function () {
        A.wasmKapat(!wasm ? true : false);
        if (wasm && !A.wasmVar()) { A.wasmKapat(false); if (!A.wasmVar()) return 'no WASM SIMD — skipped'; }
        var Q = rastMatris(300, 67, 3), C = rastMatris(777, 67, 4);
        return A.enIyiK(Q, C, { k: 7 }).then(function (ham) {
          var l = A.hamdanListe(ham), kk = kabaKuvvet(Q, C, 7);
          for (var q = 0; q < Q.n; q++) for (var j = 0; j < 7; j++) { esit(l[q][j].i, kk[q][j].i, 'rank q=' + q + ' j=' + j); yakin(l[q][j].skor, kk[q][j].skor, 1e-4); }
          return A.enIyiK(Q, C, { k: 50, esik: 0.2 });
        }).then(function (ham) {
          var l = A.hamdanListe(ham), kk = kabaKuvvet(Q, C, 50, 0.2);
          for (var q = 0; q < Q.n; q++) esit(l[q].map(function (x) { return x.i; }), kk[q].map(function (x) { return x.i; }), 'thresholded q=' + q);
          return A.enIyiK(C, C, { k: 1, kendiHaric: true });
        }).then(function (ham) {
          for (var q = 0; q < C.n; q++) dogru(ham.idx[q] !== q && ham.idx[q] >= 0, 'self excluded');
          return A.enIyiK(Q, rastMatris(3, 67, 9), { k: 10 });
        }).then(function (ham) { esit(ham.k, 3, 'k is clipped to the candidate count'); A.wasmKapat(false); return (wasm ? 'wasm' : 'js'); });
      };
    }
    t('mat: top k = brute force (WASM SIMD)', topkKarsilastir(true));
    t('mat: top k = brute force (pure JS fallback)', topkKarsilastir(false));
    t('mat: cosine; dimension mismatch gives a Turkish error', function () {
      yakin(A.kosinus([1, 0], [1, 0]), 1); yakin(A.kosinus([1, 0], [0, 2]), 0); yakin(A.kosinus([1, 1], [-1, -1]), -1);
      return firlatir(function () { return yeni().benzerlik([1, 2], [1, 2, 3]); }, /boyut/i);
    });

    // ------------------------------------------------------------------ embedding cache, esle
    t('gom: cache — the same text is not recomputed, duplicates computed once', function () {
      var b = yeni();
      return b.gom(['a b c', 'a b c', 'x y']).then(function (v) {
        esit(v.length, 3); dogru(v[0] === v[1], 'same vector object'); esit(b._m.sayac.gomMetin, 2);
        return b.gom(['x y', 'yeni']);
      }).then(function () {
        esit(b._m.sayac.gomMetin, 3);
        return b.gom(['x y'], { tur: 'belge' });
      }).then(function () {
        esit(b._m.sayac.gomMetin, 4, 'the type is a separate key');
        var d = b.onbellek.durum(); esit(d.boyut, 4); dogru(d.isabet >= 2);
        var k = yeni(null, { onbellekBoyutu: 3 });
        return k.gom(['1', '2', '3', '4', '5']).then(function () { esit(k.onbellek.durum().boyut, 3, 'maximum size'); });
      });
    });
    t('benzerlik + esle: text, threshold, k, single query, vector input', function () {
      var b = yeni();
      return b.benzerlik('kira ödemesi mart', 'KİRA ÖDEMESİ NİSAN').then(function (s) {
        dogru(s > 0.5, 'close texts: ' + s);
        return b.benzerlik('kira ödemesi', 'bitcoin alımı');
      }).then(function (s) {
        dogru(s < 0.2, 'distant texts: ' + s);
        return b.esle(['ev kirası', 'elektrik faturası', 'zzz qqq'], ['kira ödemesi', 'fatura elektrik', 'maaş'], { k: 2, esik: 0.15 });
      }).then(function (r) {
        esit(r.length, 3); esit(r[0][0].i, 0); esit(r[1][0].i, 1); esit(r[2], [], 'empty below the threshold');
        dogru(r[1].length <= 2 && r[1][0].skor >= (r[1][1] ? r[1][1].skor : 0));
        return b.esle('elektrik faturası', ['kira ödemesi', 'fatura elektrik']);
      }).then(function (r) {
        esit(r.length, 1); esit(r[0].length, 1); esit(r[0][0].i, 1);
        return b.esle([new Float32Array([1, 0, 0])], [new Float32Array([0, 1, 0]), new Float32Array([2, 0, 0])], { k: 1 });
      }).then(function (r) { esit(r[0][0].i, 1); yakin(r[0][0].skor, 1, 1e-5); });
    });
    t('adEsle: hybrid (embedding + character) name matching', function () {
      var b = yeni(), liste = ['Ahmet Yılmaz', 'Deniz İnşaat Sanayi ve Ticaret Limited Şirketi', 'Mehmet Öztürk', 'Kuzey Gıda A.Ş.', 'Ayşe Nur Kaya', 'Mehmet Yılmaz'];
      return b.adEsle(['YILMAZ AHMET', 'Deniz Insaat Ltd Sti', 'KUZEY GIDA ANONIM SIRKETI', 'A. N. Kaya', 'Zeynep Arslan', 'mehmet ozturk'], liste, { k: 2, esik: 0.6 }).then(function (r) {
        esit(r[0][0].i, 0); dogru(r[0][0].skor > 0.95);
        esit(r[1][0].i, 1); esit(r[1][0].skor, 1);
        esit(r[2][0].i, 3); esit(r[3][0].i, 4, 'initials');
        esit(r[4], [], 'name not in the list');
        esit(r[5][0].i, 2); esit(r[5][0].skor, 1);
        dogru(r[0][0].gomme === undefined && r[0][0].karakter != null, 'default: character only (embedding is not called)'); esit(b._m.sayac.gomMetin, 0);
        esit(r[1][0].karar, 'kesin'); dogru(['kesin', 'güçlü', 'olası', 'zayıf'].indexOf(r[3][0].karar) >= 0);
        return b.adEsle(['YILMAZ AHMET'], liste, { gomme: true });
      }).then(function (r) {
        esit(r[0][0].i, 0); dogru(r[0][0].gomme != null && b._m.sayac.gomMetin > 0, 'with {gomme:true} the embedding is blended in');
        return b.esle(['YILMAZ AHMET'], liste, { karma: true });
      }).then(function (r) {
        esit(r[0][0].i, 0);
        var siz = yeni({ gomYok: true });
        return siz.adEsle(['YILMAZ AHMET', 'Ozturk Mehmet'], liste, { gomme: false }).then(function (r2) {
          esit(r2[0][0].i, 0); esit(r2[1][0].i, 2); dogru(r2[0][0].gomme === undefined);
          return firlatir(function () { return siz.adEsle(['x'], liste, { gomme: true }); }, /gömme motoru yok/i);
        });
      });
    });
    t('adEsle: 3000 queries × 2000 candidates (character only) is fast', function () {
      var b = yeni({ gomYok: true }), r = rastgele(5), adlar = [], soy = ['Yılmaz', 'Kaya', 'Demir', 'Çelik', 'Şahin', 'Öztürk', 'Aydın', 'Arslan', 'Doğan', 'Kılıç', 'Aslan', 'Çetin', 'Kara', 'Koç', 'Kurt', 'Özkan', 'Şimşek', 'Polat', 'Korkmaz', 'Güneş'];
      var on = ['Ahmet', 'Mehmet', 'Ayşe', 'Fatma', 'Mustafa', 'Emine', 'Ali', 'Hatice', 'Hüseyin', 'Zeynep', 'İbrahim', 'Elif', 'Osman', 'Meryem', 'Yusuf', 'Özlem', 'Murat', 'Şerife', 'Ömer', 'Çağla'];
      for (var i = 0; i < 2000; i++) adlar.push(on[Math.floor(r() * 20)] + ' ' + on[Math.floor(r() * 20)] + ' ' + soy[Math.floor(r() * 20)] + ' ' + soy[Math.floor(r() * 20)] + i);
      var sorgu = []; for (i = 0; i < 3000; i++) { var a = adlar[i % 2000].split(' '); sorgu.push(A.trBuyuk(a[3] + ' ' + a[0] + ' ' + a[1] + ' ' + a[2])); }
      var t0 = Date.now();
      return b.adEsle(sorgu, adlar, { k: 1 }).then(function (res) {
        var isabet = 0; for (var q = 0; q < 3000; q++) if (res[q][0] && res[q][0].i === q % 2000) isabet++;
        dogru(isabet / 3000 > 0.98, 'hits ' + isabet);
        return isabet + '/3000, ' + (Date.now() - t0) + ' ms';
      });
    }, true);

    // ------------------------------------------------------------------ zero-shot classification, routing
    t('siniflandir (zero-shot): label/description embeddings, calibrated score', function () {
      var b = yeni(), et = ['kira', 'maaş', 'fatura', 'kripto', 'nakit'];
      var ac = { kira: 'kira ödemesi ev kirası işyeri kira aidat daire', 'maaş': 'maaş ücret bordro personel avans', fatura: 'elektrik su doğalgaz telefon internet fatura tahsilat', kripto: 'kripto varlık bitcoin usdt borsa cüzdan platform', nakit: 'nakit çekim yatırma atm gişe kasa' };
      var veri = veriUret({ kira: 30, 'maaş': 30, fatura: 30, kripto: 30, nakit: 30 }, 2);
      return b.siniflandir(veri.map(function (x) { return x.metin; }), et, { aciklamalar: ac }).then(function (r) {
        var d = 0; r.forEach(function (x, i) { if (x.etiket === veri[i].etiket) d++; });
        dogru(d / veri.length > 0.9, 'accuracy ' + (d / veri.length));
        var top = 0; r[0].hepsi.forEach(function (h) { top += h.skor; dogru(h.ham != null); }); yakin(top, 1, 1e-6, 'scores sum to 1');
        esit(r[0].hepsi.length, 5); dogru(r[0].hepsi[0].skor >= r[0].hepsi[1].skor); esit(r[0].etiket, r[0].hepsi[0].etiket);
        return b.siniflandir('şubat ayı personel maaşı', et, { aciklamalar: ac }).then(function (tek) {
          dogru(Array.isArray(tek) && tek.length === 1, 'single text → one-element array'); esit(tek[0].etiket, 'maaş');
          return 'accuracy ' + (d / veri.length).toFixed(3);
        });
      });
    });
    t('siniflandir (zero-shot): multi-label, threshold → emin değil (not sure), errors', function () {
      var b = yeni();
      return b.siniflandir(['kira ve elektrik faturası ödemesi'], ['kira', 'fatura', 'bitcoin', 'maaş'], { cokEtiket: true }).then(function (r) {
        dogru(r[0].etiketler.indexOf('kira') >= 0 && r[0].etiketler.indexOf('fatura') >= 0, JSON.stringify(r[0].etiketler));
        dogru(r[0].etiketler.indexOf('bitcoin') < 0);
        return b.siniflandir(['qwxz plmk vvtt'], ['kira', 'fatura', 'bitcoin'], { esik: 0.9 });
      }).then(function (r) {
        esit(r[0].etiket, 'emin değil'); dogru(r[0].eminDegil && r[0].tahmin);
        return firlatir(function () { return b.siniflandir(['x'], []); }, /en az bir etiket/i);
      }).then(function () { return firlatir(function () { return b.siniflandir(['x'], 'kira'); }, /etiket listesi ya da/i); })
        // no embedding model → the character n-gram fallback runs (r.yedek); with {yedekGomme:false} the old behaviour (Turkish error)
        .then(function () { return yeni({ gomYok: true }).siniflandir(['MART AYI KİRA ÖDEMESİ', 'maas odemesi'], ['kira', 'maaş', 'fatura']); })
        .then(function (r) { esit(r.map(function (x) { return x.etiket; }), ['kira', 'maaş']); dogru(r[0].yedek === true && r[0].marj > 0.15, 'fallback flag + margin'); })
        .then(function () { return firlatir(function () { return yeni({ gomYok: true }, { yedekGomme: false }).siniflandir(['x'], ['a', 'b']); }, /gömme motoru yok/i); });
    });
    t('yonlendir: examples / description / condition / default', function () {
      var b = yeni(), rota = [{ ad: 'nakit', ornekler: ['nakit çekim', 'atm nakit yatırma'] }, { ad: 'kira', aciklama: 'kira ödemesi ev kirası' }, { ad: 'kripto', ornekler: ['bitcoin alımı'], aciklama: 'kripto varlık borsa' }];
      return b.yonlendir('atm den nakit çekim', rota).then(function (r) {
        esit(r.ad, 'nakit'); dogru(r.skor > 0.5 && r.hepsi.length === 3);
        return b.yonlendir(['ev kirası mart', 'kripto borsa transfer'], rota);
      }).then(function (r) {
        esit(r.map(function (x) { return x.ad; }), ['kira', 'kripto']);
        return b.yonlendir('zzqq xxww', rota, { hamEsik: 0.2, varsayilan: 'diğer' });
      }).then(function (r) {
        esit(r.ad, 'diğer'); esit(r.neden, 'varsayilan');
        return b.yonlendir([{ metin: 'kira', tutar: 900000 }, { metin: 'ev kirası', tutar: 5 }], [{ ad: 'büyük', kosul: { alan: 'tutar', op: 'buyuk', deger: 100000 } }].concat(rota));
      }).then(function (r) {
        esit(r[0].ad, 'büyük'); esit(r[0].neden, 'kosul'); esit(r[1].ad, 'kira');
        return firlatir(function () { return b.yonlendir('x', [{ ad: 'a' }]); }, /ornekler.*aciklama.*kosul/);
      });
    });

    // ------------------------------------------------------------------ learning
    var EGITIM = veriUret({ kira: 24, 'maaş': 24, fatura: 24, kripto: 24, nakit: 24 }, 11), SINAMA = veriUret({ kira: 12, 'maaş': 12, fatura: 12, kripto: 12, nakit: 12 }, 99);
    function sinamaDogrulugu(b, ad) {
      return b.siniflandir(SINAMA.map(function (x) { return x.metin; }), { model: ad }, { eminDegilEsik: 0 }).then(function (r) {
        var d = 0; r.forEach(function (x, i) { if ((x.tahmin || x.etiket) === SINAMA[i].etiket) d++; });
        return d / SINAMA.length;
      });
    }
    ['knn', 'lojistik', 'mlp'].forEach(function (yontem) {
      t('ogret: ' + yontem + ' — cross-validation accuracy and a separate test set', function () {
        var b = yeni();
        return b.ogret('m-' + yontem, EGITIM, { yontem: yontem }).then(function (r) {
          esit(r.ad, 'm-' + yontem); esit(r.n, 120); esit(r.yontem, yontem); esit(r.etiketler.length, 5);
          dogru(r.dogruluk > 0.9, 'CV accuracy ' + r.dogruluk);
          dogru(r.makroF1 > 0.9 && r.karisiklik.length === 5 && r.sinifBasina.kira.n === 24);
          esit(r.gecerleme, yontem === 'knn' ? 'birini-disarida-birak' : 'katmanli-k-kat');
          dogru(r.eminDegilEsik > 0 && r.eminDegilEsik < 1 && r.kapsama > 0.5, 'threshold ' + r.eminDegilEsik);
          return sinamaDogrulugu(b, 'm-' + yontem).then(function (d) {
            dogru(d > 0.9, 'test accuracy ' + d);
            return 'CV ' + r.dogruluk.toFixed(3) + ', test ' + d.toFixed(3) + ', ' + r.sureMs + ' ms';
          });
        });
      });
    });
    t('ogret: an input identical to a training example (spelling differences vanish in preprocessing) gets its own label and is never \'emin değil\'; {ezber:false} turns this off', function () {
      var b = yeni(), az = [['kira ödemesi ocak', 'kira'], ['maaş ödemesi ocak', 'maas'], ['kira bedeli', 'kira'], ['maaş avansı', 'maas'], ['kira mart', 'kira'], ['mart maaş', 'maas']]
        .map(function (x) { return { metin: x[0], etiket: x[1] }; });
      return b.ogret('ezber', az, { yontem: 'knn', eminDegilEsik: 0.999999 }).then(function () {
        return b.siniflandir(['KİRA ÖDEMESİ OCAK', 'Maaş  avansı'], { model: 'ezber' });
      }).then(function (r) {
        esit(r.map(function (x) { return x.etiket; }), ['kira', 'maas'], 'training examples get their own label');
        dogru(r[0].ezber === true && !r[0].eminDegil, 'memorisation flag');
        return b.siniflandir(['bambaşka bir cümle xyz'], { model: 'ezber' });
      }).then(function (r) {
        dogru(!r[0].ezber, 'an input not in the training set does not count as memorised');
      });
    });

    t('ogret: automatic method selection, modeller(), output shape', function () {
      var b = yeni();
      return b.ogret('oto', EGITIM).then(function (r) {
        dogru(r.yontem === 'knn' || r.yontem === 'lojistik'); dogru(r.denenen.knn != null && r.denenen.lojistik != null);
        return b.siniflandir('nisan ayı ev kirası', { model: 'oto' });
      }).then(function (r) {
        esit(r.length, 1); esit(r[0].etiket, 'kira'); dogru(r[0].skor > 0.5 && r[0].hepsi.length === 5);
        return b.modeller();
      }).then(function (l) {
        esit(l.length, 1); esit(l[0].ad, 'oto'); esit(l[0].n, 120); esit(l[0].girdi, 'metin'); dogru(l[0].dogruluk > 0.9 && l[0].guncelleme);
      });
    });
    t("ogret: 'emin değil' (not sure) — out-of-distribution input is rejected, threshold is adjustable", function () {
      var b = yeni();
      return b.ogret('e', EGITIM, { yontem: 'lojistik' }).then(function () {
        return b.siniflandir(['qwxz plmk vvtt jjhh', 'hava bugün çok güzel piknik yapalım', 'mart ayı kira ödemesi'], { model: 'e' });
      }).then(function (r) {
        esit(r[0].etiket, 'emin değil'); dogru(r[0].eminDegil && typeof r[0].tahmin === 'string');
        esit(r[1].etiket, 'emin değil'); esit(r[2].etiket, 'kira'); dogru(!r[2].eminDegil);
        return b.ogret('e2', EGITIM, { yontem: 'knn', eminDegilEsik: 0.999, yakinlikDenetimi: false });
      }).then(function (r) {
        esit(r.eminDegilEsik, 0.999); dogru(r.kapsama < 1);
        return b.ogret('e3', EGITIM, { yontem: 'knn', eminDegilEsik: 0, yakinlikDenetimi: false });
      }).then(function () { return b.siniflandir(['qwxz plmk'], { model: 'e3' }); })
        .then(function (r) { dogru(r[0].etiket !== 'emin değil', 'threshold 0 → no rejection'); return firlatir(function () { return b.ogret('e4', EGITIM, { eminDegilEsik: 5 }); }, /eminDegilEsik/); });
    });
    t('ogret: class imbalance — weighted learning preserves minority recall', function () {
      // the minority class is mostly made of the same templates and carries just one distinguishing word
      var b = yeni(), veri = veriUret({ kira: 160 }, 21);
      veri.forEach(function (x, i) { if (i % 16 === 0) { x.metin = x.metin + ' elden'; x.etiket = 'nakit'; } });
      return b.ogret('d1', veri, { yontem: 'lojistik', dengele: true }).then(function (r1) {
        dogru(r1.uyarilar.some(function (u) { return /dengesiz/.test(u); }), 'imbalance warning');
        dogru(r1.sinifBasina.nakit.duyarlilik >= 0.7, 'minority recall ' + r1.sinifBasina.nakit.duyarlilik);
        dogru(r1.dengeliDogruluk != null);
        return b.ogret('d2', veri, { yontem: 'knn', dengele: true }).then(function (r2) {
          return b.ogret('d3', veri, { yontem: 'knn', dengele: false }).then(function (r3) {
            dogru(r2.sinifBasina.nakit.duyarlilik >= r3.sinifBasina.nakit.duyarlilik, 'balanced kNN is at least as good as unbalanced');
            return b.ogret('d4', veri, { yontem: 'lojistik', dengele: false }).then(function (r4) {
              dogru(r1.sinifBasina.nakit.duyarlilik >= r4.sinifBasina.nakit.duyarlilik, 'balanced logistic is at least as good as unbalanced');
              return 'minority (10/160) recall — logistic balanced ' + r1.sinifBasina.nakit.duyarlilik.toFixed(2) + ' / unbalanced ' + r4.sinifBasina.nakit.duyarlilik.toFixed(2) + '; kNN balanced ' + r2.sinifBasina.nakit.duyarlilik.toFixed(2) + ' / unbalanced ' + r3.sinifBasina.nakit.duyarlilik.toFixed(2);
            });
            return 'logistic minority recall ' + r1.sinifBasina.nakit.duyarlilik.toFixed(2) + ', kNN balanced ' + r2.sinifBasina.nakit.duyarlilik.toFixed(2) + ' / unbalanced ' + r3.sinifBasina.nakit.duyarlilik.toFixed(2);
          });
        });
      });
    });
    t('ogret: incremental add — old examples are not re-embedded, new label, label correction', function () {
      var b = yeni(), ilk = EGITIM.filter(function (x) { return x.etiket === 'kira' || x.etiket === 'maaş'; });
      return b.ogret('a', ilk, { yontem: 'lojistik' }).then(function (r) {
        esit(r.n, 48); esit(r.etiketler, ['kira', 'maaş']);
        b.onbellek.temizle(); b._m.sayac.gomMetin = 0;
        var yeniler = EGITIM.filter(function (x) { return x.etiket === 'kripto'; });
        return b.ogret('a', yeniler, { ekle: true }).then(function (r2) {
          esit(r2.n, 48 + new Set(yeniler.map(function (x) { return x.metin; })).size); esit(r2.etiketler, ['kira', 'maaş', 'kripto']); esit(r2.yontem, 'lojistik', 'the method is kept');
          esit(b._m.sayac.gomMetin, new Set(yeniler.map(function (x) { return A.gommeNormal(x.metin); })).size, 'only the new examples were embedded (those unique after preprocessing)');
          return b.siniflandir('bitcoin alım satım', { model: 'a' });
        });
      }).then(function (r) {
        esit(r[0].etiket, 'kripto');
        return b.ornekEkle('a', [{ metin: ilk[0].metin, etiket: 'maaş' }]);       // same text, new label → correction
      }).then(function (r) {
        return b.modelDisaAktar('a', { nesne: true }).then(function (k) {
          var ayni = k.ornekler.filter(function (o) { return o.metin === ilk[0].metin; });
          esit(ayni.length, 1, 'no duplicate'); esit(ayni[0].etiket, 'maaş'); esit(r.n, k.ornekler.length);
          return firlatir(function () { return b.ogret('a', [{ gorsel: gorselUret([200, 0, 0], 1), etiket: 'x' }], { ekle: true }); }, /farklı türde örnek/);
        });
      });
    });
    t('ogret: with image embeddings (gorselGom) and ready-made vectors', function () {
      var b = yeni(), veri = [], i;
      for (i = 0; i < 12; i++) { veri.push({ gorsel: gorselUret([220, 40, 40], i), etiket: 'kırmızı' }); veri.push({ gorsel: gorselUret([40, 40, 220], 100 + i), etiket: 'mavi' }); veri.push({ gorsel: gorselUret([40, 200, 40], 200 + i), etiket: 'yeşil' }); }
      return b.ogret('g', veri, { yontem: 'knn' }).then(function (r) {
        esit(r.n, 36); dogru(r.dogruluk > 0.95, 'image CV ' + r.dogruluk);
        return b.siniflandir([gorselUret([210, 50, 50], 999), gorselUret([50, 50, 210], 998)], { model: 'g' });
      }).then(function (r) {
        esit(r.map(function (x) { return x.etiket; }), ['kırmızı', 'mavi']);
        return b.modeller();
      }).then(function (l) {
        esit(l[0].girdi, 'gorsel');
        return firlatir(function () { return b.siniflandir(['metin'], { model: 'g' }); }, /görsel modelidir/);
      }).then(function () { return firlatir(function () { return b.siniflandir([gorselUret([1, 1, 1], 1)], ['a', 'b']); }, /yalnız metinle/); })
        .then(function () {
          var v = []; for (i = 0; i < 10; i++) { v.push({ vektor: [1, 0.1 * (i % 3), 0], etiket: 'x' }); v.push({ vektor: [0, 0.1 * (i % 3), 1], etiket: 'y' }); }
          return b.ogret('v', v, { yontem: 'lojistik' }).then(function (r) {
            esit(r.dogruluk, 1);
            return b.tahmin('v', [new Float32Array([0.9, 0.1, 0.1]), new Float32Array([0.1, 0, 0.9])]);
          }).then(function (r) { esit(r.map(function (x) { return x.tahmin || x.etiket; }), ['x', 'y']); });
        });
    });
    t('ogret: input validation — Turkish error messages', function () {
      var b = yeni();
      return firlatir(function () { return b.ogret('', EGITIM); }, /Model adı boş/)
        .then(function () { return firlatir(function () { return b.ogret('x', [{ metin: 'a', etiket: 'k' }, { metin: 'b', etiket: 'k' }]); }, /en az 2 farklı etiket/); })
        .then(function () { return firlatir(function () { return b.ogret('x', [{ metin: 'a' }]); }, /"etiket" boş/); })
        .then(function () { return firlatir(function () { return b.ogret('x', [{ etiket: 'a' }]); }, /"metin" ya da "gorsel"/); })
        .then(function () { return firlatir(function () { return b.ogret('x', [{ metin: 'a', etiket: 'k' }, { gorsel: {}, etiket: 'l' }]); }, /karıştırılamaz/); })
        .then(function () { return firlatir(function () { return b.ogret('x', [{ metin: 'a', etiket: 'emin değil' }, { metin: 'b', etiket: 'l' }]); }, /ayrılmış bir etiket/); })
        .then(function () { return firlatir(function () { return b.ogret('x', EGITIM, { yontem: 'svm' }); }, /Bilinmeyen yöntem/); })
        .then(function () { return firlatir(function () { return b.siniflandir(['a'], { model: 'yok' }); }, /bulunamadı/); })
        .then(function () { return b.ogret('kucuk', [{ metin: 'kira', etiket: 'a' }, { metin: 'maaş', etiket: 'b' }]); })
        .then(function (r) { esit(r.dogruluk, null); dogru(r.uyarilar.some(function (u) { return /yetersiz/.test(u); })); });
    });
    t('model store: export/import (JSON) gives the same predictions; delete', function () {
      var b = yeni(), metinler = SINAMA.map(function (x) { return x.metin; });
      return b.ogret('asil', EGITIM, { yontem: 'mlp' }).then(function () { return b.siniflandir(metinler, { model: 'asil' }); }).then(function (once) {
        return b.modelDisaAktar('asil').then(function (json) {
          dogru(typeof json === 'string', 'JSON text'); var n = JSON.parse(json); esit(n.bicim, 'yz-ogrenme'); esit(n.surum, 1); esit(n.ornekler.length, 120);
          var b2 = yeni();                              // separate store
          return b2.modelIceAktar(json).then(function (r) {
            esit(r.ad, 'asil'); esit(r.n, 120);
            return b2.siniflandir(metinler, { model: 'asil' });
          }).then(function (sonra) {
            esit(sonra.map(function (x) { return x.etiket; }), once.map(function (x) { return x.etiket; }));
            for (var i = 0; i < once.length; i++) yakin(sonra[i].skor, once[i].skor, 1e-5);
            return b2.modelIceAktar(JSON.stringify(json), { ad: 'kopya' });     // double-encoded text + rename
          }).then(function () { return b2.modeller(); }).then(function (l) {
            esit(l.map(function (x) { return x.ad; }), ['asil', 'kopya']);
            return b2.modelSil('asil');
          }).then(function (v) { esit(v, true); return b2.modeller(); }).then(function (l) {
            esit(l.length, 1);
            return firlatir(function () { return b2.modelIceAktar('{bozuk'); }, /geçerli JSON değil/);
          }).then(function () { return firlatir(function () { return b2.modelIceAktar({ ad: 'x' }); }, /eksik alan/); })
            .then(function () { var k = JSON.parse(json); k.vektorler = k.vektorler.slice(0, 100); return firlatir(function () { return b2.modelIceAktar(k); }, /bozuk/); })
            .then(function () { return firlatir(function () { return b2.modelDisaAktar('yok'); }, /bulunamadı/); });
        });
      });
    });
    t('model: a clear error when the embedding dimension changes', function () {
      var depo = bellekDepo(), b1 = S.olustur(sahteMotor({ boyut: 256 }), { depo: depo }), b2 = S.olustur(sahteMotor({ boyut: 128 }), { depo: depo });
      return b1.ogret('boyut', EGITIM, { yontem: 'knn' }).then(function () {
        return firlatir(function () { return b2.siniflandir(['kira'], { model: 'boyut' }); }, /256 boyutlu.*128 boyutlu.*yeniden öğretin/);
      }).then(function () { return firlatir(function () { return b2.ogret('boyut', [{ metin: 'yeni', etiket: 'kira' }], { ekle: true }); }, /gömme boyutu/); });
    });

    // ------------------------------------------------------------------ clustering
    function kumeSafligi(kumeler, gercek) {
      var dogruSay = 0, top = 0;
      kumeler.forEach(function (k) { var say = {}; k.uyeler.forEach(function (i) { say[gercek[i]] = (say[gercek[i]] || 0) + 1; top++; }); dogruSay += Math.max.apply(null, Object.keys(say).map(function (x) { return say[x]; })); });
      return dogruSay / top;
    }
    t('kumele: by k, by threshold and automatic — purity, representative, terms', function () {
      var b = yeni(), veri = konuUret(40, 31), metinler = veri.map(function (x) { return x.metin; }), gercek = veri.map(function (x) { return x.etiket; });
      return b.kumele(metinler, { k: 4 }).then(function (r) {
        esit(r.length, 4); var top = 0; r.forEach(function (k, i) { top += k.uyeler.length; esit(k.kume, i); esit(k.boyut, k.uyeler.length); dogru(k.uyeler.indexOf(k.ornekI) >= 0 && k.ornek === metinler[k.ornekI]); dogru(k.terimler.length > 0 && k.terimler.length <= 5); });
        esit(top, 160, 'every item is in exactly one cluster'); dogru(r[0].boyut >= r[3].boyut, 'largest first');
        var s = kumeSafligi(r, gercek); dogru(s > 0.9, 'purity ' + s);
        var terim = r.map(function (k) { return k.terimler.join(' '); }).join(' | ');
        r.forEach(function (k) { var konu = gercek[k.uyeler[0]]; dogru(k.terimler.every(function (x) { return KONU[konu].indexOf(x) >= 0; }), 'terms come from the topic vocabulary: ' + k.terimler.join(' ')); });
        return b.kumele(metinler, { esik: 0.25 }).then(function (r2) {
          dogru(r2.length >= 4, 'cluster count with threshold ' + r2.length); dogru(kumeSafligi(r2, gercek) > 0.9);
          return b.kumele(metinler).then(function (r3) {
            dogru(r3.length >= 2 && r3.length < 160, 'automatic cluster count ' + r3.length);
            return 'k=4 purity ' + s.toFixed(3) + '; threshold 0.25 → ' + r2.length + ' clusters; auto → ' + r3.length + ' clusters; terms: ' + terim;
          });
        });
      });
    });
    t('kumele: duplicates, enAz (noise), vector input, empty input, errors', function () {
      var b = yeni(), m = ['kira ödemesi', 'kira ödemesi', 'kira  ödemesi ', 'kira ödeme', 'bitcoin alımı', 'bitcoin alım', 'zzz yyy'];
      return b.kumele(m, { esik: 0.5, enAz: 2 }).then(function (r) {
        var kira = r.filter(function (k) { return k.uyeler.indexOf(0) >= 0; })[0];
        dogru([0, 1, 2, 3].every(function (i) { return kira.uyeler.indexOf(i) >= 0; }), 'duplicates are in the same cluster');
        var g = r[r.length - 1]; esit(g.kume, -1); esit(g.uyeler, [6]); dogru(g.gurultu);
        esit(b._m.sayac.gomMetin, 5, 'one embedding per unique text');
        return b.kumele([[1, 0], [0.99, 0.1], [0, 1], [0.1, 0.99], [-1, 0]], { k: 3 });
      }).then(function (r) {
        esit(r.length, 3); esit(r.map(function (k) { return k.uyeler; }), [[0, 1], [2, 3], [4]]); dogru(typeof r[0].ornek === 'number' && r[0].terimler === undefined);
        return b.kumele([]);
      }).then(function (r) { esit(r, []); return b.kumele(['tek']); })
        .then(function (r) { esit(r.length, 1); esit(r[0].uyeler, [0]); return firlatir(function () { return b.kumele(['a', 'b'], { k: 0 }); }, /pozitif tam sayı/); });
    });
    t('kumele: 20,000 items (384 dimensions, 150 hidden clusters) scales', function () {
      var b = yeni(), r = rastgele(77), d = 384, K = 150, n = 20000, merkez = [], i, j;
      for (i = 0; i < K; i++) { var c = new Float32Array(d); for (j = 0; j < d; j++) c[j] = r() - 0.5; merkez.push(c); }
      var veri = new Float32Array(n * d), gercek = new Int32Array(n);
      for (i = 0; i < n; i++) { var k = i % K; gercek[i] = k; for (j = 0; j < d; j++) veri[i * d + j] = merkez[k][j] + (r() - 0.5) * 0.7; }
      var M = A.paketle({ length: n, 0: { length: d } }.length ? Array.from({ length: n }, function (_, x) { return veri.subarray(x * d, (x + 1) * d); }) : []);
      var t0 = Date.now(), son = 0;
      return b.kumele(M, { esik: 0.35, ilerleme: function (o) { dogru(o >= son - 1e-9, 'progress never goes backwards'); son = o; } }).then(function (res) {
        var ms = Date.now() - t0, top = 0; res.forEach(function (k2) { top += k2.uyeler.length; });
        esit(top, n);
        var s = kumeSafligi(res, gercek);
        dogru(s > 0.98, 'purity ' + s); dogru(res.length >= K * 0.9 && res.length <= K * 1.2, 'cluster count ' + res.length);
        return n + ' items → ' + res.length + ' clusters, purity ' + s.toFixed(4) + ', ' + ms + ' ms' + (A.wasmVar() ? ' (wasm)' : ' (js)');
      });
    }, true);

    // ------------------------------------------------------------------ rule / js
    t('kural: all operators, nested conditions, functions', function () {
      var k = A.kosulDegerlendir, s = { aciklama: 'NAKİT Çekim ATM Kadıköy TR33 0006 1005 1978 6457 8413 26', tutar: '12.500,00 TL', n: 7, tarih: '15.03.2024', bos: '', liste: ['a', 'B'], ic: { derin: { x: 5 } }, ad: 'AHMET YILMAZ', evet: true };
      var doguran = [
        { alan: 'n', op: 'esit', deger: 7 }, { alan: 'n', op: 'esit', deger: '7' }, { alan: 'n', op: 'esitDegil', deger: 8 }, { alan: 'n', op: 'buyuk', deger: 6 }, { alan: 'n', op: 'buyukEsit', deger: 7 },
        { alan: 'n', op: 'kucuk', deger: 7.5 }, { alan: 'n', op: 'kucukEsit', deger: 7 }, { alan: 'n', op: 'arasinda', deger: [5, 7] }, { alan: 'tutar', fn: 'tutar', op: 'buyuk', deger: 10000 },
        { alan: 'tutar', op: 'buyuk', deger: '12.499' }, { alan: 'aciklama', op: 'icerir', deger: 'nakit çekim' }, { alan: 'aciklama', op: 'icerir', deger: ['yok', 'KADIKOY'] }, { alan: 'aciklama', op: 'icermez', deger: 'kripto' },
        { alan: 'aciklama', op: 'baslar', deger: 'nakıt' }, { alan: 'aciklama', op: 'biter', deger: '26' }, { alan: 'aciklama', op: 'regex', deger: 'atm\\s+kad' }, { alan: 'aciklama', op: 'regex', deger: 'kadikoy', sade: true },
        { alan: 'aciklama', op: 'regex', deger: '^NAKİT', bayrak: '' }, { alan: 'n', op: 'icinde', deger: [1, 7] }, { alan: 'ad', op: 'icinde', deger: ['ahmet yılmaz'] }, { alan: 'n', op: 'icindeDegil', deger: [1, 2] },
        { alan: 'bos', op: 'bos' }, { alan: 'yok', op: 'bos' }, { alan: 'n', op: 'dolu' }, { alan: 'n' }, { alan: 'liste', op: 'icerir', deger: 'b' }, { alan: 'ic.derin.x', op: 'esit', deger: 5 }, { alan: 'liste.1', op: 'esit', deger: 'b' },
        { alan: 'ad', op: 'benzer', deger: 'Yılmaz Ahmet' }, { alan: 'aciklama', fn: 'iban', op: 'dolu' }, { alan: 'aciklama', fn: 'ibanlar', op: 'icerir', deger: 'TR330006100519786457841326' },
        { alan: 'tarih', op: 'buyuk', deger: '2024-01-01' }, { alan: 'tarih', op: 'kucuk', deger: '01.04.2024' }, { alan: 'tarih', fn: 'yil', op: 'esit', deger: 2024 }, { alan: 'evet', op: 'dogru' }, { alan: 'yok', op: 'yanlis' },
        { alan: 'aciklama', fn: 'uzunluk', op: 'buyuk', deger: 20 }, { alan: 'tutar', fn: 'yuvarlakMi', arg: [500], op: 'dogru' },
        { hepsi: [{ alan: 'n', op: 'buyuk', deger: 1 }, { biri: [{ alan: 'n', op: 'esit', deger: 99 }, { degil: { alan: 'aciklama', op: 'icerir', deger: 'kripto' } }] }] }, [{ alan: 'n' }, { alan: 'ad' }], true,
        { alan: 'n', op: 'buyuk', degerAlan: 'ic.derin.x' }
      ];
      doguran.forEach(function (x, i) { dogru(k(x, s) === true, 'should be true #' + i + ' ' + JSON.stringify(x)); });
      var yanlis = [
        { alan: 'n', op: 'esit', deger: 8 }, { alan: 'n', op: 'buyuk', deger: 7 }, { alan: 'yok', op: 'buyuk', deger: 1 }, { alan: 'aciklama', op: 'buyuk', deger: 1 }, { alan: 'aciklama', op: 'icerir', deger: 'kripto' },
        { alan: 'aciklama', op: 'regex', deger: '^nakit', bayrak: '' }, { alan: 'ad', op: 'esit', deger: 'ahmet yılmaz', duyarli: true }, { alan: 'ad', op: 'benzer', deger: 'Ayşe Kaya' }, { alan: 'n', op: 'bos' },
        { alan: 'n', op: 'arasinda', deger: [8, 9] }, { degil: { alan: 'n' } }, { biri: [] }, false, { alan: 'tutar', fn: 'yuvarlakMi', arg: [1000], op: 'dogru' }
      ];
      yanlis.forEach(function (x, i) { dogru(k(x, s) === false, 'should be false #' + i + ' ' + JSON.stringify(x)); });
      return firlatir(function () { return k({ alan: 'n', op: 'yokboyle' }, s); }, /Bilinmeyen işleç/)
        .then(function () { return firlatir(function () { return k({ alan: 'n', op: 'regex', deger: '(' }, s); }, /Geçersiz düzenli ifade/); })
        .then(function () { return firlatir(function () { return k({ alan: 'n', fn: 'yok' }, s); }, /Bilinmeyen işlev/); });
    });
    var IFADELER = [
      ['tutar > 1000 ? "yüksek" : "düşük"', 'yüksek'], ['satir.tutar * 2 + 1', 5001], ['aciklama.toUpperCase().includes("KİRA")', false], ['kucuk(aciklama).includes("kira")', true],
      ['tutar >= 1000 && !bos', true], ['bos || "varsayılan"', 'varsayılan'], ['yok ?? 5', 5], ['ic?.derin?.x', 3], ['yok?.derin?.x', undefined], ['liste.filter(x => x > 1).map(x => x * 2)', [4, 6]],
      ['liste.reduce((a, b) => a + b, 0)', 6], ['iban(aciklama)', 'TR330006100519786457841326'], ['ibanGecerli(iban(aciklama))', true], ['Math.round(tutar / 7)', 357], ['Math.max(1, 2, tutar % 7)', 2],
      ['/kira/i.test(aciklama)', true], ['aciklama.replace(/\\d/g, "#").length', 59], ['[1, 2, 3].length + liste[0]', 4], ['({ a: tutar, b: liste.length }).a', 2500], ['typeof yok === "undefined"', true],
      ['JSON.stringify({ t: tutar })', '{"t":2500}'], ['"a" + 1 + 2', 'a12'], ['-tutar + +"5"', -2495], ['ic["derin"].x === 3', true], ['"x" in ic', false], ['tarih("ödeme 5 Mart 2021")', '2021-03-05'],
      ['liste.some(x => x === 2) ? liste.indexOf(2) : -1', 1], ['sade("ŞİŞLİ") == "sisli"', true], ['1 + 2 * 3 - 4 / 2', 5], ['(1 + 2) * 3', 9], ['tutar > 100 && tutar < 5000 || false', true], ['null ?? "x"', 'x'],
      ['Number("12") + parseInt("3")', 15], ['adBenzerligi("Ahmet Yılmaz", "YILMAZ AHMET") > 0.9', true], ['Object.keys(ic).length', 1], ['{ sonuc: tutar > 5, ad: kucuk("AB") }', { sonuc: true, ad: 'ab' }]
    ];
    var IFADE_SATIR = { tutar: 2500, aciklama: 'Kira ödemesi TR33 0006 1005 1978 6457 8413 26 daire 5 no 12', bos: '', liste: [1, 2, 3], ic: { derin: { x: 3 } } };
    ['function', 'yorumlayici'].forEach(function (kip) {
      t('js: expressions evaluate correctly (' + kip + ')', function () {
        if (kip === 'function' && ortam.fnYok) return 'CSP: no Function — skipped';
        IFADELER.forEach(function (c) {
          var kaynak = c[0]; if (kaynak[0] === '{' && kip === 'function') kaynak = '(' + kaynak + ')';
          var f = A.ifadeDerle(kaynak, { kip: kip }); esit(f.kip, kip);
          esit(f(IFADE_SATIR, {}), c[1], kip + ': ' + c[0]);
        });
        return IFADELER.length + ' expressions';
      });
      t('js: guarded — no access to globals or constructors (' + kip + ')', function () {
        if (kip === 'function' && ortam.fnYok) return 'CSP: no Function — skipped';
        var d = function (k) { return A.ifadeDerle(k, { kip: kip })({ x: 1 }, {}); };
        ['window', 'globalThis', 'self', 'document', 'process', 'require', 'fetch', 'XMLHttpRequest', 'indexedDB', 'localStorage', 'YZ', 'setTimeout', 'navigator', 'location'].forEach(function (ad) {
          esit(d('typeof ' + ad), 'undefined', ad + ' must not be visible');
        });
        var yasak = ['x.constructor', '"".constructor.constructor("return 1")()', 'x.__proto__', 'Function("return 1")()', 'eval("1")', 'import("x")', 'x.prototype'];
        var p = Promise.resolve();
        yasak.forEach(function (k) { p = p.then(function () { return firlatir(function () { return d(k); }, /yasak/, k); }); });
        return p.then(function () { return firlatir(function () { return d('""["const" + "ructor"]["const" + "ructor"]("return this")()'); }, /yasak/, 'dynamic constructor escape'); })
          .then(function () { return firlatir(function () { return d('[]["filter"]["const" + "ructor"]("return this")()'); }, /yasak/, 'escape through an array method'); })
          .then(function () {
            if (kip === 'function') { esit(d('(function () { return typeof this; })()'), 'undefined', 'this is not the global object'); return firlatir(function () { return d('(yeniDegisken = 5)'); }, /atama yapılamaz/); }
            return firlatir(function () { return d('x = 5'); }, /beklenmeyen/);
          })
          .then(function () { esit(Function.prototype.constructor === Function, true, 'Function constructor restored'); })
          .then(function () { return firlatir(function () { return A.ifadeDerle('', { kip: kip }); }, /boş olamaz/); })
          .then(function () { return firlatir(function () { return A.ifadeDerle('1 +', { kip: kip }); }, /derlenemedi|sözdizimi|beklenmedik/); });
      });
    });
    t('js: "kod" body (multi-line) and writing to a row field', function () {
      if (ortam.fnYok) {
        return firlatir(function () { return A.ifadeDerle('var a = 1; return a;', { govde: true }); }, /CSP|güvenlik politikası|yorumlayıcı/);
      }
      var f = A.ifadeDerle('var t = 0; for (var i = 0; i < liste.length; i++) t += liste[i]; satir.toplam = t; return t > 5 ? "çok" : "az";', { govde: true });
      var s = { liste: [1, 2, 3] }; esit(f(s, {}), 'çok'); esit(s.toplam, 6);
    });

    // ------------------------------------------------------------------ hat (pipeline)
    t('hat: definition validation — Turkish error list', function () {
      var b = yeni();
      function hatalar(tanim) { try { b.hat(tanim); } catch (e) { dogru(e.kod === 'hat' && /Hat tanımı geçersiz/.test(e.message)); return e.hatalar; } throw new Error('expected an error: ' + JSON.stringify(tanim)); }
      dogru(/nesne olmalıdır/.test(hatalar(5)[0])); dogru(/"adimlar"/.test(hatalar({ ad: 'x' })[0])); dogru(/geçerli JSON değil/.test(hatalar('{')[0]));
      var h = hatalar({ ad: 'x', adimlar: [
        { tur: 'yok' }, { tur: 'siniflandir' }, { tur: 'siniflandir', etiketler: ['a'], model: 'm' }, { tur: 'cikar' }, { tur: 'esle', adaylar: [] }, { tur: 'yonlendir', rotalar: [{ ad: 'r' }] },
        { tur: 'sohbet' }, { tur: 'kural' }, { tur: 'kural', kurallar: [{ eger: { alan: 'a', op: 'zzz' }, ise: 1 }], cikti: 'c' }, { tur: 'js', ifade: 'window.constructor' }, { tur: 'js' },
        { tur: 'gor' }, { tur: 'kural', fn: 'olmayan', girdi: 'a', cikti: 'b' }, { tur: 'oku', cikti: '_gizli' }, { tur: 'kural', kosulDeger: { alan: 'a', op: 'regex', deger: '(' }, cikti: 'c' }, 7
      ] });
      var beklenen = [/Adım 1.*bilinmeyen adım türü "yok"/, /Adım 2.*"etiketler".*"model" zorunludur/, /Adım 3.*birlikte verilemez/, /Adım 4.*"sema"/, /Adım 5.*"adaylar"/, /Adım 6.*rota "r"/, /Adım 7.*"istem"/,
        /Adım 8.*tam olarak biri/, /Adım 9.*bilinmeyen işleç "zzz"/, /Adım 10.*yasak sözcük/, /Adım 11.*"ifade" ya da "kod"/, /Adım 12.*"soru"/, /Adım 13.*bilinmeyen işlev "olmayan"/, /Adım 14.*"cikti"/, /Adım 15.*geçersiz düzenli ifade/, /Adım 16.*nesne olmalıdır/];
      beklenen.forEach(function (re) { dogru(h.some(function (x) { return re.test(x); }), 'missing error: ' + re.source + '\n' + h.join('\n')); });
      esit(h.length, beklenen.length, 'error count\n' + h.join('\n'));
      var d = b.hatDogrula({ adimlar: [{ tur: 'kural', girdi: 'a', fn: 'iban', cikti: 'i', yanlisOzellik: 1 }] });
      dogru(d.gecerli && /bilinmeyen özellik "yanlisOzellik"/.test(d.uyarilar[0]));
      Object.keys(S.ornekHatlar()).forEach(function (ad) { var x = b.hatDogrula(S.ornekHatlar()[ad]); dogru(x.gecerli && !x.uyarilar.length, ad + ': ' + x.hatalar.concat(x.uyarilar).join('; ')); });
    });
    t('hat: example — bank transaction → category + counterparty + risk routing', function () {
      var b = yeni(), tanim = S.ornekHatlar()['banka-islem'];
      var h = b.hat(JSON.parse(JSON.stringify(tanim)));       // JSON round trip
      return h.calistir(tanim.ornekGirdi).then(function (s) {
        esit(s.length, 4); dogru(s.ozet.tamamlandi && s.ozet.basarili === 4 && s.ozet.hatali === 0);
        esit(s.map(function (x) { return x.kategori; }), ['kira', 'kripto varlık', 'maaş', 'nakit işlem']);
        esit(s[0].iban, 'TR330006100519786457841326'); esit(s[0].tutarSayi, 18500); esit(s[0].karsiTaraf, 'AHMET YILMAZ'); esit(s[0].islemTuru, 'fast');
        esit(s[0].riskIsaretleri, []); esit(s[0].kuyruk, 'normal'); dogru(s[0].cikarim === undefined, 'yay: no separate field is written');
        esit(s[1].riskIsaretleri, ['yüksek tutar', 'yuvarlak tutar', 'kripto']); esit(s[1].riskPuani, 90); esit(s[1].kuyruk, 'inceleme');
        esit(s[3].riskIsaretleri, ['yuvarlak tutar', 'nakit']); esit(s[3].kuyruk, 'inceleme');
        esit(s[2].kuyruk, 'normal'); dogru(s[0].kategori_skor > 0 && s[0].kuyruk_skor === undefined);
        dogru(!('_hata' in s[0]) && !('_adim' in s[0]));
        esit(tanim.ornekGirdi[0].kategori, undefined, 'input objects are not mutated');
        esit(s.ozet.adimlar.length, 7);
      });
    });
    t('hat: example — screenshot → OCR → field extraction', function () {
      var b = yeni(), tanim = S.ornekHatlar()['ekran-goruntusu'];
      var dekont = 'DEKONT\nGÖNDEREN: AYŞE KAYA\nALICI: DENİZ İNŞAAT LTD. ŞTİ.\nIBAN: TR33 0006 1005 1978 6457 8413 26\nTUTAR: 12.750,50 TL\nTARİH: 14.02.2024\nAÇIKLAMA: fatura ödemesi';
      var bozuk = 'DEKONT GÖNDEREN: X Y ALICI: Z IBAN TR33 0006 1005 1978 6457 8413 27 9,90 TL';
      var g = typeof Blob !== 'undefined' ? [new Blob([dekont], { type: 'text/plain' }), new Blob([bozuk], { type: 'text/plain' }), { gorsel: { _metin: '' } }, { gorsel: null }] : [{ gorsel: { _metin: dekont } }, { gorsel: { _metin: bozuk } }, { gorsel: { _metin: '' } }, { gorsel: null }];
      return b.hat(tanim).calistir(g).then(function (s) {
        esit(s[0].ibanlar, ['TR330006100519786457841326']); esit(s[0].tarih, '2024-02-14'); esit(s[0].tutar, 12750.5); esit(s[0].belgeTuru, 'dekont');
        esit(s[0].gonderen, 'AYŞE KAYA'); esit(s[0].alici, 'DENİZ İNŞAAT LTD. ŞTİ.'); esit(s[0].gecerliIbanSayisi, 1); esit(s[0].denetim, 'tamam'); yakin(s[0].metin_guven, 0.93, 1e-6);
        esit(s[1].gecerliIbanSayisi, 0); esit(s[1].denetim, 'IBAN doğrulanamadı (OCR hatası olabilir)');
        dogru(!s[2]._hata, 'empty OCR output is not an error'); esit(s[2].denetim, 'okunamadı'); esit(s[2].belgeTuru, undefined, 'cikar is skipped on empty text');
        dogru(s[3]._hata && s[3]._hata.adim === 0 && /"gorsel" alanı boş/.test(s[3]._hata.mesaj), 'error in the required step when there is no image');
        esit(s.ozet.hatali, 1); esit(s.ozet.basarili, 3);
      });
    });
    t('hat: example — name list matching (candidate list from the context)', function () {
      var b = yeni(), tanim = S.ornekHatlar()['ad-eslestirme'];
      return b.hat(tanim).calistir(tanim.ornekGirdi, { baglam: tanim.ornekBaglam }).then(function (s) {
        esit(s.map(function (x) { return x.eslesme; }), ['Ahmet Yılmaz', 'Deniz İnşaat Sanayi ve Ticaret Limited Şirketi', null]);
        esit(s.map(function (x) { return x.eslesmeDurumu; }), ['kesin', 'kesin', 'yok']); esit(s[0].eslesme_i, 0); esit(s[2].eslesme_i, -1); esit(s[0].adSade, 'yilmaz ahmet');
        return b.hat(tanim).calistir(tanim.ornekGirdi);
      }).then(function (s) {
        dogru(s.every(function (x) { return x._hata && /baglam/.test(x._hata.mesaj) && x._hata.adim === 1; }), 'row error when there is no context'); esit(s[0].adSade, 'yilmaz ahmet', 'outputs of earlier steps are kept');
        var nesneli = b.hat({ adimlar: [{ tur: 'esle', girdi: 'ad', adaylar: { baglam: 'musteriler', alan: 'unvan' }, k: 2, cikti: 'e' }] });
        return nesneli.calistir([{ ad: 'kuzey gıda' }], { baglam: { musteriler: [{ unvan: 'Kuzey Gıda A.Ş.', no: 7 }, { unvan: 'Güney Gıda', no: 8 }] } });
      }).then(function (s) { esit(s[0].e.length, 2); esit(s[0].e[0].kayit.no, 7); esit(s[0].e[0].aday, 'Kuzey Gıda A.Ş.'); });
    });
    /* ---- acceptance-test regressions (#5 #6 #7 #9) ---- */
    t('acceptance #6: icindeAra — finds a name occurring inside a description, does not match an unrelated description', function () {
      var b = yeni(), adaylar = ['Şahin Kuyumculuk Ltd. Şti.', 'Öztürk Otomotiv San. ve Tic. A.Ş.', 'Kuzey Gıda A.Ş.', 'Vergi Dairesi', 'Enerjisa'];
      return b.icindeAra(['GELEN EFT ŞAHİN KUYUMCULUK LTD ŞTİ FATURA 2041', 'ATM NAKİT ÇEKİM', 'HAVALE OZTURK OTOMOTIV MAL BEDELI', 'KİRA ÖDEMESİ NİSAN', 'VERGİ DAİRESİ ÖDEME', 'ENERJISA FATURA', 'KUZEY YILDIZI MARKET'], adaylar).then(function (r) {
        esit(r.map(function (l) { return l.length ? l[0].i : -1; }), [0, -1, 1, -1, 3, 4, -1]);
        dogru(r[0][0].skor >= 0.97 && r[0][0].karar === 'kesin', 'a fully occurring name is kesin (certain)');
        dogru(r[6].length === 0, 'a two-word name with only one matching word does not match');
      });
    });
    t('acceptance #6: hat esle kip=ad does not match an unrelated name (karar column); kip=icinde works on a free-text description', function () {
      var b = yeni(), adaylar = ['Örnek İnşaat Ltd. Şti.', 'Örnek Tekstil A.Ş.', 'Vergi Dairesi'];
      var h = b.hat({ adimlar: [{ tur: 'esle', kip: 'ad', girdi: 'ad', adaylar: adaylar, esik: 0.88, cikti: 'e' }, { tur: 'esle', kip: 'icinde', girdi: 'aciklama', adaylar: adaylar, esik: 0.85, cikti: 'f' }] });
      return h.calistir([{ ad: 'ORNEK INSAAT LTD STI', aciklama: 'GİDEN EFT ÖRNEK TEKSTİL A.Ş. MAL BEDELİ' }, { ad: 'Bambaşka Lojistik A.Ş.', aciklama: 'ATM NAKİT ÇEKİM' }]).then(function (s) {
        esit(s[0].e, 'Örnek İnşaat Ltd. Şti.'); dogru(s[0].e_skor >= 0.93, 'right name, high score: ' + s[0].e_skor); dogru(/kesin|güçlü/.test(s[0].e_karar), 'decision: ' + s[0].e_karar);
        esit(s[1].e, null, 'an unrelated name does not match'); esit(s[1].e_karar, 'yok');
        esit(s[0].f, 'Örnek Tekstil A.Ş.'); esit(s[1].f, null, 'an unrelated description does not match');
        esit(b.hatDogrula({ adimlar: [{ tur: 'esle', kip: 'baska', girdi: 'ad', adaylar: adaylar }] }).gecerli, false);
      });
    });
    t('acceptance #5: if the input column is missing from the data the pipeline gives a Turkish error (does not silently say "completed")', function () {
      var b = yeni(), h = b.hat({ adimlar: [{ tur: 'kural', girdi: 'karsi_taraf', fn: 'kucuk', cikti: 'k' }] });
      return h.calistir([{ aciklama: 'a' }, { aciklama: 'b' }]).then(function () { throw new Error('expected an error'); }, function (e) {
        dogru(/girdi alanı "karsi_taraf" veride yok/.test(e.message || e.mesaj), String(e.message || e.mesaj)); dogru(/aciklama/.test(e.message || e.mesaj), 'the columns present in the data are listed');
        return h.calistir([{ aciklama: 'a' }], { eksikGirdi: 'uyar', tam: true });
      }).then(function (r) {
        dogru(r.ozet.uyarilar.length === 1 && /karsi_taraf/.test(r.ozet.uyarilar[0]), 'summary warning in uyar (warn) mode');
        // a field produced by an earlier step does not count as missing
        return b.hat({ adimlar: [{ tur: 'kural', girdi: 'aciklama', fn: 'kucuk', cikti: 'k' }, { tur: 'kural', girdi: 'k', fn: 'buyuk', cikti: 'K' }] }).calistir([{ aciklama: 'Abc' }]);
      }).then(function (s) { esit(s[0].K, 'ABC'); });
    });
    t('acceptance #9: kural — numeric conditions with Turkish number format (greater, between, absolute)', function () {
      var b = yeni(), h = b.hat({ adimlar: [{ tur: 'kural', girdi: 'tutar', cikti: 'bayrak', degilse: '', kurallar: [
        { eger: { alan: 'tutar', fn: 'mutlak', op: 'arasinda', deger: ['9.000', '10.000'] }, ise: 'eşik altı' },
        { eger: { alan: 'tutar', op: 'buyuk', deger: '50.000,00' }, ise: 'büyük' }] }] });
      return h.calistir([{ tutar: '9.500,00' }, { tutar: '-9.999,99' }, { tutar: '75.000,00 TL' }, { tutar: '8.999,99' }, { tutar: 9000 }]).then(function (s) {
        esit(s.map(function (x) { return x.bayrak; }), ['eşik altı', 'eşik altı', 'büyük', '', 'eşik altı']);
      });
    });
    t('acceptance #7: the hat siniflandir step accepts the "ornekler" field and passes it to zero-shot', function () {
      var b = yeni(), tanim = { adimlar: [{ tur: 'siniflandir', girdi: 'm', etiketler: ['kira', 'kredi ödemesi'], ornekler: { 'kira': ['KİRA ÖDEMESİ NİSAN'], 'kredi ödemesi': ['KREDİ TAKSİT ÖDEMESİ'] }, cikti: 'e' }] };
      var d = b.hatDogrula(tanim); esit(d.gecerli, true, (d.hatalar || []).join('; ')); esit((d.uyarilar || []).filter(function (u) { return /ornekler/.test(u); }).length, 0, 'ornekler is not reported as an unknown field');
      esit(b.hatDogrula({ adimlar: [{ tur: 'siniflandir', girdi: 'm', etiketler: ['a', 'b'], ornekler: 'x' }] }).gecerli, false);
      return b.hat(tanim).calistir([{ m: 'KİRA ÖDEMESİ NİSAN' }, { m: 'KREDİ TAKSİT ÖDEMESİ' }]).then(function (s) { esit(s.map(function (x) { return x.e; }), ['kira', 'kredi ödemesi']); });
    });
    var HAT5 = { ad: 'sınama', adimlar: [
      { tur: 'siniflandir', girdi: 'metin', etiketler: ['kira', 'maaş', 'fatura', 'kripto', 'nakit'], cikti: 'kat' },
      { tur: 'cikar', girdi: 'metin', sema: { type: 'object', properties: { sayi: { type: 'number' } } }, cikti: 'c' },
      { tur: 'sohbet', istem: 'Özetle: {metin} ({kat})', sistem: 'Kısa yaz.', cikti: 'ozet', kosul: { alan: 'kat', op: 'esitDegil', deger: 'fatura' } },
      { tur: 'js', ifade: 'c.sayi > 5000', cikti: 'buyuk' }
    ] };
    t('hat: per-row error capture, conditional step, text input, missing engine', function () {
      var m = sahteMotor({ cikarHata: function (metin) { return /bitcoin/.test(metin); } }), b = S.olustur(m, { depo: bellekDepo() });
      var veri = veriUret({ kira: 5, kripto: 5, fatura: 5 }, 41).map(function (x) { return x.metin; });
      return b.hat(HAT5).calistir(veri).then(function (s) {
        var hatali = s.filter(function (x) { return x._hata; }), bit = veri.filter(function (x) { return /bitcoin/.test(x); }).length;
        dogru(bit > 0, 'the data must contain bitcoin'); esit(hatali.length, bit); esit(s.ozet.hatali, bit); esit(s.ozet.basarili, 15 - bit);
        hatali.forEach(function (x) { esit(x._hata.adim, 1); esit(x._hata.tur, 'cikar'); dogru(/sahte çıkarım hatası/.test(x._hata.mesaj)); dogru(x.kat && x.ozet === undefined && x.buyuk === undefined, 'later steps do not run, earlier ones stay'); });
        var fatura = s.filter(function (x) { return x.kat === 'fatura' && !x._hata; }); dogru(fatura.length > 0 && fatura.every(function (x) { return x.ozet === undefined && typeof x.buyuk === 'boolean'; }), 'the step is skipped when the condition does not hold');
        var kira = s.filter(function (x) { return x.kat === 'kira'; })[0]; dogru(/^\[sahte\] Özetle: .* \(kira\)$/.test(kira.ozet), kira.ozet);
        esit(s.ozet.adimlar[2].atlanan, fatura.length); esit(s.ozet.adimlar[1].hatali, bit);
        var eksik = S.olustur(sahteMotor({ llmYok: true, gomYok: true }), { depo: bellekDepo() });
        return eksik.hat({ adimlar: [{ tur: 'kural', girdi: 'metin', fn: 'uzunluk', cikti: 'u' }, { tur: 'sohbet', istem: '{metin}' }] }).calistir(['a', 'bb']).then(function (s2) {
          dogru(s2.every(function (x) { return x._hata && x._hata.kod === 'motorYok' && /LLM motoru yok/.test(x._hata.mesaj); })); esit(s2[1].u, 2);
          return eksik.hat({ adimlar: [{ tur: 'siniflandir', etiketler: ['a', 'b'] }] }).calistir(['x']);
        }).then(function (s3) {
          dogru(!s3[0]._hata && (s3[0].etiket === 'a' || s3[0].etiket === 'b'), 'with no embedding model, classification runs on the n-gram fallback');
          var kati = S.olustur(sahteMotor({ llmYok: true, gomYok: true }), { depo: bellekDepo(), yedekGomme: false });
          return kati.hat({ adimlar: [{ tur: 'siniflandir', etiketler: ['a', 'b'] }] }).calistir(['x']);
        }).then(function (s4) { dogru(/gömme motoru yok/i.test(s4[0]._hata.mesaj)); });
      });
    });
    t('hat: empty input is skipped / an error if required; a js error stays on the row', function () {
      var b = yeni();
      return b.hat({ adimlar: [{ tur: 'siniflandir', girdi: 'm', etiketler: ['kira', 'maaş'], cikti: 'k', varsayilan: 'bilinmiyor' }, { tur: 'js', ifade: 'm.length', cikti: 'u' }] })
        .calistir([{ m: 'kira ödemesi' }, { m: '' }, { m: null }, {}]).then(function (s) {
          esit(s[0].k, 'kira'); esit(s[1].k, 'bilinmiyor'); esit(s[1].u, 0); dogru(s[2]._hata && s[2]._hata.tur === 'js' && s[3]._hata, 'null.length row error');
          return b.hat({ adimlar: [{ tur: 'siniflandir', girdi: 'm', etiketler: ['kira', 'maaş'], zorunlu: true }] }).calistir([{ m: '' }, { m: 5 }]);
        }).then(function (s) { dogru(/"m" alanı boş/.test(s[0]._hata.mesaj)); dogru(!s[1]._hata && s[1].etiket, 'a number is converted to text'); });
    });
    t('hat: progress is monotonic; the embedding cache does not recompute repeated texts', function () {
      var b = yeni(), veri = []; for (var i = 0; i < 200; i++) veri.push({ metin: 'kira ödemesi ' + (i % 10) });
      var olaylar = [];
      return b.hat({ adimlar: [{ tur: 'siniflandir', etiketler: ['kira', 'maaş'] }, { tur: 'yonlendir', rotalar: [{ ad: 'a', ornekler: ['kira'] }, { ad: 'b', ornekler: ['maaş'] }] }] })
        .calistir(veri, { ilerleme: function (o) { olaylar.push(o); }, yigin: 25 }).then(function (s) {
          esit(s.ozet.basarili, 200);
          esit(b._m.sayac.gomMetin, 10 + 2, '10 unique texts + 2 labels (route examples are the same text with the same prefix as the labels: served from cache)');
          dogru(olaylar.length >= 16, 'event count ' + olaylar.length);
          for (var j = 1; j < olaylar.length; j++) dogru(olaylar[j].oran >= olaylar[j - 1].oran && olaylar[j].biten >= olaylar[j - 1].biten, 'never goes backwards');
          var son = olaylar[olaylar.length - 1]; esit(son.oran, 1); esit(son.biten, 200); esit(son.toplam, 200); esit(son.asama, 'bitti'); esit(olaylar[0].asama, 'basla');
          dogru(olaylar.some(function (o) { return o.asama === 'adim' && o.adimAdi; }));
        });
    });
    t('hat: the concurrency limit is enforced', function () {
      var m = sahteMotor({ gecikme: 8 }), b = S.olustur(m, { depo: bellekDepo() }), su = 0, enCok = 0, asil = m.llm.sohbet;
      m.llm.sohbet = function (a, c) { su++; enCok = Math.max(enCok, su); return asil(a, c).then(function (r) { su--; return r; }, function (e) { su--; throw e; }); };
      var veri = []; for (var i = 0; i < 24; i++) veri.push('satır ' + i);
      var tanim = { adimlar: [{ tur: 'sohbet', istem: '{metin}' }] };
      return b.hat(tanim).calistir(veri, { eszamanlilik: 4, yigin: 12 }).then(function (s) {
        esit(s.ozet.basarili, 24); esit(enCok, 4, 'at most 4 concurrent calls'); esit(s[5].yanit, '[sahte] satır 5');
        enCok = 0;
        return b.hat(tanim).calistir(veri);
      }).then(function () { esit(enCok, 1, 'default: sequential'); });
    });
    t('hat: cancel → partial result → resume (same result, finished rows are not reprocessed)', function () {
      var veri = veriUret({ kira: 20, 'maaş': 20, nakit: 20 }, 51).map(function (x) { return { metin: x.metin }; });
      var b0 = yeni();
      return b0.hat(HAT5).calistir(veri).then(function (tam) {
        var m = sahteMotor({ gecikme: 2 }), b = S.olustur(m, { depo: bellekDepo() }), ac = new AbortController(), h = b.hat(HAT5);
        return h.calistir(veri, { sinyal: ac.signal, yigin: 10, ilerleme: function (o) { if (o.biten >= 20 && !ac.signal.aborted) ac.abort(); } }).then(function (kismi) {
          dogru(kismi.ozet.iptal && !kismi.ozet.tamamlandi, 'flagged as cancelled'); dogru(kismi.ozet.bekleyen > 0 && kismi.ozet.basarili >= 20 && kismi.ozet.basarili < 60, JSON.stringify(kismi.ozet));
          esit(kismi.length, 60); dogru(kismi.filter(function (x) { return x._adim != null; }).length === kismi.ozet.bekleyen);
          var cikarOnce = m.sayac.cikar, sohbetOnce = m.sayac.sohbet;
          return h.calistir(veri, { devam: JSON.parse(JSON.stringify(kismi)) }).then(function (son) {
            dogru(son.ozet.tamamlandi && son.ozet.basarili === 60 && son.ozet.devralinanBirim > 0);
            esit(m.sayac.cikar, 60, 'cikar 60 times in total (before: ' + cikarOnce + ')'); esit(m.sayac.sohbet, 60, 'sohbet 60 times in total (before: ' + sohbetOnce + ')');
            esit(JSON.parse(JSON.stringify(son)), JSON.parse(JSON.stringify(tam)), 'same as an uninterrupted run');
            var ac2 = new AbortController(); ac2.abort();
            return h.calistir(veri, { sinyal: ac2.signal }).then(function (hic) { dogru(hic.ozet.iptal && hic.ozet.bekleyen === 60 && hic[0]._adim === 0); });
          }).then(function () { return firlatir(function () { return h.calistir(veri.slice(0, 5), { devam: kismi }); }, /uyuşmuyor/); });
        });
      });
    });
    t('hat: failed rows are retried on resume', function () {
      var bozuk = true, m = sahteMotor({ cikarHata: function () { return bozuk; } }), b = S.olustur(m, { depo: bellekDepo() }), h = b.hat(HAT5), veri = ['kira ödemesi 100', 'maaş 9000'];
      return h.calistir(veri).then(function (s) {
        esit(s.ozet.hatali, 2); bozuk = false; var gomOnce = m.sayac.gomMetin;
        return h.calistir(veri, { devam: s }).then(function (s2) {
          esit(s2.ozet.basarili, 2); esit(s2[1].buyuk, true); dogru(!s2[0]._hata); esit(m.sayac.gomMetin, gomOnce, 'classification is not repeated');
          return h.calistir(veri, { devam: s, hatalariYinele: false });
        }).then(function (s3) { esit(s3.ozet.hatali, 2); });
      });
    });
    t('hat: persistent resume with a checkpoint key (store)', function () {
      var depo = bellekDepo(), m = sahteMotor({ gecikme: 1 }), b = S.olustur(m, { depo: depo }), h = b.hat(HAT5);
      var veri = veriUret({ kira: 15, nakit: 15 }, 61).map(function (x) { return x.metin; }), ac = new AbortController();
      return h.calistir(veri, { kayitAnahtari: 'deneme', sinyal: ac.signal, yigin: 5, ilerleme: function (o) { if (o.biten >= 10) ac.abort(); } }).then(function (k) {
        dogru(k.ozet.iptal); var once = m.sayac.cikar;
        var b2 = S.olustur(m, { depo: depo });          // "page reloaded": new instance, same store
        return b2.hat(HAT5).calistir(veri, { kayitAnahtari: 'deneme', yigin: 5 }).then(function (s) {
          dogru(s.ozet.tamamlandi && s.ozet.basarili === 30 && s.ozet.devralinanBirim >= 40, JSON.stringify(s.ozet)); esit(m.sayac.cikar, 30, 'before: ' + once);
          return depo.kosuAl('hat:deneme');
        }).then(function (meta) {
          esit(meta, null, 'the checkpoint is deleted on completion');
          return b2.hat(HAT5).calistir(veri, { kayitAnahtari: 'deneme', yigin: 5, sinyal: (function () { var a = new AbortController(); a.abort(); return a.signal; })() });
        }).then(function () {
          var baska = { adimlar: [{ tur: 'kural', girdi: 'metin', fn: 'uzunluk', cikti: 'u' }] };
          return b2.hat(baska).calistir(veri, { kayitAnahtari: 'deneme', yigin: 5 });   // different definition: the old checkpoint is ignored
        }).then(function (s) { dogru(s.ozet.tamamlandi && s[0].u > 0 && s[0].kat === undefined); });
      });
    });
    t('hat: kural step forms (first match / all / field assignment / template / condition value)', function () {
      var b = yeni();
      return b.hat({ adimlar: [
        { tur: 'kural', cikti: 'sinif', kurallar: [{ eger: { alan: 't', op: 'buyuk', deger: 100 }, ise: 'büyük' }, { eger: { alan: 't', op: 'buyuk', deger: 10 }, ise: 'orta' }], degilse: 'küçük' },
        { tur: 'kural', kurallar: [{ eger: { alan: 'sinif', op: 'esit', deger: 'büyük' }, ise: { oncelik: 1, not: '{ad} için {t} TL' } }], degilse: { oncelik: 9 } },
        { tur: 'kural', cikti: 'bayraklar', hepsi: true, kurallar: [{ eger: { alan: 't', op: 'buyuk', deger: 5 }, ise: 'a' }, { eger: { alan: 't', op: 'buyuk', deger: 50 }, ise: 'b' }] },
        { tur: 'kural', kosulDeger: { alan: 'bayraklar', op: 'icerir', deger: 'b' }, cikti: 'bVar' },
        { tur: 'kural', girdi: '{ad} {t}', fn: 'buyuk', cikti: 'birlesik' }
      ] }).calistir([{ ad: 'ali', t: 500 }, { ad: 'ışık', t: 20 }, { ad: 'can', t: 1 }]).then(function (s) {
        esit(s.map(function (x) { return x.sinif; }), ['büyük', 'orta', 'küçük']); esit(s[0].oncelik, 1); esit(s[0].not, 'ali için 500 TL'); esit(s[1].oncelik, 9);
        esit(s.map(function (x) { return x.bayraklar; }), [['a', 'b'], ['a'], []]); esit(s.map(function (x) { return x.bVar; }), [true, false, false]); esit(s[1].birlesik, 'IŞIK 20');
      });
    });
    t('hat: gor/oku steps, full output, js context and row index', function () {
      var b = yeni();
      return b.hat({ adimlar: [{ tur: 'oku', tam: true, cikti: 'ocr' }, { tur: 'gor', soru: 'Bu belgede {ne} var mı?', cikti: 'g' }, { tur: 'js', ifade: 'ocr.satirlar.length + baglam.ek + sira', cikti: 'n' }] })
        .calistir([{ gorsel: { _metin: 'a\nb\nc' }, ne: 'imza' }, { gorsel: { _metin: 'tek' }, ne: 'kaşe' }], { baglam: { ek: 10 } }).then(function (s) {
          esit(s[0].ocr.satirlar.length, 3); esit(s[0].g, '[sahte görsel yanıtı] Bu belgede imza var mı?'); esit(s[0].n, 13); esit(s[1].n, 12);
        });
    });
    t('hat: 5,000 rows × (classify + rule + js) is fast and stays responsive', function () {
      var b = yeni(), veri = veriUret({ kira: 1000, 'maaş': 1000, fatura: 1000, kripto: 1000, nakit: 1000 }, 71), t0 = Date.now();
      return b.ogret('hizli', EGITIM, { yontem: 'lojistik' }).then(function () {
        return b.hat({ adimlar: [{ tur: 'siniflandir', model: 'hizli', cikti: 'k' }, { tur: 'kural', girdi: 'metin', fn: 'sayi', cikti: 'n' }, { tur: 'js', ifade: 'n > 5000 && k == "kripto"', cikti: 'bayrak' }] }).calistir(veri, { yigin: 256 });
      }).then(function (s) {
        var d = 0; s.forEach(function (x, i) { if (x.k === veri[i].etiket) d++; });
        esit(s.ozet.basarili, 5000); dogru(d / 5000 > 0.9, 'accuracy ' + d / 5000);
        return '5000 rows ' + (Date.now() - t0) + ' ms, accuracy ' + (d / 5000).toFixed(3) + " ('emin değil' included)";
      });
    }, true);

    // ------------------------------------------------------------------ scale
    t('esle: 50,000 × 5,000 (384 dimensions) top 5', function () {
      var nq = ortam.kucukOlcek ? 5000 : 50000, nc = 5000, d = 384, r = rastgele(123), i;
      var C = { veri: new Float32Array(nc * d), n: nc, d: d }, Q = { veri: new Float32Array(nq * d), n: nq, d: d };
      for (i = 0; i < C.veri.length; i++) C.veri[i] = r() - 0.5;
      C = A.paketle(Array.from({ length: nc }, function (_, x) { return C.veri.subarray(x * d, (x + 1) * d); }));
      // each query = a noisy copy of one candidate → the right answer is known
      for (i = 0; i < nq; i++) { var kaynak = (i * 7919) % nc; for (var j = 0; j < d; j++) Q.veri[i * d + j] = C.veri[kaynak * d + j] + (r() - 0.5) * 0.05; }
      Q = A.paketle(Array.from({ length: nq }, function (_, x) { return Q.veri.subarray(x * d, (x + 1) * d); }));
      var b = yeni(), t0 = Date.now(), olay = 0, enUzun = 0, sonZ = Date.now();
      return b.esle(Q, C, { k: 5, ham: true, ilerleme: function () { olay++; var z = Date.now(); enUzun = Math.max(enUzun, z - sonZ); sonZ = z; } }).then(function (ham) {
        var ms = Date.now() - t0, dogruSay = 0;
        for (i = 0; i < nq; i++) if (ham.idx[i * 5] === (i * 7919) % nc) dogruSay++;
        esit(dogruSay, nq, 'the best match is correct'); esit(ham.idx.length, nq * 5); dogru(olay > 10);
        return nq + '×' + nc + '×' + d + ': ' + ms + ' ms (' + (nq * nc * d / 1e9 / (ms / 1000)).toFixed(2) + ' GFlop/s, ' + (A.wasmVar() ? 'wasm simd' : 'pure js') + '), longest gap between progress events ' + enUzun + ' ms';
      });
    }, true);

    // ------------------------------------------------------------------ imza / signature (preprocessing, shape feature, gallery)
    // synthetic "signature": parametric curve, grey paper background, a printed horizontal line below, light noise. tohum (seed) → person, o → per-example deviation
    function imzaCiz(kisi, o, sec) {
      sec = sec || {};
      var W = sec.W || 320, H = sec.H || 120, v = new Uint8ClampedArray(W * H * 4), r = rastgele(kisi * 101 + 7), rs = rastgele(kisi * 977 + (o || 0) * 13 + 1), i;
      var zemin = sec.zemin == null ? 238 : sec.zemin;
      for (i = 0; i < W * H; i++) { var g = zemin + Math.floor((rs() - 0.5) * 10); v[i * 4] = v[i * 4 + 1] = v[i * 4 + 2] = g; v[i * 4 + 3] = 255; }
      function nokta(x, y, c, kal) { for (var dy = 0; dy < kal; dy++) for (var dx = 0; dx < kal; dx++) { var xx = Math.round(x) + dx, yy = Math.round(y) + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { var q = (yy * W + xx) * 4; v[q] = v[q + 1] = v[q + 2] = c; } } }
      var f1 = 1.5 + ((kisi * 37) % 11) * 0.7, f2 = 0.7 + ((kisi * 29) % 5) * 1.9, a1 = 10 + ((kisi * 53) % 7) * 4, a2 = 3 + ((kisi * 17) % 4) * 4, fz = r() * 6, eg = (r() - 0.5) * 0.5, ox = (sec.ox || 0) + 40, oy = (sec.oy || 0) + 55;
      if (!sec.bos) {
        for (var k = 0; k < 900; k++) {
          var tt = k / 900, sap = 1 + (rs() - 0.5) * 0.04, x = ox + tt * 220 + 8 * Math.sin(f2 * 6.28 * tt), y = oy + sap * (a1 * Math.sin(f1 * 6.28 * tt + fz) + a2 * Math.sin(f2 * 6.28 * tt)) + eg * tt * 40;
          nokta(x, y, 25, 3);
        }
        if (kisi % 2) { var rad = 14 + (kisi % 5) * 5; for (k = 0; k < 300; k++) nokta(ox + rad + rad * Math.cos(k / 300 * 6.28), oy + rad * 1.2 * Math.sin(k / 300 * 6.28), 25, 3); }      // initial loop
        if (kisi % 3 === 0) for (k = 0; k < 70; k++) nokta(ox + 120 + (kisi % 4) * 20 + k * 0.3, oy - 35 + k, 25, 3);                                       // upright stroke
      }
      if (sec.cizgi !== false) for (var cx = 6; cx < W - 6; cx++) nokta(cx, H - 14, 30, 2);
      return { veri: v, en: W, boy: H, kanal: 4 };
    }
    t('imza: preprocessing — ink box, printed line removal, blank paper, square output', function () {
      var g = imzaCiz(3, 0), on = A.imzaOnIsle(g);
      esit([on.en, on.boy, on.kanal, on.veri.length], [256, 256, 4, 256 * 256 * 4]); dogru(!on.bos, 'ink present');
      dogru(on.kutu[1] + on.kutu[3] < 120 - 16, 'the bottom line must not be inside the box: ' + on.kutu); dogru(on.kutu[2] > 180 && on.kutu[2] < 260, 'box width: ' + on.kutu);
      var cizgili = A.imzaOnIsle(g, { cizgiSil: false }); dogru(cizgili.kutu[2] > 290, 'without line removal the box is as wide as the line: ' + cizgili.kutu);
      var koyu = 0, kenar = 0; for (var i = 0; i < 256 * 256; i++) { if (on.veri[i * 4] < 128) { koyu++; var x = i % 256, y = (i / 256) | 0; if (x < 16 || y < 16 || x > 239 || y > 239) kenar++; } }
      dogru(koyu > 500, 'ink in the output'); esit(kenar, 0, 'ink must stay inside the central 224×224 (so the model\'s centre crop does not cut the signature)');
      var bos = A.imzaOnIsle(imzaCiz(3, 0, { bos: true, cizgi: false })); dogru(bos.bos && bos.kutu === null, 'blank paper');
      firlatir(function () { A.imzaOnIsle({ veri: null, en: 0, boy: 0 }); }, /piksel/);
      return 'box ' + JSON.stringify(on.kutu) + ', threshold ' + on.esik + ', scale ' + on.olcek.toFixed(2);
    });
    t('imza: shape feature — unit vector; same signature (shifted, on a dark background) ≫ another signature', function () {
      var oz = function (k, o, s) { return A.imzaOzellik(A.imzaOnIsle(imzaCiz(k, o, s))); }, nk = function (a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
      var a = oz(5, 0), a2 = oz(5, 1, { ox: 25, oy: -12, zemin: 205, W: 360, H: 140 }), c = oz(6, 0), d = oz(9, 0);
      esit(a.length, 728); yakin(nk(a, a), 1, 1e-4);
      dogru(nk(a, a2) > 0.93, 'same signature: ' + nk(a, a2)); dogru(nk(a, c) < nk(a, a2) - 0.05 && nk(a, d) < nk(a, a2) - 0.05, 'other signatures are farther: ' + nk(a, c) + ', ' + nk(a, d));
      return 'same ' + nk(a, a2).toFixed(3) + ' | different ' + nk(a, c).toFixed(3) + ', ' + nk(a, d).toFixed(3);
    });
    [['with an image embedding engine (karma = hybrid)', {}, 'karma'], ['model-free (shape only)', null, 'bicim']].forEach(function (dz) {
      t('imza: kaydet → tani → karsilastir → ornekler → sil — ' + dz[0], function () {
        var b = dz[1] ? yeni() : S.olustur({}, { depo: bellekDepo() }), kisiler = ['Ayşe Yılmaz', 'Mehmet Öz', 'Işıl Çelik', 'Ümit Şen', 'Gül Kaya', 'Okan Er'];
        return firlatir(function () { return b.imza.tani(imzaCiz(1, 0)); }, /galerisi boş/).then(function () {
          return firlatir(function () { return b.imza.kaydet('  ', imzaCiz(1, 0)); }, /boş olamaz/);
        }).then(function () {
          return kisiler.reduce(function (p, k, ki) { return p.then(function () { return b.imza.kaydet(k, [imzaCiz(ki + 1, 0), imzaCiz(ki + 1, 1, { ox: 10 }), imzaCiz(ki + 1, 2, { oy: 8, zemin: 220 })], { not: 'referans' }); }); }, Promise.resolve());
        }).then(function (son) {
          esit([son.eklenen, son.n, son.kisiSayisi, son.ozellik], [3, 3, 6, dz[2]]);
          return b.imza.kaydet('Okan Er', imzaCiz(1, 0, { bos: true, cizgi: false }));
        }).then(function (r) {
          esit(r.eklenen, 0); dogru(/bulunamadı/.test(r.uyarilar[0]));
          return b.imza.tani(imzaCiz(3, 5, { ox: -8, oy: 5 }), { k: 3 });
        }).then(function (r) {
          esit([r.tahmin, r.kisi, r.karar, r.eminDegil, r.adaylar.length, r.ozellik, r.merkezli], ['Işıl Çelik', 'Işıl Çelik', 'eşleşti', false, 3, dz[2], true]);
          dogru(r.adaylar[0].benzerlik > r.adaylar[1].benzerlik && r.skor > 0.5 && /sahtecilik/.test(r.not) && r.kutu.length === 4);
          return b.imza.tani(imzaCiz(77, 0));                               // someone not in the gallery
        }).then(function (r) {
          dogru(r.eminDegil && r.kisi === 'emin değil' && r.tahmin && (r.karar === 'emin değil' || r.karar === 'tanınmadı'), 'signature not in the gallery: ' + r.karar + ' ' + r.benzerlik);
          return b.imza.tani(imzaCiz(1, 0, { bos: true, cizgi: false }));
        }).then(function (r) {
          esit([r.karar, r.adaylar.length], ['tanınmadı', 0]);
          return Promise.all([b.imza.karsilastir(imzaCiz(2, 0), imzaCiz(2, 3, { ox: 6 })), b.imza.karsilastir(imzaCiz(2, 0), imzaCiz(5, 0))]);
        }).then(function (c) {
          dogru(c[0].benzerlik > c[1].benzerlik + 0.03 && c[0].karar === 'benzer' && c[1].karar !== 'benzer', 'compare: ' + c[0].benzerlik + ' / ' + c[1].benzerlik + ' ' + c[1].karar);
          return Promise.all([b.imza.kisiler(), b.imza.ornekler('Gül Kaya')]);
        }).then(function (r) {
          esit(r[0].map(function (x) { return x.kisi + ':' + x.n; }), ['Ayşe Yılmaz:3', 'Gül Kaya:3', 'Işıl Çelik:3', 'Mehmet Öz:3', 'Okan Er:3', 'Ümit Şen:3']);
          esit([r[1].length, r[1][0].not, r[1][0].kucuk.en, r[1][0].kucuk.gri.length], [3, 'referans', 64, 4096]);
          return b.imza.sil('Gül Kaya', r[1][0].id).then(function (n) { esit(n, 2); return b.imza.sil('Okan Er'); });
        }).then(function (n) {
          esit(n, 0);
          return b.imza.kisiler();
        }).then(function (l) { esit(l.length, 5); });
      });
    });
    t('imza: export / import — thumbnails only on request; model and file type checks', function () {
      var b = yeni(null, { gommeKimligi: function () { return 'img-a'; } }), b2 = yeni(null, { gommeKimligi: function () { return 'img-a'; } }), b3 = yeni(null, { gommeKimligi: function () { return 'img-b'; } }), json;
      return b.imza.kaydet('A', [imzaCiz(1, 0), imzaCiz(1, 1)]).then(function () { return b.imza.kaydet('B', imzaCiz(2, 0), { kucukResim: false }); }).then(function () {
        return Promise.all([b.imza.disaAktar(), b.imza.disaAktar({ kucukResim: true }), b.imza.disaAktar({ nesne: true })]);
      }).then(function (r) {
        json = r[0];
        dogru(typeof json === 'string' && json.indexOf('"k":') < 0, 'the default export must NOT contain thumbnails'); dogru(r[1].indexOf('"k":') > 0, 'thumbnails present when requested');
        esit([r[2].tur, r[2].gommeKimligi, r[2].kisiler.length, r[2].kucukResim], ['yz-imza-galeri', 'img-a', 2, false]);
        return b2.imza.iceAktar(json);
      }).then(function (r) {
        esit(r, { kisi: 2, ornek: 3, atlanan: 0, kisiSayisi: 2 });
        return b2.imza.iceAktar(json);                                      // same file a second time: duplicate examples are not added
      }).then(function (r) {
        esit([r.ornek, r.atlanan], [0, 3]);
        return b2.imza.tani(imzaCiz(1, 4));
      }).then(function (r) {
        esit(r.tahmin, 'A'); esit(r.merkezli, false);
        return firlatir(function () { return b3.imza.iceAktar(json); }, /başka bir görsel gömme modeliyle/);
      }).then(function () {
        return firlatir(function () { return b2.imza.iceAktar('{"tur":"baska"}'); }, /imza galerisi değil/);
      }).then(function () {
        return firlatir(function () { return b2.imza.iceAktar('{bozuk'); }, /geçerli JSON değil/);
      }).then(function () { return b2.imza.temizle(); }).then(function () { return b2.imza.kisiler(); }).then(function (l) { esit(l, []); });
    });
    t('imza: ogren (learnt head) takes part in ranking; warns when the gallery changes', function () {
      var b = yeni(), p = Promise.resolve();
      for (var k = 1; k <= 6; k++) (function (k) { p = p.then(function () { return b.imza.kaydet('K' + k, [imzaCiz(k, 0), imzaCiz(k, 1, { ox: 8 }), imzaCiz(k, 2, { oy: -6 })]); }); })(k);
      return p.then(function () { return b.imza.ogren(); }).then(function (o) {
        dogru(o.n === 18 && o.etiketler.length === 6 && o.dogruluk >= 0.8, 'head cross-validation: ' + o.dogruluk);
        return b.imza.tani(imzaCiz(4, 7, { ox: 5 }));
      }).then(function (r) {
        esit([r.tahmin, r.kafa], ['K4', true]); dogru(r.adaylar[0].olasilik > 0.3, 'head probability');
        return b.imza.kaydet('K7', imzaCiz(7, 0));
      }).then(function () { return b.imza.tani(imzaCiz(4, 8)); }).then(function (r) {
        esit([r.tahmin, r.kafa], ['K4', false]); dogru(r.uyarilar.some(function (u) { return /güncel değil/.test(u); }));
        return firlatir(function () { return b.imza.ogren(); }, /en az 2 örnek/);
      });
    });
    if (ortam.tarayici) t('imza: browser inputs — Canvas, Blob (PNG), ImageData, cropping with kutu', function () {
      var b = yeni(), g = imzaCiz(2, 0), c = document.createElement('canvas'); c.width = g.en; c.height = g.boy; c.getContext('2d').putImageData(new ImageData(g.veri, g.en, g.boy), 0, 0);
      var buyuk = document.createElement('canvas'); buyuk.width = 600; buyuk.height = 400; var x = buyuk.getContext('2d'); x.fillStyle = '#eee'; x.fillRect(0, 0, 600, 400); x.drawImage(c, 200, 150);
      return new Promise(function (coz) { c.toBlob(coz, 'image/png'); }).then(function (blob) {
        return b.imza.kaydet('Kişi', [c, blob, new ImageData(g.veri, g.en, g.boy)]).then(function (r) {
          esit(r.eklenen, 3); dogru(r.tutarlilik === null || r.tutarlilik > 0.9);
          return b.imza.tani({ gorsel: buyuk, kutu: [200, 150, 320, 120] });
        }).then(function (r) { esit(r.tahmin, 'Kişi'); dogru(r.benzerlik > 0.97, 'the cropped region is the same signature: ' + r.benzerlik); return b.imza.onIsle(blob); }).then(function (on) { esit([on.en, on.bos], [256, false]); });
      });
    });

    return T;
  };
});
