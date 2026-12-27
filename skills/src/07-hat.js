// ---------------------------------------------------------------------------
// 07-hat: pipeline engine (YZ.hat). The definition is JSON; row = object; steps add fields.
// ---------------------------------------------------------------------------
var ADIM_TURLERI = ['oku', 'gor', 'siniflandir', 'cikar', 'esle', 'yonlendir', 'sohbet', 'kural', 'js'];
var VARSAYILAN = {
  oku: { girdi: 'gorsel', cikti: 'metin' }, gor: { girdi: 'gorsel', cikti: 'yanit' }, siniflandir: { girdi: 'metin', cikti: 'etiket' },
  cikar: { girdi: 'metin', cikti: 'cikarim' }, esle: { girdi: 'metin', cikti: 'eslesme' }, yonlendir: { girdi: 'metin', cikti: 'rota' },
  sohbet: { girdi: null, cikti: 'yanit' }, kural: { girdi: null, cikti: null }, js: { girdi: null, cikti: null }
};
var ORTAK_OZ = ['tur', 'ad', 'girdi', 'cikti', 'kosul', 'zorunlu', 'varsayilan', 'aciklama'];
var OZELLIK = {
  oku: ['dil', 'tam'], gor: ['soru'], siniflandir: ['etiketler', 'aciklamalar', 'ornekler', 'model', 'cokEtiket', 'esik', 'sicaklik', 'sablon', 'merkezle', 'skorAlani'],
  cikar: ['sema', 'talimat', 'ornekler', 'yay', 'onek'], esle: ['adaylar', 'k', 'esik', 'kip', 'karma', 'agirlik', 'simetrik', 'gomme', 'skorAlani'],
  yonlendir: ['rotalar', 'esik', 'hamEsik', 'varsayilanRota', 'sicaklik', 'skorAlani'], sohbet: ['istem', 'sistem', 'azamiToken', 'sicaklik', 'gorsel'],
  kural: ['kurallar', 'degilse', 'hepsi', 'fn', 'arg', 'kosulDeger'], js: ['ifade', 'kod', 'kip']
};
function alanAdiGecerli(a) { return metinMi(a) && a.length > 0 && a[0] !== '_' && !a.split('.').some(function (p) { return YASAK_ANAHTAR[p] || p === ''; }); }

