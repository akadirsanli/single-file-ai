/* ---------- shell: shadow root, theme, tabs, embedded window, public UI API ---------- */
var stilSayfasi = null, kokler = [], temaSecimi = yerelAl('tema') || 'oto', uygulama = null, pencereSohbet = null, kayitliSekmeler = {};
var SEKMELER = [{ id: 'sohbet', ad: N('Sohbet') }, { id: 'hat', ad: N('Hat') }, { id: 'ogret', ad: N('Öğret') }, { id: 'gom', ad: N('Göm') }, { id: 'durum', ad: N('Durum') }];

function golgeKur(barindiran) {
  var g = barindiran.attachShadow({ mode: 'open' });
  try {
    if (!stilSayfasi) { stilSayfasi = new CSSStyleSheet(); stilSayfasi.replaceSync(STIL); }
    g.adoptedStyleSheets = [stilSayfasi];
  } catch (e) { g.appendChild(h('style', { text: STIL })); }
  return g;
}
function temaCoz(secim) {
  if (secim === 'acik' || secim === 'koyu') return secim;
  try { return pencere.matchMedia('(prefers-color-scheme: dark)').matches ? 'koyu' : 'acik'; } catch (e) { return 'acik'; }
}
/* Theme of the host page: an explicit declaration (data-theme, class, color-scheme) → otherwise the brightness of the body background. → 'acik'|'koyu'|null */
function konakTemasi() {
  try {
    var kok = belge.documentElement, govde = belge.body, i, el, v;
    for (i = 0; i < 2; i++) {
      el = i ? govde : kok; if (!el) continue;
      v = (el.getAttribute('data-theme') || el.getAttribute('data-bs-theme') || el.getAttribute('data-tema') || el.getAttribute('data-color-mode') || '').toLowerCase();
      if (/dark|koyu|night|gece/.test(v)) return 'koyu';
      if (/light|acik|açık|day/.test(v)) return 'acik';
      v = ' ' + String(el.className && el.className.baseVal != null ? el.className.baseVal : el.className || '').toLowerCase() + ' ';
      if (/[ _-](dark|koyu|dark-mode|dark-theme|theme-dark|night)[ _-]/.test(v)) return 'koyu';
      if (/[ _-](light|light-mode|light-theme|theme-light)[ _-]/.test(v)) return 'acik';
    }
    for (i = 0; i < 2; i++) {
      el = i ? kok : govde; if (!el) continue;
      var m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/.exec(pencere.getComputedStyle(el).backgroundColor || '');
      if (!m) continue;
      var alfa = m[4] == null ? 1 : (/%$/.test(m[4]) ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
      if (alfa < 0.5) continue;
      return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255 < 0.45 ? 'koyu' : 'acik';
    }
    var cs = String(pencere.getComputedStyle(kok).colorScheme || '');
    if (/dark/.test(cs) && !/light/.test(cs)) return 'koyu';
    if (/dark/.test(cs) && pencere.matchMedia('(prefers-color-scheme: dark)').matches) return 'koyu';
    return 'acik';                                   /* a page with no declared background is white */
  } catch (e) { return null; }
}
function temaUygula() {
  kokler = kokler.filter(function (k) { return k.el.isConnected; });
  kokler.forEach(function (k) {
    var t = k.sabit ? temaCoz(k.sabit) : (k.konak && !uygulama && konakTemasi()) || temaCoz(temaSecimi);
    if (k.el.getAttribute('data-tema') !== t) k.el.setAttribute('data-tema', t);
    if (k.degisti) k.degisti();
  });
}
var konakIzleniyor = false, konakZaman = null;
function konakIzle() {
  if (konakIzleniyor || typeof MutationObserver !== 'function') return;
  konakIzleniyor = true;
  var g = new MutationObserver(function () { clearTimeout(konakZaman); konakZaman = setTimeout(temaUygula, 60); });
  var o = { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-bs-theme', 'data-tema', 'data-color-mode'] };
  try { g.observe(belge.documentElement, o); if (belge.body) g.observe(belge.body, o); } catch (e) { }
}
try { pencere.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', temaUygula); } catch (e) { }
function temaAyarla(ad) {
  if (ad === 'acik' || ad === 'koyu' || ad === 'oto') { temaSecimi = ad; yerelKoy('tema', ad); temaUygula(); }
  return temaCoz(temaSecimi);
}
function yzAl() {
  var y = pencere.YZ;
  if (!y) { pencere.YZ = {}; y = pencere.YZ; }
  if (typeof y.durum !== 'function' && typeof y.sohbet !== 'function') sahteKur(y);
  return y;
}
function baglamKur(kok) {
  var kutu = h('div', { 'class': 'bildirimler', 'aria-live': 'polite' });
  function bildir(mesaj, tur) {
    var b = h('div', { 'class': 'bildirim ' + (tur || ''), role: tur === 'kotu' ? 'alert' : 'status', text: mesaj });
    kutu.appendChild(b); setTimeout(function () { b.remove(); }, tur === 'kotu' ? 5000 : 2600);
  }
  return {
    yz: function () { return pencere.YZ; }, bildir: bildir, kutu: kutu,
    kopyala: function (metin, mesaj) { return panoyaYaz(metin).then(function (ok) { bildir(ok ? (mesaj || L('Panoya kopyalandı')) : L('Panoya kopyalanamadı; metni elle seçip kopyalayın'), ok ? '' : 'kotu'); return ok; }); }
  };
}
function ilerlemeOrani(p) {
  if (typeof p === 'number') return p;
  if (!p) return null;
  if (typeof p.oran === 'number') return p.oran;
  var a = p.yuklenen != null ? p.yuklenen : p.biten != null ? p.biten : p.allDone != null ? p.allDone : p.done, b = p.toplam != null ? p.toplam : p.allTotal != null ? p.allTotal : p.total;
  return (typeof a === 'number' && typeof b === 'number' && b > 0) ? a / b : null;
}

/* --- standalone app --- */
function uygulamaAc(sec) {
  sec = sec || {};
  if (sec.dil) dilVarsayilanKoy(sec.dil);
  if (uygulama) { if (sec.sekme) uygulama.sekmeSec(sec.sekme); return uygulama; }
  return uygulamaKur(sec, null);
}
/* Builds the app. `eski` is the handle of the instance being replaced when the interface language changes: the host element, the shadow
   root and the handle object are kept, everything inside is rebuilt in the new language, and the views take over the old views' state. */
function uygulamaKur(sec, eski) {
  var yz = yzAl(), hedef = sec.hedef || belge.body, tamSayfa = sec.tamSayfa === true || hedef === belge.body || hedef === belge.documentElement || (sec.tamSayfa !== false && (hedef.clientHeight < 240 || (hedef.clientHeight >= window.innerHeight - 2 && hedef.clientWidth >= window.innerWidth - 40)));   /* a slot with no height (e.g. the empty div of the kernel build) → whole page */
  var barindiran = eski ? eski.el : h('div', { 'data-yz-arayuz': 'uygulama' });
  var bs = barindiran.style;
  if (eski) { /* keeps its placement */ }
  else if (tamSayfa) { bs.position = 'fixed'; bs.top = bs.left = bs.right = bs.bottom = '0'; bs.zIndex = '2147482000'; }
  else { bs.position = 'relative'; bs.display = 'block'; bs.width = '100%'; bs.height = '100%'; bs.minHeight = '480px'; }
  var golge = eski ? eski.kok : golgeKur(barindiran), kok = h('div', { 'class': 'kok uygulama', lang: DIL }), ctx = baglamKur(kok);
  var sekmeler = SEKMELER.map(function (s) { return { id: s.id, ad: L(s.ad) }; }), aktif = null, gorunumler = {};
  var devralinan = (eski && eski._devral) || {}, birakanlar = [];
  Object.keys(kayitliSekmeler).forEach(function (id) { if (!sekmeler.some(function (s) { return s.id === id; })) sekmeler.splice(sekmeler.length - 1, 0, { id: id, ad: kayitliSekmeler[id].baslik || id }); });

  var surumYazi = h('small'), temaDugme = dugme('', { 'class': 'sade kare', onclick: function () { temaAyarla(temaCoz(temaSecimi) === 'koyu' ? 'acik' : 'koyu'); } });
  function temaDugmeYaz() { var koyu = kok.getAttribute('data-tema') === 'koyu', ad = koyu ? L('Açık temaya geç') : L('Koyu temaya geç'); temizle(temaDugme, ikon(koyu ? 'gunes' : 'ay')); temaDugme.title = ad; temaDugme.setAttribute('aria-label', ad); }
  var sekmeCubugu = h('div', { 'class': 'sekmeler', role: 'tablist', 'aria-label': L('Bölümler') });
  var govde = h('div', { 'class': 'govde' });
  /* the badge text is hidden in a narrow window (stil.css), where only the lock icon stays; the title/aria-label carry the meaning */
  var yerelRozet = h('span', { 'class': 'rozet iyi', role: 'img', 'aria-label': L('Yerel · ağ yok'), title: L('Her şey bu bilgisayarda çalışır; hiçbir veri dışarı gönderilmez.') }, ikon('kilit'), h('span', { 'class': 'rozet-yazi', text: L('Yerel · ağ yok') }));
  /* when the tabs overflow in a narrow window: arrow buttons at the edges + a fade, and the selected tab is scrolled into view */
  var solOk = h('button', { 'class': 'sekme-ok', type: 'button', tabindex: '-1', 'aria-label': L('Önceki sekmeler'), title: L('Önceki sekmeler'), hidden: true, text: '‹', onclick: function () { sekmeCubugu.scrollBy({ left: -140, behavior: 'smooth' }); } });
  var sagOk = h('button', { 'class': 'sekme-ok', type: 'button', tabindex: '-1', 'aria-label': L('Diğer sekmeler'), title: L('Diğer sekmeler'), hidden: true, text: '›', onclick: function () { sekmeCubugu.scrollBy({ left: 140, behavior: 'smooth' }); } });
  var sekmeSar = h('div', { 'class': 'sekme-sar' }, solOk, sekmeCubugu, sagOk);
  function tasmaDenetle() {
    var sol = sekmeCubugu.scrollLeft > 2, sag = sekmeCubugu.scrollWidth - sekmeCubugu.clientWidth - sekmeCubugu.scrollLeft > 2;
    if (solOk.hidden === sol) solOk.hidden = !sol;
    if (sagOk.hidden === sag) sagOk.hidden = !sag;
    sekmeSar.classList.toggle('sol-tasma', sol); sekmeSar.classList.toggle('sag-tasma', sag);
  }
  sekmeCubugu.addEventListener('scroll', tasmaDenetle, { passive: true });
  try { new ResizeObserver(tasmaDenetle).observe(sekmeCubugu); } catch (e) { pencere.addEventListener('resize', tasmaDenetle); }
  var ust = h('header', { 'class': 'ust' }, h('div', { 'class': 'marka' }, h('span', { 'class': 'isaret', 'aria-hidden': 'true', text: 'YZ' }), h('span', { 'class': 'marka-ad', text: L('YZ Çekirdek') }), surumYazi), sekmeSar, h('span', { 'class': 'bosluk' }), yerelRozet, dilSecici(), temaDugme);
  /* a file without model files (thin + empty storage): a plain warning shown at start-up, on every tab */
  var eksikSerit = h('div', { 'class': 'eksik-serit', role: 'alert', 'data-yz-eksik': '', hidden: true });
  function eksikDenetle() {
    var d = null; try { d = yz.durum(); } catch (e) { }
    if (!d || typeof d.then === 'function' || !d.roller || d.hazir === false) return;
    var eksik = Object.keys(d.roller).filter(function (r) { var x = d.roller[r]; return x && x['var'] === false && (x.id != null || !!x.tanim || (Array.isArray(x.dosyalar) && x.dosyalar.length)); });
    var imza = eksik.join(',') + '|' + d.mod;
    if (eksikSerit.getAttribute('data-imza') === imza) return;
    eksikSerit.setAttribute('data-imza', imza); eksikSerit.hidden = !eksik.length;
    if (!eksik.length) { temizle(eksikSerit); return; }
    var adlar = eksik.map(function (r) { return L((ROL_BILGI[r] || { ad: r }).ad); }).join(', ');
    temizle(eksikSerit,
      h('div', null, h('b', { text: d.mod === 'ince' ? L('Bu ince kopyada model dosyaları yok ve bu tarayıcının model deposunda da bulunamadı. ') : L('Bazı model dosyaları okunamadı ya da eksik. ') }),
        L('Çalışmayan yetenekler: {0}. Çözüm: modelleri içeren tam kopyayı bu tarayıcıda açıp Durum sekmesinden "Modelleri tarayıcı deposuna kaydet"e basın ya da model dosyalarını seçin.', adlar)),
      h('span', { 'class': 'bosluk' }), modelDosyasiSecDugmesi(ctx, function () { eksikSerit.removeAttribute('data-imza'); eksikDenetle(); durumOku(); }, 'ufak'),
      dugme(L('Ayrıntı'), { 'class': 'ufak', title: L('Durum sekmesini aç'), onclick: function () { sekmeSec('durum'); } }));
  }
  var yukCubukIc = h('i'), yukYazi = h('span', { text: L('Modeller hazırlanıyor…') });
  var yukleme = h('div', { 'class': 'yukleme', role: 'status' }, yukYazi, h('div', { 'class': 'cubuk', role: 'progressbar', 'aria-label': L('Yükleme'), 'aria-valuemin': '0', 'aria-valuemax': '100' }, yukCubukIc));
  var sahteSerit = yz.sahte ? h('div', { 'class': 'sahte-serit', role: 'note', text: L('Deneme kipi: gerçek çekirdek bu sayfada yok. Arayüz sahte bir motorla çalışıyor; yanıtlar ve sonuçlar gerçek model çıktısı değildir.') }) : null;
  temizle(kok, ust, yukleme, sahteSerit, eksikSerit, govde, ctx.kutu);
  golge.appendChild(kok); if (!eski) hedef.appendChild(barindiran);
  kokler.push({ el: kok, degisti: temaDugmeYaz }); temaUygula();

  function sekmeDugmesi(s) {
    s.dugme = h('button', { 'class': 'sekme', type: 'button', role: 'tab', id: 'yz-sekme-' + s.id, 'aria-controls': 'yz-panel-' + s.id, 'aria-selected': 'false', tabindex: '-1', 'data-sekme': s.id, text: s.ad, onclick: function () { sekmeSec(s.id); } });
    s.panel = h('div', { 'class': 'panel', role: 'tabpanel', id: 'yz-panel-' + s.id, 'aria-labelledby': 'yz-sekme-' + s.id, hidden: true, 'data-panel': s.id });
    return s;
  }
  function sekmeleriCiz() { temizle(sekmeCubugu, sekmeler.map(function (s) { return (s.dugme || sekmeDugmesi(s).dugme); })); sekmeler.forEach(function (s) { if (!s.panel.parentNode) govde.appendChild(s.panel); }); }
  sekmeCubugu.addEventListener('keydown', function (e) {
    var i = sekmeler.map(function (s) { return s.id; }).indexOf(aktif), j = i;
    if (e.key === 'ArrowRight') j = (i + 1) % sekmeler.length; else if (e.key === 'ArrowLeft') j = (i - 1 + sekmeler.length) % sekmeler.length;
    else if (e.key === 'Home') j = 0; else if (e.key === 'End') j = sekmeler.length - 1; else return;
    e.preventDefault(); sekmeSec(sekmeler[j].id); sekmeler[j].dugme.focus();
  });
  ctx.ogreteGonder = function (ornekler, kaynak) { sekmeSec('ogret'); gorunumler.ogret.ornekAl(ornekler, kaynak); ctx.bildir(L('{0} örnek Öğret sekmesine aktarıldı', sayi(ornekler.length))); };
  ctx.sekmeSec = function (id) { sekmeSec(id); };

  function ekApi(s) {
    return { YZ: pencere.YZ, kok: golge, panel: s.panel, h: h, dugme: dugme, alan: alan, ikon: ikon, secim: secim, onayKutusu: onayKutusu, bildir: ctx.bildir, kopyala: ctx.kopyala, indir: indir, dosyaSec: dosyaSec, bayt: bayt, sayi: sayi, tema: function () { return kok.getAttribute('data-tema'); }, sekmeSec: sekmeSec, dil: DIL };
  }
  function ekSekmeKur(s) {
    var t = kayitliSekmeler[s.id];
    if (!t || s.kurulanTanim === t) return;
    s.kurulanTanim = t; s.panel.className = 'panel dolgu';
    var yuva = h('div', { 'class': 'sayfa', 'data-yz-yuva': s.id }); temizle(s.panel, yuva);
    try { var c = t.kur(yuva, ekApi(s)); s.ek = (c && typeof c === 'object') ? c : {}; }
    catch (e) { s.ek = {}; temizle(yuva, h('div', { 'class': 'hata-kutu', text: L('Sekme kurulamadı: {0}', hataMetni(e)) })); }
  }
  function gorunumKur(s) {
    if (kayitliSekmeler[s.id]) { ekSekmeKur(s); return; }
    if (s.kuruldu) return; s.kuruldu = true;
    if (s.id === 'sohbet') { gorunumler.sohbet = sohbetGorunumu(ctx, { oneriler: [L('Bir işlem listesinde nelere dikkat etmeliyim?'), L('Yapıştırdığım dekont görselini özetle')], devral: devralinan.sohbet }); devralinan.sohbet = null; s.panel.appendChild(gorunumler.sohbet.el); }
    else if (s.id === 'hat') { s.panel.className = 'panel dolgu'; gorunumler.hat = hatSekmesi(ctx, devralinan.hat); devralinan.hat = null; s.panel.appendChild(gorunumler.hat.el); }
    else if (s.id === 'ogret') { s.panel.className = 'panel dolgu'; gorunumler.ogret = ogretSekmesi(ctx, devralinan.ogret); devralinan.ogret = null; s.panel.appendChild(gorunumler.ogret.el); }
    else if (s.id === 'durum') { s.panel.className = 'panel dolgu'; gorunumler.durum = durumSekmesi(ctx); s.panel.appendChild(gorunumler.durum.el); }
    else {
      s.panel.className = 'panel dolgu';
      s.panel.appendChild(h('div', { 'class': 'sayfa', 'data-yz-yuva': s.id }, h('section', { 'class': 'kart' }, h('div', { 'class': 'kart-bas' }, h('h2', { text: s.id === 'gom' ? L('Gömücü') : s.ad })),
        h('div', { 'class': 'kart-govde' }, h('p', { text: s.id === 'gom' ? L('Gömücü, bu çekirdeği başka bir HTML aracının içine yerleştirir ya da kendisinin tek dosyalık bir kopyasını kaydeder.') : '' }),
          h('div', { 'class': 'uyari-kutu', text: L('Bu bölümün modülü bu sayfada yüklü değil.') })))));
    }
  }
  function sekmeSec(id) {
    var s = sekmeler.filter(function (x) { return x.id === id; })[0];
    if (!s) return false;
    if (aktif === id) { if (kayitliSekmeler[id]) ekSekmeKur(s); return true; }
    var eski = sekmeler.filter(function (x) { return x.id === aktif; })[0];
    if (eski && eski.ek && typeof eski.ek.gizle === 'function') try { eski.ek.gizle(); } catch (e) { }
    aktif = id; gorunumKur(s);
    sekmeler.forEach(function (x) { var a = x.id === id; x.dugme.setAttribute('aria-selected', String(a)); x.dugme.tabIndex = a ? 0 : -1; x.panel.hidden = !a; });
    try { s.dugme.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { }
    setTimeout(tasmaDenetle, 0);
    var g = gorunumler[id]; if (g && g.goster && !kayitliSekmeler[id]) g.goster();
    if (s.ek && typeof s.ek.goster === 'function') try { s.ek.goster(); } catch (e) { }
    yerelKoy('sekme', id);
    return true;
  }
  sekmeleriCiz(); setTimeout(tasmaDenetle, 0);

  /* loading bar + version */
  function durumOku() {
    Promise.resolve().then(function () { return yz.durum(); }).then(function (d) { if (d && d.surum) surumYazi.textContent = 'v' + d.surum; }, function () { });
    if (aktif === 'durum' && gorunumler.durum) gorunumler.durum.yenile();
    eksikDenetle();
  }
  try {
    if (typeof yz.olay === 'function') {
      birakanlar.push(yz.olay('ilerleme', function (p) {
        var o = ilerlemeOrani(p); if (o == null || yukleme.hidden) return;
        o = Math.max(0, Math.min(1, o)); yukCubukIc.style.width = (o * 100).toFixed(1) + '%'; yukleme.lastChild.setAttribute('aria-valuenow', String(Math.round(o * 100)));
        yukYazi.textContent = L('Modeller hazırlanıyor… %{0}', Math.round(o * 100));
      }));
      birakanlar.push(yz.olay('durum', durumOku));
    }
  } catch (e) { }
  Promise.resolve(yz.hazir).then(function () { yukleme.hidden = true; durumOku(); }, function (e) {
    yukleme.className = 'hata-kutu'; temizle(yukleme, L('Çekirdek başlatılamadı: {0}', hataMetni(e)));
  });

  /* a Ctrl+V made while focus is not in a field also lands in the chat; Alt+1…9 switches tabs */
  function belgeYapistir(e) { if (aktif === 'sohbet' && gorunumler.sohbet && barindiran.isConnected) gorunumler.sohbet.yapistir(e); }
  function belgeTus(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey || !/^[1-9]$/.test(e.key) || !barindiran.isConnected) return;
    var s = sekmeler[+e.key - 1]; if (s) { e.preventDefault(); sekmeSec(s.id); s.dugme.focus(); }
  }
  belge.addEventListener('paste', belgeYapistir); belge.addEventListener('keydown', belgeTus);

  var baslangic = sec.sekme || yerelAl('sekme');
  if (!sekmeSec(baslangic)) sekmeSec('sohbet');

  /* interface language change: detach this instance's listeners and rebuild inside the same host element */
  function sok() {
    belge.removeEventListener('paste', belgeYapistir); belge.removeEventListener('keydown', belgeTus); dilBirak();
    birakanlar.forEach(function (f) { if (typeof f === 'function') try { f(); } catch (e) { } });
  }
  var dilBirak = dilDinle(function () {
    var dv = {};
    ['sohbet', 'hat', 'ogret'].forEach(function (k) {
      if (gorunumler[k] && typeof gorunumler[k].devret === 'function') { try { dv[k] = gorunumler[k].devret(); } catch (e) { } }
      else if (devralinan[k]) dv[k] = devralinan[k];
    });
    sok(); kok.remove();
    tutamac._devral = dv;
    uygulamaKur({ hedef: hedef, sekme: aktif }, tutamac);
  });
  var tutamac = eski || {};
  delete tutamac._devral;
  uygulama = Object.assign(tutamac, {
    el: barindiran, kok: golge, sekmeSec: sekmeSec, aktifSekme: function () { return aktif; },
    sekmeEkle: function (id) {
      var s = sekmeler.filter(function (x) { return x.id === id; })[0], t = kayitliSekmeler[id];
      if (!s) { s = sekmeDugmesi({ id: id, ad: t.baslik || id }); sekmeler.splice(sekmeler.length - 1, 0, s); sekmeleriCiz(); }
      else if (t.baslik && SEKMELER.every(function (x) { return x.id !== id; })) { s.ad = t.baslik; s.dugme.textContent = t.baslik; }
      if (aktif === id) { ekSekmeKur(s); if (s.ek && typeof s.ek.goster === 'function') try { s.ek.goster(); } catch (e) { } }
    },
    kapat: function () { sok(); barindiran.remove(); uygulama = null; }
  });
  return uygulama;
}

/* --- embedded chat window --- */
var KONUMLAR = ['sag-alt', 'sol-alt', 'sag-ust', 'sol-ust'];
function sohbetAc(sec) {
  sec = sec || {};
  if (sec.dil) dilVarsayilanKoy(sec.dil);
  if (pencereSohbet && (sec.gomulu || !Object.keys(sec).filter(function (k) { return k !== 'dil'; }).length)) return pencereSohbet.ac();   /* called again without options: open the existing one, keep the conversation */
  /* If the host's plug-in rebuilds the window with its own settings while the user has the default window open (a race at page load), the window must not close. */
  var oncekiAcik = false; try { oncekiAcik = !!(pencereSohbet && pencereSohbet.acikMi && pencereSohbet.acikMi()); } catch (e) { }
  if (pencereSohbet) pencereSohbet.kaldir();
  yzAl();
  var barindiran = h('div', { 'data-yz-arayuz': 'sohbet' });
  var golge = golgeKur(barindiran), baslik = sec.baslik || L('Yerel asistan');
  var tercih = KONUMLAR.indexOf(sec.konum) >= 0 ? sec.konum : 'sag-alt';
  var kok = h('div', { 'class': 'kok pencere', lang: DIL, 'data-konum': tercih });
  var ctx = null, gorunum = null, acik = false;
  /* The floating button must not sit on top of a clickable element of the host page (e.g. a fixed "☰ Sections" button):
     if the preferred corner is taken it is first shifted up/down in the same corner, then the other corners are tried. sec.kacin:false → off. */
  var TIKLANIR = 'button,a[href],input,select,textarea,summary,label,[role="button"],[role="tab"],[role="link"],[role="menuitem"],[onclick],[contenteditable=""],[contenteditable="true"]';
  function engelli() {
    var r = yuzen.getBoundingClientRect(); if (!r.width || !r.height) return false;
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) {
      var x = r.left + 3 + (r.width - 6) * i / 2, y = r.top + 3 + (r.height - 6) * j / 2, l = belge.elementsFromPoint(x, y);
      for (var k = 0; k < l.length; k++) {
        var e = l[k];
        if (e === barindiran || barindiran.contains(e)) continue;
        if (e.hasAttribute && (e.hasAttribute('data-yz-arayuz') || e.hasAttribute('data-yz-dugme'))) continue;
        if (e === belge.documentElement || e === belge.body) break;
        var cs = pencere.getComputedStyle(e);
        if (cs.pointerEvents === 'none' || cs.visibility === 'hidden') continue;
        if ((e.closest && e.closest(TIKLANIR)) || cs.cursor === 'pointer') return true;
        break;                                        /* the topmost element is not clickable: the ones below are covered anyway */
      }
    }
    return false;
  }
  function konumKoy(k, kayma) {
    kok.setAttribute('data-konum', k);
    kok.style.marginBottom = /-alt$/.test(k) && kayma ? kayma + 'px' : '';
    kok.style.marginTop = /-ust$/.test(k) && kayma ? kayma + 'px' : '';
    kok.setAttribute('data-kayma', String(kayma || 0));
  }
  function yerlestir() {
    if (sec.kacin === false || acik || !barindiran.isConnected || yuzen.hidden) return;
    if (!engelli()) return;                           /* its current spot is free: leave it (so it does not keep moving) */
    var dikey = /-alt$/.test(tercih) ? '-alt' : '-ust', yatay = /^sag/.test(tercih) ? 'sag' : 'sol', oteki = yatay === 'sag' ? 'sol' : 'sag', otekiDikey = dikey === '-alt' ? '-ust' : '-alt';
    var adaylar = [[tercih, 0], [tercih, 56], [tercih, 112], [oteki + dikey, 0], [oteki + dikey, 56], [tercih, 168], [yatay + otekiDikey, 0], [oteki + otekiDikey, 0], [yatay + otekiDikey, 56]];
    for (var i = 0; i < adaylar.length; i++) { konumKoy(adaylar[i][0], adaylar[i][1]); if (!engelli()) return; }
    konumKoy(tercih, 0);
  }
  var yerZaman = null;
  function yerPlanla(ms) { clearTimeout(yerZaman); yerZaman = setTimeout(yerlestir, ms == null ? 250 : ms); }
  var yuzen = h('button', { 'class': 'yuzen-dugme', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: function () { ac(); } }, ikon('sohbet'), sec.kucukDugme ? null : (sec.dugmeMetni || baslik));
  /* sec.kucukDugme: icon only (44×44) — covers less of the host tool's content; the name stays as tooltip and accessible name */
  if (sec.kucukDugme) { yuzen.classList.add('kucuk'); yuzen.setAttribute('aria-label', sec.dugmeMetni || baslik); yuzen.title = sec.dugmeMetni || baslik; }
  yuzen.setAttribute('data-rozet', L('model yok'));
  var panel = h('div', { 'class': 'pencere-panel', role: 'dialog', 'aria-label': baslik, hidden: true });
  function panelKur(devral) {
    if (gorunum) return;
    ctx = baglamKur(panel);
    gorunum = sohbetGorunumu(ctx, { devral: devral, kompakt: true, baglam: sec.baglam, baglamAzami: sec.baglamAzami, oneriler: sec.oneriler, sistem: sec.sistem, onayar: sec.onayar, bosBaslik: baslik, yerTutucu: sec.yerTutucu, yanitGeldi: sec.yanitGeldi, yanitla: sec.yanitla, azamiToken: sec.azamiToken, sicaklik: sec.sicaklik });
    temizle(panel,
      h('div', { 'class': 'pencere-bas' }, ikon('sohbet'), h('b', { text: baslik }), dilSecici(),
        dugme('', { 'class': 'sade kare', title: L('Küçült (Esc)'), 'aria-label': L('Sohbet penceresini küçült'), onclick: function () { kapat(); yuzen.focus(); } }, 'kucult')),
      gorunum.el, h('div', { 'class': 'pencere-alt', text: (pencere.YZ && pencere.YZ.sahte ? L('Deneme kipi (sahte yanıtlar) · ') : '') + L('Yerel çalışır · veri dışarı gönderilmez') }));
    panel.appendChild(ctx.kutu);
  }
  function ac() { panelKur(); acik = true; panel.hidden = false; yuzen.hidden = true; yuzen.setAttribute('aria-expanded', 'true'); gorunum.odak(); return tutamac; }
  function kapat() { acik = false; panel.hidden = true; yuzen.hidden = false; yuzen.setAttribute('aria-expanded', 'false'); yerPlanla(0); return tutamac; }
  panel.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); kapat(); yuzen.focus(); } });
  temizle(kok, yuzen, panel); golge.appendChild(kok); (sec.hedef || belge.body).appendChild(barindiran);
  kokler.push({ el: kok, sabit: sec.tema && sec.tema !== 'oto' ? sec.tema : null, konak: true }); konakIzle(); temaUygula();
  /* when there is no model the button says so (on click the window shows the reason and the fix) */
  function dugmeDurumu() {
    var rd = rolDurumu(pencere.YZ, 'llm'), yok = !rd['var'];
    yuzen.classList.toggle('model-yok', yok);
    yuzen.title = yok ? L('Sohbet kullanılamıyor: {0}', rolYokAciklama('llm', rd)) : (sec.kucukDugme ? (sec.dugmeMetni || baslik) : '');
    if (yok) yuzen.setAttribute('data-model-yok', ''); else yuzen.removeAttribute('data-model-yok');
  }
  try { if (pencere.YZ && typeof pencere.YZ.olay === 'function') pencere.YZ.olay('durum', function () { if (barindiran.isConnected) dugmeDurumu(); }); Promise.resolve(pencere.YZ && pencere.YZ.hazir).then(dugmeDurumu, dugmeDurumu); } catch (e) { }
  /* interface language change: relabel the button and rebuild the panel in place (the conversation is carried over) */
  var dilBirak = dilDinle(function () {
    baslik = sec.baslik || L('Yerel asistan');
    kok.setAttribute('lang', DIL);
    temizle(yuzen, ikon('sohbet'), sec.kucukDugme ? null : (sec.dugmeMetni || baslik));
    if (sec.kucukDugme) { yuzen.setAttribute('aria-label', sec.dugmeMetni || baslik); yuzen.title = sec.dugmeMetni || baslik; }
    yuzen.setAttribute('data-rozet', L('model yok')); panel.setAttribute('aria-label', baslik);
    dugmeDurumu();
    if (gorunum) { var dv = gorunum.devret(); gorunum = null; panelKur(dv); }
  });
  var yerGozcu = null;
  function yerDinle() { yerPlanla(200); }
  pencere.addEventListener('resize', yerDinle);
  try { yerGozcu = new MutationObserver(function () { if (!acik) yerPlanla(400); }); yerGozcu.observe(belge.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] }); } catch (e) { }
  [0, 300, 1200, 3000].forEach(function (ms) { setTimeout(yerlestir, ms); });
  var tutamac = {
    el: barindiran, kok: golge, ac: ac, kapat: kapat, acikMi: function () { return acik; },
    gonder: function (metin) { ac(); return gorunum.gonder(metin); },
    yaz: function (metin) { ac(); gorunum.yaz(metin); return tutamac; },
    gorselEkle: function (b) { ac(); return gorunum.ekEkle(b); },
    temizle: function () { if (gorunum) gorunum.temizle(); return tutamac; },
    durdur: function () { if (gorunum) gorunum.durdur(); return tutamac; },
    mesajlar: function () { return gorunum ? gorunum.mesajlar().map(function (m) { return { rol: m.rol, icerik: m.icerik, tokenSn: m.tokenSn }; }) : []; },
    baglamDegistir: function (fn) { sec.baglam = fn; if (gorunum) { var a = acik; gorunum.durdur(); gorunum = null; if (a) ac(); } return tutamac; },
    konum: function () { return { konum: kok.getAttribute('data-konum'), kayma: +(kok.getAttribute('data-kayma') || 0) }; },
    yerlestir: function () { yerlestir(); return tutamac; },
    kaldir: function () { dilBirak(); if (gorunum) gorunum.durdur(); pencere.removeEventListener('resize', yerDinle); if (yerGozcu) yerGozcu.disconnect(); clearTimeout(yerZaman); barindiran.remove(); if (pencereSohbet === tutamac) pencereSohbet = null; }
  };
  pencereSohbet = tutamac;
  if (sec.acik !== false || oncekiAcik) ac();
  return tutamac;
}

