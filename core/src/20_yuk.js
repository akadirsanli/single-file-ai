/* ---- 20_yuk: embedded payload decoder + asset resolution -----------------------------------------------------------
 * Chunk format (written by build.mjs and by the in-browser copier):
 *   [div hidden data-yz="NAME" data-i="K" data-n="STORED_BYTES" data-s="RAW_BLOCK_SHA256" (data-gz)][!--BASE64--][/div][script]YZ._y()[/script]
 * The hook runs while the HTML parser is still reading the rest of the file: it decodes the chunk, empties the node's
 * text and removes the node, gunzips (if needed), verifies the SHA-256 and moves the bytes into a Blob at once (they are
 * not kept on the JS heap). */
var yerliB64 = typeof Uint8Array.fromBase64 === 'function';
var T64 = null;
function tabloCoz(s) {                       // fallback decoder: standard base64, no whitespace, '=' padded
  var L = s.length, k;
  if (!L) return new Uint8Array(0);
  if (!T64) { T64 = new Uint8Array(256); var A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; for (k = 0; k < 64; k++) T64[A.charCodeAt(k)] = k; }
  var n = L / 4 * 3 - (s.charCodeAt(L - 1) === 61 ? (s.charCodeAt(L - 2) === 61 ? 2 : 1) : 0);
  var out = new Uint8Array(n), tam = n - (n % 3), i = 0, j = 0, v;
  for (; j < tam; i += 4, j += 3) {
    v = T64[s.charCodeAt(i)] << 18 | T64[s.charCodeAt(i + 1)] << 12 | T64[s.charCodeAt(i + 2)] << 6 | T64[s.charCodeAt(i + 3)];
    out[j] = v >> 16; out[j + 1] = (v >> 8) & 255; out[j + 2] = v & 255;
  }
  if (n - tam === 1) { v = T64[s.charCodeAt(i)] << 18 | T64[s.charCodeAt(i + 1)] << 12; out[j] = v >> 16; }
  else if (n - tam === 2) { v = T64[s.charCodeAt(i)] << 18 | T64[s.charCodeAt(i + 1)] << 12 | T64[s.charCodeAt(i + 2)] << 6; out[j] = v >> 16; out[j + 1] = (v >> 8) & 255; }
  return out;
}
function b64Coz(s) {
  if (s.length % 4) throw hataYap('YUK_BOZUK', 'Yük parçası bozuk (uzunluk 4\'ün katı değil).');
  return yerliB64 ? Uint8Array.fromBase64(s) : tabloCoz(s);
}
function gzipAc(u) {
  if (typeof DecompressionStream !== 'function') return Promise.reject(hataYap('GZIP_YOK', 'Bu tarayıcı sıkıştırılmış yükü açamıyor (DecompressionStream yok). Güncel Chrome ya da Edge kullanın.'));
  return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().then(function (b) { return new Uint8Array(b); });
}

var G = {};                 // embedded assets: name → record
var EK = {};                // assets added at run time (in memory): name → Blob
var yuk = { toplam: 0, biten: 0, bitti: false, cozSure: 0, hatalar: [], basla: performance.now(), sure: null };
function gKayit(ad, bilgi) {
  var v = G[ad];
  if (!v) {
    v = G[ad] = { ad: ad, boyut: -1, ozet: '', parca: 0, yuk: 0, gz: false, parcalar: [], gelen: 0, biten: 0, bitenBayt: 0, blob: null, hata: null };
    v.soz = new Promise(function (c, r) { v.coz = c; v.red = r; });
    v.soz.catch(function () {});
  }
  if (bilgi) { v.boyut = bilgi.boyut; v.ozet = bilgi.ozet || ''; v.parca = bilgi.parca; v.yuk = bilgi.yuk || bilgi.boyut; v.gz = !!bilgi.gz; }
  return v;
}
(DIZIN.varliklar || []).forEach(function (b) { gKayit(b.ad, b); yuk.toplam += b.yuk || b.boyut; });

