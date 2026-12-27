// ---------------------------------------------------------------------------
// 06-kural: declarative conditions ('kural' step) and guarded expression evaluation ('js' step)
// ---------------------------------------------------------------------------
var OPLAR = ['esit', 'esitDegil', 'buyuk', 'buyukEsit', 'kucuk', 'kucukEsit', 'arasinda', 'icerir', 'icermez', 'baslar', 'biter',
  'regex', 'icinde', 'icindeDegil', 'bos', 'dolu', 'benzer', 'dogru', 'yanlis'];
var _reOnbellek = new Map();
/* In a user pattern \b \B \w \W are ASCII: "\bşube\b" does not find “ANA ŞUBE” (ş is not a word character). The pattern is rewritten with
 * Unicode letter/digit classes (\p{L}\p{N}_) and the "u" flag; a pattern that does not compile in "u" mode (e.g. a needless escape) is used as is. */
var RE_SOZ = '\\p{L}\\p{N}_';
function reUnicode(kalip) {
  var c = '', sinif = false, degisti = false;
  for (var i = 0; i < kalip.length; i++) {
    var h = kalip[i];
    if (h === '\\' && i + 1 < kalip.length) {
      var n = kalip[++i];
      if (n === 'b' && !sinif) { c += '(?:(?<=[' + RE_SOZ + '])(?![' + RE_SOZ + '])|(?<![' + RE_SOZ + '])(?=[' + RE_SOZ + ']))'; degisti = true; }
      else if (n === 'B' && !sinif) { c += '(?:(?<=[' + RE_SOZ + '])(?=[' + RE_SOZ + '])|(?<![' + RE_SOZ + '])(?![' + RE_SOZ + ']))'; degisti = true; }
      else if (n === 'w') { c += sinif ? RE_SOZ : '[' + RE_SOZ + ']'; degisti = true; }
      else if (n === 'W' && !sinif) { c += '[^' + RE_SOZ + ']'; degisti = true; }
      else c += h + n;
    } else { if (h === '[') sinif = true; else if (h === ']') sinif = false; c += h; }
  }
  return degisti ? c : null;
}
/* Catastrophic backtracking: patterns where "the end of a repeated group is itself repeated", such as (a+)+ or (\w+\s*)*, can freeze the page for minutes
 * even on a short input and cannot be stopped on the main thread. Rejected while the definition is validated (can be forced with {guvensiz:true}). */