var arayuz = {
  uygulamaAc: uygulamaAc,
  sohbetAc: sohbetAc,
  /* kapat() minimizes the embedded window; kapat({kaldir:true}) removes it from the DOM; kapat({uygulama:true}) also closes the standalone app */
  kapat: function (sec) {
    sec = sec || {};
    if (pencereSohbet) { if (sec.kaldir) pencereSohbet.kaldir(); else pencereSohbet.kapat(); }
    if (sec.uygulama && uygulama) uygulama.kapat();
  },
  /* For the Embedder's bootstrap: places only the floating button (window closed). Leaves an existing window alone. */
  sohbetDugmesi: function (sec) {
    if (pencereSohbet) return pencereSohbet;
    sec = sec || {};
    return sohbetAc({ acik: false, baslik: typeof sec.baslik === 'string' ? sec.baslik : undefined, konum: sec.konum, baglam: typeof sec.baglam === 'function' ? sec.baglam : undefined, tema: sec.tema, dil: sec.dil });
  },
  /* Tab registration: kaydetSekme('gom', {baslik?, kur(el, api) → {goster?, gizle?} | void}) */
  kaydetSekme: function (id, tanim) {
    if (!id || !tanim || typeof tanim.kur !== 'function') throw new Error(L('kaydetSekme(id, {kur(el, api)}) bekleniyor'));
    kayitliSekmeler[id] = tanim;
    if (uygulama) uygulama.sekmeEkle(id);
    return arayuz;
  },
  sekmeSec: function (id) { return uygulama ? uygulama.sekmeSec(id) : false; },
  tema: temaAyarla,
  /* Interface language. dil() → 'tr' | 'en' (current); dil('tr'|'en') stores the choice and re-renders every open UI; dil('oto') forgets
     the stored choice (back to the host default, then navigator.language). */
  dil: function (ad) { return dilAyarla(ad); },
  onayarlar: ONAYARLAR,
  sahteKur: function () { return yzAl(); }
};

