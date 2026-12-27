/* YZ Çekirdek: OCR engine client (main-thread side).
 * ES module; creates no globals. The kernel builder bundles it (or `export` is stripped and it is placed inside an IIFE).
 *
 *   const ocr = ocrIstemci({ workerKod: Blob|string, varliklar: {ad: Blob} | () => Promise<{ad: Blob}>, ayar });
 *        → lazily opens its own classic Blob worker; on cancel it can kill and rebuild the worker (hard cancel)
 *   const ocr = ocrIstemci({ gonder, varliklar, ayar });
 *        → uses the engine manager's channel: gonder(op, args, {transfer, ilerleme, sinyal}) → Promise<veri>
 *
 *   await ocr.oku(gorsel, secenek, {ilerleme, sinyal}) → {metin, satirlar, kelimeler, guven, bilgi, tablo?}
 */
export function ocrIstemci(kur) {
  kur = kur || {};
  var disGonder = typeof kur.gonder === 'function' ? kur.gonder : null;
  var worker = null, workerUrl = null;
  var isler = new Map();        // id -> {op, args, coz, reddet, ilerleme}  (insertion order = processing order in the worker)
  var sayac = 0;
  var hazirSozu = null;         // baslat promise (once per worker)
  var varlikSozu = null;        // resolved assets (reused on a rebuild)
  var nesil = 0;                // worker generation: messages from an old worker are ignored
  var KESME_BEKLEME_MS = kur.kesmeBeklemeMs == null ? 150 : kur.kesmeBeklemeMs;

  function hataYap(v) {
    var e = new Error((v && v.mesaj) || 'OCR hatası');
    e.kod = (v && v.kod) || 'OCR_HATA';
    if (v && (v.ek || v.ayrinti)) e.ek = e.ayrinti = v.ek || v.ayrinti;
    if (e.kod === 'IPTAL') e.name = 'AbortError';
    return e;
  }
  function iptalHatasi() { return hataYap({ kod: 'IPTAL', mesaj: 'İşlem iptal edildi.' }); }

  /* ---------------- own worker ---------------- */
  function workerAc() {
    if (worker) return worker;
    if (!kur.workerKod) throw hataYap({ kod: 'OCR_YOK', mesaj: 'OCR motoru bu dosyaya gömülmemiş (worker kodu yok).' });
    var b = kur.workerKod instanceof Blob ? kur.workerKod : new Blob([kur.workerKod], { type: 'text/javascript' });
    workerUrl = URL.createObjectURL(b);
    var w = new Worker(workerUrl); // classic worker
    var benimNesil = ++nesil;
    w.onmessage = function (ev) {
      if (benimNesil !== nesil) return;
      var m = ev.data || {}, is = isler.get(m.id);
      if (!is) return;
      if (m.ev === 'ilerleme') { if (is.ilerleme) { try { is.ilerleme(m.veri); } catch (e) { /* ignore */ } } return; }
      if (m.ev !== 'bitti' && m.ev !== 'hata') return;
      isler.delete(m.id);
      if (is.kesmeSayaci) clearTimeout(is.kesmeSayaci);
      if (is.iptalEdildi) return; // the caller already got IPTAL
      if (m.ev === 'bitti') is.coz(m.veri); else is.reddet(hataYap(m.veri));
    };
    w.onerror = function (ev) {
      if (benimNesil !== nesil) return;
      var e = hataYap({ kod: 'OCR_WORKER', mesaj: 'OCR çalışanı çöktü: ' + (ev && ev.message ? ev.message : 'bilinmeyen hata') });
      var eski = Array.from(isler.values());
      isler.clear();
      workerKapat();
      eski.forEach(function (is) { if (!is.iptalEdildi) is.reddet(e); });
    };
    worker = w;
    return w;
  }
  function workerKapat() {
    nesil++;
    if (worker) { try { worker.terminate(); } catch (e) { /* ignore */ } worker = null; }
    if (workerUrl) { URL.revokeObjectURL(workerUrl); workerUrl = null; }
    hazirSozu = null;
  }
  function postala(id, is) {
    // an ImageBitmap is not transferred, it is copied: so that the job can be sent again if the worker is rebuilt
    workerAc().postMessage({ id: id, op: is.op, args: is.args });
  }

  /* Recognition runs synchronously in the worker; no message is processed meanwhile and there is no SharedArrayBuffer on
   * file://. So a hard cancel = kill the worker + rebuild it (measured: restart ~0.2 s). The other queued
   * jobs are not lost: they are sent again to the new worker in the same order. */
  function yenidenKur() {
    var kalan = Array.from(isler.entries()).filter(function (x) { return !x[1].iptalEdildi && x[1].op !== 'baslat'; });
    var eskiBaslat = Array.from(isler.values()).filter(function (is) { return is.op === 'baslat' && !is.iptalEdildi; });
    isler.clear();
    workerKapat();
    eskiBaslat.forEach(function (is) { is.reddet(iptalHatasi()); });
    if (!kalan.length) return; // the next oku() restarts lazily
    baslat().then(function () {
      kalan.forEach(function (x) { isler.set(x[0], x[1]); postala(x[0], x[1]); });
    }, function (e) {
      kalan.forEach(function (x) { x[1].reddet(e); });
    });
  }

  function icGonder(op, args, sec) {
    sec = sec || {};
    var id = 'ocr' + (++sayac);
    return new Promise(function (coz, reddet) {
      var is = { op: op, args: args, coz: coz, reddet: reddet, ilerleme: sec.ilerleme, iptalEdildi: false, kesmeSayaci: null };
      var sinyal = sec.sinyal;
      if (sinyal && sinyal.aborted) { reddet(iptalHatasi()); return; }
      isler.set(id, is);
      if (sinyal) {
        sinyal.addEventListener('abort', function () {
          if (!isler.has(id) || is.iptalEdildi) return;
          is.iptalEdildi = true;
          reddet(iptalHatasi()); // return to the caller immediately
          if (!worker) { isler.delete(id); return; }
          // soft cancel: if the job is queued or in the preparation stage the worker answers with 'hata: IPTAL' right away
          try { worker.postMessage({ id: id + ':iptal', op: 'iptal', args: { hedefId: id } }); } catch (e) { /* ignore */ }
          if (kur.kesinIptal === false) return;
          // if no reply comes the worker is inside recognition: kill + rebuild
          // (only if the job is the one running now; a queued job gets a soft cancel when its turn comes in the worker)
          if (isler.keys().next().value !== id) return;
          is.kesmeSayaci = setTimeout(function () { if (isler.has(id)) yenidenKur(); }, KESME_BEKLEME_MS);
        }, { once: true });
      }
      try { postala(id, is); } catch (e) { isler.delete(id); reddet(e); }
    });
  }
  function gonder(op, args, sec) {
    if (disGonder) {
      var soz = Promise.resolve(disGonder(op, args, sec || {})).catch(function (e) {
        throw (e && e.kod && e.mesaj && !(e instanceof Error)) ? hataYap(e) : e;
      });
      var sn = sec && sec.sinyal;
      if (!sn) return soz;
      // recognition is synchronous in the worker; the engine manager only reports the cancel when the job ends / is killed → return to the caller immediately
      return new Promise(function (coz, reddet) {
        if (sn.aborted) { soz.catch(function () {}); reddet(iptalHatasi()); return; }
        sn.addEventListener('abort', function () { reddet(iptalHatasi()); }, { once: true });
        soz.then(coz, reddet);
      });
    }
    return icGonder(op, args, sec);
  }

  function varliklariAl() {
    if (!varlikSozu) {
      var v = kur.varliklar;
      varlikSozu = Promise.resolve(typeof v === 'function' ? v() : v).then(function (varliklar) {
        if (!varliklar || !Object.keys(varliklar).length) {
          throw hataYap({ kod: 'OCR_YOK', mesaj: 'OCR modeli bu dosyaya gömülmemiş. Metin okuma (OCR) kullanılamıyor.' });
        }
        return varliklar;
      });
      varlikSozu.catch(function () { varlikSozu = null; });
    }
    return varlikSozu;
  }
  function baslat() {
    if (!hazirSozu) {
      var soz = varliklariAl().then(function (varliklar) {
        return gonder('baslat', { varliklar: varliklar, ayar: kur.ayar || {} });
      });
      hazirSozu = soz;
      soz.catch(function () { if (hazirSozu === soz) hazirSozu = null; });
    }
    return hazirSozu;
  }

  async function gorselHazirla(g) {
    if (!g) throw hataYap({ kod: 'OCR_GORSEL', mesaj: 'Okunacak görsel verilmedi.' });
    if (typeof Blob !== 'undefined' && g instanceof Blob) return g;
    if (typeof ImageData !== 'undefined' && g instanceof ImageData) return g;
    if (typeof ImageBitmap !== 'undefined' && g instanceof ImageBitmap) return g; // structured clone; the caller's stays valid
    var canvasMi = (typeof HTMLCanvasElement !== 'undefined' && g instanceof HTMLCanvasElement) ||
      (typeof OffscreenCanvas !== 'undefined' && g instanceof OffscreenCanvas);
    var resimMi = typeof HTMLImageElement !== 'undefined' && g instanceof HTMLImageElement;
    if (canvasMi || resimMi) {
      if (resimMi && g.decode) { try { await g.decode(); } catch (e) { /* throws below */ } }
      try { return await createImageBitmap(g); }
      catch (e) { throw hataYap({ kod: 'OCR_GORSEL', mesaj: 'Görsel okunamadı (boş ya da bozuk).' }); }
    }
    if (g.data && g.width && g.height) return { data: g.data, width: g.width, height: g.height };
    throw hataYap({ kod: 'OCR_GORSEL', mesaj: 'Desteklenmeyen görsel türü. Blob, Canvas, ImageBitmap ya da ImageData verin.' });
  }

  /* oku(gorsel, secenek, {ilerleme, sinyal}) */
  async function oku(gorsel, secenek, calisma) {
    calisma = calisma || {};
    // the form YZ.oku(gorsel, {dil, ilerleme, sinyal}) is accepted too: functions / the signal cannot be sent to the worker, they are split off
    if (secenek && (secenek.ilerleme || secenek.sinyal)) {
      calisma = { ilerleme: calisma.ilerleme || secenek.ilerleme, sinyal: calisma.sinyal || secenek.sinyal };
      secenek = Object.assign({}, secenek); delete secenek.ilerleme; delete secenek.sinyal;
    }
    var sinyal = calisma.sinyal;
    if (sinyal && sinyal.aborted) throw iptalHatasi();
    // Cancel during start-up (e.g. while the "model file required" dialog is open): the call ends with AbortError immediately and the dialog closes.
    if (sinyal) {
      var dinle = null;
      try {
        await Promise.race([baslat(), new Promise(function (_, red) {
          dinle = function () { if (typeof kur.dosyaVazgec === 'function') { try { kur.dosyaVazgec(); } catch (e) { /* ignore */ } } red(iptalHatasi()); };
          sinyal.addEventListener('abort', dinle, { once: true });
        })]);
      } finally { if (dinle) sinyal.removeEventListener('abort', dinle); }
    } else await baslat();
    if (sinyal && sinyal.aborted) throw iptalHatasi();
    var g = await gorselHazirla(gorsel);
    return gonder('oku', { gorsel: g, secenek: secenek || {} }, { ilerleme: calisma.ilerleme, sinyal: sinyal });
  }

  return {
    baslat: baslat,
    oku: oku,
    durum: function () { return hazirSozu ? hazirSozu.then(function () { return gonder('durum', {}); }) : Promise.resolve({ hazir: false }); },
    /* closes the worker (memory is released); pending jobs end with IPTAL; the next oku() restarts it */
    kapat: function () {
      var eski = Array.from(isler.values());
      isler.clear();
      if (!disGonder) workerKapat(); else hazirSozu = null;
      eski.forEach(function (is) { if (is.kesmeSayaci) clearTimeout(is.kesmeSayaci); if (!is.iptalEdildi) is.reddet(iptalHatasi()); });
    }
  };
}

/* Thin adapter to the YZ.oku(gorsel, {dil}) contract: splits off the ilerleme / sinyal fields of the options object. */
export function ocrOku(istemci, gorsel, sec) {
  sec = sec || {};
  var s = Object.assign({}, sec);
  delete s.ilerleme; delete s.sinyal;
  if (Array.isArray(s.dil)) s.dil = s.dil.join('+');
  return istemci.oku(gorsel, s, { ilerleme: sec.ilerleme, sinyal: sec.sinyal });
}
