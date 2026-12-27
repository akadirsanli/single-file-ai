# core — payload store, model store, engine manager, `window.YZ` / `window.LocalAI`, builder

Source is `src/NN_*.js` (concatenated into one IIFE), the builder is `build/build.mjs`, tests are in `test/`.

The code base was written in Turkish: identifiers, option names, result fields, error codes and user-facing messages are Turkish.
`window.LocalAI` gives the whole public API English *names* (see [`docs/API-names.md`](../docs/API-names.md)); this README uses the
Turkish names because they are what you will see in the source, with the English name in parentheses where it helps.

Every "measured / passed" statement below was run on one machine only: a Linux VM, 4 cores, 16 GB RAM, Playwright Chromium
(headless), `file://`, network off. Nothing was run on Windows or Edge; see "Not verified".

```
node models/hazirla.mjs                     # collects the dev models under models/dev, writes models/manifest.dev.json
node core/build/build.mjs                   # hazirla + dist/YZ_Cekirdek_v1.0.0.html (full) + dist/YZ_Cekirdek_v1.0.0_ince.html (thin)
node core/build/build.mjs --mod=tam         # → dist/YZ_Cekirdek_v1.0.0.html        (everything embedded)
node core/build/build.mjs --mod=ince        # → dist/YZ_Cekirdek_v1.0.0_ince.html   (kernel only; assets come from the model store)
node core/test/calistir.mjs                 # 112 checks: echo engine + synthetic assets
node core/test/dist-duman.mjs [file.html]   # smoke test of a built file with the real engines
node core/test/buyuk.mjs 300                # large fake-model measurement (MB)
```

Run the commands from the repository root (the repository root is the kernel root). The builder embeds the *built* output of
the engines and modules (`engines/<name>/dist/`, `skills/skills.js`, `ui/ui.js`, `embedder/embedder.js`): build the engines first.
An engine or module that is missing is skipped with a warning.

## Structure of the generated HTML

```
<head> … <meta http-equiv="Content-Security-Policy" …> … </head><body>
<div data-yz-uygulama></div>                                   (only with the ui module; the UI opens by itself when it sees this)
<script type="application/json" data-yz-manifest>{surum, roller, varliklar:{name:{boyut, ozet}}}</script>
<script type="application/json" data-yz-yuk>{mod, yukleme, dogrula, kabuk:{bas,son}, varliklar:[{ad,boyut,ozet,parca,yuk,gz}]}</script>
<script data-yz-modul="core">…</script>                        the core (this directory)
<script data-yz-modul="engines/llm/client.js">…</script> …     engine clients, then skills / ui / embedder
<div hidden data-yz="NAME" data-i="K" data-n="STORED_BYTES" data-s="RAW_BLOCK_SHA256" [data-gz]><!--BASE64--></div><script>YZ._y()</script>   × chunk
<script>YZ._son()</script></body></html>
```
- A chunk is 16 MiB of raw data (fixed). With `data-gz` the chunk is gzipped on its own (`DecompressionStream`). The builder
  only tries to compress `.js .mjs .wasm .json .txt .css .html .svg .onnx`, and keeps the gzip only if it saves more than 5%.
- The hook (`YZ._y()`) runs while the parser is still reading the rest of the file: it decodes the base64 (native
  `Uint8Array.fromBase64`, or a table decoder), empties the node's text and removes the node, gunzips, verifies the SHA-256 and
  moves the bytes into a `Blob` at once.
- The asset digest `ozet` ("yz16") = SHA-256 of the concatenated SHA-256s of the 16 MiB blocks (hex). It is not a plain SHA-256,
  so that a multi-GB file can be hashed block by block in the browser. The browser (`YZ.depo.ozet(blob)`) and the builder produce
  the same value (tested).
- A second, older tag format is decoded as well (the embedder writes it): `data-bp / data-len / data-sha256 / data-total /
  data-chunks` + `YZ._c()`, without an index script.
