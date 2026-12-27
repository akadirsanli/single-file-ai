// Metrics: character error rate (CER), Turkish letter errors, word recall (order-independent).
export const TR_HARF = 'çğıöşüÇĞİÖŞÜ';

export function duzle(s) {
  return String(s).normalize('NFC').replace(/\s+/g, ' ').trim();
}

// Levenshtein + backtrace. Returns: {mesafe, eslesme:[ref index -> 'd' correct | 'y' wrong (substitution) | 's' deleted], ekleme}
export function hizala(ref, hip) {
  const n = ref.length, m = hip.length;
  const W = m + 1;
  const d = new Uint32Array((n + 1) * W);
  for (let j = 0; j <= m; j++) d[j] = j;
  for (let i = 1; i <= n; i++) {
    d[i * W] = i;
    const rc = ref[i - 1];
    for (let j = 1; j <= m; j++) {
      const k = rc === hip[j - 1] ? 0 : 1;
      let v = d[(i - 1) * W + j - 1] + k;
      const a = d[(i - 1) * W + j] + 1, b = d[i * W + j - 1] + 1;
      if (a < v) v = a;
      if (b < v) v = b;
      d[i * W + j] = v;
    }
  }
  const es = new Array(n);
  const karisan = [];
  let i = n, j = m, ekleme = 0;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i * W + j] === d[(i - 1) * W + j - 1] + (ref[i - 1] === hip[j - 1] ? 0 : 1)) {
      if (ref[i - 1] === hip[j - 1]) es[i - 1] = 'd';
      else { es[i - 1] = 'y'; karisan.push(ref[i - 1] + '→' + hip[j - 1]); }
      i--; j--;
    } else if (i > 0 && d[i * W + j] === d[(i - 1) * W + j] + 1) { es[i - 1] = 's'; karisan.push(ref[i - 1] + '→∅'); i--; }
    else { ekleme++; karisan.push('∅→' + hip[j - 1]); j--; }
  }
  return { mesafe: d[n * W + m], eslesme: es, ekleme, karisan };
}

export function olc(gercek, tahmin) {
  const r = Array.from(duzle(gercek)), h = Array.from(duzle(tahmin));
  const a = hizala(r, h);
  let trTop = 0, trHata = 0, iTop = 0, iHata = 0;
  for (let i = 0; i < r.length; i++) {
    if (TR_HARF.includes(r[i])) { trTop++; if (a.eslesme[i] !== 'd') trHata++; }
    if (r[i] === 'I' || r[i] === 'i' || r[i] === 'ı' || r[i] === 'İ') { iTop++; if (a.eslesme[i] !== 'd') iHata++; }
  }
  // word recall (multiset intersection)
  const rk = duzle(gercek).split(' '), hk = duzle(tahmin).split(' ');
  const say = new Map();
  for (const k of hk) say.set(k, (say.get(k) || 0) + 1);
  let bulunan = 0;
  for (const k of rk) { const c = say.get(k) || 0; if (c > 0) { bulunan++; say.set(k, c - 1); } }
  return {
    n: r.length, mesafe: a.mesafe, cer: a.mesafe / r.length,
    trTop, trHata, trOran: trTop ? trHata / trTop : 0,
    iTop, iHata,
    kelime: rk.length, kelimeBulunan: bulunan, kelimeGeri: bulunan / rk.length,
    karisan: a.karisan
  };
}
