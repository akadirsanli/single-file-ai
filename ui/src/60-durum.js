/* ---------- Status ("Durum"): engines, speed measurement, memory, version, privacy ---------- */
var ROL_BILGI = {
  llm: { ad: N('Dil modeli'), aciklama: N('Sohbet, alan çıkarma, görsele soru') },
  embed: { ad: N('Metin gömme'), aciklama: N('Sınıflandırma, eşleme, kümeleme, yönlendirme') },
  imgEmbed: { ad: N('Görüntü gömme'), aciklama: N('Görsel benzerliği ve görselle öğretme') },
  ocr: { ad: N('Metin okuma (OCR)'), aciklama: N('Görseldeki yazıyı metne çevirme') }
};
var ROL_ALAN_ADI = { id: N('Model'), n_ctx: N('Bağlam (token)'), diller: N('Diller'), tur: N('Tür'), mmproj: N('Görsel eki'), lora: 'LoRA', kaynak: N('Kaynak'), sablon: N('Şablon'), motor: N('Motor'), arkaUc: N('Arka uç'), cihaz: N('Cihaz'), isParcacigi: N('İş parçacığı') };
/* Test image for the OCR / image-embedding speed measurement; the text is Turkish on purpose (it exercises the letters İĞÜŞÖÇ). */
function olcumTuvali() {
  var c = h('canvas'); c.width = 900; c.height = 260;
  var x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#111'; x.font = '40px Arial, sans-serif';
  x.fillText('Örnek Bankası A.Ş. dekont', 30, 70); x.fillText('Tutar: 125.000,00 TL', 30, 140); x.fillText('Tarih: 14.03.2025 İĞÜŞÖÇ', 30, 210);
  return new Promise(function (coz) { c.toBlob(function (b) { coz(b); }, 'image/png'); });
}
function ayrintiMetni(v) {
  if (v == null) return '–';
  if (typeof v === 'boolean') return v ? L('var') : L('yok');
  if (typeof v === 'number') return v > 65536 ? bayt(v) : sayi(v, Number.isInteger(v) ? 0 : 2);
  if (Array.isArray(v)) return v.length > 6 ? L('{0} öğe', v.length) : v.map(function (x) { return typeof x === 'object' ? JSON.stringify(x) : String(x); }).join(', ');
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch (e) { return String(v); } }
  return String(v);
}
function ozellikListesi(ciftler) {
  var dl = h('dl', { 'class': 'ozellik' });
  ciftler.forEach(function (c) { if (c) { dl.appendChild(h('dt', { text: c[0] })); dl.appendChild(h('dd', { text: c[1] })); } });
  return dl;
}

