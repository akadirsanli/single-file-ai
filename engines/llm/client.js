/* YZ Çekirdek: LLM engine client (main-thread side).
 * ES module; creates no globals and depends on no other file. The kernel builder bundles it
 * (or the `export` keywords are stripped and it is placed inside an IIFE).
 *
 *   // (a) with the kernel's engine manager:
 *   YZ.motor.tanimla('llm', llmMotorTanimi());
 *   const llm = llmIstemci({ gonder: (op, args, sec) => YZ.motor.cagir('llm', op, args, sec) });
 *
 *   // (b) standalone (opens its own worker and sends 'baslat' itself on first use):
 *   const llm = llmIstemci({ workerKod: Blob|string, varliklar: {ad: Blob} | () => Promise<{ad: Blob}>, ayar: manifest.roller.llm });
 *
 *   await llm.sohbet(mesajlar, { parca, sinyal, azamiToken, sicaklik })   → { metin, tokenSn, … }
 *   await llm.cikar(metin, sema, { talimat, ornekler })                   → object
 *   await llm.gor(gorsel, soru)                                           → { metin, sure, … }
 *   await llm.gom(metinler)                                               → Float32Array[]
 *   await llm.olc()                                                       → { istemTokSn, uretimTokSn, … }
 *
 * gonder(op, args, {transfer, ilerleme, parca, sinyal}) → Promise<veri>   (any channel that speaks the worker protocol)
 */

/* ------------------------------------------------------------------ schema → short prompt -------------------------- */

function tipAdi(s) {
  if (!s || typeof s !== 'object') return 'değer';
  if (Array.isArray(s.enum)) return s.enum.map(function (e) { return typeof e === 'string' ? e : JSON.stringify(e); }).join(' | ');
  if (s.const !== undefined) return JSON.stringify(s.const);
  var t = Array.isArray(s.type) ? s.type.filter(function (x) { return x !== 'null'; })[0] : s.type;
  var bos = Array.isArray(s.type) && s.type.indexOf('null') >= 0 ? ' ya da null' : '';
  if (t === 'string') return (s.format === 'date' ? 'tarih (YYYY-AA-GG)' : s.pattern ? 'metin /' + s.pattern + '/' : 'metin') + bos;
  if (t === 'integer') return 'tam sayı' + aralik(s) + bos;
  if (t === 'number') return 'sayı' + aralik(s) + bos;
  if (t === 'boolean') return 'true | false' + bos;
  if (t === 'array') return 'liste<' + tipAdi(s.items) + '>' + bos;
  if (t === 'object') return 'nesne' + bos;
  return 'değer';
}
function aralik(s) {
  var a = s.minimum, b = s.maximum;
  if (a === undefined && b === undefined) return '';
  return ' (' + (a === undefined ? '' : '>= ' + a) + (a !== undefined && b !== undefined ? ', ' : '') + (b === undefined ? '' : '<= ' + b) + ')';
}

/** Turns a JSON Schema into a short Turkish summary, one field per line, to show to the model (far fewer tokens than the schema itself). */
export function semaOzeti(sema, girinti) {
  girinti = girinti || '';
  var satirlar = [];
  if (!sema || typeof sema !== 'object') return '';
  if (sema.type === 'array') return semaOzeti({ type: 'object', properties: { 'her öğe': sema.items || {} } }, girinti);
  var oz = sema.properties || {};
  var zorunlu = sema.required || [];
  Object.keys(oz).forEach(function (ad) {
    var a = oz[ad] || {};
    var satir = girinti + '- ' + ad + ': ' + tipAdi(a);
    if (zorunlu.indexOf(ad) < 0 && sema.required) satir += ' (isteğe bağlı)';
    if (a.description) satir += ' — ' + a.description;
    satirlar.push(satir);
    var alt = a.type === 'object' ? a : a.type === 'array' && a.items && a.items.type === 'object' ? a.items : null;
    if (alt) { var s2 = semaOzeti(alt, girinti + '  '); if (s2) satirlar.push(s2); }
  });
  return satirlar.join('\n');
}

/**
 * Builds chat messages from a simple schema + instruction + a few examples. Because the prefix (system + examples) stays the same
 * on every call, the engine's prompt cache only evaluates the changing last message in batch jobs.
 * @param {string} metin
 * @param {object} sema JSON Schema
 * @param {{talimat?:string, ornekler?:Array<{metin?:string, girdi?:string, cikti?:any, sonuc?:any}>, semaOzetiYaz?:boolean}} [sec]
 * @returns {Array<{rol:string, icerik:string}>}
 */