function reTehlikeli(kalip) { return /[+*}]\??\)(?:[+*]|\{\d+,\d*\})/.test(String(kalip).replace(/\\./g, 'x')); }
var RE_YAVAS_MS = 400;
function reAl(kalip, bayrak) {
  if (kalip.indexOf('\u0307') >= 0) kalip = kalip.replace(/i\u0307/g, 'i');
  var an = bayrak + '/' + kalip, r = _reOnbellek.get(an);
  if (!r) {
    var u = bayrak.indexOf('u') < 0 && bayrak.indexOf('v') < 0 ? reUnicode(kalip) : null;
    if (u) { try { r = new RegExp(u, bayrak + 'u'); } catch (e) { r = null; } }
    if (!r) { try { r = new RegExp(kalip, bayrak); } catch (e) { throw YZHata('kural', 'Geçersiz düzenli ifade: /' + kalip + '/ — ' + e.message); } }
    if (_reOnbellek.size > 500) _reOnbellek.clear();
    _reOnbellek.set(an, r);
  }
  r.lastIndex = 0;
  return r;
}
// If a single match attempt took longer than RE_YAVAS_MS the pattern is marked "slow": later rows get a (Turkish) error instead of freezing.
function reDene(r, metin) {
  if (r._yzYavas) throw YZHata('kural', 'Düzenli ifade çok yavaş çalışıyor (/' + r.source.slice(0, 60) + '/); kalan satırlarda uygulanmadı. Deseni sadeleştirin (iç içe yinelemelerden kaçının).');
  var t0 = simdi(); r.lastIndex = 0;
  var sonuc = r.test(metin);
  if (simdi() - t0 > RE_YAVAS_MS) r._yzYavas = true;
  return sonuc;
}
function bosMu(v) { return v == null || v === '' || (diziMi(v) && !v.length) || (typeof v === 'number' && isNaN(v)); }
function kiyasDegeri(v) {
  if (typeof v === 'number') return v;
  if (v instanceof Date) return v.getTime();
  if (v == null || v === '') return null;
  var s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) { var t = Date.parse(s.slice(0, 10)); if (!isNaN(t)) return t; }
  var n = sayiCoz(s); if (n != null) return n;
  var tt = tutarlar(s); if (tt.length === 1 && tt[0].ham.length >= s.length - 1) return tt[0].deger;      // "12.500,00 TL"
  var tr = tarih(s); if (tr && /^\D*\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}\D*$/.test(s)) return Date.parse(tr);
  return null;
}
function metinEsit(a, c, duyarli) { return duyarli ? String(a) === String(c) : sade(a) === sade(c); }
function kimlikGibi(x) { var t = String(x).trim(); return /^[+-]?0\d/.test(t) || /^\d{16,}$/.test(t); }
function esitMi(a, c, duyarli) {
  if (a == null || c == null) return a == c;
  if (typeof a === 'boolean' || typeof c === 'boolean') return a === c || String(a) === String(c);
  // When both sides are text and one looks like an identifier (leading zero: "00123", or 16+ digits) it is NOT converted to a number:
  // account no / national ID / card no are text ("123" ≠ "00123"). A side given as a real number is always compared numerically.
  var ikiMetin = typeof a !== 'number' && typeof c !== 'number';
  if (!(ikiMetin && (kimlikGibi(a) || kimlikGibi(c)))) {
    var na = typeof a === 'number' ? a : sayiCoz(a), nc = typeof c === 'number' ? c : sayiCoz(c);
    if (na != null && nc != null) return na === nc;
  }
  return metinEsit(a, c, duyarli);
}
function icerirMi(v, hedef, duyarli) {
  if (diziMi(hedef)) return hedef.some(function (h) { return icerirMi(v, h, duyarli); });
  if (diziMi(v)) return v.some(function (x) { return esitMi(x, hedef, duyarli); });
  if (v == null) return false;
  return duyarli ? String(v).indexOf(String(hedef)) >= 0 : sade(v).indexOf(sade(hedef)) >= 0;
}
function kosulDegerlendir(k, row) {
  if (k == null) return true;
  if (typeof k === 'boolean') return k;
  if (diziMi(k)) return k.every(function (x) { return kosulDegerlendir(x, row); });
  if (k.hepsi) return k.hepsi.every(function (x) { return kosulDegerlendir(x, row); });
  if (k.biri) return k.biri.some(function (x) { return kosulDegerlendir(x, row); });
  if (k.degil !== undefined) return !kosulDegerlendir(k.degil, row);
  var v = k.alan == null ? row : alanOku(row, k.alan);
  if (k.fn) {
    var f = ISLEVLER[k.fn];
    if (!f) throw YZHata('kural', 'Bilinmeyen işlev: "' + k.fn + '"');
    v = f.apply(null, [v].concat(k.arg || []));
  }
  var hedef = k.degerAlan != null ? alanOku(row, k.degerAlan) : k.deger;
  var op = k.op || (hedef === undefined ? 'dolu' : 'esit'), d = !!k.duyarli, a, c;
  switch (op) {
    case 'esit': return esitMi(v, hedef, d);
    case 'esitDegil': return !esitMi(v, hedef, d);
    case 'buyuk': case 'buyukEsit': case 'kucuk': case 'kucukEsit':
      a = kiyasDegeri(v); c = kiyasDegeri(hedef);
      if (a == null || c == null) return false;
      return op === 'buyuk' ? a > c : op === 'buyukEsit' ? a >= c : op === 'kucuk' ? a < c : a <= c;
    case 'arasinda':
      a = kiyasDegeri(v); if (a == null || !diziMi(hedef) || hedef.length !== 2) return false;
      return a >= kiyasDegeri(hedef[0]) && a <= kiyasDegeri(hedef[1]);
    case 'icerir': return icerirMi(v, hedef, d);
    case 'icermez': return !icerirMi(v, hedef, d);
    case 'baslar': return v != null && (d ? String(v).indexOf(String(hedef)) === 0 : sade(v).indexOf(sade(hedef)) === 0);
    case 'biter': a = d ? String(v == null ? '' : v) : sade(v); c = d ? String(hedef) : sade(hedef); return a.length >= c.length && a.slice(a.length - c.length) === c;
    case 'regex':
      if (v == null) return false;
      a = k.bayrak == null ? 'i' : k.bayrak; c = reAl(String(hedef), a);
      if (k.sade) return reDene(c, sade(v));
      var rv = String(v);
      if (rv.indexOf('\u0307') >= 0) rv = rv.replace(/i\u0307/g, 'i');     // "İ".toLowerCase() → "i̇" (i + combining dot): treat as plain i
      if (reDene(c, rv)) return true;
      if (a.indexOf('i') < 0) return false;
      // JS's "i" flag does not know the Turkish İ/ı pair (the pattern "nakit" does not find "NAKİT"): the Turkish lower- and upper-cased forms of the text are tried too.
      if (reDene(c, trKucuk(rv))) return true;
      return reDene(c, trBuyuk(rv));
    case 'icinde': return diziMi(hedef) && hedef.some(function (h) { return esitMi(v, h, d); });
    case 'icindeDegil': return !(diziMi(hedef) && hedef.some(function (h) { return esitMi(v, h, d); }));
    case 'bos': return bosMu(v);
    case 'dolu': return !bosMu(v);
    case 'dogru': return v === true || v === 'true' || v === 1 || sade(v) === 'evet';
    case 'yanlis': return v === false || v === 'false' || v === 0 || v == null || sade(v) === 'hayir';
    case 'benzer': return v != null && adBenzerligi(v, hedef) >= (k.esik == null ? 0.85 : k.esik);
    default: throw YZHata('kural', 'Bilinmeyen işleç: "' + op + '". Geçerli: ' + OPLAR.join(', '));
  }
}
function kosulDogrula(k, yol, hatalar) {
  if (k == null || typeof k === 'boolean') return;
  if (diziMi(k)) { k.forEach(function (x, i) { kosulDogrula(x, yol + '[' + i + ']', hatalar); }); return; }
  if (!nesneMi(k)) { hatalar.push(yol + ': koşul bir nesne olmalıdır.'); return; }
  var grup = ['hepsi', 'biri'].filter(function (g) { return k[g] !== undefined; });
  if (grup.length) {
    grup.forEach(function (g) {
      if (!diziMi(k[g])) hatalar.push(yol + '.' + g + ': liste olmalıdır.');
      else k[g].forEach(function (x, i) { kosulDogrula(x, yol + '.' + g + '[' + i + ']', hatalar); });
    });
    return;
  }
  if (k.degil !== undefined) { kosulDogrula(k.degil, yol + '.degil', hatalar); return; }
  if (k.alan != null && !metinMi(k.alan)) hatalar.push(yol + ': "alan" metin olmalıdır.');
  if (k.alan == null && !k.fn && k.op == null) hatalar.push(yol + ': "alan" ya da "hepsi"/"biri"/"degil" bekleniyor.');
  if (k.fn != null && !ISLEVLER[k.fn]) hatalar.push(yol + ': bilinmeyen işlev "' + k.fn + '".');
  if (k.op != null && OPLAR.indexOf(k.op) < 0) hatalar.push(yol + ': bilinmeyen işleç "' + k.op + '" (geçerli: ' + OPLAR.join(', ') + ').');
  if (k.op === 'regex') {
    try { new RegExp(String(k.deger), k.bayrak == null ? 'i' : k.bayrak); } catch (e) { hatalar.push(yol + ': geçersiz düzenli ifade — ' + e.message); }
    if (!k.guvensiz && k.degerAlan == null && reTehlikeli(k.deger)) hatalar.push(yol + ': düzenli ifade iç içe yineleme içeriyor ("(a+)+" gibi); bazı girdilerde sayfayı dondurur. Deseni sadeleştirin (ör. "(a+)+" yerine "a+").');
  }
  if (k.op === 'arasinda' && !(diziMi(k.deger) && k.deger.length === 2)) hatalar.push(yol + ': "arasinda" için "deger" [alt, üst] olmalıdır.');
  if ((k.op === 'icinde' || k.op === 'icindeDegil') && !diziMi(k.deger)) hatalar.push(yol + ': "' + k.op + '" için "deger" liste olmalıdır.');
}