var BELLEK_ADI = { tahminiBayt: N('Bellek (tahmin)'), toplam: N('Bellek (toplam)'), jsYigin: N('JS yığını'), jsYiginSinir: N('JS yığını sınırı'), gomuluBayt: N('Dosyaya gömülü modeller (açılmış boyut)'), bellekBayt: N('Elle eklenen dosyalar'), depoBayt: N('Tarayıcı deposundaki modeller'), kota: N('Depo kotası'), kullanim: N('Depo kullanımı') };
var CIHAZ_ADI = { webgpu: 'WebGPU', cekirdek: N('İşlemci çekirdeği'), isParcacigi: N('İş parçacığı'), simd: 'SIMD', jspi: 'JSPI', bellekGB: N('Cihaz belleği (GB, yaklaşık)'), izole: N('Çapraz köken yalıtımı'), yerliBase64: N('Yerli Base64 çözücü'), gzip: N('Gzip açma'), dosyaProtokolu: N('file:// ile açıldı'), depo: N('Tarayıcı deposu (IndexedDB)') };
var MOTOR_DURUM_ADI = { yok: NB('motor', 'yok'), kapali: NB('motor', 'kapalı'), bos: NB('motor', 'boşta'), aciliyor: NB('motor', 'açılıyor'), hazir: NB('motor', 'hazır'), mesgul: NB('motor', 'çalışıyor'), hata: NB('motor', 'hata'), motorsuz: NB('motor', 'motor gerektirmez') };
function durumSekmesi(ctx) {
  var olcumler = {}, mesgul = {}, hatalar = {};
  var motorKutu = h('div', { 'class': 'motorlar' }), sistemKutu = h('div'), agKutu = h('span'), paketKutu = h('div', { 'data-paket': '' }), paketT = null;
  /* The "add a language model" panel (the Embedder module loads after the UI; the panel is built on first draw). It hides itself when the language model is inside the file. */
  function paketKur() { if (paketT) return; try { var g = ctx.yz().gomucu; if (g && typeof g.paketPanel === 'function') paketT = g.paketPanel(paketKutu, { kuruluysaGizle: true }); } catch (e) { paketT = null; } }

  function isinma(rol) {
    var yz = ctx.yz();
    if (typeof yz.yukle === 'function') return Promise.resolve(yz.yukle(rol));
    if (rol === 'llm') return yz.sohbet([{ rol: 'kullanici', icerik: L('Merhaba') }], { azamiToken: 1 });
    if (rol === 'embed') return yz.gom([L('ısınma')]);
    return olcumTuvali().then(function (b) { return rol === 'ocr' ? yz.oku(b, {}) : yz.gorselGom(b); });
  }
  function olc(rol) {
    var yz = ctx.yz(), t0 = performance.now();
    if (rol === 'llm') {
      var ilk = null, parca = 0;
      return yz.sohbet([{ rol: 'kullanici', icerik: L('Düzenli yedek almanın amacını üç cümleyle açıkla.') }], { azamiToken: 64, sicaklik: 0, parca: function () { if (ilk == null) ilk = performance.now() - t0; parca++; } }).then(function (r) {
        var sure = performance.now() - t0, hiz = r && typeof r.tokenSn === 'number' ? r.tokenSn : (parca > 1 ? parca / ((sure - ilk) / 1000) : null);
        return { deger: hiz, birim: L('tok/sn'), ek: (parca ? L('{0} parça · ', parca) : '') + L('ilk parça {0} · toplam {1} sn', ilk == null ? '–' : L('{0} sn', sayi(ilk / 1000, 2)), sayi(sure / 1000, 1)) };
      });
    }
    if (rol === 'embed') {
      var ek = Math.random().toString(36).slice(2, 8), metinler = [];
      for (var i = 0; i < 24; i++) metinler.push(L('Hız ölçümü için örnek işlem açıklaması {0} {1} fatura ödemesi EFT', i, ek));
      return Promise.resolve(yz.gom([L('ısınma {0}', ek)])).then(function () { t0 = performance.now(); return yz.gom(metinler, { tur: 'belge' }); }).then(function (v) {
        var sure = performance.now() - t0;
        return { deger: metinler.length / (sure / 1000), birim: L('metin/sn'), ek: L('{0} metin · {1} ms', metinler.length, sayi(sure, 0)) + (v && v[0] ? L(' · {0} boyut', v[0].length) : '') };
      });
    }
    return olcumTuvali().then(function (b) {
      t0 = performance.now();
      return Promise.resolve(rol === 'ocr' ? yz.oku(b, {}) : yz.gorselGom(b)).then(function (r) {
        var sure = performance.now() - t0;
        return { deger: sure / 1000, birim: L('sn / görsel'), ondalik: 2, ek: rol === 'ocr' ? L('900×260 deneme görseli · {0} satır okundu', ((r && r.satirlar) || []).length) : L('900×260 deneme görseli') };
      });
    });
  }
  function calis(rol, is, sonra) {
    if (mesgul[rol]) return Promise.resolve();
    mesgul[rol] = is; delete hatalar[rol]; ciz();
    return Promise.resolve().then(function () { return ctx.yz().hazir; }).then(function () { return sonra(); })
      .then(function (r) { if (r && r.birim) olcumler[rol] = r; }, function (e) { hatalar[rol] = hataMetni(e); })
      .then(function () { delete mesgul[rol]; ciz(); });
  }
  function durumAl() { return Promise.resolve().then(function () { return ctx.yz().durum(); }); }
  function varlikBoyutlari() {
    var m = {}, yz = ctx.yz();
    try { if (yz.varlik && typeof yz.varlik.liste === 'function') (yz.varlik.liste() || []).forEach(function (v) { if (v && v.ad) m[v.ad] = v.boyut; }); } catch (e) { }
    return m;
  }
  function motorKarti(rol, r, boyutlar) {
    r = r || {};
    var b = ROL_BILGI[rol] || { ad: rol, aciklama: '' }, tanimli = r.id != null || r['var'] === true || !!r.tanim || (Array.isArray(r.dosyalar) && r.dosyalar.length > 0), varMi = tanimli && r['var'] !== false;
    var eksik = Array.isArray(r.eksik) ? r.eksik : [], sonHata = r.hata || r.sonHata, t = (r.tanim && typeof r.tanim === 'object') ? r.tanim : {};
    if (sonHata && typeof sonHata === 'object') sonHata = sonHata.mesaj || sonHata.message || JSON.stringify(sonHata);
    var rozet = !tanimli ? h('span', { 'class': 'rozet', text: L('Gömülü değil') })
      : !varMi ? h('span', { 'class': 'rozet kotu' }, h('span', { 'class': 'nokta' }), eksik.length ? L('Dosya eksik') : L('Kullanılamıyor'))
      : mesgul[rol] ? h('span', { 'class': 'rozet uyari' }, h('span', { 'class': 'nokta' }), mesgul[rol])
        : (sonHata || hatalar[rol]) ? h('span', { 'class': 'rozet kotu' }, h('span', { 'class': 'nokta' }), L('Hata'))
          : (r.yukleniyor || r.durum === 'aciliyor') ? h('span', { 'class': 'rozet uyari' }, h('span', { 'class': 'nokta' }), L('Yükleniyor'))
            : r.yuklu ? h('span', { 'class': 'rozet iyi' }, h('span', { 'class': 'nokta' }), L('Yüklü')) : h('span', { 'class': 'rozet vurgu' }, h('span', { 'class': 'nokta' }), L('Hazır, bellekte değil'));
    var boyutBayt = [r.bayt, r.boyutBayt, r.dosyaBoyutu, r.boyut].filter(function (x) { return typeof x === 'number' && x > 65536; })[0];
    if (boyutBayt == null && Array.isArray(r.dosyalar) && boyutlar) { var top = 0, bulunan = 0; r.dosyalar.forEach(function (d) { if (typeof boyutlar[d] === 'number') { top += boyutlar[d]; bulunan++; } }); if (bulunan) boyutBayt = top; }
    var vektor = [r.boyutVektor, r.boyut, t.boyut].filter(function (x) { return typeof x === 'number' && x > 0 && x <= 65536; })[0];
    var ciftler = [];
    if (tanimli) {
      ciftler.push([L('Model'), r.id != null ? String(r.id) : (Array.isArray(r.diller || (r.tanim && r.tanim.diller)) ? (r.diller || r.tanim.diller).join(' + ') : '–')], [L('Boyut'), boyutBayt != null ? bayt(boyutBayt) : '–']);
      if (vektor != null && (rol === 'embed' || rol === 'imgEmbed')) ciftler.push([L('Vektör boyutu'), sayi(vektor)]);
      if (Array.isArray(r.dosyalar) && r.dosyalar.length) ciftler.push([L('Dosyalar'), eksik.length ? L('{0} dosya ({1} eksik: {2})', r.dosyalar.length, eksik.length, eksik.slice(0, 3).join(', ')) : L('{0} dosya', r.dosyalar.length)]); else if (r.dosya) ciftler.push([L('Dosya'), String(r.dosya)]);
      if (typeof r.durum === 'string') ciftler.push([L('Motor'), (r.motor ? r.motor + ' · ' : '') + (MOTOR_DURUM_ADI[r.durum] ? Lb('motor', MOTOR_DURUM_ADI[r.durum]) : r.durum)]);
      var ek = Object.assign({}, { n_ctx: t.n_ctx, diller: t.diller, tur: t.tur, mmproj: t.mmproj === undefined ? undefined : !!t.mmproj, lora: t.lora ? String(t.lora) : undefined }, r);
      Object.keys(ek).forEach(function (k) {
        if (/^(var|yuklu|yukleniyor|id|bayt|boyutBayt|dosyaBoyutu|boyut|boyutVektor|dosyalar|dosya|hata|sonHata|onek|tanim|eksik|motorVar|motor|durum)$/.test(k)) return;
        var v = ek[k]; if (v == null || typeof v === 'function' || (Array.isArray(v) && !v.length)) return;
        ciftler.push([ROL_ALAN_ADI[k] ? L(ROL_ALAN_ADI[k]) : k, ayrintiMetni(v)]);
      });
    }
    r = Object.assign({}, r, { hata: sonHata });
    var o = olcumler[rol];
    return h('section', { 'class': 'kart', 'data-rol': rol, 'aria-label': L(b.ad) },
      h('div', { 'class': 'kart-bas' }, h('h3', { text: L(b.ad) }), h('span', { 'class': 'bosluk' }), rozet),
      h('div', { 'class': 'kart-govde' },
        h('p', { 'class': 'kucuk soluk', text: L(b.aciklama) }),
        tanimli ? ozellikListesi(ciftler) : h('p', { 'class': 'soluk', text: rol === 'llm' ? L('Dil modeli bu dosyada kurulu değil; sohbet, alan çıkarma ve görsele soru kapalıdır. Yukarıdaki “Dil modeli ekle” bölümünden paket dosyalarını seçerek ekleyebilirsiniz.') : L('Bu yeteneğin modeli bu dosyaya gömülmemiş; ilgili işlevler kapalıdır.') }),
        tanimli && !varMi ? h('div', { 'class': 'uyari-kutu', text: eksik.length ? L('Model dosyaları bu dosyada ya da tarayıcı deposunda bulunamadı; yetenek kapalı.') : L('Bu yetenek şu an kullanılamıyor.') }) : null,
        o ? h('div', { 'class': 'bilgi-kutu', 'data-olcum': rol }, h('b', { text: sayi(o.deger, o.ondalik == null ? 1 : o.ondalik) + ' ' + o.birim }), o.ek ? h('div', { 'class': 'kucuk soluk', text: o.ek }) : null) : null,
        (r.hata || hatalar[rol]) ? h('div', { 'class': 'hata-kutu', text: String(hatalar[rol] || r.hata) }) : null,
        varMi ? h('div', { 'class': 'sira' },
          r.yuklu ? dugme(L('Bellekten boşalt'), { disabled: !!mesgul[rol] || typeof ctx.yz().bosalt !== 'function', title: typeof ctx.yz().bosalt === 'function' ? L('Modeli bellekten çıkarır; sonraki kullanımda yeniden yüklenir') : L('Bu çekirdek sürümü elle boşaltmayı desteklemiyor'), onclick: function () { calis(rol, L('Boşaltılıyor'), function () { return ctx.yz().bosalt(rol); }); } })
            : dugme(L('Yükle'), { disabled: !!mesgul[rol], title: L('Modeli şimdi belleğe alır (yoksa ilk kullanımda kendiliğinden yüklenir)'), onclick: function () { calis(rol, L('Yükleniyor'), function () { return isinma(rol); }); } }, 'yukle'),
          dugme(L('Hız ölç'), { disabled: !!mesgul[rol], onclick: function () { calis(rol, L('Ölçülüyor'), function () { return olc(rol); }); } }, 'oynat')) : null));
  }
  function agIstekleri() {
    var l = [];
    try { l = performance.getEntriesByType('resource').filter(function (e) { return /^(https?|wss?):/i.test(e.name); }).map(function (e) { return e.name; }); } catch (e) { }
    return l;
  }
  function ciz() {
    paketKur();
    return durumAl().then(function (d) {
      d = d || {};
      var roller = d.roller || {}, sira = ['llm', 'embed', 'imgEmbed', 'ocr'].concat(Object.keys(roller).filter(function (k) { return !ROL_BILGI[k]; }));
      var boyutlar = varlikBoyutlari();
      temizle(motorKutu, sira.map(function (rol) { return motorKarti(rol, roller[rol], boyutlar); }));
      var bellek = d.bellek, cihaz = d.cihaz, ciftler = [[L('Sürüm'), d.surum ? L('YZ Çekirdek {0}', d.surum) : '–']];
      var gorulen = {};
      function nesneEkle(n, adlar, on) { Object.keys(n).forEach(function (k) { var v = n[k]; if (v == null || typeof v === 'object') return; gorulen[k] = 1; ciftler.push([adlar[k] ? L(adlar[k]) : on + ' · ' + k, ayrintiMetni(v)]); }); }
      if (bellek != null) { if (typeof bellek === 'object') nesneEkle(bellek, BELLEK_ADI, L('Bellek')); else ciftler.push([L('Bellek (tahmin)'), ayrintiMetni(bellek)]); }
      if (!gorulen.jsYigin && performance.memory && performance.memory.usedJSHeapSize) ciftler.push([L('JS yığını'), L('{0} (tarayıcı ölçümü)', bayt(performance.memory.usedJSHeapSize))]);
      if (cihaz != null) { if (typeof cihaz === 'object') nesneEkle(cihaz, CIHAZ_ADI, L('Cihaz')); else ciftler.push([L('Cihaz'), String(cihaz)]); }
      if (!gorulen.bellekGB && navigator.deviceMemory) ciftler.push([L('Cihaz belleği'), navigator.deviceMemory >= 8 ? L('≈ {0} GB ya da üstü', navigator.deviceMemory) : '≈ ' + navigator.deviceMemory + ' GB']);
      if (!gorulen.cekirdek) ciftler.push([L('İşlemci'), L('{0} mantıksal çekirdek', navigator.hardwareConcurrency || '?')]);
      if (!gorulen.webgpu) ciftler.push(['WebGPU', navigator.gpu ? L('var') : L('yok')]);
      if (d.mod) ciftler.push([L('Gömme kipi'), d.mod === 'tam' ? L('tam (modeller dosyanın içinde)') : d.mod === 'ince' ? L('ince (modeller tarayıcı deposundan)') : String(d.mod)]);
      if (!gorulen.dosyaProtokolu) ciftler.push([L('Açılış'), location.protocol === 'file:' ? L('Yerel dosya (file://)') : location.protocol.replace(':', '')]);
      temizle(sistemKutu, ozellikListesi(ciftler));
      var ag = agIstekleri();
      agKutu.textContent = ag.length ? L('Uyarı: tarayıcı bu oturumda {0} dış kaynak isteği kaydetti: {1}', ag.length, ag.slice(0, 3).join(', ')) : L('Tarayıcının bu oturumda kaydettiği dış ağ isteği: 0.');
    }, function (e) { temizle(motorKutu, h('div', { 'class': 'hata-kutu', text: L('Durum okunamadı: {0}', hataMetni(e)) })); });
  }
  function tumunuOlc() {
    return durumAl().then(function (d) {
      var roller = (d && d.roller) || {};
      return Object.keys(roller).filter(function (k) { return roller[k] && roller[k]['var'] !== false; }).reduce(function (p, rol) { return p.then(function () { return calis(rol, L('Ölçülüyor'), function () { return olc(rol); }); }); }, Promise.resolve());
    });
  }
  /* full copy: copies the embedded models into browser storage; thin copies (and tools embedded thin) read the models from there */
  var depoYazi = h('span', { 'class': 'kucuk soluk', role: 'status' });
  var depoDugme = dugme(L('Modelleri tarayıcı deposuna kaydet'), { 'data-depoya-aktar': '', title: L('Bu dosyadaki modelleri bu tarayıcının yerel deposuna kopyalar; ince kopyalar modelleri oradan okur'), onclick: function () {
    var yz = ctx.yz(); depoDugme.disabled = true; depoYazi.textContent = L('Kaydediliyor…');
    Promise.resolve().then(function () { return yz.varlik.depoyaAktar(null, { ilerleme: function (p) { if (p && typeof p.oran === 'number') depoYazi.textContent = L('Kaydediliyor… %{0}', Math.round(p.oran * 100)); } }); }).then(function (l) {
      depoYazi.textContent = L('{0} dosya depoda. Bu tarayıcıda açılan ince kopyalar artık modelleri bulur.', sayi((l || []).length));
    }, function (e) { depoYazi.textContent = L('Depoya kaydedilemedi: {0}', hataMetni(e)); }).then(function () { depoDugme.disabled = false; ciz(); });
  } }, 'indir');
  var depoSira = h('div', { 'class': 'sira', hidden: true }, depoDugme, depoYazi);
  function depoSiraDenetle() { try { var yz = ctx.yz(), d = yz.durum(); depoSira.hidden = !(d && d.mod === 'tam' && yz.varlik && typeof yz.varlik.depoyaAktar === 'function' && d.cihaz && d.cihaz.depo !== false); } catch (e) { depoSira.hidden = true; } }
  var el = h('div', { 'class': 'sayfa' },
    h('div', { 'class': 'gizlilik', role: 'note' }, ikon('kilit'), h('div', null,
      h('b', { text: L('Hiçbir veri bu bilgisayardan çıkmaz.') }),
      h('span', { text: L('Modeller bu dosyanın içinde ya da bu tarayıcının yerel deposundadır ve yalnız tarayıcınızda çalışır. Yazdıklarınız, yapıştırdığınız tablolar ve görseller hiçbir sunucuya gönderilmez; internet bağlantısı gerekmez. ') }), agKutu)),
    h('div', { 'class': 'sira' }, h('h2', { text: L('Motorlar') }), h('span', { 'class': 'bosluk' }),
      dugme(L('Tümünü ölç'), { onclick: tumunuOlc }, 'oynat'), dugme(L('Yenile'), { onclick: ciz }, 'yenile')),
    paketKutu, motorKutu,
    h('section', { 'class': 'kart', 'aria-label': L('Sistem') }, h('div', { 'class': 'kart-bas' }, h('h2', { text: L('Sistem') })), h('div', { 'class': 'kart-govde' }, sistemKutu, depoSira,
      h('p', { 'class': 'kucuk soluk', text: L('Bellek değerleri tahmindir. Modeller ilk kullanımda yüklenir; kullanılmayan motoru boşaltarak bellek açabilirsiniz.') }))));
  return { el: el, goster: function () { depoSiraDenetle(); return ciz(); }, yenile: ciz };
}
