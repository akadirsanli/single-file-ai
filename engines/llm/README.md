# engines/llm: LLM engine (wllama 4.1.0 / llama.cpp WASM, GGUF)

Single thread, `file://`, zero network. Chat (GGUF chat template, streaming, cancellation), schema-constrained extraction (`cikar`),
visual question answering with an mmproj, embedding mode, LoRA adapters, context trimming, prompt cache, unloading and speed measurement.

Everything called "measured" below was run here in Playwright Chromium (HeadlessChrome 159), on `file://`, with the network off
(`route abort` + `setOffline`), on a 4-vCPU Xeon Linux VM. Other jobs were running on the same machine at the same time, so the timings
are noisy. Nothing was run on Windows or Edge. What was not run is listed under "Not verified".

Identifiers, wire fields, error codes and the user-facing error messages are Turkish (the project was developed in Turkish); they are
part of the public interface and are kept as they are.

## Files

| Path | What |
|---|---|
| `dist/worker.js` | ONE classic-worker IIFE (about 136 kB; wllama JS + the engine). No `import` / `import.meta`, can be inlined. Generated. |
| `dist/wllama.wasm` | llama.cpp wasm, 10.13 MB (JSPI + relaxed SIMD). The Emscripten JS glue is inside the wasm. **Required.** Generated. |
| `dist/wllama-compat.wasm` | Asyncify build, 16.84 MB. **Optional** (`zorunlu:false`). Generated. |
| `dist/assets.json` | `{motor, surum, isci, varliklar:[{ad:'rt/llm/…', dosya, boyut, sha256, tur, zorunlu}]}`; `core/build` scans it. Generated. |
| `client.js` | Main-thread client. ES module without imports. Exports: `llmIstemci`, `llmMotorTanimi`, `cikarIstemi`, `semaOzeti`. |
| `src/` | `worker.js`, `gguf.js` (GGUF header reader / patcher), `json.js` (repair of truncated JSON) |
| `build.mjs` | `node build.mjs` → `dist/` |
| `test/` | `page.html` + `page.js` (test page template and script), `build-test.mjs` → `test/out/test.html` (single-file test page, about 38 MB), `test.mjs` (Playwright), `models/tiny-tr-lora.gguf` (random LoRA fixture, 38 kB) |
| `tools/` | `make_models.sh` (test models), `make_lora.py`, `make_random_gguf.py` / `make_random_mmproj.py` (random-weight models with real shapes) |

`dist/`, `node_modules/` and `test/out/` are not committed.

## Build and test from a fresh clone

```
cd engines/llm
npm ci                # exact versions from package-lock.json
node build.mjs        # → dist/worker.js, dist/wllama.wasm, dist/wllama-compat.wasm, dist/assets.json
npm test              # = node build.mjs && node test/build-test.mjs && node test/test.mjs      57 checks, about 15 s
```

Requirements: Node.js with npm (built and tested here with Node.js v22.24.0; older versions were not tried), and for the tests a `playwright` package with Chromium that Node can resolve (for example through
`NODE_PATH`); Playwright is not a dependency of this package.

The build is deterministic: with the pinned dependencies, `npm ci && node build.mjs` in a clean copy of this directory produced
byte-identical files (compared by SHA-256). `assets.json` records the size and SHA-256 of every asset.

The default test suite needs only files that are in the repository: the trained toy model `models/dev-src/tiny-tr.gguf` (1.4 MB, with
its reference outputs `tiny-tr.ref.json`) at the repository root, and `test/models/tiny-tr-lora.gguf`.

Optional, not runnable from the repository alone:

```
tools/make_models.sh --buyuk       # 78 MB random-weight model + 104 MB random mmproj into test/models (about 1 min)
node test/test.mjs --buyuk         # + speed and vision sections, about 6 min
```
`make_models.sh` needs `python3` with `gguf` + `numpy` (it creates a venv under `tools/venv` if they are missing) and, for `--buyuk`,
access to github.com (vocabulary-only GGUFs from the llama.cpp repository). `test.mjs --buyuk` exits with a message if the two files
are missing. The last complete `--buyuk` run during development was 64/64; it was not re-run after the repository was prepared.