- CSP: `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:; worker-src blob: data:; child-src blob: data:;
  frame-src blob: data:; connect-src blob: data:; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline';
  object-src 'none'; base-uri 'none'; form-action 'none'`.

## Public interface (`window.YZ`, English view `window.LocalAI`)

A built page defines exactly two globals. `window.YZ` is an accessor: if a module writes `window.YZ = {…}` the kernel is not
overwritten, the object is merged like `YZ.ekle('atama', …)`. If `window.YZ = {ayar:{…}}` was assigned before the core loaded,
`ayar` is read and the other fields are merged. `window.LocalAI` is a `Proxy` over the same object that translates property
names only (`src/70_adlar.js`): `LocalAI.classify === YZ.siniflandir`. Option and result field names are **not** translated.
If the page already has a `LocalAI` global, it is left alone.

| Member (English name) | Description |
|---|---|
| `YZ.surum` (`version`) | `'1.0.0'` (`core/version.js`) |
| `YZ.hazir` (`ready`) | Promise → `YZ`. The embedded payload is decoded, the manifest read, the store index refreshed (waits 3 s at most). **Never rejects**; corrupt embedded assets are reported in `durum().yuk.hatalar` and through the `'hata'` event |
| `YZ.durum()` (`status`) | **Synchronous** plain object (works with `await` too): `{surum, manifestSurum, hazir, mod:'tam'|'ince', roller, motorlar, yetenekler, moduller, cihaz, bellek, yuk, ekler}` |
| `durum().roller[role]` | `{var, yuklu, id, motor, durum:'kapali'|'aciliyor'|'hazir'|'mesgul'|'yok'|'motorsuz', motorVar, eksik:[asset names], dosyalar, sonHata, tanim}` (`durum`: off / starting / ready / busy / absent / needs no engine). `llm, embed, imgEmbed, ocr` are present even when the manifest lacks them (`var:false`). `var` = all files of the role are embedded / in memory / in the store **and** the engine's `worker.js` is available |
| `durum().cihaz` (device) | `{cekirdek, bellekGB, webgpu, jspi, izole, isParcacigi, yerliBase64, gzip, dosyaProtokolu, depo}` |
| `durum().bellek` (memory) | `{jsYigin, jsYiginSinir, gomuluBayt, bellekBayt, depoBayt, kota, kullanim}` |
| `YZ.olay(name, fn)` (`on`) → unsubscribe function | `'ilerleme'` (progress) `{kaynak:'yuk', asama:'coz'|'varlik'|'hata'|'hazir', ad, biten, toplam, oran}` · `{kaynak:'motor', motor, op, id, veri}` · `{kaynak:'depo', ad, biten, toplam, oran}`; `'durum'` (a `YZ.durum()` snapshot); `'motor'` `{motor, olay:'acildi'|'bosta'|'coktu'|'bosaltildi'|'iptal-zorla'|'zaman-asimi'|'baslatilamadi', hata}`; `'hata'` (error); `'gunluk'` (log); `'manifest'` |
| `YZ.yay(name, data)` (`emit`) | emit an event (modules may use it for their own events) |
| `YZ.ekle(moduleName, api | (YZ)=>api)` (`register`) | **Registration hook.** The fields of `api` are added to `YZ`; plain objects (e.g. `arayuz`) are merged field by field; names owned by the core are not replaced (a warning is logged). Direct assignment `YZ.gom = fn` is valid too |
| `YZ.durumEkle(name, fn)` (`addStatusInfo`) | `durum().ekler[name] = fn()` |
| SPEC functions | `gom benzerlik esle siniflandir ogret modeller modelSil modelDisaAktar modelIceAktar kumele yonlendir sohbet cikar oku gor gorselGom hat arayuz.sohbetAc arayuz.kapat` are **placeholders** until registered: `Promise.reject(Error{kod:'YETENEK_YOK', message:'Bu yetenek bu dosyada yok: YZ.x …'})`; `durum().yetenekler[x]` tells which are filled |
| `YZ.manifest()` | the manifest object (`roller`, `varliklar`) |
| `YZ.ayar` (`settings`) | `{bosSure:300000, iptalBekle:4000, hareketsizMs:180000, dosyaSor:true, dogrula:true, yukleme:'tam'|'serit'|'yok', depo:true, depoDogrula?}` (can be changed at run time) |
| `YZ.yukle(role)` / `YZ.bosalt(role?)` (`load` / `unload`) | start / shut down the engine of a role ahead of time (a convenience outside the SPEC) |
| `YZ.yukleme.gizle()` / `.ciz(ratio, text)` (`loading.hide` / `.draw`) | the startup bar (shadow DOM, `[data-yz-yukleme]`). It goes away by itself after `YZ.hazir`; without a UI module a short "ready" summary stays |
| `YZ._adlar` | the English name table used by `window.LocalAI` |