// ---------------- guarded expression ----------------
var GUVENLI_GENEL = {
  Math: Math, JSON: JSON, Number: Number, String: String, Boolean: Boolean, Array: Array, Date: Date, RegExp: RegExp,
  parseInt: parseInt, parseFloat: parseFloat, isNaN: isNaN, isFinite: isFinite, NaN: NaN, Infinity: Infinity, undefined: undefined,
  Object: { keys: Object.keys, values: function (o) { return Object.keys(o).map(function (k) { return o[k]; }); }, entries: function (o) { return Object.keys(o).map(function (k) { return [k, o[k]]; }); } }
};
var YASAK_SOZ = /(^|[^\w$.])(import|eval|Function|with|debugger)(?![\w$])|\b(constructor|__proto__|prototype|__defineGetter__|__defineSetter__|__lookupGetter__|__lookupSetter__)\b/;
function kapsamAra(ad, row, ek) {
  if (ad === 'satir') return row;
  if (ek && Object.prototype.hasOwnProperty.call(ek, ad)) return ek[ad];
  if (row != null && typeof row === 'object' && Object.prototype.hasOwnProperty.call(row, ad)) return row[ad];   // a row field shadows a function name
  if (ad === 'f') return ISLEVLER;                                                                              // f.iban(…) is always the function
  if (Object.prototype.hasOwnProperty.call(ISLEVLER, ad)) return ISLEVLER[ad];
  if (Object.prototype.hasOwnProperty.call(GUVENLI_GENEL, ad)) return GUVENLI_GENEL[ad];
  return undefined;
}
var _fnProtolar = null;
function fnProtolar() {
  if (_fnProtolar) return _fnProtolar;
  var l = [Function.prototype];
  ['async function(){}', 'function*(){}', 'async function*(){}'].forEach(function (k) {
    try { l.push(Object.getPrototypeOf((0, eval)('(' + k + ')'))); } catch (e) { /* CSP, or syntax unavailable */ }
  });
  _fnProtolar = l;
  return l;
}
function yasakKurucu() { throw YZHata('js', 'İfadede işlev kurucusuna erişim yasak.'); }
// Function-based compilation: free names resolve only through kapsamAra; there is no access to global objects.
function fnDerle(kaynak, govdeMi) {
  var govde = govdeMi ? kaynak : 'return (' + kaynak + '\n);';
  var f = new Function('__k', 'with(__k){return (function(){"use strict";' + govde + '\n}).call(undefined);}');
  return function (row, ek) {
    var vekil = new Proxy({}, {
      has: function (h, ad) { return ad !== '__k'; },
      get: function (h, ad) { return typeof ad === 'symbol' ? undefined : kapsamAra(ad, row, ek); },
      set: function (h, ad) { throw YZHata('js', 'İfadede tanımsız değişkene atama yapılamaz: ' + String(ad)); }
    });
    // disable the Function constructors for the duration of the run (the "".constructor.constructor escape)
    var pl, eskiler = [], i;
    try { pl = fnProtolar(); } catch (e) { pl = [Function.prototype]; }
    for (i = 0; i < pl.length; i++) {
      try { eskiler[i] = Object.getOwnPropertyDescriptor(pl[i], 'constructor'); Object.defineProperty(pl[i], 'constructor', { value: yasakKurucu, configurable: true, writable: true }); } catch (e2) { eskiler[i] = null; }
    }
    try { return f(vekil); }
    finally { for (i = 0; i < pl.length; i++) if (eskiler[i]) { try { Object.defineProperty(pl[i], 'constructor', eskiler[i]); } catch (e3) { /* ignore */ } } }
  };
}

