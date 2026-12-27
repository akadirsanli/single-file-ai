// YZ Çekirdek: enc engine worker (single-file classic worker; build.mjs bundles it into an IIFE with esbuild).
// transformers.js + onnxruntime-web. Never goes to the network: model files are read from Blobs that arrive with 'baslat' / 'varlikEkle',
// and the ORT wasm is read from a Blob as well.
//
// Protocol (see docs): main -> worker {id, op, args};  worker -> main {id, ev:'ilerleme'|'parca'|'bitti'|'hata', veri}
// Operations: baslat, varlikEkle, yukle, bosalt, gom, gorselGom, calistir, simgele, durum, iptal
import { env, AutoTokenizer, AutoModel, AutoImageProcessor, RawImage, Tensor } from '@huggingface/transformers';
import * as ort from 'onnxruntime-web';
import { safetensorsOku, statikMatris, statikGom } from './statik.js';

const ORT_TURU = __ORT_FLAVOR__;                 // 'wasm' | 'webgpu' (injected by build.mjs)
const SURUM = __SURUM__;
const DEPO_ONEK = '/__yz_enc__/';                // fake "local model path"; never resolves to a real URL

// ---- 0. network lock: this worker does not need the network; every attempt must fail loudly ------------------
const engellenen = [];
const yasak = (ne) => (...a) => { engellenen.push(`${ne} ${String(a[0]?.url ?? a[0])}`); throw new TypeError(`yz-enc: ağ kapalı (${ne})`); };
self.fetch = async (...a) => yasak('fetch')(...a);
self.XMLHttpRequest = class { constructor() { yasak('XMLHttpRequest')(''); } };
self.WebSocket = class { constructor(u) { yasak('WebSocket')(u); } };
self.EventSource = class { constructor(u) { yasak('EventSource')(u); } };
if (self.importScripts) self.importScripts = (...a) => yasak('importScripts')(...a);

// ---- 1. store: key -> Blob; env.fetch is the only hook of transformers.js --------------------------------------
const varliklar = new Map();                     // 'm/<id>/config.json' -> Blob   (under the names that come from the main page)
const depo = new Map();                          // '<root>/config.json' -> Blob   (under the names transformers.js asks for)
const istekler = [];
function depoAnahtar(url) {
  const s = String(typeof Request !== 'undefined' && url instanceof Request ? url.url : url);
  const i = s.indexOf(DEPO_ONEK);
  return i >= 0 ? s.slice(i + DEPO_ONEK.length).replace(/\/{2,}/g, '/') : null;
}
function depoYanit(url) {
  const k = depoAnahtar(url);
  let b = k && depo.get(k);
  // tokenizer_config.json is optional: if it is missing but tokenizer.json exists, make up an empty configuration
  if (!b && k && k.endsWith('/tokenizer_config.json') && depo.has(k.replace(/tokenizer_config\.json$/, 'tokenizer.json'))) {
    b = new Blob(['{}']);
  }
  if (istekler.length < 500) istekler.push((b ? 'VAR ' : 'YOK ') + (k ?? String(url)));
  if (!b) return new Response(null, { status: 404, statusText: 'Gömülü depoda yok' });
  return new Response(b, { status: 200, headers: { 'content-length': String(b.size), 'content-type': 'application/octet-stream' } });
}
env.allowRemoteModels = false;                   // never build a huggingface.co address
env.allowLocalModels = true;                     // false by default in the browser!
env.localModelPath = DEPO_ONEK;
env.useBrowserCache = false;                     // the Cache API throws on file://
env.useFSCache = false;
env.useWasmCache = false;
env.fetch = async (url) => depoYanit(url);

// ---- 2. helpers -------------------------------------------------------------------------------------------
class YzHata extends Error { constructor(kod, mesaj, ayrinti) { super(mesaj); this.kod = kod; this.ayrinti = ayrinti; } }
const gonder = (m, aktar) => self.postMessage(m, aktar ?? []);
const kanal = new MessageChannel();
const bekleyenler = [];
kanal.port1.onmessage = () => bekleyenler.shift()?.();
/** Wait for one macrotask so that an 'iptal' message can be processed in between long jobs. */
const nefes = () => new Promise((r) => { bekleyenler.push(r); kanal.port2.postMessage(0); });

const iptaller = new Set();
const iptalMi = (id) => { if (iptaller.has(id)) throw new YzHata('IPTAL', 'İşlem iptal edildi.'); };

let ayar = {};
const roller = new Map();                        // name -> definition (manifest role)
const yuklu = new Map();                         // name -> {tur, gorev, ...}
const yukleniyor = new Map();
let kokSayac = 0;
let ortHazir = null;
let gpuBilgi;

const SONEK = { fp32: '', fp16: '_fp16', int8: '_int8', uint8: '_uint8', q8: '_quantized', q4: '_q4', q4f16: '_q4f16', bnb4: '_bnb4' };