### Assets — `YZ.varlik` (`LocalAI.assets`). Resolution order: embedded → added in memory → model store → file from the user
```
al(name, {sor:false, depo:true}) → Promise<Blob>    Error{kod:'VARLIK_YOK'} if not found; with sor:true the file dialog comes first
nerede(name) → 'gomulu'|'bellek'|'depo'|null  (synchronous)      var(name) → boolean
metin(name) / json(name) / bayt(name)                            ekle(name, Blob|ArrayBuffer|Uint8Array|string) / cikar(name)   (memory only)
liste() → [{ad, boyut, ozet, kaynak}]                            depoyaAktar(names?, {ilerleme}) → records   (embedded/in-memory → store)
dosyaSor = (name, {boyut, ozet}) → Promise<Blob|null>            replaceable; default: a shadow-DOM dialog (Turkish), size + digest check, "save to store"
dosyaVazgec()                                                    closes open/queued file dialogs (their calls end with VARLIK_YOK)
```
A store record is used only if its digest equals `varliklar[name].ozet` in the manifest (other content under the same name is ignored).

### Model store — `YZ.depo` (`LocalAI.store`; IndexedDB `yz_depo`, version 1)
Object stores: `kayit` (key `name + '@' + digest`, index `ad`) and `veri` (`[key, i]` → 32 MiB `Blob`; `ArrayBuffer` if Blobs cannot be stored).
All `file://` pages share this database whatever their folder, which is what makes "thin" pages possible.
```
koy(name, data, {ozet?, ilerleme(doneBytes, total)}) → {anahtar, ad, boyut, ozet, parca, parcaBoyut, bicim, tur, zaman, surum}
al(name, {ozet?, dogrula?}) → Blob|null (without digest: newest record of that name)     bilgi(name, {ozet?})     liste()     sil(name, {ozet?}) → count     temizle()
kota() → {kullanim, kota, kalici, depoBayt}     kaliciYap()     ozet(blob) → yz16 hex
```
Errors: `DEPO_YOK`, `DEPO_DOLU`, `DEPO_HATA`, `DEPO_BOZUK`, `GECERSIZ` (messages in Turkish). Changes are announced to other tabs through `BroadcastChannel('yz_depo')`.

**Content is verified on read.** `YZ.depo.al(name)` recomputes the record's "yz16" digest once per session; on a mismatch the record is
deleted, a `'hata'` event is emitted and `Error{kod:'DEPO_BOZUK'}` is thrown (the asset counts as missing; the engine rejects with
`MOTOR_YOK` + reason). `al(name, {dogrula:false})` skips the check; `YZ.ayar.depoDogrula`: `true` (default, everything) | `false` (off) |
a number (model files larger than that many bytes are skipped; `rt/*` is always verified). Cost: one SHA-256 pass per file on first use
(no measurable difference with the 26 MB dev store; **not measured** for a 1 GB model).