// ---- fallback: small expression interpreter (when CSP does not grant 'unsafe-eval') ----
function ifadeAyristir(k) {
  var i = 0, n = k.length, bel = [], m;
  var cift = ['===', '!==', '...', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.'];
  function degerSonu() { var s = bel[bel.length - 1]; return s && (s.t === 'say' || s.t === 'met' || s.t === 'ad' || s.t === 're' || (s.t === 'op' && (s.v === ')' || s.v === ']' || s.v === '}'))); }
  while (i < n) {
    var c = k[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(k[i + 1] || ''))) { m = /^(?:0x[0-9a-f]+|\d*\.?\d+(?:e[+-]?\d+)?)/i.exec(k.slice(i)); bel.push({ t: 'say', v: Number(m[0]) }); i += m[0].length; continue; }
    if (/[A-Za-z_$\u00c0-\uffff]/.test(c)) { m = /^[\w$\u00c0-\uffff]+/.exec(k.slice(i)); bel.push({ t: 'ad', v: m[0] }); i += m[0].length; continue; }
    if (c === '"' || c === "'" || c === '`') {
      var j = i + 1, s = '';
      while (j < n && k[j] !== c) {
        if (k[j] === '\\') { var e = k[j + 1]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e; j += 2; }
        else { if (c === '`' && k[j] === '$' && k[j + 1] === '{') throw YZHata('js', 'Yorumlayıcı kipinde şablon dizgisi (${…}) desteklenmez.'); s += k[j++]; }
      }
      if (j >= n) throw YZHata('js', 'Kapanmamış dizgi.');
      bel.push({ t: 'met', v: s }); i = j + 1; continue;
    }
    if (c === '/' && !degerSonu()) {
      var j2 = i + 1, sinif = false;
      while (j2 < n && (k[j2] !== '/' || sinif)) { if (k[j2] === '\\') j2++; else if (k[j2] === '[') sinif = true; else if (k[j2] === ']') sinif = false; j2++; }
      if (j2 >= n) throw YZHata('js', 'Kapanmamış düzenli ifade.');
      var by = /^[gimsuy]*/.exec(k.slice(j2 + 1))[0];
      bel.push({ t: 're', v: new RegExp(k.slice(i + 1, j2), by) }); i = j2 + 1 + by.length; continue;
    }
    var u = k.substr(i, 3), bulundu = null;
    for (var q = 0; q < cift.length; q++) if (u.indexOf(cift[q]) === 0) { bulundu = cift[q]; break; }
    if (bulundu) { bel.push({ t: 'op', v: bulundu }); i += bulundu.length; continue; }
    if ('+-*/%<>!?:.,()[]{}'.indexOf(c) >= 0) { bel.push({ t: 'op', v: c }); i++; continue; }
    throw YZHata('js', 'İfadede beklenmeyen karakter: "' + c + '"');
  }
  return bel;
}
var IKILI = { '??': 1, '||': 2, '&&': 3, '==': 6, '!=': 6, '===': 6, '!==': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, 'in': 7, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
function uyeOku(o, ad) {
  if (YASAK_ANAHTAR[ad] || (typeof ad === 'string' && ad.indexOf('__') === 0)) throw YZHata('js', 'İfadede "' + ad + '" erişimi yasak.');
  if (o == null) throw new TypeError('"' + String(ad) + '" okunamadı: değer ' + (o === null ? 'null' : 'tanımsız'));
  return o[ad];
}
function yorumDerle(kaynak) {
  var bel = ifadeAyristir(kaynak), p = 0;
  function bak(v) { var b = bel[p]; return b && b.t === 'op' && b.v === v; }
  function bakAd(v) { var b = bel[p]; return b && b.t === 'ad' && b.v === v; }
  function ye(v) { if (!bak(v)) throw YZHata('js', 'İfade sözdizimi hatası: "' + v + '" bekleniyordu' + (bel[p] ? ', "' + bel[p].v + '" bulundu.' : ', ifade bitti.')); p++; }
  function okFonksiyonMu() {      // ( a, b ) =>   or   a =>
    var q = p;
    if (bel[q] && bel[q].t === 'ad' && bel[q + 1] && bel[q + 1].t === 'op' && bel[q + 1].v === '=>') return true;
    if (!(bel[q] && bel[q].t === 'op' && bel[q].v === '(')) return false;
    q++;
    while (bel[q] && !(bel[q].t === 'op' && bel[q].v === ')')) { if (bel[q].t !== 'ad' && !(bel[q].t === 'op' && bel[q].v === ',')) return false; q++; }
    return !!(bel[q + 1] && bel[q + 1].t === 'op' && bel[q + 1].v === '=>');
  }
  function ifade() {
    if (okFonksiyonMu()) {
      var par = [];
      if (bak('(')) { p++; while (!bak(')')) { par.push(bel[p++].v); if (bak(',')) p++; } p++; } else par.push(bel[p++].v);
      ye('=>');
      var govde = ifade();
      return function (ort) { return function () { var y = Object.create(ort.y); for (var i = 0; i < par.length; i++) y[par[i]] = arguments[i]; return govde({ row: ort.row, ek: ort.ek, y: y }); }; };
    }
    var kos = ikili(0);
    if (bak('?')) { p++; var a = ifade(); ye(':'); var c = ifade(); return function (o) { return kos(o) ? a(o) : c(o); }; }
    return kos;
  }
  function ikili(enAz) {
    var sol = tekli();
    for (;;) {
      var b = bel[p], op = b && (b.t === 'op' || (b.t === 'ad' && b.v === 'in')) ? b.v : null, on = op ? IKILI[op] : 0;
      if (!on || on <= enAz) return sol;
      p++;
      sol = ikiliYap(op, sol, ikili(on));
    }
  }
  function ikiliYap(op, a, c) {
    switch (op) {
      case '??': return function (o) { var v = a(o); return v == null ? c(o) : v; };
      case '||': return function (o) { return a(o) || c(o); };
      case '&&': return function (o) { return a(o) && c(o); };
      case '==': return function (o) { return a(o) == c(o); };   // eslint-disable-line eqeqeq
      case '!=': return function (o) { return a(o) != c(o); };   // eslint-disable-line eqeqeq
      case '===': return function (o) { return a(o) === c(o); };
      case '!==': return function (o) { return a(o) !== c(o); };
      case '<': return function (o) { return a(o) < c(o); };
      case '>': return function (o) { return a(o) > c(o); };
      case '<=': return function (o) { return a(o) <= c(o); };
      case '>=': return function (o) { return a(o) >= c(o); };
      case 'in': return function (o) { var k = a(o), n2 = c(o); if (YASAK_ANAHTAR[k]) return false; return k in n2; };
      case '+': return function (o) { return a(o) + c(o); };
      case '-': return function (o) { return a(o) - c(o); };
      case '*': return function (o) { return a(o) * c(o); };
      case '/': return function (o) { return a(o) / c(o); };
      default: return function (o) { return a(o) % c(o); };
    }
  }
  function tekli() {
    if (bak('!')) { p++; var a = tekli(); return function (o) { return !a(o); }; }
    if (bak('-')) { p++; var b2 = tekli(); return function (o) { return -b2(o); }; }
    if (bak('+')) { p++; var c2 = tekli(); return function (o) { return +c2(o); }; }
    if (bakAd('typeof')) { p++; var d2 = tekli(); return function (o) { return typeof d2(o); }; }
    return sonek(birincil());
  }
  function argumanlar() {
    var l = [];
    while (!bak(')')) { l.push(ifade()); if (bak(',')) p++; else break; }
    ye(')');
    return l;
  }
  function sonek(dugum) {       // dugum (node): {al(o), nesne?(o), ad?}
    for (;;) {
      if (bak('.') || bak('?.')) {
        var sec = bel[p].v === '?.'; p++;
        if (sec && bak('[')) { p--; bel[p] = { t: 'op', v: '?[' }; }
        else {
          var adB = bel[p++]; if (!adB || adB.t !== 'ad') throw YZHata('js', 'İfade sözdizimi hatası: "." sonrası ad bekleniyordu.');
          dugum = (function (onc, ad, sec2) {
            return { nesne: onc.al, ad: function () { return ad; }, al: function (o) { var n2 = onc.al(o); if (sec2 && n2 == null) return undefined; return uyeOku(n2, ad); }, sec: sec2 };
          })(dugum, adB.v, sec);
          continue;
        }
      }
      if (bak('[') || bak('?[')) {
        var sec3 = bel[p].v === '?['; p++; if (sec3) p++;
        var ix = ifade(); ye(']');
        dugum = (function (onc, ix2, sec4) {
          return { nesne: onc.al, ad: ix2, al: function (o) { var n2 = onc.al(o); if (sec4 && n2 == null) return undefined; return uyeOku(n2, ix2(o)); }, sec: sec4 };
        })(dugum, ix, sec3);
        continue;
      }
      if (bak('(')) {
        p++;
        var ar = argumanlar();
        dugum = (function (onc, ar2) {
          return { al: function (o) {
            var bu, f;
            if (onc.nesne) { bu = onc.nesne(o); if (onc.sec && bu == null) return undefined; f = uyeOku(bu, onc.ad(o)); } else f = onc.al(o);
            if (typeof f !== 'function') throw new TypeError('Çağrılan şey bir işlev değil.');
            if (f === Function || f === yasakKurucu) throw YZHata('js', 'İfadede işlev kurucusuna erişim yasak.');
            return f.apply(bu, ar2.map(function (x) { return x(o); }));
          } };
        })(dugum, ar);
        continue;
      }
      return dugum.al;
    }
  }
  function birincil() {
    var b = bel[p++];
    if (!b) throw YZHata('js', 'İfade beklenmedik biçimde bitti.');
    if (b.t === 'say' || b.t === 'met') { var v = b.v; return { al: function () { return v; } }; }
    if (b.t === 're') { var r = b.v; return { al: function () { return new RegExp(r.source, r.flags); } }; }
    if (b.t === 'ad') {
      var ad = b.v;
      if (ad === 'true') return { al: function () { return true; } };
      if (ad === 'false') return { al: function () { return false; } };
      if (ad === 'null') return { al: function () { return null; } };
      if (ad === 'new' || ad === 'function' || ad === 'this' || ad === 'delete' || ad === 'void') throw YZHata('js', 'Yorumlayıcı kipinde "' + ad + '" desteklenmez.');
      return { al: function (o) { return ad in o.y ? o.y[ad] : kapsamAra(ad, o.row, o.ek); } };
    }
    if (b.v === '(') { var ic = ifade(); ye(')'); return { al: ic }; }
    if (b.v === '[') {
      var el = [];
      while (!bak(']')) { el.push(ifade()); if (bak(',')) p++; else break; }
      ye(']');
      return { al: function (o) { return el.map(function (x) { return x(o); }); } };
    }
    if (b.v === '{') {
      var cift = [];
      while (!bak('}')) {
        var an = bel[p++]; if (!an || (an.t !== 'ad' && an.t !== 'met' && an.t !== 'say')) throw YZHata('js', 'Nesne anahtarı bekleniyordu.');
        if (YASAK_ANAHTAR[an.v]) throw YZHata('js', 'İfadede "' + an.v + '" anahtarı yasak.');
        if (bak(':')) { p++; cift.push([String(an.v), ifade()]); }
        else { (function (ad2) { cift.push([ad2, function (o) { return ad2 in o.y ? o.y[ad2] : kapsamAra(ad2, o.row, o.ek); }]); })(String(an.v)); }
        if (bak(',')) p++; else break;
      }
      ye('}');
      return { al: function (o) { var n2 = {}; cift.forEach(function (c) { n2[c[0]] = c[1](o); }); return n2; } };
    }
    throw YZHata('js', 'İfade sözdizimi hatası: beklenmeyen "' + b.v + '".');
  }
  var kok = ifade();
  if (p < bel.length) throw YZHata('js', 'İfade sözdizimi hatası: beklenmeyen "' + bel[p].v + '".');
  return function (row, ek) { return kok({ row: row, ek: ek, y: Object.create(null) }); };
}

var _fnVar = null;
function fnKullanilabilir() {
  if (_fnVar == null) { try { new Function('return 1'); _fnVar = true; } catch (e) { _fnVar = false; } }
  return _fnVar;
}
// kip: 'oto' (Function if available, otherwise the interpreter) | 'function' | 'yorumlayici'
function ifadeDerle(kaynak, secenek) {
  secenek = secenek || {};
  if (!metinMi(kaynak) || !kaynak.trim()) throw YZHata('js', 'İfade boş olamaz.');
  if (kaynak.length > 20000) throw YZHata('js', 'İfade çok uzun.');
  var y = YASAK_SOZ.exec(kaynak);
  if (y) throw YZHata('js', 'İfadede yasak sözcük: "' + (y[2] || y[3]) + '".');
  var kip = secenek.kip || 'oto';
  if (kip === 'yorumlayici' || (kip === 'oto' && !secenek.govde && !fnKullanilabilir())) {
    if (secenek.govde) throw YZHata('js', '"kod" (çok satırlı gövde) yorumlayıcı kipinde desteklenmez; tek bir "ifade" kullanın.');
    var yf = yorumDerle(kaynak); yf.kip = 'yorumlayici'; return yf;
  }
  if (!fnKullanilabilir()) throw YZHata('js', 'Bu sayfanın güvenlik politikası (CSP) kod çalıştırmaya izin vermiyor; "kod" yerine tek bir "ifade" kullanın.');
  var f;
  try { f = fnDerle(kaynak, !!secenek.govde); } catch (e) { throw YZHata('js', 'İfade derlenemedi: ' + e.message); }
  f.kip = 'function';
  return f;
}
