/* ---------- Teach ("Öğret"): a classifier from labelled examples ---------- */
var ORNEK_ETIKETLI_EN = 'SALARY PAYMENT MARCH 2025\tsalary\nSALARY ADVANCE\tsalary\nSTAFF SALARY PAYMENT FEBRUARY\tsalary\nSALARY DIFFERENCE PAYMENT\tsalary\nAPRIL SALARY\tsalary\n' +
  'RENT PAYMENT MARCH APT 4\trent\nRENT WITHHOLDING TAX PAYMENT\trent\nOFFICE RENT APRIL\trent\nWAREHOUSE RENT\trent\nRENT PAYMENT FEBRUARY\trent\n' +
  'ELECTRICITY BILL 2025/02\tbill\nNATURAL GAS BILL FEBRUARY\tbill\nWATER BILL MARCH\tbill\nPHONE BILL PAYMENT\tbill\nINTERNET BILL\tbill\n' +
  'ATM CASH WITHDRAWAL\tcash\nTELLER CASH WITHDRAWAL\tcash\nATM CASH DEPOSIT\tcash\nCASH WITHDRAWAL BRANCH\tcash\nATM WITHDRAWAL\tcash';
function ornekEtiketli() { return DIL === 'tr' ? ORNEK_ETIKETLI : ORNEK_ETIKETLI_EN; }
var ORNEK_ETIKETLI = 'MAAŞ ÖDEMESİ MART 2025\tmaaş\nMAAŞ AVANSI\tmaaş\nPERSONEL MAAŞ ÖDEMESİ ŞUBAT\tmaaş\nMAAŞ FARKI ÖDEMESİ\tmaaş\nNİSAN AYI MAAŞ\tmaaş\n' +
  'KİRA ÖDEMESİ MART DAİRE 4\tkira\nKİRA STOPAJ ÖDEMESİ\tkira\nİŞYERİ KİRA BEDELİ NİSAN\tkira\nDEPO KİRASI\tkira\nKİRA ÖDEMESİ ŞUBAT\tkira\n' +
  'ELEKTRİK FATURASI 2025/02\tfatura\nDOĞALGAZ FATURASI ŞUBAT\tfatura\nSU FATURASI MART\tfatura\nTELEFON FATURASI ÖDEMESİ\tfatura\nİNTERNET FATURASI\tfatura\n' +
  'ATM NAKİT ÇEKİM\tnakit\nGİŞEDEN NAKİT ÇEKİM\tnakit\nATM NAKİT YATIRMA\tnakit\nNAKİT ÇEKİM ŞUBE\tnakit\nATM PARA ÇEKME\tnakit';

function etiketliAyristir(metin) {
  metin = String(metin || '').replace(/^\uFEFF/, '');
  var ayirici = metin.indexOf('\t') >= 0 ? '\t' : (ayiriciBul(metin) || null);
  var ham = ayirici ? ayirHucreler(metin, ayirici) : metin.split(/\r\n|\r|\n/).map(function (s) { return [s]; });
  var c = [];
  ham.forEach(function (r, i) {
    r = r.map(function (x) { return String(x == null ? '' : x).trim(); });
    while (r.length > 1 && r[r.length - 1] === '' && r.length > 2) r.pop();
    var etiket = r.length > 1 ? r[r.length - 1] : '', m = (r.length > 1 ? r.slice(0, -1) : r).filter(Boolean).join(' ');
    if (!m) return;
    if (i === 0 && (DIL === 'tr' ? /^(metin|text|a[cç][ıi]klama)$/i : /^(metin|text|a[cç][ıi]klama|description)$/i).test(m) && (DIL === 'tr' ? /^(etiket|label|s[ıi]n[ıi]f|kategori)$/i : /^(etiket|label|s[ıi]n[ıi]f|kategori|class|category)$/i).test(etiket)) return;
    c.push({ metin: m, etiket: etiket });
  });
  return c;
}
function modelBilgi(m) { return typeof m === 'string' ? { ad: m } : (m || {}); }