### Build-time and run-time changes to vendored code

- **No file under `node_modules` is patched.** `build.mjs` bundles `src/worker.js` together with `@wllama/wllama/esm/index.js` into one
  IIFE (esbuild, minified, `legalComments: 'none'`), copies the two wasm files, and escapes `</script` and `<!--` in the bundle so that
  it can be inlined into HTML. It warns if the bundle contains `import.meta` or a dynamic `import(` outside a string.
- **The wllama compat-wasm CDN fallback is disabled.** By default wllama downloads its compat (asyncify) wasm from a CDN when the browser
  lacks JSPI. `src/worker.js` calls `setCompat({wasm: <blob URL>})` when `wllama-compat.wasm` is embedded and `setCompat(null)` when it
  is not, so the engine never makes a network request.
- **Module worker → classic worker.** wllama starts its inner worker as a module worker, which cannot be started on `file://`.
  `src/worker.js` wraps `Worker` so that the inner worker is started as a classic Blob worker.

## Third-party components

Read from `node_modules/*/package.json` and the license files of the installed packages.

| Package | Version | License | What ends up in `dist/` (and in the single HTML) |
|---|---|---|---|
| `@wllama/wllama` | 4.1.0 | MIT (`LICENCE`: Copyright (c) 2024 Xuan Son NGUYEN) | `esm/index.js` bundled and minified into `worker.js` (`rt/llm/worker.js`); `esm/wasm/wllama.wasm` copied as `wllama.wasm` (`rt/llm/wllama.wasm`) |
| `@wllama/wllama-compat` | 4.1.0 | MIT (declared in `package.json`; the package ships no license file) | `wasm/wllama.wasm` copied as `wllama-compat.wasm` (`rt/llm/wllama-compat.wasm`, optional) |
| llama.cpp (compiled into both wasm files by the wllama project) | as built by wllama 4.1.0 | MIT (upstream project license; not restated inside the npm packages) | part of the two wasm files |

`esbuild` (MIT) is a build tool only; no esbuild code is shipped.

## Connecting to the kernel (run)

Follows the convention of `core/src/60_istemci.js`: `llmMotorTanimi()` → `YZ.motor.tanimla('llm', …)`, `llmIstemci({gonder, …, YZ})` →
`YZ.sohbet / YZ.cikar / YZ.gor`. In the HTML produced by `core/build/build.mjs --mod=tam` (output written to a temporary directory),
`YZ.sohbet` (streaming, 54 chunks), `YZ.cikar` and cancellation mid-stream worked; with the kernel's CSP there were 0 external requests
and 0 CSP errors.

`llmMotorTanimi()` returns:
```js
{ roller: ['llm'], sirali: false, iptalBekle: 20000,
  varliklar(manifest, YZ) → { 'rt/llm/wllama.wasm', ['rt/llm/wllama-compat.wasm' only if YZ.varlik.var(…)], rol.dosya | rol.dosyalar, rol.mmproj, rol.lora },
  ayar(manifest) → manifest.roller.llm }
```
`sirali:false`: the worker does its own queueing (one slot), so that `iptal` and `durum` can cut in.

## Worker protocol

As in the spec: main → `{id, op, args}`, worker → `{id, ev:'ilerleme'|'parca'|'bitti'|'hata', veri}`.
Error: `veri = {kod, mesaj (Turkish), ayrinti?}`; cancellation: `{kod:'IPTAL', ad:'AbortError'}`.

