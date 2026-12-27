// ---------------------------------------------------------------------------
// 02-ngram: model-free "fallback embedding" — a signed hashing vector of character n-grams + word features.
//   * So that siniflandir / ogret / esle / kumele / yonlendir still work when no embedding model is embedded (captures spelling similarity, not meaning).
//   * Also used as a "hybrid" feature when an embedding model is present (embedding + n-gram): a measurable gain on abbreviated, upper-case statement lines.
// Pure JS, synchronous, deterministic; needs no model file. Identity: 'yz-ngram-1' (dimension and n range are written into the identity).
// ---------------------------------------------------------------------------
var NGRAM_BOYUT = 1024;
function ngramKimlik(boyut) { return 'yz-ngram-1/' + (boyut || NGRAM_BOYUT); }
function _karma(s) {                       // 32-bit FNV-1a + final mixing (for distribution)
  var h = 0x811c9dc5;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return h >>> 0;
}
// text → Float32Array(boyut), L2 = 1 (zero vector for empty text). secenek: {boyut=1024, enAz=3, enCok=5, sozcukAgirligi=2, normal=true (apply gommeNormal), sayi=false}
function ngramVektor(metin, secenek) {
  secenek = secenek || {};
  var D = secenek.boyut || NGRAM_BOYUT, a = secenek.enAz || 3, b = secenek.enCok || 5, sw = secenek.sozcukAgirligi == null ? 2 : secenek.sozcukAgirligi;
  var v = new Float32Array(D);
  var t = secenek.normal === false ? String(metin == null ? '' : metin) : gommeNormal(metin, secenek.normalSecenek);
  var soz = sade(t).match(secenek.sayi ? /[a-z0-9]+/g : /[a-z]+[a-z0-9]*|[0-9]+[a-z]+[a-z0-9]*/g) || [];
  function ekle(g, w) { var h = _karma(g); v[h % D] += (h & 0x80000000) ? -w : w; }
  for (var i = 0; i < soz.length; i++) {
    var w = soz[i];
    if (sw) ekle('\u0002' + w, sw);
    var p = '^' + w + '$';
    for (var n = a; n <= b; n++) { if (p.length < n) break; for (var j = 0; j + n <= p.length; j++) ekle(p.substr(j, n), 1); }
    if (secenek.ikili !== false && i + 1 < soz.length) ekle('\u0003' + w + ' ' + soz[i + 1], 1);   // word bigram
  }
  var top = 0, k;
  for (k = 0; k < D; k++) { if (v[k]) { var x = v[k]; v[k] = x = (x < 0 ? -1 : 1) * Math.sqrt(Math.abs(x)); top += x * x; } }   // sub-linear tf
  if (top > 0) { top = 1 / Math.sqrt(top); for (k = 0; k < D; k++) v[k] *= top; }
  return v;
}
function ngramGom(metinler, secenek) {
  var c = new Array(metinler.length);
  for (var i = 0; i < metinler.length; i++) c[i] = ngramVektor(metinler[i], secenek);
  return c;
}