function wasmBlob() {
  if (ayar.wasmAd && varliklar.has(ayar.wasmAd)) return varliklar.get(ayar.wasmAd);
  for (const [ad, b] of varliklar) if (ad.startsWith('rt/') && ad.endsWith('.wasm')) return b;
  for (const [ad, b] of varliklar) if (ad.endsWith('.wasm')) return b;
  return null;
}
async function ortKur() {
  if (ortHazir) return ortHazir;
  const b = wasmBlob();
  if (!b) throw new YzHata('WASM_YOK', 'ONNX çalışma zamanı (ort wasm) bu dosyada yok; "rt/enc/…wasm" varlığı gerekli.');
  ortHazir = (async () => {
    const ikili = await b.arrayBuffer();
    for (const w of [env.backends.onnx.wasm, ort.env.wasm]) {   // same object; write to both (guards against the shallow-copy trap)
      w.wasmPaths = undefined;                   // transformers.js puts jsdelivr addresses here
      w.wasmBinary = ikili;
      w.numThreads = 1;                          // file:// is not crossOriginIsolated -> no SharedArrayBuffer
      w.proxy = false;
    }
    return true;
  })();
  ortHazir.catch(() => { ortHazir = null; });
  return ortHazir;
}

async function gpuYokla() {
  if (gpuBilgi) return gpuBilgi;
  const b = { var: false, gercek: false, f16: false, neden: '' };
  if (ORT_TURU !== 'webgpu') b.neden = 'çekirdek yalnız-wasm ORT ile derlendi';
  else if (!('gpu' in navigator)) b.neden = 'navigator.gpu yok';
  else {
    try {
      const a = await navigator.gpu.requestAdapter();
      if (!a) b.neden = 'requestAdapter() boş döndü';
      else {
        const yedek = !!(a.info?.isFallbackAdapter ?? a.isFallbackAdapter);
        b.var = true; b.gercek = !yedek; b.f16 = a.features.has('shader-f16');
        b.satici = a.info?.vendor ?? ''; b.mimari = a.info?.architecture ?? '';
        if (yedek) b.neden = 'yalnız yazılımsal (yedek) WebGPU bağdaştırıcısı var';
      }
    } catch (e) { b.neden = 'requestAdapter() hata verdi: ' + e.message; }
  }
  return (gpuBilgi = b);
}
/** wasm is the default; webgpu only if (1) the manifest allows it and (2) there is a real (non-fallback) adapter. */
async function cihazSec(tanim) {
  const istek = tanim.cihaz ?? ayar.cihaz ?? 'wasm';
  if (istek !== 'webgpu' && istek !== 'oto') return { cihaz: 'wasm', neden: 'manifest wasm istiyor (varsayılan)' };
  const g = await gpuYokla();
  if (g.gercek) return { cihaz: 'webgpu', neden: 'gerçek WebGPU bağdaştırıcısı' };
  return { cihaz: 'wasm', neden: g.neden };
}

const dizin = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
function ortakDizin(yollar) {
  let ortak = dizin(yollar[0]).split('/').filter(Boolean);
  for (const y of yollar.slice(1)) {
    const d = dizin(y).split('/').filter(Boolean);
    let i = 0;
    while (i < ortak.length && i < d.length && ortak[i] === d[i]) i++;
    ortak = ortak.slice(0, i);
  }
  return ortak.length ? ortak.join('/') + '/' : '';
}
function tanimAl(rol) {
  const t = roller.get(rol);
  if (!t) {
    const ne = rol === 'embed' ? 'Metin gömme modeli' : rol === 'imgEmbed' ? 'Görüntü gömme modeli' : `"${rol}" modeli`;
    throw new YzHata('ROL_YOK', `${ne} bu dosyada yok (manifestte "${rol}" rolü tanımlı değil).`);
  }
  if (!Array.isArray(t.dosyalar) || !t.dosyalar.length) throw new YzHata('TANIM', `"${rol}" rolünde dosya listesi (dosyalar) boş.`);
  const eksik = t.dosyalar.filter((d) => !varliklar.has(d));
  if (eksik.length) throw new YzHata('VARLIK_YOK', `Model dosyası eksik: ${eksik.join(', ')} (gömülü değil ve depoda yok).`, { eksik });
  return t;
}