| op | args | `bitti` data |
|---|---|---|
| `baslat` | `{varliklar:{ad:Blob}, ayar}` | output of `durum()`. `ilerleme`: `{asama:'hazirlik'|'calisma-zamani'|'model'|'kalibrasyon'|'hazir', oran, ileti}` |
| `sohbet` | `{mesajlar, secenek}` | see below. `parca`: `{metin, tur:'metin'|'dusunce'|'sifirla'}`; `ilerleme`: `{asama:'istem', oran, islenen, toplam}` |
| `tamamla` | `{istem, secenek}` (no template; `secenek.dilbilgisi` = GBNF) | `{metin, tokenSn, bitis, iptal, token, sure}` |
| `gom` | `{metinler, secenek:{normalize}}` | `{vektorler:Float32Array[], boyut, token, kirpilan, tokenSn, sure}` (buffers are transferred) |
| `olc` | `{istemToken=128, uretimToken=32}` | `{mod, istemTokSn, uretimTokSn, istemToken, uretimToken, istemMs, uretimMs, yuklemeMs, uyumlu, n_ctx}` |
| `tokenle` | `{metin, liste?}` | `{adet, tokenler?}` |
| `durum` | – | `{yuklu, bosaltildi, mod, n_ctx, n_ctx_egitim, boyut, gorsel, gorselSinir, lora, uyumlu, asenkronDosya, ortam:{jspi, gevsekSimd, webgpu, capraz}, sablonYuku, onbellek, sonHiz, libllama, …}` |
| `bosalt` | – | `{yuklu:false}`: evicts the model from memory; **on the next job it reloads by itself with the same assets** |
| `iptal` | `{hedefId}` | `{bulundu}` |

**`ayar`** = `manifest.roller.llm` (if the kernel default `{roller, surum}` arrives, `roller.llm` is taken from inside it):
`dosya` | `dosyalar` (split GGUF), `mmproj`, `lora` (`'name'` | `{dosya, olcek}` | array), `n_ctx` (cannot exceed the training context), `sablon`
(`'gguf'` = the one in the file; any other value is passed to llama.cpp as `chat_template`: Jinja text or a built-in name).
Extra (optional): `mod:'uretim'|'gomme'` (from the GGUF header if absent), `havuz`, `gorsel:{azamiKenar:512, azamiKaro:4, azamiToken, tokenTahmini}`,
`n_batch` (64), `onbellekKaydirma` (32), `anlikKayit` (true), `tohum`, `gpu` (true → WebGPU layers; not tried),
**per-model defaults**: `varsayilan:{…sohbet/gor options}`, `varsayilanCikar:{…cikar options}`, `dusunme` (false), `gorsel.yol` (`'oto'`); details below under "Per-model defaults",
`ham:{…wllama LoadModelParams}`, `gunluk`, `jspiGizle` (testing only).
If `ayar.dosya` is not given, all assets with a `.gguf` extension are taken and their roles (model / mmproj / LoRA) are read from the GGUF header.

**Runtime selection** (in the worker, at `baslat`): JSPI + relaxed SIMD → `wllama.wasm`; if one is missing and the compat wasm was provided →
`wllama-compat.wasm`; if it was not provided and relaxed SIMD is available → `wllama.wasm` with synchronous file reads; otherwise `LLM_TARAYICI`.

## Client (`client.js`)

