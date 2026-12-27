// Pure JS "static embedding" (model2vec format): embedding = (optionally weighted) mean of the token vectors.
// No dependencies; tokenization is done in worker.js with the transformers.js tokenizer, token ids arrive here.

/** safetensors: 8-byte LE header length + JSON header + raw data. -> {name: {dtype, shape, tampon, bas, son}} */
export function safetensorsOku(tampon) {
  const dv = new DataView(tampon);
  if (tampon.byteLength < 8) throw new Error('safetensors dosyası çok kısa.');
  const n = Number(dv.getBigUint64(0, true));
  if (n <= 0 || 8 + n > tampon.byteLength) throw new Error('safetensors başlığı bozuk.');
  let bas;
  try { bas = JSON.parse(new TextDecoder().decode(new Uint8Array(tampon, 8, n))); }
  catch { throw new Error('safetensors başlığı okunamadı (JSON değil).'); }
  const out = {};
  for (const [ad, t] of Object.entries(bas)) {
    if (ad === '__metadata__') continue;
    const [a, b] = t.data_offsets;
    if (8 + n + b > tampon.byteLength) throw new Error(`safetensors: "${ad}" tensörü dosya sınırını aşıyor.`);
    out[ad] = { dtype: t.dtype, shape: t.shape, tampon, bas: 8 + n + a, son: 8 + n + b };
  }
  return out;
}

const DIZI = { F32: [Float32Array, 4], F64: [Float64Array, 8], F16: [Uint16Array, 2], I8: [Int8Array, 1], U8: [Uint8Array, 1],
  I16: [Int16Array, 2], I32: [Int32Array, 4], I64: [BigInt64Array, 8] };
function gorunum(t) {
  const d = DIZI[t.dtype];
  if (!d) throw new Error(`Desteklenmeyen tensör türü: ${t.dtype}`);
  const [C, bayt] = d, n = (t.son - t.bas) / bayt;
  if (!Number.isInteger(n)) throw new Error('Tensör bayt uzunluğu türüyle uyuşmuyor.');
  return t.bas % bayt === 0 ? new C(t.tampon, t.bas, n) : new C(t.tampon.slice(t.bas, t.son));   // copy if unaligned
}
function f16dan(u) {
  const o = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) {
    const h = u[i], s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
    o[i] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
  }
  return o;
}

/**
 * Builds the matrix from the tensor dictionary. 'embeddings' (or else the first 2-D tensor) is required; 'weights' (per-token weight)
 * and 'mapping' (token id -> row) are optional (model2vec >= 0.6 vocabulary quantization).
 * An int8 matrix is kept as is (4 times less RAM); float16/float64 are converted to float32 at load.
 */
export function statikMatris(tensorler, m = {}) {
  const t = tensorler[m.tensor ?? 'embeddings'] ?? Object.values(tensorler).find((x) => x.shape?.length === 2);
  if (!t) throw new Error('Gömme matrisi bulunamadı ("embeddings" adlı 2 boyutlu tensör yok).');
  let veri = gorunum(t), tip = { F32: 'float32', I8: 'int8', F16: 'float16', F64: 'float64', U8: 'uint8' }[t.dtype] ?? t.dtype;
  if (t.dtype === 'F16') veri = f16dan(veri);
  else if (t.dtype === 'F64') veri = Float32Array.from(veri);
  else if (!['F32', 'I8', 'U8', 'I16'].includes(t.dtype)) throw new Error(`Gömme matrisi için desteklenmeyen tür: ${t.dtype}`);
  const boyut = t.shape[1];
  const satir = t.shape[0] || veri.length / boyut;
  if (!boyut || !Number.isInteger(satir) || satir * boyut !== veri.length) throw new Error(`Matris ölçüsü tutarsız: ${veri.length} öğe, boyut ${boyut}.`);
  const o = { veri, satir, boyut, tip, olcek: m.olcek ?? 1, agirlik: null, esleme: null };
  const w = tensorler.weights;
  if (w) { const g = gorunum(w); o.agirlik = w.dtype === 'F16' ? f16dan(g) : Float32Array.from(g, Number); }
  const e = tensorler.mapping;
  if (e) o.esleme = Int32Array.from(gorunum(e), Number);
  return o;
}

/**
 * Produces the embedding from the token ids of one text; writes into hedef[bas .. bas+boyut). Returns the number of tokens used.
 * Same order as model2vec: drop unknown tokens -> cut to the maximum length -> mean -> (optional) L2.
 * A zero vector if no token is left.
 */
export function statikGom(M, ids, bilinmeyen, azami, hedef, bas, normalize) {
  const { veri, boyut, satir, agirlik, esleme, olcek } = M;
  for (let h = 0; h < boyut; h++) hedef[bas + h] = 0;
  let n = 0;
  for (let i = 0; i < ids.length && n < azami; i++) {
    const id = ids[i];
    if (id === bilinmeyen) continue;
    const r = esleme ? esleme[id] : id;
    if (!(r >= 0 && r < satir)) continue;
    const w = agirlik ? agirlik[id] : 1, o = r * boyut;
    if (w === 1) for (let h = 0; h < boyut; h++) hedef[bas + h] += veri[o + h];
    else for (let h = 0; h < boyut; h++) hedef[bas + h] += veri[o + h] * w;
    n++;
  }
  if (!n) return 0;
  const k = olcek / n;
  let s = 0;
  for (let h = 0; h < boyut; h++) { const v = (hedef[bas + h] *= k); s += v * v; }
  if (normalize && s > 0) { s = Math.sqrt(s); for (let h = 0; h < boyut; h++) hedef[bas + h] /= s; }
  return n;
}
