// ---------------------------------------------------------------------------
// 08-son: instance creation, attaching to YZ, exports
// ---------------------------------------------------------------------------
var ARAC = {
  trKucuk: trKucuk, trBuyuk: trBuyuk, trBaslik: trBaslik, trEsit: trEsit, sade: sade, kelimeler: kelimeler, adNormal: adNormal, gommeNormal: gommeNormal, akilliKucuk: akilliKucuk, ngramVektor: ngramVektor, ngramGom: ngramGom, ngramKimlik: ngramKimlik,
  jaro: jaro, jaroWinkler: jaroWinkler, levenshtein: levenshtein, levOran: levOran, belirtecKumeSkoru: belirtecKumeSkoru, adBenzerligi: adBenzerligi,
  sayiCoz: sayiCoz, sayi: sayi, sayilar: sayilar, tutar: tutar, tutarlar: tutarlar, tarih: tarih, tarihler: tarihler,
  iban: iban, ibanlar: ibanlar, ibanGecerli: ibanGecerli, tcknler: tcknler, tcknGecerli: tcknGecerli, vknler: vknler, vknGecerli: vknGecerli,
  telefonlar: telefonlar, epostalar: epostalar, kartNolar: kartNolar, luhn: luhn, maskele: maskele,
  kosinus: kosinus, paketle: paketle, enIyiK: enIyiK, hamdanListe: hamdanListe, softmax: softmax, carp: carp,
  kosulDegerlendir: kosulDegerlendir, ifadeDerle: ifadeDerle, sablonDoldur: sablonDoldur, alanOku: alanOku,
  imzaOnIsle: imzaOnIsle, imzaKareyeOturt: imzaKareyeOturt, imzaGri: imzaGri, imzaOzellik: imzaOzellik,
  islevler: ISLEVLER, wasmVar: function () { return !!wasmAl(); }, wasmKapat: wasmKapat
};

// motor: {gom(metinler,{tur}), gorselGom(gorseller), llm:{sohbet,cikar,gor}, ocr:{oku}} or a function returning that
// ayar : {depo, indexedDB, dbAdi='yz_ogrenme', onbellekBoyutu=20000, yigin=32, gommeKimligi(girdi)}
function olustur(motor, ayar) {
  var b = { ayar: Object.assign({}, ayar), _motor: motor, surum: SURUM, EMIN_DEGIL: EMIN_DEGIL };
  kurGomme(b); kurOgret(b); kurKumele(b); kurHat(b); kurImza(b);
  b.arac = ARAC;
  b.ornekHatlar = function () { return kopya(ORNEK_HATLAR); };
  b.olustur = olustur;
  return b;
}
var SPEC_ADLARI = ['benzerlik', 'esle', 'siniflandir', 'ogret', 'modeller', 'modelSil', 'modelDisaAktar', 'modelIceAktar', 'kumele', 'yonlendir', 'hat'];
var EK_ADLAR = ['gommeTuru', 'sifirVarsayilan', 'depoDurum', 'adEsle', 'icindeAra', 'adEsikleri', 'adKarar', 'tahmin', 'ornekEkle', 'sifirAtis', 'hatDogrula', 'gomMatris', 'onbellek', 'arac', 'ornekHatlar', 'olustur', 'surum', 'EMIN_DEGIL'];

// Attach to the YZ object. If the kernel is present the YZ.ekle('skills', …) hook is used.
function bagla(YZ, ayar, kuresel) {
  function yz() { return (kuresel && kuresel.YZ) || YZ; }
  function gercek(f) { return typeof f === 'function' && !f._yzBos ? f : undefined; }
  function motor() {
    var y = yz(), m = { llm: {}, ocr: {} };
    // If the "embed" role is not defined in the manifest at all (model-less kernel) the embedding engine counts as ABSENT → text skills run on the n-gram fallback.
    // If the role is defined but its file is missing the engine counts as PRESENT: the call ends with the kernel's "model missing" error (the user must load the model).
    var tanimli = true;
    try { var dr = y.durum && y.durum().roller, de = dr && dr.embed; if (de && de.durum === 'yok' && !de.id) tanimli = false; } catch (e) { /* no durum (status): treat as defined */ }
    if (gercek(y.gom) && tanimli) m.gom = function (t, o) { return y.gom(t, o); };
    var gTanimli = true;                                 // If the "imgEmbed" role is not defined at all, image embedding counts as ABSENT → YZ.imza runs on the shape feature only
    try { var dr2 = y.durum && y.durum().roller, di = dr2 && dr2.imgEmbed; if (di && di.durum === 'yok' && !di.id) gTanimli = false; } catch (e) { /* treat as defined */ }
    if (gercek(y.gorselGom) && gTanimli) m.gorselGom = function (g, o) { return y.gorselGom(g, o); };
    if (gercek(y.sohbet)) m.llm.sohbet = function (a, c) { return y.sohbet(a, c); };
    if (gercek(y.cikar)) m.llm.cikar = function (a, c, d) { return y.cikar(a, c, d); };
    if (gercek(y.gor)) m.llm.gor = function (a, c, d) { return y.gor(a, c, d); };
    if (gercek(y.oku)) m.ocr.oku = function (a, c) { return y.oku(a, c); };
    return m;
  }
  function kimlik(girdi) {
    try { var d = yz().durum(), r = d && d.roller && d.roller[girdi === 'gorsel' ? 'imgEmbed' : 'embed']; return r ? (r.id || null) : null; } catch (e) { return null; }
  }
  var b = olustur(motor, Object.assign({ gommeKimligi: kimlik }, ayar));
  // If the embedding role changes at run time (YZ.gomucu.rolAyarla) the old model's vectors must not stay in the cache.
  try { if (typeof YZ.olay === 'function') YZ.olay('manifest', function () { b.onbellek.temizle(); }); } catch (e) { /* ignore */ }
  var api = { beceri: {} };
  SPEC_ADLARI.forEach(function (ad) { api[ad] = b[ad]; });
  EK_ADLAR.forEach(function (ad) { api.beceri[ad] = b[ad]; });
  api.imza = b.imza;                                  // YZ.imza.kaydet / tani / karsilastir / …
  api.beceri.gom = b.gom; api.beceri.gorselGom = b.gorselGom; api.beceri.bagla = bagla;
  if (typeof YZ.ekle === 'function') {
    YZ.ekle('skills', api);
    if (typeof YZ.durumEkle === 'function') YZ.durumEkle('gommeOnbellegi', function () { return b.onbellek.durum(); });
  } else {
    SPEC_ADLARI.forEach(function (ad) { YZ[ad] = api[ad]; });
    YZ.imza = api.imza;
    YZ.beceri = Object.assign(YZ.beceri || {}, api.beceri);
  }
  return b;
}
function otomatikBagla(kok) {
  try {
    if (!kok.YZ) kok.YZ = {};
    bagla(kok.YZ, null, kok);
  } catch (e) { if (kok.console) kok.console.warn('YZ beceriler bağlanamadı: ' + (e && e.message)); }
}
var DISA = { olustur: olustur, bagla: bagla, otomatikBagla: otomatikBagla, arac: ARAC, ornekHatlar: function () { return kopya(ORNEK_HATLAR); }, hatDogrula: hatDogrula, surum: SURUM, EMIN_DEGIL: EMIN_DEGIL };
