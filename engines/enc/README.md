# engines/enc: `enc` engine (text embedding, image embedding, generic ONNX, static embedding)

Encoder engine built on transformers.js 4.3.2 + onnxruntime-web 1.31.0-dev. Two patches to transformers.js (the `webInitChain` /
`webInferenceChain` promise chains that stay rejected) are applied at build time; if a target string is not found exactly once the
build stops.

Everything called "measured / tried" below was run on one machine in Playwright Chromium (headless), on `file://`, with the network
off (`offline: true` + a route that aborts every request + `--host-resolver-rules=MAP * ~NOTFOUND`). The machine was a 4-vCPU Linux
VM; nothing was run on Windows or Edge. What was not run is listed under "Not verified".

**The models in this directory are not real.** Hugging Face was unreachable from the development machine; `test/gen_models.py`
produces ONNX graphs with random weights but real shapes, and real `tokenizer.json` files. What is proven is the code path and
numerical equivalence (comparison with Python onnxruntime / numpy); nothing can be said about semantic quality from them.

Identifiers, wire fields, error codes and the user-facing error messages are Turkish (the project was developed in Turkish); they are
part of the public interface and are kept as they are.

## Files

| Path | What |
|---|---|
| `dist/worker.js` (511 kB) | **One** classic-worker script (IIFE). Asset name `rt/enc/worker.js`. Wasm-only ORT. Generated. |
| `dist/ort-wasm-simd-threaded.wasm` (14.26 MB; gzip 3.52 MB) | ORT wasm. Asset name `rt/enc/ort.wasm`. Given as a Blob with `baslat`. Generated. |
| `dist/worker.webgpu.js` + `dist/ort-wasm-simd-threaded.asyncify.wasm` (26.86 MB; gzip 6.32 MB) | Optional WebGPU-capable flavor; embedded **in place of the same two asset names**. Generated. |
| `dist/assets.json` | Asset list (name, file, bytes, sha256, gzip sizes), options, dev roles. Uses the same fields as `engines/ocr`. Generated. |
| `client.js` | Main-thread client (ES module): worker **pool** + **LRU embedding cache**. |
| `dist/client.iife.js` | `client.js` without its `export`s: `var YZEncIstemci = {encIstemci, lruOlustur, metinOzeti}`. If the kernel puts it inside its own closure it becomes a local variable (creates no global). Generated. |
| `src/worker.js`, `src/statik.js` | Sources. `statik.js` is independent pure JS (safetensors reader + mean). |
| `build.mjs` | `node build.mjs [--no-webgpu] [--no-minify] [--no-test-page]` |
| `test/models/`, `test/veri/aciklamalar.json` | **Committed fixtures** (about 2 MB): the random-weight dev models, their Python reference outputs (`expected.json`) and 5,000 synthetic transaction descriptions. `dist/assets.json` → `deneme` points at them and the kernel dev build embeds two of them. |
| `test/gen_models.py`, `test/gen_base.py` | Generator of those fixtures (`--bench`: benchmark models). Not needed for building or testing. |
| `test/sayfa.src.html` | Template of the self-contained test page (single file, strict CSP). `build.mjs` generates `test/out/sayfa.html` and `test/out/sayfa.webgpu.html` from it. Only that page exposes the globals `YZEncIstemci` and `__encDeneme`. |
| `test/test.mjs` | Playwright checks (`--gpu`: WebGPU-capable build + software adapter). Result: `test/out/sonuc.json`. |
| `test/bench.mjs` | Throughput + RAM for 1 and N workers. Optional, see below. Result: `test/out/bench.<model>.json`. |

`dist/`, `node_modules/`, `test/out/` and `test/bench-models/` are not committed.

## Build and test from a fresh clone

```
cd engines/enc
npm ci                    # exact versions from package-lock.json
node build.mjs            # dist/ + test/out/sayfa.html (+ sayfa.webgpu.html)
node test/test.mjs        # 65 checks          (npm test = build + this)
node test/test.mjs --gpu  # 66 checks (WebGPU-capable ORT, software adapter)
```

Requirements: Node.js with npm (built and tested here with Node.js v22.24.0; older versions were not tried), and for the tests a `playwright` package with Chromium that Node can resolve (for example through
`NODE_PATH`); Playwright is not a dependency of this package. **Python is not needed**: the dev models are committed.

The build is deterministic: with the pinned dependencies, `npm ci && node build.mjs` in a clean copy of this directory produced
byte-identical files (compared by SHA-256). `build.mjs` reads the version from `../../core/version.js` if that file exists, otherwise
from `package.json`.