```js
const llm = llmIstemci({ gonder })                               // kernel: gonder(op, args, {parca, ilerleme, sinyal, transfer}) → Promise
const llm = llmIstemci({ workerKod: Blob|string, varliklar: {ad:Blob} | () => Promise<…>, ayar })   // standalone: opens its own worker, lazy 'baslat'
// optional: oku (or YZ) → OCR fallback for gor()

llm.sohbet(mesajlar, sec)        → {metin, tokenSn, bitis:'bitti'|'uzunluk'|'iptal', iptal, token:{istem, onbellekten, islenen, uretilen, geriYuklenen},
                                    istemTokSn, sure:{toplamMs, ilkParcaMs, istemMs, uretimMs}, baglam:{n_ctx, atilanIleti, kirpildi, sistemKirpildi}, dusunce?}
llm.cikar(metin, sema, sec)      → object
llm.cikarAyrinti(metin, sema, sec) → {nesne, ham, onarildi, yenidenDenendi, eksik:[…], + chat fields}
llm.gor(gorsel|gorseller, soru, sec) → chat fields + {yol:'vlm'|'ocr'|'ikisi', okunan?, gorseller?:[{genislik, yukseklik, asilGenislik, asilYukseklik, bayt}], sure.gorselHazirlikMs, sure.okumaMs}
                                   sec.yol: 'oto' (default) | 'ocr' | 'vlm' | 'ikisi'   (see "Image path" below)
llm.gom(metin|metinler, {normalize, ayrinti}) → Float32Array[]
llm.tamamla(istem, sec) · llm.olc({istemToken, uretimToken}) · llm.tokenSay(metin) · llm.durum() · llm.bosalt() · llm.baslat() · llm.bilgi()
cikarIstemi(metin, sema, {talimat, ornekler:[{metin, cikti}], semaOzetiYaz}) → messages      semaOzeti(sema) → short Turkish field list
```
`mesajlar`: `[{rol:'sistem'|'kullanici'|'asistan', icerik, gorseller?:[Blob|ImageBitmap]}]` (`role/content` and the English role names are accepted too).
`sec` (sohbet/cikar/gor): `parca(t)`, `dusunce(t)`, `sifirla()`, `ilerleme(p)`, `sinyal`, `azamiToken` (512; gor 256), `sicaklik` (0.7; cikar 0),
`ustP`, `ustK`, `asgariP`, `tekrarCezasi`, `tohum`, `durdur`, `onbellek` (true), `onbellekAnahtar`, `loraOlcek:[…]`, `gorsel:{azamiKenar}`, `ham:{…llama-server fields}`.
`cikar` additionally: `talimat`, `ornekler`, `semaOzetiYaz`, `mesajlar` (ready-made messages; skips the prompt builder).

Output of `cikarIstemi` (measured example): system = instruction + "Yalnızca JSON yaz…" + one line per field under `Alanlar:`
(`- kategori: MAAS | KIRA | …`, `- tutar: tam sayı (>= 0)`), then the examples as user/assistant pairs, then the text.

## Behaviour (measured)

- **Correctness**: tiny-tr, the GGUF's own Jinja template, temperature 0 → 12/12 outputs byte-identical to the Python reference.
- **Streaming / cancellation**: the concatenation of the chunks equals the result text. Cancelling during generation returns in 2 ms. Cancelling while the
  prompt is being evaluated is noticed at a batch boundary (`n_batch` 64): about 0.3 to 0.6 s (with wllama's default batch it took 22 s on a 1348-token prompt;
  no speed difference was seen: 60 → 62 tok/s). A queued job that is cancelled never starts.
- **cikar**: `response_format: json_schema` (llama.cpp schema → GBNF). At temperature 2.0 with nonsense input, 25/25 valid and schema-conforming; nested
  arrays / objects work. If the output is cut at the token limit: one retry with twice the allowance, as far as the context permits; if it is still cut, the
  longest valid prefix is closed and the missing required fields are set to `null` (`onarildi`, `eksik`). So `cikar` always returns an object;
  **in a truncated output fields can be null**.
- **Prompt cache**: on the next turn of the same conversation only the new part is evaluated (135M model, 2nd turn: 468 of 905 tokens from the cache).
  In `cikar`, the instruction + examples prefix: 235 of 254 tokens from the cache (4.5 to 5.3 s → 1.6 to 2.4 s).
  When different conversation kinds alternate (`onbellekAnahtar`; for cikar it is derived from the schema + prefix) the slot state is saved and restored
  (at most 4 snapshots, 64 MB each): with two alternating prefixes, 60 to 64 tokens came from the cache every time.
- **Context**: prompt tokens are counted (the template overhead is measured at load with two small prompts). If the prompt does not fit, system messages and
  the last message are kept and the oldest turns are dropped (down to 70% of the budget); the cut position is remembered, and with `n_cache_reuse` the KV of
  the remaining turns is shifted. n_ctx 2048, about 440 tokens per turn, 14 turns: a cut every 2 turns, and on the cut turns 911 of 1348 tokens from the
  cache. A single message longer than the context is trimmed keeping its head and tail; the system message is shortened if it exceeds 40% of the budget and
  dropped if there is no room for 16 tokens (`sistemKirpildi`).
