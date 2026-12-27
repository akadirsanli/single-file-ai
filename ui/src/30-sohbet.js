/* ---------- chat view (shared by the app tab and the embedded window) ----------
   System prompt presets: `metin` is sent when the UI is Turkish, `en` when it is English (the English general persona answers in
   whatever language the user writes in). */
var ONAYARLAR = [
  { id: 'genel', ad: N('Genel'), metin: 'Sen bu bilgisayarda yerel olarak çalışan, Türkçe konuşan bir yardımcı asistansın. Kısa, açık ve doğru yanıt ver. Emin olmadığın konuda bunu açıkça belirt.',
    en: 'You are a helpful assistant running locally on this computer. Reply in the language the user writes in. Keep your answers short, clear and accurate. When you are not sure about something, say so plainly.' },
  { id: 'inceleme', ad: N('Kayıt incelemesi'), metin: 'Kayıtları ve belgeleri inceleyen bir analiste yardımcı olan analiz asistanısın. Verilen kayıt, işlem ve belgeleri incele; olağan dışı örüntüleri, tutarsızlıkları ve mevzuata aykırılık belirtilerini madde madde bildir. Her bulgu için dayanağını (hangi satır ya da alan) göster, varsayımı bulgudan ayır, kesin hüküm verme; ek inceleme gereken noktaları ayrıca listele.',
    en: 'You are an analysis assistant helping an analyst who reviews records and documents. Examine the records, transactions and documents you are given; report unusual patterns, inconsistencies and signs of non-compliance as a bulleted list. For every finding show what it is based on (which row or field), keep assumptions separate from findings, and do not state final conclusions; list the points that need further review separately. Reply in the language the user writes in.' },
  { id: 'belge', ad: N('Belge okuma'), metin: 'Sana verilen belge metnini ya da görselini dikkatle oku. Yalnızca belgede yazanlara dayan; belgede olmayan bilgiyi ekleme. İstenen alanları (tarih, tutar, taraflar, belge numarası vb.) açıkça çıkar; okunamayan yerleri "okunamadı" diye belirt.',
    en: 'Read the document text or image you are given carefully. Rely only on what the document says; do not add information that is not in it. Extract the requested fields (date, amount, parties, document number, etc.) explicitly; mark anything you cannot read as "unreadable". Reply in the language the user writes in.' }
];
function onayarMetni(o) { return DIL === 'tr' ? o.metin : o.en; }

/* Is the role usable? When durum().roller[rol] is missing (old/mock kernel) it counts as present. → {var, tanimli, eksik[], ince} */
function rolDurumu(yz, rol) {
  var d = null; try { d = yz && typeof yz.durum === 'function' ? yz.durum() : null; } catch (e) { }
  if (!d || typeof d.then === 'function' || !d.roller || !d.roller[rol]) return { 'var': true, tanimli: true, eksik: [], ince: false, bilinmiyor: true };
  var r = d.roller[rol], tanimli = r.id != null || !!r.tanim || (Array.isArray(r.dosyalar) && r.dosyalar.length > 0);
  return { 'var': r['var'] !== false, tanimli: tanimli, eksik: Array.isArray(r.eksik) ? r.eksik : [], ince: d.mod === 'ince', hazir: d.hazir !== false };
}
var ROL_YOK_METNI = { llm: N('Dil modeli'), embed: N('Metin gömme modeli'), imgEmbed: N('Görüntü gömme modeli'), ocr: N('Metin okuma (OCR) modeli') };
function rolYokAciklama(rol, rd) {
  var ad = L(ROL_YOK_METNI[rol] || rol);
  if (!rd.tanimli) return rol === 'llm' ? L('Dil modeli bu dosyada kurulu değil. Sohbet, alan çıkarma ve görsele soru için dil modeli gerekir; “Dil modeli ekle” ile paket dosyalarını (….yzpaket.json + .p1 + .p2) seçerek ekleyebilirsiniz (Durum ve Göm sekmelerinde de vardır).') : L('{0} bu dosyaya gömülmemiş; bu işlev bu dosyada kapalı.', ad);
  return rd.ince ? L('{0} kullanılamıyor: model dosyaları bu ince kopyanın içinde değil ve bu tarayıcının model deposunda da bulunamadı.', ad) : L('{0} kullanılamıyor: model dosyaları okunamadı ya da eksik.', ad);
}
/* Matches the files the user picked against the missing assets in the manifest (name + size + hash) and puts them in model storage. → {eklenen, kalan[], yanlis[]} */
function modelDosyalariEkle(yz, dosyalar, ilerleme) {
  var man = {}; try { man = (yz.manifest() || {}).varliklar || {}; } catch (e) { }
  var eksik = Object.keys(man).filter(function (ad) { try { return !yz.varlik['var'](ad); } catch (e) { return true; } });
  var eklenen = 0, yanlis = [], kullanilan = {};
  function kisaAd(a) { return String(a).split('/').pop(); }
  return eksik.reduce(function (z, ad) {
    return z.then(function () {
      var b = man[ad] || {}, adaylar = dosyalar.filter(function (f) { return !kullanilan[f.name + f.size] && (b.boyut == null || f.size === b.boyut); });
      var f = adaylar.filter(function (x) { return x.name === kisaAd(ad); })[0] || (adaylar.length && b.boyut > 65536 ? adaylar[0] : null);
      if (!f) return;
      if (ilerleme) ilerleme(kisaAd(ad));
      return Promise.resolve(b.ozet ? yz.depo.ozet(f) : '').then(function (oz) {
        if (b.ozet && oz !== b.ozet) { yanlis.push(f.name); return; }
        kullanilan[f.name + f.size] = 1;
        return yz.depo.koy(ad, f, b.ozet ? { ozet: b.ozet } : null).then(function () { eklenen++; });
      });
    });
  }, Promise.resolve()).then(function () {
    var kalan = Object.keys(man).filter(function (ad) { try { return !yz.varlik['var'](ad); } catch (e) { return true; } });
    return { eklenen: eklenen, kalan: kalan, yanlis: yanlis };
  });
}
function modelDosyasiSecDugmesi(ctx, sonra, sinif) {
  var yz = ctx.yz();
  if (!yz || !yz.depo || typeof yz.depo.koy !== 'function' || typeof yz.manifest !== 'function' || !yz.varlik) return null;
  var d = dugme(L('Model dosyalarını seç…'), { 'class': sinif || 'ufak', 'data-model-sec': '', title: L('Model dosyalarını (ya da bulundukları klasörün içindekileri) seçin; yalnız bu tarayıcının yerel deposuna kopyalanır'), onclick: function () {
    dosyaSec('', true).then(function (l) {
      if (!l || !l.length) return;
      d.disabled = true;
      return modelDosyalariEkle(ctx.yz(), l, function (ad) { ctx.bildir(L('Denetleniyor: {0}', ad)); }).then(function (r) {
        d.disabled = false;
        if (r.eklenen) ctx.bildir(r.kalan.length ? L('{0} model dosyası depoya eklendi; {1} dosya hâlâ eksik', r.eklenen, r.kalan.length) : L('{0} model dosyası depoya eklendi; eksik dosya kalmadı', r.eklenen));
        else ctx.bildir(r.yanlis.length ? L('Seçilen dosyaların içeriği beklenen model dosyalarıyla aynı değil: {0}', r.yanlis.slice(0, 3).join(', ')) : L('Seçilen dosyalar eksik model dosyalarıyla eşleşmedi (ad ya da boyut farklı)'), 'kotu');
        if (sonra) sonra(r);
      });
    }).catch(function (e) { d.disabled = false; ctx.bildir(L('Dosyalar eklenemedi: {0}', hataMetni(e)), 'kotu'); });
  } }, 'yukle');
  return d;
}