### Engine manager — `YZ.motor` (`LocalAI.engine`)
```
tanimla(name, {isci:'rt/<name>/worker.js', roller:[…], varliklar:(manifest,YZ)→{localName: assetName|Blob}|[names], ayar:(manifest,YZ)→object | object,
               bosSure(ms, 0=never), iptalBekle(ms), sirali(true), sor(true), baslatZamanAsimi(ms)})
cagir(name, op, args, {ilerleme(data), parca(data), sinyal:AbortSignal, transfer:[…], zamanAsimi:ms}) → Promise<data>
baslat(name) · bosalt(name?) · durum(name?) · var(name) · girdiler(name) → {varliklar:{name:Blob}, ayar} · rolAta(role, engine|null) · rolMotoru(role) · ayar({…})
```
- The worker is started on the first `cagir` as a **classic Blob worker** from the asset `rt/<name>/worker.js` and receives
  `{id, op:'baslat', args:{varliklar:{name:Blob}, ayar}}`. Without a definition: `varliklar` = the available `rt/<name>/*` (except worker.js) + the
  files of the roles bound to this engine (a missing file is requested from the user only if the engine has a single role); `ayar` =
  `{roller, surum}` + (for a single-role engine) the fields of that role at top level.
- If the client calls `cagir(name,'baslat',{varliklar,ayar})` the worker does not get a second `baslat`: if the engine is not running it is
  started with the client's assets/settings.
- Protocol: worker → `{id, ev:'ilerleme'|'parca'|'bitti'|'hata', veri}` (progress / chunk / done / error). `hata.veri`: a string or
  `{mesaj, kod, ayrinti?, yigin?}` → `Error{message, kod, motor, op, ayrinti}`. A message without `id` or with an unknown `id` is ignored
  (`{ev:'gunluk'}` → `'gunluk'` event).
- Cancel: `{id:<new>, op:'iptal', args:{hedefId}}`. If the worker closes the job with `bitti` (partial result) the promise resolves; if it
  closes with `hata` the promise rejects with `AbortError` (`kod:'IPTAL'`). If no answer arrives within `iptalBekle` ms the worker is killed
  (the promise rejects with `AbortError`) and restarted on the next call. A queued job is cancelled before it reaches the worker.
- Crash (`worker.onerror`/`messageerror`): pending jobs fail with `MOTOR_COKTU`, the worker is closed, the next call restarts it
  (`durum().cokme`, `.baslatma`).
- **Watchdog** (`YZ.ayar.hareketsizMs`, default 180000): if an engine with pending jobs sends no message at all for that long (three times
  as long during start), the worker is considered dead: pending jobs reject with `MOTOR_COKTU`, the next call restarts the engine. `0` → off.
  The time is long on purpose: single-threaded WASM cannot post messages while inside a long call; a short threshold would kill a healthy
  engine on a slow machine.
- **Runtime check.** Before an engine starts, its `rt/<engine>/` assets are looked up; if they are missing, `MOTOR_YOK` is returned WITHOUT
  asking the user for a model file (the message names the missing file and the remedy; "embedded but corrupt" + reason for a damaged file).
- After `bosSure` idle (default 5 min) → `terminate()`, the RAM is released; the next call starts it again. Other codes: `MOTOR_KAPANDI`,
  `MOTOR_HATA`, `ZAMAN_ASIMI`.
- Role → engine: `llm→llm, embed→enc, imgEmbed→enc, ocr→ocr`; `tanimla(..., {roller})` or `rolAta` changes it (`null` = a role that needs no worker).

### Engine clients — `YZ.istemciKaydet(engine, exports)` / `YZ.istemciler`
If `engines/<engine>/client.js` is an ES module (only `export`, no `import`), the builder turns it into an IIFE and calls `istemciKaydet`.
Conventions: a function whose name ends in `…MotorTanimi` → `motor.tanimla(engine, f())`; the first function whose name ends in `…Istemci` →
`instance = f({gonder:(op,args,sec)=>YZ.motor.cagir(engine,op,args,sec), varliklar:()=>Promise<{name:Blob}>, ayar, varlikAl, dosyaVazgec,
workerKod:()=>Promise<Blob|null>, roller, manifest, YZ})`.
Just before `YZ.hazir` resolves, `sohbet, cikar, gor` (role `llm`), `oku` (`ocr`), `gom` (`embed`), `gorselGom` (`imgEmbed`) that are still
placeholders are bound to the method of the same name on the engine client. If skills/ui register the same name, theirs wins.
- `workerKod` gives the client the engine's `rt/<engine>/worker.js` asset. The `enc` client uses it in "hybrid" mode: the first worker belongs
  to the engine manager, for batch jobs the client opens extra workers itself. When the `'motor'` event reports `bosaltildi`/`bosta`, the
  client's `kucult(0)` method (if any) is called so that the extra workers are closed too.