var YONTEM_ADI = { knn: N('kNN (en yakın komşu)'), lojistik: N('Lojistik regresyon'), 'sifir-atis': N('Sıfır-atış') };
function ogretSekmesi(ctx, devral) {
  var ornekler = [], yalnizBos = false, mesgul = false, sonEgitilen = null;
  var GOSTER = 200, lid = 'yz-etiket-' + (++kimlikSay);

  /* --- examples --- */
  var yapistir = h('textarea', { 'class': 'girdi es', rows: 5, spellcheck: 'false', 'aria-label': L('Etiketli örnekleri yapıştırma alanı'), placeholder: L('Her satıra bir örnek:  metin <SEKME> etiket\nExcel\'de iki sütunu (metin, etiket) seçip kopyalayın ve buraya yapıştırın.') });
  var zamanlayici = null;
  yapistir.addEventListener('input', function () { clearTimeout(zamanlayici); zamanlayici = setTimeout(function () { ornekKoy(etiketliAyristir(yapistir.value)); }, 150); });
  var ozet = h('div', { 'class': 'etiket-ozet' }), tabloKutu = h('div'), kaynakNot = h('div', { 'class': 'bilgi-kutu', hidden: true });
  var etiketListe = h('datalist', { id: lid });
  function etiketSayim() { var s = {}; ornekler.forEach(function (o) { var e = (o.etiket || '').trim(); s[e] = (s[e] || 0) + 1; }); return s; }
  function ozetCiz() {
    var s = etiketSayim(), ad = Object.keys(s).filter(Boolean).sort(function (a, b) { return s[b] - s[a]; });
    temizle(ozet, !ornekler.length ? h('span', { 'class': 'soluk kucuk', text: L('Henüz örnek yok.') }) : null,
      ad.map(function (e) { return h('span', { 'class': 'rozet vurgu', text: e + ' · ' + s[e] }); }),
      s[''] ? h('span', { 'class': 'rozet uyari', text: L('etiketsiz · {0}', s['']) }) : null);
    temizle(etiketListe, ad.map(function (e) { return h('option', { value: e }); }));
    egitDugme.disabled = mesgul || ad.length < 2;
  }
  function ornekKoy(yeni) { ornekler = yeni; tabloCiz(); }
  function tabloCiz() {
    ozetCiz(); temizle(tabloKutu);
    if (!ornekler.length) return;
    var gosterilen = ornekler.filter(function (o) { return !yalnizBos || !(o.etiket || '').trim(); });
    var govde = h('tbody', null, gosterilen.slice(0, GOSTER).map(function (o) {
      var g = h('input', { 'class': 'girdi', type: 'text', list: lid, value: o.etiket || '', placeholder: L('etiket'), 'aria-label': L('Etiket: {0}', o.metin.slice(0, 60)), oninput: function () { o.etiket = g.value; ozetCiz(); } });
      var tr = h('tr', null, h('td', { 'class': 'no', text: String(ornekler.indexOf(o) + 1) }), h('td', { 'class': 'sarmali', text: o.metin }), h('td', null, g),
        h('td', null, dugme('', { 'class': 'sade ufak kare', 'aria-label': L('Örneği sil'), title: L('Sil'), onclick: function () { ornekler.splice(ornekler.indexOf(o), 1); tabloCiz(); } }, 'kapat')));
      return tr;
    }));
    tabloKutu.appendChild(h('div', { 'class': 'alan' },
      h('div', { 'class': 'tablo-sar', style: { 'max-height': '420px' } }, h('table', { 'class': 'tablo' },
        h('thead', null, h('tr', null, h('th', { 'class': 'sayi', text: '#' }), h('th', { text: L('Metin'), scope: 'col' }), h('th', { text: L('Etiket'), scope: 'col', style: { width: '190px' } }), h('th', { style: { width: '40px' } }))), govde)),
      gosterilen.length > GOSTER ? h('span', { 'class': 'kucuk soluk', text: L('İlk {0} örnek gösteriliyor (toplam {1}). Eğitimde tümü kullanılır.', GOSTER, sayi(gosterilen.length)) }) : null));
  }
  var ornekKart = h('section', { 'class': 'kart', 'aria-label': L('Örnekler') },
    h('div', { 'class': 'kart-bas' }, h('span', { 'class': 'asama-no', text: '1' }), h('h2', { text: L('Etiketli örnekler') }), h('span', { 'class': 'bosluk' }),
      dugme(L('Örnek veri'), { onclick: function () { yapistir.value = ornekEtiketli(); kaynakNot.hidden = true; ornekKoy(etiketliAyristir(ornekEtiketli())); } }),
      dugme(L('Dosyadan…'), { onclick: function () { dosyaSec('.csv,.tsv,.txt,text/csv,text/plain').then(function (d) { if (d[0]) return dosyaMetin(d[0]).then(function (t) { yapistir.value = t; kaynakNot.hidden = true; ornekKoy(etiketliAyristir(t)); }); }); } }, 'yukle'),
      dugme(L('Temizle'), { onclick: function () { yapistir.value = ''; kaynakNot.hidden = true; ornekKoy([]); } }, 'cop')),
    h('div', { 'class': 'kart-govde' }, yapistir, kaynakNot, etiketListe,
      h('div', { 'class': 'sira' }, ozet, h('span', { 'class': 'bosluk' }), onayKutusu(L('Yalnız etiketsizleri göster'), false, function (v) { yalnizBos = v; tabloCiz(); })),
      tabloKutu));

  /* --- training --- */
  var adGirdi = h('input', { 'class': 'girdi', type: 'text', value: L('islem-turu'), 'aria-label': L('Model adı') });
  var yontemSec = secim([['knn', L('En yakın komşu (kNN) — az örnekte iyi')], ['lojistik', L('Lojistik regresyon — çok örnekte iyi')]], 'knn');
  var egitDugme = dugme(L('Eğit'), { 'class': 'birincil', disabled: true, onclick: egit }, 'oynat');
  var egitDurum = h('span', { 'class': 'kucuk soluk', role: 'status', 'aria-live': 'polite' });
  var sonucKutu = h('div', { 'class': 'alan' }, h('p', { 'class': 'soluk', text: L('En az iki farklı etiket gerekir. Eğitimden sonra çapraz geçerleme doğruluğu ve karışıklık tablosu burada görünür.') }));

  function capraz(etiketli, yontem) {
    var yz = ctx.yz(), grup = {}, etiketler = [];
    etiketli.forEach(function (o, i) { if (!grup[o.etiket]) { grup[o.etiket] = []; etiketler.push(o.etiket); } grup[o.etiket].push(i); });
    var enAz = Math.min.apply(null, etiketler.map(function (e) { return grup[e].length; })), k = Math.min(5, enAz);
    if (k < 2) return Promise.resolve(null);
    var kat = new Array(etiketli.length), tohum = 12345;
    function rast() { tohum = (Math.imul(tohum, 1103515245) + 12345) >>> 0; return tohum / 4294967296; }
    etiketler.forEach(function (e) {
      var d = grup[e].slice(); for (var i = d.length - 1; i > 0; i--) { var j = Math.floor(rast() * (i + 1)), t = d[i]; d[i] = d[j]; d[j] = t; }
      d.forEach(function (ix, s) { kat[ix] = s % k; });
    });
    var matris = etiketler.map(function () { return etiketler.map(function () { return 0; }); }), taban = '__cg_' + Date.now().toString(36) + '_';
    function tur(f) {
      if (f >= k) return Promise.resolve();
      egitDurum.textContent = L('Çapraz geçerleme: {0} / {1} kat…', f + 1, k);
      var egitim = etiketli.filter(function (_, i) { return kat[i] !== f; }), sinama = etiketli.filter(function (_, i) { return kat[i] === f; }), ad = taban + f;
      return Promise.resolve(yz.ogret(ad, egitim, { yontem: yontem })).then(function () {
        return yz.siniflandir(sinama.map(function (o) { return o.metin; }), { model: ad });
      }).then(function (r) {
        r = Array.isArray(r) ? r : [r];
        sinama.forEach(function (o, i) { var t = etiketler.indexOf(r[i] && r[i].etiket), g = etiketler.indexOf(o.etiket); if (t >= 0 && g >= 0) matris[g][t]++; });
      }).then(function () { return yz.modelSil(ad); }, function (e) { return Promise.resolve(yz.modelSil(ad)).catch(function () { }).then(function () { throw e; }); })
        .then(function () { return tur(f + 1); });
    }
    return tur(0).then(function () {
      var dogru = 0, top = 0; matris.forEach(function (r, i) { r.forEach(function (x, j) { top += x; if (i === j) dogru += x; }); });
      return { etiketler: etiketler, matris: matris, dogruluk: top ? dogru / top : null, kat: k };
    });
  }
  function karisiklikTablosu(kr) {
    var e = kr.etiketler, m = kr.matris;
    var tablo = h('table', { 'class': 'tablo karisiklik' },
      h('thead', null, h('tr', null, h('th', { text: L('gerçek ↓ / tahmin →') }), e.map(function (x) { return h('th', { 'class': 'sayi', text: x, scope: 'col' }); }), h('th', { 'class': 'sayi', text: L('isabet') }))),
      h('tbody', null, e.map(function (x, i) {
        var top = m[i].reduce(function (a, b) { return a + b; }, 0);
        return h('tr', null, h('th', { text: x, scope: 'row' }), m[i].map(function (v, j) {
          var td = h('td', { 'class': 'h' + (i === j ? ' kosegen' : ''), text: String(v) });
          if (v && top) td.style.background = (i === j ? 'rgba(31,122,77,' : 'rgba(179,38,30,') + (0.10 + 0.35 * v / top).toFixed(2) + ')';
          return td;
        }), h('td', { 'class': 'h', text: top ? yuzde(m[i][i] / top, 0) : '–' }));
      })));
    return h('div', { 'class': 'tablo-sar' }, tablo);
  }
  function egit() {
    var ad = adGirdi.value.trim(), yz = ctx.yz();
    if (!ad) { ctx.bildir(L('Modele bir ad verin'), 'kotu'); adGirdi.focus(); return; }
    if (ad.indexOf('__') === 0) { ctx.bildir(L('Model adı "__" ile başlayamaz'), 'kotu'); return; }
    var etiketli = ornekler.filter(function (o) { return (o.etiket || '').trim() && o.metin; }).map(function (o) { return { metin: o.metin, etiket: o.etiket.trim() }; });
    var atlanan = ornekler.length - etiketli.length, t0 = performance.now(), yontem = yontemSec.value, r;
    mesgul = true; egitDugme.disabled = true; egitDurum.textContent = L('Eğitiliyor…');
    Promise.resolve(yz.hazir).then(function () { return yz.ogret(ad, etiketli, { yontem: yontem }); }).then(function (x) {
      r = x || {};
      var kr = r.karisiklik && r.karisiklik.matris ? r.karisiklik : (Array.isArray(r.karisiklik) && r.etiketler ? { etiketler: r.etiketler, matris: r.karisiklik } : null);
      return kr ? { kr: kr, cekirdekten: true } : capraz(etiketli, yontem).then(function (k) { return { kr: k, cekirdekten: false }; }, function (e) { return { kr: null, hata: hataMetni(e) }; });
    }).then(function (c) {
      var kr = c.kr, sure = (performance.now() - t0) / 1000, dogruluk = typeof r.dogruluk === 'number' ? r.dogruluk : (kr ? kr.dogruluk : null);
      sonEgitilen = ad;
      temizle(sonucKutu,
        h('div', { 'class': 'olcu-sira' },
          h('div', null, h('h4', { text: L('Doğruluk (çapraz geçerleme)') }), h('span', { 'class': 'buyuk-sayi', 'data-olcu': 'dogruluk', text: yuzde(dogruluk) })),
          h('div', null, h('h4', { text: L('Örnek') }), h('span', { 'class': 'buyuk-sayi', text: sayi(r.n != null ? r.n : etiketli.length) })),
          h('div', null, h('h4', { text: Lb('sayim', 'Etiket') }), h('span', { 'class': 'buyuk-sayi', text: String(Object.keys(etiketSayim()).filter(Boolean).length) })),
          h('div', null, h('h4', { text: L('Süre') }), h('span', { 'class': 'buyuk-sayi', text: L('{0} sn', sayi(sure, 1)) }))),
        h('p', { 'class': 'kucuk soluk', text: L('"{0}" modeli kaydedildi ({1}).', ad, yontem === 'knn' ? 'kNN' : L('lojistik regresyon')) + (atlanan ? L(' {0} etiketsiz örnek atlandı.', atlanan) : '') + (dogruluk != null && dogruluk < 0.7 ? L(' Doğruluk düşük: etiket başına daha çok ve daha çeşitli örnek ekleyin.') : '') }),
        (Array.isArray(r.uyarilar) && r.uyarilar.length) ? h('div', { 'class': 'uyari-kutu', 'data-ogret-uyari': '', style: { 'white-space': 'pre-wrap' }, text: r.uyarilar.map(function (u) { return '• ' + u; }).join('\n') }) : null,
        kr ? h('div', { 'class': 'alan' }, h('span', { text: c.cekirdekten ? L('Karışıklık tablosu') : L('Karışıklık tablosu — {0} katlı çapraz geçerleme (arayüzde hesaplandı, doğruluk {1})', kr.kat, yuzde(kr.dogruluk)) }), karisiklikTablosu(kr))
          : h('div', { 'class': 'uyari-kutu', text: c.hata ? L('Karışıklık tablosu hesaplanamadı: {0}', c.hata) : L('Karışıklık tablosu için her etiketten en az 2 örnek gerekir.') }));
      egitDurum.textContent = '';
      return modelleriYenile(ad);
    }, function (e) {
      temizle(sonucKutu, h('div', { 'class': 'hata-kutu', text: L('Eğitim başarısız: {0}', hataMetni(e)) })); egitDurum.textContent = '';
    }).then(function () { mesgul = false; ozetCiz(); depoDenetle(); });
  }
  var egitKart = h('section', { 'class': 'kart', 'aria-label': L('Eğitim') },
    h('div', { 'class': 'kart-bas' }, h('span', { 'class': 'asama-no', text: '2' }), h('h2', { text: L('Eğit') }), h('span', { 'class': 'bosluk' }), egitDurum, egitDugme),
    h('div', { 'class': 'kart-govde' }, h('div', { 'class': 'izgara2' }, alan(L('Model adı'), adGirdi), alan(L('Yöntem'), yontemSec)), sonucKutu));

  /* --- try it --- */
  var deneModel = h('select', { 'class': 'girdi', 'aria-label': L('Denenecek model') });
  var deneMetin = h('textarea', { 'class': 'girdi', rows: 2, placeholder: L('Denemek için bir metin yazın, ör. "ŞUBAT AYI ELEKTRİK FATURASI"'), 'aria-label': L('Deneme metni') });
  var deneSonuc = h('div', { 'class': 'alan', 'aria-live': 'polite' });
  function dene() {
    var ad = deneModel.value, m = deneMetin.value.trim();
    if (!ad) { ctx.bildir(L('Önce bir model eğitin ya da içe aktarın'), 'kotu'); return; }
    if (!m) { deneMetin.focus(); return; }
    Promise.resolve().then(function () { return ctx.yz().siniflandir([m], { model: ad }); }).then(function (r) {
      r = Array.isArray(r) ? r[0] : r; r = r || {};
      var hepsi = r.hepsi || [];
      if (!Array.isArray(hepsi)) hepsi = Object.keys(hepsi).map(function (k) { return { etiket: k, skor: hepsi[k] }; });
      if (!hepsi.length && r.etiket != null) hepsi = [{ etiket: r.etiket, skor: r.skor }];
      hepsi = hepsi.slice().sort(function (a, b) { return (b.skor || 0) - (a.skor || 0); }).slice(0, 8);
      var enb = Math.max.apply(null, hepsi.map(function (x) { return x.skor || 0; }).concat([1e-9]));
      temizle(deneSonuc, hepsi.map(function (x, i) {
        var ic = h('i'); ic.style.width = Math.max(0, Math.min(100, 100 * (x.skor || 0) / Math.max(enb, 1))).toFixed(1) + '%';
        return h('div', { 'class': 'tahmin-sira' + (i === 0 ? ' ilk' : '') }, h('span', { text: x.etiket }), h('div', { 'class': 'cubuk' }, ic), h('span', { 'class': 'sayi', text: sayi(x.skor, 2) }));
      }));
    }, function (e) { temizle(deneSonuc, h('div', { 'class': 'hata-kutu', text: hataMetni(e) })); });
  }
  deneMetin.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); dene(); } });
  var deneKart = h('section', { 'class': 'kart', 'aria-label': L('Dene') },
    h('div', { 'class': 'kart-bas' }, h('span', { 'class': 'asama-no', text: '3' }), h('h2', { text: L('Dene') })),
    h('div', { 'class': 'kart-govde' }, alan(L('Model'), deneModel), deneMetin, h('div', null, dugme(L('Sınıflandır'), { 'class': 'birincil', onclick: dene }, 'onay')), deneSonuc));

  /* --- saved models --- */
  var modelKutu = h('div');
  function modelleriYenile(sec) {
    return Promise.resolve().then(function () { return ctx.yz().modeller(); }).then(function (l) {
      l = (l || []).map(modelBilgi).filter(function (m) { return m.ad && String(m.ad).indexOf('__') !== 0; });
      var onceki = sec || deneModel.value || sonEgitilen;
      temizle(deneModel, l.length ? null : h('option', { value: '', text: L('Kayıtlı model yok') }), l.map(function (m) { return h('option', { value: m.ad, text: m.ad }); }));
      if (onceki && l.some(function (m) { return m.ad === onceki; })) deneModel.value = onceki;
      temizle(modelKutu, l.length ? h('div', { 'class': 'tablo-sar' }, h('table', { 'class': 'tablo' },
        h('thead', null, h('tr', null, [L('Model'), L('Örnek'), L('Etiketler'), L('Doğruluk'), L('Yöntem'), ''].map(function (b) { return h('th', { text: b, scope: 'col' }); }))),
        h('tbody', null, l.map(function (m) {
          return h('tr', null, h('td', null, h('b', { text: m.ad })), h('td', { 'class': 'sayi', text: m.n != null ? sayi(m.n) : '–' }),
            h('td', { text: Array.isArray(m.etiketler) ? m.etiketler.join(', ') : '–' }), h('td', { 'class': 'sayi', text: yuzde(m.dogruluk) }), h('td', { text: L(YONTEM_ADI[m.yontem] || m.yontem || '–') }),
            h('td', null, h('div', { 'class': 'sira sik' },
              dugme(L('Örnekleri düzenle'), { 'class': 'ufak', 'data-ornek-duzenle': m.ad, 'aria-label': L('{0} modelinin örneklerini düzenle', m.ad), title: L('Modelin eğitildiği etiketli örnekleri yukarıdaki tabloya geri yükler; düzeltip yeniden eğitebilirsiniz'), onclick: function () {
                Promise.resolve().then(function () { return ctx.yz().modelDisaAktar(m.ad, { nesne: true }); }).then(function (k) {
                  if (typeof k === 'string') k = JSON.parse(k);
                  var l = ((k && k.ornekler) || []).filter(function (o) { return o && typeof o.metin === 'string' && o.metin; }).map(function (o) { return { metin: o.metin, etiket: String(o.etiket == null ? '' : o.etiket) }; });
                  if (!l.length) { ctx.bildir(L('Bu modelde metin örneği saklanmamış (görsel ya da vektör örnekleriyle eğitilmiş olabilir)'), 'kotu'); return; }
                  yapistir.value = ''; adGirdi.value = m.ad; if (k.yontem === 'knn' || k.yontem === 'lojistik') yontemSec.value = k.yontem;
                  kaynakNot.hidden = false; kaynakNot.textContent = L('“{0}” modelinin {1} örneği geri yüklendi. Etiketleri düzeltip ya da yeni örnek yapıştırıp aynı adla “Eğit”e basarsanız model güncellenir.', m.ad, sayi(l.length));
                  ornekKoy(l); ctx.bildir(L('{0} örnek geri yüklendi', sayi(l.length)));
                  try { ornekKart.scrollIntoView({ block: 'start' }); } catch (e) { }
                }, function (e) { ctx.bildir(L('Örnekler okunamadı: {0}', hataMetni(e)), 'kotu'); });
              } }, 'kalem'),
              dugme(L('Dışa aktar'), { 'class': 'ufak', 'aria-label': L('{0} modelini dışa aktar', m.ad), onclick: function () {
                Promise.resolve().then(function () { return ctx.yz().modelDisaAktar(m.ad); }).then(function (j) { indir('model_' + dosyaAdi(m.ad) + '.json', typeof j === 'string' ? j : JSON.stringify(j), 'application/json'); }, function (e) { ctx.bildir(L('Dışa aktarılamadı: {0}', hataMetni(e)), 'kotu'); });
              } }, 'indir'),
              dugme(L('Sil'), { 'class': 'ufak tehlike', 'aria-label': L('{0} modelini sil', m.ad), onclick: function () {
                Promise.resolve().then(function () { return ctx.yz().modelSil(m.ad); }).then(function () { ctx.bildir(L('"{0}" silindi', m.ad)); return modelleriYenile(); }, function (e) { ctx.bildir(L('Silinemedi: {0}', hataMetni(e)), 'kotu'); });
              } }, 'cop'))));
        })))) : h('p', { 'class': 'soluk', text: L('Henüz kayıtlı model yok. Eğittiğiniz modeller bu tarayıcıda saklanır ve Hat sekmesindeki "Sınıflandır" adımında seçilebilir.') }));
    }, function (e) { temizle(modelKutu, h('div', { 'class': 'hata-kutu', text: L('Modeller okunamadı: {0}', hataMetni(e)) })); });
  }
  var modelKart = h('section', { 'class': 'kart', 'aria-label': L('Kayıtlı modeller') },
    h('div', { 'class': 'kart-bas' }, h('h2', { text: L('Kayıtlı modeller') }), h('span', { 'class': 'bosluk' }),
      dugme(L('İçe aktar…'), { title: L('Daha önce dışa aktarılmış model dosyasını yükle'), onclick: function () {
        dosyaSec('.json,application/json').then(function (d) {
          if (!d[0]) return;
          return dosyaMetin(d[0]).then(function (t) { var j; try { j = JSON.parse(t); } catch (e) { throw new Error(L('Dosya geçerli JSON değil.')); } return ctx.yz().modelIceAktar(j); })
            .then(function (r) { ctx.bildir(r && r.ad ? L('Model içe aktarıldı: {0}', r.ad) : L('Model içe aktarıldı')); return modelleriYenile(r && r.ad); });
        }).catch(function (e) { ctx.bildir(L('İçe aktarılamadı: {0}', hataMetni(e)), 'kotu'); });
      } }, 'yukle')),
    h('div', { 'class': 'kart-govde' }, modelKutu));

  tabloCiz();
  /* When browser storage (IndexedDB) is unavailable, models live only in this session: say so once, plainly. */
  var geciciNot = h('div', { 'class': 'uyari-kutu', 'data-depo-gecici': '', hidden: true });
  function depoDenetle() {
    try {
      var b = ctx.yz().beceri, d = b && typeof b.depoDurum === 'function' ? b.depoDurum() : null;
      Promise.resolve(d).then(function (x) {
        geciciNot.hidden = !(x && x.gecici);
        if (x && x.gecici) geciciNot.textContent = L('Bu tarayıcıda kalıcı depo (IndexedDB) kullanılamıyor{0}. Eğittiğiniz modeller yalnız bu sekme açıkken durur; sayfa kapanınca silinir. Saklamak için modeli "Dışa aktar" ile dosyaya kaydedin.', x.neden ? ' (' + x.neden + ')' : '');
      }, function () { });
    } catch (e) { }
  }
  /* take over the examples of the view this one replaces (interface language change) */
  if (devral) {
    try {
      yapistir.value = devral.yapistir || ''; yontemSec.value = devral.yontem;
      adGirdi.value = devral.ad === L('islem-turu') || devral.ad === EN[L('islem-turu')] ? L('islem-turu') : devral.ad;
      if (devral.ornekler.length) ornekKoy(devral.ornekler);
    } catch (e) { }
  }
  var el = h('div', { 'class': 'sayfa' }, geciciNot, h('div', { 'class': 'iki-sutun' }, ornekKart, h('div', { 'class': 'sayfa' }, egitKart, deneKart)), modelKart);
  return {
    devret: function () { return { ornekler: ornekler, yapistir: yapistir.value, ad: adGirdi.value, yontem: yontemSec.value }; },
    el: el, goster: function () { Promise.resolve(modelleriYenile()).then(depoDenetle, depoDenetle); },
    ornekAl: function (yeni, kaynak) {
      yapistir.value = ''; kaynakNot.hidden = false;
      kaynakNot.textContent = kaynak ? L('"{0}" hattının sonuçlarından {1} örnek aktarıldı. Etiket sütununu düzeltip "Eğit"e basın.', kaynak, sayi(yeni.length)) : L('Hat sonuçlarından {0} örnek aktarıldı. Etiket sütununu düzeltip "Eğit"e basın.', sayi(yeni.length));
      ornekKoy(yeni.map(function (o) { return { metin: o.metin, etiket: o.etiket || '' }; }));
    }
  };
}
