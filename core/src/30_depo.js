/* ---- 30_depo: IndexedDB model store 'yz_depo' ------------------------------------------------------------------------
 * ALL pages under file:// (whatever their folder) see the same IndexedDB → a model stored once is available to every
 * "thin" page. The record key is content addressed: name + '@' + digest (different versions of one name do not collide).
 *   kayit (record) : {anahtar, ad, boyut, ozet, parca, parcaBoyut, bicim:'blob'|'tampon', tur, zaman, surum}
 *   veri  (data)   : [anahtar, i] → Blob (or ArrayBuffer when Blobs cannot be stored)
 * The record row is written LAST; an interrupted write stays invisible. */
var DEPO_AD = 'yz_depo', DEPO_SURUM = 1, DEPO_PARCA = 32 * 1024 * 1024;
var dbSoz = null, depoDizin = {}, depoToplam = 0, depoKanal = null, depoHata = null;
function dbAc() {
  if (dbSoz) return dbSoz;
  dbSoz = new Promise(function (coz, red) {
    if (!W.indexedDB) return red(hataYap('DEPO_YOK', 'Bu tarayıcıda model deposu (IndexedDB) kullanılamıyor.'));
    var bitti = false, istek;
    var sayac = setTimeout(function () { if (!bitti) { bitti = true; red(hataYap('DEPO_YOK', 'Model deposu açılamadı (zaman aşımı). Başka bir sekme depoyu kilitliyor olabilir.')); } }, 8000);
    try { istek = W.indexedDB.open(DEPO_AD, DEPO_SURUM); } catch (e) { clearTimeout(sayac); return red(hataYap('DEPO_YOK', 'Model deposu açılamadı: ' + e.message)); }
    istek.onupgradeneeded = function () {
      var db = istek.result;
      if (!db.objectStoreNames.contains('kayit')) db.createObjectStore('kayit', { keyPath: 'anahtar' }).createIndex('ad', 'ad', { unique: false });
      if (!db.objectStoreNames.contains('veri')) db.createObjectStore('veri');
    };
    istek.onsuccess = function () {
      var db = istek.result;
      db.onversionchange = function () { db.close(); dbSoz = null; };
      db.onclose = function () { dbSoz = null; };
      if (bitti) { db.close(); return; }
      bitti = true; clearTimeout(sayac); coz(db);
    };
    istek.onerror = function () { if (!bitti) { bitti = true; clearTimeout(sayac); red(hataYap('DEPO_YOK', 'Model deposu açılamadı: ' + (istek.error && istek.error.message || 'bilinmeyen hata'))); } };
  });
  dbSoz.catch(function (e) { depoHata = e; dbSoz = null; });
  return dbSoz;
}
function isSoz(istek) { return new Promise(function (c, r) { istek.onsuccess = function () { c(istek.result); }; istek.onerror = function () { r(istek.error); }; }); }
function txBitti(tx) {
  return new Promise(function (c, r) {
    tx.oncomplete = function () { c(); };
    tx.onerror = tx.onabort = function () { r(tx.error || new Error('IndexedDB işlemi iptal oldu')); };
  });
}
function depoHataCevir(e) {
  if (e && e.kod) return e;
  var ad = e && e.name || '';
  if (ad === 'QuotaExceededError') return hataYap('DEPO_DOLU', 'Model deposunda yer kalmadı (tarayıcı kotası doldu). Kullanılmayan modelleri silin.');
  return hataYap('DEPO_HATA', 'Model deposu hatası: ' + (e && e.message || e));
}
function depoTazele() {                        // refresh the cache (used by the synchronous 'nerede' lookups)
  return dbAc().then(function (db) { return isSoz(db.transaction('kayit').objectStore('kayit').getAll()); }).then(function (l) {
    var d = {}, t = 0;
    l.forEach(function (k) { (d[k.ad] || (d[k.ad] = [])).push(k); t += k.boyut; });
    depoDizin = d; depoToplam = t; depoHata = null;
    return l;
  });
}
function depoDegisti() {
  try { if (depoKanal) depoKanal.postMessage('degisti'); } catch (e) {}
  return depoTazele().then(function () { durumDegisti(); }, function () {});
}
try {
  if (typeof BroadcastChannel === 'function') {
    depoKanal = new BroadcastChannel('yz_depo');
    depoKanal.onmessage = function () { depoDogrulanan = {}; depoTazele().then(function () { durumDegisti(); }, function () {}); };
  }
} catch (e) { depoKanal = null; }