// ---- 3. model loading -------------------------------------------------------------------------------------
async function onnxYukle(rol, t) {
  await ortKur();
  const kok = `k${++kokSayac}_${rol.replace(/[^\w-]/g, '_')}`;
  const ortak = ortakDizin(t.dosyalar);
  const goreli = t.dosyalar.map((d) => d.slice(ortak.length));
  const onnxler = goreli.filter((g) => g.endsWith('.onnx'));
  if (!onnxler.length) throw new YzHata('TANIM', `"${rol}" rolünde .onnx dosyası yok.`);
  const sonekBul = (g) => Object.entries(SONEK).filter(([, s]) => s && g.endsWith(s + '.onnx')).sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  let secilen = t.model ? onnxler.find((g) => g === t.model || g.endsWith('/' + t.model)) : null;
  if (t.model && !secilen) throw new YzHata('TANIM', `"${rol}" rolünde istenen model dosyası yok: ${t.model}`);
  if (!secilen && t.dtype) secilen = onnxler.find((g) => (sonekBul(g) ?? 'fp32') === t.dtype);
  secilen ??= onnxler.find((g) => sonekBul(g) === 'q8') ?? onnxler[0];        // q8 is preferred on the CPU (spike finding: q4 is unusable)
  const dtype = t.dtype ?? sonekBul(secilen) ?? 'fp32';
  if (!(dtype in SONEK)) throw new YzHata('TANIM', `Bilinmeyen dtype: ${dtype}`);
  const hedef = `onnx/model${SONEK[dtype]}.onnx`;                              // the name transformers.js will ask for
  let disVeri = 0;
  const eklenen = [];
  const koy = (k, b) => { depo.set(`${kok}/${k}`, b); eklenen.push(`${kok}/${k}`); };
  goreli.forEach((g, i) => {
    const b = varliklar.get(t.dosyalar[i]);
    if (g === secilen) koy(hedef, b);
    else if (g.startsWith(secilen + '_data')) { koy(hedef + g.slice(secilen.length), b); disVeri++; }
    else if (!g.endsWith('.onnx') && !/\.onnx_data(_\d+)?$/.test(g)) koy(g, b);
  });
  const gorsel = (t.gorev ?? (rol === 'imgEmbed' || goreli.includes('preprocessor_config.json') ? 'gorsel' : 'metin')) === 'gorsel';
  const sec = await cihazSec(t);
  const secenek = (cihaz) => ({ device: cihaz, dtype, subfolder: 'onnx', model_file_name: 'model', local_files_only: true,
    ...(disVeri ? { use_external_data_format: disVeri } : {}), ...(t.oturum ? { session_options: t.oturum } : {}) });
  let model, cihaz = sec.cihaz, uyari;
  try {
    try { model = await AutoModel.from_pretrained(kok, secenek(cihaz)); }
    catch (e) {
      if (cihaz === 'wasm') throw e;
      uyari = `WebGPU ile yüklenemedi, CPU'ya (wasm) dönüldü: ${e.message}`;   // thanks to the chain patches the second attempt works
      cihaz = 'wasm';
      model = await AutoModel.from_pretrained(kok, secenek(cihaz));
    }
    const oturum = model.sessions?.model;
    const kayit = { tur: 'onnx', gorev: gorsel ? 'gorsel' : 'metin', model, oturum, cihaz, cihazNedeni: sec.neden, dtype, uyari,
      girdiler: oturum?.inputNames ?? [], ciktilar: oturum?.outputNames ?? [], tanim: t };
    if (gorsel) kayit.islemci = await AutoImageProcessor.from_pretrained(kok, { local_files_only: true });
    else {
      kayit.simgeleyici = await AutoTokenizer.from_pretrained(kok, { local_files_only: true });
      const m = kayit.simgeleyici.model_max_length;
      kayit.azami = Math.min(t.azamiUzunluk ?? 512, Number.isFinite(m) && m > 0 && m < 1e6 ? m : 512,
        model.config?.max_position_embeddings > 8 ? model.config.max_position_embeddings : Infinity);
    }
    return kayit;
  } catch (e) {
    try { await model?.dispose?.(); } catch {}
    throw e instanceof YzHata ? e : new YzHata('YUKLEME', `"${rol}" modeli yüklenemedi: ${e?.message ?? e}`);
  } finally {
    for (const k of eklenen) depo.delete(k);     // drop the Blob references (the session keeps its own copy)
  }
}

async function statikYukle(rol, t) {
  const kok = `k${++kokSayac}_${rol.replace(/[^\w-]/g, '_')}`;
  const bul = (f) => t.dosyalar.find(f);
  const simgeDosya = bul((d) => d.endsWith('/tokenizer.json') || d === 'tokenizer.json');
  if (!simgeDosya) throw new YzHata('TANIM', `"${rol}" statik modelinde tokenizer.json yok.`);
  const eklenen = [];
  const koy = (k, b) => { depo.set(`${kok}/${k}`, b); eklenen.push(`${kok}/${k}`); };
  koy('tokenizer.json', varliklar.get(simgeDosya));
  const sc = bul((d) => d.endsWith('tokenizer_config.json'));
  if (sc) koy('tokenizer_config.json', varliklar.get(sc));
  try {
    const simgeleyici = await AutoTokenizer.from_pretrained(kok, { local_files_only: true });
    let yapi = {};
    const cfg = bul((d) => d.endsWith('/config.json') || d === 'config.json');
    if (cfg) { try { yapi = JSON.parse(await varliklar.get(cfg).text()); } catch {} }
    const m = t.matris ?? {};
    const md = m.dosya ? bul((d) => d === m.dosya || d.endsWith('/' + m.dosya))
      : bul((d) => d.endsWith('.safetensors')) ?? bul((d) => /\.(bin|raw|f32|i8)$/.test(d));
    if (!md) throw new YzHata('TANIM', `"${rol}" statik modelinde gömme matrisi (.safetensors ya da ham .bin) yok.`);
    const tampon = await varliklar.get(md).arrayBuffer();
    let matris;
    if (md.endsWith('.safetensors')) matris = statikMatris(safetensorsOku(tampon), m);
    else {
      const boyut = m.boyut ?? t.boyut ?? yapi.hidden_dim;
      if (!boyut) throw new YzHata('TANIM', `"${rol}": ham matris için boyut (manifest "boyut") gerekli.`);
      matris = statikMatris({ embeddings: { dtype: { float32: 'F32', int8: 'I8', float16: 'F16' }[m.tip ?? 'float32'] ?? m.tip,
        shape: [m.satir ?? 0, boyut], tampon, bas: m.bas ?? 0, son: tampon.byteLength } }, m);
    }
    return { tur: 'statik', gorev: 'metin', simgeleyici, matris, cihaz: 'js', dtype: matris.tip,
      normalize: t.normalize ?? yapi.normalize ?? true, azami: t.azamiUzunluk ?? 512, tanim: t };
  } catch (e) {
    throw e instanceof YzHata ? e : new YzHata('YUKLEME', `"${rol}" statik modeli yüklenemedi: ${e?.message ?? e}`);
  } finally { for (const k of eklenen) depo.delete(k); }
}