function sohbetGorunumu(ctx, ayar) {
  ayar = ayar || {};
  var mesajlar = [], ekler = [], calisan = null, baglamAcik = true, cizBekleyen = null;
  var onayarId = ayar.sistem ? 'ozel' : (ayar.onayar || yerelAl('onayar') || 'genel');
  if (onayarId !== 'ozel' && !ONAYARLAR.some(function (o) { return o.id === onayarId; })) onayarId = 'genel';
  var sistemMetni = ayar.sistem || onayarMetni(ONAYARLAR.filter(function (o) { return o.id === onayarId; })[0]);
  var K = !!ayar.kompakt;
  /* Defaults: replies are limited to 256 tokens (a small model repeats itself as it goes on, and the next turn gets slower); when the
     temperature is empty the model's default from the manifest (a value chosen by measurement) is used — the UI does not override it. */
  var AZAMI_VARSAYILAN = 256;
  var azamiToken = ayar.azamiToken || AZAMI_VARSAYILAN, sicaklik = ayar.sicaklik == null ? null : ayar.sicaklik;
  /* State handed over by the view this one replaces (the UI is rebuilt when the interface language changes). A preset follows the new
     language; a custom system prompt is kept as typed. */
  var devral = ayar.devral || null;
  if (devral) {
    azamiToken = devral.azamiToken; sicaklik = devral.sicaklik; baglamAcik = devral.baglamAcik;
    if (devral.onayarId === 'ozel') { onayarId = 'ozel'; sistemMetni = devral.sistemMetni; }
    else if (ONAYARLAR.some(function (o) { return o.id === devral.onayarId; })) { onayarId = devral.onayarId; sistemMetni = onayarMetni(ONAYARLAR.filter(function (o) { return o.id === onayarId; })[0]); }
  }

  /* top bar */
  var onayarSec = secim(ONAYARLAR.map(function (o) { return [o.id, L(o.ad)]; }).concat([['ozel', L('Özel')]]), onayarId, function (v) {
    onayarId = v;
    var o = ONAYARLAR.filter(function (x) { return x.id === v; })[0];
    if (o) { sistemMetni = onayarMetni(o); sistemAlan.value = sistemMetni; yerelKoy('onayar', v); }
    else { sistemKutu.hidden = false; sistemDugme.setAttribute('aria-expanded', 'true'); sistemAlan.focus(); }
  }, { 'class': 'dar', 'aria-label': L('Sistem istemi ön ayarı'), title: L('Sistem istemi ön ayarı') });
  var sistemAlan = h('textarea', { 'class': 'girdi', rows: 4, 'aria-label': L('Sistem istemi'), oninput: function () { sistemMetni = sistemAlan.value; onayarId = 'ozel'; onayarSec.value = 'ozel'; } });
  sistemAlan.value = sistemMetni;
  var tokenGirdi = h('input', { 'class': 'girdi', type: 'number', min: 16, max: 8192, step: 16, value: azamiToken, onchange: function () { azamiToken = Math.max(1, parseInt(tokenGirdi.value, 10) || AZAMI_VARSAYILAN); } });
  var sicaklikGirdi = h('input', { 'class': 'girdi', type: 'number', min: 0, max: 2, step: 0.1, value: sicaklik == null ? '' : sicaklik, placeholder: L('model varsayılanı'), onchange: function () { var x = parseFloat(String(sicaklikGirdi.value).replace(',', '.')); sicaklik = isFinite(x) ? x : null; } });
  var sistemKutu = h('div', { 'class': 'sistem-kutu', hidden: true },
    alan(L('Sistem istemi (modele her konuşmanın başında verilir)'), sistemAlan),
    h('div', { 'class': 'izgara2' }, alan(L('En çok üretilecek token (yanıt uzunluğu sınırı)'), tokenGirdi), alan(L('Sıcaklık (boş = model varsayılanı; 0 = en tutarlı)'), sicaklikGirdi)));
  var sistemDugme = dugme(K ? '' : L('Sistem istemi'), { 'class': K ? 'kare' : '', title: L('Sistem istemi ve üretim ayarları'), 'aria-label': L('Sistem istemi'), 'aria-expanded': 'false', onclick: function () { sistemKutu.hidden = !sistemKutu.hidden; sistemDugme.setAttribute('aria-expanded', String(!sistemKutu.hidden)); } }, 'ayar');
  var baglamOnay = ayar.baglam ? h('span', { 'class': 'rozet vurgu', title: L('Açıkken, aracın o anki verisi her iletide modele bağlam olarak verilir.') },
    onayKutusu(L('Araç bağlamı'), baglamAcik, function (v) { baglamAcik = v; })) : null;
  var ust = h('div', { 'class': 'sohbet-ust' }, onayarSec, sistemDugme, baglamOnay, h('span', { 'class': 'bosluk' }),
    menu(K ? '' : L('Dışa aktar'), 'indir', [
      { ad: 'Markdown (.md)', aciklama: L('Okunabilir metin'), yap: function () { disaAktar('md'); } },
      { ad: 'JSON (.json)', aciklama: L('Ölçümlerle birlikte'), yap: function () { disaAktar('json'); } },
      { ad: L('Panoya kopyala'), aciklama: L('Tüm konuşma, düz metin'), yap: function () { ctx.kopyala(markdownYap(), L('Konuşma panoya kopyalandı')); } }
    ], '', L('Dışa aktar')),
    dugme(K ? '' : L('Temizle'), { 'class': K ? 'kare' : '', title: L('Konuşmayı temizle'), 'aria-label': L('Konuşmayı temizle'), onclick: sifirla }, 'cop'));

  /* message area */
  var liste = h('div', { 'class': 'mesajlar', role: 'log', 'aria-live': 'polite', 'aria-label': L('Konuşma'), tabindex: '0' });
  var canli = h('div', { role: 'status', 'aria-live': 'polite', 'class': 'kucuk soluk' });
  /* When there is no language model: the "add a language model" strip above the message list (if the Embedder module is present). After a
     model is added it stays visible for "save as a single file" while the model is only in browser storage; it is never built when the
     model is inside the file. */
  var paketSerit = h('div', { 'class': 'paket-serit', 'data-paket': '', hidden: true }), paketT = null, paketGizli = false;
  function paketKur() {
    if (paketT) return;
    try {
      var g = ctx.yz() && ctx.yz().gomucu; if (!g || typeof g.paketPanel !== 'function') return;
      paketT = g.paketPanel(paketSerit, { kisa: true, degisti: function (s) { paketSerit.hidden = paketGizli || !!(s.kurulu && !s.kaydetGerek); }, gizle: function () { paketGizli = true; paketSerit.hidden = true; } });
    } catch (e) { paketT = null; }
  }
  function bosDurum() {
    var on = (ayar.oneriler || []).map(function (o) { return dugme(o, { 'class': 'ufak', onclick: function () { gonder(o); } }); });
    var rd = rolDurumu(ctx.yz(), 'llm');
    if (!rd['var']) return h('div', { 'class': 'bos-durum', 'data-model-yok': 'llm' },
      h('h3', { text: L('Sohbet şu an kullanılamıyor') }),
      h('p', { text: rolYokAciklama('llm', rd) }),
      rd.tanimli ? h('p', { 'class': 'kucuk', text: L('Çözüm: modelleri içeren tam kopyayı bu tarayıcıda açıp Durum sekmesinden "Modelleri tarayıcı deposuna kaydet"e basın ya da model dosyalarını aşağıdan seçin.') }) : null,
      rd.tanimli ? modelDosyasiSecDugmesi(ctx, yetenekYenile, '') : null);
    return h('div', { 'class': 'bos-durum' },
      h('h3', { text: ayar.bosBaslik || L('Yerel asistan') }),
      h('p', { text: L('Yazışma bu bilgisayarda kalır; hiçbir veri dışarı gönderilmez.') }),
      h('div', { 'class': 'kisayollar' },
        h('span', null, h('kbd', { text: 'Enter' }), L(' gönder')), h('span', null, h('kbd', { text: 'Shift' }), ' + ', h('kbd', { text: 'Enter' }), L(' yeni satır')),
        h('span', null, h('kbd', { text: 'Ctrl' }), ' + ', h('kbd', { text: 'V' }), L(' görsel yapıştır')), h('span', null, h('kbd', { text: 'Esc' }), L(' durdur'))),
      on.length ? h('div', { 'class': 'oneriler' }, on) : null);
  }
  function dipteMi() { return liste.scrollHeight - liste.scrollTop - liste.clientHeight < 80; }
  function dibeIn() { liste.scrollTop = liste.scrollHeight; }

  function olcumMetni(m) {
    var p = [];
    if (typeof m.tokenSn === 'number' && isFinite(m.tokenSn)) p.push((m.tahmini ? '≈ ' : '') + L('{0} tok/sn', sayi(m.tokenSn, 1)));
    if (m.sure != null) p.push(L('{0} sn', sayi(m.sure / 1000, 1)));
    if (m.ilkMs != null) p.push(L('ilk parça {0} sn', sayi(m.ilkMs / 1000, 2)));
    return p.join(' · ');
  }
  function resimler(dizi, silinebilir) {
    return h('div', { 'class': 'kucuk-resimler' }, dizi.map(function (e, i) {
      return h('div', { 'class': 'kucuk-resim' }, h('img', { src: e.url, alt: L('Eklenen görsel {0}', i + 1) }),
        silinebilir ? dugme('', { 'aria-label': L('Görseli kaldır'), title: L('Kaldır'), onclick: function () { ekler.splice(ekler.indexOf(e), 1); eklerCiz(); } }, 'kapat') : null);
    }));
  }
  function govdeCiz(m) {
    if (!m.govde) return;
    if (m.rol === 'oku') return okuCiz(m);
    temizle(m.govde);
    if (m.gorseller && m.gorseller.length) m.govde.appendChild(resimler(m.gorseller));
    if (m.icerik) m.govde.appendChild(bicimle(m.icerik, function (k) { ctx.kopyala(k, L('Kod kopyalandı')); }));
    if (m.akiyor) (m.govde.lastElementChild && m.govde.lastElementChild.tagName === 'P' ? m.govde.lastElementChild : m.govde).appendChild(h('span', { 'class': 'imlec', 'aria-hidden': 'true' }));
    if (m.hata) m.govde.appendChild(h('div', { 'class': 'hata-kutu', text: m.hata }));
    if (m.notlar && m.notlar.length && !m.akiyor) m.notlar.forEach(function (n) { m.govde.appendChild(h('p', { 'class': 'kucuk soluk', 'data-yanit-notu': n.kod, text: n.metin })); });
    if (!m.icerik && !m.akiyor && !m.hata && !(m.gorseller && m.gorseller.length)) m.govde.appendChild(h('p', { 'class': 'soluk', text: L('(boş yanıt)') }));
  }
  function okuCiz(m) {
    temizle(m.govde);
    if (m.akiyor) { m.govde.appendChild(h('p', { 'class': 'soluk' }, L('Görsel okunuyor…'), h('span', { 'class': 'imlec' }))); return; }
    if (m.hata) { m.govde.appendChild(resimler([m.gorsel])); m.govde.appendChild(h('div', { 'class': 'hata-kutu', text: m.hata })); return; }
    var r = m.sonuc || {}, satirlar = r.satirlar || [], kelimeler = r.kelimeler || [];
    var NS = 'http://www.w3.org/2000/svg', svg = belge.createElementNS(NS, 'svg');
    svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
    var img = h('img', { src: m.gorsel.url, alt: L('Okunan görsel') });
    img.addEventListener('load', function () { svg.setAttribute('viewBox', '0 0 ' + (img.naturalWidth || 1) + ' ' + (img.naturalHeight || 1)); });
    function kutu(k, sinif) {
      var d = belge.createElementNS(NS, 'rect'), b = (k && k.kutu) || [0, 0, 0, 0];
      d.setAttribute('x', b[0]); d.setAttribute('y', b[1]); d.setAttribute('width', Math.max(0, b[2])); d.setAttribute('height', Math.max(0, b[3]));
      if (sinif) d.setAttribute('class', sinif);
      svg.appendChild(d); return d;
    }
    var kelimeKutulari = kelimeler.map(function (k) { var d = kutu(k, 'kelime'); d.style.display = 'none'; return d; });
    var satirKutulari = satirlar.map(function (s) { return kutu(s, 'satir'); });
    function guvenOran(g) { return typeof g === 'number' ? (g > 1 ? g / 100 : g) : null; }
    var satirListe = h('div', { 'class': 'oku-satirlar', role: 'list', 'aria-label': L('Okunan satırlar') }, satirlar.map(function (s, i) {
      var g = guvenOran(s.guven);
      function sec(v) { satirKutulari[i].setAttribute('class', v ? 'satir secili' : 'satir'); }
      return h('div', { 'class': 'oku-satir', role: 'listitem', tabindex: '0', onmouseenter: function () { sec(true); }, onmouseleave: function () { sec(false); }, onfocus: function () { sec(true); }, onblur: function () { sec(false); } },
        h('span', { text: s.metin }), g != null ? h('small', { text: yuzde(g, 0), title: L('Güven') }) : null);
    }));
    var ort = satirlar.length ? satirlar.reduce(function (a, s) { return a + (guvenOran(s.guven) || 0); }, 0) / satirlar.length : null;
    m.govde.appendChild(h('div', { 'class': 'oku-kart' },
      h('div', { 'class': 'oku-gorsel' }, img, svg),
      h('div', { 'class': 'oku-metin' },
        h('div', { 'class': 'sira' },
          h('span', { 'class': 'rozet', text: kelimeler.length ? L('{0} satır · {1} kelime', satirlar.length, kelimeler.length) : Lb('ocr', '{0} satır', satirlar.length) }),
          ort != null && satirlar.length ? h('span', { 'class': 'rozet', text: L('ortalama güven {0}', yuzde(ort, 0)) }) : null),
        /* When a line contains digits: the confidence score does not show the digit was read CORRECTLY (on a skewed/blurry image 004417 was read as 604417 at 95% confidence; acceptance test #11) */
        (satirlar.length ? satirlar : [{ metin: r.metin || '' }]).some(function (s) { return /\d{3,}|\d[.,]\d/.test(s.metin || ''); }) ? h('p', { 'class': 'kucuk uyari-metin', 'data-oku-uyari': 'rakam', text: L('Rakamları (tutar, IBAN, hesap ve işlem numarası) asıl belgeyle karşılaştırın: eğik, bulanık ya da düşük çözünürlüklü görselde yüksek güven yüzdesiyle bile yanlış rakam okunabilir.') }) : null,
        satirlar.length ? satirListe : h('pre', { 'class': 'es', text: r.metin || L('(metin bulunamadı)') }),
        h('div', { 'class': 'sira' },
          onayKutusu(L('Satır kutuları'), true, function (v) { satirKutulari.forEach(function (d) { d.style.display = v ? '' : 'none'; }); }),
          kelimeler.length ? onayKutusu(L('Kelime kutuları'), false, function (v) { kelimeKutulari.forEach(function (d) { d.style.display = v ? '' : 'none'; }); }) : null),
        h('div', { 'class': 'sira' },
          dugme(L('Metni kopyala'), { 'class': 'ufak', onclick: function () { ctx.kopyala(r.metin || '', L('Okunan metin kopyalandı')); } }, 'kopya'),
          dugme(L('Soruya ekle'), { 'class': 'ufak', title: L('Okunan metni yazma kutusuna ekler'), onclick: function () { yazi.value = (yazi.value ? yazi.value + '\n\n' : '') + (r.metin || ''); boyutla(); yazi.focus(); } }, 'arti')))));
  }
  function mesajCiz(m) {
    var el = m.el || (m.el = h('div'));
    el.className = 'mesaj ' + m.rol + (m.hata ? ' hata' : '');
    var ad = m.rol === 'kullanici' ? L('Siz') : m.rol === 'oku' ? L('Görselden okunan metin') : L('Asistan');
    var eylem = h('span', { 'class': 'eylemler' });
    if (!m.akiyor) {
      if (m.icerik) eylem.appendChild(dugme('', { 'class': 'sade ufak kare', title: L('Kopyala'), 'aria-label': L('İletiyi kopyala'), onclick: function () { ctx.kopyala(m.icerik, L('İleti kopyalandı')); } }, 'kopya'));
      if (m.rol === 'asistan' && mesajlar[mesajlar.length - 1] === m) eylem.appendChild(dugme('', { 'class': 'sade ufak kare', title: L('Yeniden üret'), 'aria-label': L('Yanıtı yeniden üret'), onclick: function () { if (calisan) return; mesajlar.pop(); m.el.remove(); uret(); } }, 'yenile'));
      eylem.appendChild(dugme('', { 'class': 'sade ufak kare', title: L('İletiyi sil'), 'aria-label': L('İletiyi sil'), onclick: function () { if (calisan) return; var i = mesajlar.indexOf(m); if (i >= 0) mesajlar.splice(i, 1); m.el.remove(); if (!mesajlar.length) temizle(liste, bosDurum()); } }, 'cop'));
    }
    var ol = olcumMetni(m);
    m.govde = h('div', { 'class': 'balon' });
    temizle(el, h('div', { 'class': 'mesaj-bas' }, h('b', { text: ad }), ol ? h('span', { 'class': 'olcum', text: ol }) : null,
      m.durduruldu ? h('span', { 'class': 'rozet uyari', text: L('durduruldu') }) : null, eylem), m.govde);
    govdeCiz(m);
  }
  function mesajEkle(m) {
    if (!mesajlar.length) temizle(liste);
    var onceki = mesajlar[mesajlar.length - 1];
    mesajlar.push(m); mesajCiz(m); liste.appendChild(m.el);
    if (onceki && onceki.rol === 'asistan' && !onceki.akiyor) mesajCiz(onceki);
    dibeIn();
  }
  function cizPlanla(m) {
    if (cizBekleyen) return;
    cizBekleyen = requestAnimationFrame(function () { cizBekleyen = null; var d = dipteMi(); govdeCiz(m); if (d) dibeIn(); });
  }

  /* compose area */
  var yazi = h('textarea', { rows: 1, placeholder: ayar.yerTutucu || L('Bir soru yazın ya da görsel yapıştırın…'), 'aria-label': L('İleti') });
  function boyutla() { yazi.style.height = 'auto'; yazi.style.height = Math.min(180, yazi.scrollHeight) + 'px'; }
  yazi.addEventListener('input', boyutla);
  yazi.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); gonder(); }
  });
  var eklerKutu = h('div', { hidden: true });
  function eklerCiz() { eklerKutu.hidden = !ekler.length; temizle(eklerKutu, ekler.length ? resimler(ekler, true) : null); }
  function ekEkle(bloblar) {
    var eklenen = 0;
    [].concat(bloblar || []).forEach(function (b) { if (b instanceof Blob) { ekler.push({ blob: b, url: URL.createObjectURL(b) }); eklenen++; } });
    if (eklenen) { eklerCiz(); canli.textContent = L('{0} görsel eklendi', eklenen); }
    return eklenen;
  }
  var gonderDugme = dugme(L('Gönder'), { 'class': 'birincil', onclick: function () { gonder(); } }, 'gonder');
  var durDugme = dugme(L('Durdur'), { 'class': 'dur', hidden: true, onclick: durdur }, 'dur');
  var okuDugme = dugme(L('Görselden metni oku'), { 'aria-label': L('Görselden metni oku'), title: L('Eklenen görseldeki yazıyı okur (yerel OCR); görsel yoksa dosya seçtirir'), onclick: okuBaslat }, 'tara');
  var yazma = h('div', { 'class': 'yazma' }, h('div', { 'class': 'yazma-ic' },
    h('div', { 'class': 'yazma-kutu' }, eklerKutu, yazi,
      h('div', { 'class': 'sira' },
        dugme(K ? '' : L('Görsel ekle'), { 'class': 'sade' + (K ? ' kare' : ''), title: L('Görsel ekle'), 'aria-label': L('Görsel ekle'), onclick: function () { dosyaSec('image/*', true).then(ekEkle); } }, 'gorsel'),
        okuDugme, h('span', { 'class': 'bosluk' }), canli, durDugme, gonderDugme))));
  var ortu = h('div', { 'class': 'birak-ortu', hidden: true, text: L('Görseli buraya bırakın') });
  var kok = h('div', { 'class': 'sohbet' }, ust, sistemKutu, paketSerit, liste, yazma, ortu);
  temizle(liste, bosDurum());

  var llmVar = true, ocrVar = true;
  function calismaDurumu() {
    var c = !!calisan;
    gonderDugme.hidden = c; durDugme.hidden = !c; okuDugme.disabled = c || !ocrVar;
    gonderDugme.disabled = !llmVar;
    gonderDugme.title = llmVar ? '' : L('Dil modeli yok: sohbet kullanılamıyor');
    okuDugme.title = ocrVar ? L('Eklenen görseldeki yazıyı okur (yerel OCR); görsel yoksa dosya seçtirir') : L('Metin okuma (OCR) modeli yok');
    canli.textContent = c ? L('Yanıt üretiliyor…') : '';
  }
  /* When model availability changes (storage filled, role changed) the empty state and the buttons are refreshed. */
  function yetenekYenile() {
    var a = rolDurumu(ctx.yz(), 'llm')['var'], o = rolDurumu(ctx.yz(), 'ocr')['var'], degisti = a !== llmVar;
    llmVar = a; ocrVar = o; calismaDurumu();
    if (!a) { var rdl = rolDurumu(ctx.yz(), 'llm'); if (rdl.hazir !== false && !rdl.bilinmiyor) paketKur(); }
    kok.toggleAttribute('data-model-yok', !a);
    if (!mesajlar.length && (degisti || !a)) temizle(liste, bosDurum());
  }
  var durumBirak = null;
  try { var yz0 = ctx.yz(); if (yz0 && typeof yz0.olay === 'function') { durumBirak = yz0.olay('durum', function () { if (kok.isConnected) yetenekYenile(); }); } Promise.resolve(yz0 && yz0.hazir).then(yetenekYenile, yetenekYenile); } catch (e) { }
  yetenekYenile();
  function durdur() { if (calisan) calisan.abort(); }

  function baglamAl() {
    if (!ayar.baglam || !baglamAcik) return Promise.resolve('');
    return Promise.resolve().then(function () { return typeof ayar.baglam === 'function' ? ayar.baglam() : ayar.baglam; }).then(function (b) {
      if (b == null || b === '') return '';
      var baslik = '', metin;
      if (typeof b === 'string') metin = b;
      else if (typeof b.metin === 'string') { metin = b.metin; baslik = b.baslik || ''; }
      else metin = JSON.stringify(b, null, 1);
      var azami = ayar.baglamAzami || 12000;
      if (metin.length > azami) metin = metin.slice(0, azami) + L('\n[… bağlam {0} karakterde kesildi]', azami);
      return L('\n\nAraç bağlamı{0} — kullanıcının şu an ekranında olan veri:\n', baslik ? ' (' + baslik + ')' : '') + metin;
    }, function (e) { ctx.bildir(L('Araç bağlamı alınamadı: {0}', hataMetni(e)), 'kotu'); return ''; });
  }
  function apiMesajlari() {
    return baglamAl().then(function (bag) {
      var c = [], sistem = (sistemMetni || '').trim() + bag;
      if (sistem.trim()) c.push({ rol: 'sistem', icerik: sistem });
      mesajlar.forEach(function (m) {
        if (m.akiyor) return;
        if (m.rol === 'oku') { if (m.icerik) c.push({ rol: 'kullanici', icerik: L('[Görselden okunan metin]\n') + m.icerik }); return; }
        if (m.rol === 'asistan' && !m.icerik) return;
        var o = { rol: m.rol, icerik: m.icerik || '' };
        if (m.gorseller && m.gorseller.length) o.gorseller = m.gorseller.map(function (g) { return g.blob; });
        c.push(o);
      });
      return c;
    });
  }
  function uret() {
    var a = { rol: 'asistan', icerik: '', zaman: new Date(), akiyor: true };
    mesajEkle(a);
    var ac = new AbortController(), t0 = performance.now(), ilk = null, parcaSay = 0;
    calisan = ac; calismaDurumu();
    return apiMesajlari().then(function (api) {
      a.gonderilen = api;
      /* ayar.yanitla(question, {sinyal, parca, mesajlar}) → {metin, notlar?, tokenSn?} : the host tool produces the reply through its OWN verified
         path (e.g. a fact sheet plus number checking). Returning null/undefined falls back to the ordinary model reply. Not used for messages with images. */
      var sonK = null; for (var q = mesajlar.length - 1; q >= 0 && !sonK; q--) if (mesajlar[q].rol === 'kullanici') sonK = mesajlar[q];
      if (typeof ayar.yanitla === 'function' && sonK && !(sonK.gorseller && sonK.gorseller.length)) {
        return Promise.resolve(ayar.yanitla(sonK.icerik, { sinyal: ac.signal, mesajlar: api })).then(function (o) {
          if (o == null) return ctx.yz().sohbet(api, { parca: function (t) { if (ac.signal.aborted) return; if (ilk == null) ilk = performance.now() - t0; parcaSay++; a.icerik += (t == null ? '' : t); cizPlanla(a); }, sinyal: ac.signal, azamiToken: azamiToken, sicaklik: sicaklik == null ? undefined : sicaklik });
          a.ozelNotlar = (o.notlar || []).map(function (n) { return typeof n === 'string' ? { kod: 'arac', metin: n } : n; });
          return { metin: String(o.metin == null ? '' : o.metin), tokenSn: o.tokenSn, ozel: true };
        });
      }
      return ctx.yz().sohbet(api, {
        parca: function (t) { if (ac.signal.aborted) return; if (ilk == null) ilk = performance.now() - t0; parcaSay++; a.icerik += (t == null ? '' : t); cizPlanla(a); },
        sinyal: ac.signal, azamiToken: azamiToken, sicaklik: sicaklik == null ? undefined : sicaklik
      });
    }).then(function (r) {
      if (r && typeof r.metin === 'string' && (!a.icerik || !ac.signal.aborted)) a.icerik = r.metin;
      if (r && typeof r.tokenSn === 'number' && !(r.modelCagrilmadi)) a.tokenSn = r.tokenSn;
      /* the user is shown why the reply ended and what was dropped from the context */
      a.notlar = (a.ozelNotlar || []).slice();
      if (r && r.yineleme) a.notlar.push({ kod: 'yineleme', metin: L('Model aynı cümleleri yinelemeye başladığı için yanıt burada kesildi.') });
      else if (r && r.bitis === 'uzunluk') a.notlar.push({ kod: 'uzunluk', metin: L('Yanıt {0} token sınırında kesildi. Daha uzun yanıt için “Sistem istemi” düğmesinden sınırı artırın.', azamiToken) });
      if (r && r.baglam && r.baglam.atilanIleti > 0) a.notlar.push({ kod: 'baglam', metin: L('Konuşma modelin belleğine (bağlam) sığmadığı için en eski {0} ileti bu yanıtta modele verilmedi. Yeni bir konuya “Temizle” ile başlamak yanıtları hızlandırır.', r.baglam.atilanIleti) });
      else if (r && r.baglam && r.baglam.kirpildi) a.notlar.push({ kod: 'baglam', metin: L('İleti modelin belleğine (bağlam) sığmadığı için ortasından kısaltılarak verildi.') });
      if (r && r.yol === 'ocr' && !r.modelCagrilmadi) a.notlar.push({ kod: 'ocr', metin: L('Model görseli görmedi; görselden OCR ile okunan yazıya göre yanıtladı. Rakamları (tutar, IBAN, numara) asıl belgeyle karşılaştırın.') });
    }, function (e) {
      if (!(iptalMi(e) || ac.signal.aborted)) a.hata = hataMetni(e);
    }).then(function () {
      a.akiyor = false; a.sure = performance.now() - t0; a.ilkMs = ilk;
      if (ac.signal.aborted) a.durduruldu = true;
      if (a.tokenSn == null && parcaSay > 1 && a.sure > ilk) { a.tokenSn = parcaSay / ((a.sure - ilk) / 1000); a.tahmini = true; }
      calisan = null; var d = dipteMi(); mesajCiz(a); if (d) dibeIn(); calismaDurumu();
      if (ayar.yanitGeldi) try { ayar.yanitGeldi(a.icerik, a); } catch (e) { }
      return a;
    });
  }
  function gonder(metin) {
    if (calisan) return Promise.resolve(null);
    metin = String(metin != null ? metin : yazi.value).trim();
    if (!metin && !ekler.length) { yazi.focus(); return Promise.resolve(null); }
    yetenekYenile();
    if (!llmVar) { ctx.bildir(L('Sohbet kullanılamıyor: {0}', rolYokAciklama('llm', rolDurumu(ctx.yz(), 'llm'))), 'kotu'); return Promise.resolve(null); }
    var m = { rol: 'kullanici', icerik: metin, gorseller: ekler.slice(), zaman: new Date() };
    ekler = []; eklerCiz(); yazi.value = ''; boyutla();
    mesajEkle(m);
    return uret();
  }
  function okuBaslat() {
    if (calisan) return Promise.resolve();
    var soz = ekler.length ? Promise.resolve(ekler.splice(0)) : dosyaSec('image/*', true).then(function (d) { return d.filter(gorselMi).map(function (b) { return { blob: b, url: URL.createObjectURL(b) }; }); });
    return soz.then(function (dizi) {
      eklerCiz();
      return dizi.reduce(function (p, e) { return p.then(function () { return gorselOku(e); }); }, Promise.resolve());
    });
  }
  function gorselOku(e) {
    var m = { rol: 'oku', icerik: '', gorsel: e, akiyor: true, zaman: new Date() }, t0 = performance.now();
    mesajEkle(m); okuDugme.disabled = true; canli.textContent = L('Görsel okunuyor…');
    return Promise.resolve().then(function () { return ctx.yz().oku(e.blob, {}); }).then(function (r) { m.sonuc = r || {}; m.icerik = (r && r.metin) || ''; }, function (hata) { m.hata = hataMetni(hata); })
      .then(function () { m.akiyor = false; m.sure = performance.now() - t0; mesajCiz(m); dibeIn(); okuDugme.disabled = !!calisan; canli.textContent = ''; return m; });
  }
  function sifirla() {
    if (calisan) calisan.abort();
    mesajlar.forEach(function (m) { (m.gorseller || []).concat(m.gorsel ? [m.gorsel] : []).forEach(function (g) { URL.revokeObjectURL(g.url); }); });
    mesajlar = []; temizle(liste, bosDurum()); yazi.focus();
  }
  function markdownYap() {
    var c = [L('# Sohbet — {0}', new Date().toLocaleString(YEREL)), '', L('> Sistem istemi: {0}', (sistemMetni || '').replace(/\n/g, ' ')), ''];
    mesajlar.forEach(function (m) {
      var ad = m.rol === 'kullanici' ? L('Siz') : m.rol === 'oku' ? L('Görselden okunan metin') : L('Asistan'), ol = olcumMetni(m);
      c.push('## ' + ad + (ol ? '  (' + ol + ')' : ''));
      if (m.gorseller && m.gorseller.length) c.push(L('_[{0} görsel eklendi]_', m.gorseller.length));
      c.push(m.icerik || (m.hata ? L('HATA: {0}', m.hata) : ''), '');
    });
    return c.join('\n');
  }
  function disaAktar(tur) {
    if (!mesajlar.length) { ctx.bildir(L('Dışa aktarılacak ileti yok')); return; }
    if (tur === 'md') return indir(L('sohbet') + '_' + zamanDamga() + '.md', markdownYap(), 'text/markdown;charset=utf-8');
    indir(L('sohbet') + '_' + zamanDamga() + '.json', JSON.stringify({
      bicim: 'yz-sohbet-1', tarih: new Date().toISOString(), sistem: sistemMetni, azamiToken: azamiToken, sicaklik: sicaklik,
      mesajlar: mesajlar.map(function (m) {
        return { rol: m.rol, icerik: m.icerik, gorselSayisi: (m.gorseller || []).length + (m.gorsel ? 1 : 0), zaman: m.zaman && m.zaman.toISOString(), tokenSn: m.tokenSn, tokenSnTahmini: !!m.tahmini, sureMs: m.sure && Math.round(m.sure), ilkParcaMs: m.ilkMs && Math.round(m.ilkMs), durduruldu: !!m.durduruldu, hata: m.hata, okuSonuc: m.sonuc };
      })
    }, null, 2), 'application/json');
  }

  /* paste and drag-and-drop */
  function yapistir(e) {
    if (e.yzIslendi) return false;
    var g = aktarimGorselleri(e.clipboardData);
    if (!g.length) return false;
    e.yzIslendi = true; e.preventDefault(); ekEkle(g); yazi.focus(); return true;
  }
  kok.addEventListener('paste', yapistir);
  var surukSay = 0;
  function dosyaVar(e) { var t = e.dataTransfer && e.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, 'Files') >= 0; }
  /* Drag-and-drop events do not leak out of the chat (stopPropagation): otherwise the host tool's own "drop a file" handler would take in the same file. */
  kok.addEventListener('dragenter', function (e) { if (!dosyaVar(e)) return; e.stopPropagation(); e.preventDefault(); surukSay++; ortu.hidden = false; });
  kok.addEventListener('dragover', function (e) { if (dosyaVar(e)) { e.stopPropagation(); e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  kok.addEventListener('dragleave', function (e) { if (!dosyaVar(e)) return; e.stopPropagation(); surukSay = Math.max(0, surukSay - 1); if (!surukSay) ortu.hidden = true; });
  kok.addEventListener('drop', function (e) {
    if (!dosyaVar(e)) return;
    e.stopPropagation(); e.preventDefault(); surukSay = 0; ortu.hidden = true;
    var g = aktarimGorselleri(e.dataTransfer), df = e.dataTransfer && e.dataTransfer.files;
    if (g.length) ekEkle(g);
    else if (paketT && !paketSerit.hidden && df && df.length) paketT.ekle(Array.prototype.slice.call(df));   /* language model package files */
    else ctx.bildir(L('Yalnız görsel dosyaları eklenebilir'), 'kotu');
  });
  kok.addEventListener('keydown', function (e) { if (e.key === 'Escape' && calisan) { e.stopPropagation(); e.preventDefault(); durdur(); } });

  if (devral) {
    yazi.value = devral.yazi || '';
    ekler = devral.ekler || []; eklerCiz();
    if (devral.mesajlar.length) { temizle(liste); mesajlar = devral.mesajlar.slice(); mesajlar.forEach(function (m) { m.el = null; m.govde = null; mesajCiz(m); liste.appendChild(m.el); }); }
  }
  return {
    /* devret(): stops a running reply and returns the state a replacement view takes over through ayar.devral */
    devret: function () {
      if (calisan) calisan.abort();
      if (typeof durumBirak === 'function') try { durumBirak(); } catch (e) { }
      return { mesajlar: mesajlar.filter(function (m) { return !m.akiyor; }), onayarId: onayarId, sistemMetni: sistemMetni, azamiToken: azamiToken, sicaklik: sicaklik, baglamAcik: baglamAcik, yazi: yazi.value, ekler: ekler.slice() };
    },
    el: kok, gonder: gonder, durdur: durdur, ekEkle: ekEkle, yapistir: yapistir, temizle: sifirla, gorselOku: okuBaslat,
    odak: function () { yazi.focus(); }, mesajlar: function () { return mesajlar; },
    yaz: function (t) { yazi.value = t; boyutla(); }, calisiyor: function () { return !!calisan; }
  };
}
