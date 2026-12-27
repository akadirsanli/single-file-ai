/* YZ Çekirdek: enc engine client (main-thread side): worker POOL + LRU embedding cache.
 * ES module; creates no globals. The kernel builder bundles it, or puts dist/client.iife.js inside its own closure.
 *
 *   const enc = encIstemci({ workerKod, varliklar, varlikAl, roller, ayar });   // opens its own workers (pool)
 *   const enc = encIstemci({ gonder, varlikAl, roller, ayar });                 // uses the engine manager's SINGLE channel (no pool)
 *   const enc = encIstemci({ gonder, workerKod, varliklar, varlikAl, roller }); // MIXED: the first worker is the engine manager's (gonder); for large
 *                                                                               //        batch jobs the client opens extra workers itself (this is how the kernel wires it)
 *   await enc.gom(['…'], { tur: 'sorgu' })            → Float32Array[]  (L2-normalised)
 *   await enc.gorselGom([blob])                       → Float32Array[]
 *   await enc.calistir('rolAdi', { x: {veri, boyut, tip} }) → { ciktilar: {ad: {veri, boyut, tip}} }
 *
 * kur:
 *   workerKod : Blob | string | () => Promise<Blob|string>      contents of 'rt/enc/worker.js'
 *   varliklar : {ad: Blob} | () => Promise<{ad: Blob}>          assets that go to 'baslat' (at least 'rt/enc/ort.wasm'; not needed for static)
 *   varlikAl  : (ad) => Promise<Blob>                           the model files of a role are requested from here on first use (optional)
 *   roller    : manifest.roller ({embed, imgEmbed, …})          foreign roles such as llm/ocr are ignored
 *   gonder    : (op, args, {transfer, ilerleme, sinyal}) => Promise<veri>     external channel that speaks the worker protocol
 *   ayar      : { havuz: N (default min(4, cores-1)), havuzEsik: 64, parca: 32, onbellek: true, onbellekMB: 64,
 *                 bosKapatMs: 60000, bellekMB: 1536 (estimated memory budget of the pool), cihaz: 'wasm'|'oto', yigin: 16 }
 */