async function hamYukle(rol, t) {
  await ortKur();
  const d = t.model ? t.dosyalar.find((x) => x === t.model || x.endsWith('/' + t.model)) : t.dosyalar.find((x) => x.endsWith('.onnx'));
  if (!d) throw new YzHata('TANIM', `"${rol}" rolünde .onnx dosyası yok.`);
  const sec = await cihazSec(t);
  const ac = async (cihaz) => ort.InferenceSession.create(new Uint8Array(await varliklar.get(d).arrayBuffer()),
    { executionProviders: [cihaz], ...(t.oturum ?? {}) });
  let oturum, cihaz = sec.cihaz, uyari;
  try { oturum = await ac(cihaz); }
  catch (e) {
    if (cihaz === 'wasm') throw new YzHata('YUKLEME', `"${rol}" grafiği açılamadı: ${e?.message ?? e}`);
    uyari = `WebGPU ile açılamadı, wasm'a dönüldü: ${e.message}`; cihaz = 'wasm'; oturum = await ac(cihaz);
  }
  return { tur: 'ham', gorev: 'ham', oturum, cihaz, cihazNedeni: sec.neden, uyari, girdiler: oturum.inputNames, ciktilar: oturum.outputNames, tanim: t };
}

async function modelAl(rol) {
  if (yuklu.has(rol)) return yuklu.get(rol);
  if (yukleniyor.has(rol)) return yukleniyor.get(rol);
  const t = tanimAl(rol);
  const t0 = performance.now();
  const tur = t.tur ?? 'onnx';
  const p = (tur === 'statik' ? statikYukle(rol, t) : tur === 'ham' ? hamYukle(rol, t) : tur === 'onnx' ? onnxYukle(rol, t)
    : Promise.reject(new YzHata('TANIM', `Bilinmeyen model türü: ${tur}`)))
    .then((k) => { k.yuklemeMs = performance.now() - t0; yuklu.set(rol, k); return k; })
    .finally(() => yukleniyor.delete(rol));
  yukleniyor.set(rol, p);
  return p;
}
const ozet = (rol, k) => ({ rol, id: k.tanim.id, tur: k.tur, gorev: k.gorev, cihaz: k.cihaz, cihazNedeni: k.cihazNedeni, dtype: k.dtype,
  boyut: k.boyut ?? k.matris?.boyut ?? k.tanim.boyut ?? null, azamiUzunluk: k.azami, girdiler: k.girdiler, ciktilar: k.ciktilar,
  uyari: k.uyari, yuklemeMs: Math.round(k.yuklemeMs) });

