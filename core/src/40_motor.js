/* ---- 40_motor: engine manager --------------------------------------------------------------------------------------
 * Every engine ("motor") runs in its own CLASSIC Blob worker; its code comes from the asset 'rt/<engine>/worker.js' and
 * the worker is started on first use.
 * Protocol (SPEC):  main → worker {id, op, args}   ·   worker → main {id, ev:'ilerleme'|'parca'|'bitti'|'hata', veri}
 *                   (ev: progress | chunk | done | error)
 *   op:'baslat' (start) args {varliklar:{name:Blob}, ayar}   ·   op:'iptal' (cancel) args {hedefId}
 * The manager handles: ids, queueing, progress/chunk forwarding, cancellation (kills a worker that does not answer),
 * error propagation, restart after a crash, shutdown when idle (frees the RAM). */
var motorlar = {}, isSayac = 0;
var ROL_MOTOR = { llm: 'llm', embed: 'enc', imgEmbed: 'enc', ocr: 'ocr' };

function motorAl(ad) {
  var m = motorlar[ad];
  if (!m) m = motorlar[ad] = { ad: ad, tanim: {}, w: null, url: null, durum: 'kapali', baslama: null, bekleyen: {}, kuyruk: [], aktif: 0,
    sayac: null, bilgi: null, cokme: 0, baslatma: 0, sonHata: null, sonKullanim: 0, nesil: 0 };
  return m;
}
function motorDurumYaz(m, d) { if (m.durum !== d) { m.durum = d; durumDegisti(); } }
function isciAdi(m) { return m.tanim.isci || ('rt/' + m.ad + '/worker.js'); }
function workerHatasi(m, veri, is) {
  var mesaj, e;
  if (veri && typeof veri === 'object') mesaj = veri.mesaj || veri.message || JSON.stringify(veri); else mesaj = String(veri);
  if (veri && (veri.kod === 'IPTAL' || veri.ad === 'AbortError' || veri.name === 'AbortError')) return iptalHatasi(mesaj);
  e = hataYap(veri && veri.kod || 'MOTOR_HATA', mesaj, { motor: m.ad, op: is && is.op });
  if (veri && veri.yigin) e.workerYigin = veri.yigin;
  if (veri && veri.ayrinti !== undefined) e.ayrinti = veri.ayrinti;
  return e;
}
function bosSayacKur(m) {
  clearTimeout(m.sayac); m.sayac = null;
  var sure = m.tanim.bosSure !== undefined ? m.tanim.bosSure : AYAR.bosSure;
  if (!m.w || !(sure > 0)) return;
  m.sayac = setTimeout(function () { if (m.w && !m.aktif && !m.kuyruk.length) motorKapat(m, 'bosta'); }, sure);
}
function motorKapat(m, neden, hata) {           // kill the worker; pending jobs end with an error
  clearTimeout(m.sayac); m.sayac = null;
  if (m.bekci) { clearInterval(m.bekci); m.bekci = null; }
  var w = m.w, bek = m.bekleyen;
  m.w = null; m.bekleyen = {}; m.baslama = null; m.bilgi = null; m.nesil++;
  if (w) { w.onmessage = w.onerror = w.onmessageerror = null; try { w.terminate(); } catch (e) {} }
  if (m.url) { try { URL.revokeObjectURL(m.url); } catch (e) {} m.url = null; }
  Object.keys(bek).forEach(function (id) {
    var is = bek[id];
    isBitir(m, is, is.iptalIstendi ? iptalHatasi() : (hata || hataYap('MOTOR_KAPANDI', '“' + m.ad + '” motoru kapatıldı; iş tamamlanamadı.', { motor: m.ad, op: is.op })));
  });
  m.durum = 'kapali';
  yay('motor', { motor: m.ad, olay: neden || 'kapandi', hata: hata || null });
  durumDegisti();
}
function motorCoktu(m, mesaj) {
  m.cokme++;
  var e = hataYap('MOTOR_COKTU', '“' + m.ad + '” motoru beklenmedik biçimde durdu' + (mesaj ? ': ' + mesaj : '') + '. Sonraki çağrıda yeniden başlatılacak.', { motor: m.ad });
  m.sonHata = e.message;
  motorKapat(m, 'coktu', e);
}
function isBitir(m, is, hata, veri) {
  if (is.bitti) return;
  is.bitti = true;
  clearTimeout(is.iptalSayac); clearTimeout(is.zamanSayac);
  if (is.sinyal && is.iptalDinle) is.sinyal.removeEventListener('abort', is.iptalDinle);
  delete m.bekleyen[is.id];
  if (hata) is.red(hata); else is.coz(veri);
}
/* Liveness watchdog: if a worker with pending jobs sends NO message at all (progress/chunk/reply) for AYAR.hareketsizMs
 * (default 3 min; three times that for 'baslat'), it is considered silently dead: it is killed, pending jobs end with
 * MOTOR_COKTU and the next call starts it again. If the tab was throttled/suspended (the watchdog's own ticks were late
 * too) the clock restarts. 0 → off. */