/* Attach to window.YZ. If YZ does not exist yet a holder object is installed; even if the kernel later does `window.YZ = {...}`, arayuz is attached again. */
function ilistir(n) {
  if (!n || (typeof n !== 'object' && typeof n !== 'function')) return n;
  try {
    if (n.arayuz === arayuz) return n;
    if (typeof n.ekle === 'function' && n.durum) n.ekle('arayuz', { arayuz: arayuz });           /* the kernel's module hook (overwrites the placeholders) */
    else if (n.arayuz && typeof n.arayuz === 'object') Object.keys(arayuz).forEach(function (k) { n.arayuz[k] = arayuz[k]; });
    else n.arayuz = arayuz;
  } catch (e) { }
  return n;
}
if (pencere.YZ) ilistir(pencere.YZ);
else {
  var tutulan = ilistir({});
  try {
    Object.defineProperty(pencere, 'YZ', { configurable: true, enumerable: true, get: function () { return tutulan; }, set: function (v) { tutulan = ilistir(v); } });
  } catch (e) { pencere.YZ = tutulan; }
}
/* open the standalone app automatically when there is a <… data-yz-uygulama> element (optional data-yz-dil="tr|en" = default language) */
function otomatikAc() {
  var el = belge.querySelector('[data-yz-uygulama]');
  if (el && !uygulama) uygulamaAc({ hedef: el, sekme: el.getAttribute('data-yz-uygulama') || undefined, dil: el.getAttribute('data-yz-dil') || undefined });
}
if (belge.readyState === 'loading') belge.addEventListener('DOMContentLoaded', function () { setTimeout(otomatikAc, 0); }); else setTimeout(otomatikAc, 0);