### Patches to vendored code (applied by `build.mjs`)

`node_modules` is never modified; the changes are made while esbuild loads the files.

1. **Rejected promise chains in transformers.js 4.3.2.** `dist/transformers.web.js` serialises session creation and inference
   through two promise chains. After the first error a chain stays rejected, so every later load or inference fails with the same
   error (one corrupt model would disable the engine until the page is reloaded). The build rewrites
   `webInitChain = webInitChain.then(load)` → `webInitChain = webInitChain.catch(() => {}).then(load)` and
   `webInferenceChain = webInferenceChain.then(run)` → `webInferenceChain = webInferenceChain.catch(() => {}).then(run)`.
   Each target must occur exactly once or the build fails. The patched strings are recorded in `assets.json` → `uretim.yamalar`.
   Test H3 covers it (a corrupt ONNX twice, then a good model loads).
2. **One ORT build per flavor.** The imports `onnxruntime-web`, `onnxruntime-web/webgpu` and `onnxruntime-common` are all aliased to
   a single prebuilt ORT bundle (`ort.wasm.bundle.min.mjs` for `worker.js`, `ort.webgpu.bundle.min.mjs` for `worker.webgpu.js`) so
   that there is exactly one `Tensor` class in the worker.
3. `import.meta.url` is replaced with `self.location.href` (classic worker), and `</script` / `<!--` are escaped in the output so
   that the worker can be inlined into HTML.

At run time the worker additionally blocks every network API and points the ORT wasm path at a Blob (transformers.js would
otherwise put jsdelivr addresses there).

### Regenerating the dev models (optional)

```
pip install onnx onnxruntime numpy 'tokenizers==0.23.3'
python3 test/gen_models.py            # rewrites test/models + test/veri/aciklamalar.json
python3 test/gen_models.py --bench    # additionally test/bench-models (enc-e5small is 118 MB; not committed)
```
The committed fixtures were generated with onnx 1.24.0, onnxruntime 1.29.0, numpy 2.5.3, tokenizers 0.23.3. With the same versions
every file is regenerated byte-identically except `e5-tiny/tokenizer.json` and the `e5-tiny/expected.json` derived from it (the Unigram
trainer is not reproducible from run to run). Another onnxruntime version also changes the bytes of the three `model_quantized.onnx`
files (seen with 1.32.0) and with them their `expected.json`. A regenerated set is self-consistent, so the tests of this directory
pass either way, but those files will show up as modified. The kernel's end-to-end suite (`test/e2e.cjs`) reads `e5-tiny` too and
has checks whose outcome depends on what this random-weight model happens to output, so re-run it after regenerating.

### Benchmark (optional, not runnable from the repository alone)

```
python3 test/gen_models.py --only-bench
node test/bench.mjs --isci=1,2,3,4 --bekle=0.85      # --model=enc-e5small, --uzun=24, --yigin=1,8,16,32
```
`bench.mjs` needs the benchmark models above and Linux (`/proc`); it exits with a message when the models are missing.

## Third-party components

Read from `node_modules/*/package.json` and the license files of the installed packages.

| Package | Version | License | What ends up in `dist/` (and in the single HTML) |
|---|---|---|---|
| `@huggingface/transformers` | 4.3.2 | Apache-2.0 (`LICENSE`) | `dist/transformers.web.js`, patched as described above, bundled and minified into `worker.js` / `worker.webgpu.js` (`rt/enc/worker.js`) |
| `@huggingface/tokenizers` | 0.2.0 | Apache-2.0 | already inlined in `transformers.web.js` by its publisher, so part of the worker bundle |
| `@huggingface/jinja` | 0.5.10 (the copy inlined in `transformers.web.js`; the separately installed 0.5.13 is not used) | MIT | already inlined in `transformers.web.js`, so part of the worker bundle |
| `onnxruntime-web` | 1.31.0-dev.20260914-8d85527a0 | MIT (declared in `package.json`; the package ships no license file) | `dist/ort.wasm.bundle.min.mjs` bundled into `worker.js`; `dist/ort.webgpu.bundle.min.mjs` bundled into `worker.webgpu.js`; `dist/ort-wasm-simd-threaded.wasm` copied (`rt/enc/ort.wasm`); `dist/ort-wasm-simd-threaded.asyncify.wasm` copied (WebGPU flavor, same asset name) |

Installed but **not** shipped: `onnxruntime-common` 1.30.0 (aliased to the ORT bundle), `onnxruntime-node`, `sharp` and their
dependencies (Node-only dependencies of transformers.js), `esbuild` (build tool).