// ---- 4. pooling -------------------------------------------------------------------------------------------
function f32(t) {
  const d = t.data;
  if (d instanceof Float32Array) return d;
  if (t.type === 'float16' && d instanceof Uint16Array) {      // browser without Float16Array
    const o = new Float32Array(d.length);
    for (let i = 0; i < d.length; i++) {
      const h = d[i], s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
      o[i] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
    }
    return o;
  }
  return Float32Array.from(d, Number);
}
function l2(v, bas, n) {
  let s = 0;
  for (let i = 0; i < n; i++) s += v[bas + i] * v[bas + i];
  s = Math.sqrt(s);
  if (s > 0) for (let i = 0; i < n; i++) v[bas + i] /= s;
}
function ciktiSec(cikti, istenen, tercih) {
  if (istenen) {
    if (!cikti[istenen]) throw new YzHata('CIKTI', `Modelde "${istenen}" adlı çıktı yok (var olanlar: ${Object.keys(cikti).join(', ')}).`);
    return cikti[istenen];
  }
  for (const ad of tercih) if (cikti[ad]) return cikti[ad];
  const hepsi = Object.values(cikti).filter((x) => x?.dims);
  return hepsi.find((x) => x.dims.length === 3) ?? hepsi[0];
}
/** [B,T,H] (+mask) -> hedef[row] ; 'mean' | 'cls' | 'yama' (mean excluding CLS) | 'son' (last real token) */
function havuzla(t, havuz, maske, hedef, hedefBas, normalize) {
  const d = f32(t);
  const dims = t.dims.map(Number);
  let B = dims[0], T, H;
  if (dims.length === 2) { T = 1; H = dims[1]; }
  else if (dims.length === 3) { T = dims[1]; H = dims[2]; }
  else if (dims.length === 4) {                                  // [B,C,h,w] feature map -> spatial mean
    const C = dims[1], hw = dims[2] * dims[3];
    for (let b = 0; b < B; b++) {
      for (let c = 0; c < C; c++) {
        let s = 0; const o = (b * C + c) * hw;
        for (let i = 0; i < hw; i++) s += d[o + i];
        hedef[hedefBas + b * C + c] = s / hw;
      }
      if (normalize) l2(hedef, hedefBas + b * C, C);
    }
    return C;
  } else throw new YzHata('CIKTI', `Beklenmeyen çıktı biçimi: [${dims}]`);
  for (let b = 0; b < B; b++) {
    const o = hedefBas + b * H, kay = b * T * H;
    if (T === 1 || havuz === 'cls') for (let h = 0; h < H; h++) hedef[o + h] = d[kay + h];
    else if (havuz === 'son') {
      let son = T - 1;
      if (maske) { son = 0; for (let j = 0; j < T; j++) if (maske[b * T + j]) son = j; }
      for (let h = 0; h < H; h++) hedef[o + h] = d[kay + son * H + h];
    } else {                                                     // mean | yama
      let n = 0;
      for (let h = 0; h < H; h++) hedef[o + h] = 0;
      for (let j = havuz === 'yama' ? 1 : 0; j < T; j++) {
        if (maske && !maske[b * T + j]) continue;
        const p = kay + j * H; n++;
        for (let h = 0; h < H; h++) hedef[o + h] += d[p + h];
      }
      if (n) for (let h = 0; h < H; h++) hedef[o + h] /= n;
    }
    if (normalize) l2(hedef, o, H);
  }
  return H;
}
function boyutDenetle(k, H) {
  const b = k.tanim.boyut;
  if (b && b !== H && !k.tanim.kes) throw new YzHata('BOYUT', `Manifestteki boyut (${b}) modelin çıktısıyla (${H}) uyuşmuyor.`);
  k.boyut = H;
}
/** Matryoshka truncation: tanim.kes = N -> first N components, L2 again. */
function kes(veri, n, H, K, normalize) {
  if (!K || K >= H) return { veri, H };
  const o = new Float32Array(n * K);
  for (let i = 0; i < n; i++) { o.set(veri.subarray(i * H, i * H + K), i * K); if (normalize) l2(o, i * K, K); }
  return { veri: o, H: K };
}

/* Trim the text before it is handed to the tokenizer: the model reads at most `azami` tokens anyway; a single cell of ~100 thousand
 * characters caused a stack overflow in the tokenizer ("Maximum call stack size exceeded"). Because a token consumes at least one
 * character, azami × 24 characters (at least 4096) does not change the first `azami` tokens (except for very long whitespace runs). */
const metinKirp = (m, azami) => { const s = String(m ?? ''), sinir = Math.max(4096, azami * 24); return s.length > sinir ? s.slice(0, sinir) : s; };

