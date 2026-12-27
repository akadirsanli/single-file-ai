// Repairs truncated JSON (cut at the token limit). With grammar-constrained generation the output syntax is always
// valid; the only way it can break is generation being cut at the maximum token count. In that case the longest valid
// prefix at hand is closed.

function kapat(s) {
  const yigin = [];
  let dizgede = false, kacis = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (dizgede) {
      if (kacis) kacis = false;
      else if (c === '\\') kacis = true;
      else if (c === '"') dizgede = false;
    } else if (c === '"') dizgede = true;
    else if (c === '{') yigin.push('}');
    else if (c === '[') yigin.push(']');
    else if (c === '}' || c === ']') yigin.pop();
  }
  let son = s;
  if (dizgede) son += kacis ? '\\"' : '"';
  return son + yigin.reverse().join('');
}

/**
 * @param {string} metin
 * @returns {{deger:any, onarildi:boolean}|null} null: no prefix could be salvaged
 */
export function jsonOnar(metin) {
  const s = String(metin).trim();
  try { return { deger: JSON.parse(s), onarildi: false }; } catch (e) { /* repair */ }
  const alt = Math.max(0, s.length - 4000);
  for (let n = s.length; n > alt; n--) {
    let aday = s.slice(0, n).replace(/[\s,]+$/, '');
    if (!aday) break;
    try { return { deger: JSON.parse(kapat(aday)), onarildi: true }; } catch (e) { /* shorten */ }
    // "key": cut off here, treat the value as null
    if (/:\s*$/.test(aday)) {
      try { return { deger: JSON.parse(kapat(aday + 'null')), onarildi: true }; } catch (e) { /* shorten */ }
    }
  }
  return null;
}

/** Fills the required fields of the schema that are missing with null; returns the paths that were filled. */
export function eksikleriDoldur(deger, sema, yol = '', eksik = []) {
  if (!sema || typeof sema !== 'object') return eksik;
  if (sema.type === 'object' && deger && typeof deger === 'object' && !Array.isArray(deger)) {
    const oz = sema.properties || {};
    for (const ad of sema.required || []) {
      if (!(ad in deger)) { deger[ad] = null; eksik.push(yol + ad); }
    }
    for (const ad of Object.keys(oz)) if (deger[ad] != null) eksikleriDoldur(deger[ad], oz[ad], yol + ad + '.', eksik);
  } else if (sema.type === 'array' && Array.isArray(deger) && sema.items) {
    deger.forEach((d, i) => eksikleriDoldur(d, sema.items, yol + i + '.', eksik));
  }
  return eksik;
}
