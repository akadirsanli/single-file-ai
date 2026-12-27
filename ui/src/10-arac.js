/* ---------- shared helpers ---------- */
var pencere = window, belge = document;

function ekle(el, c) {
  if (c == null || c === false || c === true) return el;
  if (Array.isArray(c)) { for (var i = 0; i < c.length; i++) ekle(el, c[i]); return el; }
  el.appendChild(c.nodeType ? c : belge.createTextNode(String(c)));
  return el;
}
var DOGRUDAN = { value: 1, checked: 1, disabled: 1, selected: 1, hidden: 1, open: 1, readOnly: 1, indeterminate: 1 };
/* DOM builder. Never writes an inline style attribute (uses the CSSOM, so the CSP needs no style-src-attr). */
function h(etiket, oz) {
  var el = belge.createElement(etiket);
  if (oz) for (var k in oz) {
    var v = oz[k];
    if (v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style') { for (var s in v) el.style.setProperty(s, v[s]); }
    else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
    else if (DOGRUDAN[k]) el[k] = v;
    else if (v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (var i = 2; i < arguments.length; i++) ekle(el, arguments[i]);
  return el;
}
function temizle(el) { el.textContent = ''; for (var i = 1; i < arguments.length; i++) ekle(el, arguments[i]); return el; }

var IKONLAR = {
  gonder: 'M5 12h14M13 6l6 6-6 6', dur: 'M7 7h10v10H7z', kopya: 'M9 9h10v11H9zM5 15V4h10', indir: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  yukle: 'M12 16V5M7 9l5-5 5 5M5 20h14', gorsel: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M8 9a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  cop: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', kalem: 'M4 20h4L19 9l-4-4L4 16v4M13 7l4 4', arti: 'M12 5v14M5 12h14', yukari: 'M6 15l6-6 6 6', asagi: 'M6 9l6 6 6-6',
  kapat: 'M6 6l12 12M18 6L6 18', sohbet: 'M4 5h16v11H10l-5 4v-4H4z',
  gunes: 'M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  ay: 'M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z', tara: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 9h8M8 12h8M8 15h5',
  oynat: 'M7 5l12 7-12 7z', yenile: 'M20 11a8 8 0 1 0-2.3 6M20 4v7h-7', kilit: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  onay: 'M5 12l5 5 9-10', ayar: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 5v4M7 15v4', kucult: 'M6 18h12', kod: 'M9 7l-5 5 5 5M15 7l5 5-5 5'
};
function ikon(ad) {
  var NS = 'http://www.w3.org/2000/svg', s = belge.createElementNS(NS, 'svg'), p = belge.createElementNS(NS, 'path');
  s.setAttribute('class', 'ikon'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', IKONLAR[ad] || ''); s.appendChild(p); return s;
}
function dugme(metin, oz, ikonAd) {
  oz = oz || {}; oz.type = 'button'; oz['class'] = 'dugme ' + (oz['class'] || '');
  return h('button', oz, ikonAd ? ikon(ikonAd) : null, metin);
}
function alan(etiket, girdi, ipucu, sinif) {
  return h('label', { 'class': 'alan ' + (sinif || '') }, h('span', null, etiket), girdi, ipucu ? h('span', { 'class': 'ipucu', text: ipucu }) : null);
}
function onayKutusu(etiket, deger, degisti) {
  var g = h('input', { type: 'checkbox', checked: !!deger, onchange: function () { degisti(g.checked); } });
  return h('label', { 'class': 'onay' }, g, etiket);
}
function secim(secenekler, deger, degisti, oz) {
  oz = oz || {}; oz['class'] = 'girdi ' + (oz['class'] || '');
  var s = h('select', oz);
  secenekler.forEach(function (o) { var d = Array.isArray(o) ? o : [o, o]; s.appendChild(h('option', { value: d[0], text: d[1] })); });
  if (deger != null) s.value = deger;
  if (degisti) s.addEventListener('change', function () { degisti(s.value); });
  return s;
}
/* <details>-based dropdown menu */
function menu(baslik, ikonAd, ogeler, sinif, etiket) {
  var d = h('details', { 'class': 'menu ' + (sinif || '') });
  var ic = h('div', { 'class': 'menu-ic', role: 'menu' });
  ogeler.forEach(function (o) {
    ic.appendChild(h('button', { type: 'button', role: 'menuitem', onclick: function () { d.open = false; o.yap(); } }, o.ad, o.aciklama ? h('small', { text: o.aciklama }) : null));
  });
  d.appendChild(h('summary', { 'class': 'dugme', title: etiket || null, 'aria-label': etiket || null }, ikonAd ? ikon(ikonAd) : null, baslik || null, ikon('asagi')));
  d.appendChild(ic);
  d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && d.open) { d.open = false; d.firstChild.focus(); e.stopPropagation(); } });
  d.addEventListener('focusout', function (e) { if (d.open && e.relatedTarget && !d.contains(e.relatedTarget)) d.open = false; });
  return d;
}

function sayi(n, ondalik) {
  if (typeof n !== 'number' || !isFinite(n)) return '–';
  ondalik = ondalik || 0;
  return n.toLocaleString(YEREL, { minimumFractionDigits: ondalik, maximumFractionDigits: ondalik });
}
/* Turkish writes the percent sign first (%12,5); English writes it last (12.5%). */
function yuzdeYaz(s) { return DIL === 'tr' ? '%' + s : s + '%'; }
function yuzde(x, ondalik) { return (typeof x === 'number' && isFinite(x)) ? yuzdeYaz(sayi(x * 100, ondalik == null ? 1 : ondalik)) : '–'; }
function bayt(n) {
  if (typeof n !== 'number' || !(n >= 0)) return '–';
  /* decimal units (1 MB = 1 000 000 bytes): reads the same as the byte counts in the docs and in file properties */
  var b = [L('bayt'), 'KB', 'MB', 'GB'], i = 0;
  while (n >= 1000 && i < 3) { n /= 1000; i++; }
  return sayi(n, i ? 1 : 0) + ' ' + b[i];
}
function zamanDamga() {
  var d = new Date(), p = function (x) { return String(x).padStart(2, '0'); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
}
/* File names are reduced to ASCII: the Chromium that was tested turns the whole name into "download" when the `download` name has a non-ASCII letter. */
var TR_ASCII = { 'ı': 'i', 'İ': 'I', 'ş': 's', 'Ş': 'S', 'ğ': 'g', 'Ğ': 'G', 'ü': 'u', 'Ü': 'U', 'ö': 'o', 'Ö': 'O', 'ç': 'c', 'Ç': 'C' };
function dosyaAdi(s) {
  s = String(s || '').replace(/[ıİşŞğĞüÜöÖçÇ]/g, function (c) { return TR_ASCII[c]; }).normalize('NFKD').replace(/[^\x20-\x7E]/g, '').replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
  return s || L('adsiz');
}
function iptalMi(e) { return !!e && (e.name === 'AbortError' || e.iptal === true || /iptal|abort/i.test(String(e.message || e))); }

function indir(ad, icerik, tur) {
  var blob = icerik instanceof Blob ? icerik : new Blob([icerik], { type: tur || 'application/octet-stream' });
  var url = URL.createObjectURL(blob), a = h('a', { href: url, download: ad });
  belge.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 15000);
}
function panoyaYaz(metin) {
  function yedek() {
    var ta = h('textarea', { 'aria-hidden': 'true', tabindex: '-1' });
    ta.value = metin; ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
    belge.body.appendChild(ta); ta.select();
    var ok = false; try { ok = belge.execCommand('copy'); } catch (e) { }
    ta.remove(); return ok;
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(metin).then(function () { return true; }, yedek);
  } catch (e) { }
  return Promise.resolve(yedek());
}
function dosyaSec(kabul, coklu) {
  return new Promise(function (coz) {
    var g = h('input', { type: 'file', accept: kabul || '', multiple: !!coklu });
    g.addEventListener('change', function () { coz(Array.prototype.slice.call(g.files || [])); });
    g.addEventListener('cancel', function () { coz([]); });
    g.click();
  });
}
function dosyaMetin(dosya) {
  return dosya.arrayBuffer().then(function (ab) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(ab); }
    catch (e) { try { return new TextDecoder('windows-1254').decode(ab); } catch (e2) { return new TextDecoder().decode(ab); } }
  }).then(function (t) { return t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t; });
}
function gorselMi(dosya) { return !!dosya && /^image\//.test(dosya.type || ''); }
function aktarimGorselleri(dt) {
  var c = [];
  if (!dt) return c;
  var f = dt.files || [];
  for (var i = 0; i < f.length; i++) if (gorselMi(f[i])) c.push(f[i]);
  if (!c.length && dt.items) for (var j = 0; j < dt.items.length; j++) {
    var it = dt.items[j];
    if (it.kind === 'file' && /^image\//.test(it.type)) { var b = it.getAsFile(); if (b) c.push(b); }
  }
  return c;
}

/* ---------- the UI's own store (IndexedDB `yz_arayuz`; in memory when it cannot be opened) ---------- */
var depoSoz = null, bellekDepo = { hatlar: {}, ayarlar: {} };
function depoAc() {
  return depoSoz || (depoSoz = new Promise(function (coz, red) {
    var ist;
    try { ist = indexedDB.open('yz_arayuz', 1); } catch (e) { return red(e); }
    ist.onupgradeneeded = function () {
      var db = ist.result;
      if (!db.objectStoreNames.contains('hatlar')) db.createObjectStore('hatlar', { keyPath: 'ad' });
      if (!db.objectStoreNames.contains('ayarlar')) db.createObjectStore('ayarlar');
    };
    ist.onsuccess = function () { coz(ist.result); };
    ist.onerror = function () { red(ist.error); };
    ist.onblocked = function () { red(new Error('depo engellendi')); };
  }));
}
function depoIs(ad, kip, fn, yedek) {
  return depoAc().then(function (db) {
    return new Promise(function (coz, red) {
      var tx = db.transaction(ad, kip), ist = fn(tx.objectStore(ad));
      tx.oncomplete = function () { coz(ist && ist.result); };
      tx.onerror = tx.onabort = function () { red(tx.error); };
    });
  }).catch(function () { return yedek(); });
}
var depo = {
  al: function (d, k) { return depoIs(d, 'readonly', function (s) { return s.get(k); }, function () { return bellekDepo[d][k]; }); },
  hepsi: function (d) { return depoIs(d, 'readonly', function (s) { return s.getAll(); }, function () { return Object.keys(bellekDepo[d]).map(function (k) { return bellekDepo[d][k]; }); }); },
  koy: function (d, v, k) { return depoIs(d, 'readwrite', function (s) { return k === undefined ? s.put(v) : s.put(v, k); }, function () { bellekDepo[d][k === undefined ? v.ad : k] = v; }); },
  sil: function (d, k) { return depoIs(d, 'readwrite', function (s) { return s['delete'](k); }, function () { delete bellekDepo[d][k]; }); }
};
function yerelAl(k) { try { return pencere.localStorage.getItem('yz_arayuz_' + k); } catch (e) { return null; } }
function yerelKoy(k, v) { try { pencere.localStorage.setItem('yz_arayuz_' + k, v); } catch (e) { } }
function yerelSil(k) { try { pencere.localStorage.removeItem('yz_arayuz_' + k); } catch (e) { } }

/* ---------- parsing table text (Excel paste / CSV) ---------- */
/* Parses by slicing (no character-by-character concatenation); the state object lets a large text be parsed in time slices. */
function ayirDurum(metin, ayirici) { return { m: metin, a: ayirici.charCodeAt(0), i: 0, satirlar: [], satir: [], bitti: false }; }
function ayirIlerle(st, azamiSatir, sureMs) {
  var m = st.m, n = m.length, a = st.a, i = st.i, satir = st.satir, satirlar = st.satirlar, t0 = sureMs ? performance.now() : 0, say = 0, hucre, j, c;
  if (st.bitti) return true;
  for (;;) {
    if (m.charCodeAt(i) === 34) {                       /* quoted cell ("" = a quote); text after the closing quote is appended to the cell */
      var parca = ''; j = i + 1;
      for (;;) {
        var k = m.indexOf('"', j);
        if (k < 0) { parca += m.slice(j); j = n; break; }
        if (m.charCodeAt(k + 1) === 34) { parca += m.slice(j, k + 1); j = k + 2; continue; }
        parca += m.slice(j, k); j = k + 1; break;
      }
      var s0 = j;
      while (j < n) { c = m.charCodeAt(j); if (c === a || c === 10 || c === 13) break; j++; }
      hucre = parca + m.slice(s0, j);
    } else {
      j = i;
      while (j < n) { c = m.charCodeAt(j); if (c === a || c === 10 || c === 13) break; j++; }
      hucre = m.slice(i, j);
    }
    i = j;
    if (i >= n) { if (hucre !== '' || satir.length) { satir.push(hucre); satirlar.push(satir); satir = []; } st.bitti = true; break; }
    satir.push(hucre);
    if (m.charCodeAt(i) === a) { i++; if (i >= n) { satir.push(''); satirlar.push(satir); satir = []; st.bitti = true; break; } continue; }
    if (m.charCodeAt(i) === 13 && m.charCodeAt(i + 1) === 10) i++;
    i++;
    satirlar.push(satir); satir = [];
    if (azamiSatir && satirlar.length >= azamiSatir) { st.bitti = true; break; }
    if (i >= n) { st.bitti = true; break; }
    if (sureMs && (++say & 255) === 0 && performance.now() - t0 > sureMs) break;
  }
  st.i = i; st.satir = satir;
  return st.bitti;
}
function ayirHucreler(metin, ayirici, azami) { var st = ayirDurum(metin, ayirici); ayirIlerle(st, azami || 0, 0); return st.satirlar; }
function ayiriciBul(metin) {
  var adaylar = ['\t', ';', ',', '|'], enIyi = null, enPuan = 0;
  adaylar.forEach(function (a, sira) {
    var s = ayirHucreler(metin, a, 30).filter(function (r) { return r.length > 1 || r[0] !== ''; });
    if (!s.length) return;
    var sayim = {}, i;
    for (i = 0; i < s.length; i++) sayim[s[i].length] = (sayim[s[i].length] || 0) + 1;
    var mod = 0, modAdet = 0;
    for (var k in sayim) if (sayim[k] > modAdet || (sayim[k] === modAdet && +k > mod)) { mod = +k; modAdet = sayim[k]; }
    if (mod < 2) return;
    var puan = (modAdet / s.length) * 10 + Math.min(mod, 20) / 100 - sira / 1000;
    if (puan > enPuan) { enPuan = puan; enIyi = a; }
  });
  return enPuan >= 6 ? enIyi : null;
}
var AYIRICI_ADI = { '\t': N('sekme'), ';': N('noktalı virgül'), ',': N('virgül'), '|': N('dikey çizgi'), '': N('tek sütun') };
function sayiMi(s) { return /^[-+]?[\d.,\s]*\d[\d.,\s]*%?$/.test(String(s).trim()); }
/* → {ayirici, basliklar:[...], satirlar:[{...}], baslikVar} ; ayar: {ayirici:'oto'|character, baslik:'oto'|true|false} */
function tabloAyristir(metin, ayar) {
  ayar = ayar || {};
  metin = String(metin || '').replace(/^\uFEFF/, '');
  var a = (ayar.ayirici && ayar.ayirici !== 'oto') ? ayar.ayirici : ayiriciBul(metin);
  var ham = a ? ayirHucreler(metin, a) : metin.split(/\r\n|\r|\n/).map(function (s) { return [s]; });
  return tabloKur(ham, a, ayar);
}
/* For large pastes: keeps the main thread busy in slices of at most ~40 ms. ilerleme(ratio) is optional. → Promise<result of tabloAyristir> */
function tabloAyristirParcali(metin, ayar, ilerleme) {
  ayar = ayar || {};
  metin = String(metin || '').replace(/^\uFEFF/, '');
  var a = (ayar.ayirici && ayar.ayirici !== 'oto') ? ayar.ayirici : ayiriciBul(metin.length > 200000 ? metin.slice(0, 200000) : metin);
  if (!a) return new Promise(function (coz) { setTimeout(function () { coz(tabloKur(metin.split(/\r\n|\r|\n/).map(function (s) { return [s]; }), a, ayar)); }, 0); });
  var st = ayirDurum(metin, a);
  return new Promise(function (coz, red) {
    (function adim() {
      try {
        if (ayar.iptal && ayar.iptal()) return coz(null);
        if (ayirIlerle(st, 0, 40)) return coz(tabloKur(st.satirlar, a, ayar));
        if (ilerleme) ilerleme(st.i / Math.max(1, metin.length));
        setTimeout(adim, 0);
      } catch (e) { red(e); }
    })();
  });
}
function tabloKur(ham, a, ayar) {
  ham = ham.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  if (!ham.length) return { ayirici: a || '', basliklar: [], satirlar: [], baslikVar: false };
  var genislik = 0; ham.forEach(function (r) { if (r.length > genislik) genislik = r.length; });
  var baslikVar = ayar.baslik;
  if (baslikVar == null || baslikVar === 'oto') {
    var ilk = ham[0], gor = {};
    baslikVar = ham.length > 1 && ilk.length === genislik && ilk.every(function (x) {
      x = String(x).trim(); if (!x || sayiMi(x) || x.length > 60 || gor[x]) return false; gor[x] = 1; return true;
    });
    if (baslikVar && genislik === 1) baslikVar = ham[0][0].length <= 24 && !/\s.*\s.*\s/.test(ham[0][0]);
  }
  var basliklar = [], kullanilan = {};
  for (var i = 0; i < genislik; i++) {
    var ad = baslikVar ? String(ham[0][i] == null ? '' : ham[0][i]).trim() : '';
    if (!ad) ad = genislik === 1 ? L('metin') : (DIL === 'tr' ? 'sutun' : 'column') + (i + 1);
    var taban = ad, k = 2; while (kullanilan[ad]) ad = taban + '_' + (k++);
    kullanilan[ad] = 1; basliklar.push(ad);
  }
  var satirlar = ham.slice(baslikVar ? 1 : 0).map(function (r) {
    var o = {}; for (var j = 0; j < genislik; j++) o[basliklar[j]] = r[j] == null ? '' : String(r[j]).trim(); return o;
  });
  return { ayirici: a || '', basliklar: basliklar, satirlar: satirlar, baslikVar: !!baslikVar };
}
function hucreMetni(v) {
  if (v == null) return '';
  if (v instanceof Blob) return L('[görsel{0}]', v.name ? ': ' + v.name : '');
  if (typeof v === 'number') return isFinite(v) ? (DIL === 'tr' ? String(Math.round(v * 1e6) / 1e6).replace('.', ',') : String(Math.round(v * 1e6) / 1e6)) : '';
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch (e) { return String(v); } }
  return String(v);
}
/* Formula-injection guard (on by default): a TEXT cell starting with =, +, @, tab, carriage return, or "-" followed by a non-digit gets an
 * apostrophe prefix, so Excel/LibreOffice does not run it as a formula. Values of type number are left alone. formulKoru:false → off. */
function formulGuvenli(v, s) {
  if (typeof v === 'number' || !s) return s;
  var c = s.charCodeAt(0);
  if (c === 61 || c === 43 || c === 64 || c === 9 || c === 13) return "'" + s;
  if (c === 45 && !/^-[\d.,]/.test(s)) return "'" + s;
  return s;
}
function ayracliYaz(sutunlar, satirlar, ayirici, basliklar, formulKoru) {
  var kacis = function (s) {
    s = formulKoru === false ? hucreMetni(s) : formulGuvenli(s, hucreMetni(s));
    if (ayirici === '\t') return /[\t\r\n"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    return (s.indexOf(ayirici) >= 0 || /["\r\n]/.test(s) || /^\s|\s$/.test(s)) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  var c = [sutunlar.map(function (k) { return kacis((basliklar && basliklar[k]) || k); }).join(ayirici)];
  satirlar.forEach(function (r) { c.push(sutunlar.map(function (k) { return kacis(r[k]); }).join(ayirici)); });
  return c.join('\r\n');
}
/* flattens nested object fields one level: {a:{b:1}} → {'a.b':1}; arrays stay as JSON text */
function duzlestir(satir) {
  var o = {};
  Object.keys(satir).forEach(function (k) {
    var v = satir[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Blob) && !ArrayBuffer.isView(v)) {
      var anahtarlar = Object.keys(v);
      if (!anahtarlar.length) o[k] = '';
      anahtarlar.forEach(function (a) { o[k + '.' + a] = v[a]; });
    } else o[k] = v;
  });
  return o;
}