- `'manifest'` event `{roller}`: emitted when role definitions change at run time (`YZ._cekirdek.manifestYaz`). If the client has
  `rolTanimla(role, definition|null)` it is called; otherwise the engine is shut down and restarted with the new definition on the next call.

### Copy / embedder support — `YZ.yuk` (`LocalAI.payload`), `YZ._cekirdek`
```
YZ.yuk.kopyaHtml({mod:'tam'|'ince', varliklar?:[names], ekVarliklar?:{name:Blob}, manifest?, yukleme?, parca?:true, kabuk?, ilerleme}) → Promise<Blob>
YZ.yuk.etiketYaz(name, blob, {gz?, ilerleme}) → {blob, bilgi:{ad,boyut,ozet,parca,yuk,gz}}      YZ.yuk.indir(blob, fileName)      YZ.yuk.dizin()      YZ.yuk.BLOK
YZ._cekirdek = { kaynak() → {kernelJs, css:'', manifest, bas, son, kanca:'window.YZ&&YZ._c&&YZ._c()', sonKanca}, varliklar() → Map<name,Blob>,
                 depo (= YZ.depo), manifestYaz(m) }         (the adapter the embedder module expects; manifestYaz is valid for the session only)
```
For assets without an index (embedder format, `data-bp`) the `ozet` is built from the chunk SHA-256s (the same value as the builder's "yz16"
digest when the chunks are raw 16 MiB blocks): in a copied / embedded file `YZ.varlik.liste()` shows the digests and `depoyaAktar` produces
the same store key.

## Builder (`build/build.mjs`)
Plain node, no dependencies, writes no date (same input → same SHA-256; built twice and compared). Can be imported as `derle(options)`.
- Engines: `engines/<name>/dist/worker.js` is required. If `dist/assets.json` exists, every object in it of the form
  `{ad:'rt/…'|'m/…', dosya:'relative path'}` is an asset (the first definition wins; with `--hafif` those marked `zorunlu:false` are skipped);
  otherwise every file under `dist/` becomes `rt/<name>/<path>`. Client: `<engine>/client.js` or `dist/client.js`.
- Modules: `{skills,ui,embedder}/dist/*.js` (sorted by name); without `dist/*.js`, `<module>/<module>.js`. A missing module/engine is skipped
  with a warning. An optional `hosts/` directory (host-specific embedder add-ons, not part of this repository) is bundled the same way if present.
- Manifest: `kaynaklar: {assetName: path}` in the `--manifest` file (paths relative to the manifest file) names the files to embed; `kaynaklar` and
  `aciklama` are removed from the manifest written into the HTML and `varliklar:{name:{boyut, ozet}}` is added. Without `--manifest` the builder
  runs `models/hazirla.mjs` and uses `models/manifest.dev.json`; real-model manifests are described in `models/README.md`.
- Outputs: the HTML, a `.build.json` next to it (sizes, digests, warnings) and `core/dist/core.js` (the core as one file; generated, gitignored).
- Without `--mod` **both** files are produced (full + thin); `--mod=tam|ince` produces one; if `--out` is an `.html` path only the full file.
- Options (names are Turkish):

