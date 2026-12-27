# single-file-ai: specification (SPEC v1.1, post-integration)

> **About the names.** The project was developed in Turkish under the working name "YZ Çekirdek" ("AI Kernel").
> The public API, wire-protocol fields, manifest keys, error codes and IndexedDB names are Turkish identifiers and are
> kept exactly as they are (`YZ.siniflandir`, `roller`, `LLM_MODEL_YOK`, `yz_depo`, ...). An English alias global,
> `window.LocalAI`, exposes the same functions under English names; the mapping is in [`API-names.md`](API-names.md).
> This document uses the original identifiers. Paths are relative to the repository root.

Product: ONE HTML file that is opened by double-click from `file://`. It contains the models (base64-embedded) and the WASM runtimes.
Target: an ordinary Windows PC with Chrome/Edge, CPU and RAM only (single-threaded WASM; WebGPU optional where available), zero network requests.
The UI ships in Turkish and English (the user's TR / EN switch wins, then the host's default, then the browser language; see `ui/README.md`). Exactly two globals: `window.YZ` and its English-named view `window.LocalAI` (no other global, no page-level CSS class and no page-level id; the UI lives in a shadow DOM).
Design priority: pattern finding, matching, classification, routing and pipelines come first; chat is secondary.

## Proven ground (from the early prototypes; do not rediscover)

The prototypes themselves are not part of this repository; what they established is summarised in [`DESIGN.md`](DESIGN.md).

- Big-file prototype: payload format = `<div hidden data-bp=…><!--BASE64--></div>` in 16 MiB chunks, decoded while the page is still streaming in.
  (For the product format see "Payload and manifest" below: the builder writes `data-yz…`, the embedder writes `data-bp…`, the kernel reads both.)
  IndexedDB is SHARED by all `file://` pages (whatever the folder), so it can serve as a "model store". `fetch(file)` is forbidden, OPFS is unavailable.
- wllama prototype: llama.cpp WASM (wllama 4.1.0), GGUF, single thread, `json_schema`/GBNF-constrained output, embeddings, mtmd vision; a module-worker shim is required.
- ORT prototype: transformers.js 4.3.2 + onnxruntime-web as a single IIFE in a classic Blob worker; models served from memory through `env.fetch`; use q8 (q4 is unusable on CPU).
- Model notes: tesseract.js (`tur`) is the best option for Turkish OCR (on npm, about 5 MB).

## Engine selection

- `llm`: wllama + GGUF (chat, schema-constrained extraction, visual question answering through an mmproj when present, a LoRA adapter slot)
- `enc`: ORT. Text embedding (multilingual-e5-small q8 class) and image embedding (DINOv2-small q8 class); plus an optional pure-JS "static embedding" (model2vec format)
- `ocr`: tesseract.js (tur+eng), word and line boxes

Every engine starts lazily (on first use), runs in its own classic Blob worker, and returns a clear Turkish error when it is absent (its model is not embedded).

## Directories and ownership

```
core/          store (payload decoder + progress), depot (IndexedDB model store), engine manager, build/build.mjs, test infrastructure
engines/llm/   engines/enc/   engines/ocr/    each one: dist/worker.js (single-file classic-worker IIFE) + dist/assets.json + client.js
skills/        classify/learn/match/cluster/route/extract/pipeline (pure JS on top of the engine interfaces)
ui/            standalone application UI + embeddable chat window (shadow DOM)
embedder/      the "embedder": splices the kernel into another HTML file, and self-copy (save as a single file)
models/        manifests + development test models
dist/          generated HTML files (not committed)
```

## Payload and manifest

Payload parts are named assets: `rt/<engine>/<file>` (worker JS, wasm) and `m/<model-id>/<file>`.
`manifest` (JSON, a small `script[type=application/json]` with `data-yz-manifest` inside the HTML):

```json
{ "surum":"1.0.0",
  "roller": {
    "llm":    {"id":"…","dosya":"m/…/model.gguf","mmproj":"m/…/mmproj.gguf|null","n_ctx":4096,"sablon":"gguf","lora":null},
              (split GGUF: additionally "dosyalar":["m/…/x-00001-of-00003.gguf",…], "dosya" = the first shard)
    "embed":  {"id":"…","tur":"onnx|statik","dosyalar":["m/…/config.json","…"],"boyut":384,"onek":{"sorgu":"query: ","belge":"passage: "}},
    "imgEmbed":{"id":"…","tur":"onnx","dosyalar":["…"],"boyut":384},
    "ocr":    {"diller":["tur","eng"],"dosyalar":["m/tess/tur.traineddata.gz","…"]}
  },
  "varliklar": {"rt/llm/worker.js":{"boyut":132213,"ozet":"…"}, "m/…":{…}} }      ← added by the builder: size + digest of every asset
```

