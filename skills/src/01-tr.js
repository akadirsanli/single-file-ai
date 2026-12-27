// ---------------------------------------------------------------------------
// 01-tr: Turkish normalisation, character-level similarity, extractors
// ---------------------------------------------------------------------------
function trKucuk(s) {
  return String(s == null ? '' : s).replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase().replace(/\u0307/g, '');
}
function trBuyuk(s) {
  return String(s == null ? '' : s).replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase();
}
var _SADE = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u', 'ß': 'ss', 'æ': 'ae', 'ø': 'o', 'đ': 'd', 'ł': 'l' };
// lower case + diacritic folding (ı→i, ş→s …) + whitespace collapsing
function sade(s) {
  var k = trKucuk(s).replace(/[çğıöşüâîûßæøđł]/g, function (c) { return _SADE[c]; });
  if (k.normalize) k = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return k.replace(/\s+/g, ' ').trim();
}
function trBaslik(s) {
  return trKucuk(s).replace(/(^|[\s\-'’.(\/])(\S)/g, function (_, a, b) { return a + trBuyuk(b); });
}
function trEsit(a, b) { return sade(a) === sade(b); }
function kelimeler(s) {
  var m = sade(s).match(/[a-z0-9]+/g);
  return m || [];
}

// Company suffixes are dropped only from the suffix run at the END of the name, titles only from the START. (The old version dropped these words anywhere:
// "ÖZLEM TAŞ" → "ozlem" (mistaken for T.A.Ş.), "ASLI AV…" → "asli", "YUSUF İNC…" → "yusuf" — found by the name-matching measurement.)
var _AD_EK = {}, _AD_EK_GUCLU = {}, _AD_UNVAN = {};
('as ltd sti san tic anonim sirketi sirket limited sanayi ticaret ve inc llc gmbh co corp company tas ao').split(' ').forEach(function (k) { _AD_EK[k] = 1; });
('as ltd sti anonim sirketi sirket limited llc gmbh').split(' ').forEach(function (k) { _AD_EK_GUCLU[k] = 1; });
('sn sayin dr av prof doc uzm op ecz').split(' ').forEach(function (k) { _AD_UNVAN[k] = 1; });
// person / company name normalisation: "AHMET YILMAZ İNŞ. SAN. VE TİC. LTD. ŞTİ." → "ahmet yilmaz ins"
function adNormal(s, secenek) {
  var k = sade(s), noktali = {};
  k = k.replace(/\b(?:[a-z]\.){1,}[a-z]\b\.?|\b(?:[a-z]\.){2,}/g, function (m) { var b = m.replace(/\./g, ''); noktali[b] = 1; return ' ' + b + ' '; }); // a.ş. / a.ş / t.a.ş. → as / tas
  var t = k.match(/[a-z0-9]+/g) || [];
  if (!secenek || secenek.unvanAt !== false) {
    // trailing single letters: "a s" → "as", "t a s" → "tas"
    var son = t.length; while (son > 0 && t[son - 1].length === 1 && /[a-z]/.test(t[son - 1])) son--;
    if (t.length - son >= 2 && son > 0) { var bir = t.slice(son).join(''); noktali[bir] = 1; t = t.slice(0, son).concat([bir]); }
    // leading titles (only if at least two words remain)
    while (t.length > 2 && _AD_UNVAN[t[0]]) t.shift();
    // trailing suffix run: if it contains a strong company marker (ltd, şti, a.ş., anonim, limited …) the whole run is dropped
    var bas = t.length, guclu = false;
    while (bas > 1 && _AD_EK[t[bas - 1]]) {
      var x = t[bas - 1];
      if ((x === 'tas' || x === 'ao' || x === 'co') && !noktali[x]) break;      // TAŞ is a surname; only the spelling "T.A.Ş." is a suffix
      if (_AD_EK_GUCLU[x] || noktali[x]) guclu = true;
      bas--;
    }
    if (guclu && bas >= 1) t = t.slice(0, bas);
  }
  return t.join(' ');
}

var _jA = new Uint8Array(64), _jB = new Uint8Array(64), _lA = new Uint32Array(65), _lB = new Uint32Array(65);
function jaro(a, b) {
  if (a === b) return a.length ? 1 : 0;
  var la = a.length, lb = b.length;
  if (!la || !lb) return 0;
  var pencere = Math.max(0, (Math.max(la, lb) >> 1) - 1);
  if (la > _jA.length || lb > _jA.length) { _jA = new Uint8Array(Math.max(la, lb) * 2); _jB = new Uint8Array(Math.max(la, lb) * 2); }
  var ea = _jA, eb = _jB, m = 0, i, j;
  for (i = 0; i < la; i++) ea[i] = 0;
  for (j = 0; j < lb; j++) eb[j] = 0;
  for (i = 0; i < la; i++) {
    var alt = Math.max(0, i - pencere), ust = Math.min(lb - 1, i + pencere), c = a.charCodeAt(i);
    for (j = alt; j <= ust; j++) {
      if (!eb[j] && b.charCodeAt(j) === c) { ea[i] = 1; eb[j] = 1; m++; break; }
    }
  }
  if (!m) return 0;
  var t = 0; j = 0;
  for (i = 0; i < la; i++) {
    if (!ea[i]) continue;
    while (!eb[j]) j++;
    if (a.charCodeAt(i) !== b.charCodeAt(j)) t++;
    j++;
  }
  return (m / la + m / lb + (m - t / 2) / m) / 3;
}
function jaroWinkler(a, b, p) {
  var j = jaro(a, b);
  if (j <= 0.7) return j;
  var l = 0, n = Math.min(4, a.length, b.length);
  while (l < n && a.charCodeAt(l) === b.charCodeAt(l)) l++;
  return j + l * (p == null ? 0.1 : p) * (1 - j);
}
function levenshtein(a, b) {
  if (a === b) return 0;
  var la = a.length, lb = b.length;
  if (!la) return lb; if (!lb) return la;
  if (lb + 1 > _lA.length) { _lA = new Uint32Array((lb + 1) * 2); _lB = new Uint32Array((lb + 1) * 2); }
  var onceki = _lA, su = _lB, i, j;
  for (j = 0; j <= lb; j++) onceki[j] = j;
  for (i = 1; i <= la; i++) {
    su[0] = i; var ca = a.charCodeAt(i - 1);
    for (j = 1; j <= lb; j++) {
      var d = onceki[j - 1] + (ca === b.charCodeAt(j - 1) ? 0 : 1);
      var e = onceki[j] + 1, f = su[j - 1] + 1;
      su[j] = d < e ? (d < f ? d : f) : (e < f ? e : f);
    }
    var tmp = onceki; onceki = su; su = tmp;
  }
  return onceki[lb];
}
function levOran(a, b) {
  var m = Math.max(a.length, b.length);
  return m ? 1 - levenshtein(a, b) / m : 0;
}
function _dizgiSkor(a, b) { return (jaroWinkler(a, b) + levOran(a, b)) / 2; }
function _tokSkor(t, u) {
  if (t === u) return 1;
  var st = /^\d+$/.test(t), su = /^\d+$/.test(u);
  if (st || su) return 0;                                   // numbers must match exactly
  if (t.length === 1 || u.length === 1) return t.charCodeAt(0) === u.charCodeAt(0) ? 0.85 : 0; // initial
  if (t.length >= 3 && u.length >= 3 && (t.indexOf(u) === 0 || u.indexOf(t) === 0)) {        // abbreviation / truncation: ins ↔ insaat, karakay ↔ karakaya
    var kap = Math.min(t.length, u.length) / Math.max(t.length, u.length);                   // keep distinct surnames such as GÜL ↔ GÜLER, KARA ↔ KARAKAYA low
    return Math.max(_dizgiSkor(t, u), 0.88);
  }
  if (t.charCodeAt(0) !== u.charCodeAt(0) && t.charCodeAt(1) !== u.charCodeAt(1) && t.charCodeAt(t.length - 1) !== u.charCodeAt(u.length - 1)) return 0;   // cheap pre-filter
  return _dizgiSkor(t, u);
}
// order-independent token alignment (token-set)
function belirtecKumeSkoru(a, b) {
  var ta = metinMi(a) ? a.split(' ').filter(Boolean) : a, tb = metinMi(b) ? b.split(' ').filter(Boolean) : b;
  if (!ta.length || !tb.length) return 0;
  var kisa = ta.length <= tb.length ? ta : tb, uzun = kisa === ta ? tb : ta;
  var ciftler = [], i, j;
  for (i = 0; i < kisa.length; i++) for (j = 0; j < uzun.length; j++) {
    var s = _tokSkor(kisa[i], uzun[j]);
    if (s < 0.75) s *= 0.3;                                   // a weak token match counts for almost nothing
    if (s > 0) ciftler.push([s, i, j]);
  }
  ciftler.sort(function (x, y) { return y[0] - x[0]; });
  var ki = new Uint8Array(kisa.length), ku = new Uint8Array(uzun.length), top = 0, agTop = 0;
  for (var c = 0; c < ciftler.length; c++) {
    i = ciftler[c][1]; j = ciftler[c][2];
    if (ki[i] || ku[j]) continue;
    ki[i] = 1; ku[j] = 1;
    var ag = Math.max(1, Math.min(kisa[i].length, 8));
    top += ciftler[c][0] * ag;
  }
  for (i = 0; i < kisa.length; i++) agTop += Math.max(1, Math.min(kisa[i].length, 8));
  var fazla = 0;
  for (j = 0; j < uzun.length; j++) if (!ku[j]) fazla += Math.max(1, Math.min(uzun[j].length, 8));
  return top / (agTop + 0.25 * fazla);
}
// Character-level similarity for person/company names [0..1]
function adBenzerligi(a, b, secenek) {
  return adBenzerligiNorm(adNormal(a, secenek), adNormal(b, secenek));
}
// inputs must already have gone through adNormal
function adBenzerligiNorm(na, nb) {
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  var ta = na.split(' '), tb = nb.split(' ');
  var s3 = belirtecKumeSkoru(ta, tb);
  if (s3 >= 0.985) return Math.min(0.999, s3);
  var s1 = _dizgiSkor(na, nb);
  var s2 = (ta.length > 1 || tb.length > 1) ? _dizgiSkor(ta.slice().sort().join(' '), tb.slice().sort().join(' ')) : 0;
  var s4 = (ta.length !== tb.length) ? _dizgiSkor(ta.join(''), tb.join('')) * 0.98 : 0;
  return Math.min(0.999, Math.max(s1, s2, s3, s4));
}

// ----- number / amount / date / IBAN / ID extractors -----
function sayiCoz(h) {
  if (typeof h === 'number') return isFinite(h) ? h : null;
  if (h == null) return null;
  var s = String(h).trim().replace(/[\s\u00a0]/g, ''), isaret = 1;
  var p = /^\((.*)\)$/.exec(s); if (p) { s = p[1]; isaret = -1; }
  if (/^[-−–]/.test(s)) { isaret = -isaret; s = s.slice(1); } else if (s[0] === '+') s = s.slice(1);
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  var v;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) v = s.replace(/\./g, '').replace(',', '.');        // 1.234.567,89 (TR)
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) v = s.replace(/,/g, '');                        // 1,234,567.89 (EN)
  else if (/^\d+,\d+$/.test(s)) v = s.replace(',', '.');                                         // 12,5
  else if (/^\d+(\.\d+)?$/.test(s)) v = s;                                                       // 12.5 / 125
  else return null;
  var n = Number(v);
  return isFinite(n) ? isaret * n : null;
}
var _SAYI_RE = /(?:^|[^\w.,])([-+−]?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|[-+−]?\d+(?:[.,]\d+)?)(?![\w]|[.,]\d)/g;
function sayilar(s) {
  var c = [], m; s = String(s == null ? '' : s); _SAYI_RE.lastIndex = 0;
  while ((m = _SAYI_RE.exec(s))) { var n = sayiCoz(m[1]); if (n != null) c.push(n); _SAYI_RE.lastIndex = m.index + m[0].length - 0; }
  return c;
}
function sayi(s) {
  if (typeof s === 'number') return s;
  var d = sayiCoz(s); if (d != null) return d;
  var l = sayilar(s); return l.length ? l[0] : null;
}
var _PB = { 'tl': 'TRY', '₺': 'TRY', 'try': 'TRY', 'lira': 'TRY', 'usd': 'USD', '$': 'USD', 'dolar': 'USD', 'eur': 'EUR', '€': 'EUR', 'euro': 'EUR', 'avro': 'EUR', 'gbp': 'GBP', '£': 'GBP', 'sterlin': 'GBP' };
var _PB_AD = '(tl|try|₺|lira|usd|\\$|dolar|eur|€|euro|avro|gbp|£|sterlin)';
var _SAYI_KAL = '([-+−]?\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d+)?|[-+−]?\\d+(?:[.,]\\d+)?)';
function tutarlar(s) {
  var k = trKucuk(s), c = [], m;
  var re = new RegExp('(?:(?:^|[^\\w.,])' + _SAYI_KAL + '\\s?' + _PB_AD + "(?![a-zçğıöşü]))|(?:" + _PB_AD + '\\s?' + _SAYI_KAL + '(?![\\w]))', 'g');
  while ((m = re.exec(k))) {
    var ham = m[1] != null ? m[1] : m[4], pb = m[2] != null ? m[2] : m[3];
    var d = sayiCoz(ham);
    if (d != null) c.push({ deger: d, paraBirimi: _PB[pb] || pb.toUpperCase(), ham: m[0].trim() });
  }
  return c;
}
function tutar(s) {
  if (typeof s === 'number') return s;
  var d = sayiCoz(s); if (d != null) return d;
  var t = tutarlar(s); if (t.length) return t[0].deger;
  var l = sayilar(s);
  for (var i = 0; i < l.length; i++) if (l[i] % 1 !== 0) return l[i];
  return l.length ? l[0] : null;
}
var _AYLAR = { ocak: 1, subat: 2, mart: 3, nisan: 4, mayis: 5, haziran: 6, temmuz: 7, agustos: 8, eylul: 9, ekim: 10, kasim: 11, aralik: 12,
  oca: 1, sub: 2, mar: 3, nis: 4, may: 5, haz: 6, tem: 7, agu: 8, eyl: 9, eki: 10, kas: 11, ara: 12 };
function _iso(y, a, g) {
  y = +y; a = +a; g = +g;
  if (y < 100) y += y < 70 ? 2000 : 1900;
  if (a < 1 || a > 12 || g < 1 || y < 1900 || y > 2200) return null;
  var gun = [31, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][a - 1];
  if (g > gun) return null;
  return y + '-' + (a < 10 ? '0' : '') + a + '-' + (g < 10 ? '0' : '') + g;
}
function tarihler(s) {
  var k = sade(s), c = [], m, bul = [];
  var re1 = /(?:^|[^\d])(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/g;
  while ((m = re1.exec(k))) bul.push([m.index, _iso(m[1], m[2], m[3])]);
  var re2 = /(?:^|[^\d.\/-])(\d{1,2})([.\/-])(\d{1,2})\2(\d{4}|\d{2})(?![\d])/g;
  while ((m = re2.exec(k))) bul.push([m.index, _iso(m[4], m[3], m[1])]);
  var re3 = /(?:^|[^\d])(\d{1,2})\s+([a-z]{3,7})\.?\s+(\d{4})(?!\d)/g;
  while ((m = re3.exec(k))) if (_AYLAR[m[2]]) bul.push([m.index, _iso(m[3], _AYLAR[m[2]], m[1])]);
  bul.sort(function (a, b) { return a[0] - b[0]; });
  for (var i = 0; i < bul.length; i++) if (bul[i][1] && c.indexOf(bul[i][1]) < 0) c.push(bul[i][1]);
  return c;
}
function tarih(s) { var t = tarihler(s); return t.length ? t[0] : null; }

function ibanGecerli(h) {
  var s = String(h || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (s.slice(0, 2) === 'TR' && s.length !== 26) return false;
  var d = s.slice(4) + s.slice(0, 4), kalan = 0;
  for (var i = 0; i < d.length; i++) {
    var c = d.charCodeAt(i), v = c >= 65 ? c - 55 : c - 48;
    kalan = v > 9 ? (kalan * 100 + v) % 97 : (kalan * 10 + v) % 97;
  }
  return kalan === 1;
}
function ibanlar(s, secenek) {
  var u = String(s == null ? '' : s).toUpperCase().replace(/İ/g, 'I'), c = [], gor = {}, m;
  var re = /(?:^|[^A-Z0-9])(TR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2})(?![0-9])/g;
  while ((m = re.exec(u))) {
    var t = m[1].replace(/\s+/g, '');
    if (!gor[t]) { gor[t] = 1; c.push({ iban: t, gecerli: ibanGecerli(t), ulke: 'TR' }); }
  }
  var re2 = /(?:^|[^A-Z0-9])([A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?)(?![A-Z0-9])/g;
  while ((m = re2.exec(u))) {
    var y = m[1].replace(/\s+/g, '');
    if (y.slice(0, 2) !== 'TR' && !gor[y] && ibanGecerli(y)) { gor[y] = 1; c.push({ iban: y, gecerli: true, ulke: y.slice(0, 2) }); }
  }
  if (secenek && secenek.yalnizGecerli) c = c.filter(function (x) { return x.gecerli; });
  return c;
}
function iban(s) { var l = ibanlar(s); for (var i = 0; i < l.length; i++) if (l[i].gecerli) return l[i].iban; return l.length ? l[0].iban : null; }
function tcknGecerli(h) {
  var s = String(h || '');
  if (!/^[1-9]\d{10}$/.test(s)) return false;
  var d = s.split('').map(Number);
  var tek = d[0] + d[2] + d[4] + d[6] + d[8], cift = d[1] + d[3] + d[5] + d[7];
  if ((((tek * 7 - cift) % 10) + 10) % 10 !== d[9]) return false;
  var t = 0; for (var i = 0; i < 10; i++) t += d[i];
  return t % 10 === d[10];
}
function vknGecerli(h) {
  var s = String(h || '');
  if (!/^\d{10}$/.test(s)) return false;
  var top = 0;
  for (var i = 0; i < 9; i++) {
    var t = (Number(s[i]) + 9 - i) % 10;
    var u = (t * Math.pow(2, 9 - i)) % 9;
    if (t !== 0 && u === 0) u = 9;
    top += u;
  }
  return (10 - (top % 10)) % 10 === Number(s[9]);
}
function _rakamDizileri(s, n) {
  var re = new RegExp('(?:^|[^0-9])(\\d{' + n + '})(?![0-9])', 'g'), m, c = [];
  s = String(s == null ? '' : s);
  while ((m = re.exec(s))) { c.push(m[1]); re.lastIndex -= 1; }
  return c;
}
function tcknler(s) { return _rakamDizileri(s, 11).filter(tcknGecerli); }
function vknler(s) { return _rakamDizileri(s, 10).filter(vknGecerli); }
function telefonlar(s) {
  var re = /(?:^|[^\d+])((?:\+?90|0)?[\s.-]?\(?[2-5]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2})(?!\d)/g, m, c = [];
  s = String(s == null ? '' : s);
  while ((m = re.exec(s))) {
    var r = m[1].replace(/\D/g, '');
    if (r.length === 12 && r.slice(0, 2) === '90') r = r.slice(2);
    if (r.length === 11 && r[0] === '0') r = r.slice(1);
    if (r.length === 10 && c.indexOf(r) < 0) c.push(r);
  }
  return c;
}
function epostalar(s) {
  var m = String(s == null ? '' : s).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g);
  return m ? m.filter(function (x, i) { return m.indexOf(x) === i; }) : [];
}
function luhn(h) {
  var s = String(h || '').replace(/\D/g, ''), t = 0, cift = false;
  if (s.length < 12) return false;
  for (var i = s.length - 1; i >= 0; i--) {
    var d = s.charCodeAt(i) - 48;
    if (cift) { d *= 2; if (d > 9) d -= 9; }
    t += d; cift = !cift;
  }
  return t % 10 === 0;
}
function kartNolar(s) {
  var re = /(?:^|[^\d])(\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4})(?!\d)/g, m, c = [];
  s = String(s == null ? '' : s);
  while ((m = re.exec(s))) { var r = m[1].replace(/\D/g, ''); if (luhn(r) && c.indexOf(r) < 0) c.push(r); }
  return c;
}
// mask personal data (handy in exported samples)
function maskele(s) {
  return String(s == null ? '' : s)
    .replace(/TR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}/gi, function (m) { var t = m.replace(/\s/g, ''); return t.slice(0, 4) + '****' + t.slice(-4); })
    .replace(/(^|[^0-9])([1-9]\d{10})(?![0-9])/g, function (m, a, b) { return tcknGecerli(b) ? a + b.slice(0, 3) + '*****' + b.slice(-3) : m; });
}

