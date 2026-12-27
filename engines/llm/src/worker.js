// YZ Çekirdek: LLM engine worker (classic Blob worker, bundled as a single IIFE: dist/worker.js)
// Protocol (see docs): main → worker {id, op, args}; worker → main {id, ev:'ilerleme'|'parca'|'bitti'|'hata', veri}
// Operations: baslat · sohbet · tamamla · gom · tokenle · olc · durum · bosalt · iptal
//
// NO network: the wasm and the GGUFs arrive as Blobs with 'baslat'. wllama opens its own (inner) worker from a blob: URL;
// module workers cannot be started on file://, so the Worker wrapper below turns it into a classic worker.
import { Wllama } from '@wllama/wllama';
import { ggufOku, ggufRol, ggufOzet, mmprojSinirla } from './gguf.js';
import { jsonOnar, eksikleriDoldur } from './json.js';

const SURUM = '1.0.0';

// ---------------------------------------------------------------- module worker → classic worker (finding from the wllama spike)
{
  const Yerel = self.Worker;
  if (Yerel) {
    self.Worker = class extends Yerel {
      constructor(url, secenek) {
        if (String(url).startsWith('blob:') && secenek && secenek.type === 'module') secenek = { ...secenek, type: 'classic' };
        super(url, secenek);
      }
    };
  }
}

// ---------------------------------------------------------------- error type
class YzHata extends Error {
  constructor(kod, mesaj, ayrinti) {
    super(mesaj);
    this.kod = kod;
    this.ayrinti = ayrinti;
  }
}
const IPTAL = () => new YzHata('IPTAL', 'İşlem iptal edildi.');
function hataVerisi(e) {
  if (e instanceof YzHata) return { kod: e.kod, mesaj: e.message, ayrinti: e.ayrinti, ...(e.kod === 'IPTAL' ? { ad: 'AbortError' } : {}) };
  const ham = String((e && e.message) || e);
  if (e && e.name === 'AbortError') return { kod: 'IPTAL', ad: 'AbortError', mesaj: 'İşlem iptal edildi.' };
  if (/out of memory|OOM|Cannot enlarge memory|memory access out of bounds|ABORT/i.test(ham))
    return { kod: 'LLM_BELLEK', mesaj: 'Dil modeli çalışırken bellek yetmedi ya da çalışma zamanı çöktü. Daha küçük bağlam (n_ctx) ya da daha küçük model deneyin.', ayrinti: ham };
  if (/context|exceed/i.test(ham) && /size|ctx|token/i.test(ham))
    return { kod: 'LLM_BAGLAM', mesaj: 'İstem, modelin bağlam penceresine sığmıyor.', ayrinti: ham };
  if (/unordered_map::at/.test(ham))   // models whose vocabulary has no byte fallback (toy / character-level models) fail like this on a character they do not know
    return { kod: 'LLM_SOZLUK', mesaj: 'Bu dil modelinin sözlüğü iletideki bazı karakterleri tanımıyor (ör. “…”, “—”, emoji). İletiyi sade harflerle yeniden yazın ya da daha geniş sözlüklü bir model kullanın.', ayrinti: ham };
  return { kod: 'LLM_HATA', mesaj: 'Dil modeli motorunda hata: ' + ham, ayrinti: e && e.stack ? String(e.stack) : undefined };
}

// ---------------------------------------------------------------- state
const D = {
  wllama: null,
  bilgi: null, // model part of the durum() output
  ayar: null,
  url: [], // blob URLs to revoke
  yuva: { anahtar: null, n: 0 }, // which conversation kind's cache currently lives in slot 0
  anlik: new Map(), // key → {veri:Uint8Array, n}  (slot snapshots, LRU)
  kaydetme: new Set(), // keys whose snapshot exceeds the limit
  kesim: new Map(), // key → {iz, ek}  where the old turns were dropped (so that the cached prefix stays stable)
  olcek: { taban: 4, ileti: 6 }, // token overhead of the template (measured after load)
  sonHiz: null,
};
const isler = new Map(); // id → AbortController
let sira = Promise.resolve();

function yolla(id, ev, veri, aktar) {
  self.postMessage({ id, ev, veri }, aktar || []);
}

/** Serialises model jobs into a single queue (one slot, one thread). A job cancelled while queued never starts. */
function siraya(id, fn) {
  const ctrl = new AbortController();
  isler.set(id, ctrl);
  const p = sira.then(async () => {
    if (ctrl.signal.aborted) throw IPTAL();
    return fn(ctrl.signal);
  });
  sira = p.catch(() => {});
  return p.finally(() => isler.delete(id));
}

// ---------------------------------------------------------------- loading
const UYUMLU_RE = /compat[^/]*\.wasm$/i;
const WASM_RE = /\.wasm$/i;

function ortam() {
  let gevsekSimd = false;
  try {
    gevsekSimd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 0, 253, 15, 65, 0, 253, 15, 253, 128, 2, 11]));
  } catch (e) { /* none */ }
  return {
    jspi: !!WebAssembly.Suspending,
    gevsekSimd,
    webgpu: !!(self.navigator && self.navigator.gpu),
    capraz: !!self.crossOriginIsolated,
    cekirdek: (self.navigator && self.navigator.hardwareConcurrency) || 1,
  };
}

function listele(x) {
  if (x == null || x === false || x === '') return [];
  return Array.isArray(x) ? x : [x];
}

