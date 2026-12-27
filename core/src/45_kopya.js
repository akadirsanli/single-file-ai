/* ---- 45_kopya: in-browser payload writer (for the embedder module) — builds a new single-file HTML from this page's kernel ---- */
function b64Yaz(u) {
  if (typeof u.toBase64 === 'function') return u.toBase64();
  var c = [], D3 = 3 << 18, o, k, alt, ikili;
  for (o = 0; o < u.length; o += D3) { alt = u.subarray(o, o + D3); ikili = ''; for (k = 0; k < alt.length; k += 32768) ikili += String.fromCharCode.apply(null, alt.subarray(k, k + 32768)); c.push(btoa(ikili)); }
  return c.join('');
}
function gzipYap(u) {
  return new Response(new Blob([u]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer().then(function (b) { return new Uint8Array(b); });
}
function jsonGom(nesne) { return JSON.stringify(nesne).replace(/\x3c/g, '\\u003c'); }
var ETIKET = { ac: '\x3cscript', kapa: '\x3c/script>', yorumAc: '\x3c!--', yorumKapa: '-->' };
/** Produces the payload tags of one asset → {blob: Blob(HTML fragment), bilgi: {ad, boyut, ozet, parca, yuk, gz}} */
function etiketYaz(ad, blob, sec) {
  sec = sec || {};
  var gzIste = sec.gz === undefined ? (sikisirMi(ad) && typeof CompressionStream === 'function') : !!sec.gz;
  var n = Math.max(1, Math.ceil(blob.size / BLOK)), parcalar = [], ozetler = new Uint8Array(32 * n), yukBayt = 0, gzVar = false, i = 0;
  function adim() {
    if (i >= n) return null;
    return blob.slice(i * BLOK, Math.min(blob.size, (i + 1) * BLOK)).arrayBuffer().then(function (ab) {
      var ham = new Uint8Array(ab);
      return sha256(ham).then(function (h) {
        ozetler.set(new Uint8Array(h), 32 * i);
        return (gzIste ? gzipYap(ham) : Promise.resolve(null)).then(function (gz) {
          var kullanGz = !!gz && gz.length < ham.length * 0.95, saklanan = kullanGz ? gz : ham;
          gzVar = gzVar || kullanGz; yukBayt += saklanan.length;
          parcalar.push(new Blob(['\x3cdiv hidden data-yz="' + ad + '" data-i="' + i + '" data-n="' + saklanan.length + '" data-s="' + onaltilik(h) + '"' + (kullanGz ? ' data-gz' : '') + '>' +
            ETIKET.yorumAc, b64Yaz(saklanan), ETIKET.yorumKapa + '\x3c/div>' + ETIKET.ac + '>YZ._y()' + ETIKET.kapa + '\n']));
          i++;
          if (sec.ilerleme) sec.ilerleme(Math.min(blob.size, i * BLOK), blob.size);
          return adim();
        });
      });
    });
  }
  if (!/^[A-Za-z0-9_.\/-]+$/.test(ad)) return Promise.reject(hataYap('GECERSIZ', 'Geçersiz varlık adı: ' + ad));
  return Promise.resolve(adim()).then(function () { return sha256(ozetler); }).then(function (h) {
    return { blob: new Blob(parcalar, { type: 'text/html' }), bilgi: { ad: ad, boyut: blob.size, ozet: onaltilik(h), parca: n, yuk: yukBayt, gz: gzVar } };
  });
}
/** Builds a new HTML from the kernel in this page (module scripts + manifest) → Promise<Blob>.
 *  sec: {mod:'tam'|'ince' (full|thin), varliklar:[names] (default for full: everything embedded + in memory), ekVarliklar:{name:Blob}, manifest, yukleme,
 *        parca:true → only the fragment to append to a body (no shell; for splicing into another HTML), kabuk:{bas,son} (shell head/tail), ilerleme({biten,toplam,oran,ad})} */
function kopyaHtml(sec) {
  sec = sec || {};
  var mod = sec.mod || DIZIN.mod || 'tam', ek = sec.ekVarliklar || {};
  var adlar = sec.varliklar || (mod === 'ince' ? [] : Object.keys(G).filter(function (a) { return !G[a].hata; }).concat(Object.keys(EK)));
  Object.keys(ek).forEach(function (a) { if (adlar.indexOf(a) < 0) adlar.push(a); });
  adlar = adlar.filter(function (a, k, d) { return d.indexOf(a) === k; }).sort();
  var kabuk = sec.kabuk || DIZIN.kabuk, man = JSON.parse(JSON.stringify(sec.manifest || manifestAl()));
  if (!sec.parca && !kabuk) return Promise.reject(hataYap('KABUK_YOK', 'Bu sayfada çekirdek kabuğu yok; yalnız parça (parca:true) üretilebilir.'));
  var bloblar = {}, toplam = 0, biten = 0, etiketler = [], bilgiler = [];
  return Promise.all(adlar.map(function (a) { return (ek[a] ? Promise.resolve(blobYap(ek[a], turBul(a))) : varlikAl(a)).then(function (b) { bloblar[a] = b; toplam += b.size; }); })).then(function () {
    return adlar.reduce(function (z, a) {
      return z.then(function () {
        var once = biten;
        return etiketYaz(a, bloblar[a], { gz: G[a] && !ek[a] ? G[a].gz : undefined, ilerleme: function (b) {
          biten = once + b;
          if (sec.ilerleme) sec.ilerleme({ ad: a, biten: biten, toplam: toplam, oran: toplam ? biten / toplam : 1 });
        } });
      }).then(function (r) { etiketler.push(r.blob); bilgiler.push(r.bilgi); man.varliklar[a] = { boyut: r.bilgi.boyut, ozet: r.bilgi.ozet }; });
    }, Promise.resolve());
  }).then(function () {
    var dizin = { mod: mod, yukleme: sec.yukleme || DIZIN.yukleme || 'tam', dogrula: DIZIN.dogrula !== false, varliklar: bilgiler };
    if (kabuk) dizin.kabuk = kabuk;
    var p = [];
    if (!sec.parca) p.push(kabuk.bas);
    p.push(ETIKET.ac + ' type="application/json" data-yz-manifest>' + jsonGom(man) + ETIKET.kapa + '\n');
    p.push(ETIKET.ac + ' type="application/json" data-yz-yuk>' + jsonGom(dizin) + ETIKET.kapa + '\n');
    modulBetikleri().forEach(function (s) { p.push(ETIKET.ac + ' data-yz-modul="' + s.ad + '">' + s.kod + ETIKET.kapa + '\n'); });
    etiketler.forEach(function (b) { p.push(b); });
    p.push(ETIKET.ac + '>YZ._son()' + ETIKET.kapa + '\n');
    if (!sec.parca) p.push(kabuk.son);
    return new Blob(p, { type: 'text/html' });
  });
}
function indir(blob, dosyaAdi) {
  var a = D.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = dosyaAdi || ('YZ_Cekirdek_v' + SURUM + '.html');
  (D.body || D.documentElement).appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
}
/** The core + module scripts in the page (build.mjs: script[data-yz-modul]; embedder output: script[data-yz-cekirdek]) → [{ad, kod}] */
function modulBetikleri() {
  return Array.prototype.map.call(D.querySelectorAll('script[data-yz-modul],script[data-yz-cekirdek]'), function (s) {
    return { ad: s.getAttribute('data-yz-modul') || 'cekirdek', kod: s.textContent };
  });
}
/* Adapter for the embedder module: YZ._cekirdek = {kaynak, depo, varliklar, manifestYaz} */
var manifestYerel = null;
var gomucuBag = {
  kaynak: function () {
    var k = DIZIN.kabuk || {};
    return Promise.resolve({ kernelJs: modulBetikleri().map(function (s) { return s.kod.replace(/\s+$/, ''); }).join('\n;\n'), css: '',
      manifest: JSON.parse(JSON.stringify(manifestAl())), bas: k.bas, son: k.son, kanca: 'window.YZ&&YZ._c&&YZ._c()', sonKanca: 'window.YZ&&YZ._son&&YZ._son()' });
  },
  /** Assets held in memory (embedded + added later) → Promise<Map<name, Blob>> */
  varliklar: function () {
    var h = new Map(), adlar = Object.keys(G).filter(function (a) { return !G[a].hata; });
    return Promise.all(adlar.map(function (a) { return G[a].soz.then(function (b) { h.set(a, b); }, function () {}); })).then(function () {
      Object.keys(EK).forEach(function (a) { h.set(a, EK[a]); });
      return h;
    });
  },
  /** Replaces the manifest for this session (roles are added/removed); the page must be saved again to make it permanent. */
  manifestYaz: function (m) {
    m = JSON.parse(JSON.stringify(m)); m.roller = m.roller || {}; m.varliklar = m.varliklar || manifestAl().varliklar || {};
    var eski = manifestAl();
    MANIFEST = m; durumDegisti();
    try { manifestDegisti(eski, m); } catch (e) { gecHata(e); }
    return Promise.resolve();
  }
};
gomucuBag.depo = depo;