- **Embedding mode**: `Float32Array[]`, L2-normalised; text longer than the context is trimmed. A load is either generation or embedding; `LLM_MOD` in the wrong mode.
- **tamamla + GBNF**: 5/5 outputs matched the pattern `KARAR: (ONAY|RED|INCELE) SKOR: dd` (temperature 1.5).
- **LoRA**: `lora_adapters` at load; a random adapter changed the output, `loraOlcek:[0]` gave the base output back.
- **Compat wasm**: tested by hiding JSPI in the worker: the asyncify build gave the same output (about 170 to 300 tok/s on tiny-tr, about 400 to 1300 on the
  main build); without the compat wasm the main wasm ran with synchronous reads.
- **Speed** (`olc`, SmolLM2-135M-shaped Q4_K, random weights, 78 MB): prompt 53 to 86 tok/s, generation 22 to 29 tok/s, load 1.9 to 3.3 s.
- **Vision** (same model + SmolVLM-256M-shaped Q8 mmproj, 104 MB): `clip.vision.preproc_image_size` in the mmproj header was rewritten 2048 → 512
  (in memory, without copying the file); a 1600×1200 canvas was shrunk to 512×384 → 143 image tokens, **23 to 36 s to the first chunk**.
  Cancelling during image encoding was only noticed when the tile finished (12.5 s).

## Deviations from the spec / things to know

1. **Nested worker.** `dist/worker.js` is a single classic Blob worker, but wllama runs the wasm in a second Blob worker that it opens itself (converted to
   classic). The CSP must allow: `worker-src blob:`, `connect-src blob:` (the wasm is compiled via `fetch(blob:)`), `script-src 'wasm-unsafe-eval' blob:`.
   Verified on `file://` with the CSP of the test page and of the kernel.
2. **Cancellation.** `sohbet` / `gor` / `tamamla` do not reject on cancellation; they resolve with the text so far and `iptal:true`. `cikar`, `gom`, `olc` reject with `IPTAL`.
3. **The `sohbet` result** carries more than `{metin, tokenSn}` (see above). `cikar` returns only the object, as in the contract.
4. **The `gor` fallback path** lives in the client: without an mmproj and with `YZ.oku` (or `kur.oku`), OCR text + chat (`yol:'ocr'`). In this engine's own
   suite it is tested with a mock `oku`; with the real OCR engine it is covered by the kernel end-to-end test (see "Integration notes").
5. **Image limit.** For the idefics3 (SmolVLM) kind, `preproc_image_size` determines the tile count and mtmd upscales the image to that size; a per-request
   `azamiKenar` therefore does not reduce latency (143 tokens at 256 too). The effective setting is `ayar.gorsel.azamiKenar` at load. For other projector
   kinds the keys `image_max_pixels`, `preproc_max_tiles`, `max_slice_nums` are lowered as well and `image_max_tokens` is passed; these were not run.
6. **`n_ctx`** does not exceed the model's training context (192 in the dev manifest becomes 128 on tiny-tr).
7. **`bosalt`** does not kill the worker; the kernel's `YZ.motor.bosalt('llm')` call closes the worker as well.

## Not verified

- A real pre-trained model in this engine's own suite (quality, Turkish, real speed; see "Real-model round" below for the manual runs), a real embedding
  GGUF (embedding mode was tested on tiny-tr with `mod:'gomme'`; automatic detection from the header was not run), a real LoRA.
- Windows Chrome/Edge; a real browser without JSPI (only with JSPI hidden); a browser without relaxed SIMD (the `LLM_TARAYICI` path).
- WebGPU (`ayar.gpu`), split GGUF (`dosyalar`), models close to 4 GB, memory consumption.
- `dusunce` chunks on models that produce reasoning, in the automated suite.

## Integration notes