function hatDogrula(tanim) {
  var h = [], u = [];
  if (metinMi(tanim)) { try { tanim = JSON.parse(tanim); } catch (e) { return { gecerli: false, hatalar: ['Hat tanımı geçerli JSON değil: ' + e.message], uyarilar: [] }; } }
  if (!nesneMi(tanim)) return { gecerli: false, hatalar: ['Hat tanımı bir nesne olmalıdır: {ad, adimlar:[…]}'], uyarilar: [] };
  if (tanim.ad != null && !metinMi(tanim.ad)) h.push('"ad" metin olmalıdır.');
  if (!diziMi(tanim.adimlar) || !tanim.adimlar.length) { h.push('"adimlar" en az bir adım içeren liste olmalıdır.'); return { gecerli: false, hatalar: h, uyarilar: u }; }
  tanim.adimlar.forEach(function (a, i) {
    var on = 'Adım ' + (i + 1) + (a && a.tur ? ' (' + a.tur + ')' : '') + ': ';
    if (!nesneMi(a)) { h.push(on + 'adım bir nesne olmalıdır.'); return; }
    if (ADIM_TURLERI.indexOf(a.tur) < 0) { h.push(on + 'bilinmeyen adım türü "' + a.tur + '". Geçerli türler: ' + ADIM_TURLERI.join(', ') + '.'); return; }
    Object.keys(a).forEach(function (k) { if (ORTAK_OZ.indexOf(k) < 0 && OZELLIK[a.tur].indexOf(k) < 0) u.push(on + 'bilinmeyen özellik "' + k + '" yok sayılacak.'); });
    if (a.girdi != null && !metinMi(a.girdi)) h.push(on + '"girdi" bir alan adı (metin) olmalıdır.');
    if (a.cikti != null && !alanAdiGecerli(a.cikti)) h.push(on + '"cikti" geçerli bir alan adı olmalıdır ("_" ile başlayamaz).');
    if (a.kosul !== undefined) kosulDogrula(a.kosul, on + 'kosul', h);
    switch (a.tur) {
      case 'gor': if (!metinMi(a.soru) || !a.soru.trim()) h.push(on + '"soru" zorunludur.'); break;
      case 'siniflandir':
        if (a.model != null && a.etiketler != null) h.push(on + '"etiketler" ve "model" birlikte verilemez.');
        else if (a.model != null) { if (!metinMi(a.model) || !a.model) h.push(on + '"model" bir model adı olmalıdır.'); }
        else if (!diziMi(a.etiketler) || a.etiketler.length < 2 || !a.etiketler.every(metinMi)) h.push(on + '"etiketler" (en az 2 metin) ya da "model" zorunludur.');
        if (a.aciklamalar != null && !nesneMi(a.aciklamalar) && !diziMi(a.aciklamalar)) h.push(on + '"aciklamalar" nesne ya da liste olmalıdır.');
        if (a.ornekler != null && !nesneMi(a.ornekler) && !diziMi(a.ornekler)) h.push(on + '"ornekler" nesne ({etiket: [örnek ifadeler]}) ya da liste olmalıdır.');
        break;
      case 'cikar':
        if (!nesneMi(a.sema)) h.push(on + '"sema" (JSON Şeması) zorunludur.');
        else if (a.sema.type && a.sema.type !== 'object') u.push(on + 'şema kökü "object" değil; "yay" kullanılamaz.');
        break;
      case 'esle':
        if (diziMi(a.adaylar)) { if (!a.adaylar.length || !a.adaylar.every(metinMi)) h.push(on + '"adaylar" boş olmayan metin listesi olmalıdır.'); }
        else if (!(nesneMi(a.adaylar) && metinMi(a.adaylar.baglam))) h.push(on + '"adaylar" metin listesi ya da {baglam:"ad", alan?:"…"} olmalıdır.');
        if (a.k != null && !(a.k >= 1)) h.push(on + '"k" 1 ya da daha büyük olmalıdır.');
        if (a.esik != null && typeof a.esik !== 'number') h.push(on + '"esik" sayı olmalıdır.');
        if (a.kip != null && ['ad', 'icinde', 'anlam'].indexOf(a.kip) < 0) h.push(on + '"kip" şunlardan biri olmalıdır: ad (ad/unvan yazım benzerliği), icinde (metnin içinde geçen ad), anlam (anlamca benzer metin).');
        break;
      case 'yonlendir':
        if (!diziMi(a.rotalar) || !a.rotalar.length) h.push(on + '"rotalar" zorunludur.');
        else a.rotalar.forEach(function (r, j) {
          if (!nesneMi(r) || !metinMi(r.ad)) { h.push(on + 'rota ' + (j + 1) + ': "ad" zorunludur.'); return; }
          if (!(diziMi(r.ornekler) && r.ornekler.length) && !r.aciklama && r.kosul === undefined) h.push(on + 'rota "' + r.ad + '": "ornekler", "aciklama" ya da "kosul" verilmelidir.');
          if (r.kosul !== undefined) kosulDogrula(r.kosul, on + 'rota "' + r.ad + '".kosul', h);
        });
        break;
      case 'sohbet': if (!metinMi(a.istem) || !a.istem.trim()) h.push(on + '"istem" zorunludur.'); break;
      case 'kural':
        var bicim = (a.kurallar !== undefined ? 1 : 0) + (a.fn !== undefined ? 1 : 0) + (a.kosulDeger !== undefined ? 1 : 0);
        if (bicim !== 1) { h.push(on + '"kurallar", "fn" ya da "kosulDeger" özelliklerinden tam olarak biri verilmelidir.'); break; }
        if (a.kurallar !== undefined) {
          if (!diziMi(a.kurallar) || !a.kurallar.length) { h.push(on + '"kurallar" boş olmayan liste olmalıdır.'); break; }
          a.kurallar.forEach(function (k, j) {
            if (!nesneMi(k) || k.ise === undefined) { h.push(on + 'kural ' + (j + 1) + ': "ise" zorunludur.'); return; }
            kosulDogrula(k.eger, on + 'kural ' + (j + 1) + '.eger', h);
            if (a.cikti == null && !nesneMi(k.ise)) h.push(on + 'kural ' + (j + 1) + ': "cikti" verilmediyse "ise" bir nesne ({alan: değer}) olmalıdır.');
          });
          if (a.cikti == null && a.degilse !== undefined && !nesneMi(a.degilse)) h.push(on + '"cikti" verilmediyse "degilse" bir nesne olmalıdır.');
        } else if (a.fn !== undefined) {
          if (!ISLEVLER[a.fn]) h.push(on + 'bilinmeyen işlev "' + a.fn + '". Geçerli: ' + Object.keys(ISLEVLER).join(', ') + '.');
          if (!a.girdi) h.push(on + '"fn" için "girdi" zorunludur.');
          if (!a.cikti) h.push(on + '"fn" için "cikti" zorunludur.');
        } else { kosulDogrula(a.kosulDeger, on + 'kosulDeger', h); if (!a.cikti) h.push(on + '"kosulDeger" için "cikti" zorunludur.'); }
        break;
      case 'js':
        if ((a.ifade == null) === (a.kod == null)) { h.push(on + '"ifade" ya da "kod" özelliklerinden tam olarak biri verilmelidir.'); break; }
        try { ifadeDerle(a.ifade != null ? a.ifade : a.kod, { govde: a.kod != null, kip: a.kip }); } catch (e) { h.push(on + e.message); }
        break;
    }
  });
  try { JSON.stringify(tanim); } catch (e) { h.push('Hat tanımı JSON olarak saklanamıyor: ' + e.message); }
  return { gecerli: !h.length, hatalar: h, uyarilar: u };
}