## Worker protocol (same as the spec)

main → worker `{id, op, args}` · worker → main `{id, ev:'ilerleme'|'bitti'|'hata', veri}`. Jobs run in order; `iptal` does not wait
in the queue. At start-up `{id:null, ev:'ilerleme', veri:{asama:'worker-hazir'}}` is sent once (can be ignored).

For `hata`, `veri = {kod, mesaj, ayrinti, yigin?}`. `mesaj` is Turkish. Codes: `IPTAL`, `ROL_YOK`, `VARLIK_YOK`
(`ayrinti.eksik` = file names), `WASM_YOK`, `TANIM`, `YUKLEME`, `GIRDI`, `GORSEL`, `CIKTI`, `BOYUT`, `CALISTIR`, `OP`, `ENC_HATA`.

| op | args | `bitti` data |
|---|---|---|
| `baslat` | `{varliklar:{ad:Blob}, ayar:{roller, cihaz?, yigin?, wasmAd?}}` | `{motor:'enc', surum, tjs, ort, ortTuru:'wasm'\|'webgpu', wasm:bool, crossOriginIsolated, cekirdek, gpu, roller:[ad], varlikSayisi}` |
| `varlikEkle` | `{varliklar:{ad:Blob}, roller?:{ad:tanim\|null}}` | `{varlikSayisi, roller}` |
| `yukle` | `{rol, tanim?, varliklar?}` | `{rol, id, tur, gorev, cihaz, cihazNedeni, dtype, boyut, azamiUzunluk, girdiler, ciktilar, uyari, yuklemeMs}` |
| `bosalt` | `{rol}` | `{bosaltildi}` |
| `gom` | `{metinler:[string], tur:'sorgu'\|'belge'\|null, rol='embed', secenek:{havuzlama, normalize, azamiUzunluk, onek, yigin, cikti, simgeButcesi}}` | `{veri:Float32Array(n×boyut), boyut, n, simge, ms}` (the buffer is transferred) |
| `gorselGom` | `{gorseller:[Blob\|ImageBitmap\|ImageData\|{veri,en,boy,kanal}], rol='imgEmbed', secenek:{havuzlama, normalize, yigin, cikti}}` | `{veri:Float32Array(n×boyut), boyut, n, olculer:[[en,boy]], piksel:[B,3,H,W], ms}` |
| `calistir` | `{model:rol, girdiler:{ad:{veri, boyut, tip}}, ciktilar?:[ad]}` | `{ciktilar:{ad:{veri:TypedArray, boyut, tip}}, ms}` |
| `simgele` | `{metinler, rol='embed', tur}` | `{ids:[[number]]}` |
| `durum` | `{}` | `{yuklu:[…], roller, gpu, bellek, ag:{engellenen, istekler}}` |
| `iptal` | `{hedefId}` | the target job ends with `hata {kod:'IPTAL'}` |

`ilerleme` data: `{biten, toplam}` (after every batch).