async function baslat(args, id) {
  const varliklar = (args && args.varliklar) || {};
  // ayar = manifest.roller.llm (+ extra options). If the kernel default {roller, surum} arrives, the llm role is taken from inside it.
  let hamAyar = (args && args.ayar) || {};
  if (hamAyar.roller && hamAyar.roller.llm && !hamAyar.dosya && !hamAyar.dosyalar && !hamAyar.model) hamAyar = { ...hamAyar.roller.llm, ...(hamAyar.llm || {}) };
  const ayar = { ...hamAyar };
  if (D.wllama) await bosalt();
  const t0 = performance.now();
  const ilerle = (asama, oran, ileti) => yolla(id, 'ilerleme', { asama, oran, ileti });
  ilerle('hazirlik', 0.02, 'Dil modeli hazırlanıyor…');

  // --- test option: hide JSPI (to exercise the compat wasm path)
  if (ayar.jspiGizle) {
    try { delete WebAssembly.Suspending; } catch (e) { /* ignore */ }
    if (WebAssembly.Suspending) try { WebAssembly.Suspending = undefined; } catch (e) { /* ignore */ }
  }
  const ort = ortam();

  // --- runtime (wasm) selection
  const adlar = Object.keys(varliklar);
  const anaAd = adlar.find((a) => WASM_RE.test(a) && !UYUMLU_RE.test(a));
  const uyumluAd = adlar.find((a) => UYUMLU_RE.test(a));
  const uyumluGerek = !ort.jspi || !ort.gevsekSimd;
  let uyumlu = false;
  if (uyumluGerek && uyumluAd) uyumlu = true;
  else if (!ort.gevsekSimd)
    throw new YzHata('LLM_TARAYICI', 'Bu tarayıcı dil modelini çalıştıramıyor (WebAssembly "relaxed SIMD" yok ve uyumluluk çalışma zamanı gömülü değil). Chrome ya da Edge\'in güncel sürümünü kullanın.');
  if (!anaAd && !uyumlu)
    throw new YzHata('LLM_CALISMA_ZAMANI_YOK', 'Dil modeli çalışma zamanı (wllama.wasm) bu dosyaya gömülü değil.');
  const wasmBlob = (ad) => new Blob([varliklar[ad]], { type: 'application/wasm' });
  const wasmUrl = URL.createObjectURL(wasmBlob(anaAd || uyumluAd));
  D.url.push(wasmUrl);
  let uyumluUrl = null;
  if (uyumlu) { uyumluUrl = URL.createObjectURL(wasmBlob(uyumluAd)); D.url.push(uyumluUrl); }

  // --- model files: the named ones if given, otherwise everything with a .gguf extension (the role is read from the header)
  const istenen = [...new Set([...listele(ayar.dosyalar), ...listele(ayar.dosya), ...listele(ayar.model)])];   // split GGUF: dosyalar=[…], dosya=first shard (a repeated name counts once)
  const mmprojAd = typeof ayar.mmproj === 'string' ? ayar.mmproj : null;
  const loraGirdi = listele(ayar.lora).map((l) => (typeof l === 'string' ? { dosya: l, olcek: 1 } : { dosya: l.dosya, olcek: l.olcek ?? 1 }));
  const blobAl = (ad, ne) => {
    const b = varliklar[ad];
    if (!b) throw new YzHata('LLM_VARLIK_YOK', `${ne} bulunamadı: "${ad}". Bu dosya bu HTML'e gömülü değil ve model deposunda da yok.`);
    return b;
  };
  let modelBloblari = [], mmprojBlob = null, loralar = [];
  if (istenen.length) {
    modelBloblari = istenen.map((a) => blobAl(a, 'Dil modeli dosyası'));
    if (mmprojAd) mmprojBlob = blobAl(mmprojAd, 'Görsel projeksiyon dosyası (mmproj)');
    loralar = loraGirdi.map((l) => ({ blob: blobAl(l.dosya, 'LoRA adaptör dosyası'), olcek: l.olcek, ad: l.dosya }));
  } else {
    for (const ad of adlar) {
      if (WASM_RE.test(ad) || !/\.gguf$/i.test(ad)) continue;
      let rol = 'model';
      try { rol = ggufRol(await ggufOku(varliklar[ad])); } catch (e) { /* llama.cpp reports it */ }
      if (rol === 'mmproj') mmprojBlob = varliklar[ad];
      else if (rol === 'lora') loralar.push({ blob: varliklar[ad], olcek: 1, ad });
      else modelBloblari.push(varliklar[ad]);
    }
  }
  if (!modelBloblari.length)
    throw new YzHata('LLM_MODEL_YOK', 'Dil modeli (GGUF) bu dosyaya gömülü değil. Model deposuna bir GGUF ekleyin ya da modelli sürümü kullanın.');

  // --- GGUF header: type, training context, template
  let ozet = null;
  try { ozet = ggufOzet(await ggufOku(modelBloblari[0])); } catch (e) {
    throw new YzHata('LLM_MODEL_BOZUK', 'Dil modeli dosyası okunamadı (geçerli bir GGUF değil).', String(e.message || e));
  }
  const mod = ayar.mod === 'gomme' || ayar.mod === 'uretim' ? ayar.mod : ozet.gommeModeli ? 'gomme' : 'uretim';
  let nCtx = ayar.n_ctx > 0 ? ayar.n_ctx : 4096;
  if (ozet.egitimBaglami > 0) nCtx = Math.min(nCtx, ozet.egitimBaglami);

  // --- vision: the tile / edge limit is written into the mmproj header
  const gorselAyar = { azamiKenar: 512, azamiKaro: 4, azamiToken: 0, ...(ayar.gorsel || {}) };
  let mmprojDegisen = null;
  if (mmprojBlob) {
    try {
      const mb = await ggufOku(mmprojBlob);
      const r = mmprojSinirla(mmprojBlob, mb, gorselAyar);
      mmprojBlob = r.blob;
      mmprojDegisen = r.degisen;
    } catch (e) { /* could not be limited: load as is */ }
  }

  ilerle('calisma-zamani', 0.1, 'Çalışma zamanı derleniyor…');
  const sessiz = { debug() {}, log() {}, warn() {}, error() {} };
  const gunluk = ayar.gunluk ? { debug() {}, log: (...a) => console.log('[llm]', ...a), warn: (...a) => console.warn('[llm]', ...a), error: (...a) => console.error('[llm]', ...a) } : sessiz;
  const w = new Wllama({ default: wasmUrl }, { logger: gunluk, allowOffline: true, suppressNativeLog: !ayar.gunluk });
  // Never a CDN: the compat wasm if it is embedded, otherwise nothing.
  w.setCompat(uyumlu ? { wasm: uyumluUrl } : null);

  const sablon = ayar.sablon && ayar.sablon !== 'gguf' ? ayar.sablon : undefined;
  if (mod === 'uretim' && !ozet.sablonVar && !sablon)
    ilerle('uyari', 0.1, 'Modelde sohbet şablonu yok; llama.cpp varsayılan şablonu kullanılacak.');
  const parametre = {
    n_ctx: nCtx,
    n_threads: 1,
    n_parallel: 1,
    n_gpu_layers: ayar.gpu ? undefined : 0,
    // small batch: during prompt evaluation, cancellation and progress are handled at batch boundaries (64 tokens ≈ 1 s); the speed cost was not measured
    n_batch: ayar.n_batch > 0 ? ayar.n_batch : 64,
    ...(mod === 'gomme' ? { embeddings: true, pooling_type: ayar.havuz || (ozet.havuz ? undefined : 'mean'), n_batch: nCtx, n_ubatch: nCtx } : {}),
    ...(sablon ? { chat_template: sablon } : {}),
    // when old turns are dropped, the KV of the remaining turns is shifted and reused (llama-server --cache-reuse); off for vision models
    ...(mod === 'uretim' && !mmprojBlob ? { n_cache_reuse: ayar.onbellekKaydirma != null ? ayar.onbellekKaydirma : 32 } : {}),
    ...(loralar.length ? { lora_adapters: loralar.map((l) => ({ blob: l.blob, scale: l.olcek })) } : {}),
    ...(mmprojBlob && gorselAyar.azamiToken > 0 ? { image_max_tokens: gorselAyar.azamiToken } : {}),
    ...(ayar.tohum != null ? { seed: ayar.tohum } : {}),
    ...(ayar.ham || {}),
  };
  ilerle('model', 0.3, 'Model belleğe alınıyor…');
  try {
    await w.loadModel([...modelBloblari, ...(mmprojBlob ? [mmprojBlob] : [])], parametre);
  } catch (e) {
    try { await w.exit(); } catch (e2) { /* ignore */ }
    bosaltUrl();
    const v = hataVerisi(e);
    throw new YzHata(v.kod === 'LLM_HATA' ? 'LLM_YUKLEME' : v.kod, 'Dil modeli yüklenemedi: ' + (v.kod === 'LLM_HATA' ? String(e.message || e) : v.mesaj), v.ayrinti);
  }
  const ci = w.getLoadedContextInfo();
  D.wllama = w;
  D.sonBaslat = { varliklar, ayar: args && args.ayar }; // for reloading automatically on the first job after 'bosalt' (Blob references are cheap)
  D.ayar = { ...ayar, gorsel: gorselAyar };
  D.yuva = { anahtar: null, n: 0 };
  D.anlik.clear(); D.kaydetme.clear(); D.kesim.clear();
  D.olcek = { taban: 4, ileti: 6 };
  D.bilgi = {
    surum: SURUM,
    libllama: Wllama.getLibllamaVersion(),
    mod,
    ad: ozet.ad,
    mimari: ozet.mimari,
    n_ctx: ci.n_ctx,
    n_ctx_egitim: ci.n_ctx_train,
    n_vocab: ci.n_vocab,
    boyut: ci.n_embd,
    katman: ci.n_layer,
    sablonVar: !!w.getChatTemplate() || !!sablon,
    gorsel: !!ci.has_image_input,
    gorselSinir: mmprojBlob ? { ...gorselAyar, mmprojDegisen } : null,
    lora: loralar.map((l) => ({ ad: l.ad, olcek: l.olcek })),
    uyumlu,
    asenkronDosya: uyumlu || ort.jspi,
    ortam: ort,
    isParcacigi: w.isMultithread() ? w.getNumThreads() : 1,
    modelBayt: modelBloblari.reduce((s, b) => s + b.size, 0) + (mmprojBlob ? mmprojBlob.size : 0),
    yuklemeMs: 0,
  };
  if (mod === 'uretim' && ayar.kalibre !== false) {
    ilerle('kalibrasyon', 0.9, 'Şablon ölçülüyor…');
    try { await kalibre(); } catch (e) { /* the default overhead is used */ }
  }
  D.bilgi.yuklemeMs = Math.round(performance.now() - t0);
  ilerle('hazir', 1, 'Dil modeli hazır.');
  return durum();
}