function yukIlerleme(v, asama) {
  var p = { kaynak: 'yuk', asama: asama, ad: v ? v.ad : null, biten: yuk.biten, toplam: yuk.toplam, oran: yuk.toplam ? Math.min(1, yuk.biten / yuk.toplam) : 1 };
  yuklemeCiz(p);
  yay('ilerleme', p);
}
function gBasarisiz(v, e) {
  if (v.hata) return;
  v.hata = e; v.parcalar = []; v.red(e);
  yuk.hatalar.push({ ad: v.ad, mesaj: e.message });
  yay('hata', { kaynak: 'yuk', ad: v.ad, hata: e });
  yukIlerleme(v, 'hata');
}
function gTamamMi(v) {
  if (v.hata || v.blob || v.bitiyor || !v.parca || v.biten < v.parca) return;
  if (v.boyut >= 0 && v.bitenBayt !== v.boyut) return gBasarisiz(v, hataYap('YUK_BOZUK', '“' + v.ad + '” eksik çözüldü: ' + v.bitenBayt + ' / ' + v.boyut + ' bayt.'));
  var bitir = function () {
    v.blob = new Blob(v.parcalar, { type: turBul(v.ad) });
    v.parcalar = [];
    v.coz(v.blob);
    yukIlerleme(v, 'varlik');
  };
  // An asset without an index (embedder format, data-bp) carries no digest: if the chunk SHA-256s belong to raw 16 MiB blocks, the "yz16" digest
  // is built from them (the same value the builder produces) → an asset in a copied/embedded file enters the store under the same key and liste() shows the digest.
  var tamBlok = v.sha && v.sha.length === v.parca && v.sha.every(function (h, k) { return /^[0-9a-f]{64}$/.test(h || '') && (k === v.parca - 1 || v.hamBoy[k] === BLOK); });
  if (v.ozet || !tamBlok || !ozetVar) return bitir();
  var hepsi = new Uint8Array(32 * v.parca);
  v.sha.forEach(function (h, k) { for (var j = 0; j < 32; j++) hepsi[k * 32 + j] = parseInt(h.substr(j * 2, 2), 16); });
  v.bitiyor = true;
  sha256(hepsi).then(function (h) { v.ozet = onaltilik(h); }).catch(function () {}).then(bitir);
}
function parcaIsle(el) {
  var eski = !el.hasAttribute('data-yz');       // legacy attribute names (the embedder writes these): data-bp / data-len / data-sha256 / data-total / data-chunks
  var ad = el.getAttribute(eski ? 'data-bp' : 'data-yz'), i = +el.getAttribute('data-i'), n = +el.getAttribute(eski ? 'data-len' : 'data-n'),
    s = el.getAttribute(eski ? 'data-sha256' : 'data-s'), gz = el.hasAttribute('data-gz');
  var v = gKayit(ad), c = el.firstChild, u = null, t0 = performance.now();
  if (v.boyut < 0 && el.hasAttribute('data-total')) {   // page without an index: the first chunk carries the totals
    v.boyut = +el.getAttribute('data-total'); v.parca = +el.getAttribute('data-chunks') || 1; v.yuk = v.boyut; yuk.toplam += v.boyut;
  }
  while (c && c.nodeType !== 8 && c.nodeType !== 3) c = c.nextSibling;
  try { if (!v.hata) { u = b64Coz(c ? c.data : ''); if (u.length !== n) throw hataYap('YUK_BOZUK', '“' + ad + '” parça ' + i + ': ' + u.length + ' bayt çözüldü, ' + n + ' bekleniyordu.'); } }
  catch (e) {                                   // the browser's raw base64 error never reaches the user; the asset name is always included
    u = null;
    gBasarisiz(v, e && e.kod && e.message.indexOf(ad) >= 0 ? e : hataYap('YUK_BOZUK', '“' + ad + '” parça ' + i + ' çözülemedi: gömülü veri bozuk (' +
      (e && e.kod ? 'uzunluk 4\'ün katı değil' : 'geçersiz base64 karakteri') + '). Dosya bozulmuş ya da yarım kopyalanmış olabilir.', { ayrinti: e && e.message }));
  }
  if (c) c.data = '';                           // release the base64 text right away (do not wait for GC)
  if (el.parentNode) el.parentNode.removeChild(el);
  yuk.cozSure += performance.now() - t0;
  yuk.biten += n; v.gelen++;
  yukIlerleme(v, 'coz');
  if (!u) return;
  (gz ? gzipAc(u) : Promise.resolve(u)).then(function (ham) {
    if (!AYAR.dogrula || !ozetVar || !s) return ham;
    return sha256(ham).then(function (h) {
      if (onaltilik(h) !== s) throw hataYap('YUK_BOZUK', '“' + ad + '” parça ' + i + ': SHA-256 uyuşmuyor (dosya bozuk ya da yarım inmiş).');
      return ham;
    });
  }).then(function (ham) {
    if (v.hata) return;
    v.parcalar[i] = new Blob([ham]);
    if (eski && s) { (v.sha || (v.sha = []))[i] = s; (v.hamBoy || (v.hamBoy = []))[i] = ham.length; }
    v.bitenBayt += ham.length; v.biten++;
    gTamamMi(v);
  }).catch(function (e) { gBasarisiz(v, e && e.kod ? e : hataYap('YUK_BOZUK', '“' + ad + '” parça ' + i + ' açılamadı: sıkıştırılmış veri bozuk. Dosya bozulmuş ya da yarım kopyalanmış olabilir.', { ayrinti: e && e.message || String(e) })); });
}
function kanca() {
  var ben = D.currentScript, el = ben && ben.previousElementSibling;
  if (ben && ben.parentNode) ben.parentNode.removeChild(ben);
  if (el && (el.hasAttribute('data-yz') || el.hasAttribute('data-bp'))) parcaIsle(el);
}
function gomuluBitir() {                       // after the last tag: flag incomplete assets, wait for all of them to settle
  var sozler = [];
  Object.keys(G).forEach(function (ad) {
    var v = G[ad];
    if (!v.hata && !v.blob && v.gelen < (v.parca || 1)) gBasarisiz(v, hataYap('YUK_BOZUK', '“' + ad + '” eksik: ' + v.gelen + ' / ' + (v.parca || '?') + ' parça (dosya yarım kalmış olabilir).'));
    sozler.push(v.soz.catch(function () {}));
  });
  return Promise.all(sozler).then(function () { yuk.bitti = true; yuk.sure = performance.now() - yuk.basla; });
}