// ---- 5. operations ----------------------------------------------------------------------------------------
async function metinGom({ metinler, tur = null, rol = 'embed', secenek = {} }, id) {
  if (!Array.isArray(metinler)) throw new YzHata('GIRDI', 'gom: "metinler" bir dizi olmalı.');
  const k = await modelAl(rol);
  if (k.gorev !== 'metin') throw new YzHata('GIRDI', `"${rol}" bir metin gömme modeli değil.`);
  const t = k.tanim, t0 = performance.now();
  const onek = secenek.onek ?? (tur ? t.onek?.[tur] : null) ?? '';
  const azami = Math.max(1, Math.min(secenek.azamiUzunluk ?? k.azami, k.azami));
  const normalize = secenek.normalize ?? (k.tur === 'statik' ? k.normalize : t.normalize ?? true);
  const n = metinler.length;
  if (k.tur === 'statik') {
    const H = k.matris.boyut, veri = new Float32Array(n * H);
    let simge = 0;
    const bilinmeyen = k.simgeleyici.unk_token_id ?? k.simgeleyici._tokenizer?.model?.unk_token_id ?? null;
    for (let i = 0; i < n; i++) {
      const ids = k.simgeleyici.encode(onek + metinKirp(metinler[i], azami), { add_special_tokens: false });
      simge += statikGom(k.matris, ids, bilinmeyen, azami, veri, i * H, normalize);
      if ((i & 1023) === 1023) { gonder({ id, ev: 'ilerleme', veri: { biten: i + 1, toplam: n } }); await nefes(); iptalMi(id); }
    }
    boyutDenetle(k, H);
    const s = kes(veri, n, H, t.kes, normalize);
    return [{ veri: s.veri, boyut: s.H, n, simge, ms: performance.now() - t0 }, [s.veri.buffer]];
  }
  // onnx: tokenize one by one (no padding) -> sort by length -> batch -> padding + mask -> pool
  const havuz = secenek.havuzlama ?? t.havuzlama ?? 'mean';
  const kod = new Array(n);
  let simge = 0;
  for (let i = 0; i < n; i++) {
    let ids = k.simgeleyici.encode(onek + metinKirp(metinler[i], azami));
    if (ids.length > azami) { const son = ids[ids.length - 1]; ids = ids.slice(0, azami); if (t.sonSimgeKoru !== false) ids[azami - 1] = son; }
    kod[i] = ids; simge += ids.length;
  }
  const sira = Array.from({ length: n }, (_, i) => i).sort((a, b) => kod[a].length - kod[b].length);
  const yigin = Math.max(1, secenek.yigin ?? t.yigin ?? ayar.yigin ?? 16);
  const butce = secenek.simgeButcesi ?? t.simgeButcesi ?? 512;   // upper bound on batch × length (attention matrix memory)
  const dolgu = BigInt(k.simgeleyici.pad_token_id ?? k.model.config?.pad_token_id ?? 0);
  let veri = null, H = 0, biten = 0;
  while (biten < n) {
    iptalMi(id);
    let B = Math.min(yigin, n - biten);
    while (B > 1 && B * kod[sira[biten + B - 1]].length > butce) B--;
    const L = kod[sira[biten + B - 1]].length;
    const idv = new BigInt64Array(B * L).fill(dolgu), mv = new BigInt64Array(B * L), maske = new Uint8Array(B * L);
    for (let b = 0; b < B; b++) {
      const ids = kod[sira[biten + b]];
      for (let j = 0; j < ids.length; j++) { idv[b * L + j] = BigInt(ids[j]); mv[b * L + j] = 1n; maske[b * L + j] = 1; }
    }
    const cikti = await k.model({ input_ids: new Tensor('int64', idv, [B, L]), attention_mask: new Tensor('int64', mv, [B, L]) });
    const hazir = havuz === 'hazir';
    const ct = ciktiSec(cikti, secenek.cikti ?? t.cikti, hazir ? ['sentence_embedding', 'pooler_output', 'text_embeds']
      : ['last_hidden_state', 'token_embeddings', 'sentence_embedding']);
    const gec = new Float32Array(B * Number(ct.dims[ct.dims.length - 1]));
    const h = havuzla(ct, havuz, maske, gec, 0, normalize);
    if (!veri) { H = h; boyutDenetle(k, H); veri = new Float32Array(n * H); }
    for (let b = 0; b < B; b++) veri.set(gec.subarray(b * H, (b + 1) * H), sira[biten + b] * H);
    for (const x of Object.values(cikti)) x?.dispose?.();
    biten += B;
    gonder({ id, ev: 'ilerleme', veri: { biten, toplam: n } });
    await nefes();
  }
  veri ??= new Float32Array(0);
  const s = kes(veri, n, H || (k.boyut ?? 0), t.kes, normalize);
  return [{ veri: s.veri, boyut: s.H, n, simge, ms: performance.now() - t0 }, [s.veri.buffer]];
}