/** Text digest: two independent 53-bit hashes + length (cache key). Not cryptographic. */
export function metinOzeti(s) {
  var h1 = 0xdeadbeef, h2 = 0x41c6ce57, h3 = 0x9e3779b9, h4 = 0x7f4a7c15, i, c;
  for (i = 0; i < s.length; i++) {
    c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
    h3 = Math.imul(h3 ^ c, 0x85ebca6b); h4 = Math.imul(h4 ^ c, 0xc2b2ae35);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  h3 = Math.imul(h3 ^ (h3 >>> 15), 0x2c1b3c6d) ^ Math.imul(h4 ^ (h4 >>> 13), 0x297a2d39);
  h4 = Math.imul(h4 ^ (h4 >>> 15), 0x2c1b3c6d) ^ Math.imul(h3 ^ (h3 >>> 13), 0x297a2d39);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + '.' + (4294967296 * (2097151 & h4) + (h3 >>> 0)).toString(36) + '.' + s.length.toString(36);
}

/** Byte-bounded LRU (Map insertion order = usage order). Values are Float32Array. */
export function lruOlustur(azamiBayt) {
  var m = new Map(), bayt = 0, isabet = 0, iska = 0;
  return {
    al: function (k) {
      var v = m.get(k);
      if (v === undefined) { iska++; return undefined; }
      m.delete(k); m.set(k, v); isabet++;
      return v;
    },
    koy: function (k, v) {
      var eski = m.get(k), ilk;
      if (eski !== undefined) { bayt -= eski.byteLength; m.delete(k); }
      if (v.byteLength > azamiBayt) return;
      m.set(k, v); bayt += v.byteLength;
      while (bayt > azamiBayt) { ilk = m.keys().next().value; bayt -= m.get(ilk).byteLength; m.delete(ilk); }
    },
    temizle: function () { m.clear(); bayt = 0; },
    durum: function () { return { adet: m.size, bayt: bayt, azamiBayt: azamiBayt, isabet: isabet, iska: iska }; }
  };
}

export function encIstemci(kur) {
  kur = kur || {};
  var ayar = kur.ayar || {};
  var roller = Object.assign({}, kur.roller || {});
  var rolSurum = {};                                   // role -> number (incremented by yukle(rol, tanim); the workers reload)
  var rolBilgi = {};                                   // role -> the worker's 'yukle' reply
  var disGonder = typeof kur.gonder === 'function' ? kur.gonder : null;
  var cekirdek = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
  var kendiHavuz = !disGonder || !!kur.workerKod;      // mixed mode: gonder + workerKod → the first worker is the external channel, the extras are our own workers
  // Pool / memory settings, in order of precedence: ayarla() (run time) > the page's YZ.ayar.enc > manifest.ayar.enc > kur.ayar > default.
  //   manifest:  { "ayar": { "enc": { "bellekMB": 1200, "havuz": 2, "havuzEsik": 64 } } }      page:  YZ.ayar = { enc: { bellekMB: 800 } }
  //   run time (UI):  YZ.istemciler.enc.ornek.ayarla({ bellekMB: 2400 })  → durum().havuz
  var dmGB = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 0;           // Chrome: 0.25..8 (8 = "8 GB or more")
  function ayarOku(ad) {
    var kat = [kur.YZ && kur.YZ.ayar && kur.YZ.ayar.enc, kur.manifest && kur.manifest.ayar && kur.manifest.ayar.enc, ayar];
    for (var i = 0; i < kat.length; i++) if (kat[i] && typeof kat[i][ad] === 'number' && isFinite(kat[i][ad]) && kat[i][ad] >= 0) return kat[i][ad];
    return null;
  }
  // Default worker cap: cores − 1, at most 3 (measured, see the README: a 4th worker gains nothing on 4 cores and starves the UI).
  function varsayilanHavuz() { var h = Math.min(3, cekirdek - 1); if (dmGB && dmGB <= 4) h = Math.min(h, 2); return Math.max(1, h); }
  // Default memory budget (sum over the enc workers): 1280 MB, so that an 8 GB machine stays safe together with the LLM (0.5–1.3 GB) + OCR + the browser itself;
  // deviceMemory ≤ 4 → 700 MB (a single e5-small worker). e5-small q8 holds ≈ 0.5–0.6 GB per worker → 2 workers with the default.
  function varsayilanBellek() { return dmGB && dmGB <= 4 ? 700 : 1280; }
  var azamiHavuz = 1, BELLEK_MB = 0, HAVUZ_ESIK = 64;
  function ayarHesapla() {
    var h = ayarOku('havuz'), b = ayarOku('bellekMB'), e = ayarOku('havuzEsik');
    azamiHavuz = !kendiHavuz ? 1 : Math.max(1, Math.floor(h != null && h >= 1 ? h : varsayilanHavuz()));
    BELLEK_MB = b != null && b > 0 ? b : varsayilanBellek();
    HAVUZ_ESIK = e != null ? e : 64;                    // below this many texts a single worker is enough
  }
  ayarHesapla();
  var PARCA = ayar.parca || 32;
  var BOS_KAPAT = ayar.bosKapatMs != null ? ayar.bosKapatMs : 60000;
  var rolAzami = {}, rolBoyutSoz = {}, rolBayt = {};
  var onbellek = ayar.onbellek === false ? null : lruOlustur((ayar.onbellekMB != null ? ayar.onbellekMB : 64) * 1048576);
  var isciler = [], kuyruk = [], sayac = 0, aciliyor = 0, kapali = false, nesil = 0, bosSayac = null, acmaHatasi = null;
  var varlikSozleri = new Map(), baslatVarlik = null, workerKodSozu = null;
  var olcum = { is: 0, yenidenDeneme: 0, acilan: 0, cokme: 0 };

  function hataYap(v, vars) {
    if (v instanceof Error) return v;
    var e = new Error((v && v.mesaj) || vars || 'Gömme motoru hatası');
    e.kod = (v && v.kod) || 'ENC_HATA';
    if (v && v.ayrinti != null) e.ayrinti = v.ayrinti;
    if (v && v.yigin) e.workerYigin = v.yigin;
    if (e.kod === 'IPTAL') e.name = 'AbortError';
    return e;
  }
  function iptalHatasi() { return hataYap({ kod: 'IPTAL', mesaj: 'İşlem iptal edildi.' }); }

  // ---- worker ------------------------------------------------------------------------------------------
  function kodAl() {
    if (!workerKodSozu) {
      workerKodSozu = Promise.resolve(typeof kur.workerKod === 'function' ? kur.workerKod() : kur.workerKod).then(function (k) {
        if (!k) throw hataYap({ kod: 'MOTOR_YOK', mesaj: 'Gömme motoru bu dosyada yok (rt/enc/worker.js gömülü değil).' });
        return k instanceof Blob && k.type === 'text/javascript' ? k : new Blob([k], { type: 'text/javascript' });
      });
      workerKodSozu.catch(function () { workerKodSozu = null; });
    }
    return workerKodSozu;
  }
  function baslatVarlikAl() {
    if (!baslatVarlik) {
      baslatVarlik = Promise.resolve(typeof kur.varliklar === 'function' ? kur.varliklar() : kur.varliklar).then(function (v) { return v || {}; });
      baslatVarlik.catch(function () { baslatVarlik = null; });
    }
    return baslatVarlik;
  }
  function isciGonder(isci, op, args, sec) {
    sec = sec || {};
    if (isci.dis) return Promise.resolve(disGonder(op, args, sec)).catch(function (e) { throw e instanceof Error ? e : hataYap(e); });
    var id = 'e' + isci.no + '_' + (++sayac);
    return new Promise(function (coz, red) {
      if (!isci.w) return red(hataYap({ kod: 'MOTOR_KAPANDI', mesaj: 'Gömme motoru kapatıldı.' }));
      var b = { coz: coz, red: red, ilerleme: sec.ilerleme, sinyal: sec.sinyal, dinle: null };
      isci.bekleyen.set(id, b);
      if (sec.sinyal) {
        b.dinle = function () { try { isci.w && isci.w.postMessage({ id: id + 'i', op: 'iptal', args: { hedefId: id } }); } catch (e) { /* ignore */ } };
        if (sec.sinyal.aborted) b.dinle(); else sec.sinyal.addEventListener('abort', b.dinle, { once: true });
      }
      try { isci.w.postMessage({ id: id, op: op, args: args === undefined ? {} : args }, sec.transfer || []); }
      catch (e) { isci.bekleyen.delete(id); red(hataYap({ kod: 'ENC_HATA', mesaj: 'Gömme motoruna veri gönderilemedi: ' + e.message })); }
    });
  }
  function isciKapat(isci, hata) {
    var i = isciler.indexOf(isci);
    if (i >= 0) isciler.splice(i, 1);
    if (isci.w) { isci.w.onmessage = isci.w.onerror = isci.w.onmessageerror = null; try { isci.w.terminate(); } catch (e) { /* ignore */ } isci.w = null; }
    if (isci.url) { URL.revokeObjectURL(isci.url); isci.url = null; }
    isci.bekleyen.forEach(function (b) { b.red(hata || hataYap({ kod: 'MOTOR_KAPANDI', mesaj: 'Gömme motoru kapatıldı; iş tamamlanamadı.' })); });
    isci.bekleyen.clear();
  }
  function isciAc() {
    var isci = { no: isciler.length + 1 + olcum.acilan, w: null, url: null, bekleyen: new Map(), roller: {}, mesgul: false, hazir: null, bilgi: null, dis: !!disGonder && !isciler.some(function (x) { return x.dis; }) };
    olcum.acilan++;
    if (isci.dis) { isci.hazir = Promise.resolve(isci); isciler.push(isci); return isci.hazir; }
    aciliyor++;
    var buNesil = nesil;
    isci.hazir = Promise.all([kodAl(), baslatVarlikAl()]).then(function (r) {
      if (kapali || nesil !== buNesil) throw hataYap({ kod: 'MOTOR_KAPANDI', mesaj: 'Gömme motoru kapatıldı.' });
      isci.url = URL.createObjectURL(r[0]);
      try { isci.w = new Worker(isci.url, { name: 'yz-enc-' + isci.no }); }      // classic worker (NOT a module: it would not start on file://)
      catch (e) { throw hataYap({ kod: 'ENC_HATA', mesaj: 'Gömme motoru başlatılamadı (worker açılamadı): ' + e.message }); }
      isci.w.onmessage = function (o) {
        var d = o.data || {}, b = isci.bekleyen.get(d.id);
        if (!b) return;
        if (d.ev === 'ilerleme' || d.ev === 'parca') { if (b.ilerleme) { try { b.ilerleme(d.veri); } catch (e) { /* ignore */ } } return; }
        isci.bekleyen.delete(d.id);
        if (b.sinyal && b.dinle) b.sinyal.removeEventListener('abort', b.dinle);
        if (d.ev === 'bitti') b.coz(d.veri); else b.red(hataYap(d.veri));
      };
      isci.w.onerror = function (o) {
        if (o && o.preventDefault) o.preventDefault();
        olcum.cokme++;
        var e = hataYap({ kod: 'MOTOR_COKTU', mesaj: 'Gömme motoru beklenmedik biçimde durdu' + (o && o.message ? ': ' + o.message : '') + '.' });
        isci.coktu = true;
        isciKapat(isci, e);
        pompa();
      };
      isciler.push(isci);
      var a = { roller: roller };
      if (ayar.cihaz) a.cihaz = ayar.cihaz;
      if (ayar.yigin) a.yigin = ayar.yigin;
      if (ayar.wasmAd) a.wasmAd = ayar.wasmAd;
      return isciGonder(isci, 'baslat', { varliklar: r[1], ayar: a });
    }).then(function (bilgi) { isci.bilgi = bilgi; aciliyor--; return isci; }, function (e) { aciliyor--; isciKapat(isci); throw e; });
    return isci.hazir;
  }
  function varlikGetir(ad) {
    var s = varlikSozleri.get(ad);
    if (!s) {
      s = Promise.resolve(kur.varlikAl(ad)).then(function (b) {
        if (!(b instanceof Blob)) throw hataYap({ kod: 'VARLIK_YOK', mesaj: 'Model dosyası eksik: ' + ad + ' (gömülü değil ve depoda yok).', ayrinti: { eksik: [ad] } });
        return b;
      });
      s.catch(function () { varlikSozleri.delete(ad); });
      varlikSozleri.set(ad, s);
    }
    return s;
  }
  /** Estimates, from the size of the role's .onnx, how many workers fit the memory budget (rolAzami). Never throws. */
  function rolBoyutla(rol) {
    var t = roller[rol], anahtar = rol + ':' + (rolSurum[rol] || 0);
    if (rolBoyutSoz[anahtar]) return rolBoyutSoz[anahtar];
    if (!kendiHavuz || azamiHavuz < 2 || !t || !Array.isArray(t.dosyalar) || t.tur === 'statik') return Promise.resolve();
    var agir = t.dosyalar.filter(function (d) { return /\.onnx(_data(_\d+)?)?$/.test(d); });
    return (rolBoyutSoz[anahtar] = baslatVarlikAl().then(function (bv) {
      return Promise.all(agir.map(function (d) { return bv[d] || (typeof kur.varlikAl === 'function' ? varlikGetir(d) : null); }));
    }).then(function (bl) {
      var bayt = bl.reduce(function (a, b) { return a + (b && b.size || 0); }, 0);
      rolBayt[rol] = bayt;
      rolAzami[rol] = Math.max(1, Math.floor(BELLEK_MB / (bayt * 4.5 / 1048576 + 60)));
    }).catch(function () { /* no limit if the size is unknown; the real error shows up at load */ }));
  }
  function rolYokHatasi(rol) {
    var ne = rol === 'embed' ? 'Metin gömme modeli' : rol === 'imgEmbed' ? 'Görüntü gömme modeli' : '"' + rol + '" modeli';
    return hataYap({ kod: 'ROL_YOK', mesaj: ne + ' bu dosyada yok (manifestte "' + rol + '" rolü tanımlı değil ya da kapatılmış).' });
  }
  /** Load the role's model in this worker (once). */
  function rolHazirla(isci, rol) {
    var surum = rolSurum[rol] || 0, k = isci.roller[rol];
    if (k && k.surum === surum) return k.soz;
    var t = roller[rol];
    if (!t) return Promise.reject(rolYokHatasi(rol));
    var soz = baslatVarlikAl().then(function (bv) {
      var eksik = (t.dosyalar || []).filter(function (d) { return !bv[d]; });
      if (!eksik.length || typeof kur.varlikAl !== 'function') return null;
      return Promise.all(eksik.map(varlikGetir)).then(function (bl) { var o = {}; eksik.forEach(function (d, i) { o[d] = bl[i]; }); return o; });
    }).then(function (ek) {
      var args = { rol: rol };
      if (ek) args.varliklar = ek;
      if (surum > 0 || isci.dis) args.tanim = t;        // role defined / changed later, or external channel: send the definition as well
      return isciGonder(isci, 'yukle', args);
    }).then(function (b) { rolBilgi[rol] = b; return b; });
    isci.roller[rol] = { surum: surum, soz: soz };
    soz.catch(function () { if (isci.roller[rol] && isci.roller[rol].soz === soz) delete isci.roller[rol]; });
    return soz;
  }

  // ---- queue / pool -----------------------------------------------------------------------------------
  /** Number of open + opening workers (an opening one also sits in isciler[] until the 'baslat' reply arrives: avoid double counting). */
  function isciSayisi() { return isciler.filter(function (x) { return x.bilgi || x.dis; }).length + aciliyor; }
  function hedefSayi() {
    var agir = 0, i, sinir = azamiHavuz;
    for (i = 0; i < kuyruk.length; i++) if (kuyruk[i].agir) { agir++; if (rolAzami[kuyruk[i].rol] < sinir) sinir = rolAzami[kuyruk[i].rol]; }
    var mesgul = isciler.filter(function (x) { return x.mesgul; }).length;
    return Math.max(1, Math.min(sinir, agir ? agir + mesgul : 1));
  }
  function pompa() {
    if (kapali) return;
    clearTimeout(bosSayac); bosSayac = null;
    var i, isci;
    for (i = 0; i < isciler.length && kuyruk.length; i++) {
      isci = isciler[i];
      if (isci.mesgul || !isci.bilgi && !isci.dis) continue;
      calistirIs(isci, kuyruk.shift());
    }
    if (kuyruk.length && isciSayisi() < hedefSayi()) {
      isciAc().then(function () { acmaHatasi = null; pompa(); }, function (e) {
        acmaHatasi = e;
        if (isciSayisi() > 0) { azamiHavuz = Math.max(1, isciSayisi()); pompa(); return; }   // shrink the pool, carry on
        kuyruk.splice(0).forEach(function (is) { is.red(e); });                                                         // no worker at all
      });
      if (kuyruk.length && isciSayisi() < hedefSayi()) setTimeout(pompa, 0);                                // one more if needed
    }
    if (!kuyruk.length && BOS_KAPAT > 0 && kendiHavuz && !isciler.some(function (x) { return x.mesgul; }) && isciler.length > 1) {
      bosSayac = setTimeout(function () {             // idle: close the surplus workers (release the RAM), keep one warm
        if (kuyruk.length || isciler.some(function (x) { return x.mesgul; })) return;
        (disGonder ? isciler.filter(function (x) { return !x.dis; }) : isciler.slice(1)).forEach(function (x) { isciKapat(x); });
      }, BOS_KAPAT);
    }
  }
  function calistirIs(isci, is) {
    isci.mesgul = true;
    olcum.is++;
    var bitti = function () { isci.mesgul = false; pompa(); };
    if (is.grup.iptal) { is.red(iptalHatasi()); return bitti(); }
    rolHazirla(isci, is.rol).then(function () {
      if (is.grup.iptal) throw iptalHatasi();
      return isciGonder(isci, is.op, is.args(), { transfer: is.transfer ? is.transfer() : [], ilerleme: is.ilerleme, sinyal: is.grup.sinyal });
    }).then(function (v) { is.coz(v); bitti(); }, function (e) {
      if (e && e.kod === 'MOTOR_COKTU' && !is.denendi && !is.grup.iptal && !is.aktarimli) {   // hand the job of a crashed worker to another worker once
        is.denendi = true; olcum.yenidenDeneme++; kuyruk.unshift(is); return bitti();
      }
      if (isci.dis && e && (e.kod === 'VARLIK_YOK' || e.kod === 'ROL_YOK') && !is.denendi && !is.grup.iptal && !is.aktarimli) {
        // the worker of the external channel may have been (closed while idle and) reopened: reload the model and retry once
        is.denendi = true; olcum.yenidenDeneme++; delete isci.roller[is.rol]; kuyruk.unshift(is); return bitti();
      }
      is.red(e); bitti();
    });
  }
  /** Put a job in the queue. is: {rol, op, args:()=>object, transfer?:()=>[], agir, ilerleme, grup:{sinyal, iptal}} */
  function isEkle(is) {
    return new Promise(function (coz, red) {
      if (kapali) return red(hataYap({ kod: 'MOTOR_KAPANDI', mesaj: 'Gömme motoru kapatıldı.' }));
      is.coz = coz; is.red = red;
      var koy = function () { if (is.grup.iptal) return red(iptalHatasi()); kuyruk.push(is); pompa(); };
      if (is.agir) rolBoyutla(is.rol).then(koy, koy); else koy();
    });
  }
  /** The jobs of one call are collected in one group: the external signal or the error of one chunk stops all of them (running ones included). */
  function grupAc(sinyal) {
    var ic = new AbortController();
    var g = { sinyal: ic.signal, dis: sinyal || null, iptal: false, dinle: null };
    g.iptalEt = function (hata) {
      if (g.iptal) return;
      g.iptal = true;
      for (var i = kuyruk.length - 1; i >= 0; i--) if (kuyruk[i].grup === g) kuyruk.splice(i, 1)[0].red(hata || iptalHatasi());
      ic.abort();
    };
    if (sinyal) {
      if (sinyal.aborted) g.iptal = true;
      else { g.dinle = function () { g.iptalEt(); }; sinyal.addEventListener('abort', g.dinle, { once: true }); }
    }
    g.kapat = function () { if (sinyal && g.dinle) sinyal.removeEventListener('abort', g.dinle); };
    return g;
  }

  // ---- public operations ------------------------------------------------------------------------------
  /** gom(metinler, {tur:'sorgu'|'belge', rol:'embed', sinyal, ilerleme, onbellek, havuzlama, normalize, azamiUzunluk, onek}) → Float32Array[] */
  function gom(metinler, sec) {
    sec = sec || {};
    var tek = typeof metinler === 'string';
    if (!tek && !Array.isArray(metinler)) return Promise.reject(hataYap({ kod: 'GIRDI', mesaj: 'Gömme için metin ya da metin listesi bekleniyordu (verilen: ' + (metinler === null ? 'null' : typeof metinler) + ').' }));
    var liste = tek ? [metinler] : metinler.slice();
    for (var gi = 0; gi < liste.length; gi++) if (typeof liste[gi] !== 'string') return Promise.reject(hataYap({ kod: 'GIRDI', mesaj: 'Gömme için metin bekleniyordu: listenin ' + (gi + 1) + '. öğesi metin değil (' + (liste[gi] === null ? 'null' : typeof liste[gi]) + ').' }));
    var rol = sec.rol || 'embed', t = roller[rol], n = liste.length;
    if (!t) return Promise.reject(rolYokHatasi(rol));
    var grup = grupAc(sec.sinyal);
    if (grup.iptal) return Promise.reject(iptalHatasi());
    var secenek = {};
    ['havuzlama', 'normalize', 'azamiUzunluk', 'onek', 'yigin', 'cikti'].forEach(function (k) { if (sec[k] !== undefined) secenek[k] = sec[k]; });
    var tur = sec.tur || null;
    var kullan = onbellek && sec.onbellek !== false;
    var anahtarOn = rol + '\u0001' + ((t && t.id) || '') + '\u0001' + (rolSurum[rol] || 0) + '\u0001' + (tur || '') + '\u0001' + JSON.stringify(secenek) + '\u0001';
    var sonuc = new Array(n), eksik = new Map(), i, s, k, v, isabet = 0;
    for (i = 0; i < n; i++) {
      s = liste[i] = String(liste[i] == null ? '' : liste[i]);
      k = anahtarOn + metinOzeti(s);
      v = kullan ? onbellek.al(k) : undefined;
      if (v !== undefined) { sonuc[i] = v.slice(); isabet++; continue; }
      var e = eksik.get(k);
      if (e) e.yerler.push(i); else eksik.set(k, { metin: s, yerler: [i], k: k });      // the same text is computed only once
    }
    var isler = Array.from(eksik.values()).sort(function (a, b) { return a.metin.length - b.metin.length; });   // similar lengths go into the same chunk
    var toplam = isler.length, biten = 0, parcalar = [], sozler;
    var bildir = function () { if (sec.ilerleme) { try { sec.ilerleme({ biten: n - (toplam - biten) , toplam: n, hesaplanan: biten, onbellekten: isabet }); } catch (e2) { /* ignore */ } } };
    if (!toplam) { grup.kapat(); bildir(); return Promise.resolve(tek ? sonuc[0] : sonuc); }
    var agir = toplam >= HAVUZ_ESIK && azamiHavuz > 1 && !(t && t.tur === 'statik' && !ayar.statikHavuz);   // static embedding is already very fast on a single worker
    var boy = agir ? PARCA : Math.max(PARCA, toplam);
    for (i = 0; i < toplam; i += boy) parcalar.push(isler.slice(i, i + boy));
    sozler = parcalar.map(function (p) {
      var onceki = 0;
      return isEkle({ rol: rol, op: 'gom', agir: agir, grup: grup,
        args: function () { return { metinler: p.map(function (x) { return x.metin; }), tur: tur, rol: rol, secenek: secenek }; },
        ilerleme: function (d) { if (d && d.biten != null) { biten += d.biten - onceki; onceki = d.biten; bildir(); } }
      }).then(function (r) {
        var H = r.boyut, j, vek;
        for (j = 0; j < p.length; j++) {
          vek = r.veri.slice(j * H, (j + 1) * H);
          if (kullan) onbellek.koy(p[j].k, vek);
          p[j].yerler.forEach(function (yer, q) { sonuc[yer] = kullan || q > 0 ? vek.slice() : vek; });
        }
        biten += p.length - onceki; onceki = p.length; bildir();
      });
    });
    return Promise.all(sozler).then(function () { grup.kapat(); return tek ? sonuc[0] : sonuc; }, function (e3) {
      grup.iptalEt(e3);                                // if one chunk fails, drop the rest too (running ones included)
      grup.kapat();
      return Promise.allSettled(sozler).then(function () { throw (sec.sinyal && sec.sinyal.aborted) ? iptalHatasi() : e3; });
    });
  }

  function gorselHazirla(g) {
    if (!g) return Promise.reject(hataYap({ kod: 'GORSEL', mesaj: 'Gömülecek görsel verilmedi.' }));
    if (typeof Blob !== 'undefined' && g instanceof Blob) return Promise.resolve({ g: g, aktar: null });
    if (typeof ImageData !== 'undefined' && g instanceof ImageData) return Promise.resolve({ g: g, aktar: null });
    var bitmapMi = typeof ImageBitmap !== 'undefined' && g instanceof ImageBitmap;
    var canvasMi = (typeof HTMLCanvasElement !== 'undefined' && g instanceof HTMLCanvasElement) || (typeof OffscreenCanvas !== 'undefined' && g instanceof OffscreenCanvas);
    var resimMi = typeof HTMLImageElement !== 'undefined' && g instanceof HTMLImageElement;
    if (bitmapMi || canvasMi || resimMi) {
      var once = resimMi && g.decode ? g.decode().catch(function () {}) : Promise.resolve();
      return once.then(function () { return createImageBitmap(g); }).then(function (b) { return { g: b, aktar: b }; },   // the caller keeps its own object
        function () { throw hataYap({ kod: 'GORSEL', mesaj: 'Görsel okunamadı (boş ya da bozuk).' }); });
    }
    if (g.veri && g.en && g.boy) return Promise.resolve({ g: g, aktar: null });
    if (g.data && g.width && g.height) return Promise.resolve({ g: { veri: g.data, en: g.width, boy: g.height }, aktar: null });
    return Promise.reject(hataYap({ kod: 'GORSEL', mesaj: 'Desteklenmeyen görsel türü. Blob, Canvas, ImageBitmap ya da ImageData verin.' }));
  }
  /** gorselGom(gorsel|gorseller, {rol:'imgEmbed', sinyal, ilerleme, havuzlama:'cls'|'mean'|'yama', normalize}) → Float32Array[] */
  function gorselGom(gorseller, sec) {
    sec = sec || {};
    var tek = !Array.isArray(gorseller);
    var liste = tek ? [gorseller] : gorseller;
    var rol = sec.rol || 'imgEmbed', n = liste.length;
    if (!roller[rol]) return Promise.reject(rolYokHatasi(rol));
    var grup = grupAc(sec.sinyal);
    if (grup.iptal) return Promise.reject(iptalHatasi());
    if (!n) { grup.kapat(); return Promise.resolve([]); }
    var secenek = {};
    ['havuzlama', 'normalize', 'yigin', 'cikti'].forEach(function (k) { if (sec[k] !== undefined) secenek[k] = sec[k]; });
    var boy = sec.parca || 4, agir = n >= Math.min(HAVUZ_ESIK, 8) && azamiHavuz > 1, sonuc = new Array(n), biten = 0, sozler = [], i;
    var parca = function (bas) {
      var dilim = liste.slice(bas, bas + boy), hazir = null;
      return Promise.all(dilim.map(gorselHazirla)).then(function (h) {
        hazir = h;
        return isEkle({ rol: rol, op: 'gorselGom', agir: agir, grup: grup, aktarimli: h.some(function (x) { return x.aktar; }),
          args: function () { return { gorseller: h.map(function (x) { return x.g; }), rol: rol, secenek: secenek }; },
          transfer: function () { return h.filter(function (x) { return x.aktar; }).map(function (x) { return x.aktar; }); } });
      }).then(function (r) {
        for (var j = 0; j < dilim.length; j++) sonuc[bas + j] = r.veri.slice(j * r.boyut, (j + 1) * r.boyut);
        biten += dilim.length;
        if (sec.ilerleme) { try { sec.ilerleme({ biten: biten, toplam: n }); } catch (e) { /* ignore */ } }
      }, function (e) {
        if (hazir) hazir.forEach(function (x) { if (x.aktar && x.aktar.close) { try { x.aktar.close(); } catch (e2) { /* ignore */ } } });
        throw e;
      });
    };
    for (i = 0; i < n; i += boy) sozler.push(parca(i));
    return Promise.all(sozler).then(function () { grup.kapat(); return sonuc; }, function (e) {
      grup.iptalEt(e);
      grup.kapat();
      return Promise.allSettled(sozler).then(function () { throw (sec.sinyal && sec.sinyal.aborted) ? iptalHatasi() : e; });
    });
  }
  function tekIs(rol, op, args, sec) {
    sec = sec || {};
    var grup = grupAc(sec.sinyal);
    if (grup.iptal) return Promise.reject(iptalHatasi());
    return isEkle({ rol: rol, op: op, agir: false, grup: grup, args: function () { return args; }, ilerleme: sec.ilerleme })
      .then(function (v) { grup.kapat(); return v; }, function (e) { grup.kapat(); throw e; });
  }
  /** calistir(rol, {inputName: {veri: TypedArray|number array, boyut: [..], tip: 'float32'|'int64'|…}}, {ciktilar?:[name], sinyal}) */
  function calistir(rol, girdiler, sec) { return tekIs(rol, 'calistir', { model: rol, girdiler: girdiler, ciktilar: sec && sec.ciktilar }, sec); }
  function simgele(metinler, sec) { sec = sec || {}; return tekIs(sec.rol || 'embed', 'simgele', { metinler: metinler, rol: sec.rol || 'embed', tur: sec.tur || null }, sec).then(function (r) { return r.ids; }); }
  /** yukle(rol[, tanim]) → model info. If tanim is given the role is (re)defined; the cache of that role is invalidated. */
  function yukle(rol, tanim) {
    if (tanim) { roller[rol] = tanim; rolSurum[rol] = (rolSurum[rol] || 0) + 1; }
    if (!roller[rol]) return Promise.reject(hataYap({ kod: 'ROL_YOK', mesaj: '"' + rol + '" rolü tanımlı değil.' }));
    var grup = grupAc(null);
    return new Promise(function (coz, red) {
      kuyruk.push({ rol: rol, op: 'durum', agir: false, grup: grup, args: function () { return {}; }, coz: function () { coz(rolBilgi[rol]); }, red: red });
      pompa();
    });
  }
  /** Pre-warm the pool: open n workers and load the role into all of them (so that the first large batch job does not wait). */
  function isit(rol, n) {
    return rolBoyutla(rol || 'embed').then(function () {
      n = Math.max(1, Math.min(azamiHavuz, rolAzami[rol || 'embed'] || azamiHavuz, n || azamiHavuz));
      var ac = [];
      while (isciSayisi() < n) ac.push(isciAc());
      return Promise.allSettled(ac);
    }).then(function () {
      if (!isciler.length) throw acmaHatasi || hataYap({ kod: 'ENC_HATA', mesaj: 'Gömme motoru başlatılamadı.' });
      return Promise.all(isciler.map(function (x) { return x.hazir.then(function () { return rolHazirla(x, rol || 'embed'); }); }));
    }).then(function (b) { pompa(); return { isci: isciler.length, model: b[0] }; });
  }
  function durum() {
    var o = { motor: 'enc', havuz: { azami: azamiHavuz, bellekMB: BELLEK_MB, esik: HAVUZ_ESIK, cihazBellekGB: dmGB || null, rolAzami: rolAzami, acik: isciler.length, aciliyor: aciliyor, mesgul: isciler.filter(function (x) { return x.mesgul; }).length, bekleyen: kuyruk.length },
      onbellek: onbellek ? onbellek.durum() : null, roller: Object.keys(roller).filter(function (r) { return roller[r] && Array.isArray(roller[r].dosyalar); }),
      yuklu: rolBilgi, olcum: olcum, baslat: isciler[0] && isciler[0].bilgi || null };
    return o;
  }
  /** The workers' own states (network log included) → Promise<[…]> */
  function isciDurum() { return Promise.all(isciler.filter(function (x) { return x.w || x.dis; }).map(function (x) { return isciGonder(x, 'durum', {}); })); }
  function kucult(n) { isciler.slice(Math.max(0, n == null ? 1 : n)).forEach(function (x) { if (!x.mesgul) isciKapat(x); }); return isciler.length; }
  function kapat() {
    kapali = true; nesil++;
    clearTimeout(bosSayac);
    kuyruk.splice(0).forEach(function (is) { is.red(hataYap({ kod: 'MOTOR_KAPANDI', mesaj: 'Gömme motoru kapatıldı.' })); });
    isciler.slice().forEach(function (x) { if (!x.dis) isciKapat(x); });
    isciler.length = 0;
    kapali = false;                                    // reusable (the worker is reopened on the next call)
  }

  /** Change the pool / memory settings at run time: ayarla({bellekMB, havuz, havuzEsik}) → durum().havuz. Surplus workers are closed immediately (if idle).
   *  A field given as null returns to its default. For the UI and embedded tools: YZ.istemciler.enc.ornek.ayarla({bellekMB: 800}). */
  function ayarla(yeni) {
    yeni = yeni || {};
    ['bellekMB', 'havuz', 'havuzEsik'].forEach(function (k) {
      if (!(k in yeni)) return;
      if (yeni[k] == null) delete ayar[k];
      else if (typeof yeni[k] === 'number' && isFinite(yeni[k]) && yeni[k] >= 0) ayar[k] = yeni[k];
      else throw hataYap({ kod: 'GIRDI', mesaj: 'Geçersiz ayar: "' + k + '" sıfırdan büyük bir sayı olmalıdır.' });
      // a value given at run time must take precedence over the manifest / page setting
      var ust = [kur.YZ && kur.YZ.ayar && kur.YZ.ayar.enc, kur.manifest && kur.manifest.ayar && kur.manifest.ayar.enc];
      ust.forEach(function (o) { if (o && k in o) { try { if (yeni[k] == null) delete o[k]; else o[k] = yeni[k]; } catch (e) { /* frozen object */ } } });
    });
    ayarHesapla();
    Object.keys(rolBayt).forEach(function (rol) { rolAzami[rol] = Math.max(1, Math.floor(BELLEK_MB / (rolBayt[rol] * 4.5 / 1048576 + 60))); });
    var sinir = azamiHavuz;
    Object.keys(rolAzami).forEach(function (rol) { if (rolBilgi[rol] && rolAzami[rol] < sinir) sinir = rolAzami[rol]; });
    isciler.slice(Math.max(1, sinir)).forEach(function (x) { if (!x.mesgul && !x.dis) isciKapat(x); });
    return durum().havuz;
  }

  return { gom: gom, gorselGom: gorselGom, calistir: calistir, simgele: simgele, yukle: yukle, isit: isit, durum: durum, isciDurum: isciDurum, ayarla: ayarla,
    kucult: kucult, kapat: kapat, onbellekTemizle: function () { if (onbellek) onbellek.temizle(); },
    /** (Re)define a role at run time; tanim null → the role is closed (later calls get ROL_YOK). The cache key includes the role version. */
    rolTanimla: function (rol, tanim) {
      if (tanim) roller[rol] = tanim; else delete roller[rol];
      rolSurum[rol] = (rolSurum[rol] || 0) + 1; delete rolBilgi[rol];
      varlikSozleri.clear(); baslatVarlik = null;      // the files of the new definition must be resolved again
    } };
}
