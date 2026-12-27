/* ---- 50_baslat: loading bar, file request dialog, window.YZ --------------------------------------------------------- */
var yuklemeEl = null, yuklemeParca = null, yuklemeKapandi = false;
function golgeKur(css) {
  var kok = D.createElement('div');
  kok.setAttribute('data-yz-kok', '');
  kok.style.cssText = css;
  (D.body || D.documentElement).appendChild(kok);
  return { kok: kok, golge: kok.attachShadow({ mode: 'open' }) };
}
var ORTAK_CSS = ':host{all:initial}*{box-sizing:border-box;font-family:"Segoe UI",system-ui,-apple-system,Arial,sans-serif}' +
  '.k{--zemin:#f4f6f9;--kart:#fff;--yazi:#1c2733;--soluk:#5b6b7c;--vurgu:#0b5cad;--cizgi:#d5dce5;color:var(--yazi)}' +
  '@media(prefers-color-scheme:dark){.k{--zemin:#12171d;--kart:#1b232c;--yazi:#e6ebf1;--soluk:#9aa8b7;--vurgu:#5aa9f0;--cizgi:#2c3845}}';
function yuklemeKur() {
  if (AYAR.yukleme === 'yok' || yuklemeEl) return;
  var serit = AYAR.yukleme === 'serit';
  var g = golgeKur(serit ? 'position:fixed;left:0;right:0;top:0;z-index:2147483000;pointer-events:none' : 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483000');
  g.kok.setAttribute('data-yz-yukleme', '');
  g.golge.innerHTML = '\x3cstyle>' + ORTAK_CSS +
    '.k{display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:var(--zemin)}' +
    '.kart{width:min(520px,86vw);background:var(--kart);border:1px solid var(--cizgi);border-radius:10px;padding:26px 28px}' +
    '.b{font-size:18px;font-weight:600;margin:0 0 4px}.a{font-size:13px;color:var(--soluk);margin:0 0 18px}' +
    '.ray{height:8px;border-radius:4px;background:var(--cizgi);overflow:hidden}.dolgu{height:100%;width:0;background:var(--vurgu);border-radius:4px}' +
    '.y{display:flex;justify-content:space-between;font-size:12px;color:var(--soluk);margin-top:10px;gap:12px}.y span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.h{font-size:13px;color:#c0392b;margin-top:12px;white-space:pre-wrap}' +
    '.s.k{background:transparent;display:block;height:auto}.s .kart{width:100%;border:0;border-radius:0;padding:0;background:transparent}.s .b,.s .a,.s .y,.s .h{display:none}.s .ray{height:3px;border-radius:0}' +
    '\x3c/style>\x3cdiv class="k' + (serit ? ' s' : '') + '" role="progressbar" aria-valuemin="0" aria-valuemax="100">\x3cdiv class="kart">' +
    '\x3cp class="b">YZ Çekirdek\x3c/p>\x3cp class="a">Yerel yapay zekâ yükleniyor; internet bağlantısı kullanılmaz.\x3c/p>' +
    '\x3cdiv class="ray">\x3cdiv class="dolgu">\x3c/div>\x3c/div>\x3cdiv class="y">\x3cspan data-ad>Hazırlanıyor…\x3c/span>\x3cspan data-oran>\x3c/span>\x3c/div>\x3cdiv class="h" hidden>\x3c/div>\x3c/div>\x3c/div>';
  yuklemeEl = g.kok;
  yuklemeParca = { kap: g.golge.querySelector('.k'), dolgu: g.golge.querySelector('.dolgu'), ad: g.golge.querySelector('[data-ad]'), oran: g.golge.querySelector('[data-oran]'), hata: g.golge.querySelector('.h'), alt: g.golge.querySelector('.a') };
}
function yuklemeCiz(p) {                         // called straight from the hook; the parser paints between chunks
  if (!yuklemeParca || yuklemeKapandi) return;
  var yuzde = Math.round(p.oran * 100);
  yuklemeParca.dolgu.style.width = (p.oran * 100).toFixed(1) + '%';
  yuklemeParca.kap.setAttribute('aria-valuenow', yuzde);
  if (p.metin) yuklemeParca.ad.textContent = p.metin; else if (p.ad) yuklemeParca.ad.textContent = p.ad;
  yuklemeParca.oran.textContent = p.toplam ? '%' + yuzde + ' · ' + boyutYaz(p.biten) + ' / ' + boyutYaz(p.toplam) + ' (dosyadaki sıkıştırılmış boyut)' : '';
}
function yuklemeGizle() {
  yuklemeKapandi = true;
  if (yuklemeEl && yuklemeEl.parentNode) yuklemeEl.parentNode.removeChild(yuklemeEl);
  yuklemeEl = null; yuklemeParca = null;
}
function yuklemeBitir() {
  if (!yuklemeParca) return;
  var bosArayuz = !!(YZ.arayuz && YZ.arayuz.sohbetAc && YZ.arayuz.sohbetAc._yzBos);
  if (yuk.hatalar.length && AYAR.yukleme === 'tam') {
    yuklemeParca.hata.hidden = false;
    yuklemeParca.hata.textContent = 'Bazı gömülü dosyalar okunamadı:\n' + yuk.hatalar.map(function (h) { return '• ' + h.mesaj; }).join('\n');
    yuklemeParca.ad.textContent = 'Yükleme hatalarla tamamlandı';
    if (!bosArayuz) setTimeout(yuklemeGizle, 6000);
    return;
  }
  if (bosArayuz && AYAR.yukleme === 'tam') {     // bare kernel without a UI module: do not leave the page blank
    var d = YZ.durum(), acik = Object.keys(d.roller).filter(function (r) { return d.roller[r].var; });
    yuklemeParca.dolgu.style.width = '100%';
    yuklemeParca.alt.textContent = 'Yerel yapay zekâ hazır (sürüm ' + SURUM + '); internet bağlantısı kullanılmaz. Bu dosyada arayüz modülü yok, işlevler window.YZ üzerinden kullanılır.';
    yuklemeParca.ad.textContent = acik.length ? 'Açık yetenekler: ' + acik.join(', ') : 'Açık yetenek yok (model gömülü değil)';
    yuklemeParca.ad.style.whiteSpace = 'normal';
    yuklemeParca.oran.textContent = '';
    return;
  }
  yuklemeGizle();
}

/* ---- default "choose a file" dialog (the last step of asset resolution) ---- */
var dosyaSirasi = Promise.resolve(), dosyaNesil = 0, acikDosyaPencereleri = [];
/* Closes every open and queued "choose a file" dialog (when the call is cancelled): each resolves as "nothing chosen". */
function dosyaPencereleriKapat() {
  dosyaNesil++;
  acikDosyaPencereleri.splice(0).forEach(function (kapat) { try { kapat(null); } catch (e) { /* ignore */ } });
}
function dosyaSorVarsayilan(ad, bilgi) {
  var nesil = dosyaNesil;
  var soz = dosyaSirasi.then(function () { return nesil === dosyaNesil ? dosyaPenceresi(ad, bilgi || {}) : null; });
  dosyaSirasi = soz.catch(function () {});
  return soz;
}
function dosyaPenceresi(ad, bilgi) {
  return new Promise(function (coz) {
    var g = golgeKur('position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483001');
    g.kok.setAttribute('data-yz-dosya', ad);
    g.golge.innerHTML = '\x3cstyle>' + ORTAK_CSS +
      '.k{display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:rgba(10,16,24,.55)}' +
      '.kart{width:min(540px,90vw);background:var(--kart);border:1px solid var(--cizgi);border-radius:10px;padding:22px 24px}' +
      '.b{font-size:17px;font-weight:600;margin:0 0 8px}.a{font-size:13px;line-height:1.5;color:var(--soluk);margin:0 0 14px}code{font-family:Consolas,monospace;color:var(--yazi);word-break:break-all}' +
      '.d{display:flex;gap:10px;justify-content:flex-end;margin-top:16px}button{font-size:13px;padding:8px 16px;border-radius:6px;border:1px solid var(--cizgi);background:var(--kart);color:var(--yazi);cursor:pointer}' +
      'button.ana{background:var(--vurgu);border-color:var(--vurgu);color:#fff}label{font-size:13px;display:flex;gap:8px;align-items:center}.h{font-size:13px;color:#c0392b;margin-top:10px}' +
      '\x3c/style>\x3cdiv class="k" role="dialog" aria-modal="true">\x3cdiv class="kart">\x3cp class="b">Model dosyası gerekli\x3c/p>' +
      '\x3cp class="a">\x3ccode data-ad>\x3c/code> bu dosyada gömülü değil ve model deposunda bulunamadı. Lütfen dosyayı bilgisayarınızdan seçin\x3cspan data-boyut>\x3c/span>. Dosya bilgisayarınızdan dışarı çıkmaz.\x3c/p>' +
      '\x3clabel>\x3cinput type="checkbox" data-kaydet checked> Model deposuna kaydet (sonraki açılışlarda sorulmaz)\x3c/label>' +
      '\x3cinput type="file" data-dosya hidden>\x3cdiv class="h" hidden>\x3c/div>' +
      '\x3cdiv class="d">\x3cbutton type="button" data-vazgec>Vazgeç\x3c/button>\x3cbutton type="button" class="ana" data-sec>Dosya seç…\x3c/button>\x3c/div>\x3c/div>\x3c/div>';
    var q = function (s) { return g.golge.querySelector(s); }, girdi = q('[data-dosya]'), hataEl = q('.h');
    q('[data-ad]').textContent = ad;
    if (bilgi.boyut >= 0) q('[data-boyut]').textContent = ' (beklenen boyut: ' + boyutYaz(bilgi.boyut) + ')';
    function kapat(sonuc) { var k = acikDosyaPencereleri.indexOf(kapat); if (k >= 0) acikDosyaPencereleri.splice(k, 1); if (g.kok.parentNode) g.kok.parentNode.removeChild(g.kok); coz(sonuc); }
    acikDosyaPencereleri.push(kapat);
    function hataGoster(m) { hataEl.hidden = false; hataEl.textContent = m; q('[data-sec]').disabled = false; }
    q('[data-vazgec]').onclick = function () { kapat(null); };
    q('[data-sec]').onclick = function () { girdi.click(); };
    girdi.onchange = function () {
      var f = girdi.files && girdi.files[0];
      if (!f) return;
      girdi.value = '';
      if (bilgi.boyut >= 0 && f.size !== bilgi.boyut) return hataGoster('Seçilen dosya beklenen dosya değil (boyut ' + boyutYaz(f.size) + ', beklenen ' + boyutYaz(bilgi.boyut) + ').');
      q('[data-sec]').disabled = true; hataEl.hidden = false; hataEl.style.color = 'inherit'; hataEl.textContent = 'Dosya denetleniyor…';
      (bilgi.ozet ? ozetHesapla(f) : Promise.resolve('')).then(function (ozet) {
        hataEl.style.color = '';
        if (bilgi.ozet && ozet && ozet !== bilgi.ozet) return hataGoster('Seçilen dosyanın içeriği beklenen dosyayla aynı değil. Doğru model dosyasını seçin.');
        var blob = new Blob([f], { type: turBul(ad) });
        if (!q('[data-kaydet]').checked || AYAR.depo === false) return kapat(blob);
        hataEl.textContent = 'Model deposuna kaydediliyor…';
        return depo.koy(ad, blob, ozet ? { ozet: ozet } : null).then(function () { kapat(blob); }, function (e) { yay('hata', { kaynak: 'depo', ad: ad, hata: e }); kapat(blob); });
      }).catch(function (e) { hataGoster('Dosya okunamadı: ' + (e && e.message || e)); });
    };
  });
}
varlik.dosyaSor = dosyaSorVarsayilan;
varlik.dosyaVazgec = dosyaPencereleriKapat;

/* ---- status ---- */
function rolDosyalari(r) {
  var c = [];
  (function gez(x, derinlik) {
    if (typeof x === 'string') { if (/^(m|rt)\//.test(x) && c.indexOf(x) < 0) c.push(x); }
    else if (x && typeof x === 'object' && derinlik < 4) (Array.isArray(x) ? x : Object.keys(x).map(function (k) { return x[k]; })).forEach(function (y) { gez(y, derinlik + 1); });
  })(r, 0);
  return c;
}
var kotaOnbellek = { kullanim: 0, kota: 0 }, durumEkleri = {};
function kotaTazele() { return depo.kota().then(function (k) { kotaOnbellek = k; }, function () {}); }
function durum() {
  var man = manifestAl(), roller = {}, pm = W.performance && performance.memory, gomuluBayt = 0, bellekBayt = 0, yetenekler = {}, ekler = {};
  Object.keys(man.roller).concat(['llm', 'embed', 'imgEmbed', 'ocr']).forEach(function (rol) {
    if (roller[rol]) return;
    var r = man.roller[rol], mAd = ROL_MOTOR[rol] === undefined ? rol : ROL_MOTOR[rol], md = mAd ? motor.durum(mAd) : null;
    if (!r) { roller[rol] = { var: false, yuklu: false, id: null, motor: mAd, durum: 'yok', motorVar: md ? md.var : false, eksik: [], dosyalar: [], sonHata: null }; return; }
    var dosyalar = rolDosyalari(r), eksik = dosyalar.filter(function (ad) { return !varlikNerede(ad); }), motorVar = md ? md.var : true;
    roller[rol] = { var: !eksik.length && motorVar, yuklu: md ? md.yuklu : false, id: r.id || null, motor: mAd, durum: md ? md.durum : 'motorsuz', motorVar: motorVar,
      eksik: eksik, dosyalar: dosyalar, sonHata: md ? md.sonHata : null, tanim: r };
  });
  Object.keys(G).forEach(function (ad) { if (!G[ad].hata && G[ad].boyut > 0) gomuluBayt += G[ad].boyut; });
  Object.keys(EK).forEach(function (ad) { bellekBayt += EK[ad].size; });
  API_ADLARI.forEach(function (ad) { yetenekler[ad] = typeof YZ[ad] === 'function' && !YZ[ad]._yzBos; });
  Object.keys(durumEkleri).forEach(function (ad) { try { ekler[ad] = durumEkleri[ad](); } catch (e) { ekler[ad] = { hata: e.message }; } });
  return {
    surum: SURUM, manifestSurum: man.surum || null, hazir: hazirMi, mod: DIZIN.mod || 'ince',
    roller: roller, motorlar: motor.durum(), yetenekler: yetenekler, moduller: Object.keys(moduller),
    cihaz: { cekirdek: navigator.hardwareConcurrency || 1, bellekGB: navigator.deviceMemory || null, webgpu: 'gpu' in navigator,
      jspi: typeof WebAssembly === 'object' && typeof WebAssembly.Suspending === 'function', izole: !!W.crossOriginIsolated, isParcacigi: W.crossOriginIsolated ? (navigator.hardwareConcurrency || 1) : 1,
      yerliBase64: yerliB64, gzip: typeof DecompressionStream === 'function', dosyaProtokolu: location.protocol === 'file:', depo: !depoHata && !!W.indexedDB && AYAR.depo !== false },
    bellek: { jsYigin: pm ? pm.usedJSHeapSize : null, jsYiginSinir: pm ? pm.jsHeapSizeLimit : null, gomuluBayt: gomuluBayt, bellekBayt: bellekBayt,
      depoBayt: depoToplam, kota: kotaOnbellek.kota, kullanim: kotaOnbellek.kullanim },
    yuk: { toplam: yuk.toplam, biten: yuk.biten, bitti: yuk.bitti, sureMs: yuk.sure, cozMs: yuk.cozSure, hatalar: yuk.hatalar.slice() },
    ekler: ekler
  };
}

/* ---- window.YZ: registration hooks + "not there yet" placeholders for the SPEC API ---- */
var API_ADLARI = ['gom', 'benzerlik', 'esle', 'siniflandir', 'ogret', 'modeller', 'modelSil', 'modelDisaAktar', 'modelIceAktar', 'kumele', 'yonlendir', 'sohbet', 'cikar', 'oku', 'gor', 'gorselGom', 'hat'];
var KORUMALI = { surum: 1, hazir: 1, durum: 1, olay: 1, yay: 1, ekle: 1, durumEkle: 1, varlik: 1, depo: 1, motor: 1, yuk: 1, yukleme: 1, manifest: 1, moduller: 1, ayar: 1, _y: 1, _c: 1, _son: 1, _cekirdek: 1 };
var moduller = {}, hazirMi = false, hazirCoz, sonCagrildi = false;
function bosIslev(ad) {
  var f = function () { return Promise.reject(hataYap('YETENEK_YOK', 'Bu yetenek bu dosyada yok: YZ.' + ad + ' (ilgili modül yüklenmemiş).', { yetenek: ad })); };
  f._yzBos = true;
  return f;
}
function duzNesne(x) { return !!x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype; }
function ekle(modulAd, api) {
  if (typeof modulAd !== 'string') { api = modulAd; modulAd = 'adsiz'; }
  if (typeof api === 'function') api = api(YZ);
  var kayit = moduller[modulAd] || (moduller[modulAd] = []);
  if (api && typeof api === 'object') Object.keys(api).forEach(function (k) {
    if (KORUMALI[k]) { if (api[k] !== YZ[k] && W.console) console.warn('YZ.ekle: “' + k + '” çekirdeğe ait, değiştirilmedi (modül: ' + modulAd + ').'); return; }
    if (duzNesne(YZ[k]) && duzNesne(api[k])) Object.keys(api[k]).forEach(function (a) { YZ[k][a] = api[k][a]; }); else YZ[k] = api[k];
    if (kayit.indexOf(k) < 0) kayit.push(k);
  });
  durumDegisti();
  return YZ;
}
var YZ = {
  _cekirdek: gomucuBag,
  surum: SURUM,
  hazir: new Promise(function (c) { hazirCoz = c; }),
  durum: durum,
  olay: olay,
  yay: yay,
  /** Module registration: YZ.ekle('skills', {gom, benzerlik, …})  or  YZ.ekle('ui', function (YZ) { return {arayuz:{…}}; }) */
  ekle: ekle,
  /** Extra information shown under YZ.durum().ekler[ad] (e.g. the size of the embedding cache) */
  durumEkle: function (ad, fn) { durumEkleri[ad] = fn; return YZ; },
  manifest: manifestAl,
  varlik: varlik,
  depo: depo,
  motor: motor,
  yuk: { mod: DIZIN.mod || 'ince', BLOK: BLOK, etiketYaz: etiketYaz, kopyaHtml: kopyaHtml, indir: indir, dizin: function () { return JSON.parse(JSON.stringify(DIZIN)); } },
  yukleme: { gizle: yuklemeGizle, ciz: function (oran, metin) { yuklemeCiz({ oran: oran, metin: metin, toplam: 0, biten: 0 }); } },
  moduller: moduller,
  ayar: AYAR,
  arayuz: { sohbetAc: bosIslev('arayuz.sohbetAc'), kapat: bosIslev('arayuz.kapat') },
  /** Start / shut down a role's engine ahead of time (a convenience outside the SPEC) */
  yukle: function (rol) { var m = ROL_MOTOR[rol] === undefined ? rol : ROL_MOTOR[rol]; return m ? motor.baslat(m) : Promise.resolve(null); },
  bosalt: function (rol) { var m = rol ? (ROL_MOTOR[rol] === undefined ? rol : ROL_MOTOR[rol]) : null; motor.bosalt(m || undefined); return Promise.resolve(); },
  _y: kanca,
  _c: kanca,
  _son: son
};
API_ADLARI.forEach(function (ad) { YZ[ad] = bosIslev(ad); });
if (onceki && onceki !== YZ) { var _o = {}; Object.keys(onceki).forEach(function (k) { if (k !== 'ayar') _o[k] = onceki[k]; }); ekle('onceki', _o); }
try {
  Object.defineProperty(W, 'YZ', { configurable: true, enumerable: true, get: function () { return YZ; },
    set: function (v) { if (v && v !== YZ && typeof v === 'object') ekle('atama', v); } });   // a module that writes "window.YZ = {…}" does not overwrite the kernel: it is merged
} catch (e) { W.YZ = YZ; }

function zamanli(soz, ms) { return Promise.race([soz, new Promise(function (c) { setTimeout(c, ms); })]); }
function son() {
  var ben = D.currentScript;
  if (ben && ben.parentNode && !ben.hasAttribute('data-yz-modul') && !ben.hasAttribute('data-yz-cekirdek') && /^\s*(window\.YZ&&YZ\._son&&)?YZ\._son\(\);?\s*$/.test(ben.textContent)) ben.parentNode.removeChild(ben);
  if (sonCagrildi) return;
  sonCagrildi = true;
  gomuluBitir().then(function () {
    manifestOku();
    if (AYAR.depo === false) return null;
    return zamanli(depoTazele().then(kotaTazele).catch(function () {}), 3000);
  }).then(function () {
    istemciBagla();
    hazirMi = true;
    yay('ilerleme', { kaynak: 'yuk', asama: 'hazir', ad: null, biten: yuk.biten, toplam: yuk.toplam, oran: 1 });
    hazirCoz(YZ);
    durumDegisti();
    setTimeout(yuklemeBitir, 0);                 // give modules a chance to build their UI inside hazir.then()
  });
}
yuklemeKur();
if (yuk.toplam) yuklemeCiz({ oran: 0, biten: 0, toplam: yuk.toplam, metin: 'Gömülü modeller okunuyor…' });
if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', son); else setTimeout(son, 0);