(`surum` = version, `roller` = roles, `dosya`/`dosyalar` = file/files, `sablon` = chat template, `tur` = kind, `boyut` = dimension or size,
`onek` = prefix, `sorgu`/`belge` = query/document, `diller` = languages, `varliklar` = assets, `ozet` = digest.)

Asset digest (`ozet`, "yz16") = the SHA-256 of the concatenated SHA-256 digests of the file's 16 MiB blocks (not a plain SHA-256, so that a
multi-GB file can be verified block by block in the browser). The store is content-addressed (`name@digest`): different content under the same name is never used.
A build manifest (`models/manifest*.json`) additionally has `kaynaklar: {assetName: path relative to the manifest file}` ("sources") and `aciklama` ("description"); only the builder reads those.

HTML format (builder): `<div hidden data-yz="NAME" data-i data-n data-s [data-gz]><!--BASE64--></div><script>YZ._y()</script>` + a `script[data-yz-yuk]` index.
Copies and embeddings produced by the embedder use the prototype's attribute names (`data-bp/-i/-len/-sha256/-total/-chunks [data-gz]` + `YZ._c()`); the kernel decodes both.
Chunk = 16 MiB of raw data; a `data-gz` chunk is gzip-compressed on its own. File names: `YZ_Cekirdek_v<version>.html` (full), `YZ_Cekirdek_v<version>_ince.html` (thin).
A missing role = that capability is off. Asset resolution order: (1) embedded in the HTML, (2) the IndexedDB store (`yz_depo`), (3) ask the user to pick a file.
"Thin embedding" (`ince`): the HTML has only the kernel JS + manifest; assets come from the store. "Full embedding" (`tam`): everything is inside the HTML.

## Worker protocol (all engines)

main → worker: `{id, op, args, transfer?}`; worker → main: `{id, ev:'ilerleme'|'parca'|'bitti'|'hata', veri}`
(`ilerleme` = progress, `parca` = chunk, `bitti` = done, `hata` = error, `veri` = data).
`op:'baslat'` (start) args: `{varliklar:{name:Blob}, ayar}`; `op:'iptal'` (cancel) args: `{hedefId}`. Every long job can be cancelled.
`hata.veri` = `{kod, mesaj (Turkish), ayrinti?}` (or plain text). Cancellation: if the worker closes the job with `bitti`, the partial result is returned;
if it closes it with `hata` (`kod:'IPTAL'`), the call rejects with `AbortError`. A worker that does not answer within `iptalBekle` ms
(default 4000; llm 20000) is killed and restarted on the next call.

The engine manager opens ONE worker per engine. Exception, `enc`: the first worker belongs to the manager; for batches of ≥ 64 texts the client opens
its own extra workers, up to `min(4, cores-1)`, within the memory budget (`bellekMB`, default 1536). They close after 60 s idle or on `YZ.bosalt`.
The `gom`/`gorselGom` reply of the enc worker is one flat `Float32Array` + `boyut` + `n`; slicing is done by the client.

## Public API (`window.YZ`): stable contract, everything is a Promise