- `client.js` `sohbet`: if a message has `gorseller` but the model cannot read images (`LLM_GORSEL_YOK`) and `YZ.oku` is available, the images are converted
  to OCR text and the message is sent again (result has `yol:'ocr'`, `okunan`). This is the chat counterpart of the fallback path in `gor()`; a message with
  an attached image no longer fails in the UI.
- Worker: a character unknown to a model whose vocabulary has no byte fallback (`unordered_map::at`) now returns a Turkish message with code `LLM_SOZLUK`.
- Worker: if `dosyalar` and `dosya` are given together, a repeated name counts once (for a split GGUF the embedder writes `dosyalar:[…]`, `dosya` = first shard).
- The `gor` fallback path has been tested with the real OCR engine (kernel end-to-end test, section 2). Real-model trial (once, by hand): gemma-3-270m-it
  Q4_K_M (253 MB) was embedded into the kernel HTML and ran: correct Turkish reply, 13 tok/s generation, 46 tok/s prompt (4-core Xeon 2.1 GHz VM, single thread).

## Fix round (tester findings)

- The `sohbet(mesajlar)` input is validated in the client (`LLM_GIRDI`, Turkish): plain text counts as a single `kullanici` message; a non-array input, an
  empty array, an unknown role (roles are `sistem | kullanici | asistan`), a non-text `icerik` and `azamiToken < 1` are rejected. A raw `TypeError` used to
  surface before.
- The OCR fallback path of `gor` passes the cancellation signal to `oku`; a cancellation during the OCR stage now raises `AbortError` immediately
  (measurement: cancel at 150 ms → return at 152 ms).

## Real-model round

Five real GGUFs (gemma-3-270m-it, Qwen3-0.6B, Qwen3.5-0.8B (+mmproj), SmolVLM-500M (+mmproj), gemma-3-1b-it) were run with this engine in Chromium on
`file://`, network off. The raw outputs of that round are not part of this repository. Changes made to / documented in the engine for this round:

### Per-model defaults (manifest `roller.llm`)

| field | meaning |
|---|---|
| `varsayilan` | options for `sohbet` / `gor` (`sicaklik`, `ustP`, `ustK`, `asgariP`, `tekrarCezasi`, `tekrarPencere`, `azamiToken`, `durdur`, `loraOlcek`…). An option given in the call overrides it. |
| `varsayilanCikar` | separate options for schema-constrained extraction (`cikar`). Chat defaults are **not applied** to extraction (the repeat penalty breaks copying of names / amounts from the prompt). |
| `dusunme` | Qwen3 / Qwen3.5 `<think>` mode. **Off by default** (`chat_template_kwargs.enable_thinking=false` is passed to the template). Turned on per call with `dusun:true`. When on, the reasoning streams as `dusunce` chunks and does not mix into `metin`; if the template does not separate `reasoning_content`, `<think>…</think>` is stripped from the reply and moved to `dusunce`. |
| `gorsel.yol` | default path for `gor` and for `sohbet` with images: `'oto'` \| `'ocr'` \| `'vlm'` \| `'ikisi'`. |

Measured behaviour: Qwen3-0.6B and Qwen3.5-0.8B produced no `<think>` with thinking off (smoke test + 12 chat tasks: `dusunce` empty).
Gemma has no system role; the GGUF template prepends the system message to the first user message (the engine does nothing extra). Stop tokens come from
the GGUF; no extra `durdur` string was needed. Number of replies that hit the length limit in the 12 chat tasks (220 tokens max): Qwen3-0.6B 0,
gemma-3-1b 0, Qwen3.5-0.8B 1, gemma-3-270m 1, SmolVLM-500M 4 (repetition loop). So `azamiToken` should always be given.