function bekciKur(m) {
  if (m.bekci) return;
  var adim = Math.max(250, Math.min(5000, (AYAR.hareketsizMs || 0) / 4)), sonVurus = Date.now();
  if (!(AYAR.hareketsizMs > 0)) return;
  m.bekci = setInterval(function () {
    var simdi = Date.now(), idler = Object.keys(m.bekleyen), sinir = AYAR.hareketsizMs;
    if (!m.w || !idler.length || !(sinir > 0)) { clearInterval(m.bekci); m.bekci = null; return; }
    if (simdi - sonVurus > adim * 3) m.sonMesaj = simdi;          // the timer was stalled too: returning from suspension
    sonVurus = simdi;
    if (idler.some(function (id) { return m.bekleyen[id].op === 'baslat'; })) sinir *= 3;
    if (simdi - m.sonMesaj > sinir) {
      clearInterval(m.bekci); m.bekci = null;
      motorCoktu(m, Math.round(sinir / 1000) + ' sn boyunca yanıt vermedi (worker sessizce kapanmış olabilir)');
    }
  }, adim);
}
function mesajGeldi(m, w, olayi) {
  if (m.w !== w) return;
  m.sonMesaj = Date.now();
  var d = olayi.data, is;
  if (!d || typeof d !== 'object') return;
  is = d.id !== undefined ? m.bekleyen[d.id] : null;
  if (!is) { if (d.ev === 'gunluk') yay('gunluk', { motor: m.ad, veri: d.veri }); return; }   // no owner (e.g. the reply to a cancel) → ignore
  if (d.ev === 'ilerleme') {
    if (is.sec.ilerleme) { try { is.sec.ilerleme(d.veri); } catch (e) { gecHata(e); } }
    yay('ilerleme', { kaynak: 'motor', motor: m.ad, op: is.op, id: is.id, veri: d.veri });
  } else if (d.ev === 'parca') {
    if (is.sec.parca) { try { is.sec.parca(d.veri); } catch (e) { gecHata(e); } }
  } else if (d.ev === 'bitti') isBitir(m, is, null, d.veri);
  else if (d.ev === 'hata') isBitir(m, is, is.iptalIstendi ? iptalHatasi() : workerHatasi(m, d.veri, is));
}
function gonder(m, op, args, sec) {              // send one job to the running worker → Promise
  sec = sec || {};
  var is = { id: 'i' + (++isSayac), op: op, sec: sec, sinyal: sec.sinyal, bitti: false };
  var soz = new Promise(function (c, r) { is.coz = c; is.red = r; });
  m.bekleyen[is.id] = is;
  if (is.sinyal) {
    is.iptalDinle = function () {
      if (is.bitti || is.iptalIstendi) return;
      is.iptalIstendi = true;
      var w = m.w;
      try { if (w) w.postMessage({ id: 'i' + (++isSayac), op: 'iptal', args: { hedefId: is.id } }); } catch (e) {}
      var bekle = m.tanim.iptalBekle !== undefined ? m.tanim.iptalBekle : AYAR.iptalBekle;
      is.iptalSayac = setTimeout(function () {    // the worker ignored the cancel → force it down (restarted on the next call)
        if (!is.bitti && m.w === w) { m.sonHata = 'İptal isteğine ' + bekle + ' ms içinde yanıt gelmedi; motor yeniden başlatılacak.'; motorKapat(m, 'iptal-zorla'); }
      }, bekle);
    };
    if (is.sinyal.aborted) setTimeout(is.iptalDinle, 0); else is.sinyal.addEventListener('abort', is.iptalDinle);
  }
  if (sec.zamanAsimi > 0) is.zamanSayac = setTimeout(function () {
    if (!is.bitti) { var e = hataYap('ZAMAN_ASIMI', '“' + m.ad + '” motoru ' + sec.zamanAsimi + ' ms içinde yanıt vermedi (' + op + ').', { motor: m.ad, op: op }); m.sonHata = e.message; motorKapat(m, 'zaman-asimi', e); }
  }, sec.zamanAsimi);
  if (Object.keys(m.bekleyen).length === 1) m.sonMesaj = Date.now();
  bekciKur(m);
  try { m.w.postMessage({ id: is.id, op: op, args: args === undefined ? {} : args }, sec.transfer || []); }
  catch (e) { isBitir(m, is, hataYap('MOTOR_HATA', '“' + m.ad + '” motoruna veri gönderilemedi: ' + e.message, { motor: m.ad, op: op })); }
  return soz;
}
function varsayilanVarliklar(m) {                 // engine without a definition: everything under 'rt/<engine>/' (except worker.js) + the files of the roles bound to this engine
  var on = 'rt/' + m.ad + '/', isci = isciAdi(m), c = {}, man = manifestAl();
  varlik.liste().forEach(function (v) { if (v.ad.indexOf(on) === 0 && v.ad !== isci && v.kaynak) c[v.ad] = v.ad; });
  var rolleri = motorRolleri(m);
  rolleri.forEach(function (r) {
    // files at hand are passed; a missing file is requested from the user only if the engine has a SINGLE role (so one role cannot block the other in a multi-role engine)
    rolDosyalari(man.roller[r]).forEach(function (ad) { if (varlikNerede(ad) || rolleri.length === 1) c[ad] = ad; });
  });
  return c;
}
function motorRolleri(m) {
  var man = manifestAl();
  return Object.keys(man.roller).filter(function (r) { return man.roller[r] && (ROL_MOTOR[r] === undefined ? r : ROL_MOTOR[r]) === m.ad; });
}
function varsayilanAyar(m) {                      // {roller, surum} + (if the engine has a single role) that role's fields at top level
  var man = manifestAl(), rolleri = motorRolleri(m), a = {}, k, r;
  if (rolleri.length === 1) { r = man.roller[rolleri[0]]; for (k in r) a[k] = r[k]; }
  a.roller = man.roller; a.surum = man.surum || SURUM;
  return a;
}
function motorGirdileri(m) {                      // → Promise<{varliklar:{name:Blob}, ayar}>  (the 'baslat' arguments)
  var t = m.tanim, man = manifestAl();
  return Promise.resolve(typeof t.varliklar === 'function' ? t.varliklar(man, YZ) : (t.varliklar || varsayilanVarliklar(m))).then(function (liste) {
    var harita = {}, adlar, cikti = {}, biten = 0;
    if (Array.isArray(liste)) liste.forEach(function (ad) { if (ad) harita[ad] = ad; }); else harita = liste || {};
    adlar = Object.keys(harita).filter(function (k) { return harita[k] != null; });
    return Promise.all(adlar.map(function (k) {
      var deger = harita[k];
      var s = deger instanceof Blob ? Promise.resolve(deger) : varlikAl(deger, { sor: t.sor !== false && deger.indexOf('rt/') !== 0 });
      return s.then(function (b) {
        cikti[k] = b; biten++;
        yay('ilerleme', { kaynak: 'motor', motor: m.ad, op: 'baslat', veri: { asama: 'varlik', ad: k, biten: biten, toplam: adlar.length } });
      });
    })).then(function () {
      return Promise.resolve(typeof t.ayar === 'function' ? t.ayar(man, YZ) : (t.ayar || varsayilanAyar(m)));
    }).then(function (ayar) { return { varliklar: cikti, ayar: ayar }; });
  });
}
/* Is the engine's runtime (rt/<engine>/worker.js + wasm) present? Checked BEFORE the user is asked for model files:
 * asking for a model without a runtime is pointless (the user supplies the files and the call still ends with MOTOR_YOK). → Promise<worker Blob> */