async function gorselOku(g) {
  if (typeof Blob !== 'undefined' && g instanceof Blob) {
    try { return await RawImage.fromBlob(g); }
    catch (e) { throw new YzHata('GORSEL', `Görsel çözülemedi (${g.type || 'tür bilinmiyor'}): dosya bozuk ya da desteklenmeyen biçimde. PNG, JPEG, WebP ya da BMP verin.`, String(e?.message ?? e)); }
  }
  if (typeof ImageBitmap !== 'undefined' && g instanceof ImageBitmap) {
    const c = new OffscreenCanvas(g.width, g.height), x = c.getContext('2d');
    x.drawImage(g, 0, 0);
    return new RawImage(x.getImageData(0, 0, g.width, g.height).data, g.width, g.height, 4);
  }
  if (typeof ImageData !== 'undefined' && g instanceof ImageData) return new RawImage(g.data, g.width, g.height, 4);
  if (g && g.veri && g.en && g.boy) return new RawImage(g.veri, g.en, g.boy, g.kanal ?? Math.round(g.veri.length / (g.en * g.boy)));
  throw new YzHata('GIRDI', 'gorselGom: görsel Blob, ImageBitmap, ImageData ya da {veri,en,boy,kanal} olmalı.');
}
async function gorselGom({ gorseller, rol = 'imgEmbed', secenek = {} }, id) {
  if (!Array.isArray(gorseller)) throw new YzHata('GIRDI', 'gorselGom: "gorseller" bir dizi olmalı.');
  const k = await modelAl(rol);
  if (k.gorev !== 'gorsel') throw new YzHata('GIRDI', `"${rol}" bir görüntü gömme modeli değil.`);
  const t = k.tanim, t0 = performance.now(), n = gorseller.length;
  const havuz = secenek.havuzlama ?? t.havuzlama ?? 'cls';
  const normalize = secenek.normalize ?? t.normalize ?? true;
  const yigin = Math.max(1, secenek.yigin ?? t.yigin ?? 4);
  let veri = null, H = 0;
  const olculer = [];
  for (let bas = 0; bas < n; bas += yigin) {
    iptalMi(id);
    const resimler = [];
    for (const g of gorseller.slice(bas, bas + yigin)) { const r = await gorselOku(g); olculer.push([r.width, r.height]); resimler.push(r.rgb()); }
    const girdi = await k.islemci(resimler);
    const cikti = await k.model({ pixel_values: girdi.pixel_values });
    const hazir = havuz === 'hazir';
    const ct = ciktiSec(cikti, secenek.cikti ?? t.cikti, hazir ? ['pooler_output', 'image_embeds', 'sentence_embedding']
      : ['last_hidden_state', 'image_embeds', 'pooler_output']);
    const B = resimler.length;
    const gec = new Float32Array(B * Number(ct.dims.length === 4 ? ct.dims[1] : ct.dims[ct.dims.length - 1]));
    const h = havuzla(ct, havuz, null, gec, 0, normalize);
    if (!veri) { H = h; boyutDenetle(k, H); veri = new Float32Array(n * H); k.pikselBoyut = girdi.pixel_values.dims.map(Number); }
    veri.set(gec.subarray(0, B * H), bas * H);
    for (const x of Object.values(cikti)) x?.dispose?.();
    gonder({ id, ev: 'ilerleme', veri: { biten: Math.min(n, bas + yigin), toplam: n } });
    await nefes();
  }
  for (const g of gorseller) if (typeof ImageBitmap !== 'undefined' && g instanceof ImageBitmap) g.close();
  veri ??= new Float32Array(0);
  const s = kes(veri, n, H, t.kes, normalize);
  return [{ veri: s.veri, boyut: s.H, n, olculer, piksel: k.pikselBoyut, ms: performance.now() - t0 }, [s.veri.buffer]];
}

const TIPLER = { float32: Float32Array, float64: Float64Array, int32: Int32Array, int64: BigInt64Array, uint8: Uint8Array,
  int8: Int8Array, uint16: Uint16Array, int16: Int16Array, uint32: Uint32Array, uint64: BigUint64Array, bool: Uint8Array,
  float16: typeof Float16Array !== 'undefined' ? Float16Array : Uint16Array };
function tensorYap(ad, g) {
  if (!g || g.veri == null) throw new YzHata('GIRDI', `calistir: "${ad}" girdisi {veri, boyut, tip} olmalı.`);
  const tip = g.tip ?? (g.veri instanceof BigInt64Array ? 'int64' : g.veri instanceof Int32Array ? 'int32' : g.veri instanceof Uint8Array ? 'uint8' : 'float32');
  const C = TIPLER[tip];
  if (!C) throw new YzHata('GIRDI', `calistir: desteklenmeyen tip "${tip}".`);
  let v = g.veri;
  if (!(v instanceof C)) v = tip === 'int64' || tip === 'uint64' ? C.from(Array.from(v, (x) => BigInt(x))) : C.from(v);
  const boyut = g.boyut ?? [v.length];
  const beklenen = boyut.reduce((a, b) => a * b, 1);
  if (beklenen !== v.length) throw new YzHata('GIRDI', `calistir: "${ad}" için boyut [${boyut}] ${beklenen} öğe ister, ${v.length} verildi.`);
  return new ort.Tensor(tip, v, boyut);
}
async function calistir({ model: rol, girdiler, ciktilar }) {
  if (!rol) throw new YzHata('GIRDI', 'calistir: "model" (rol adı) gerekli.');
  const k = await modelAl(rol);
  if (!k.oturum) throw new YzHata('GIRDI', `"${rol}" bir ONNX grafiği değil (tür: ${k.tur}).`);
  const t0 = performance.now();
  const eksik = k.girdiler.filter((a) => !(a in (girdiler ?? {})));
  if (eksik.length) throw new YzHata('GIRDI', `calistir: eksik girdi: ${eksik.join(', ')} (beklenen: ${k.girdiler.join(', ')}).`);
  const besle = {};
  for (const ad of k.girdiler) besle[ad] = tensorYap(ad, girdiler[ad]);
  let sonuc;
  try { sonuc = await k.oturum.run(besle, ciktilar?.length ? ciktilar : undefined); }
  catch (e) { throw new YzHata('CALISTIR', `Grafik çalıştırılamadı: ${e?.message ?? e}`); }
  const cikti = {}, aktar = [];
  for (const [ad, ten] of Object.entries(sonuc)) {
    const ham = ten.location && ten.location !== 'cpu' ? await ten.getData() : ten.data;
    const veri = Array.isArray(ham) ? ham : ham.slice();        // copy off the wasm heap
    cikti[ad] = { veri, boyut: ten.dims.map(Number), tip: ten.type };
    if (veri.buffer) aktar.push(veri.buffer);
    ten.dispose?.();
  }
  return [{ ciktilar: cikti, ms: performance.now() - t0 }, aktar];
}