/** Measures the per-message token overhead of the chat template (for the trimming budget). Two very short prompts are evaluated. */
async function kalibre() {
  const w = D.wllama;
  D.gecmis = null;
  const say = async (mesajlar) => {
    const r = await w.createChatCompletion({ messages: mesajlar, max_tokens: 1, temperature: 0, cache_prompt: false, chat_template_kwargs: { enable_thinking: !!D.ayar.dusunme } });
    return (r.usage && r.usage.prompt_tokens) || 0;
  };
  const a = (await w.tokenize('a')).length || 1;
  const p1 = await say([{ role: 'user', content: 'a' }]);
  const p3 = await say([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'a' }, { role: 'user', content: 'a' }]);
  if (p1 > 0 && p3 >= p1) {
    const ileti = Math.max(0, Math.ceil((p3 - p1) / 2) - a);
    const taban = Math.max(0, p1 - a - ileti);
    D.olcek = { taban: taban + 2, ileti, olculdu: true };
  }
  try { await gecmisOlc(say); } catch (e) { D.gecmis = null; }
  D.yuva = { anahtar: null, n: 0 };
}

/**
 * Prompt cache in multi-turn chat: some templates (Qwen3 / Qwen3.5 with thinking off) put an empty thinking block
 * ("<think>\n\n</think>\n\n") into the generation prefix but drop that block when the same reply is re-rendered as a HISTORY message.
 * The tokens of the previous reply then do not line up with the KV cache and the WHOLE previous reply is re-processed on every turn
 * (time to first chunk grows with the reply length).
 * The model name is not consulted here: if the template contains that block it is MEASURED with two short prompts; if the form that
 * puts the block back into the history message gives a cache hit it is stored in D.gecmis, otherwise nothing changes.
 */
async function gecmisOlc() {
  D.gecmis = null;
  const w = D.wllama;
  const ONEK = '<think>\n\n</think>\n\n';
  const sablon = String((w.getChatTemplate && w.getChatTemplate()) || '');
  if (D.ayar.dusunme || D.ayar.gecmisOnek === false || sablon.indexOf("<think>\\n\\n</think>\\n\\n") < 0) return;
  const kw = { enable_thinking: false };
  const ilk = async () => {
    const r = await w.createChatCompletion({ messages: [{ role: 'user', content: 'a' }], max_tokens: 2, temperature: 0, cache_prompt: true, chat_template_kwargs: kw });
    const c = r.choices && r.choices[0] && r.choices[0].message;
    return { p: (r.usage && r.usage.prompt_tokens) || 0, x: (c && typeof c.content === 'string' ? c.content : '').replace(/<\/?think>/g, '') };
  };
  const dene = async (asistan) => {
    const a = await ilk();
    if (!a.p) return null;
    const r = await w.createChatCompletion({ messages: [{ role: 'user', content: 'a' }, asistan(a.x), { role: 'user', content: 'a' }], max_tokens: 1, temperature: 0, cache_prompt: true, timings_per_token: true, chat_template_kwargs: kw });
    const z = r.timings || {};
    const cn = z.cache_n != null ? z.cache_n : (r.usage && r.usage.prompt_tokens_details && r.usage.prompt_tokens_details.cached_tokens);
    return { isabet: cn != null && cn >= a.p, cn, p: a.p };
  };
  const yalin = await dene((x) => ({ role: 'assistant', content: x }));
  if (!yalin || yalin.cn == null) return;                    // could not be measured: leave untouched
  if (yalin.isabet) { D.gecmis = { onek: '', olcum: yalin }; return; }
  for (const bicim of ['dusunce', 'duz']) {
    const o = await dene((x) => (bicim === 'dusunce' ? { role: 'assistant', content: ONEK + x, reasoning_content: ' ' } : { role: 'assistant', content: ONEK + x }));
    if (o && o.isabet) { D.gecmis = { onek: ONEK, bicim, olcum: o, yalin }; return; }
  }
  D.gecmis = { onek: '', isabetsiz: true, olcum: yalin };
}

/**
 * Repetition guard: after a correct first sentence, small models can repeat the same sentence / paragraph up to the token limit.
 * The repeat penalty (repeat_penalty) is not used because it breaks copying of numbers from the prompt; the generated text is watched instead.
 * → the position where the repetition starts (the text is cut there), or -1.
 */