/* ---------- light formatting (a markdown subset) → DocumentFragment ---------- */
function satirIci(el, metin) {
  var re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g, son = 0, m;
  while ((m = re.exec(metin))) {
    if (m.index > son) el.appendChild(belge.createTextNode(metin.slice(son, m.index)));
    var p = m[0];
    el.appendChild(p[0] === '`' ? h('code', { text: p.slice(1, -1) }) : h('strong', { text: p.slice(2, -2) }));
    son = m.index + p.length;
  }
  if (son < metin.length) el.appendChild(belge.createTextNode(metin.slice(son)));
  return el;
}
function bicimle(metin, kopyala) {
  var f = belge.createDocumentFragment(), parcalar = String(metin || '').split('```');
  parcalar.forEach(function (parca, i) {
    if (i % 2 === 1) {
      var kod = parca.replace(/^[^\n]*\n/, function (dil) { return /^[\w+#.-]*\s*\n$/.test(dil) ? '' : dil; }).replace(/\n$/, '');
      var blok = h('div', { 'class': 'kod-blok' }, h('pre', null, h('code', { text: kod })));
      if (kopyala) blok.appendChild(dugme('', { 'class': 'sade ufak kare', title: L('Kodu kopyala'), 'aria-label': L('Kodu kopyala'), onclick: function () { kopyala(kod); } }, 'kopya'));
      f.appendChild(blok); return;
    }
    parca.split(/\n{2,}/).forEach(function (blokMetin) {
      var satirlar = blokMetin.replace(/^\n+|\n+$/g, '').split('\n'), liste = null, paragraf = [];
      function paragrafBitir() { if (paragraf.length) { f.appendChild(satirIci(h('p'), paragraf.join('\n'))); paragraf = []; } }
      satirlar.forEach(function (s) {
        var m = /^\s*([-*•]|\d+[.)])\s+(.*)$/.exec(s);
        if (m) {
          paragrafBitir();
          var tur = /\d/.test(m[1]) ? 'OL' : 'UL';
          if (!liste || liste.tagName !== tur) { liste = h(tur.toLowerCase()); f.appendChild(liste); }
          liste.appendChild(satirIci(h('li'), m[2]));
        } else if (s.trim() !== '') {
          liste = null;
          var b = /^#{1,4}\s+(.*)$/.exec(s);
          if (b) { paragrafBitir(); f.appendChild(h('p', null, h('strong', { text: b[1] }))); }
          else paragraf.push(s);
        }
      });
      paragrafBitir();
    });
  });
  return f;
}