function calismaZamani(m) {
  var isci = isciAdi(m);
  return varlikAl(isci, { sor: false }).catch(function (e) {
    if (e && (e.kod === 'YUK_BOZUK' || e.kod === 'DEPO_BOZUK')) throw hataYap('MOTOR_YOK', '“' + m.ad + '” motoru başlatılamıyor: ' + e.message, { motor: m.ad, neden: e.kod });
    throw hataYap('MOTOR_YOK', '“' + m.ad + '” motoru bu dosyada yok (' + isci + ' gömülü değil ve model deposunda bulunamadı). ' +
      'Bu dosya modelleri tarayıcının model deposundan bekliyor: tam dosyayı bu bilgisayarda bir kez açın ya da Göm sekmesinden model ekleyin.', { motor: m.ad });
  }).then(function (blob) {
    if (m.tanim.varliklar) return blob;           // an engine that supplies its own asset list reports what is missing itself
    var rl = motorRolleri(m), mr = manifestAl().roller;
    if (rl.length && rl.every(function (r) { return mr[r] && mr[r].tur === 'statik'; })) return blob;   // pure-JS static embedding needs no wasm
    var on = 'rt/' + m.ad + '/', mv = manifestAl().varliklar, bozuk = null, var_ = 0, yok = [];
    Object.keys(mv).concat(Object.keys(G)).forEach(function (ad) {
      if (ad.indexOf(on) !== 0 || ad === isci) return;
      if (varlikNerede(ad)) var_++; else { if (yok.indexOf(ad) < 0) yok.push(ad); if (G[ad] && G[ad].hata) bozuk = ad; }
    });
    if (bozuk) throw hataYap('MOTOR_YOK', '“' + m.ad + '” motoru başlatılamıyor: “' + bozuk + '” bu dosyada gömülü ama bozuk (' + G[bozuk].hata.message + ').', { motor: m.ad, neden: 'YUK_BOZUK' });
    if (yok.length && !var_) throw hataYap('MOTOR_YOK', '“' + m.ad + '” motorunun çalışma zamanı eksik (' + yok.join(', ') + ' gömülü değil ve model deposunda bulunamadı).', { motor: m.ad });
    return blob;
  });
}
function motorBaslat(m) {
  if (m.w && m.durum !== 'aciliyor') return Promise.resolve(m);
  if (m.baslama) return m.baslama;
  var nesil = ++m.nesil, t = m.tanim;
  motorDurumYaz(m, 'aciliyor');
  m.baslatma++;
  var soz = calismaZamani(m).then(function (isciBlob) {
    return (m.elle ? Promise.resolve(m.elle) : motorGirdileri(m)).then(function (girdi) {
      if (m.nesil !== nesil) throw hataYap('MOTOR_KAPANDI', '“' + m.ad + '” motoru açılırken kapatıldı.', { motor: m.ad });
      var blob = isciBlob.type === 'text/javascript' ? isciBlob : new Blob([isciBlob], { type: 'text/javascript' });
      var w;
      m.url = URL.createObjectURL(blob);
      try { w = new Worker(m.url, { name: 'yz-' + m.ad }); }
      catch (e) { throw hataYap('MOTOR_HATA', '“' + m.ad + '” motoru başlatılamadı (worker açılamadı): ' + e.message, { motor: m.ad }); }
      m.w = w;
      w.onmessage = function (o) { mesajGeldi(m, w, o); };
      w.onerror = function (o) { if (o && o.preventDefault) o.preventDefault(); if (m.w === w) motorCoktu(m, o && o.message ? o.message + (o.lineno ? ' (satır ' + o.lineno + ')' : '') : 'worker betiği yüklenemedi ya da yakalanmamış hata'); };
      w.onmessageerror = function () { if (m.w === w) motorCoktu(m, 'worker iletisi okunamadı'); };
      return gonder(m, 'baslat', { varliklar: girdi.varliklar, ayar: girdi.ayar }, { zamanAsimi: t.baslatZamanAsimi || 0 });
    });
  }).then(function (bilgi) {
    m.baslama = null; m.bilgi = bilgi === undefined ? null : bilgi; m.sonHata = null;
    motorDurumYaz(m, 'hazir');
    yay('motor', { motor: m.ad, olay: 'acildi', bilgi: m.bilgi });
    return m;
  }, function (e) {
    m.baslama = null; m.sonHata = e && e.message;
    if (m.nesil === nesil) { if (m.w) motorKapat(m, 'baslatilamadi'); else motorDurumYaz(m, 'kapali'); }
    throw e;
  });
  m.baslama = soz;
  return soz;
}
function pompa(m) {
  var sirali = m.tanim.sirali !== false;
  while (m.kuyruk.length && !(sirali && m.aktif > 0)) (function (is) {
    m.aktif++;
    clearTimeout(m.sayac); m.sayac = null;
    is.basladi = true;
    motorBaslat(m).then(function () {
      if (is.iptal) throw iptalHatasi();
      motorDurumYaz(m, 'mesgul');
      return gonder(m, is.op, is.args, is.sec);
    }).then(function (v) { bitir(null, v); }, function (e) { bitir(e); });
    function bitir(e, v) {
      m.aktif--; m.sonKullanim = Date.now();
      if (is.sinyal && is.kuyrukDinle) is.sinyal.removeEventListener('abort', is.kuyrukDinle);
      if (m.w && !m.aktif) motorDurumYaz(m, 'hazir');
      if (e) is.red(e); else is.coz(v);
      if (!m.aktif && !m.kuyruk.length) bosSayacKur(m);
      pompa(m);
    }
  })(m.kuyruk.shift());
}
var motor = {
  /** Define/update an engine. tanim: {isci (worker asset), roller:[…], varliklar:(manifest,YZ)→{localName:assetName|Blob}|[names], ayar:(manifest,YZ)→object|object,
   *  bosSure (idle ms; 0=never), iptalBekle (cancel grace ms), sirali (serial, true), sor (true: ask the user for a missing model file), baslatZamanAsimi (start timeout ms)} */
  tanimla: function (ad, tanim) {
    var m = motorAl(ad), k;
    tanim = tanim || {};
    for (k in tanim) m.tanim[k] = tanim[k];
    if (tanim.roller) tanim.roller.forEach(function (r) { ROL_MOTOR[r] = ad; });
    durumDegisti();
    return motor;
  },
  /** Role → engine mapping (motorAd null: the role needs no worker, e.g. pure-JS static embedding). */
  rolAta: function (rol, motorAd) { ROL_MOTOR[rol] = motorAd; durumDegisti(); return motor; },
  rolMotoru: function (rol) { return ROL_MOTOR[rol]; },
  /** Call the engine (starting it if needed) → Promise<data>. sec: {ilerleme(data) progress, parca(data) chunk, sinyal:AbortSignal, transfer:[…], zamanAsimi:ms timeout} */
  cagir: function (ad, op, args, sec) {
    var m = motorAl(ad);
    sec = sec || {};
    if (op === 'baslat') {                        // when the client sends 'baslat' itself: the manager starts the engine (the worker never gets it twice); the client's assets/settings win
      if (args && args.varliklar && Object.keys(args.varliklar).length && !m.w && !m.baslama) m.elle = { varliklar: args.varliklar, ayar: args.ayar && Object.keys(args.ayar).length ? args.ayar : varsayilanAyar(m) };
      return motor.baslat(ad);
    }
    return new Promise(function (coz, red) {
      var is = { op: op, args: args, sec: sec, sinyal: sec.sinyal, coz: coz, red: red };
      if (is.sinyal) {
        if (is.sinyal.aborted) return red(iptalHatasi());
        is.kuyrukDinle = function () {            // remove a job that has not reached the worker yet from the queue
          var k = m.kuyruk.indexOf(is);
          if (k >= 0) { m.kuyruk.splice(k, 1); red(iptalHatasi()); } else if (is.basladi) is.iptal = true;
        };
        is.sinyal.addEventListener('abort', is.kuyrukDinle);
      }
      m.kuyruk.push(is);
      pompa(m);
    });
  },
  /** Resolves the 'baslat' arguments (by the manager's rules) → Promise<{varliklar:{name:Blob}, ayar}> */
  girdiler: function (ad) { return motorGirdileri(motorAl(ad)); },
  /** Start ahead of time (warm-up) → Promise<reply to baslat> */
  baslat: function (ad) { var m = motorAl(ad); clearTimeout(m.sayac); return motorBaslat(m).then(function () { if (!m.aktif && !m.kuyruk.length) bosSayacKur(m); return m.bilgi; }); },
  /** Shut the worker down and free its memory (all engines when ad is omitted). Running jobs fail with MOTOR_KAPANDI. */
  bosalt: function (ad) {
    (ad ? [ad] : Object.keys(motorlar)).forEach(function (a) { var m = motorlar[a]; if (m && (m.w || m.baslama)) motorKapat(m, 'bosaltildi'); });
  },
  var: function (ad) { return !!varlikNerede(isciAdi(motorAl(ad))); },
  /** {ad, durum:'kapali'|'aciliyor'|'hazir'|'mesgul' (off|starting|ready|busy), var, yuklu, bekleyen, cokme, baslatma, sonHata, bilgi} (all engines when ad is omitted) */
  durum: function (ad) {
    function bir(m) {
      return { ad: m.ad, durum: m.durum, var: !!varlikNerede(isciAdi(m)), yuklu: !!m.w && m.durum !== 'aciliyor', bekleyen: m.kuyruk.length + m.aktif,
        cokme: m.cokme, baslatma: m.baslatma, sonHata: m.sonHata, sonKullanim: m.sonKullanim, bilgi: m.bilgi };
    }
    if (ad) return bir(motorAl(ad));
    var c = {};
    Object.keys(motorlar).forEach(function (a) { c[a] = bir(motorlar[a]); });
    return c;
  },
  ayar: function (a) { for (var k in a) AYAR[k] = a[k]; return motor; }
};