```
YZ.hazir                      → Promise<YZ> (payload decoded, manifest read; NEVER rejects: a corrupt embedded asset is reported in durum().yuk.hatalar)
YZ.durum()                    → {surum, hazir, mod, roller:{llm:{var,yuklu,id,eksik,…},…}, cihaz, bellek, yuk, yetenekler, …}   SYNCHRONOUS (also works with await)
YZ.olay(ad, fn)               → events 'ilerleme' | 'durum' | 'motor' | 'hata'; the returned function unsubscribes
YZ.gom(metinler[, {tur:'sorgu'|'belge', sinyal, ilerleme}])      → Float32Array[] (L2-normalised); a single string gives a single Float32Array
YZ.benzerlik(a, b)            → number;  YZ.esle(sorgular, adaylar, {k, esik}) → [[{i, skor}]]
YZ.siniflandir(metin|metinler, etiketler|{model:'ad'}, {aciklamalar?, cokEtiket?}) → [{etiket, skor, hepsi}]   (returns an ARRAY even for one text)
      with a label list: zero-shot (cosine against label/description embeddings); with `model`: a taught head
YZ.ogret(ad, ornekler:[{metin|gorsel, etiket}], {yontem:'knn'|'lojistik'|'mlp'|'oto'(default)})  → {ad, n, dogruluk(cross-validated), yontem, etiketler, karisiklik, …}
YZ.modeller() / YZ.modelSil(ad) / YZ.modelDisaAktar(ad) → JSON string / YZ.modelIceAktar(json string|object)     (IndexedDB `yz_ogrenme`)
YZ.kumele(metinler, {k?|esik?}) → [{kume, uyeler, ornek}]
YZ.yonlendir(metin, rotalar:[{ad, ornekler|aciklama}]) → {ad, skor}
YZ.sohbet(mesajlar:[{rol:'sistem'|'kullanici'|'asistan', icerik, gorseller?:[Blob]}], {parca:(t)=>…, sinyal, azamiToken, sicaklik}) → {metin, tokenSn, bitis, iptal, token, sure, baglam}
      cancelling through sinyal does NOT reject: it resolves with the text generated so far and iptal:true (cancelled before the job starts → AbortError).
      A prompt that does not fit the context is trimmed (oldest turns dropped). If gorseller is given and there is no mmproj, the images are turned
      into text with oku() (the result then has yol:'ocr').
YZ.cikar(metin, sema:JSONSchema, {talimat?, ornekler?}) → object (grammar-constrained, always valid JSON; if cut at the token limit, missing required fields are null)
YZ.oku(gorsel:Blob|Canvas|ImageBitmap, {dil?, mod?, tablo?, sinyal?, ilerleme?, …}) → {metin, satirlar:[{metin, kutu:[x,y,w,h], guven}], kelimeler:[…], guven, bilgi, tablo?}
      default language 'tur' (tur+eng increases Turkish letter errors; eng is used only for q/Q repair and on request); boxes are in source-image pixels
YZ.gor(gorsel, soru) → {metin}            (VLM when an mmproj is present; otherwise the fallback path oku() + sohbet())
YZ.gorselGom(gorsel|gorseller) → Float32Array[]
YZ.hat(tanim) → {calistir(girdiler, {ilerleme, sinyal, baglam}) → sonuclar}      (pipeline)
      hat() returns SYNCHRONOUSLY; an invalid definition throws synchronously (e.hatalar = list of Turkish messages). A cancelled run does not reject:
      it resolves with the partial rows (sonuclar.ozet.iptal === true) and can be resumed from where it stopped.
YZ.arayuz.sohbetAc(opts) / YZ.arayuz.kapat()      (embedded chat window; sohbetAc returns a handle)
YZ.arayuz.uygulamaAc / kaydetSekme / sohbetDugmesi / sekmeSec / tema                         (standalone application + tab hook)
YZ.gomucu.kendiniKopyala({mod}) / gom(hostDosya, {mod}) / cikar(host) / incele(host) / modelYukle(dosyalar) / rolAyarla / panel(el)
      (the embedder; a separate namespace because `YZ.gom` is text embedding)
YZ.yukle(rol) / YZ.bosalt(rol?)                                                              (pre-load an engine / drop it from memory)
YZ.ekle(modul, api) · YZ.varlik · YZ.depo · YZ.motor · YZ.manifest() · YZ.yuk · YZ.beceri    (module registration and lower layers; see each module's README)
```

Pipeline definition (JSON, can be saved): `{ad, adimlar:[{tur:'oku'|'gor'|'siniflandir'|'cikar'|'esle'|'yonlendir'|'sohbet'|'kural'|'js', … , girdi:'field', cikti:'field'}]}`;
`kural` (rule) → `kurallar:[{eger:{alan, op, deger}, ise}], degilse` or `fn`; `js` → `ifade` (expression); `sohbet` → `istem` (prompt, with `{column}` templating);
steps that produce a score also write `<cikti>_skor`; a row error is stored as `_hata:{adim, tur, mesaj}`;
every row is an object and steps add fields; batch execution, progress, cancellation and errors are tracked per row. Cache: the embedding of the same text is never computed twice.

## UI (standalone application)

Tabs: Sohbet / Chat (Ctrl+V image, streaming answer, stop) · Hat / Pipeline (pipeline studio: paste rows from CSV/Excel → steps → result table → CSV/clipboard)
· Öğret / Teach (train a classifier from labelled examples, show accuracy, export/import) · Göm / Embed (the embedder) · Durum / Status (engines, speed test in tok/s, memory, version).
Light/dark theme, plain and businesslike. A progress bar is shown while loading (the page is never blank).

Privacy: no network request at all; `<meta http-equiv="Content-Security-Policy">` with `default-src 'none'`, every network directive restricted to `blob:`/`data:`;
`script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:` (all code is inline; the llm worker starts a second, nested Blob worker).
Verified on `file://` (`test/e2e.cjs`).

## Quality rules

- Every module has a Playwright test: `file://`, network disabled (route abort), with a check that zero external requests were made.
- Target browser: current Chrome/Edge; when JSPI is missing, the wllama compat path; when `Uint8Array.fromBase64` is missing, a fallback decoder.
- The version lives in one place: `core/version.js` (`1.0.0`); file name `YZ_Cekirdek_v<version>.html`.
- An end-to-end test that exercises all parts together: `node test/e2e.cjs` (build: `node core/build/build.mjs`).
- Development assets are toy models: a tiny character-level GGUF trained on synthetic data, random-weight ONNX graphs, and real Tesseract tur/eng data from npm.
  Real models are plugged in by changing the manifest only (`models/manifest.*.json`): there must be NO constant in the code that depends on a model name.
  (When this specification was first written no real model had been run yet; real models were plugged in later exactly this way. See [`MEASUREMENTS.md`](MEASUREMENTS.md).)