**Bug fixed: the repeat penalty was not applied.** `tekrarCezasi` / `tekrarPencere` were sent to the server as `penalty_repeat` / `penalty_last_n`;
llama-server does not know those names, so the penalty was silently ineffective (noticed when, with a real model and the same seed, 12 outputs with and
without the penalty were byte-identical). `repeat_penalty` / `repeat_last_n` are sent now; `varlikCezasi` (`presence_penalty`) and `siklikCezasi`
(`frequency_penalty`) were added; test: "tekrarCezasi reaches the server".
Measurement after the fix (Qwen3.5-0.8B, temperature 0.3 · top-p 0.9 + penalty 1.1): numbers that had to be copied were corrupted ("36.800,00 TL",
"1.11.2024") → **do not make the repeat penalty a default on a small model**; the chosen default is `{ sicaklik: 0.3, ustP: 0.9 }`, and `{ sicaklik: 0 }`
for extraction. With thinking on (`dusun:true`, Qwen3.5-0.8B): 245 tokens generated, 714 characters of reasoning streamed separately, `metin` = "43";
with it off, 11 tokens.

### Image path (`client.js`: `gor` and `sohbet` with images)

- `'ocr'`: the image is read with `oku` (Tesseract), the model only sees the text.
- `'vlm'`: the image goes straight to the model (needs an mmproj; without one, and with OCR available, it falls back to `'ocr'`: the old behaviour).
- `'ikisi'`: OCR text + image together.
- `'oto'` (default): reads first if OCR is available; if ≥ 40 characters of text excluding whitespace (`otoAsgariKarakter`) came out → `'ocr'`, if not
  (photo / drawing) → `'vlm'`. Without OCR → `'vlm'`. `yol` in the result tells which path was actually used.
- The OCR result for the same `Blob` is cached in the client (consecutive questions about the same image / later turns of the chat do not run OCR again).
- `sohbet` messages with images go through the same rule (`sec.gorselYol`); previously OCR was never used when an mmproj was present.

Why `'oto'`: Qwen3.5-0.8B + mmproj Q8, 32 questions on 9 synthetic Turkish images (512 edge limit; a 4-core VM under heavy load, single thread):
`'vlm'` 20/32 correct, 44 s per question on average (first chunk 29 s; the next question about the same image is encoded from scratch too: 0 tokens from
the cache); `'ocr'` 25/32, 12 s on average (first question first chunk 17 s, later ones 6 to 9 s; OCR 0.4 to 2.6 s); `'ikisi'` 25/32, 26 s on average
(first question 28 to 63 s, later ones 5 to 9 s). The VLM can misread text (it misspelled a personal name and a company name on the synthetic statement and
read a balance of 12.843,75 as 13.586,40); on the OCR path those fields are correct. Questions only the VLM can answer: scenes without text (car colour,
number of houses); `'oto'` sends those to the VLM.

### Limits seen in this round

- **Generation speed is inversely proportional to the model file size** (single thread, all weights are read from memory for every token): 253 MB →
  11 tok/s, 397 MB → 7.5, 437 MB → 7.8, 533 MB → 5.5 to 6.9, 806 MB → 3.0 to 3.5 (on this VM, with other jobs running). Prompt processing is batched and
  therefore 2 to 5 times faster. Consequence: keep the output short (short enum codes, JSON without whitespace); a long prefix + a short reply is cheap.
- **Qwen3-0.6B writes indented (multi-line) JSON in `cikar` without examples** (about 49 to 72 tokens; about 30 when an example is given). Giving an
  example also shortens the time.
- **Qwen3.5 (hybrid / recurrent architecture) image prefix**: with an image-only prompt, a second question about the same image did not benefit from the
  cache (0 tokens); on the `'ikisi'` / `'ocr'` path the prefix (image + OCR text) came from the cache. The cache works for text prompts (1657 of 1730 tokens).
- **Renderer memory grows over a long session**: Qwen3.5-0.8B at load about 0.9 to 1.0 GB RSS, 2.0 GB after 25 minutes of batch extraction + chat
  (the saved slot states of four conversation kinds + the wasm heap does not shrink back). Not measured after `bosalt()`.
- **Tests (at the end of this round):** `node build.mjs && node test/build-test.mjs && node test/test.mjs` → 57/57 (new: image path selection, OCR cache,
  repeat penalty). All in headless Chromium on a Linux VM; not run on Windows.