const isler = {
  async baslat({ varliklar: v = {}, ayar: a = {} } = {}) {
    for (const [ad, b] of Object.entries(v)) varliklar.set(ad, b);
    ayar = { ...ayar, ...a };
    // ayar.roller may be ALL roles of the manifest (the kernel sends it that way): take only the ones that belong to enc
    for (const [ad, t] of Object.entries(a.roller ?? {})) {
      if (t && Array.isArray(t.dosyalar) && (ad === 'embed' || ad === 'imgEmbed' || ['onnx', 'statik', 'ham'].includes(t.tur))) roller.set(ad, t);
    }
    return { motor: 'enc', surum: SURUM, tjs: env.version, ort: env.backends.onnx.versions?.web ?? null, ortTuru: ORT_TURU,
      wasm: !!wasmBlob(), crossOriginIsolated: self.crossOriginIsolated, cekirdek: navigator.hardwareConcurrency,
      gpu: (a.cihaz === 'oto' || a.cihaz === 'webgpu' || Object.values(a.roller ?? {}).some((t) => t?.cihaz === 'oto' || t?.cihaz === 'webgpu'))
        ? await gpuYokla() : null,
      roller: [...roller.keys()], varlikSayisi: varliklar.size };
  },
  async varlikEkle({ varliklar: v = {}, roller: r = {} } = {}) {
    for (const [ad, b] of Object.entries(v)) varliklar.set(ad, b);
    for (const [ad, t] of Object.entries(r)) { if (t) roller.set(ad, t); else roller.delete(ad); }
    return { varlikSayisi: varliklar.size, roller: [...roller.keys()] };
  },
  async yukle({ rol, tanim, varliklar: v } = {}) {
    if (v) for (const [ad, b] of Object.entries(v)) varliklar.set(ad, b);
    if (tanim) { if (yuklu.has(rol)) await isler.bosalt({ rol }); roller.set(rol, tanim); }
    return ozet(rol, await modelAl(rol));
  },
  async bosalt({ rol } = {}) {
    const k = yuklu.get(rol);
    if (!k) return { bosaltildi: false };
    yuklu.delete(rol);
    try { await (k.model?.dispose?.() ?? k.oturum?.release?.()); } catch {}
    return { bosaltildi: true };
  },
  gom: metinGom,
  gorselGom,
  calistir,
  async simgele({ metinler, rol = 'embed', tur = null, ozel = true }) {
    const k = await modelAl(rol);
    if (!k.simgeleyici) throw new YzHata('GIRDI', `"${rol}" modelinin simgeleyicisi yok.`);
    const onek = (tur ? k.tanim.onek?.[tur] : null) ?? '';
    return { ids: metinler.map((m) => Array.from(k.simgeleyici.encode(onek + m, { add_special_tokens: k.tur === 'statik' ? false : ozel }))) };
  },
  async durum() {
    return { motor: 'enc', surum: SURUM, ortTuru: ORT_TURU, wasm: !!wasmBlob(), gpu: gpuBilgi ?? null,
      roller: [...roller.keys()], yuklu: [...yuklu].map(([r, k]) => ozet(r, k)),
      bellek: self.performance?.memory ? { jsYigin: performance.memory.usedJSHeapSize } : null,
      ag: { engellenen: engellenen.slice(), istekler: istekler.slice() } };
  },
};

// ---- 6. message loop: jobs run in order; 'iptal' does not wait in the queue -----------------------------------
let kuyruk = Promise.resolve();
self.onmessage = ({ data }) => {
  const { id, op, args } = data ?? {};
  if (op === 'iptal') {
    if (iptaller.size > 4096) iptaller.clear();
    if (args?.hedefId != null) iptaller.add(args.hedefId);
    gonder({ id, ev: 'bitti', veri: { iptal: true, hedefId: args?.hedefId } });
    return;
  }
  kuyruk = kuyruk.then(async () => {
    try {
      if (!isler[op]) throw new YzHata('OP', `Bilinmeyen işlem: ${op}`);
      iptalMi(id);
      let r = await isler[op](args ?? {}, id), aktar;
      if (Array.isArray(r) && r.length === 2 && Array.isArray(r[1])) [r, aktar] = r;
      gonder({ id, ev: 'bitti', veri: r }, aktar);
    } catch (e) {
      const ham = String(e?.message ?? e);      // the English text of an error without a code (library / browser) goes into the details, the user gets a Turkish message
      const mesaj = e?.kod ? ham : e instanceof RangeError ? 'Gömme motoru bu girdiyi işleyemedi (girdi çok uzun ya da bellek yetmedi).'
        : 'Gömme motorunda beklenmeyen hata (' + op + ').';
      gonder({ id, ev: 'hata', veri: { kod: e?.kod ?? 'ENC_HATA', mesaj, ayrinti: e?.ayrinti ?? (e?.kod ? null : ham),
        yigin: e?.kod ? undefined : String(e?.stack ?? '').slice(0, 2000) } });
    } finally { iptaller.delete(id); }
  });
};
gonder({ id: null, ev: 'ilerleme', veri: { asama: 'worker-hazir' } });