function yinelemeBul(metin) {
  const n = metin.length;
  if (n < 60) return -1;
  // (1) exact periodic tail: the last p characters equal the ones before them (two repetitions if p ≥ 60, three if shorter)
  const K = 20, kuyruk = metin.slice(n - K);
  let j = metin.lastIndexOf(kuyruk, n - K - 1);
  for (let d = 0; j >= 0 && d < 8; d++) {
    const p = n - K - j;
    if (p >= 4 && n >= 2 * p) {
      const son = metin.slice(n - p);
      if (metin.slice(n - 2 * p, n - p) === son) {
        if (p >= 60) return n - p;
        const kat = p >= 20 ? 3 : 5;
        let ayni = 2;
        while (ayni < kat && n >= (ayni + 1) * p && metin.slice(n - (ayni + 1) * p, n - ayni * p) === son) ayni++;
        if (ayni >= kat) return n - (ayni - 1) * p;
      }
    }
    j = j > 0 ? metin.lastIndexOf(kuyruk, j - 1) : -1;
  }
  // (2) the same sentence / line again: only checked when a sentence or a line has just been completed
  if (!/[\n.!?…]\s*$/.test(metin)) return -1;
  const sade = (t) => t.toLocaleLowerCase('tr').replace(/[*_`#>|]/g, '').replace(/\s+/g, ' ').trim();
  const re = /[^\n.!?…]+[.!?…]*/g;
  const birimler = [];
  let m;
  while ((m = re.exec(metin))) { const t = sade(m[0]); if (t.length >= 16) birimler.push({ t, i: m.index }); }
  if (birimler.length < 2) return -1;
  const son = birimler[birimler.length - 1];
  let once = 0;
  for (let i = 0; i < birimler.length - 1; i++) if (birimler[i].t === son.t) once++;
  if ((son.t.length >= 40 && once >= 1) || once >= 2) return son.i;
  return -1;
}

function bosaltUrl() {
  for (const u of D.url) try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ }
  D.url = [];
}

async function bosalt() {
  for (const c of isler.values()) c.abort();
  const w = D.wllama;
  D.wllama = null; D.bilgi = null;
  D.anlik.clear(); D.kaydetme.clear(); D.kesim.clear();
  D.yuva = { anahtar: null, n: 0 };
  if (w) try { await w.exit(); } catch (e) { /* ignore */ }
  bosaltUrl();
  return { yuklu: false };
}

function durum() {
  let bayt = 0;
  for (const a of D.anlik.values()) bayt += a.veri.byteLength;
  return {
    yuklu: !!D.wllama,
    bosaltildi: !D.wllama && !!D.sonBaslat, // true: the model is not in memory but will be reloaded automatically on the next job
    ...(D.bilgi || { surum: SURUM, ortam: ortam() }),
    sablonYuku: D.olcek,
    onbellek: { yuva: D.yuva.anahtar, anlikAdet: D.anlik.size, anlikBayt: bayt },
    gecmis: D.gecmis || null,
    sonHiz: D.sonHiz,
  };
}

/** If the model was evicted from memory with 'bosalt', reloads it with the same assets; then performs the `gerekli` check. */
async function hazirOl(mod, id) {
  if (!D.wllama && D.sonBaslat) await baslat(D.sonBaslat, id);
  return gerekli(mod);
}

function gerekli(mod) {
  if (!D.wllama) throw new YzHata('LLM_YUKLU_DEGIL', 'Dil modeli yüklü değil.');
  if (mod && D.bilgi.mod !== mod)
    throw new YzHata('LLM_MOD', mod === 'uretim'
      ? 'Yüklü model bir gömme (embedding) modeli; sohbet ve çıkarım için üretim modeli gerekir.'
      : 'Yüklü model bir üretim modeli; gömme için gömme modeli gerekir (ya da ayar.mod = "gomme").');
  return D.wllama;
}

// ---------------------------------------------------------------- cache: slot snapshots
const ANLIK_AZAMI_ADET = 4;
const ANLIK_AZAMI_BAYT = 64 << 20; // per snapshot
const ANLIK_ASGARI_TOKEN = 48;

/** Switches slot 0 to the conversation kind `anahtar`: stores the KV state of the old one, restores that of the new one (if any). */
async function yuvaGec(anahtar, { sakla = true } = {}) {
  const w = D.wllama;
  if (D.yuva.anahtar === anahtar) return { geri: 0 };
  const kapali = D.ayar.anlikKayit === false;
  const eski = D.yuva.anahtar;
  if (!kapali && sakla && eski && D.yuva.n >= ANLIK_ASGARI_TOKEN && !D.kaydetme.has(eski)) {
    try {
      const veri = await w.saveSlotState(0);
      if (veri.byteLength <= (D.ayar.anlikAzamiBayt || ANLIK_AZAMI_BAYT)) {
        D.anlik.delete(eski);
        D.anlik.set(eski, { veri, n: D.yuva.n });
        while (D.anlik.size > (D.ayar.anlikAzamiAdet || ANLIK_AZAMI_ADET)) D.anlik.delete(D.anlik.keys().next().value);
      } else D.kaydetme.add(eski);
    } catch (e) { D.kaydetme.add(eski); }
  }
  let geri = 0;
  const kayit = !kapali && D.anlik.get(anahtar);
  if (kayit) {
    try {
      geri = await w.restoreSlotState(kayit.veri, 0);
      D.anlik.delete(anahtar); D.anlik.set(anahtar, kayit); // LRU: move to the end
    } catch (e) { D.anlik.delete(anahtar); }
  }
  D.yuva = { anahtar, n: geri };
  return { geri };
}

// ---------------------------------------------------------------- context: dropping old turns / trimming
function iz(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + ':' + s.length;
}
const ROL = { sistem: 'system', kullanici: 'user', asistan: 'assistant', system: 'system', user: 'user', assistant: 'assistant' };

async function tokenSay(metin) {
  if (!metin) return 0;
  try {
    return (await D.wllama.tokenize(metin, { parseSpecial: false })).length;
  } catch (e) {
    return metin.length; // character not in the vocabulary (toy vocabularies): use the character count as an upper bound
  }
}

async function metniKirp(metin, azami) {
  const w = D.wllama;
  const t = await w.tokenize(metin, { parseSpecial: false });
  if (t.length <= azami) return metin;
  // head and tail are kept (in documents the amount / total is usually at the end)
  const bas = Math.max(1, Math.floor(azami * 0.7));
  const son = Math.max(0, azami - bas - 8);
  const a = await w.detokenize(t.slice(0, bas));
  const b = son > 0 ? await w.detokenize(t.slice(t.length - son)) : '';
  return a + ' [...] ' + b;
}

/**
 * Fits the messages into the context. System messages and the last message are kept; the oldest turns are dropped. The cut position
 * is remembered so that later turns keep the same prefix and the prompt cache (KV) can be reused.
 */
async function sigdir(mesajlar, azamiToken, anahtar) {
  const nCtx = D.bilgi.n_ctx;
  const gorselTok = (D.ayar.gorsel && D.ayar.gorsel.tokenTahmini) || 160;
  let uretim = Math.max(1, Math.min(azamiToken, Math.floor(nCtx / 2)));
  const butce = nCtx - uretim - 8;
  const yuk = D.olcek;
  const sayilar = [];
  for (const m of mesajlar) sayilar.push((await tokenSay(m.icerik)) + yuk.ileti + (m.gorseller ? m.gorseller.length * gorselTok : 0));
  const toplam = (dizi) => dizi.reduce((s, i) => s + sayilar[i], yuk.taban);
  const hepsi = mesajlar.map((_, i) => i);
  const sonuc = { mesajlar, atilan: 0, kirpilan: false, tahmin: toplam(hepsi), uretim, butce };
  if (sonuc.tahmin <= butce) { D.kesim.delete(anahtar); return sonuc; }

  const son = mesajlar.length - 1;
  const sistem = hepsi.filter((i) => mesajlar[i].rol === 'system' && i !== son);
  const orta = hepsi.filter((i) => mesajlar[i].rol !== 'system' && i !== son);
  const kur = (ortaBas) => [...sistem, ...orta.slice(ortaBas), son].sort((a, b) => a - b);

  // first the remembered cut
  let bas = -1;
  const k = D.kesim.get(anahtar);
  if (k) {
    const j = orta.findIndex((i) => iz(mesajlar[i].rol + '\n' + mesajlar[i].icerik) === k.iz);
    if (j >= 0 && toplam(kur(j)) <= butce) bas = j;
  }
  if (bas < 0) {
    // new cut: drop until we are down to 70% of the budget (headroom is left so that we do not cut again on every turn)
    const hedef = Math.floor(butce * 0.7);
    bas = 0;
    while (bas < orta.length && toplam(kur(bas)) > hedef) bas++;
    // the cut should start at a user message
    while (bas < orta.length && mesajlar[orta[bas]].rol !== 'user') bas++;
    if (bas < orta.length) D.kesim.set(anahtar, { iz: iz(mesajlar[orta[bas]].rol + '\n' + mesajlar[orta[bas]].icerik) });
    else D.kesim.delete(anahtar);
  }
  let secim = kur(bas);
  sonuc.atilan = mesajlar.length - secim.length;
  let yeni = secim.map((i) => mesajlar[i]);
  let tahmin = toplam(secim);
  if (tahmin > butce) {
    // only system + last message are left and it still does not fit.
    // (1) the system message is shortened if it exceeds 40% of the budget, and dropped if there is not even room for 16 tokens
    //     (with schema-constrained output the grammar guarantees the format; on small-context models the input is kept rather than the prompt)
    const gorselYuk = mesajlar[son].gorseller ? mesajlar[son].gorseller.length * gorselTok : 0;
    let sis = secim.filter((i) => i !== son).map((i) => ({ ...mesajlar[i], say: sayilar[i] }));
    let sisTok = sis.reduce((t, m) => t + m.say, 0);
    const sisAzami = Math.floor(butce * 0.4);
    if (sisTok > sisAzami) {
      const yerSis = sisAzami - yuk.ileti;
      sis = [];
      sisTok = 0;
      if (yerSis >= 16) {
        try {
          const birlesik = secim.filter((i) => i !== son).map((i) => mesajlar[i].icerik).join('\n');
          sis = [{ rol: 'system', icerik: await metniKirp(birlesik, yerSis), gorseller: null }];
          sisTok = yerSis + yuk.ileti;
        } catch (e) { sis = []; sisTok = 0; }
      }
      sonuc.sistemKirpildi = true;
    }
    // (2) the text of the last message is trimmed to the remaining room
    const yer = butce - yuk.taban - sisTok - yuk.ileti - gorselYuk;
    if (yer < 8) throw new YzHata('LLM_BAGLAM', `İstem bağlama sığmıyor (bağlam ${nCtx} token, üretim payı ${uretim} token). Daha kısa talimat/örnek, daha küçük azamiToken ya da daha büyük n_ctx kullanın.`);
    let sonIleti = mesajlar[son];
    if (sayilar[son] - yuk.ileti - gorselYuk > yer) {
      sonIleti = { ...sonIleti, icerik: await metniKirp(sonIleti.icerik, yer) };
      sonuc.kirpilan = true;
      tahmin = yuk.taban + sisTok + yer + yuk.ileti + gorselYuk;
    } else tahmin = yuk.taban + sisTok + sayilar[son];
    yeni = sis.map((m) => ({ rol: m.rol, icerik: m.icerik, gorseller: m.gorseller || null })).concat([sonIleti]);
    sonuc.atilan = mesajlar.length - yeni.length;
  }
  sonuc.mesajlar = yeni;
  sonuc.tahmin = tahmin;
  return sonuc;
}

// ---------------------------------------------------------------- image preparation
/** Shrinks the image so that its longest edge is `azamiKenar` and converts it to PNG bytes. */
async function gorselHazirla(girdi, azamiKenar) {
  const t0 = performance.now();
  let bmp = null, kapat = false;
  try {
    if (typeof ImageBitmap !== 'undefined' && girdi instanceof ImageBitmap) bmp = girdi;
    else if (girdi instanceof Blob) { bmp = await createImageBitmap(girdi); kapat = true; }
    else if (girdi instanceof ArrayBuffer || ArrayBuffer.isView(girdi)) { bmp = await createImageBitmap(new Blob([girdi])); kapat = true; }
  } catch (e) {
    throw new YzHata('LLM_GORSEL', 'Görsel çözülemedi (desteklenmeyen ya da bozuk resim dosyası).', String(e.message || e));
  }
  if (!bmp) throw new YzHata('LLM_GORSEL', 'Görsel türü desteklenmiyor (Blob, ImageBitmap ya da ArrayBuffer verin).');
  const g0 = bmp.width, y0 = bmp.height;
  const oran = azamiKenar > 0 ? Math.min(1, azamiKenar / Math.max(g0, y0)) : 1;
  const g = Math.max(1, Math.round(g0 * oran)), y = Math.max(1, Math.round(y0 * oran));
  if (typeof OffscreenCanvas === 'undefined') {
    if (girdi instanceof Blob) return { veri: await girdi.arrayBuffer(), genislik: g0, yukseklik: y0, asilGenislik: g0, asilYukseklik: y0, ms: Math.round(performance.now() - t0) };
    throw new YzHata('LLM_GORSEL', 'Bu tarayıcıda görsel küçültme (OffscreenCanvas) yok.');
  }
  const tuval = new OffscreenCanvas(g, y);
  const c = tuval.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, g, y);
  c.imageSmoothingQuality = 'high';
  c.drawImage(bmp, 0, 0, g, y);
  if (kapat && bmp.close) bmp.close();
  const veri = await (await tuval.convertToBlob({ type: 'image/png' })).arrayBuffer();
  return { veri, genislik: g, yukseklik: y, asilGenislik: g0, asilYukseklik: y0, ms: Math.round(performance.now() - t0) };
}

// ---------------------------------------------------------------- chat / inference
function ornekleme(s) {
  const o = {};
  if (s.sicaklik != null) o.temperature = s.sicaklik;
  if (s.ustP != null) o.top_p = s.ustP;
  if (s.ustK != null) o.top_k = s.ustK;
  if (s.asgariP != null) o.min_p = s.asgariP;
  // llama-server field names: repeat_penalty / repeat_last_n. (penalty_repeat / penalty_last_n used to be sent; the server does not
  // know those, so the repeat penalty was SILENTLY ineffective. Noticed when, with a real model and the same seed, output with and without the penalty was byte-identical.)
  if (s.tekrarCezasi != null) o.repeat_penalty = s.tekrarCezasi;
  if (s.tekrarPencere != null) o.repeat_last_n = s.tekrarPencere;
  if (s.varlikCezasi != null) o.presence_penalty = s.varlikCezasi;
  if (s.siklikCezasi != null) o.frequency_penalty = s.siklikCezasi;
  if (s.tohum != null) o.seed = s.tohum;
  if (s.durdur) o.stop = s.durdur;
  if (s.dilbilgisi) o.grammar = s.dilbilgisi;
  if (s.loraOlcek != null) o.lora = listele(s.loraOlcek).map((olcek, i) => (typeof olcek === 'number' ? { id: i, scale: olcek } : { id: olcek.id ?? i, scale: olcek.olcek }));
  return o;
}

function hizKaydet(z, tur) {
  if (!z) return;
  D.sonHiz = {
    tur,
    istemTokSn: z.prompt_n > 0 && z.prompt_ms > 0 ? +(z.prompt_n / (z.prompt_ms / 1000)).toFixed(2) : null,
    uretimTokSn: z.predicted_n > 0 && z.predicted_ms > 0 ? +(z.predicted_n / (z.predicted_ms / 1000)).toFixed(2) : null,
    zaman: Date.now(),
  };
}

async function sohbet(args, id, sinyal) {
  const w = await hazirOl('uretim', id);
  // Per-model defaults come from the manifest: `varsayilan` (sohbet/gor) and `varsayilanCikar` (schema-constrained extraction).
  // Chat defaults (e.g. the repeat penalty) are NOT applied to extraction: the penalty also penalises tokens of the prompt and breaks copying of names / amounts.
  const sec0 = (args && args.secenek) || {};
  const s = { ...((sec0.sema ? D.ayar.varsayilanCikar : D.ayar.varsayilan) || {}), ...sec0 };
  const sema = s.sema || null;
  // Thinking (Qwen3 / Qwen3.5 <think>): OFF by default. llama.cpp passes enable_thinking=true to the template; on a small model that is both slow
  // and means an empty reply at the token limit. To turn it on: `dusunme:true` in the manifest or `dusun:true` in the call.
  const dusun = s.dusun != null ? !!s.dusun : !!D.ayar.dusunme;
  const t0 = performance.now();
  const girdi = (args.mesajlar || []).map((m) => {
    const rol = ROL[m.rol || m.role];
    if (!rol) throw new YzHata('LLM_GIRDI', `Bilinmeyen ileti rolü: "${m.rol || m.role}" (sistem | kullanici | asistan olmalı).`);
    const icerik = m.icerik != null ? m.icerik : m.content;
    return { rol, icerik: icerik == null ? '' : String(icerik), gorseller: m.gorseller && m.gorseller.length ? m.gorseller : null };
  });
  if (!girdi.length) throw new YzHata('LLM_GIRDI', 'En az bir ileti gerekli.');
  const gorselVar = girdi.some((m) => m.gorseller);
  if (gorselVar && !D.bilgi.gorsel)
    throw new YzHata('LLM_GORSEL_YOK', 'Yüklü dil modeli görsel okuyamıyor (mmproj dosyası yok).');

  const azamiToken = s.azamiToken > 0 ? s.azamiToken : sema ? 512 : 512;
  const anahtar = s.onbellekAnahtar || (sema ? 'cikar' : gorselVar ? 'gor' : 'sohbet');
  const sig = await sigdir(girdi, azamiToken, anahtar);
  if (sinyal.aborted) throw IPTAL();

  // images
  const gorselBilgi = [];
  let gorselMs = 0;
  const kenar = (s.gorsel && s.gorsel.azamiKenar) || D.ayar.gorsel.azamiKenar;
  const messages = [];
  for (const m of sig.mesajlar) {
    if (m.gorseller && m.rol === 'user') {
      const parcalar = [];
      for (const g of m.gorseller) {
        const h = await gorselHazirla(g, kenar);
        gorselMs += h.ms;
        gorselBilgi.push({ genislik: h.genislik, yukseklik: h.yukseklik, asilGenislik: h.asilGenislik, asilYukseklik: h.asilYukseklik, bayt: h.veri.byteLength });
        parcalar.push({ type: 'image', data: h.veri });
      }
      parcalar.push({ type: 'text', text: m.icerik });
      messages.push({ role: 'user', content: parcalar });
    } else if (m.rol === 'assistant' && !dusun && D.gecmis && D.gecmis.onek && m !== sig.mesajlar[sig.mesajlar.length - 1]) {
      // the history reply must be rendered as the same token sequence it had when it was generated (prompt cache hit; see gecmisOlc)
      messages.push({ role: 'assistant', content: D.gecmis.onek + m.icerik.replace(/^\s+/, ''), ...(D.gecmis.bicim === 'dusunce' ? { reasoning_content: ' ' } : {}) });
    } else messages.push({ role: m.rol, content: m.icerik });
  }
  if (sinyal.aborted) throw IPTAL();

  const onbellek = s.onbellek !== false;
  const yuva = onbellek ? await yuvaGec(anahtar) : { geri: 0 };
  if (!onbellek) D.yuva = { anahtar: null, n: 0 };

  const istek = {
    messages,
    max_tokens: sig.uretim,
    temperature: sema ? 0 : 0.7,
    cache_prompt: onbellek,
    timings_per_token: true,
    return_progress: true,
    chat_template_kwargs: { enable_thinking: dusun },
    ...ornekleme(s),
    ...(sema ? { response_format: { type: 'json_schema', json_schema: { name: 'cikti', schema: sema, strict: true } } } : {}),
    ...(s.ham || {}),
  };

  const calistir = async (ist) => {
    let metin = '', dusunce = '', ilkMs = null, zaman = null, kullanim = null, bitis = null, iptal = false, parcaSay = 0, kes = -1;
    const ic = new AbortController();
    const disIptal = () => ic.abort();
    if (sinyal.aborted) ic.abort(); else sinyal.addEventListener('abort', disIptal, { once: true });
    const bekci = !sema && s.yinelemeBekcisi !== false && D.ayar.yinelemeBekcisi !== false;
    try {
      await w.createChatCompletion({
        ...ist,
        stream: true,
        abortSignal: ic.signal,
        onData: (p) => {
          if (p.timings) zaman = p.timings;
          if (p.usage) kullanim = p.usage;
          if (p.prompt_progress && p.prompt_progress.total > 0) {
            const g = p.prompt_progress;
            yolla(id, 'ilerleme', { asama: 'istem', oran: Math.min(1, g.processed / g.total), islenen: g.processed, toplam: g.total, onbellekten: g.cache });
          }
          const c = p.choices && p.choices[0];
          if (!c) return;
          if (c.finish_reason) bitis = c.finish_reason;
          const d = c.delta || {};
          if (d.reasoning_content) {
            dusunce += d.reasoning_content;
            yolla(id, 'parca', { metin: d.reasoning_content, tur: 'dusunce' });
          }
          if (d.content) {
            if (ilkMs == null) ilkMs = performance.now() - t0;
            if (kes >= 0) return;
            metin += d.content;
            parcaSay++;
            yolla(id, 'parca', { metin: d.content, tur: 'metin' });
            if (bekci && (kes = yinelemeBul(metin)) >= 0) ic.abort();
          }
        },
      });
    } catch (e) {
      if (kes >= 0 && !sinyal.aborted) { /* stopped by the repetition guard */ }
      else if (sinyal.aborted || (e && e.name === 'AbortError')) iptal = true;
      else throw e;
    } finally { sinyal.removeEventListener('abort', disIptal); }
    if (kes >= 0) { metin = metin.slice(0, kes).replace(/\s+$/, ''); if (!iptal) bitis = 'yineleme'; }
    return { metin, dusunce, ilkMs, zaman, kullanim, bitis: iptal ? 'iptal' : bitis, iptal, parcaSay, yineleme: kes >= 0 };
  };

  let r;
  try {
    r = await calistir(istek);
  } catch (e) {
    D.yuva = { anahtar: null, n: 0 };
    if (sema && /grammar|schema/i.test(String(e.message || e)))
      throw new YzHata('LLM_SEMA', 'Şema dilbilgisine çevrilemedi (desteklenmeyen JSON Schema özelliği olabilir).', String(e.message || e));
    throw e;
  }
  const z = r.zaman || {};
  const istemN = (r.kullanim && r.kullanim.prompt_tokens) || (z.prompt_n || 0) + (z.cache_n || 0);
  D.yuva = { anahtar: onbellek ? anahtar : null, n: istemN + (z.predicted_n || 0) };
  hizKaydet(r.zaman, anahtar);
  const toplamMs = performance.now() - t0;
  const uretilen = z.predicted_n || r.parcaSay;
  const tokenSn = z.predicted_ms > 0 && z.predicted_n > 0 ? z.predicted_n / (z.predicted_ms / 1000) : uretilen > 0 ? uretilen / (toplamMs / 1000) : 0;
  if (!sema && /<\/?think>/.test(r.metin)) {
    const m0 = r.metin;
    r.metin = m0.replace(/<think>[\s\S]*?<\/think>\s*/g, '').replace(/^[\s\S]*?<\/think>\s*/, '').replace(/<think>[\s\S]*$/, '');
    if (!r.dusunce) r.dusunce = m0.slice(0, m0.length - r.metin.length).replace(/<\/?think>/g, '').trim();
  }
  const cikti = {
    metin: r.metin,
    tokenSn: +tokenSn.toFixed(2),
    bitis: r.bitis === 'stop' ? 'bitti' : r.bitis === 'length' ? 'uzunluk' : r.bitis || 'bitti',
    iptal: r.iptal,
    ...(r.yineleme ? { yineleme: true } : {}),
    ...(r.dusunce ? { dusunce: r.dusunce } : {}),
    token: { istem: istemN, onbellekten: z.cache_n || 0, islenen: z.prompt_n || 0, uretilen, geriYuklenen: yuva.geri },
    istemTokSn: z.prompt_ms > 0 && z.prompt_n > 0 ? +(z.prompt_n / (z.prompt_ms / 1000)).toFixed(2) : null,
    sure: { toplamMs: Math.round(toplamMs), ilkParcaMs: r.ilkMs == null ? null : Math.round(r.ilkMs), istemMs: Math.round(z.prompt_ms || 0), uretimMs: Math.round(z.predicted_ms || 0), ...(gorselVar ? { gorselHazirlikMs: gorselMs } : {}) },
    baglam: { n_ctx: D.bilgi.n_ctx, atilanIleti: sig.atilan, kirpildi: sig.kirpilan, sistemKirpildi: !!sig.sistemKirpildi },
    ...(gorselVar ? { gorseller: gorselBilgi } : {}),
  };
  if (!sema) return cikti;

  // ---- schema-constrained output: always a parseable object
  if (r.iptal) throw IPTAL();
  let ham = r.metin;
  let o = jsonOnar(ham);
  let yeniden = false;
  if ((!o || o.onarildi) && cikti.bitis === 'uzunluk') {
    // cut at the token limit: retry once with twice the allowance, as far as the context permits (the prompt comes from the cache)
    const pay = Math.min(sig.uretim * 2, D.bilgi.n_ctx - istemN - 8);
    if (pay > sig.uretim) {
      yolla(id, 'parca', { metin: '', tur: 'sifirla' }); // the stream starts over
      const r2 = await calistir({ ...istek, max_tokens: pay });
      if (r2.iptal) throw IPTAL();
      const o2 = jsonOnar(r2.metin);
      yeniden = true;
      if (o2 && (!o2.onarildi || !o)) { o = o2; ham = r2.metin; }
      const z2 = r2.zaman || {};
      D.yuva = { anahtar: onbellek ? anahtar : null, n: (z2.prompt_n || 0) + (z2.cache_n || 0) + (z2.predicted_n || 0) };
    }
  }
  if (!o) throw new YzHata('LLM_CIKARIM', 'Model geçerli bir JSON üretemedi (çıktı çok erken kesildi). azamiToken değerini artırın ya da şemayı küçültün.', ham.slice(0, 400));
  const eksik = o.onarildi ? eksikleriDoldur(o.deger, sema) : [];
  return { ...cikti, nesne: o.deger, ham, onarildi: o.onarildi, yenidenDenendi: yeniden, eksik };
}

/** Plain completion without a template (optionally with a GBNF grammar). */
async function tamamla(args, id, sinyal) {
  const w = await hazirOl('uretim', id);
  const s = (args && args.secenek) || {};
  const t0 = performance.now();
  const azami = Math.max(1, Math.min(s.azamiToken > 0 ? s.azamiToken : 256, Math.floor(D.bilgi.n_ctx / 2)));
  const istem = await metniKirp(String(args.istem || ''), D.bilgi.n_ctx - azami - 8);
  const onbellek = s.onbellek !== false;
  const anahtar = s.onbellekAnahtar || 'tamamla';
  if (onbellek) await yuvaGec(anahtar); else D.yuva = { anahtar: null, n: 0 };
  let metin = '', zaman = null, bitis = null, iptal = false;
  try {
    await w.createCompletion({
      prompt: istem, max_tokens: azami, temperature: 0.7, cache_prompt: onbellek, timings_per_token: true, ...ornekleme(s), ...(s.ham || {}),
      stream: true, abortSignal: sinyal,
      onData: (p) => {
        if (p.timings) zaman = p.timings;
        const c = p.choices && p.choices[0];
        if (!c) return;
        if (c.finish_reason) bitis = c.finish_reason;
        if (c.text) { metin += c.text; yolla(id, 'parca', { metin: c.text, tur: 'metin' }); }
      },
    });
  } catch (e) {
    if (sinyal.aborted || (e && e.name === 'AbortError')) iptal = true;
    else { D.yuva = { anahtar: null, n: 0 }; throw e; }
  }
  const z = zaman || {};
  D.yuva = { anahtar: onbellek ? anahtar : null, n: (z.prompt_n || 0) + (z.cache_n || 0) + (z.predicted_n || 0) };
  hizKaydet(zaman, anahtar);
  return {
    metin,
    tokenSn: z.predicted_ms > 0 ? +(z.predicted_n / (z.predicted_ms / 1000)).toFixed(2) : 0,
    bitis: iptal ? 'iptal' : bitis === 'length' ? 'uzunluk' : 'bitti',
    iptal,
    token: { onbellekten: z.cache_n || 0, islenen: z.prompt_n || 0, uretilen: z.predicted_n || 0 },
    sure: { toplamMs: Math.round(performance.now() - t0) },
  };
}

// ---------------------------------------------------------------- embedding
async function gom(args, id, sinyal) {
  const w = await hazirOl('gomme', id);
  const metinler = listele(args.metinler).map((m) => String(m));
  const normalize = !args.secenek || args.secenek.normalize !== false;
  const t0 = performance.now();
  const azami = D.bilgi.n_ctx - 4;
  const vektorler = [];
  let token = 0, kirpilan = 0;
  const GRUP = 8;
  for (let i = 0; i < metinler.length; i += GRUP) {
    if (sinyal.aborted) throw IPTAL();
    const grup = [];
    for (const m of metinler.slice(i, i + GRUP)) {
      let t = m.length ? m : ' ';
      if (t.length > azami) { // the token count cannot exceed the character count; only count for long texts
        const k = await metniKirp(t, azami - 8);
        if (k !== t) { kirpilan++; t = k; }
      }
      grup.push(t);
    }
    const r = await w.createEmbedding({ input: grup, embd_normalize: normalize ? 2 : -1 });
    token += (r.usage && r.usage.prompt_tokens) || 0;
    for (const d of [...r.data].sort((a, b) => a.index - b.index)) vektorler.push(new Float32Array(d.embedding));
    yolla(id, 'ilerleme', { asama: 'gomme', oran: Math.min(1, (i + GRUP) / metinler.length), biten: Math.min(metinler.length, i + GRUP), toplam: metinler.length });
  }
  const ms = performance.now() - t0;
  D.yuva = { anahtar: null, n: 0 };
  return {
    sonuc: { vektorler, boyut: vektorler[0] ? vektorler[0].length : D.bilgi.boyut, token, kirpilan, sure: { toplamMs: Math.round(ms) }, tokenSn: ms > 0 ? +(token / (ms / 1000)).toFixed(2) : 0 },
    aktar: vektorler.map((v) => v.buffer),
  };
}

// ---------------------------------------------------------------- speed measurement
const DOLGU = 'Banka hesap hareketlerinde havale, EFT, fatura, kira ve maaş ödemeleri tarih, tutar ve açıklama alanlarıyla birlikte incelenir. ';

async function dolguMetni(hedefToken) {
  const w = D.wllama;
  const bir = await w.tokenize(DOLGU, { parseSpecial: false });
  const t = [];
  while (t.length < hedefToken) for (const x of bir) { if (t.length >= hedefToken) break; t.push(x); }
  return w.detokenize(t);
}

async function olc(args, id, sinyal) {
  const w = await hazirOl(null, id);
  const a = args || {};
  const t0 = performance.now();
  if (D.bilgi.mod === 'gomme') {
    const n = Math.max(8, Math.min(a.istemToken > 0 ? a.istemToken : 128, D.bilgi.n_ctx - 16));
    const metin = await dolguMetni(n);
    const t1 = performance.now();
    const r = await w.createEmbedding({ input: [metin] });
    const ms = performance.now() - t1;
    const tok = (r.usage && r.usage.prompt_tokens) || n;
    return { mod: 'gomme', istemToken: tok, istemMs: Math.round(ms), istemTokSn: +(tok / (ms / 1000)).toFixed(2), uretimToken: 0, uretimTokSn: null, toplamMs: Math.round(performance.now() - t0), yuklemeMs: D.bilgi.yuklemeMs, uyumlu: D.bilgi.uyumlu };
  }
  let uretim = a.uretimToken > 0 ? a.uretimToken : 32;
  uretim = Math.max(2, Math.min(uretim, Math.floor(D.bilgi.n_ctx / 3)));
  const istemHedef = Math.max(8, Math.min(a.istemToken > 0 ? a.istemToken : 128, D.bilgi.n_ctx - uretim - 16));
  await yuvaGec('olc'); // the chat cache is stored and can come back after the measurement
  const istem = await dolguMetni(istemHedef);
  if (sinyal.aborted) throw IPTAL();
  let zaman = null, parca = 0;
  try {
    await w.createCompletion({
      prompt: istem, max_tokens: uretim, temperature: 0, cache_prompt: false, ignore_eos: true, timings_per_token: true,
      stream: true, abortSignal: sinyal,
      onData: (p) => {
        if (p.timings) zaman = p.timings;
        parca++;
        yolla(id, 'ilerleme', { asama: 'olcum', oran: Math.min(1, parca / uretim) });
      },
    });
  } catch (e) {
    D.yuva = { anahtar: null, n: 0 };
    if (sinyal.aborted || (e && e.name === 'AbortError')) throw IPTAL();
    throw e;
  }
  D.yuva = { anahtar: null, n: 0 }; // the measurement cache is not stored
  const z = zaman || {};
  hizKaydet(zaman, 'olc');
  return {
    mod: 'uretim',
    istemToken: z.prompt_n || 0,
    istemMs: Math.round(z.prompt_ms || 0),
    istemTokSn: z.prompt_ms > 0 ? +(z.prompt_n / (z.prompt_ms / 1000)).toFixed(2) : null,
    uretimToken: z.predicted_n || 0,
    uretimMs: Math.round(z.predicted_ms || 0),
    uretimTokSn: z.predicted_ms > 0 ? +(z.predicted_n / (z.predicted_ms / 1000)).toFixed(2) : null,
    toplamMs: Math.round(performance.now() - t0),
    yuklemeMs: D.bilgi.yuklemeMs,
    uyumlu: D.bilgi.uyumlu,
    n_ctx: D.bilgi.n_ctx,
  };
}

async function tokenle(args, id) {
  const w = await hazirOl(null, id);
  const t = await w.tokenize(String(args.metin || ''), { parseSpecial: false });
  return { adet: t.length, ...(args.liste ? { tokenler: t } : {}) };
}

// ---------------------------------------------------------------- message loop
self.onmessage = (olay) => {
  const m = olay.data || {};
  const { id, op, args } = m;
  const bitti = (veri, aktar) => yolla(id, 'bitti', veri, aktar);
  const hata = (e) => yolla(id, 'hata', hataVerisi(e));
  try {
    switch (op) {
      case 'iptal': {
        const c = isler.get(args && args.hedefId);
        if (c) c.abort();
        bitti({ bulundu: !!c });
        return;
      }
      case 'durum':
        bitti(durum());
        return;
      case 'baslat':
        siraya(id, () => baslat(args, id)).then(bitti, hata);
        return;
      case 'bosalt':
        // cancel the queued jobs, then unload
        for (const c of isler.values()) c.abort();
        siraya(id, () => bosalt()).then(bitti, hata);
        return;
      case 'sohbet':
        siraya(id, (s) => sohbet(args || {}, id, s)).then(bitti, hata);
        return;
      case 'tamamla':
        siraya(id, (s) => tamamla(args || {}, id, s)).then(bitti, hata);
        return;
      case 'gom':
        siraya(id, (s) => gom(args || {}, id, s)).then((r) => bitti(r.sonuc, r.aktar), hata);
        return;
      case 'olc':
        siraya(id, (s) => olc(args, id, s)).then(bitti, hata);
        return;
      case 'tokenle':
        siraya(id, () => tokenle(args || {}, id)).then(bitti, hata);
        return;
      default:
        hata(new YzHata('LLM_OP', `LLM motoru bu işlemi tanımıyor: "${op}".`));
    }
  } catch (e) {
    hata(e);
  }
};