| Option | Meaning |
|---|---|
| `--mod=tam\|ince` | full (everything embedded) or thin (assets from the model store) |
| `--manifest=<path>\|yok` | build manifest; `yok` = no roles |
| `--out=<dir \| file.html>` | output (default `dist/`) |
| `--kok=<dir>` | kernel root (default: the repository root) |
| `--ad=<fileName.html>`, `--baslik=<title>` | output file name, page title |
| `--yukleme=tam\|serit\|yok` | loading screen: full card, thin strip, none |
| `--motorlar=a,b`, `--moduller=a,b` | engines / modules to include |
| `--motor=name=dir`, `--betik=name=file.js`, `--ek=assetName=file` | add an engine directory, an extra script, an extra asset |
| `--gzip=auto\|yok` | per-chunk gzip |
| `--hafif` | skip engine assets marked `zorunlu:false` (optional) |
| `--dogrula=0` | the page skips the SHA-256 check of embedded chunks |
| `--uygulama=0` | do not add the standalone-app slot |
| `--hazirla=0` | do not run `models/hazirla.mjs` |
| `--sessiz` | quiet |

## Test infrastructure (`test/`)
- `yardimci.mjs`: `tarayiciAc(profile?)` (persistent profile, offline + a route that aborts every non-`file://` request, request log; requests cut
  by the CSP are told apart), `sayfaAc(ctx, html, {onceBetik})`, `denetci()` (assertion collector), `rssOlc(pid)`, `tarayiciPid(profile)`.
- `motorlar/eko/`: a test engine ("echo") that speaks the SPEC protocol (`eko, say, uzun, hata, cok, tak, varlik, tara, ag, wasm, bellek, bilgi`) + an ESM `client.js`.
  In another module's test: `derle({motorlar:['eko'], motorDizinleri:{eko:'core/test/motorlar/eko'}, …})`.
- Playwright with Chromium must be installed (`require('playwright')`). `buyuk.mjs` and the RSS helpers read `/proc` (Linux only).

## Measured results

**Functional test (`test/calistir.mjs`): 112/112 passed.** Covers: deterministic build; byte-exactness of 5 assets in a full page (0 B … 40 MB,
3 chunks, gzipped and raw); progress events while parsing; removal of the payload nodes; exactly two globals; registration hooks; the English view
(`LocalAI`: same function objects, late registration, write-through, enumeration, agreement with `docs/API-names.md`); engine protocol (lazy start,
streaming, transfer, error propagation, 3 kinds of cancellation, killing a stuck worker, restart after a crash, timeout, idle shutdown); CSP (from the
main page and from inside a worker fetch/XHR/img/script/importScripts/WebSocket are blocked; inside the worker wasm, `instantiateStreaming(blob:)`,
eval, `importScripts(blob:)` and a nested worker work); model store (put/get/list/delete, versions do not collide, Blob format); **a thin page in
another folder running from the store** (same session and after a browser restart); rejection of a store record with the wrong content; the file
dialog (wrong file rejected, right file, save to store, Cancel); the table decoder on a page with `fromBase64` removed; opening full/thin copies
produced in the browser; a file with one corrupt byte and a truncated file; a host page in embedder format (data-bp); requests reaching the
network layer = 0.

**Large asset (`test/buyuk.mjs`)** — random (incompressible) fake model, echo engine, measured with Playwright attached (DevTools open):

| | 300 MB | 1000 MB |
|---|---|---|
| HTML size / build time | 400 MB / 1.3 s | 1333 MB / 6.6 s |
| open → `YZ.hazir` | 3.2 s | 17.8 s |
| of which base64 decoding | 0.44 s | 2.2 s |
| peak RSS while opening, all processes / renderer | 1415 / 803 MB | 3013 / 1730 MB |
| after load + GC, all processes / renderer | 814 / 189 MB | 1514 / 190 MB |
| frames during parsing / longest frame gap | 134 / 83 ms | 683 / 183 ms |
| worker reads the Blob end to end | 0.27 s | 1.3 s |
| `depoyaAktar` (copy to store) | 0.32 s | 3.7 s |
| **thin page (another folder), from the store**: `YZ.hazir` | 0.15 s | 0.32 s |
| thin: worker reads the model from the store end to end | 0.29–0.37 s | 1.6–2.1 s |
| thin: peak RSS, all processes (empty browser 376 MB) | 553 MB | 573 MB |
| profile directory (the store) | 302 MB | 1002 MB |