export function cikarIstemi(metin, sema, sec) {
  sec = sec || {};
  var bas = (sec.talimat ? String(sec.talimat).trim() : 'Verilen metinden istenen bilgileri çıkar.') +
    '\nYalnızca JSON yaz; açıklama ekleme. Metinde olmayan bilgiyi uydurma.';
  var ozet = sec.semaOzetiYaz === false ? '' : semaOzeti(sema);
  if (ozet) bas += '\nAlanlar:\n' + ozet;
  var mesajlar = [{ rol: 'sistem', icerik: bas }];
  (sec.ornekler || []).forEach(function (o) {
    var girdi = o.metin !== undefined ? o.metin : o.girdi;
    var cikti = o.cikti !== undefined ? o.cikti : o.sonuc !== undefined ? o.sonuc : o.nesne;
    if (girdi === undefined || cikti === undefined) return;
    mesajlar.push({ rol: 'kullanici', icerik: String(girdi) });
    mesajlar.push({ rol: 'asistan', icerik: typeof cikti === 'string' ? cikti : JSON.stringify(cikti) });
  });
  mesajlar.push({ rol: 'kullanici', icerik: String(metin) });
  return mesajlar;
}

function kisaIz(s) {
  var h = 2166136261;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/* ------------------------------------------------------------------ kernel engine definition ----------------------- */

/**
 * Definition for `YZ.motor.tanimla('llm', llmMotorTanimi())`: which assets go to the worker and what the settings are.
 * The compat wasm (browsers without JSPI) is only added if it is present in the file / store.
 */
export function llmMotorTanimi(sec) {
  sec = sec || {};
  var on = sec.onEk || 'rt/llm/';
  return {
    roller: ['llm'],
    sirali: false, // the worker has its own queue; 'iptal' and 'durum' must be able to cut in
    iptalBekle: sec.iptalBekle || 20000, // during prompt evaluation / image encoding a cancellation is noticed at a token boundary
    varliklar: function (manifest, YZ) {
      var rol = (manifest && manifest.roller && manifest.roller.llm) || {};
      var h = {};
      h[on + 'wllama.wasm'] = on + 'wllama.wasm';
      var uy = on + 'wllama-compat.wasm';
      var varMi = YZ && YZ.varlik && typeof YZ.varlik.var === 'function' ? YZ.varlik.var(uy) : false;
      if (varMi) h[uy] = uy;
      [].concat(rol.dosyalar || [], rol.dosya || [], rol.mmproj || [], (Array.isArray(rol.lora) ? rol.lora : rol.lora ? [rol.lora] : []).map(function (l) { return typeof l === 'string' ? l : l.dosya; }))
        .forEach(function (ad) { if (ad) h[ad] = ad; });
      return h;
    },
    ayar: function (manifest) { return (manifest && manifest.roller && manifest.roller.llm) || {}; },
  };
}

/* ------------------------------------------------------------------ client ----------------------------------------- */

function hataYap(v) {
  var e = new Error((v && v.mesaj) || 'Dil modeli hatası');
  e.kod = (v && v.kod) || 'LLM_HATA';
  if (v && v.ayrinti !== undefined) e.ayrinti = v.ayrinti;
  if (e.kod === 'IPTAL') e.name = 'AbortError';
  return e;
}

export function llmIstemci(kur) {
  kur = kur || {};
  var worker = kur.worker || null;
  var workerUrl = null;
  var bizimWorker = !kur.worker;
  var bekleyen = new Map();
  var sayac = 0;
  var baslatSozu = null;
  var bilgi = null;
  var disGonder = typeof kur.gonder === 'function' ? kur.gonder : null;

  function workerAc() {
    if (worker) { if (!worker.__yzLlm) bagla(worker); return worker; }
    if (!kur.workerKod) throw hataYap({ kod: 'LLM_YOK', mesaj: 'Dil modeli motoru bu dosyaya gömülmemiş (worker kodu yok).' });
    var b = kur.workerKod instanceof Blob ? kur.workerKod : new Blob([kur.workerKod], { type: 'text/javascript' });
    workerUrl = URL.createObjectURL(b);
    worker = new Worker(workerUrl, { name: 'yz-llm' }); // classic worker
    bagla(worker);
    return worker;
  }
  function bagla(w) {
    w.__yzLlm = true;
    w.addEventListener('message', function (ev) {
      var m = ev.data || {}, b = bekleyen.get(m.id);
      if (!b) return;
      if (m.ev === 'ilerleme') { if (b.ilerleme) { try { b.ilerleme(m.veri); } catch (e) { /* ignore */ } } return; }
      if (m.ev === 'parca') { if (b.parca) { try { b.parca(m.veri); } catch (e) { /* ignore */ } } return; }
      bekleyen.delete(m.id);
      if (b.temizle) b.temizle();
      if (m.ev === 'bitti') b.coz(m.veri); else b.reddet(hataYap(m.veri));
    });
    w.addEventListener('error', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      var e = hataYap({ kod: 'LLM_WORKER', mesaj: 'Dil modeli çalışanı çöktü: ' + (ev && ev.message ? ev.message : 'bilinmeyen hata') });
      bekleyen.forEach(function (b) { if (b.temizle) b.temizle(); b.reddet(e); });
      bekleyen.clear();
      kapatIc();
    });
  }
  function kapatIc() {
    if (worker && bizimWorker) { try { worker.terminate(); } catch (e) { /* ignore */ } worker = null; }
    if (workerUrl) { try { URL.revokeObjectURL(workerUrl); } catch (e) { /* ignore */ } workerUrl = null; }
    baslatSozu = null; bilgi = null;
  }

  function icGonder(op, args, sec) {
    sec = sec || {};
    var w;
    try { w = workerAc(); } catch (e) { return Promise.reject(e); }
    var id = 'llm' + (++sayac);
    return new Promise(function (coz, reddet) {
      var kayit = { coz: coz, reddet: reddet, ilerleme: sec.ilerleme, parca: sec.parca };
      bekleyen.set(id, kayit);
      if (sec.sinyal) {
        var iptalEt = function () { try { w.postMessage({ id: id + 'i', op: 'iptal', args: { hedefId: id } }); } catch (e) { /* ignore */ } };
        if (sec.sinyal.aborted) setTimeout(iptalEt, 0); else sec.sinyal.addEventListener('abort', iptalEt, { once: true });
        kayit.temizle = function () { sec.sinyal.removeEventListener('abort', iptalEt); };
      }
      try { w.postMessage({ id: id, op: op, args: args === undefined ? {} : args }, sec.transfer || []); }
      catch (e) { bekleyen.delete(id); reddet(hataYap({ kod: 'LLM_HATA', mesaj: 'Dil modeli motoruna veri gönderilemedi: ' + e.message })); }
    });
  }

  /** Opens the engine on first use (when an external channel is used, the kernel's manager does the opening). */
  function baslat(sec) {
    if (disGonder) return Promise.resolve(null);
    if (baslatSozu) return baslatSozu;
    baslatSozu = Promise.resolve(typeof kur.varliklar === 'function' ? kur.varliklar() : kur.varliklar || {}).then(function (v) {
      return icGonder('baslat', { varliklar: v, ayar: kur.ayar || {} }, { ilerleme: (sec && sec.ilerleme) || kur.ilerleme });
    }).then(function (b) { bilgi = b; return b; }, function (e) { baslatSozu = null; throw e; });
    return baslatSozu;
  }

  /* Message that tells the user what to do when no language model is installed at all (the "Hafif" file without a language model). */
  var MODEL_YOK_METNI = 'Dil modeli bu dosyada kurulu değil (bu dosya dil modelsizdir). Sohbet, alan çıkarma (çıkar) ve görsele soru (gör) için dil modeli gerekir; ' +
    'sınıflandırma, eşleme, OCR ve diğer işlevler dil modeli olmadan çalışır. Eklemek için: Durum ya da Göm sekmesindeki (araç içinde: sohbet penceresindeki) “Dil modeli ekle” bölümünde ' +
    'paket tanım dosyasını (….yzpaket.json) ve parçalarını (.p1, .p2) birlikte seçin; ardından “Tek dosya olarak kaydet” ile dil modelli tek dosyayı üretin.';
  function modelYokCevir(e) { if (e && e.kod === 'LLM_MODEL_YOK') { try { e.message = MODEL_YOK_METNI; } catch (e2) { /* ignore */ } } throw e; }
  function gonder(op, args, sec) {
    if (disGonder) return Promise.resolve().then(function () { return disGonder(op, args, sec || {}); }).catch(modelYokCevir);
    return baslat().then(function () { return icGonder(op, args, sec); }).catch(modelYokCevir);
  }

  function parcaSarici(sec) {
    if (!sec.parca && !sec.dusunce && !sec.sifirla) return undefined;
    return function (p) {
      if (!p) return;
      if (p.tur === 'dusunce') { if (sec.dusunce) sec.dusunce(p.metin); }
      else if (p.tur === 'sifirla') { if (sec.sifirla) sec.sifirla(); }
      else if (sec.parca) sec.parca(p.metin);
    };
  }
  function secenekAyikla(sec, haric) {
    var c = {};
    Object.keys(sec || {}).forEach(function (k) {
      if (typeof sec[k] === 'function' || sec[k] === undefined || k === 'sinyal' || (haric && haric.indexOf(k) >= 0)) return;   // undefined must not override the model default
      c[k] = sec[k];
    });
    return c;
  }

  /**
   * Chat. mesajlar: [{rol:'sistem'|'kullanici'|'asistan', icerik, gorseller?:[Blob]}]
   * sec: {parca(t), dusunce(t), sinyal, azamiToken, sicaklik, ustP, ustK, tekrarCezasi, tohum, durdur:[…], onbellek, onbellekAnahtar, loraOlcek, gorsel:{azamiKenar}}
   * → {metin, tokenSn, bitis:'bitti'|'uzunluk'|'iptal', iptal, token:{…}, sure:{…}, baglam:{…}}
   * Does not throw when cancelled: it resolves with the text generated so far and iptal:true.
   */
  function okuBul() {
    return typeof kur.oku === 'function' ? kur.oku : kur.YZ && typeof kur.YZ.oku === 'function' && !kur.YZ.oku._yzBos ? kur.YZ.oku.bind(kur.YZ) : null;
  }
  var ROLLER = { sistem: 1, kullanici: 1, asistan: 1 };
  /** Input validation (API boundary): plain text counts as a single user message; every other wrong shape is a Turkish LLM_GIRDI error. */
  function mesajDenetle(mesajlar, sec) {
    if (typeof mesajlar === 'string') mesajlar = [{ rol: 'kullanici', icerik: mesajlar }];
    if (!Array.isArray(mesajlar) || !mesajlar.length) throw hataYap({ kod: 'LLM_GIRDI', mesaj: 'Sohbet için ileti listesi gerekir: [{rol:"kullanici", icerik:"…"}] (ya da düz metin).' });
    mesajlar.forEach(function (m, i) {
      if (!m || typeof m !== 'object') throw hataYap({ kod: 'LLM_GIRDI', mesaj: (i + 1) + '. ileti bir nesne olmalıdır: {rol, icerik}.' });
      if (!ROLLER[m.rol]) throw hataYap({ kod: 'LLM_GIRDI', mesaj: (i + 1) + '. iletide bilinmeyen rol "' + m.rol + '". Geçerli roller: sistem, kullanici, asistan.' });
      if (m.icerik != null && typeof m.icerik !== 'string') throw hataYap({ kod: 'LLM_GIRDI', mesaj: (i + 1) + '. iletinin "icerik" alanı metin olmalıdır.' });
    });
    if (sec && sec.azamiToken != null && !(typeof sec.azamiToken === 'number' && sec.azamiToken >= 1)) throw hataYap({ kod: 'LLM_GIRDI', mesaj: '"azamiToken" 1 ya da daha büyük bir sayı olmalıdır (verilen: ' + sec.azamiToken + ').' });
    return mesajlar;
  }
  /* The same image (the same Blob object) must not go through OCR again on later turns of the chat / on consecutive questions. */
  var okuBellek = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function okuOnbellekli(oku, b, okuSec) {
    var anahtar = (okuSec && okuSec.dil) || '';
    var kayit = okuBellek && b && typeof b === 'object' ? okuBellek.get(b) : null;
    if (kayit && kayit[anahtar]) return kayit[anahtar];
    var soz = Promise.resolve().then(function () { return oku(b, okuSec || {}); });
    if (okuBellek && b && typeof b === 'object') {
      kayit = kayit || {}; kayit[anahtar] = soz; okuBellek.set(b, kayit);
      soz.catch(function () { var k = okuBellek.get(b); if (k) delete k[anahtar]; });      // cancellations / errors are not cached
    }
    return soz;
  }
  /**
   * Messages with images (sec.gorselYol, else manifest roller.llm.gorsel.yol, else 'oto'; details in gor()):
   *   'oto'  : if OCR is available the images are read first; an image that yields enough text (≥ sec.otoAsgariKarakter, 40) is given to the
   *            model as TEXT, an image without text (photo, drawing) stays an image.   'ocr': always text.   'ikisi': image + OCR text.   'vlm': image only.
   * If the model cannot read images (no mmproj), the remaining images are converted to OCR text as well (yol:'ocr').
   */
  function sohbet(mesajlar, sec) {
    sec = sec || {};
    try { mesajlar = mesajDenetle(mesajlar, sec); } catch (e0) { return Promise.reject(e0); }
    var cagri = function (m) { return gonder('sohbet', { mesajlar: m, secenek: secenekAyikla(sec, ['gorselYol', 'otoAsgariKarakter']) }, { parca: parcaSarici(sec), sinyal: sec.sinyal, ilerleme: sec.ilerleme }); };
    var oku = okuBul(), gorselli = mesajlar.some(function (m) { return m && m.gorseller && m.gorseller.length; });
    var yol = sec.gorselYol || manifestGorYol() || kur.gorYol || 'oto';
    if (!gorselli || !oku || yol === 'vlm') {
      return cagri(mesajlar).catch(function (e) {
        if (!e || e.kod !== 'LLM_GORSEL_YOK' || !oku || !gorselli) throw e;
        return cevir(mesajlar, 'ocr').then(ocrYanit);
      });
    }
    return cevir(mesajlar, yol).then(function (c) {
      return cagri(c.mesajlar).then(function (r) { return isaretle(r, c, c.kalanGorsel ? (c.metinli ? 'ikisi' : 'vlm') : 'ocr'); }, function (e) {
        if (!e || e.kod !== 'LLM_GORSEL_YOK' || !c.kalanGorsel) throw e;
        return cevir(mesajlar, 'ocr').then(ocrYanit);
      });
    });

    /* The model cannot read images (no projector) and the image of the LAST message has no readable text either: the language model is NOT
       called (it has nothing to answer from; a small model used to make up meaningless text here). A fixed, explicit Turkish message is returned. */
    function ocrYanit(c) {
      if (c.sonGorselli && c.sonGorselHarf < 8) {
        var t = GORSEL_MODELI_YOK_METNI;
        if (sec.parca) { try { sec.parca(t); } catch (e) { /* ignore */ } }
        return { metin: t, tokenSn: 0, bitis: 'bitti', iptal: false, yol: 'ocr', okunan: c.okunanlar.join('\n---\n'), gorselModeliYok: true, modelCagrilmadi: true,
          token: { istem: 0, onbellekten: 0, islenen: 0, uretilen: 0 }, sure: { toplamMs: c.okumaMs, okumaMs: c.okumaMs }, baglam: {} };
      }
      return cagri(c.mesajlar).then(function (r) { return isaretle(r, c, 'ocr'); });
    }
    function isaretle(r, c, y) { r.yol = y; r.okunan = c.okunanlar.join('\n---\n'); r.sure = r.sure || {}; r.sure.okumaMs = c.okumaMs; return r; }
    /** Converts the images in the messages to OCR text / appends text according to the chosen path. → {mesajlar, okunanlar, okumaMs, kalanGorsel, metinli} */
    function cevir(liste, y) {
      var t0 = Date.now(), okunanlar = [], kalanGorsel = false, metinli = false, sonGorselli = false, sonGorselHarf = 0, sonIx = liste.length - 1;
      var esik = sec.otoAsgariKarakter != null ? sec.otoAsgariKarakter : 40;
      var okuSec = sec.sinyal ? { sinyal: sec.sinyal } : {};
      return Promise.all(liste.map(function (m, mi) {
        if (!m || !m.gorseller || !m.gorseller.length) return m;
        return Promise.all(m.gorseller.map(function (g) { return gorselBlob(g).then(function (b) { return okuOnbellekli(oku, b, okuSec); }); })).then(function (o) {
          var metin = o.map(function (x) { return (x && x.metin) || ''; }).join('\n---\n').trim();
          okunanlar.push(metin);
          var karakter = metin.replace(/\s+/g, '').length, yeterli = karakter >= esik;
          if (mi === sonIx) { sonGorselli = true; sonGorselHarf = harfSay(metin); }
          if (y === 'oto' && !yeterli) { kalanGorsel = true; return m; }                                   // image without text: goes to the model as an image
          var ek = '\n\n[Eklenen görselden OCR ile okunan metin' + (y === 'ikisi' ? ' (hatalı olabilir)' : '') + ']\n' + (metin || '(okunabilir metin bulunamadı)') + (y === 'ikisi' || !metin ? '' : '\n[Okunan metnin sonu]');
          if (y === 'ikisi') { kalanGorsel = true; if (metin) metinli = true; return { rol: m.rol, icerik: (m.icerik || '') + (metin ? ek : ''), gorseller: m.gorseller }; }
          return { rol: m.rol, icerik: (m.icerik || '') + ek };                                           // 'ocr', or 'oto' + enough text
        });
      })).then(function (m2) {
        if (sec.sinyal && sec.sinyal.aborted) throw hataYap({ kod: 'IPTAL', mesaj: 'İşlem iptal edildi.' });
        return { mesajlar: m2, okunanlar: okunanlar, okumaMs: Date.now() - t0, kalanGorsel: kalanGorsel, metinli: metinli, sonGorselli: sonGorselli, sonGorselHarf: sonGorselHarf };
      });
    }
  }

  /** Schema-constrained extraction, detailed result: {nesne, ham, onarildi, eksik, tokenSn, token, sure, …} */
  function cikarAyrinti(metin, sema, sec) {
    sec = sec || {};
    if (!sema || typeof sema !== 'object') return Promise.reject(hataYap({ kod: 'LLM_GIRDI', mesaj: 'cikar: geçerli bir JSON şeması gerekli.' }));
    var mesajlar = sec.mesajlar || cikarIstemi(metin, sema, sec);
    var onek = JSON.stringify(mesajlar.slice(0, -1)) + JSON.stringify(sema);
    var s = secenekAyikla(sec, ['talimat', 'ornekler', 'mesajlar', 'semaOzetiYaz']);
    s.sema = sema;
    if (s.sicaklik === undefined) s.sicaklik = 0;
    if (!s.onbellekAnahtar) s.onbellekAnahtar = 'cikar:' + kisaIz(onek);
    return gonder('sohbet', { mesajlar: mesajlar, secenek: s }, { parca: parcaSarici(sec), sinyal: sec.sinyal, ilerleme: sec.ilerleme });
  }
  /** The YZ.cikar contract: returns only the object (always from valid JSON). */
  function cikar(metin, sema, sec) {
    return cikarAyrinti(metin, sema, sec).then(function (r) { return r.nesne; });
  }

  function gorselBlob(g) {
    if (typeof Blob !== 'undefined' && g instanceof Blob) return Promise.resolve(g);
    if (typeof ImageBitmap !== 'undefined' && g instanceof ImageBitmap) return Promise.resolve(g);
    if (g && typeof g.convertToBlob === 'function') return g.convertToBlob({ type: 'image/png' }); // OffscreenCanvas
    if (g && typeof g.toBlob === 'function') return new Promise(function (coz, red) { // HTMLCanvasElement
      g.toBlob(function (b) { if (b) coz(b); else red(hataYap({ kod: 'LLM_GORSEL', mesaj: 'Tuval görsele çevrilemedi.' })); }, 'image/png');
    });
    if (g instanceof ArrayBuffer || ArrayBuffer.isView(g)) return Promise.resolve(new Blob([g]));
    return Promise.reject(hataYap({ kod: 'LLM_GORSEL', mesaj: 'Görsel türü desteklenmiyor (Blob, Canvas ya da ImageBitmap verin).' }));
  }

  /**
   * Visual question answering.
   * sec.yol (if absent roller.llm.gorsel.yol from the manifest, else kur.gorYol, else 'oto'):
   *   'vlm'   : the image goes straight to the model (needs an mmproj). Without an mmproj, and with OCR available, it falls back to the 'ocr' path.
   *   'ocr'   : the image is read with OCR (kur.oku / YZ.oku), the model only sees the text. The fastest path and the most reliable one for reading text / numbers; it cannot see picture content (a scene, a chart bar, whether a signature is present).
   *   'ikisi' : OCR text + image are given to the model together (behaves like 'ocr' without an mmproj).
   *   'oto'   : reads first if OCR is available; 'ocr' if the text read is longer than sec.otoAsgariKarakter (40), otherwise (photo, drawing, image without text) 'vlm'.
   * sec: chat options + {yol, azamiKenar, sistem, dil, otoAsgariKarakter}
   * → chat fields + {yol:'vlm'|'ocr'|'ikisi', okunan?, gorseller?, sure:{…, okumaMs?, gorselHazirlikMs?}}
   */
  /** Per-model default from the manifest: roller.llm.gorsel.yol ('oto' | 'vlm' | 'ocr' | 'ikisi') */
  function manifestGorYol() {
    try {
      var a = kur.ayar, r = (a && a.roller && a.roller.llm) || (kur.manifest && kur.manifest.roller && kur.manifest.roller.llm) || (kur.roller && kur.roller.llm) || a;
      return (r && r.gorsel && r.gorsel.yol) || null;
    } catch (e) { return null; }
  }
  /* Number of letters + digits in the OCR output (junk characters such as "| — ." produced on drawings do not count as text) */
  function harfSay(t) { return String(t || '').replace(/[^0-9A-Za-zÇĞİÖŞÜçğıöşü]/g, '').length; }
  var GORSEL_MODELI_YOK_METNI = 'Bu görselde okunabilir yazı bulunamadı. Bu dosyada görsel modeli (projektör) yok; bu yüzden yazı içermeyen görselleri (fotoğraf, çizim, şekil) yorumlayamaz, yalnız görseldeki yazıyı okuyabilir. Böyle görseller hakkında soru sormak için görsel modelini içeren Tam sürümü kullanın.';
  var OCR_SISTEM = 'Aşağıda bir görselden OCR ile okunmuş metin var. Soruyu yalnız bu metne dayanarak, Türkçe ve kısa yanıtla. Metinde yoksa "belgede yok" de.';
  function gor(gorsel, soru, sec) {
    sec = sec || {};
    soru = soru || 'Bu görselde ne var? Kısaca açıkla.';
    var liste = Array.isArray(gorsel) ? gorsel : [gorsel];
    var yol = sec.yol || manifestGorYol() || kur.gorYol || 'oto';
    if (['vlm', 'ocr', 'ikisi', 'oto'].indexOf(yol) < 0) return Promise.reject(hataYap({ kod: 'LLM_GIRDI', mesaj: 'gor: bilinmeyen yol "' + yol + '". Geçerli değerler: oto, vlm, ocr, ikisi.' }));
    var oku = okuBul();
    var sohbetSec = secenekAyikla(sec, ['sistem', 'azamiKenar', 'dil', 'yol', 'otoAsgariKarakter']);
    if (sec.azamiKenar) sohbetSec.gorsel = { azamiKenar: sec.azamiKenar };
    if (sohbetSec.azamiToken === undefined) sohbetSec.azamiToken = 256;
    var cagri = { parca: parcaSarici(sec), sinyal: sec.sinyal, ilerleme: sec.ilerleme };

    return Promise.all(liste.map(gorselBlob)).then(function (bloblar) {
      function okut() {
        var t0 = Date.now();
        var okuSec = sec.dil ? { dil: sec.dil } : {};
        if (sec.sinyal) okuSec.sinyal = sec.sinyal;      // the OCR stage can be cancelled too (otherwise a cancellation would only be noticed once reading had finished)
        return Promise.all(bloblar.map(function (b) { return okuOnbellekli(oku, b, okuSec); })).then(function (okunan) {
          if (sec.sinyal && sec.sinyal.aborted) throw hataYap({ kod: 'IPTAL', mesaj: 'İşlem iptal edildi.' });
          return { metin: okunan.map(function (o) { return (o && o.metin) || ''; }).join('\n---\n').trim(), okumaMs: Date.now() - t0 };
        });
      }
      function metinle(o) {      // OCR text only
        if (!o.metin) return { metin: 'Görselde okunabilir bir metin bulunamadı.', tokenSn: 0, yol: 'ocr', okunan: '', sure: { okumaMs: o.okumaMs } };
        var m2 = [{ rol: 'sistem', icerik: sec.sistem || OCR_SISTEM }, { rol: 'kullanici', icerik: 'Belge metni:\n' + o.metin + '\n\nSoru: ' + soru }];
        return gonder('sohbet', { mesajlar: m2, secenek: secenekAyikla(sohbetSec, ['gorsel']) }, cagri)
          .then(function (r) { r.yol = 'ocr'; r.okunan = o.metin; r.sure = r.sure || {}; r.sure.okumaMs = o.okumaMs; return r; });
      }
      function gorselle(o) {     // image (+ OCR text if any)
        var mesajlar = [];
        if (sec.sistem) mesajlar.push({ rol: 'sistem', icerik: sec.sistem });
        var icerik = o && o.metin ? 'Görselden OCR ile okunan metin (hatalı olabilir):\n' + o.metin + '\n\nGörsele ve bu metne bakarak Türkçe ve kısa yanıtla. Soru: ' + soru : soru;
        mesajlar.push({ rol: 'kullanici', icerik: icerik, gorseller: bloblar });
        return gonder('sohbet', { mesajlar: mesajlar, secenek: sohbetSec }, cagri).then(function (r) {
          r.yol = o && o.metin ? 'ikisi' : 'vlm';
          if (o) { r.okunan = o.metin; r.sure = r.sure || {}; r.sure.okumaMs = o.okumaMs; }
          return r;
        });
      }
      var gorselYok = function (e) { return e && e.kod === 'LLM_GORSEL_YOK'; };
      if (yol === 'ocr' || yol === 'oto' || yol === 'ikisi') {
        if (!oku) {
          if (yol === 'ocr') throw hataYap({ kod: 'LLM_GORSEL_YOK', mesaj: 'Görsel okunamıyor: OCR motoru (YZ.oku) bu sayfada yok.' });
          return gorselle(null);
        }
        return okut().then(function (o) {
          if (yol === 'ocr') return metinle(o);
          var esik = sec.otoAsgariKarakter != null ? sec.otoAsgariKarakter : 40;
          if (yol === 'oto' && o.metin.replace(/\s+/g, '').length >= esik) return metinle(o);
          // 'ikisi' or an image without text: give the model the image as well; without an mmproj answer from the OCR text at hand
          return gorselle(yol === 'ikisi' ? o : null).then(function (r) { if (!r.sure) r.sure = {}; r.sure.okumaMs = o.okumaMs; if (r.okunan === undefined) r.okunan = o.metin; return r; },
            function (e) {
              if (!gorselYok(e)) throw e;
              if (harfSay(o.metin) < 8) return { metin: GORSEL_MODELI_YOK_METNI, tokenSn: 0, yol: 'ocr', okunan: o.metin, gorselModeliYok: true, modelCagrilmadi: true, sure: { okumaMs: o.okumaMs } };
              return metinle(o);
            });
        });
      }
      // 'vlm': no mmproj → the documented fallback path: oku() (OCR) + sohbet()
      return gorselle(null).then(null, function (e) {
        if (!gorselYok(e) || !oku) throw e;
        return okut().then(metinle);
      });
    });
  }

  /** Embedding (only while an embedding model is loaded). → Float32Array[] (L2-normalised). sec: {normalize, sinyal, ilerleme, ayrinti} */
  function gom(metinler, sec) {
    sec = sec || {};
    var tek = typeof metinler === 'string';
    return gonder('gom', { metinler: tek ? [metinler] : metinler, secenek: { normalize: sec.normalize } }, { sinyal: sec.sinyal, ilerleme: sec.ilerleme })
      .then(function (r) { return sec.ayrinti ? r : r.vektorler; });
  }

  /** Plain completion (no template), optional GBNF: sec.dilbilgisi */
  function tamamla(istem, sec) {
    sec = sec || {};
    return gonder('tamamla', { istem: istem, secenek: secenekAyikla(sec) }, { parca: parcaSarici(sec), sinyal: sec.sinyal });
  }

  /** Speed measurement: {istemTokSn, uretimTokSn, istemToken, uretimToken, yuklemeMs, uyumlu, …}. sec: {istemToken, uretimToken, sinyal, ilerleme} */
  function olc(sec) {
    sec = sec || {};
    return gonder('olc', { istemToken: sec.istemToken, uretimToken: sec.uretimToken }, { sinyal: sec.sinyal, ilerleme: sec.ilerleme });
  }

  function tokenSay(metin) {
    return gonder('tokenle', { metin: metin }).then(function (r) { return r.adet; });
  }

  /** Engine state (does not open the engine; {yuklu:false} if it is not open). */
  function durum() {
    if (disGonder) return disGonder('durum', {}, {});
    if (!worker || !baslatSozu) return Promise.resolve({ yuklu: false });
    return baslatSozu.then(function () { return icGonder('durum', {}); }, function () { return { yuklu: false }; });
  }

  /** Evicts the model from memory. If the worker is our own it is closed as well; it is reopened on the next call. */
  function bosalt() {
    if (disGonder) return Promise.resolve(typeof kur.bosalt === 'function' ? kur.bosalt() : disGonder('bosalt', {}, {}));
    if (!worker) return Promise.resolve({ yuklu: false });
    var bitir = function () { if (bizimWorker) kapatIc(); else { baslatSozu = null; bilgi = null; } return { yuklu: false }; };
    return icGonder('bosalt', {}).then(bitir, bitir);
  }

  return {
    baslat: baslat,
    sohbet: sohbet,
    cikar: cikar,
    cikarAyrinti: cikarAyrinti,
    gor: gor,
    gom: gom,
    tamamla: tamamla,
    olc: olc,
    tokenSay: tokenSay,
    durum: durum,
    bosalt: bosalt,
    /** Last 'baslat' reply (synchronous; null if not opened) */
    bilgi: function () { return bilgi; },
    cikarIstemi: cikarIstemi,
    semaOzeti: semaOzeti,
  };
}