/* Content read from the store is compared with the "yz16" digest in the record key (once per session and per record; the
 * resulting promise is shared). On a mismatch (another file:// page changed the data, or the disk is corrupt) the record is
 * deleted and DEPO_BOZUK is thrown: the store is content addressed, data whose name matches but whose content does not is
 * NEVER used. AYAR.depoDogrula:false → off, a number → only assets smaller than that many bytes (runtime scripts are always verified). */
var depoDogrulanan = {}, depoBozuk = {};
function depoDogrula(kayit, blob, sec) {
  var sinir = AYAR.depoDogrula;
  if ((sec && sec.dogrula === false) || !ozetVar || !kayit.ozet) return blob;
  if (sinir === false || (typeof sinir === 'number' && blob.size > sinir && !/^rt\//.test(kayit.ad))) return blob;
  var anahtar = kayit.anahtar;
  if (!depoDogrulanan[anahtar]) {
    depoDogrulanan[anahtar] = ozetHesapla(blob).then(function (ozet) {
      if (ozet === kayit.ozet) return true;
      var e = hataYap('DEPO_BOZUK', '“' + kayit.ad + '” model deposunda bozulmuş ya da değiştirilmiş (içerik özeti uyuşmuyor); kayıt silindi ve kullanılmadı. ' +
        'Dosyayı depoya yeniden ekleyin (tam dosyayı bu bilgisayarda bir kez açın ya da Göm sekmesinden model ekleyin).', { ad: kayit.ad });
      depoBozuk[kayit.ad] = e;
      delete depoDogrulanan[anahtar];
      yay('hata', { kaynak: 'depo', ad: kayit.ad, hata: e });
      return depo.sil(kayit.ad, { ozet: kayit.ozet }).catch(function () {}).then(function () { throw e; });
    });
    depoDogrulanan[anahtar].catch(function () {});
  }
  return depoDogrulanan[anahtar].then(function () { return blob; });
}
function kayitBul(db, ad, sec) {
  var st = db.transaction('kayit').objectStore('kayit');
  if (sec && sec.ozet) return isSoz(st.get(ad + '@' + sec.ozet));
  return isSoz(st.index('ad').getAll(ad)).then(function (l) {
    if (!l.length) return undefined;
    l.sort(function (a, b) { return b.zaman - a.zaman; });
    return l[0];                               // newest record when no digest is given
  });
}
var depo = {
  ad: DEPO_AD,
  /** Blob|File|ArrayBuffer|Uint8Array|string → record. sec: {ozet (not recomputed when known), ilerleme(doneBytes, total), tur} */
  koy: function (ad, veri, sec) {
    sec = sec || {};
    if (!ad || typeof ad !== 'string' || ad.indexOf('@') >= 0) return Promise.reject(hataYap('GECERSIZ', 'Geçersiz varlık adı: ' + ad));
    var blob, db, kayit, anahtar, n;
    try { blob = blobYap(veri, sec.tur || turBul(ad)); } catch (e) { return Promise.reject(e); }
    n = Math.max(1, Math.ceil(blob.size / DEPO_PARCA));
    return dbAc().then(function (d) { db = d; return sec.ozet || ozetHesapla(blob); }).then(function (ozet) {
      anahtar = ad + '@' + ozet;
      kayit = { anahtar: anahtar, ad: ad, boyut: blob.size, ozet: ozet, parca: n, parcaBoyut: DEPO_PARCA, bicim: 'blob', tur: blob.type || turBul(ad), zaman: Date.now(), surum: SURUM };
      return isSoz(db.transaction('kayit').objectStore('kayit').get(anahtar));
    }).then(function (eski) {
      if (eski && eski.boyut === blob.size) { if (sec.ilerleme) sec.ilerleme(blob.size, blob.size); return eski; }   // the same content is already stored
      var i = 0;
      function yaz() {
        if (i >= n) return null;
        var dilim = blob.slice(i * DEPO_PARCA, Math.min(blob.size, (i + 1) * DEPO_PARCA));
        var hazir = kayit.bicim === 'blob' ? Promise.resolve(dilim) : dilim.arrayBuffer();
        return hazir.then(function (deger) {
          var tx = db.transaction('veri', 'readwrite');
          tx.objectStore('veri').put(deger, [anahtar, i]);
          return txBitti(tx);
        }).then(function () {
          i++;
          if (sec.ilerleme) sec.ilerleme(Math.min(blob.size, i * DEPO_PARCA), blob.size);
          return yaz();
        }, function (e) {
          if (kayit.bicim === 'blob' && i === 0 && !(e && e.name === 'QuotaExceededError')) { kayit.bicim = 'tampon'; return yaz(); }   // Blobs cannot be stored → ArrayBuffer
          throw e;
        });
      }
      return yaz().then(function () {
        var tx = db.transaction('kayit', 'readwrite');
        tx.objectStore('kayit').put(kayit);
        return txBitti(tx);
      }).then(function () { delete depoBozuk[ad]; delete depoDogrulanan[anahtar]; return depoDegisti(); }).then(function () { return kayit; });
    }).catch(function (e) { throw depoHataCevir(e); });
  },
  /** Promise<Blob|null>. The content is verified against the record digest (DEPO_BOZUK on mismatch; sec.dogrula:false → skip). With sec: {ozet} only that content; otherwise the newest record of that name. */
  al: function (ad, sec) {
    var db, kayit;
    return dbAc().then(function (d) { db = d; return kayitBul(db, ad, sec); }).then(function (k) {
      if (!k) return null;
      kayit = k;
      return isSoz(db.transaction('veri').objectStore('veri').getAll(IDBKeyRange.bound([k.anahtar, 0], [k.anahtar, k.parca], false, true))).then(function (parcalar) {
        if (parcalar.length !== kayit.parca) return null;
        var blob = new Blob(parcalar, { type: kayit.tur || turBul(ad) });
        if (blob.size !== kayit.boyut) return null;
        return depoDogrula(kayit, blob, sec);
      });
    }).catch(function (e) { throw depoHataCevir(e); });
  },
  bilgi: function (ad, sec) { return dbAc().then(function (db) { return kayitBul(db, ad, sec); }).then(function (k) { return k || null; }).catch(function (e) { throw depoHataCevir(e); }); },
  /** [{anahtar, ad, boyut, ozet, parca, bicim, tur, zaman, surum}] sorted by name */
  liste: function () {
    return depoTazele().then(function (l) { return l.sort(function (a, b) { return a.ad < b.ad ? -1 : a.ad > b.ad ? 1 : b.zaman - a.zaman; }); }).catch(function (e) { throw depoHataCevir(e); });
  },
  /** Deletes every version of the name (or only sec.ozet when given) → number of records deleted */
  sil: function (ad, sec) {
    return dbAc().then(function (db) {
      return isSoz(db.transaction('kayit').objectStore('kayit').index('ad').getAll(ad)).then(function (l) {
        if (sec && sec.ozet) l = l.filter(function (k) { return k.ozet === sec.ozet; });
        if (!l.length) return 0;
        var tx = db.transaction(['kayit', 'veri'], 'readwrite');
        l.forEach(function (k) {
          tx.objectStore('kayit').delete(k.anahtar);
          tx.objectStore('veri').delete(IDBKeyRange.bound([k.anahtar, 0], [k.anahtar, Infinity]));
        });
        l.forEach(function (k) { delete depoDogrulanan[k.anahtar]; });
        return txBitti(tx).then(function () { return depoDegisti(); }).then(function () { return l.length; });
      });
    }).catch(function (e) { throw depoHataCevir(e); });
  },
  temizle: function () {
    return dbAc().then(function (db) {
      var tx = db.transaction(['kayit', 'veri'], 'readwrite');
      tx.objectStore('kayit').clear(); tx.objectStore('veri').clear();
      depoDogrulanan = {};
      return txBitti(tx);
    }).then(function () { return depoDegisti(); }).catch(function (e) { throw depoHataCevir(e); });
  },
  /** {kullanim, kota, kalici, depoBayt} — the browser's estimate for this origin */
  kota: function () {
    var s = navigator.storage;
    var t = s && s.estimate ? s.estimate().catch(function () { return {}; }) : Promise.resolve({});
    var k = s && s.persisted ? s.persisted().catch(function () { return false; }) : Promise.resolve(false);
    return Promise.all([t, k]).then(function (r) { return { kullanim: r[0].usage || 0, kota: r[0].quota || 0, kalici: !!r[1], depoBayt: depoToplam }; });
  },
  /** Asks the browser for persistent storage (so it is not evicted under quota pressure) → boolean */
  kaliciYap: function () { var s = navigator.storage; return s && s.persist ? s.persist().catch(function () { return false; }) : Promise.resolve(false); },
  ozet: ozetHesapla
};