The loading bar is painted while parsing is in progress (screenshot taken at 32% with `readyState === 'loading'`; the script writes it to
`test/buyuk-<MB>mb-yukleme.png`). After a browser restart the thin page opened with the same timings. The embedded bytes do not sit on the JS
heap (JS heap 10 MB); they are held in the Blob store (browser process).

**Smoke test with the real engines (`test/dist-duman.mjs`)**, on the 26.6 MB dev build (llm + enc + ocr engines, skills, ui, embedder; toy models):
7/7 checks passed. `YZ.hazir` after 0.6 s; `YZ.sohbet` (tiny-tr) streamed the correct JSON; `YZ.cikar` returned a valid object; `YZ.gom` returned
64-dimensional unit vectors; `YZ.oku` read the synthetic test image correctly; `LocalAI.classify` / `LocalAI.similarity` returned exactly what
`YZ.siniflandir` / `YZ.benzerlik` returned; the thin file ran the real llm and enc engines from the store after `depoyaAktar`; requests reaching the
network layer 0, page errors 0. (In the original measurement one run, made right after the ocr engine had been rebuilt, returned garbled text for the same
synthetic image; the run reported here read it correctly. One run each, so treat OCR on this image as "usually works".)

## Deviations from / additions to the SPEC
1. `YZ.durum()` returns a synchronous object, not a Promise (the SPEC signature is `→ {…}`; `await` gives the same result).
2. Payload tags are `data-yz/-i/-n/-s/-gz` + `YZ._y()` (the older `data-bp…` + `YZ._c()` is decoded too). Chunk size is fixed at 16 MiB.
3. The asset digest is not a plain SHA-256 but the "yz16" tree digest; the store key is content addressed (`name@digest`).
4. The manifest in the HTML has an extra `varliklar` field; the build manifest has `kaynaklar` and `aciklama`, read only by the builder.
5. The thin file is named `YZ_Cekirdek_v<version>_ince.html`.
6. `YZ.hazir` resolves even with a corrupt payload (it never rejects).
7. Public members that are not in the SPEC: `surum, yay, ekle, durumEkle, manifest, varlik, depo, motor, yuk, yukleme, moduller, ayar, istemciler,
   istemciKaydet, yukle, bosalt, _y, _c, _son, _cekirdek, _adlar`; the `'manifest'` event.
8. The CSP contains `'unsafe-inline'` (all code is inline) and `'unsafe-eval'`; every network directive allows only `blob:`/`data:`.
9. A second global, `window.LocalAI` (English names). The original SPEC promised a single global; there are now exactly two, and `docs/SPEC.md` says so.
10. Payload errors are reported in Turkish with code `YUK_BOZUK` (invalid base64 / corrupt gzip / missing chunk); the original message is in `ayrinti`.
    The size on the startup card is labelled "(dosyadaki sıkıştırılmış boyut)" = "compressed size in the file".

## Not verified
- Windows, Edge, real Chrome stable, headed (non-headless) use; an embedded payload larger than 1 GB; a machine with 8 GB RAM.
- Open times without DevTools attached (the 17.8 s for 1 GB above was measured with Playwright attached and with every chunk moved into a Blob).
- The real operating-system file picker (the tests use `setInputFiles`); `showSaveFilePicker`.
- Whether the real engines work without `'unsafe-eval'`; a screenshot of the `--yukleme=serit` look (only the DOM was checked).
- IndexedDB behaviour under quota pressure / eviction (`persist()` was not called); the `tampon` (ArrayBuffer) fallback in a browser that cannot store Blobs.
- The `--gzip=yok` and `--dogrula=0` options.
- `window.LocalAI` in a browser without `Proxy`/`WeakMap` (the global is then simply not installed; not tested).
