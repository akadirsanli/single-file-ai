# Design notes: why it works from `file://`, and what was learned

This document records the constraints of a page opened by double-click, the design that follows from them, the model choices with the numbers
behind them, and the prior art.

**Scope of every number here:** Playwright Chromium 159 (headless) on a 4-core Linux VM (Xeon 2.1 GHz, 16 GB RAM), page opened from `file://`,
network blocked. **Nothing was run on Windows, in Edge, in stable Chrome, in a windowed browser or in Firefox/Safari.** The `file://` behaviours
below are Chromium behaviours and are expected to carry over to Chrome/Edge, but that expectation was not tested.

## 1. What a `file://` page can and cannot do

Probed with small test pages (persistent profile). The page's origin is opaque (`"null"`), yet it is a secure context.

| Capability | Result on `file://` |
|---|---|
| `isSecureContext` / `crypto.subtle` | true / available |
| `crossOriginIsolated` | **false** (main thread and worker) |
| `SharedArrayBuffer` global | **undefined**. `new WebAssembly.Memory({shared:true})` still creates one, but posting it to a worker throws `DataCloneError` → **no shared-memory WASM threads** |
| `fetch(location.href)` / `fetch('sibling.txt')` | **fail** ("URL scheme file is not supported") |
| XHR of own URL / sibling | **fail** (CORS, status 0) |
| `fetch()` of a `data:` or `blob:` URL | works |
| Classic `Worker` from a Blob URL | works; a nested worker and `importScripts(blobURL)` inside it work |
| `Worker` from a Blob URL with `{type:'module'}` | **fails** (error event with no message). The same code works on `http://localhost` |
| Worker from a `data:` URL | works |
| `new Worker('sibling.js')` | SecurityError (origin 'null') |
| `import(blobURL)` / `import(dataURL)` on the main thread | work; `import('./sibling.mjs')` is blocked (CORS) |
| blob: URL minted by the page, used inside a Blob worker (`import` / `importScripts`) | fails; a blob: URL created *inside* the worker works |
| `WebAssembly.instantiate(bytes)`, `instantiateStreaming(new Response(blob))` in a Blob worker | work |
| Service worker registration | fails ("protocol of origin 'null' not supported") |
| IndexedDB | works, and is **shared by every `file://` page**: written by a page in one folder, read by a page in another folder, also after a browser restart |
| IndexedDB, large | 32 × 16 MiB records (512 MB) written in 2.8 s; read from a page in another folder after a restart in 0.95 s |
| Cache API, localStorage | work, also shared across folders and persistent |
| OPFS (`navigator.storage.getDirectory()`) | **SecurityError** on the main thread and in workers |
| `navigator.storage.estimate()` | quota about 10 GiB here; `persist()` returned false |
| `<script src="sibling.js">`, `<img src="sibling.png">` | load (the canvas is tainted for the image) |
| `navigator.gpu` | present; `requestAdapter()` returned null in headless Chromium, so WebGPU is **untested** |
| `Uint8Array.fromBase64` / `toBase64`, `DecompressionStream`, `OffscreenCanvas`, `createImageBitmap` | present |
| `showSaveFilePicker` | the function exists; the dialog could not be driven headless |

Consequences that shape the whole design:

1. **Single-threaded WASM.** Cross-origin isolation needs COOP/COEP response headers; a local file has no headers, and the usual service-worker
   workaround cannot register on `file://`. So no `SharedArrayBuffer`, no WASM threads, for llama.cpp and ONNX Runtime alike. Parallelism can only
   come from several independent single-thread workers (used for batch embedding) or from WebGPU (not tested).
2. **The page cannot read its own bytes or any sibling file.** `fetch`/XHR of file URLs are blocked. The only way to get hundreds of megabytes
   of model into the page is the HTML parser itself: the data must be *in the document*.
3. **No OPFS.** The only large persistent storage is IndexedDB.
4. **IndexedDB is one shared bucket for all `file://` pages.** That is what makes a browser-wide "model store" possible: a model stored once is
   visible to every copy of the kernel on that browser profile, whatever folder the HTML is in.
5. **Workers must be classic scripts from Blob URLs.** Module workers do not start. Every engine is therefore bundled into one self-contained
   classic-worker IIFE with no `import`, no `import.meta` and no top-level `await`.

## 2. Embedding the payload in the document

