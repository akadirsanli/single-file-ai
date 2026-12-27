/* ---------- mock (demo) YZ: installed only when the real kernel is absent ----------
   Imitates the whole public API of the spec without any model, with crude but consistent behaviour.
   Embedding = a hashed bag of character trigrams, so classification/matching really works by word similarity. */
function sahteKur(YZ) {
  var ayar = { gecikme: 28, hazirSure: 500, hata: null, karisiklik: false };
  var dinleyiciler = { ilerleme: [], durum: [] };
  var modeller = {};
  var roller = {
    llm: { 'var': true, yuklu: false, id: N('deneme-llm (sahte)'), bayt: 1447034, n_ctx: 4096, mmproj: false },
    embed: { 'var': true, yuklu: false, id: N('deneme-gomme-96 (sahte)'), bayt: 412000, boyut: 96, tur: 'statik' },
    imgEmbed: { 'var': false, yuklu: false },
    ocr: { 'var': true, yuklu: false, id: N('deneme-ocr tur+eng (sahte)'), bayt: 5242880, diller: ['tur', 'eng'] }
  };
  function yay(ad, veri) { (dinleyiciler[ad] || []).slice().forEach(function (f) { try { f(veri); } catch (e) { } }); }
  function bekle(ms, sinyal) {
    return new Promise(function (coz, red) {
      if (sinyal && sinyal.aborted) return red(iptalHatasi());
      var t = setTimeout(function () { coz(); }, ms);
      if (sinyal) sinyal.addEventListener('abort', function () { clearTimeout(t); red(iptalHatasi()); }, { once: true });
    });
  }
  function iptalHatasi() { var e = new Error(L('İşlem iptal edildi')); e.name = 'AbortError'; return e; }
  function kullan(rol) {
    var r = roller[rol];
    if (!r || !r['var']) return Promise.reject(new Error(L('Bu yetenek kapalı: "{0}" modeli bu dosyaya gömülmemiş.', rol)));
    if (ayar.hata) return Promise.reject(new Error(ayar.hata));
    if (r.yuklu) return Promise.resolve();
    return bekle(Math.min(300, ayar.gecikme * 8)).then(function () { r.yuklu = true; yay('durum', YZ.durum()); });
  }
  var B = 96;
  function kucuk(s) { return String(s == null ? '' : s).toLocaleLowerCase(YEREL); }
  function karma(s) { var x = 2166136261; for (var i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; }
  function gomTek(metin) {
    var v = new Float32Array(B), t = ' ' + kucuk(metin).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ', i;
    function koy(s, agirlik) { var k = karma(s); v[k % B] += ((k >>> 16) & 1 ? 1 : -1) * agirlik; }
    for (i = 0; i + 3 <= t.length; i++) koy(t.substr(i, 3), 1);
    t.trim().split(' ').forEach(function (w) { if (w) koy('#' + w, 2); });
    var n = 0; for (i = 0; i < B; i++) n += v[i] * v[i];
    n = Math.sqrt(n) || 1; for (i = 0; i < B; i++) v[i] /= n;
    return v;
  }
  function ic(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
  function gorselBoyut(g) {
    if (g && g.width && g.height) return Promise.resolve({ w: g.width, h: g.height });
    if (g instanceof Blob && pencere.createImageBitmap) return pencere.createImageBitmap(g).then(function (b) { var o = { w: b.width, h: b.height }; if (b.close) b.close(); return o; }, function () { return { w: 800, h: 600 }; });
    return Promise.resolve({ w: 800, h: 600 });
  }
  function knnTahmin(model, vektor) {
    var puan = {}, komsu = model.vektorler.map(function (v, i) { return { i: i, s: ic(v, vektor) }; }).sort(function (a, b) { return b.s - a.s; }).slice(0, Math.min(5, model.vektorler.length));
    komsu.forEach(function (k) { var e = model.etiketlerOrnek[k.i]; puan[e] = (puan[e] || 0) + Math.max(0, k.s) + 1e-6; });
    var top = 0; model.etiketler.forEach(function (e) { top += puan[e] || 0; });
    var hepsi = model.etiketler.map(function (e) { return { etiket: e, skor: (puan[e] || 0) / (top || 1) }; }).sort(function (a, b) { return b.skor - a.skor; });
    return { etiket: hepsi[0].etiket, skor: hepsi[0].skor, hepsi: hepsi };
  }
  function semadanUret(sema, metin) {
    sema = sema || {};
    if (sema['enum']) { var bul = sema['enum'].filter(function (e) { return kucuk(metin).indexOf(kucuk(e)) >= 0; })[0]; return bul !== undefined ? bul : sema['enum'][0]; }
    if (sema.type === 'object' || sema.properties) { var o = {}; Object.keys(sema.properties || {}).forEach(function (k) { o[k] = semadanUret(sema.properties[k], metin, k); }); return o; }
    if (sema.type === 'array') return [semadanUret(sema.items || { type: 'string' }, metin)];
    if (sema.type === 'number' || sema.type === 'integer') {
      var m = (DIL === 'tr' ? /[-+]?\d[\d.]*(?:,\d+)?/ : /[-+]?\d[\d,]*(?:\.\d+)?/).exec(metin || ''); if (!m) return 0;
      var x = DIL === 'tr' ? parseFloat(m[0].replace(/\./g, '').replace(',', '.')) : parseFloat(m[0].replace(/,/g, '')); return sema.type === 'integer' ? Math.round(x) : x;
    }
    if (sema.type === 'boolean') return (DIL === 'tr' ? /evet|var|true|şüpheli/i : /evet|var|true|şüpheli|\byes\b|suspicious/i).test(metin || '');
    var t = /\d{1,2}[./]\d{1,2}[./]\d{2,4}/.exec(metin || '');
    if ((DIL === 'tr' ? /tarih/i : /tarih|date/i).test(sema.description || '') && t) return t[0];
    return String(metin || '').split(/\s+/).slice(0, 3).join(' ');
  }

  YZ.sahte = true;
  YZ.sahteAyar = ayar;
  YZ.hazir = new Promise(function (coz) {
    var adimSay = 8, i = 0;
    (function ileri() {
      i++; yay('ilerleme', { oran: i / adimSay, ad: i < 5 ? 'm/deneme/model.gguf' : 'rt/enc/worker.js' });
      if (i >= adimSay) coz(); else setTimeout(ileri, ayar.hazirSure / adimSay);
    })();
  });
  YZ.olay = function (ad, fn) { (dinleyiciler[ad] = dinleyiciler[ad] || []).push(fn); return function () { var d = dinleyiciler[ad], k = d.indexOf(fn); if (k >= 0) d.splice(k, 1); }; };
  YZ.durum = function () {
    var kopya = {}; Object.keys(roller).forEach(function (k) { kopya[k] = Object.assign({}, roller[k]); if (kopya[k].id) kopya[k].id = L(kopya[k].id); });
    var yuklu = 0; Object.keys(roller).forEach(function (k) { if (roller[k].yuklu) yuklu += roller[k].bayt || 0; });
    return { surum: '1.0.0', roller: kopya, cihaz: { webgpu: !!navigator.gpu, cekirdek: navigator.hardwareConcurrency || null, isParcacigi: 1, simd: true }, bellek: { tahminiBayt: yuklu * 1.3 } };
  };
  YZ.yukle = function (rol) { return kullan(rol); };
  YZ.bosalt = function (rol) { if (roller[rol]) roller[rol].yuklu = false; yay('durum', YZ.durum()); return Promise.resolve(); };
  YZ.gom = function (metinler) { return kullan('embed').then(function () { return [].concat(metinler).map(gomTek); }); };
  YZ.benzerlik = function (a, b) { return Promise.resolve(ic(a, b)); };
  YZ.esle = function (sorgular, adaylar, s) {
    s = s || {};
    return kullan('embed').then(function () {
      var av = adaylar.map(gomTek);
      return [].concat(sorgular).map(function (q) {
        var qv = gomTek(q);
        return av.map(function (v, i) { return { i: i, skor: ic(qv, v) }; }).sort(function (a, b) { return b.skor - a.skor; })
          .filter(function (x) { return s.esik == null || x.skor >= s.esik; }).slice(0, s.k || 1);
      });
    });
  };
  YZ.siniflandir = function (metin, hedef, s) {
    s = s || {};
    return kullan('embed').then(function () {
      var liste = [].concat(metin), model = null, ev;
      if (hedef && !Array.isArray(hedef) && hedef.model) { model = modeller[hedef.model]; if (!model) throw new Error(L('Öğretilmiş model bulunamadı: {0}', hedef.model)); }
      else {
        var etiketler = hedef || [];
        ev = etiketler.map(function (e, i) { var ac = s.aciklamalar; ac = ac ? (Array.isArray(ac) ? ac[i] : ac[e]) : ''; return gomTek(e + ' ' + (ac || '')); });
      }
      return liste.map(function (m) {
        var v = gomTek(m);
        if (model) return knnTahmin(model, v);
        var us = ev.map(function (x) { return Math.exp(ic(v, x) * 8); }), top = us.reduce(function (a, b) { return a + b; }, 0) || 1;
        var hepsi = hedef.map(function (e, i) { return { etiket: e, skor: us[i] / top }; }).sort(function (a, b) { return b.skor - a.skor; });
        return { etiket: hepsi[0] ? hepsi[0].etiket : null, skor: hepsi[0] ? hepsi[0].skor : 0, hepsi: hepsi };
      });
    });
  };
  YZ.ogret = function (ad, ornekler, s) {
    s = s || {};
    return kullan('embed').then(function () { return bekle(60); }).then(function () {
      if (!ornekler || ornekler.length < 2) throw new Error(L('Eğitim için en az 2 örnek gerekir.'));
      var etiketler = []; ornekler.forEach(function (o) { if (etiketler.indexOf(o.etiket) < 0) etiketler.push(o.etiket); });
      var model = { ad: ad, yontem: s.yontem || 'knn', n: ornekler.length, etiketler: etiketler, tarih: new Date().toISOString(),
        vektorler: ornekler.map(function (o) { return gomTek(o.metin); }), etiketlerOrnek: ornekler.map(function (o) { return o.etiket; }) };
      var dogru = 0, kar = etiketler.map(function () { return etiketler.map(function () { return 0; }); });
      for (var i = 0; i < model.n; i++) {
        var alt = { etiketler: etiketler, vektorler: model.vektorler.filter(function (_, j) { return j !== i; }), etiketlerOrnek: model.etiketlerOrnek.filter(function (_, j) { return j !== i; }) };
        var th = knnTahmin(alt, model.vektorler[i]).etiket;
        kar[etiketler.indexOf(model.etiketlerOrnek[i])][etiketler.indexOf(th)]++;
        if (th === model.etiketlerOrnek[i]) dogru++;
      }
      model.dogruluk = dogru / model.n; modeller[ad] = model;
      var sonuc = { ad: ad, n: model.n, dogruluk: model.dogruluk };
      if (ayar.karisiklik) { sonuc.etiketler = etiketler.slice(); sonuc.karisiklik = kar; }
      return sonuc;
    });
  };
  YZ.modeller = function () { return Promise.resolve(Object.keys(modeller).map(function (k) { var m = modeller[k]; return { ad: m.ad, n: m.n, etiketler: m.etiketler.slice(), yontem: m.yontem, dogruluk: m.dogruluk, tarih: m.tarih }; })); };
  YZ.modelSil = function (ad) { delete modeller[ad]; return Promise.resolve(); };
  YZ.modelDisaAktar = function (ad) {
    var m = modeller[ad]; if (!m) return Promise.reject(new Error(L('Model bulunamadı: {0}', ad)));
    return Promise.resolve(Object.assign({ bicim: 'yz-ogrenme-sahte-1' }, m, { vektorler: m.vektorler.map(function (v) { return Array.prototype.slice.call(v); }) }));
  };
  YZ.modelIceAktar = function (json) {
    var m = typeof json === 'string' ? JSON.parse(json) : json;
    if (!m || !m.ad || !Array.isArray(m.vektorler)) return Promise.reject(new Error(L('Geçersiz model dosyası.')));
    m = Object.assign({}, m, { vektorler: m.vektorler.map(function (v) { return Float32Array.from(v); }) });
    modeller[m.ad] = m; return Promise.resolve({ ad: m.ad, n: m.n });
  };
  YZ.kumele = function (metinler, s) {
    s = s || {};
    return kullan('embed').then(function () {
      var esik = s.esik == null ? 0.35 : s.esik, kumeler = [];
      metinler.forEach(function (m, i) {
        var v = gomTek(m), en = null, enS = esik;
        kumeler.forEach(function (k) { var x = ic(k.v, v); if (x >= enS) { enS = x; en = k; } });
        if (en) en.uyeler.push(i); else kumeler.push({ v: v, uyeler: [i], ornek: m });
      });
      return kumeler.map(function (k, i) { return { kume: i, uyeler: k.uyeler, ornek: k.ornek }; });
    });
  };
  YZ.yonlendir = function (metin, rotalar) {
    return kullan('embed').then(function () {
      var v = gomTek(metin), en = { ad: null, skor: -1 };
      rotalar.forEach(function (r) {
        var ornekler = (r.ornekler && r.ornekler.length) ? r.ornekler : [r.aciklama || r.ad];
        ornekler.forEach(function (o) { var x = ic(v, gomTek(o)); if (x > en.skor) en = { ad: r.ad, skor: x }; });
      });
      return en;
    });
  };
  YZ.sohbet = function (mesajlar, s) {
    s = s || {};
    return kullan('llm').then(function () {
      var son = mesajlar.filter(function (m) { return m.rol === 'kullanici'; }).pop() || { icerik: '' };
      var sistem = mesajlar.filter(function (m) { return m.rol === 'sistem'; }).map(function (m) { return m.icerik; }).join('\n');
      var gorselSay = (son.gorseller || []).length, soru = String(son.icerik || '').trim();
      var metin = L('Bu, deneme kipindeki **sahte** yanıttır; gerçek model bu dosyada yok.\n\nSorunuz: "{0}"\n\n', soru.length > 120 ? soru.slice(0, 120) + '…' : soru) +
        L('- Sistem istemi {0} karakter{1}.\n', sistem.length, /Araç bağlamı|Tool context/.test(sistem) ? L(' (araç bağlamı dahil)') : '') +
        L('- Konuşmada {0} ileti var{1}.\n', mesajlar.length, gorselSay ? L(', son iletide {0} görsel', gorselSay) : '') +
        L('- Yanıt akış halinde, parça parça gelir.\n\nÖrnek çıktı:\n```json\n{"kategori": "havale", "tutar": 1250.5}\n```\nBaşka bir isteğiniz var mı?');
      var parcalar = metin.match(/\s*\S+/g) || [], azami = s.azamiToken || 512, i = 0, t0 = performance.now(), cikti = '';
      function adim() {
        if (i >= parcalar.length || i >= azami) return { metin: cikti, tokenSn: i / Math.max(0.001, (performance.now() - t0) / 1000) };
        return bekle(ayar.gecikme, s.sinyal).then(function () { var p = parcalar[i++]; cikti += p; if (s.parca) s.parca(p); return adim(); });
      }
      return bekle(ayar.gecikme * 4, s.sinyal).then(adim);
    });
  };
  YZ.cikar = function (metin, sema) { return kullan('llm').then(function () { return bekle(ayar.gecikme * 2); }).then(function () { return semadanUret(sema, String(metin || '')); }); };
  YZ.oku = function (gorsel) {
    return kullan('ocr').then(function () { return gorselBoyut(gorsel); }).then(function (b) {
      return bekle(ayar.gecikme * 6).then(function () {
        var ham = DIL === 'tr' ? ['T.C. ÖRNEK BANKASI A.Ş.', 'DEKONT / İŞLEM FİŞİ', 'Tarih: 14.03.2025  Saat: 10:42', 'Gönderen: AHMET YILMAZ', 'Alıcı: ÖRNEK İNŞAAT LTD. ŞTİ.', 'Tutar: 125.000,00 TL', 'Açıklama: Fatura ödemesi 2025/117']
          : ['EXAMPLE BANK INC.', 'PAYMENT RECEIPT', 'Date: 03/14/2025  Time: 10:42', 'Sender: JOHN SMITH', 'Recipient: EXAMPLE CONSTRUCTION LLC', 'Amount: 125,000.00 USD', 'Description: Invoice payment 2025/117'];
        var kelimeler = [], sol = b.w * 0.08, sy = b.h * 0.085;
        var satirlar = ham.map(function (m, i) {
          var y = b.h * 0.1 + i * b.h * 0.115, g = Math.min(b.w * 0.84, m.length * b.w * 0.028), x = sol;
          m.split(/\s+/).forEach(function (k) { var kg = g * (k.length + 1) / (m.length + 1); kelimeler.push({ metin: k, kutu: [x, y, Math.max(2, kg - b.w * 0.012), sy], guven: 0.9 }); x += kg; });
          return { metin: m, kutu: [sol, y, g, sy], guven: 0.97 - i * 0.03 };
        });
        return { metin: ham.join('\n'), satirlar: satirlar, kelimeler: kelimeler };
      });
    });
  };
  YZ.gor = function (gorsel, soru) { return kullan('llm').then(function () { return bekle(ayar.gecikme * 6); }).then(function () { return { metin: L('Sahte görsel yanıtı: "{0}" sorusu için görselde bir dekont görünüyor.', soru) }; }); };
  YZ.gorselGom = function () { return Promise.reject(new Error(L('Bu yetenek kapalı: görüntü gömme modeli bu dosyaya gömülmemiş.'))); };
  /* Pipeline: a bare imitation of skills/src/07-hat.js (same field names: X_skor, _hata:{adim,tur,ad,mesaj}; on cancel, partial results + ozet.iptal) */
  YZ.hat = function (tanim) {
    if (!tanim || !Array.isArray(tanim.adimlar) || !tanim.adimlar.length) throw new Error(L('Hat tanımı geçersiz:\n- "adimlar" en az bir adım içeren liste olmalıdır.'));
    function deger(satir, yol) { return String(yol || '').split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, satir); }
    function doldur(sablon, satir) { return String(sablon).replace(/\{([^{}\s]+)\}/g, function (_, k) { var v = deger(satir, k); return v == null ? '' : hucreMetni(v); }); }
    function kosul(k, satir) {
      if (k == null || k === true) return true;
      if (k === false) return false;
      if (Array.isArray(k)) return k.every(function (x) { return kosul(x, satir); });
      if (k.hepsi) return k.hepsi.every(function (x) { return kosul(x, satir); });
      if (k.biri) return k.biri.some(function (x) { return kosul(x, satir); });
      if (k.degil !== undefined) return !kosul(k.degil, satir);
      var v = deger(satir, k.alan), m = kucuk(v), d = kucuk(k.deger);
      switch (k.op || (k.deger === undefined ? 'dolu' : 'esit')) {
        case 'regex': return v != null && new RegExp(String(k.deger), k.bayrak == null ? 'i' : k.bayrak).test(String(v));
        case 'icerir': return m.indexOf(d) >= 0;
        case 'esit': return m === d;
        case 'bos': return v == null || v === '';
        case 'dolu': return !(v == null || v === '');
        default: throw new Error(L('Sahte motor bu işleci desteklemiyor: {0}', k.op));
      }
    }
    function adimCalistir(a, satir, sinyal) {
      var g = a.girdi == null ? null : deger(satir, a.girdi), ad = a.cikti || a.tur;
      function gerek() { if (g == null || g === '') throw new Error(L('"{0}" alanı boş.', a.girdi)); }
      switch (a.tur) {
        case 'oku': gerek(); return YZ.oku(g, { dil: a.dil }).then(function (r) { satir[ad] = r.metin; });
        case 'gor': gerek(); return YZ.gor(g, doldur(a.soru || '', satir)).then(function (r) { satir[ad] = r.metin; });
        case 'siniflandir': gerek(); return YZ.siniflandir([String(g)], a.model ? { model: a.model } : (a.etiketler || []), { aciklamalar: a.aciklamalar, cokEtiket: a.cokEtiket }).then(function (r) { satir[ad] = r[0].etiket; satir[ad + '_skor'] = Math.round(r[0].skor * 1000) / 1000; });
        case 'cikar': gerek(); return YZ.cikar(String(g), a.sema || { type: 'object', properties: {} }, { talimat: a.talimat }).then(function (r) { satir[ad] = r; });
        case 'esle': gerek(); return YZ.esle([String(g)], a.adaylar || [], { k: a.k || 1, esik: a.esik }).then(function (r) { var x = r[0][0]; satir[ad] = x ? a.adaylar[x.i] : null; satir[ad + '_skor'] = x ? Math.round(x.skor * 1000) / 1000 : null; satir[ad + '_i'] = x ? x.i : -1; });
        case 'yonlendir': return YZ.yonlendir(String(g == null ? '' : g), a.rotalar || []).then(function (r) { satir[ad] = r.ad; satir[ad + '_skor'] = Math.round(r.skor * 1000) / 1000; });
        case 'sohbet':
          return YZ.sohbet((a.sistem ? [{ rol: 'sistem', icerik: doldur(a.sistem, satir) }] : []).concat([{ rol: 'kullanici', icerik: doldur(a.istem || '', satir) }]), { azamiToken: Math.min(a.azamiToken || 64, 12), sicaklik: a.sicaklik, sinyal: sinyal }).then(function (r) { satir[ad] = r.metin; });
        case 'kural':
          var kurallar = a.kurallar || [], i, sonuc = a.degilse === undefined ? null : a.degilse;
          for (i = 0; i < kurallar.length; i++) if (kosul(kurallar[i].eger, satir)) { sonuc = kurallar[i].ise; break; }
          satir[ad] = typeof sonuc === 'string' ? doldur(sonuc, satir) : sonuc; return Promise.resolve();
        case 'js':
          var adlar = Object.keys(satir).filter(function (k) { return /^[A-Za-z_$][\w$]*$/.test(k) && k !== 'satir'; });
          var f = Function.apply(null, ['satir'].concat(adlar, [a.kod != null ? a.kod : 'return (' + a.ifade + ');']));
          satir[ad] = f.apply(null, [satir].concat(adlar.map(function (k) { return satir[k]; }))); return Promise.resolve();
        default: return Promise.reject(new Error(L('Bilinmeyen adım türü: {0}', a.tur)));
      }
    }
    return {
      ad: tanim.ad || null, tanim: tanim,
      calistir: function (girdiler, s) {
        s = s || {};
        var n = girdiler.length, adimlar = tanim.adimlar, satirlar = girdiler.map(function (g) { return Object.assign({ _adim: 0 }, g); }), hatali = 0, iptal = false;
        function bitir() {
          var ozet = { toplam: n, hatali: hatali, iptal: iptal, tamamlandi: !iptal };
          Object.defineProperty(satirlar, 'ozet', { value: ozet, enumerable: false });
          return satirlar;
        }
        function satirIsle(i) {
          if (i >= n) return Promise.resolve(bitir());
          if (s.sinyal && s.sinyal.aborted) { iptal = true; return Promise.resolve(bitir()); }
          var satir = satirlar[i];
          return adimlar.reduce(function (soz, a, ai) {
            return soz.then(function () {
              if (satir._hata) return;
              return Promise.resolve().then(function () { return adimCalistir(a, satir, s.sinyal); }).then(function () { satir._adim = ai + 1; }, function (e) {
                if (iptalMi(e)) throw e;
                satir._hata = { adim: ai, tur: a.tur, ad: a.tur + (a.cikti ? '→' + a.cikti : '') + ' #' + (ai + 1), mesaj: hataMetni(e) }; hatali++;
              });
            });
          }, Promise.resolve()).then(function () {
            delete satir._adim;
            if (s.ilerleme) s.ilerleme({ biten: i + 1, toplam: n, oran: (i + 1) / n, hatali: hatali, asama: 'adim' });
            return bekle(ayar.gecikme);
          }).then(function () { return satirIsle(i + 1); }, function (e) { if (iptalMi(e)) { iptal = true; return bitir(); } throw e; });
        }
        return satirIsle(0);
      }
    };
  };
  return YZ;
}