var STOP = {};
('ve veya ile icin bir bu su o da de ki mi mu mı mü ama fakat ancak gibi kadar daha cok en ise ya hem ne her ' +
 'olan olarak ait tarafindan uzere gore diye sonra once icin den dan ten tan nin nun in un a e i u ' +
 'the of and to for in on at by from').split(' ').forEach(function (k) { STOP[k] = 1; });

// functions callable by name from rule/js steps
var ISLEVLER = {
  sayi: sayi, sayilar: sayilar, tutar: tutar, tutarlar: tutarlar, tarih: tarih, tarihler: tarihler,
  iban: iban, ibanlar: function (s) { return ibanlar(s).map(function (x) { return x.iban; }); },
  ibanGecerli: ibanGecerli, tckn: function (s) { var l = tcknler(s); return l.length ? l[0] : null; }, tcknler: tcknler, tcknGecerli: tcknGecerli,
  vkn: function (s) { var l = vknler(s); return l.length ? l[0] : null; }, vknler: vknler, vknGecerli: vknGecerli,
  telefon: function (s) { var l = telefonlar(s); return l.length ? l[0] : null; }, telefonlar: telefonlar,
  eposta: function (s) { var l = epostalar(s); return l.length ? l[0] : null; }, epostalar: epostalar,
  kartNo: function (s) { var l = kartNolar(s); return l.length ? l[0] : null; }, kartNolar: kartNolar,
  paraBirimi: function (s) { var t = tutarlar(s); return t.length ? t[0].paraBirimi : null; },
  kucuk: trKucuk, buyuk: trBuyuk, baslik: trBaslik, sade: sade, adNormal: adNormal, kelimeler: kelimeler,
  uzunluk: function (s) { return s == null ? 0 : (diziMi(s) ? s.length : String(s).length); },
  mutlak: function (s) { var n = typeof s === 'number' ? s : kiyasDegeri(s); return n == null ? null : Math.abs(n); },   // compare regardless of the amount's sign (when outflows are written as negatives)
  kelimeSayisi: function (s) { return kelimeler(s).length; },
  kirp: function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); },
  maskele: maskele, adBenzerligi: adBenzerligi, jaroWinkler: function (a, b) { return jaroWinkler(sade(a), sade(b)); },
  yil: function (s) { var t = tarih(s); return t ? +t.slice(0, 4) : null; },
  ay: function (s) { var t = tarih(s); return t ? +t.slice(5, 7) : null; },
  gun: function (s) { var t = tarih(s); return t ? +t.slice(8, 10) : null; },
  mutlak: function (s) { var n = sayi(s); return n == null ? null : Math.abs(n); },
  yuvarlakMi: function (s, kat) { var n = sayi(s); return n != null && n !== 0 && n % (kat || 1000) === 0; }
};