### Format

```
<div hidden data-yz="NAME" data-i="K" data-n="STORED_BYTES" data-s="RAW_BLOCK_SHA256" [data-gz]><!--BASE64--></div><script>YZ._y()</script>   × chunk
```

- **Base64 inside an HTML comment inside a hidden `div`**, not a `<script type="application/octet-stream">`. Same data, but the HTML parser
  gets through a comment about twice as fast (1 GB: 8.8 to 9.8 s vs. 16.8 to 17.0 s to DOMContentLoaded). Base64 never contains `-` or `>`, so
  the comment cannot end early.
- **16 MiB of raw data per chunk** (22.4 M base64 characters). Anything from 4 to 16 MiB behaves the same; 64 MiB chunks freeze the UI for 1 to
  1.7 s each; 256 MiB adds about 1.5 GB of peak memory; **500 MiB chunks break**: in a comment the renderer process died, and in a script tag
  the 699 M-character text read back as an **empty string with no exception** (V8's string limit is about 536 M characters).
- **Streaming decode.** A tiny inline `<script>` after every chunk runs while the parser is still reading the rest of the file: it decodes the
  chunk just parsed (native `Uint8Array.fromBase64`; a lookup-table decoder as fallback), sets the node's text to `''`, removes the node,
  gunzips if needed, verifies the SHA-256 and moves the bytes into a `Blob` straight away. Keeping the nodes instead would cost exactly the
  base64 text again (1.33 × payload). Clearing `node.data` before `remove()` frees the memory immediately instead of waiting for GC.
- **Per-chunk gzip** (`DecompressionStream`), applied only to compressible assets (`.js .wasm .json` …) and only when it saves more than 5%.
  Runtimes shrink a lot (wllama.wasm 10.1 MB raw → 4.0 MB in the HTML; ORT wasm 14.3 MB → 4.9 MB), so the three engine runtimes cost about
  18 MB of HTML in total. Model weights (GGUF/ONNX) do not compress and are stored raw: **a model adds 4/3 of its size**.
- **Per-chunk SHA-256** in the tag, verified at load. A single flipped byte or a truncated file is reported (`YUK_BOZUK`) rather than silently used.
- **Asset digest "yz16"** = SHA-256 of the concatenated SHA-256 digests of the 16 MiB blocks. Not a plain SHA-256, so a multi-GB file can be
  hashed block by block in the browser. The model store is addressed by `name@digest`.
- **Progress UI works while parsing.** A script placed before the payload keeps running: `requestAnimationFrame` fired 849 times during a
  17.3 s load of 2 GB, longest gap 71 ms with 16 MiB chunks.
- Do not attach a `MutationObserver` with `characterData:true` near the payload: it pinned every intermediate string and inflated the peak by 1 to 3 GB in early runs.
- A decoder inlined in a `<script>` must not contain a script end tag or `<!--`, not even inside comments or strings.

### Measured cost (prototype decoder, comment container, 16 MiB chunks, SHA-256 on, no DevTools attached)

| Payload | HTML size | Ready | Peak renderer RSS | Peak RSS, all processes | Renderer after load + GC |
|---|---|---|---|---|---|
| 200 MB | 267 MB | 1.9 s | 0.93 GB | 1.51 GB | 0.65 GB |
| 500 MB | 667 MB | 4.5 s | 1.84 GB | 2.42 GB | 0.95 GB |
| 1,024 MB | 1,365 MB | 8.8 s | 2.88 GB | 3.45 GB | 1.48 GB |
| 2,048 MB | 2,731 MB | 17.3 s | 5.28 GB | 5.86 GB | 2.51 GB |

**Per 100 MB of payload: +133 MB of file, about 0.85 to 0.95 s of load time, about 235 MB of transient peak RAM on top of the 100 MB that stay.**
Of the load time only about 0.15 s per 100 MB is base64 decoding and about 0.15 s per 100 MB is SHA-256; the rest is Chromium's HTML parser.
With the lookup-table fallback (no native base64), 1,024 MB took 13.6 s.

Why the peak is about 2.35 × payload rather than about 1.1 ×: during parsing the renderer holds roughly one extra file-size of memory
(about 1.33 × payload) that is released when parsing ends. It was there with both containers, with and without node removal, with forced GC,
and with the preload scanner disabled. **Its owner inside Chromium was not found.**

In the product kernel (chunks moved into Blobs; measured with Playwright attached): 300 MB model → 400 MB HTML, ready in 3.2 s, peak 1,415 MB all
processes; 1,000 MB model → 1,333 MB HTML, ready in 17.8 s, peak 3,013 MB. After load the renderer is back at about 190 MB: the embedded bytes
live in the browser process's Blob store, not in the JS heap (JS heap about 10 MB). Payloads above 2 GB (prototype) / 1 GB (product kernel) were not tried.

### Self-copy ("save as single file")

Because the page cannot re-read its own file, a copy is rebuilt from the page shell plus the decoded assets (re-encoded with native `toBase64`)
into a `Blob` and downloaded. An 862 MB copy took 24 to 27 s; peak memory of all browser processes 4.4 to 4.8 GB. The copy's assets have the
same names, sizes and digests as the original. The same mechanism splices the kernel into another HTML file (the embedder) and removes it again byte for byte.

## 3. The shared model store

IndexedDB database `yz_depo`: a `kayit` (record) store keyed by `name@digest` and a `veri` (data) store of 32 MiB Blobs. Resolution order for
any asset: (1) embedded in the HTML, (2) added in memory, (3) the store, (4) ask the user for the file. A store entry is used only if its digest
equals the one in the manifest, and the digest is re-computed once per session when the entry is read (a mismatching entry is deleted, `DEPO_BOZUK`).

This is what allows a **thin** HTML (kernel code + manifest, about 0.6 MB) in any folder to run models that were stored by another file:
measured with a 1,000 MB dummy model, a thin page in a different folder was ready in 0.32 s and its worker read the model from the store in 1.6 to 2.1 s.
It is also how the split language-model pack is added in the browser. Not tested: quota pressure and eviction (`persist()` returned false),
stores larger than about 1 GB, enterprise policies that restrict IndexedDB on local files.

## 4. Engines and workers

Three engines, each lazily started in its own classic Blob worker and closed after 5 minutes idle:

| Engine | Runtime | What had to be done for `file://` |
|---|---|---|
| `llm` | wllama 4.1.0 (llama.cpp WASM), GGUF | wllama always creates a **module** worker from a Blob URL, which does not start on `file://`. Its worker code has no `import`/`export`/top-level `await`, so the kernel wraps `Worker` and downgrades `blob:` + `type:'module'` to a classic worker. The wasm (which carries its Emscripten glue in a custom section) is given as a Blob URL. The model is passed as a `Blob`; with JSPI, llama.cpp reads it in slices of at most 32 MB, so the file is never copied whole into the wasm heap. `n_threads: 1`, `n_gpu_layers: 0`. For browsers without JSPI/relaxed SIMD an optional asyncify build ("compat", 16.8 MB) can be embedded; it was exercised only by hiding JSPI from the page. |
| `enc` | transformers.js 4.3.2 + onnxruntime-web (wasm-only bundle) | esbuild bundles transformers.js and the ORT `bundle` build into one IIFE (`import.meta.url` defined as `self.location.href`). All defaults that point to CDNs are overridden: `allowRemoteModels=false`, `allowLocalModels=true`, caches off, `env.fetch` serves model files from memory, `wasmPaths` unset, `wasmBinary` set, `numThreads=1`, `proxy=false`. transformers.js 4.3.2 leaves its session queues rejected after one failure (every later load re-throws the first error); the build patches the two promise chains and aborts if the patch target is not found exactly once. |
| `ocr` | tesseract.js-core 7.0.0 (LSTM-only SIMD build) + `tur`/`eng` data | Only the core (wasm + glue) is used, wrapped in the kernel's own worker; language data comes from the payload. |

On a single thread, llama.cpp cannot answer messages while it is inside a long call, so cancellation has a grace period (20 s for `llm`) after
which the worker is terminated and restarted on the next call; a watchdog (180 s of silence with a pending job) handles a worker that died silently.

**Parallelism without threads.** For batches of ≥ 64 texts the `enc` client opens extra single-thread workers within a memory budget
(about 640 MB peak per e5-small worker). On a calm machine 2 workers gave 105 texts/s on 600 distinct descriptions.

## 5. Why q8 ONNX for the encoders, and llama.cpp for the language model

Measured on realistic-shape graphs in the ONNX Runtime wasm backend, one thread (random weights; shape decides speed):

| Graph | dtype | File | Result |
|---|---|---|---|
| Encoder, MiniLM-L6 shape | q8 | 11 MB | 16–21 ms for 12 tokens |
| same | fp32 | 44 MB | 35 ms |
| LM, SmolLM2-135M-like (30 layers, 576 hidden) | q8 | 124 MB | 21 tok/s at short context, 11 tok/s after a 279-token prompt |
| same | fp32 | 492 MB | 15 tok/s short, 9.7 tok/s long |
| same | **q4** (`MatMulNBits`) | 83 MB | **1.9–2.4 tok/s**; 373–541 ms to the first token even for a 3-token prompt |

**q4 on the wasm CPU backend is a trap**: about ten times slower than q8 in every variant tried (`accuracy_level=4`, default, `block_size=128`).
The fixed cost of about 0.4 s per step suggests that the wasm `MatMulNBits` kernel does work proportional to the weight size on every call;
this was not confirmed in the ORT source. fp16 and q4f16 need WebGPU with `shader-f16`. So on CPU the choice is q8: a quarter of the fp32 size and faster than fp32.

For the generative model the comparison went the other way. A proxy graph containing only the weight mat-vecs of one decode step (an *upper bound*
for ORT) against the full model in wllama:

| Shape | ORT q4 | ORT q8 | ORT fp32 | wllama Q4_K (full model) |
|---|---|---|---|---|
| SmolLM2-135M | 2.9 steps/s (84 MB) | 24.5 steps/s (135 MB) | 16.8 steps/s (538 MB) | **25–26.5 tok/s (78 MB)** |
| Qwen2.5-0.5B | 0.7 steps/s (309 MB) | 6.2 steps/s (494 MB) | not run | **9.9–10.4 tok/s (284 MB)** |

llama.cpp has fast SIMD kernels for 4-bit weights, so a Q4 GGUF is as fast as an int8 ONNX at about 60% of the bytes, and bytes matter twice in
this design (file size ×1.33, and load memory). It also brings the tokenizer, chat templates, sampling, **grammar-constrained JSON output**
(20/20 valid and schema-conforming even at temperature 2.0 with random weights), vision projectors and LoRA adapters inside one 10 MB wasm.
Hence: **GGUF/llama.cpp for the language model, q8 ONNX for the small encoders.**

## 6. Model choices

### 6.1 Language model: Qwen3.5-0.8B Q4_K_M

Candidates were first filtered by licence and language coverage (a desk study in December 2026, done while Hugging Face was unreachable, so partly from search summaries), then measured in the kernel.

Excluded before measuring:

| Model family | Reason |
|---|---|
| LFM2 / LFM2.5 / LFM3 | licence with a revenue threshold for commercial use (from a search summary of the licence text) |
| MobileLLM-Pro | non-commercial licence (from a search summary) |
| SmolLM2 / SmolLM3, Granite-4.0-350M | Turkish not among the supported languages (the kernel was developed for Turkish text). Recorded from memory of the model cards, not re-verified |
| Models above about 1 GB as GGUF | file size and single-thread speed |

Measured (single thread, the kernel's own engine; machine under load for the speed column; synthetic Turkish test sets of 70 / 46 / 12 / 12 / 32 items):

| Model (GGUF) | File | Generation tok/s | Extraction, all three fields right (zero / 8 examples / 17 examples + rules) | Routing, 5 examples | Chat acceptable (by hand, of 12) | Copies numbers (of 10) / admits "not in document" (of 2) | Verdict |
|---|---|---|---|---|---|---|---|
| gemma-3-270m-it Q4_K_M | 253 MB | 10.1–11.7 | 0% / 4.3% / not run | 26.7% | 0 | 0 / 2 (meaningless: echoes the instruction) | rejected: unusable for extraction, echoes the question |
| Qwen3-0.6B Q4_K_M | 397 MB | 7.4–7.8 | 8.6% / 21.4% / not run | 70.0% | about 2 | 7 / 0 | rejected: weak |
| **Qwen3.5-0.8B Q4_K_M** | 533 MB | 5.5–6.9 | **22.9% / 51.4% / 62.9%** | 80.0% | about 3 | **9** / 0 | **chosen** |
| Qwen3.5-0.8B Q8_0 | 812 MB | about half | not run / not run / 64.3% | not run | not run | not run | rejected: no gain over Q4_K_M (64.3 vs 62.9), half the speed, +0.37 GB of HTML |
| SmolVLM-500M Q8_0 | 437 MB | 7.4–8.0 | not run / 5.7% / not run | 23.3% | 0 | 3 / 0 | rejected: cannot produce Turkish; 4/32 on vision |
| gemma-3-1b-it Q4_K_M | 806 MB | 3.0–3.5 | 11.4% / 17.1% / 11.4% | 83.3% | about 4 | 8 / **2** | rejected: far behind on extraction, half the speed, no vision; it did have the most fluent Turkish and was the only one to say "not in the document" |

Reading: the chosen model is the smallest one that was useful for schema-constrained extraction, and it also accepts a vision projector. It is
**not good at chat** (about 3 of 12 acceptable; it defines domain terms wrongly, miscounts and invents values that are absent from the source).
The target of a "roughly 650 MB" build with a language model turned out to be unreachable: the only model that fits (gemma-3-270m) is unusable.
Full tables: [`MEASUREMENTS.md`](MEASUREMENTS.md), section 6. The kernel has no constant tied to a model name; another GGUF can be plugged in
through the manifest or from the Embed tab.

Defaults that came out of the runs: temperature 0.3 / top-p 0.9 for chat, temperature 0 for extraction, no repetition penalty (it corrupted
numbers that had to be copied), thinking mode off (20 times the tokens for the same answer), 256-token default answer limit plus a repetition guard.

### 6.2 Vision: OCR first, projector optional

For anything that contains text, OCR followed by the language model is both more accurate and 3 to 4 times faster than the vision projector
(about 23/32 vs. about 20/32 by hand; 12 s vs. 44 s per question). The projector's only advantage is content without text. So `YZ.gor` defaults
to `'oto'`: run OCR; with ≥ 40 characters of text use OCR + LLM, otherwise use the vision model (Full build) or say that this build has none
(Standard). mmproj Q8_0 was chosen over F16 (same reading errors, +119 MB of HTML; F16 projectors were 3 to 4 times slower in wasm in the prototype).

### 6.3 OCR: Tesseract `tur` (LSTM, `best_int`)

Measured on 10 rendered pages of clean Turkish text (5,750 characters, 930 of them Turkish-specific letters): Tesseract `tur` 4.0.0_best_int
through tesseract.js 7.0.0: character error rate **0.45%**, 1.3% on the Turkish-specific letters, 0.82 s per page, about 5 MB including the wasm.
PP-OCRv6 small (det+rec, onnxruntime, one thread): 3.0% / **18.7%** on Turkish-specific letters, 2.24 s per page, 31 MB.
Clean print only: not scans, photos, handwriting or low-resolution screenshots. The default OCR language is `tur` alone because `tur+eng`
increased Turkish letter errors.

### 6.4 Text embedding: multilingual-e5-small (q8), with a model-free fallback

118M parameters, 384 dimensions, 118 MB as q8 ONNX, multilingual, MIT-licensed upstream. Bigger candidates (bge-m3, gte-multilingual-base,
EmbeddingGemma) were excluded for size or licence terms. An honest finding from the measurements: on short, abbreviated transaction lines a
character n-gram feature without any model is as good as e5-small, and the default is the two combined; for name matching the embedding does
not help at all and the default matcher is character-based. See [`MEASUREMENTS.md`](MEASUREMENTS.md), section 7.

### 6.5 Image embedding / signature similarity: DINOv2-small (q8) plus a hand-made shape feature

DINOv2-small (22M parameters, 24 MB as q8, Apache-2.0 upstream) is a generic image embedding. On thin-stroke signatures its CLS embedding
separates writers poorly (AUC 66 raw, 79 to 86 after preprocessing, on synthetic signatures); a hand-defined orientation-histogram feature does
better (AUC 88 to 91), and the product uses both. This is a similarity ranking for pre-screening, measured on synthetic signatures only, and
**not forgery detection**.

## 7. Content-Security-Policy

Every build carries a `<meta http-equiv="Content-Security-Policy">`:

```
default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:; worker-src blob: data:; child-src blob: data:;
frame-src blob: data:; connect-src blob: data:; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline';
object-src 'none'; base-uri 'none'; form-action 'none'
```

- Every network-capable directive is restricted to `blob:` / `data:`, so the page and its workers cannot reach any host even if a bundled
  library tried to (tested: `fetch`, XHR, `img`, `script`, `importScripts`, `WebSocket` are blocked from the page and from inside workers;
  wasm, `instantiateStreaming(blob:)` and nested Blob workers still work). The end-to-end tests count requests that reach the network layer: 0.
- `'unsafe-inline'` is unavoidable: all code is inline in a single file. `'unsafe-eval'` is present; **whether the engines work without it was not tested.**
- The CSP protects against the kernel leaking data; it is not a sandbox against a malicious host page that embeds the kernel.

## 8. Prior art

A prior-art check was done on 22 December 2026 (web search, raw GitHub files, shallow clones). Several hosts could not be opened (Hacker News,
Reddit mirrors, some blogs), so a matching submission there may exist without having been found.

**The base idea is not new.** The closest earlier project found is
[JoeySalmons/slm-in-a-box](https://github.com/JoeySalmons/slm-in-a-box) (all 8 commits dated 2026-07-07): one HTML file of about 120 MB containing
a 50M-parameter int8 ONNX chat model (Supra-1.5-50M-Instruct-exp, `model_int8.onnx`), transformers.js 3.8.1 and the ONNX Runtime WASM, all
embedded as base64 (one base64 string decoded with `atob`), built to run from `file://` with no network, single thread; its README claims about
50 tokens/s on a modern laptop and that it "works on a USB stick". Its README and build script were read; **its HTML was not downloaded or run
by us**, so "works on `file://`", the size and the speed are the author's claims. Its build script documents the same family of tricks used
here for ONNX Runtime (importing from `data:` URLs, passing `wasmBinary`, `numThreads = 1`, `proxy = false`, serving model requests from memory).

Other related work found:

- Single HTML files that embed an inference *engine* but not pretrained weights (for example ConsciousNode/HTMLNLM: a hand-written engine that
  trains in the page or takes a user-supplied checkpoint). README read, not run.
- A "24 KB stand-alone HTML-LLM" (a tiny story model with weights inside) known only from a search snippet; not verified.
- Many single-HTML pages that **download** weights on first use (wllama, transformers.js or WebLLM based). None is offline on first open.
- Single **executables** with weights inside: llamafile (Mozilla, 2023 onward), which also supports vision models. Not HTML; an executable is
  often blocked on locked-down PCs.
- Not HTML but related in spirit: llama.ttf (2024), a font file containing a small model and an inference engine.
- Browser built-in AI (Chrome Prompt API and Edge equivalents): the API object exists on `file://` in Chromium 159 (`LanguageModel.availability()`
  returned `"downloadable"`), but the model must first be downloaded by the browser, so it cannot be the offline core.

What this project appears to add, to the extent of that search (no embedded-weights single-HTML project with these properties was found;
that is not proof that none exists):

1. Vision/OCR inside the single offline file (an OCR engine and an optional vision projector).
2. Several models behind one kernel (embedding model + small language model + OCR + image embedding) with pipelines between them, rather than one chat model.
3. An embeddable kernel with a stable API, meant to be spliced into other single-file HTML tools, plus self-copy.
4. Scale: chunked embedding with streaming decode, verified up to about 1 GB of HTML in the product (2.7 GB in the prototype), where the earlier
   project stays within one JavaScript string (about 120 MB).
5. Inference in Blob workers, several in parallel, instead of on the main thread.

## 9. Not verified

- Windows, Edge, stable Chrome, windowed use, other browsers; antivirus / SmartScreen behaviour with multi-hundred-MB HTML files; files on network shares; cold disk cache.
- Machines with 8 GB of RAM or less (the memory fit is an estimate).
- WebGPU on a real GPU; multi-threading.
- Which Chromium component holds the extra one-file-size of memory during parsing.
- The real "Save as" dialog path (`showSaveFilePicker`).
- IndexedDB eviction and quota behaviour; enterprise policies for local files.
- The engines without `'unsafe-eval'` in the CSP.
- The minimum Chrome version (needs `DecompressionStream`, wasm SIMD, `OffscreenCanvas` in workers; JSPI or the compat build for the language model).
- The V8 string limit and Chromium `data:` URL limits beyond the two failures actually observed above.