/* ---- asset resolution: (1) embedded → (2) added in memory → (3) model store → (4) file picked by the user ---- */
function beklenen(ad) {
  var m = manifestAl().varliklar[ad], v = G[ad];
  if (m) return m;
  return v && v.boyut >= 0 ? { boyut: v.boyut, ozet: v.ozet } : null;
}
function varlikAl(ad, sec) {
  sec = sec || {};
  var v = G[ad];
  if (v && !v.hata) return v.soz.then(null, function () { return gomuluDegil(ad, sec); });
  return gomuluDegil(ad, sec);
}
function gomuluDegil(ad, sec) {
  if (EK[ad]) return Promise.resolve(EK[ad]);
  var b = beklenen(ad);
  var depoHatasi = null;
  var d = AYAR.depo === false || sec.depo === false ? Promise.resolve(null) : depo.al(ad, b && b.ozet ? { ozet: b.ozet } : null).catch(function (e) { if (e && e.kod === 'DEPO_BOZUK') depoHatasi = e; return null; });
  return d.then(function (blob) {
    if (blob) return blob;
    if (sec.iptal && sec.iptal()) throw iptalHatasi();
    var sor = sec.sor === undefined ? false : sec.sor;
    if (sor && AYAR.dosyaSor !== false && typeof varlik.dosyaSor === 'function') {
      return Promise.resolve(varlik.dosyaSor(ad, b || {})).then(function (secilen) {
        if (!secilen) throw hataYap('VARLIK_YOK', '“' + ad + '” gerekli ama dosya seçilmedi.', { ad: ad });
        EK[ad] = blobYap(secilen, turBul(ad)); durumDegisti();
        return EK[ad];
      });
    }
    if (depoHatasi) throw depoHatasi;
    if (G[ad] && G[ad].hata) throw hataYap('YUK_BOZUK', '“' + ad + '” bu dosyada gömülü ama bozuk (' + G[ad].hata.message + ') ve model deposunda sağlam bir kopyası yok. Dosyanın sağlam bir kopyasını kullanın.', { ad: ad });
    if (depoBozuk[ad]) throw depoBozuk[ad];
    throw hataYap('VARLIK_YOK', '“' + ad + '” bu dosyada gömülü değil ve model deposunda bulunamadı.', { ad: ad });
  });
}
function varlikNerede(ad) {
  var v = G[ad];
  if (v && !v.hata) return 'gomulu';
  if (EK[ad]) return 'bellek';
  var b = beklenen(ad), l = depoDizin[ad];
  if (l) for (var k = 0; k < l.length; k++) if (!b || !b.ozet || l[k].ozet === b.ozet) return 'depo';
  return null;
}
var varlik = {
  /** Promise<Blob>. sec: {sor (default false): ask the user for the file when it cannot be found, depo (default true): look in the store} */
  al: varlikAl,
  /** 'gomulu' (embedded) | 'bellek' (memory) | 'depo' (store) | null — synchronous (store info is refreshed at startup and on every store change) */
  nerede: varlikNerede,
  var: function (ad) { return !!varlikNerede(ad); },
  metin: function (ad, sec) { return varlikAl(ad, sec).then(function (b) { return b.text(); }); },
  json: function (ad, sec) { return varlikAl(ad, sec).then(function (b) { return b.text(); }).then(JSON.parse); },
  bayt: function (ad, sec) { return varlikAl(ad, sec).then(function (b) { return b.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); }); },
  /** Add/replace an asset in memory (does not write to the store). */
  ekle: function (ad, veri) { EK[ad] = blobYap(veri, turBul(ad)); durumDegisti(); return EK[ad]; },
  cikar: function (ad) { delete EK[ad]; durumDegisti(); },
  /** [{ad, boyut, ozet, kaynak}] — embedded + in memory + named in the manifest (kaynak null = missing) */
  liste: function () {
    var gorulen = {}, cikti = [];
    function ekle(ad, boyut, ozet) { if (gorulen[ad]) return; gorulen[ad] = 1; cikti.push({ ad: ad, boyut: boyut, ozet: ozet || '', kaynak: varlikNerede(ad) }); }
    Object.keys(G).forEach(function (ad) { ekle(ad, G[ad].boyut, G[ad].ozet); });
    Object.keys(EK).forEach(function (ad) { ekle(ad, EK[ad].size, ''); });
    var mv = manifestAl().varliklar;
    Object.keys(mv).forEach(function (ad) { ekle(ad, mv[ad].boyut, mv[ad].ozet); });
    return cikti.sort(function (a, b) { return a.ad < b.ad ? -1 : a.ad > b.ad ? 1 : 0; });
  },
  /** Copies embedded/in-memory assets into the store (thin pages read from there). All of them when adlar is omitted. */
  depoyaAktar: function (adlar, sec) {
    sec = sec || {};
    var l = (adlar || Object.keys(G).concat(Object.keys(EK))).filter(function (ad, k, d) { return d.indexOf(ad) === k; });
    var toplam = 0, biten = 0, sonuc = [];
    l.forEach(function (ad) { var b = G[ad] ? G[ad].boyut : EK[ad] ? EK[ad].size : 0; toplam += Math.max(0, b); });
    return l.reduce(function (zincir, ad) {
      return zincir.then(function () { return varlikAl(ad, { depo: false }); }).then(function (blob) {
        var once = biten;
        return depo.koy(ad, blob, { ozet: G[ad] && !G[ad].hata ? G[ad].ozet : undefined, ilerleme: function (b) {
          biten = once + b;
          var p = { kaynak: 'depo', ad: ad, biten: biten, toplam: toplam, oran: toplam ? biten / toplam : 1 };
          if (sec.ilerleme) sec.ilerleme(p); yay('ilerleme', p);
        } }).then(function (k) { biten = once + blob.size; sonuc.push(k); });
      });
    }, Promise.resolve()).then(function () { return sonuc; });
  },
  dosyaSor: null     // 50_baslat assigns the default dialog; the UI module may replace it with its own function: (ad, {boyut, ozet}) → Promise<Blob|null>
};