- `ayar.roller` may be **all** roles of the manifest (the kernel's `40_motor.js` sends it that way): only `embed`, `imgEmbed`
  and roles whose `tur` field is `onnx|statik|ham` are taken; `llm`, `ocr` are ignored.
- Model files can arrive in three ways: `baslat.varliklar`, `varlikEkle`, or `yukle.varliklar`. Models are loaded **lazily**
  (first `gom` / `gorselGom` / `calistir` / `yukle`). Missing file → `VARLIK_YOK` + names.
- File names do not have to be `m/<id>/<path>`; the common directory of the role's `dosyalar` list counts as the root. The name of
  the `.onnx` file is free (the worker maps it to the name transformers.js expects). With several `.onnx` files: `tanim.model`,
  then `tanim.dtype`, then `_quantized` (q8), then the first. Without `tokenizer_config.json` an empty configuration is made up.
- `iptal` is processed between batches. The token budget per batch is 512 (`simgeButcesi`), see "Measurements".

### Role definition (manifest): spec fields + optional extras

```jsonc
{ "id":"…", "tur":"onnx|statik|ham", "dosyalar":["m/…/config.json", "…"], "boyut":384,
  "onek":{"sorgu":"query: ","belge":"passage: "},
  // --- optional (all have defaults) ---
  "havuzlama":"mean|cls|son|hazir",   // text: mean; image: cls | mean | yama (mean excluding CLS) | hazir (pooler_output etc.)
  "normalize":true, "azamiUzunluk":512, "yigin":16, "simgeButcesi":512,
  "dtype":"q8", "model":"onnx/model_quantized.onnx", "cikti":"last_hidden_state",
  "cihaz":"wasm|oto",                 // 'oto'/'webgpu' = PERMISSION to use WebGPU; still only used if there is a real adapter
  "kes":256,                          // Matryoshka truncation: first N components + L2 again
  "gorev":"metin|gorsel",             // if it cannot be inferred (image if the role is 'imgEmbed' or preprocessor_config.json exists)
  "matris":{"dosya":"embeddings.bin","tip":"float32|int8|float16","boyut":256,"satir":0,"olcek":1,"tensor":"embeddings"}  // static only
}
```

If `boyut` is given and does not match the model output (and there is no `kes`) a `BOYUT` error is raised.

### Text embedding (`tur:'onnx'`)
`AutoTokenizer` + `AutoModel`. Every text is prefixed (`onek[tur]`), tokenized **without padding**, cut to `azamiUzunluk` (the last
special token is kept), sorted by token count, batched so that `yigin` × length ≤ `simgeButcesi`, run with padding + attention
mask, mask-weighted mean (or CLS / last token) is taken, L2-normalised and put back in the original order.
`token_type_ids` is fed with zeros if the graph has it (BERT) and not given otherwise (XLM-R / e5).

### Image embedding
`Blob` → `RawImage.fromBlob`; `ImageBitmap` / `ImageData` / raw pixels → `RawImage`; `AutoImageProcessor` (resize, crop, rescale,
normalise) → `AutoModel` → CLS / mean / patch mean over `last_hidden_state`; a 2-D output (`pooler_output`, `image_embeds`) is taken
as is, a 4-D feature map through a spatial mean. An `ImageBitmap` transferred to the worker is closed when the job finishes (the
client sends a copy of the caller's object).

### Generic `calistir` (`tur:'ham'`)
A single `.onnx` file, no `config.json` needed; `ort.InferenceSession` directly. `tip`: float32, float64, int32, int64, uint8,
int8, bool, … For `int64` a `BigInt64Array` **or** a number array can be given; an `int64` output comes back as `BigInt64Array`.
The session of a role loaded with `tur:'onnx'` can be used through `calistir` too.

### Static embedding (`tur:'statik'`, model2vec format)
`tokenizer.json` (+ optional `tokenizer_config.json`, `config.json{normalize}`) + a matrix: `embeddings` inside `*.safetensors`
(F32 / F16 / F64 / **I8**), optional `weights` (per-token weight) and `mapping` (token → row); or a raw `.bin` +
`matris:{tip, boyut}`. Tokenization with the transformers.js tokenizer (no special tokens), then the model2vec order: drop unknown
tokens → cut to `azamiUzunluk` → mean → L2. A zero vector if no token is left. An int8 matrix stays int8 in memory.
**Does not need the ORT wasm** (`baslat` works without the wasm).

### Device
`wasm` by default, single thread. WebGPU is only chosen if (1) the role or `ayar.cihaz` is `'oto'` / `'webgpu'`, (2) the worker was
built with the WebGPU-capable ORT (`worker.webgpu.js`), (3) `requestAdapter()` returns a non-fallback adapter (not
`isFallbackAdapter`). Otherwise `wasm`, with a Turkish reason in the `cihazNedeni` field. If loading with WebGPU fails it falls
back to wasm (`uyari` field). If the manifest does not allow it the GPU is never probed.

## Client (`client.js`)

```js
import { encIstemci } from './client.js';
const enc = encIstemci({
  workerKod,              // Blob | string | () => Promise<Blob|string>      ('rt/enc/worker.js')
  varliklar,              // {ad: Blob} | () => Promise<{…}>                 (goes to 'baslat'; at least 'rt/enc/ort.wasm')
  varlikAl,               // (ad) => Promise<Blob>   the model files of a role are requested from here on first use (optional)
  roller,                 // manifest.roller
  ayar: { havuz, havuzEsik: 64, parca: 32, onbellek: true, onbellekMB: 64, bosKapatMs: 60000, bellekMB: 1536, cihaz, yigin }
});
// or over the engine manager's single channel (NO pool, cache present):
const enc2 = encIstemci({ gonder: (op, args, sec) => YZ…cagir('enc', op, args, sec), varlikAl, roller });
```

| Method | Returns |
|---|---|
| `gom(metin\|metinler, {tur, rol='embed', sinyal, ilerleme, onbellek, havuzlama, normalize, azamiUzunluk, onek, yigin})` | `Float32Array[]` (a single `Float32Array` for a single text), L2-normalised, in input order |
| `gorselGom(gorsel\|gorseller, {rol='imgEmbed', sinyal, ilerleme, havuzlama, normalize})` | `Float32Array[]` (Blob, ImageBitmap, Canvas, HTMLImageElement, ImageData) |
| `calistir(rol, girdiler, {ciktilar, sinyal})` | `{ciktilar, ms}` |
| `simgele(metinler, {rol, tur})` | `number[][]` |
| `yukle(rol[, tanim])` | model info; if `tanim` is given the role is (re)defined |
| `isit(rol, n)` | opens n workers and loads the model into all of them → `{isci, model}` |
| `durum()` (synchronous) | `{havuz:{azami, bellekMB, rolAzami, acik, aciliyor, mesgul, bekleyen}, onbellek:{adet, bayt, azamiBayt, isabet, iska}, roller, yuklu, olcum, baslat}` |
| `isciDurum()` | the `durum` reply of every worker (network log included) |
| `kucult(n=1)`, `kapat()`, `onbellekTemizle()`, `rolTanimla(rol, tanim)` | |

`ilerleme({biten, toplam, hesaplanan, onbellekten})`. Cancellation: `sinyal` (AbortSignal) → `AbortError`, `kod:'IPTAL'`.

**Pool.** N workers; see "Encoder tuning round" at the end for the current defaults (the numbers in this paragraph and in the
code example above are the earlier ones: `min(4, hardwareConcurrency − 1)`, at most 2 if `deviceMemory ≤ 4`). Each worker loads
its own wasm instance and its own session (no SharedArrayBuffer needed). The first worker opens on first use; the others only open
when a call has `havuzEsik` (64) or more texts **to compute** and the memory budget (`bellekMB`, see "RAM") allows it. Static roles
always run on a single worker. Texts are sorted by length and split into jobs of `parca` (32); a worker that becomes free pulls the
next chunk. If a worker cannot be opened the pool shrinks and the job goes on; the job of a crashed worker is handed to another
worker once. After `bosKapatMs` (60 s) of idleness the surplus workers are closed and one stays warm.

**Cache.** LRU, byte-bounded (default 64 MB ≈ 41,000 vectors of dimension 384). Key: role + model id + role version + `tur` +
options + digest of the text (two independent 53-bit hashes + length; the text itself is not stored). Repeated texts within one
call are computed once. The returned vectors are independent copies (modifying them does not corrupt the cache).

## Check results (run)

`node test/test.mjs` → **65 checks, 0 failed**; `node test/test.mjs --gpu` → **66 checks, 0 failed** (during development; after the
repository was prepared the default suite was re-run: 65/65). Highlights:

- BERT shape (WordPiece, `token_type_ids`) and e5 shape (XLM-R, Unigram, no `token_type_ids`): token ids identical to Python
  `tokenizers`; the mean / cls / normalize:false / `azamiUzunluk=8` embeddings differ from Python onnxruntime by at most
  **6e-8..1.2e-7** (5 texts padded in one batch ↔ one by one unpadded in Python). The `query: ` / `passage: ` prefixes are applied.
- Image: 300×200 flat-colour PNG Blob → processor → CLS / mean / patch embeddings within ≤ 1.6e-7 of Python; 9 mixed images
  (ImageBitmap, canvas, ImageData, Blob; 3 chunks) correct with the order preserved; q8 (ConvInteger) works; corrupt image → `GORSEL` error.
- `calistir`: a two-output graph with float32 + int64 inputs, and a raw `[2,3,32,32]` tensor into the ViT graph, within ≤ 1.2e-7 of Python.
- Static: float32 / int8 safetensors, float16 + `weights`, raw `.bin` (float32, int8) within ≤ 4.5e-8 of numpy; without the ORT wasm.
- Pool: 3 workers, fp32 result same as a single worker (≤ 1e-5 threshold); LRU 600/600 hits on the second call (~2 ms); a repeated
  text is computed once; byte limit; the pool dropping to 1 worker under the memory budget; concurrent calls; cancellation (a
  6,000-text job was cut at the 336th text in one run); reopening after `kapat()`.
- Errors: no role, missing file, corrupt ONNX (twice) **and then a good model loads** (the chain patches work), dimension
  mismatch, corrupt safetensors, no worker code.
- External-channel mode (mock of the kernel manager: one worker, at `baslat` only `rt/enc/*` + all manifest roles): works; when the
  manager reopens the worker the client reloads the model by itself.
- Device: wasm by default; `cihaz:'oto'` + wasm-only build → wasm; with `--gpu`, WebGPU-capable build + SwiftShader (fallback)
  adapter → wasm, reason: "yalnız yazılımsal (yedek) WebGPU bağdaştırıcısı var" (only a software / fallback WebGPU adapter is present).
- Network: only the document request; 0 aborted requests; the workers' `engellenen` log is empty. No violation under the strict
  CSP of the page (`default-src 'none'; script-src 'unsafe-inline' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'`).

## Measurements (run)

Machine: 4 vCPU (Intel Xeon 2.1 GHz class virtual machine), 15 GB RAM, headless Chromium, single-threaded wasm, `file://`, network off.
**The machine was shared with other build jobs during the measurement**; for that reason every row also gives the idle CPU ratio
before the measurement and the number of cores the renderer process could really use. `texts/CPU-s` (texts per CPU second spent by
the renderer) is the column least affected by the sharing. The raw result files of these runs are not part of the repository.

### Throughput: MiniLM-L6 shape q8 (6 layers, 384 hidden, 30,522 vocabulary rows, 22.7 MB file), 5,000 short Turkish bank transaction descriptions

The texts are `test/veri/aciklamalar.json` (5,000 unique, synthetic, e.g. "GİDEN EFT HÜSEYİN DEMİR TR86… AVANS"). The tokenizer is
a 4,000-word WordPiece trained on this corpus: **11 tokens per text on average** (min 6, max 20). A real multilingual tokenizer
splits these texts into more pieces (29 in the e5 row below); texts/s drops accordingly on a real model. Batch 16, chunk 32, cache
on (the first pass is all misses).

Series A: machine nearly idle (taken from console output; its raw JSON was not kept):

| workers | texts/s | time | speed-up | texts/CPU-s | cores used | idle CPU before |
|---|---|---|---|---|---|---|
| 1 | **160** | 31.3 s | 1.00× | 154 | 1.04 | 1.00 |
| 2 | **286** | 17.5 s | 1.79× | 139 | 2.05 | 0.99 |
| 3 | **432** | 11.6 s | 2.70× | 147 | 2.93 | 0.99 |
| 4 | **593** | 8.4 s | 3.71× | 152 | 3.90 | 0.58 |

Series B: one core busy in another process from start to end:

| workers | texts/s | time | speed-up | texts/CPU-s | cores used | idle CPU before |
|---|---|---|---|---|---|---|
| 1 | 118 | 42.5 s | 1.00× | 114 | 1.03 | 0.75 |
| 2 | 238 | 21.1 s | 2.02× | 118 | 2.01 | 0.75 |
| 3 | 399 | 12.5 s | 3.39× | 138 | 2.89 | 0.73 |
| 4 | 362 | 13.8 s | 3.08× | 123 | 2.94 | 0.75 |

Reading: throughput per CPU second does not drop with the number of workers, i.e. the pool scales close to linearly with the number
of free cores (A: 3.7× with 4 workers). With one core busy, the 4th worker gains nothing and is even worse than 3 (B); this is the
reason the default is `cores − 1`. Earlier series taken under heavier load were much worse (e.g. 3 workers 153 to 277 texts/s);
those numbers measured the state of the machine and were discarded. Single-worker speed varied between 118 and 182 texts/s across
all runs.

Cache: the second call with the same 5,000 texts takes **15 to 35 ms** (all hits; 7.3 MB of cache). Warm-up (opening the worker +
compiling the wasm + session): 1 worker 0.47 to 0.56 s, 3 workers 0.70 to 0.82 s, 4 workers 0.87 to 1.0 s. Batch size (1 worker,
1,000 texts, under load): batch 1 → 140, 8 → 178, 16 → 177, 32 → 183 texts/s; the default was left at 16.

### RAM (renderer process RSS, `/proc`; workers are threads of this process; the page heap was garbage-collected before every sample)

The benchmark page itself (no worker): 93 to 97 MB.

| model | workers | model loaded | peak while running | after the job | all Chromium processes |
|---|---|---|---|---|---|
| MiniLM-L6 shape q8, 22.7 MB | 1 | 246 MB | 333 MB | 249 MB | 512 MB |
| | 2 | 354 MB | 447 MB | 363 MB | 627 MB |
| | 3 | 460 MB | 540 MB | 433 MB | 696 MB |
| | 4 | 568 MB | 675 MB | 600 MB | 865 MB |
| e5-small shape q8 (12 layers, 384 hidden, 250,037 vocabulary rows), 117.8 MB | 1 | 604 MB | 703 MB | 615 MB | 970 MB |
| | 2 | 1,071 MB | 1,168 MB | 1,085 MB | 1,439 MB |
| | 3 | 1,535 MB | 1,631 MB | 1,560 MB | 1,914 MB |

So **per worker** roughly: MiniLM shape **+107 MB** (first worker +153 MB), e5-small shape **+465 to 507 MB**: 4 to 4.7 times the
`.onnx` file, and it is not given back when the job finishes (the wasm heap does not shrink). The client therefore limits the pool
with a memory budget: an estimate of `4.5 × .onnx bytes + 60 MB` per worker, budget `ayar.bellekMB` (1,536 at the time of this
measurement, 768 if `deviceMemory ≤ 4`; see "Encoder tuning round" for the current defaults). On an e5-small-class model this means
**2 workers** with the default settings; on a MiniLM-class model the limit does not kick in. The "all processes" column includes
50 to 190 MB of Blobs of the benchmark page (in the browser process).

Throughput on the e5-small shape (same texts, 29 tokens per text on average with the `passage: ` prefix; 600 texts): 1 worker 22.3,
2 workers 42.9, 3 workers 67.7 texts/s (idle CPU before 0.75).

### Long texts and cancellation latency

Texts cut to 512 tokens, 1 worker: MiniLM shape ~1.7 texts/s, e5-small shape ~0.9 texts/s. Because cancellation is processed
between batches, the longest batch time is the cancellation latency; the kernel kills the worker if it gets no reply within
4,000 ms (`iptalBekle`). Longest batch measured: budget 2048 → 2.8 s (MiniLM) / **4.1 s (e5-small; exceeds the limit)**;
1024 → 1.2 / 3.0 s; **512 (made the default) → 0.72 / 1.44 s**. The contribution of a large batch to throughput on long texts was
too small to count as measured. On a slower processor a single 512-token text can still take a few seconds; `azamiUzunluk` should
be lowered there.

### Static embedding

48-dimensional, 203-row test matrix, single worker, 20,000 short texts without cache: **11,000 to 36,000 texts/s** from run to run
(depending on machine load). Not measured at a real size (e.g. 256 dimensions, 30 to 250 thousand rows).

### Sizes

| | raw | gzip | gzip + base64 (in the HTML) |
|---|---|---|---|
| `worker.js` | 0.49 MB | 0.14 MB | 0.19 MB |
| `ort-wasm-simd-threaded.wasm` | 13.60 MB | 3.52 MB | 4.70 MB |
| `worker.webgpu.js` | 0.53 MB | 0.16 MB | 0.21 MB |
| `ort-wasm-simd-threaded.asyncify.wasm` | 25.62 MB | 6.32 MB | 8.42 MB |

(MB = MiB.) If the kernel's payload format does not use gzip, the cost in the HTML is raw base64: 19.0 MB / 35.8 MB.

## Deviations from the spec / things to know

1. **The pool and the kernel's engine manager.** `core/src/40_motor.js` opens one worker per engine. Originally the pool could
   therefore only be used in the `encIstemci({workerKod, varliklar, varlikAl, roller})` mode (the client opens the workers); in
   `gonder` mode everything works, but with one worker. This is resolved by the mixed mode, see "Integration notes".
2. **The worker's `gom` / `gorselGom` reply is one flat `Float32Array`** (`{veri, boyut, n}`), not `Float32Array[]`; splitting into
   an array is done by `client.js`. Anyone calling the worker directly must know this.
3. **Optional fields were added to the manifest role** (above) and `tur:'ham'` (generic ONNX graph) was defined.
4. **`dist/worker.js` is wasm-only ORT** (contains no WebGPU code; 14.3 MB wasm). If WebGPU is wanted, `worker.webgpu.js` + the
   asyncify wasm must be embedded under the same asset names (+12.6 MB raw, +2.8 MB gzip). An earlier prototype had measured the CPU
   speed of the two builds as equal; it was not measured again here.
5. **q8 embeddings depend on the batch composition.** In a dynamically quantized graph the same text gives a very slightly
   different vector depending on the texts next to it (on the test model at most ~5e-4..6e-4 per component; no difference in
   fp32). Irrelevant for cosine similarity, but "bit-identical" must not be expected; the cache keeps the first one computed.
6. The error `veri` is an object (`{kod, mesaj, …}`), not a string; the cancellation code is `IPTAL` (compatible with the kernel's `workerHatasi`).
7. The version is read from `../../core/version.js` if present, otherwise from `package.json`.

## Not verified

- **Real models** in this engine's own suite (multilingual-e5-small, DINOv2-small, a real model2vec file). Only hand-built graphs
  ran here (see "Encoder tuning round" for the manual runs with real models); the operator coverage of real exports, `.onnx_data`
  external data files (the code path exists, not tried) and the behaviour of real `tokenizer.json` files (e.g. XLM-R's
  `Precompiled` normalizer) are not covered by the suite.
- **WebGPU on a real GPU.** Only a software adapter was available; the "real adapter → webgpu" branch never ran.
- Pixel equivalence of image preprocessing (resize interpolation) with Python/PIL: only compared with flat-colour images
  (independent of resizing).
- The model2vec `mapping` tensor (vocabulary quantization): code exists, no test.
- Handing a job to another worker after a worker crash: code exists, not tried because a crash could not be provoked.
- Windows / Edge; the pool shrinking on a low-memory machine (`deviceMemory`).

## Integration notes

- **Mixed mode added** (`client.js`): `encIstemci({gonder, workerKod, varliklar, varlikAl, roller})`: the first worker is the
  external channel (the kernel's engine manager; `YZ.durum()`, `YZ.yukle/bosalt` and idle shutdown go through it), and for jobs of
  ≥ `havuzEsik` (64) texts the client opens extra workers. With `gonder` only, the old behaviour (one worker). This resolves
  deviation 1.
- Measurement (kernel end-to-end test, dev model e5-tiny, 4 cores): 300 texts in 0.37 to 0.42 s, 3 workers open. Once with the real
  multilingual-e5-small q8 (118 MB): 200 short texts ≈ 70 texts/s, the memory budget reduced the pool to 2 workers; renderer RSS
  ≈ +590 MB for the single worker, ≈ +560 MB for the second.

## Fix round (tester findings)

- **Long text**: before handing it to the tokenizer, the worker trims the text to `max(4096, azamiToken × 24)` characters (the
  model was dropping everything after `azamiToken` anyway); "Maximum call stack size exceeded" on texts of 100,000+ characters is
  gone (156,000 and 2,000,000 characters were tried). Errors that carry no code come back with a Turkish message, the original
  message is in `ayrinti`; the same for an image that cannot be decoded.
- The `gom` input is validated: `Error{kod:'GIRDI'}` if it is not a text or an array of texts / if the array has a non-text item.
  If the role is undefined, `ROL_YOK` without opening a worker.
- `rolTanimla(rol, null)` removes the role; when a definition changes, the cached role info and the asset promises are dropped
  (the kernel calls it when the `manifest` changes) → `YZ.gomucu.rolAyarla('embed', …)` takes effect without a reload.

## Encoder tuning round: measurement with real models and pool defaults

Real `multilingual-e5-small` q8 (118 MB) and `dinov2-small` q8 (24.5 MB), headless Chromium, `file://`. The detailed results of
this round are not part of the repository.

| workers | texts/s | peak PSS (idle) | images/s | image peak PSS |
|---|---|---|---|---|
| 1 | 32.5 | 1,092 MB (830) | 1.43 | 663 MB |
| 2 | 37.1 | 1,709 MB (1,332) | 1.60 | 938 MB |
| 3 | 34.5 | 2,379 MB (1,834) | 1.26 | 1,183 MB |
| 4 | 36.3 | 3,019 MB (2,256) | 1.34 | 1,397 MB |

The machine was full of other jobs during the measurement (load average ≈ 9 on 4 cores): **the speed columns do not show the
scaling, they are a lower bound**; the memory columns are valid: ≈ 640 MB peak per e5-small worker (≈ 475 MB idle), ≈ 245 MB per
DINOv2-small worker.

Client defaults (these replace the earlier "1536 MB / min(4, cores−1)" information above):
- `bellekMB` = **1280** (`navigator.deviceMemory ≤ 4` → 700); worker cap `min(3, cores − 1)` (`deviceMemory ≤ 4` → 2); estimate
  `4.5 × .onnx + 60 MB`. Result: 2 text workers on an 8 GB machine (≈ 1.3 GB), 1 on a 4 GB machine.
- Order of precedence of the settings: `ornek.ayarla({bellekMB, havuz, havuzEsik})` (run time; `null` → back to the default;
  surplus workers close immediately if idle) > the page's `YZ.ayar.enc` > the manifest's `ayar.enc` > `kur.ayar` > default.
  `durum().havuz` = `{azami, bellekMB, esik, cihazBellekGB, rolAzami, …}`. All three ways were verified in a kernel with real models.
- `node test/test.mjs` was run again at the end of this round: 65 checks, 0 failed.