// ----- text normalisation before embedding (core banking transaction descriptions) -----
// Measured (real multilingual-e5-small): e5-class encoders get noticeably worse on UPPER-CASE, abbreviated statement lines full of reference numbers;
// lower-casing + dropping number/reference noise + expanding common abbreviations raises zero-shot and few-shot accuracy.
var _KISALTMA = {
  'öd': 'ödeme', 'ödm': 'ödeme', 'od': 'ödeme', 'odm': 'ödeme', 'tahs': 'tahsilat', 'ths': 'tahsilat', 'fat': 'fatura', 'ftr': 'fatura', 'ft': 'fatura',
  'hvl': 'havale', 'hav': 'havale', 'ücr': 'ücret', 'ucr': 'ücret', 'kom': 'komisyon', 'hes': 'hesap', 'hsp': 'hesap', 'şb': 'şube', 'sb': 'şube',
  'tks': 'taksit', 'tkst': 'taksit', 'sig': 'sigorta', 'kk': 'kredi kartı', 'krd': 'kredi', 'bed': 'bedeli', 'bdl': 'bedeli', 'alv': 'alışveriş',
  'nkt': 'nakit', 'pol': 'poliçe', 'plç': 'poliçe', 'plc': 'poliçe', 'msr': 'masraf', 'elk': 'elektrik', 'gln': 'gelen', 'gdn': 'giden', 'işl': 'işlem', 'isl': 'işlem',
  'pers': 'personel', 'prs': 'personel', 'vd': 'vergi dairesi', 'bld': 'belediye', 'apt': 'apartman', 'san': 'sanayi', 'tic': 'ticaret', 'ltd': 'limited',
  'şti': 'şirketi', 'sti': 'şirketi', 'int': 'internet', 'bnk': 'bankacılık', 'mbl': 'mobil', 'gr': 'gram', 'yat': 'yatırım', 'mev': 'mevduat', 'vad': 'vadeli',
  'dvz': 'döviz', 'trf': 'transfer', 'ihr': 'ihracat', 'ith': 'ithalat', 'ins': 'inşaat', 'inş': 'inşaat', 'müş': 'müşteri', 'mus': 'müşteri', 'tah': 'tahsilat',
  'mtv': 'motorlu taşıtlar vergisi', 'sgk': 'sgk sosyal güvenlik kurumu', 'kdv': 'kdv katma değer vergisi', 'bes': 'bes bireysel emeklilik', 'dask': 'dask deprem sigortası',
  'kmh': 'kredili mevduat hesabı', 'bsmv': 'bsmv banka vergisi masrafı', 'kkdf': 'kkdf fon kesintisi', 'atm': 'atm bankamatik', 'pos': 'pos kartla alışveriş'
};
var _TR_OZEL = /[çğıöşüÇĞİÖŞÜ]/;
// Lower-casing follows the Turkish rule (I→ı, İ→i). If the text has no "İ" at all but does have "I", the source system does not emit dotted İ (ASCII output) → I→i.
function akilliKucuk(s, kip) {
  s = String(s == null ? '' : s);
  if (kip === 'tr') return trKucuk(s);
  var ascii = kip === 'siki' ? !_TR_OZEL.test(s) : s.indexOf('İ') < 0;
  if (ascii && s.indexOf('I') >= 0) return s.toLowerCase().replace(/\u0307/g, '');
  return trKucuk(s);
}
// secenek: {kucuk=true, sayi='uzun'|'hepsi'|'yok', noktalama=true, kisaltma=true|false|{extra dictionary}, azamiKelime}
function gommeNormal(s, secenek) {
  secenek = secenek || {};
  var k = String(s == null ? '' : s);
  if (k.normalize) k = k.normalize('NFC');
  if (secenek.kucuk !== false) k = akilliKucuk(k, secenek.kucuk === true ? null : secenek.kucuk);
  var sayi = secenek.sayi == null ? 'uzun' : secenek.sayi;
  if (sayi !== 'yok') {
    k = k.replace(/\btr\d{2}[\d ]{6,30}\.{0,3}/gi, ' ');                                   // IBAN (spaced / truncated)
    k = k.replace(/\b\d{4,6}[* ]{2,}[* \d]*\d{2,4}\b/g, ' ');                              // masked card number
    k = k.replace(/\b\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}\b/g, ' ');                           // date
    k = k.replace(sayi === 'hepsi' ? /\d+([.,\/-]\d+)*/g : /\d[\d.,\/-]*\d{3,}[\d.,\/-]*|\b\d{4,}\b/g, ' ');   // long numbers / references
  }
  if (secenek.noktalama !== false) {
    k = k.replace(/([a-zçğıöşü])\.(?=[a-zçğıöşü])/g, '$1 ');                               // "san.tic.ltd" → "san tic ltd"
    k = k.replace(/[:;,*#()\[\]{}<>|\\\/_+=~"“”'’`-]+/g, ' ').replace(/\.(?=\s|$)/g, ' ');
  }
  if (secenek.kisaltma !== false) {
    var ek = nesneMi(secenek.kisaltma) ? secenek.kisaltma : null;
    k = k.replace(/[a-zçğıöşü]+/g, function (t) {
      if (ek && Object.prototype.hasOwnProperty.call(ek, t)) return ek[t];
      return Object.prototype.hasOwnProperty.call(_KISALTMA, t) ? _KISALTMA[t] : t;
    });
  }
  k = k.replace(/\s+/g, ' ').trim();
  if (secenek.azamiKelime) { var p = k.split(' '); if (p.length > secenek.azamiKelime) k = p.slice(0, secenek.azamiKelime).join(' '); }
  return k || akilliKucuk(String(s == null ? '' : s)).trim();
}