function gorselMi(x) {
  if (x == null || typeof x !== 'object') return false;
  if (typeof Blob !== 'undefined' && x instanceof Blob) return true;
  if (typeof ImageBitmap !== 'undefined' && x instanceof ImageBitmap) return true;
  if (typeof ImageData !== 'undefined' && x instanceof ImageData) return true;
  if (typeof HTMLCanvasElement !== 'undefined' && x instanceof HTMLCanvasElement) return true;
  if (typeof OffscreenCanvas !== 'undefined' && x instanceof OffscreenCanvas) return true;
  if (typeof HTMLImageElement !== 'undefined' && x instanceof HTMLImageElement) return true;
  return false;
}
function degerSablon(d, row) {
  if (metinMi(d)) return d.indexOf('{') >= 0 ? sablonDoldur(d, row) : d;
  if (diziMi(d)) return d.map(function (x) { return degerSablon(x, row); });
  if (nesneMi(d)) { var c = {}; Object.keys(d).forEach(function (k) { c[k] = degerSablon(d[k], row); }); return c; }
  return d;
}

function kurHat(b) {
  b.hatDogrula = hatDogrula;

  // every step type: toplu(satirlar, adim, ort) → Promise<[{deger}|{hata}]>  or  tek(satir, adim, ort) → deger
  function girdiOku(row, adim) {
    var g = adim.girdi;
    if (g == null) return row;
    if (g.indexOf('{') >= 0) return sablonDoldur(g, row);
    return alanOku(row, g);
  }
  function bosDenetle(v, adim) {
    if (!bosMu(v) && !(metinMi(v) && !v.trim())) return false;
    if (adim.zorunlu) throw YZHata('bos', '"' + adim.girdi + '" alanı boş.');
    return true;
  }
  function skorAlani(adim) { return adim.skorAlani === false ? null : (metinMi(adim.skorAlani) ? adim.skorAlani : adim.cikti + '_skor'); }

  var CALISTIR = {
    oku: { tek: function (row, a, ort) {
      var g = girdiOku(row, a); if (bosDenetle(g, a)) return a.varsayilan === undefined ? null : a.varsayilan;
      var oku = b.motorIslev('ocr.oku', 'OCR motoru yok. "oku" adımı için OCR (tesseract) varlıkları gerekir.');
      return Promise.resolve(oku(g, { dil: a.dil, sinyal: ort.sinyal })).then(function (r) {
        if (a.tam) return r;
        var sat = r && r.satirlar, sk = skorAlani({ skorAlani: a.skorAlani, cikti: a.cikti });
        if (diziMi(sat) && sat.length && sat[0] && sat[0].guven != null) { var t = 0; sat.forEach(function (s) { t += s.guven; }); alanYaz(row, a.cikti + '_guven', t / sat.length); }
        return r ? r.metin : null;
      });
    } },
    gor: { tek: function (row, a, ort) {
      var g = girdiOku(row, a); if (bosDenetle(g, a)) return a.varsayilan === undefined ? null : a.varsayilan;
      var gor = b.motorIslev('llm.gor', 'Görsel soru-cevap motoru yok. "gor" adımı için LLM (ve tercihen mmproj) gerekir.');
      return Promise.resolve(gor(g, sablonDoldur(a.soru, row), { sinyal: ort.sinyal })).then(function (r) { return r && r.metin != null ? r.metin : r; });
    } },
    cikar: { tek: function (row, a, ort) {
      var g = girdiOku(row, a); if (bosDenetle(g, a)) return a.varsayilan === undefined ? null : a.varsayilan;
      var cikar = b.motorIslev('llm.cikar', 'LLM motoru yok. "cikar" adımı için dil modeli (GGUF) gerekir.');
      return Promise.resolve(cikar(String(g), a.sema, { talimat: a.talimat ? sablonDoldur(a.talimat, row) : undefined, ornekler: a.ornekler, sinyal: ort.sinyal })).then(function (r) {
        if (a.yay && nesneMi(r)) Object.keys(r).forEach(function (k) { if (!YASAK_ANAHTAR[k] && k[0] !== '_') row[(a.onek || '') + k] = r[k]; });
        return r;
      });
    }, ciktiYaz: function (a) { return !a.yay || a._ciktiVerildi; } },
    sohbet: { tek: function (row, a, ort) {
      var sohbet = b.motorIslev('llm.sohbet', 'LLM motoru yok. "sohbet" adımı için dil modeli (GGUF) gerekir.');
      var mesajlar = [];
      if (a.sistem) mesajlar.push({ rol: 'sistem', icerik: sablonDoldur(a.sistem, row) });
      var m = { rol: 'kullanici', icerik: sablonDoldur(a.istem, row) };
      if (a.gorsel) { var gv = alanOku(row, a.gorsel); if (gv != null) m.gorseller = diziMi(gv) ? gv : [gv]; }
      mesajlar.push(m);
      return Promise.resolve(sohbet(mesajlar, { sinyal: ort.sinyal, azamiToken: a.azamiToken, sicaklik: a.sicaklik })).then(function (r) { return r && r.metin != null ? r.metin : r; });
    } },
    kural: { tek: function (row, a) {
      if (a.fn !== undefined) return ISLEVLER[a.fn].apply(null, [girdiOku(row, a)].concat(a.arg || []));
      if (a.kosulDeger !== undefined) return kosulDegerlendir(a.kosulDeger, row);
      var tutan = [];
      for (var i = 0; i < a.kurallar.length; i++) {
        if (kosulDegerlendir(a.kurallar[i].eger, row)) { tutan.push(degerSablon(a.kurallar[i].ise, row)); if (!a.hepsi) break; }
      }
      if (a.cikti == null) {
        if (!tutan.length && a.degilse !== undefined) tutan.push(degerSablon(a.degilse, row));
        tutan.forEach(function (t) { Object.keys(t).forEach(function (k) { if (alanAdiGecerli(k)) alanYaz(row, k, t[k]); }); });
        return undefined;
      }
      if (a.hepsi) return tutan.length ? tutan : (a.degilse !== undefined ? [].concat(degerSablon(a.degilse, row)) : []);
      return tutan.length ? tutan[0] : (a.degilse !== undefined ? degerSablon(a.degilse, row) : null);
    }, ciktiYaz: function (a) { return a.cikti != null; } },
    js: { tek: function (row, a, ort) {
      var v;
      try { v = a._fn(row, { baglam: ort.baglam, sira: ort.sira }); }
      catch (e) {                                  // the browser's English TypeError is not written raw onto the row; the original message stays in ayrinti
        if (e && e.name === 'YZHata') throw e;
        var ham = (e && e.message) || String(e), m = /Cannot read propert(?:y|ies) of (null|undefined) \(reading '([^']*)'\)/.exec(ham), m2 = /(.+) is not a function/.exec(ham), m3 = /(.+) is not defined/.exec(ham);
        throw YZHata('js', 'İfade bu satırda çalıştırılamadı: ' + (m ? 'boş (' + m[1] + ') bir değerin "' + m[2] + '" alanı okunamadı.' : m2 ? '"' + m2[1] + '" bir işlev değil.' : m3 ? '"' + m3[1] + '" tanımlı değil.' : 'ifade hata verdi (' + ((e && e.name) || 'hata') + ').'), { ayrinti: ham });
      }
      if (v && typeof v.then === 'function') throw YZHata('js', 'İfade eşzamansız (Promise) değer döndüremez.');
      if (a.cikti == null) { if (nesneMi(v)) Object.keys(v).forEach(function (k) { if (alanAdiGecerli(k)) alanYaz(row, k, v[k]); }); return undefined; }
      return v;
    }, ciktiYaz: function (a) { return a.cikti != null; } },

    siniflandir: { toplu: function (rows, a, ort) {
      return metinTopla(rows, a, function (metinler) {
        var s = { aciklamalar: a.aciklamalar, ornekler: a.ornekler, cokEtiket: a.cokEtiket, sicaklik: a.sicaklik, sablon: a.sablon, merkezle: a.merkezle, esik: a.esik, sinyal: ort.sinyal };
        if (a.model) s = { sinyal: ort.sinyal, eminDegilEsik: a.esik };
        return b.siniflandir(metinler, a.model ? { model: a.model } : a.etiketler, s).then(function (r) {
          return r.map(function (x) { return { deger: a.cokEtiket && !a.model ? x.etiketler : x.etiket, skor: x.skor }; });
        });
      }, a);
    } },
    yonlendir: { toplu: function (rows, a, ort) {
      return metinTopla(rows, a, function (metinler, dolu) {
        return b.yonlendir(metinler, a.rotalar, { esik: a.esik, hamEsik: a.hamEsik, varsayilan: a.varsayilanRota, sicaklik: a.sicaklik, sinyal: ort.sinyal, _satirlar: dolu })
          .then(function (r) { return r.map(function (x) { return { deger: x.ad, skor: x.skor }; }); });
      }, a, true);
    } },
    esle: { toplu: function (rows, a, ort) {
      var ad = ort.adaylar(a);
      return metinTopla(rows, a, function (metinler) {
        var k = a.k || 1;
        // kip: 'ad' (= the old karma:true) name/title spelling similarity · 'icinde' a name occurring inside free text · 'anlam' embedding cosine (NOT DISCRIMINATIVE for names)
        var kip = a.kip || (a.karma ? 'ad' : 'anlam');
        var p = kip === 'ad' ? b.adEsle(metinler, ad.metinler, { k: k, esik: a.esik, agirlik: a.agirlik, gomme: a.gomme, sinyal: ort.sinyal })
          : kip === 'icinde' ? b.icindeAra(metinler, ad.metinler, { k: k, esik: a.esik, sinyal: ort.sinyal })
          : ad.matris().then(function (M) { return b.esle(metinler, M, { k: k, esik: a.esik, simetrik: a.simetrik, sinyal: ort.sinyal }); });
        return p.then(function (r) {
          return r.map(function (l) {
            var liste = l.map(function (x) { var o = { aday: ad.metinler[x.i], skor: x.skor, i: x.i }; if (x.karar) o.karar = x.karar; if (ad.kayitlar) o.kayit = ad.kayitlar[x.i]; return o; });
            if (k > 1) return { deger: liste };
            if (kip !== 'anlam') return liste.length ? { deger: liste[0].aday, skor: liste[0].skor, ek: { i: liste[0].i, karar: liste[0].karar } } : { deger: null, skor: null, ek: { i: -1, karar: 'yok' } };
            return liste.length ? { deger: liste[0].aday, skor: liste[0].skor, ek: { i: liste[0].i } } : { deger: null, skor: null, ek: { i: -1 } };
          });
        });
      }, a);
    } }
  };
  // filter out empty inputs; call the batch function with non-empty texts only
  function metinTopla(rows, a, fn, adim, bosSerbest) {
    var sonuc = new Array(rows.length), dolu = [], yer = [], metinler = [];
    rows.forEach(function (row, i) {
      try {
        var g = girdiOku(row, a);
        if (typeof g === 'number') g = String(g);
        if (bosSerbest && (g == null || g === '')) g = '';
        else if (bosDenetle(g, a)) { sonuc[i] = { deger: a.varsayilan === undefined ? null : a.varsayilan, atlandi: true }; return; }
        if (!metinMi(g)) throw YZHata('girdi', '"' + a.girdi + '" alanı metin değil.');
        dolu.push(row); yer.push(i); metinler.push(g);
      } catch (e) { sonuc[i] = { hata: e }; }
    });
    if (!metinler.length) return Promise.resolve(sonuc);
    return fn(metinler, dolu).then(function (r) { r.forEach(function (x, j) { sonuc[yer[j]] = x; }); return sonuc; });
  }

  function adimHazirla(ham, i) {
    var a = kopya(ham), v = VARSAYILAN[a.tur];
    a._ciktiVerildi = a.cikti != null;
    if (a.girdi == null && v.girdi) a.girdi = v.girdi;
    if (a.cikti == null && v.cikti) a.cikti = v.cikti;
    a._ad = a.ad || (a.tur + (a.cikti ? '→' + a.cikti : '') + ' #' + (i + 1));
    a._ix = i;
    if (a.tur === 'js') a._fn = ifadeDerle(a.ifade != null ? a.ifade : a.kod, { govde: a.kod != null, kip: a.kip });
    return a;
  }

  // YZ.hat(tanim) → {ad, tanim, uyarilar, calistir(girdiler, {ilerleme, sinyal, eszamanlilik, yigin, baglam, devam, kayitAnahtari, yeniden, tam})}
  b.hat = function (tanim) {
    var d = hatDogrula(tanim);
    if (!d.gecerli) throw YZHata('hat', 'Hat tanımı geçersiz:\n- ' + d.hatalar.join('\n- '), { hatalar: d.hatalar });
    tanim = metinMi(tanim) ? JSON.parse(tanim) : kopya(tanim);
    var adimlar = tanim.adimlar.map(adimHazirla), S = adimlar.length;
    var ozetAnahtari = fnv1a(JSON.stringify(tanim.adimlar)).toString(16);

    function calistir(girdiler, secenek) {
      secenek = secenek || {};
      if (!diziMi(girdiler)) return Promise.reject(YZHata('girdi', 'Girdiler bir liste olmalıdır.'));
      var N = girdiler.length, sinyal = secenek.sinyal, t0 = simdi();
      // default slice is 128 rows: so that steps needing embeddings can use the enc worker pool (≥ 64 texts)
      var yigin = Math.max(1, secenek.yigin || b.ayar.hatYigin || 128), es = Math.max(1, secenek.eszamanlilik || 1);
      var satirlar = new Array(N), adimNo = new Int32Array(N), hatali = new Uint8Array(N), iptal = false;
      var adimOzet = adimlar.map(function (a) { return { ad: a._ad, tur: a.tur, sureMs: 0, islenen: 0, atlanan: 0, hatali: 0 }; });
      var birimToplam = N * S, birim = 0, depo = secenek.kayitAnahtari ? b.depo() : null, kayitOn = secenek.kayitAnahtari ? 'hat:' + secenek.kayitAnahtari : null;
      var adayOnbellek = {}, girdiOzeti = null;
      function girdiOzetiAl() {                  // to verify that a saved run belongs to the SAME inputs (computed only with kayitAnahtari)
        if (girdiOzeti != null) return girdiOzeti;
        var h = 0x811c9dc5;
        for (var i = 0; i < N; i++) {
          var g = girdiler[i], t;
          try { t = gorselMi(g) ? 'gorsel:' + (g.size || g.width || 0) + ':' + (g.type || g.height || '') : JSON.stringify(g, function (k, v) { return gorselMi(v) ? 'gorsel:' + (v.size || v.width || 0) : v; }); } catch (e) { t = String(g); }
          h = Math.imul(h ^ fnv1a(t === undefined ? 'undefined' : t), 0x01000193) >>> 0;
        }
        return (girdiOzeti = h.toString(16));
      }
      var ort = {
        sinyal: sinyal, baglam: secenek.baglam || tanim.baglam || {}, sira: 0,
        adaylar: function (a) {
          var an = a._ix;                          // by step ORDER (the user-given "ad" may be the same in two steps)
          if (adayOnbellek[an]) return adayOnbellek[an];
          var liste = a.adaylar, kayitlar = null;
          if (!diziMi(liste)) {
            var kaynak = ort.baglam[a.adaylar.baglam];
            if (!diziMi(kaynak) || !kaynak.length) throw YZHata('baglam', 'Eşleme adayları bulunamadı: calistir(…, {baglam:{' + a.adaylar.baglam + ':[…]}}) verilmelidir.');
            if (a.adaylar.alan || nesneMi(kaynak[0])) {
              var alan = a.adaylar.alan || 'ad'; kayitlar = kaynak;
              liste = kaynak.map(function (k) { var v = alanOku(k, alan); return v == null ? '' : String(v); });
            } else liste = kaynak.map(String);
          }
          var mSoz = null;
          return (adayOnbellek[an] = { metinler: liste, kayitlar: kayitlar, matris: function () { return mSoz || (mSoz = b.gomMatris(liste, { tur: a.simetrik ? 'sorgu' : 'belge', sinyal: sinyal })); } });
        }
      };
      function satirKur(g) {
        if (metinMi(g)) return { metin: g };
        if (gorselMi(g)) return { gorsel: g };
        if (nesneMi(g)) return Object.assign({}, g);
        return { deger: g };
      }
      function onceki(liste) {             // devam: resume from previous results where it left off
        if (!liste) return;
        if (!diziMi(liste)) liste = liste.sonuclar;
        if (!diziMi(liste)) throw YZHata('devam', '"devam" önceki çalıştırmanın sonuç listesi olmalıdır.');
        if (liste.length !== N) throw YZHata('devam', 'Devam edilecek sonuç sayısı (' + liste.length + ') girdi sayısıyla (' + N + ') uyuşmuyor.');
        for (var i = 0; i < N; i++) {
          var r = liste[i]; if (!nesneMi(r)) continue;
          var kop = Object.assign({}, r), no = S;
          if (kop._hata) { if (secenek.hatalariYinele === false) { hatali[i] = 1; no = kop._hata.adim; } else { no = Math.max(0, Math.min(S, kop._hata.adim | 0)); delete kop._hata; } }
          else if (kop._adim != null) no = Math.max(0, Math.min(S, kop._adim | 0));
          delete kop._adim;
          satirlar[i] = kop; adimNo[i] = no; birim += hatali[i] ? S : no;
        }
      }
      function bildir(asama, adimIx) {
        if (!secenek.ilerleme) return;
        var biten = 0, hs = 0;
        for (var i = 0; i < N; i++) { if (hatali[i]) { hs++; biten++; } else if (adimNo[i] >= S) biten++; }
        try { secenek.ilerleme({ biten: biten, toplam: N, oran: birimToplam ? Math.min(1, birim / birimToplam) : 1, hatali: hs, adim: adimIx, adimAdi: adimIx != null && adimlar[adimIx] ? adimlar[adimIx]._ad : null, asama: asama }); } catch (e) { /* a listener error must not break the flow */ }
      }
      function hataYaz(i, s, e) {
        hatali[i] = 1; adimOzet[s].hatali++;
        satirlar[i]._hata = { adim: s, tur: adimlar[s].tur, ad: adimlar[s]._ad, mesaj: (e && e.message) ? e.message : String(e) };
        if (e && e.kod) satirlar[i]._hata.kod = e.kod;
        if (e && e.ayrinti != null) satirlar[i]._hata.ayrinti = e.ayrinti;
        birim += S - adimNo[i];
      }
      function ciktiYaz(i, s, sonuc) {
        var a = adimlar[s], yaz = CALISTIR[a.tur].ciktiYaz ? CALISTIR[a.tur].ciktiYaz(a) : true;
        if (yaz && a.cikti != null && sonuc.deger !== undefined) alanYaz(satirlar[i], a.cikti, sonuc.deger);
        if (sonuc.skor !== undefined && a.cikti != null) { var sa = skorAlani(a); if (sa) alanYaz(satirlar[i], sa, sonuc.skor); }
        if (sonuc.ek && a.cikti != null) Object.keys(sonuc.ek).forEach(function (k) { alanYaz(satirlar[i], a.cikti + '_' + k, sonuc.ek[k]); });
        if (sonuc.atlandi) adimOzet[s].atlanan++; else adimOzet[s].islenen++;
        adimNo[i] = s + 1; birim++;
      }
      function iptalHatasiMi(e) { return iptalMi(sinyal) || (e && (e.name === 'AbortError' || e.kod === 'iptal')); }

      function adimCalistir(s, dilim) {
        var a = adimlar[s], tb = simdi(), etkin = [];
        dilim.forEach(function (i) {
          if (hatali[i] || adimNo[i] !== s) return;
          try {
            if (a.kosul !== undefined && !kosulDegerlendir(a.kosul, satirlar[i])) { adimNo[i] = s + 1; birim++; adimOzet[s].atlanan++; return; }
            etkin.push(i);
          } catch (e) { hataYaz(i, s, e); }
        });
        if (!etkin.length) return Promise.resolve();
        var is = CALISTIR[a.tur], p;
        if (is.toplu) {
          p = Promise.resolve().then(function () { return is.toplu(etkin.map(function (i) { return satirlar[i]; }), a, ort); }).then(function (r) {
            etkin.forEach(function (i, j) { if (r[j] && r[j].hata) hataYaz(i, s, r[j].hata); else ciktiYaz(i, s, r[j] || { deger: null }); });
          }, function (e) {
            if (iptalHatasiMi(e)) { iptal = true; return; }
            if (etkin.length === 1) { hataYaz(etkin[0], s, e); return; }
            // The batch call failed as a whole: one bad cell must not take down its neighbours → retry row by row.
            // If the first two rows fail the same way the error is systemic (no engine etc.): the rest get the same error without being tried.
            var sira2 = 0, ardisik = 0;
            var tekTek = function () {
              if (sira2 >= etkin.length || iptal) return null;
              if (iptalMi(sinyal)) { iptal = true; return null; }
              var i = etkin[sira2++];
              if (ardisik >= 2 && sira2 - 1 === ardisik) { for (var q = sira2 - 1; q < etkin.length; q++) hataYaz(etkin[q], s, e); sira2 = etkin.length; return null; }
              return Promise.resolve().then(function () { return is.toplu([satirlar[i]], a, ort); }).then(function (r) {
                if (r[0] && r[0].hata) hataYaz(i, s, r[0].hata); else ciktiYaz(i, s, r[0] || { deger: null });
              }, function (e2) {
                if (iptalHatasiMi(e2)) { iptal = true; return; }
                if (sira2 - 1 === ardisik) ardisik++;
                hataYaz(i, s, e2);
              }).then(tekTek);
            };
            return tekTek();
          });
        } else {
          var sira = 0;
          var isci = function () {
            if (sira >= etkin.length || iptal) return null;
            if (iptalMi(sinyal)) { iptal = true; return null; }
            var i = etkin[sira++];
            ort.sira = i;
            return Promise.resolve().then(function () { return is.tek(satirlar[i], a, ort); }).then(function (v) { ciktiYaz(i, s, { deger: v }); }, function (e) {
              if (iptalHatasiMi(e)) { iptal = true; return; }
              hataYaz(i, s, e);
            }).then(function () { if (a.tur !== 'kural' && a.tur !== 'js') bildir('adim', s); }).then(isci);
          };
          if (a.tur === 'kural' || a.tur === 'js') {         // synchronous fast path
            etkin.forEach(function (i) { ort.sira = i; try { ciktiYaz(i, s, { deger: is.tek(satirlar[i], a, ort) }); } catch (e) { hataYaz(i, s, e); } });
            p = Promise.resolve();
          } else {
            var havuz = [];
            for (var w = 0; w < Math.min(es, etkin.length); w++) havuz.push(isci());
            p = Promise.all(havuz);
          }
        }
        return p.then(function () { adimOzet[s].sureMs += simdi() - tb; bildir('adim', s); });
      }

      var dilimNo = 0, dilimSayisi = Math.ceil(N / yigin);
      function dilimKaydet(d) {
        if (!depo) return Promise.resolve();
        var bas = d * yigin, son = Math.min(N, bas + yigin), rows = [];
        for (var i = bas; i < son; i++) { var r = Object.assign({}, satirlar[i]); if (!hatali[i] && adimNo[i] < S) r._adim = adimNo[i]; rows.push(r); }
        return depo.kosuKoy(kayitOn + '#' + d, rows).then(function () {
          return depo.kosuKoy(kayitOn, { ozet: ozetAnahtari, n: N, yigin: yigin, dilim: dilimSayisi, girdi: girdiOzetiAl(), zaman: Date.now(), ad: tanim.ad || null });
        }).catch(function () { /* do not break the run if the checkpoint could not be written */ });
      }
      function kayitYukle() {
        if (!depo || secenek.yeniden) return Promise.resolve();
        return depo.kosuAl(kayitOn).then(function (meta) {
          if (!meta) return;
          if (meta.ozet !== ozetAnahtari || meta.n !== N || meta.yigin !== yigin || meta.girdi !== girdiOzetiAl()) {
            if (secenek.yeniden === false) throw YZHata('devam', 'Kayıtlı çalışma ("' + secenek.kayitAnahtari + '") farklı bir hat tanımı ya da farklı girdilerle yapılmış; devam edilemez. {yeniden:true} ile baştan başlatın.');
            return;
          }
          var is2 = [];
          for (var d2 = 0; d2 < meta.dilim; d2++) is2.push(depo.kosuAl(kayitOn + '#' + d2));
          return Promise.all(is2).then(function (parcalar) {
            var liste = new Array(N);
            parcalar.forEach(function (rows, d3) { if (diziMi(rows)) rows.forEach(function (r, j) { liste[d3 * yigin + j] = r; }); });
            for (var i = 0; i < N; i++) if (!liste[i]) liste[i] = Object.assign(satirKur(girdiler[i]), { _adim: 0 });
            onceki(liste);
          });
        });
      }
      function kayitSil() {
        if (!depo || secenek.kayitSakla) return Promise.resolve();
        var is3 = [];
        for (var d4 = 0; d4 < dilimSayisi; d4++) is3.push(depo.kosuSil(kayitOn + '#' + d4));
        is3.push(depo.kosuSil(kayitOn));
        return Promise.all(is3).catch(function () { });
      }
      function dilimDongu() {
        if (dilimNo >= dilimSayisi || iptal) return Promise.resolve();
        if (iptalMi(sinyal)) { iptal = true; return Promise.resolve(); }
        var d = dilimNo++, bas = d * yigin, son = Math.min(N, bas + yigin), dilim = [], gerek = false;
        for (var i = bas; i < son; i++) { dilim.push(i); if (!hatali[i] && adimNo[i] < S) gerek = true; }
        if (!gerek) return dilimDongu();
        var s = 0;
        var adimDongu = function () {
          if (s >= S || iptal) return Promise.resolve();
          if (iptalMi(sinyal)) { iptal = true; return Promise.resolve(); }
          return adimCalistir(s++, dilim).then(adimDongu);
        };
        return adimDongu().then(function () { return dilimKaydet(d); }).then(nefes).then(dilimDongu);
      }

      // If a step's input field exists in NO row and no earlier step produces it, that is a definition error (wrong column name):
      // previously every row counted as "empty" and was skipped, and the run looked "completed" with no warning.
      function girdiDenetle() {
        if (!N || secenek.eksikGirdi === 'yoksay') return [];
        var uretilen = {}, belirsiz = false, eksik = [];
        adimlar.forEach(function (a, si) {
          var g = a.girdi;
          if (!belirsiz && metinMi(g) && g.indexOf('{') < 0 && !uretilen[g] && !uretilen[g.split('.')[0]]) {
            var var_ = false;
            for (var i = 0; i < N && !var_; i++) if (satirlar[i] && alanOku(satirlar[i], g) !== undefined) var_ = true;
            if (!var_) {
              var sut = {}; for (var j = 0; j < Math.min(N, 50); j++) Object.keys(satirlar[j] || {}).forEach(function (k) { if (k[0] !== '_') sut[k] = 1; });
              eksik.push({ adim: si, alan: g, mesaj: 'Adım ' + (si + 1) + ' (' + a.tur + '): girdi alanı "' + g + '" veride yok. Verideki sütunlar: ' + (Object.keys(sut).join(', ') || '(yok)') + '.' });
            }
          }
          if (a.cikti != null) { uretilen[a.cikti] = 1; uretilen[a.cikti.split('.')[0]] = 1; }
          if ((a.tur === 'cikar' && a.yay) || ((a.tur === 'js' || a.tur === 'kural') && a.cikti == null)) belirsiz = true;   // these steps may write fields whose names are not known in advance
        });
        return eksik;
      }

      return Promise.resolve().then(function () {
        if (secenek.devam) onceki(secenek.devam);
        return secenek.devam ? null : kayitYukle();
      }).then(function () {
        for (var i = 0; i < N; i++) if (!satirlar[i]) satirlar[i] = satirKur(girdiler[i]);
        var eksikGirdi = girdiDenetle();
        if (eksikGirdi.length && secenek.eksikGirdi !== 'uyar') throw YZHata('hat', 'Hat çalıştırılamadı:\n- ' + eksikGirdi.map(function (x) { return x.mesaj; }).join('\n- '), { hatalar: eksikGirdi.map(function (x) { return x.mesaj; }), eksikGirdi: eksikGirdi });
        var devralinan = birim;
        bildir('basla', null);
        return dilimDongu().then(function () {
          var basarili = 0, hs = 0, bekleyen = 0;
          for (var i = 0; i < N; i++) {
            if (hatali[i]) hs++;
            else if (adimNo[i] >= S) basarili++;
            else { bekleyen++; satirlar[i]._adim = adimNo[i]; }
          }
          var ozet = { ad: tanim.ad || null, toplam: N, basarili: basarili, hatali: hs, bekleyen: bekleyen, iptal: iptal, tamamlandi: !iptal && bekleyen === 0,
            sureMs: Math.round(simdi() - t0), devralinanBirim: devralinan, uyarilar: eksikGirdi.map(function (x) { return x.mesaj; }), adimlar: adimOzet.map(function (o) { o.sureMs = Math.round(o.sureMs); return o; }), onbellek: b.onbellek.durum() };
          var son = (ozet.tamamlandi ? kayitSil() : Promise.resolve());
          return son.then(function () {
            bildir(iptal ? 'iptal' : 'bitti', null);
            if (secenek.tam) return { sonuclar: satirlar, ozet: ozet };
            try { Object.defineProperty(satirlar, 'ozet', { value: ozet, enumerable: false }); } catch (e) { /* ignore */ }
            return satirlar;
          });
        });
      });
    }
    return { ad: tanim.ad || null, tanim: tanim, uyarilar: d.uyarilar, adimSayisi: S, calistir: calistir };
  };
}
