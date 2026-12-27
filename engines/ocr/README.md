# engines/ocr: OCR engine (tesseract.js-core, tur+eng)

One classic-worker script (`dist/worker.js`); the core wasm and the language data are given as **Blobs** with `baslat`. The
`tesseract.js` wrapper is not used (it opens its own worker and fetches the core and the languages from URLs); the Emscripten glue
code of `tesseract.js-core` 7.0.0 is embedded in the worker, the wasm is instantiated from a Blob through the `instantiateWasm`
hook, and the traineddata is written into the Emscripten in-memory file system. There is no `fetch` / XHR / `importScripts` call.

Every number below was measured on one machine: Linux, Intel Xeon 2.1 GHz (4 virtual cores), Playwright Chromium (headless),
`file://`, every request other than `file/blob/data` aborted, single thread. Nothing was run on Windows or Edge. Everything that was
not run is under "Not verified".

Identifiers, wire fields, option names, error codes and the user-facing error messages are Turkish (the project was developed in
Turkish); they are part of the public interface and are kept as they are.

## Build and test from a fresh clone

```
cd engines/ocr
npm ci                          # tesseract.js-core 7.0.0, @tesseract.js-data/tur + /eng 1.0.0 (4.0.0_best_int)
node build.mjs                  # → dist/worker.js, dist/assets.json, asset copies, test/out/*.html   (--hedef=20 --psm='{…}')
node test/test.mjs              # 49 functional checks          (npm test = build + this)
```

Requirements: Node.js with npm (built and tested here with Node.js v22.24.0; older versions were not tried), and for the tests a `playwright` package with Chromium that Node can resolve (for example through
`NODE_PATH`); Playwright is not a dependency of this package. `dist/`, `node_modules/` and `test/out/` are not committed.

The build is deterministic and uses no bundler: `build.mjs` concatenates the two Emscripten glue files of `tesseract.js-core`
(`tesseract-core-simd-lstm.js`, `tesseract-core-lstm.js`) with `src/worker.src.js` into one IIFE and copies the wasm files and the
traineddata. `npm ci && node build.mjs` in a clean copy of this directory produced byte-identical files (compared by SHA-256).

**Vendored code is not patched.** The only treatment of third-party code is a wrapper: each glue file is placed inside a function
scope in which `exports`, `module`, `define`, `require`, `process`, `__filename` and `__dirname` are `undefined`, so that the glue
takes its plain-browser path inside the classic worker, and the factory (`TesseractCore`) is returned to the engine. Build-time
placeholders in `src/worker.src.js` (`__OCR_SURUM__`, `__HEDEF_YUKSEKLIK__`, `__PSM_VARSAYILAN__`, `__GENISLET__`) are replaced with
the version and the default settings. The build fails if the result contains `</script` or `<!--`.

Measurement and debugging tools (optional; they use only committed files, results go to the console or to `test/out/`):

```
node test/olc.mjs --set=varsayilan --ayrinti --cikti=test/out/varsayilan.json     # accuracy + time (sets: onisleme hedef psm dil ikili egim yerel mod …)
node test/ozet.mjs test/out/*.json    # prints measurement files as a short table
node test/hiz.mjs  ·  node test/bellek.mjs 6  ·  node test/buyukyazi.mjs  ·  node test/onizle.mjs <sample> '<options json>' <out.png>
node test/cekirdek.mjs <kernel.html>  # needs a kernel HTML built with the ocr engine, see "Trying it with the kernel"
node test/uret.mjs                    # regenerates the committed measurement images in test/veri (30 images + dizin.json)
```
`test/uret.mjs` renders with the fonts Inter, Liberation Sans, Carlito and DejaVu Sans; without them the images come out different
from the committed ones, so only re-run it deliberately. `test/bellek.mjs` reads the renderer RSS with `ps` (Linux).

## Files

| File | What |
|---|---|
| `dist/worker.js` | Single-file classic-worker IIFE (230 KB). Contains the glue code of the simd-lstm and lstm cores + the engine. Contains no `</script` and no `<!--` (checked by the builder). Generated. |
| `dist/assets.json` | Asset list: `{ad:'rt/ocr/…'|'m/tess/…', dosya, bayt, sha256, gzipBayt, gzipBase64Bayt, zorunlu}` + `manifestRol`. Generated. |
| `dist/*.wasm`, `dist/*.traineddata.gz` | Copies of the assets to embed. Generated. |
| `client.js` | Main-thread client (ES module, exports only; no globals) |
| `src/worker.src.js` | Engine source · `build.mjs` builder |
| `test/sayfa.html` | Template of the self-contained test pages |
| `test/out/ocr-deneme*.html` | Generated self-contained test pages (mimic the kernel store; pick a file / Ctrl+V, box drawing, table). `-yedek`: the non-SIMD core is embedded too; `-siki`: `connect-src 'none'` |
| `test/veri/` | Committed measurement images (synthetic, rendered in Chromium) + `dizin.json` with the ground-truth text |

## Third-party components

Read from `node_modules/*/package.json` and the license files of the installed packages.

| Package | Version | License | What ends up in `dist/` (and in the single HTML) |
|---|---|---|---|
| `tesseract.js-core` | 7.0.0 | Apache-2.0 (`LICENSE`) | `tesseract-core-simd-lstm.js` and `tesseract-core-lstm.js` (Emscripten glue) concatenated unminified into `worker.js` (`rt/ocr/worker.js`); `tesseract-core-simd-lstm.wasm` copied (`rt/ocr/tesseract-core-simd-lstm.wasm`, required); `tesseract-core-lstm.wasm` copied (`rt/ocr/tesseract-core-lstm.wasm`, optional fallback). The wasm is a build of Tesseract (reported at run time as 5.1.0-288-g2a9c1) and its dependencies. |
| `@tesseract.js-data/tur` | 1.0.0 | MIT according to its `package.json`; the package ships no license file. The file itself is Tesseract `tessdata_best` data converted to integer (`4.0.0_best_int`); upstream tessdata is published under Apache-2.0. | `4.0.0_best_int/tur.traineddata.gz` copied (`m/tess/tur.traineddata.gz`, required) |
| `@tesseract.js-data/eng` | 1.0.0 | same as above | `4.0.0_best_int/eng.traineddata.gz` copied (`m/tess/eng.traineddata.gz`, optional) |

No other package is installed or shipped (`tesseract.js` itself and `esbuild` are not dependencies of this engine).

## Size (runtime + data)

| Asset | raw | gzip | in the HTML (gzip+base64) | raw base64 |
|---|---|---|---|---|
| `rt/ocr/worker.js` | 229,743 B | 66,731 B | 88,976 B | 306,324 B |
| `rt/ocr/tesseract-core-simd-lstm.wasm` (required) | 2,857,601 B | 1,064,026 B | 1,418,704 B | 3,810,136 B |
| `m/tess/tur.traineddata.gz` (required; already gzip) | 2,141,291 B | n/a | 2,855,056 B | 2,855,056 B |
| `m/tess/eng.traineddata.gz` (optional; already gzip) | 2,952,873 B | n/a | 3,937,164 B | 3,937,164 B |
| `rt/ocr/tesseract-core-lstm.wasm` (optional, non-SIMD fallback) | 2,855,361 B | 1,063,558 B | 1,418,080 B | 3,807,148 B |
| **Minimum (worker + simd + tur)** | 5.23 MB | 3.27 MB | **4.36 MB** | 6.97 MB |
| **Recommended (+ eng)** | 8.18 MB | 6.22 MB | **8.30 MB** | 10.91 MB |
| Everything (+ non-SIMD fallback) | 11.04 MB | 7.29 MB | 9.72 MB | 14.72 MB |

In the total rows MB = 10^6 bytes. Decompressed traineddata in memory: tur 4,680,866 B, eng 5,199,098 B (the worker inflates the
gzip with `DecompressionStream`). The non-SIMD fallback is not "cheap" (+1.42 MB of HTML, 2.2 to 2.8 times slower); SIMD is always
present on the target Chrome/Edge → `zorunlu:false`. The kernel builder gzips the wasm itself; the traineddata is already gzip and
is not compressed again.

## Public interface

### Worker protocol (as in the spec)
`main → {id, op, args}` · `worker → {id, ev:'ilerleme'|'bitti'|'hata', veri}` (`'parca'` is not used).

| op | args | `bitti.veri` |
|---|---|---|
| `baslat` | `{varliklar:{ad:Blob|ArrayBuffer|Uint8Array}, ayar}` | `{surum, hazir, varyant:'simd-lstm'|'lstm', simd, tesseract, diller:[…], etkinDil, yiginBayt, yenidenKurma}` |
| `oku` | `{gorsel: Blob|ImageBitmap|ImageData|{data,width,height}, secenek}` | result object (below) |
| `iptal` | `{hedefId}` | `{tamam:true}` (the target job closes with `hata {kod:'IPTAL'}`) |
| `durum` | none | same shape as `baslat` |
| `kapat` | none | `{tamam:true}` |

- Asset names are recognised **by suffix**: `…tesseract-core-simd-lstm.wasm`, `…tesseract-core-lstm.wasm`, `…<lang>.traineddata` or
  `.traineddata.gz` (gzip is detected by its magic bytes). The language code is read from the file name; there is no constant tied
  to a model name in the code, so if other language data is added `dil:'deu'` works.
- `ayar`: `{dil?:'tur'|'tur+eng'|…  (default recognition language), simd?:false (force the fallback), oku?:{…default oku options}}`.
  `ayar.diller` (the list in the manifest role) only counts as "loaded languages" and does NOT change the default language (see Deviations 1).
- `hata.veri`: `{kod, mesaj, ek, ayrinti}` (Turkish message). Codes: `OCR_CEKIRDEK_YOK`, `OCR_SIMD_YOK`, `OCR_DIL_YOK`, `OCR_DIL_EKSIK`,
  `OCR_WASM`, `OCR_INIT`, `OCR_GZIP`, `OCR_VARLIK`, `OCR_HAZIR_DEGIL`, `OCR_GORSEL`, `OCR_CEKIRDEK`, `OCR_OP`, `IPTAL`; in the client
  additionally `OCR_YOK`, `OCR_WORKER`.
- `ilerleme.veri`: `{asama:'hazirlik'|'tanima', oran:0..1}` (during recognition, Tesseract's own percentage, at ≥120 ms intervals).
- Jobs are sequential inside the worker. Recognition (`Recognize`) is synchronous; an `iptal` message is processed in the preparation
  stage or as soon as recognition finishes (the job closes with `IPTAL`). To interrupt in the middle of recognition the worker is
  killed (done by the client or by the kernel's engine manager).

### Result of `oku`
```
{ metin,                                   lines joined with '\n'
  satirlar:  [{metin, kutu:[x,y,w,h], guven:0..1}],
  kelimeler: [{metin, kutu:[x,y,w,h], guven:0..1, ham?:'reading before the repair', q?:true}],
  guven,                                   length-weighted mean
  tablo?: {satirlar:[{hucreler:[…], kutu, guven, birlesik}], sutunlar:[{x0,x1}], metin:'cells \t, rows \n'},     if mod:'tablo' or tablo:true
  bilgi: {w,h, mod, psm, dil, sira, olcek, harfYuksekligi, egim, ters, yerel, zeminOran, kontrast, ikili, islenen:[w,h], varyant, q, onarilan,
          sureMs:{cozme, hazirlik, tanima, sonIslem, toplam}} }
```
Boxes are **in the pixels of the source image** (scaling / rotation is undone; on a skewed page it is the enclosing box). Measured:
largest edge difference 0.5 px for words drawn on a canvas at a known position.

### `secenek` (all optional)
| Option | Default | Description |
|---|---|---|
| `dil` | `'tur'` | `'tur'`, `'tur+eng'`, `'eng'` or an array `['tur','eng']`. A language that is not loaded → `OCR_DIL_EKSIK` |
| `mod` | `'oto'` | `'ekran'` (screenshot; no skew search) · `'belge'` (document) · `'tablo'` (table; `tablo` is added to the result) · `'oto'` (document if skew was found or letters are ≥18 px, otherwise screenshot) |
| `psm` | 3 | Number or name: `oto`=3, `tekSutun`=4, `blok`=6, `satir`=7, `kelime`=8, `seyrek`=11, `seyrekOsd`=12, `hamSatir`=13 |
| `olcek` | auto | Number = fixed scale; `false` = no scaling. Auto: capital letter height → `hedefYukseklik` |
| `hedefYukseklik` | 20 (flat-background screenshot) / 30 (noisy scan) | Capital letter height after scaling, px. Scale between 0.5 and 5, taken as 1 if between 0.8 and 1.25; clipped above `azamiPiksel` (16 MP) |
| `egim` | `'oto'` except in mod `ekran` | `true/'oto'`, `false` or degrees. Auto: ±15° (`azamiEgim`), 0.1° step, projection sharpness |
| `yerel` | auto | Local background normalisation (dark theme, selected row, coloured button → black on white). Turns itself off if the flat-background ratio is < 0.45 (noisy scan) |
| `cizgiSil` | `true` | Table rules, frames, underlines are erased (while local normalisation is on) |
| `ters` | auto | Dark-theme inversion (when local is off; Otsu's dark class > 50%) |
| `kontrast` | `true` | Gray stretch at low contrast |
| `ikili` | `false` | `true/'otsu'`: Otsu binarisation (after scaling). Gray input measured better → off by default |
| `sira` | `'oto'` | Line building: `'geometri'` (words are grouped into visual lines by vertical overlap) · `'tess'` (Tesseract block order). Auto: `tess` for multi-column running text, otherwise `geometri` |
| `tablo`, `sutunBosluk` (1.1 × letter), `sutunTolerans` | | Table extraction settings |
| `qOnar` | `true` | The `tur` model does not know q/Q; suspicious words are re-read one by one with `eng` (if eng is loaded) |
| `onar` | `true` | Number / date repair where the format is certain ("05412.2026"→"05.12.2026", "1475.250,75"→"1.475.250,75", "*1.250,00"→"-1.250,00"); the `ham` field keeps the original reading |
| `asgariGuven` | 0 | Words below this confidence are dropped |
| `dpi` (300), `tess:{variable:value}` | | Tesseract variables directly (e.g. `tessedit_char_whitelist`); reverted when the job finishes |
| `genislet`, `yumusatma`, `azamiPiksel`, `yerelEsik`, `qAzami`, `onizleme` | | Fine tuning / debugging (`onizleme:true` returns the gray image that goes to the core) |

### `client.js`
```js
export function ocrIstemci({gonder, varliklar, ayar})            // kernel: gonder(op,args,{ilerleme,sinyal,transfer}) → Promise<veri>; varliklar: {ad:Blob} | () => Promise<{ad:Blob}>
export function ocrIstemci({workerKod: Blob|string, varliklar, ayar, kesinIptal?, kesmeBeklemeMs?})   // lazily opens its own classic Blob worker
  → { baslat() → durum,
      oku(gorsel: Blob|HTMLCanvasElement|OffscreenCanvas|HTMLImageElement|ImageBitmap|ImageData, secenek?, {ilerleme, sinyal}?) → result,
      durum(), kapat() }
export function ocrOku(istemci, gorsel, {dil, …secenek, ilerleme?, sinyal?})                           // thin wrapper
```
- `oku` also accepts `ilerleme` / `sinyal` in its second argument (`YZ.oku(gorsel, {dil, sinyal})` works directly). A Canvas / Image is
  converted to a bitmap on the main thread with `createImageBitmap`; the caller's `ImageBitmap` is not transferred (it is copied)
  and stays with the caller.
- The engine opens lazily (first `oku`). Without assets: `OCR_YOK`, "OCR modeli bu dosyaya gömülmemiş. Metin okuma (OCR) kullanılamıyor."
- Cancellation (`sinyal`): the caller gets `AbortError` (`kod:'IPTAL'`) **immediately**. In own-worker mode, if the worker does not
  answer within 150 ms it is killed and rebuilt, and the other queued jobs are sent again to the new worker in the same order. In
  `gonder` mode killing the worker is left to the engine manager.
- Fit with the kernel: `ocrIstemci` is the only export whose name ends in `…Istemci`; the `oku` method of the instance is bound to
  `YZ.oku`. There is no `…MotorTanimi` export (the manager's default is enough: `rt/ocr/*` + the role's `dosyalar`).

## Preprocessing (inside the worker, pure JS + OffscreenCanvas)
1. Gray + Otsu → text mask; estimate of the capital letter height from connected components.
2. **Local background normalisation**: large connected regions of flat colour count as background, every pixel becomes "ink"
   `|gray − background|` relative to the nearest background level → dark theme, selected row (white on blue), coloured button and
   header band all turn into black on white in a single pass. Long horizontal / vertical runs (table rule, frame) are erased.
   It turns off when the flat-background ratio is low (scan with JPEG noise); global Otsu polarity + contrast stretch are used then.
3. **Scaling**: letter height → target (canvas `imageSmoothingQuality:'high'`), a margin is added.
4. **Deskew** (document / auto): sharpness of the projection profile; applied in the same canvas transform as the scaling.
5. Optional Otsu binarisation → to the core as PGM.
6. Result: TSV → word boxes into source coordinates; geometric line building; q repair with `tur` + auxiliary `eng`; number / date
   repair; table extraction (the empty vertical strips "voted for" by rows with several pieces = column separators; single-piece
   rows get `birlesik:true`).

## Measurements

Data (`test/uret.mjs`, screenshots of HTML in Chromium, ground truth known; all content is synthetic office / commerce text): a trade-account statement
table, an order list (selected row, coloured buttons, dark header band), a supplier form, a meeting note, English correspondence,
mixed TR/EN; 11 to 14 px; light and dark theme; 1× and 1.25× scale; fonts Inter, Liberation Sans ("arial"), Carlito ("calibri"), DejaVu
Sans. "Scan": serif page at roughly 150 dpi, rotation (1.7° / 2.4° / −4.2°) + blur + Gaussian noise + JPEG (0.45 to 0.62).
Metrics (`test/olcut.mjs`): CER = Levenshtein / true length (whitespace collapsed to single spaces); **TR** = error rate on the
letters `çğıöşüÇĞİÖŞÜ`; words = order-independent word recall. The raw outputs of the runs below are not part of the repository.

### With the default settings (last build, current data set)
| Group | Images | CER | Turkish letter errors | Words | Mean time |
|---|---|---|---|---|---|
| Screen (table/form/note, 11 to 14 px, light+dark) | 14 | **0.14 %** | **0/1075** | 99.4 % | 1.35 s |
| Screen with mixed backgrounds (order list) | 6 | 0.52 % | 0/570 | 98.5 % | 1.58 s |
| English + mixed language | 4 | 0.26 % | 0/78 | 98.2 % | 0.91 s |
| Scan (clean, skewed+noisy ×2, skewed table, two columns) | 5 | 0.15 % | 3/653 (0.5 %) | 99.1 % | 1.81 s |
| **All except the full screen (29 images, 26,796 characters)** | 29 | **0.24 %** | 3/2376 (0.1 %) | 99.0 % | 1.42 s |
| Full screen 1920×1080 (5 panels side by side) | 1 | 62.0 %* | n/a* | **99.2 %** | 6.7 s |

\* CER is meaningless on the full screen: because the panels stand side by side the reading order does not match the order of the
ground-truth text; 99.2% of the words are read correctly.
Worst single images: the two order lists `siparis-inter12-acik` and `siparis-arial14-acik-125` at 0.79% and the heavily degraded scan
(−4.2°, noise 26, JPEG 0.45) at 0.67%. Most of the remaining errors are `·`→`-`/`:`/`*` (middle dot) and punctuation.

The tables and sweeps **below this point** were measured on an earlier wording of the same synthetic data set (identical layouts,
fonts, sizes and degradations, different Turkish sentences, 26,485 characters). They were not repeated after the texts were
replaced; the default-settings table above shows that the totals moved only slightly (all images: 0.33 % then, 0.24 % now).

### Contribution of preprocessing (CER % / TR %; measured on the build with target=18)
| Step | Screen | Mixed bg | Eng+mixed | Scan | All |
|---|---|---|---|---|---|
| 0 raw (tur+eng, scale 1, Tesseract order) | 36.4 / 23.0 | 34.2 / 38.5 | 16.4 / 23.0 | 6.1 / 9.6 | 27.9 / 22.8 |
| 1 + geometric line order | 4.33 / 4.4 | 10.2 / 15.0 | 16.6 | 34.2† | 12.9 |
| 2 + dark-theme inversion | 4.28 / 3.6 | 9.67 / 15.4 | 16.6 | 24.2 | 10.7 |
| 3 + scaling | 1.19 / 1.9 | 3.57 / 12.1 | 0.00 | 25.0 | 6.48 |
| 4 + deskew | 1.19 / 1.9 | 3.57 / 12.1 | 0.00 | **0.15** / 0.6 | 1.41 / 3.9 |
| 5 + local background normalisation + line removal | 0.60 / 1.2 | **0.85** / 3.5 | 0.00 | 0.17 | 0.51 / 1.5 |
| 6 + language = tur only | 0.64 / **0.1** | 0.60 / **0.0** | 0.68 (q→g) | 0.28 / 0.3 | 0.56 / **0.1** |
| 7 + q repair (eng auxiliary) | 0.64 | 0.60 | 0.25 | 0.28 | 0.52 |
| 8 + number / date repair | 0.43 / 0.1 | 0.55 / 0.0 | 0.25 | 0.28 / 0.3 | 0.41 / 0.1 |

† on a skewed page geometric line building breaks until the skew is corrected; it recovers at step 4.

### Parameter sweeps (all on the build with target=18)
- **Target letter height** (screen CER): 16→0.28 · 18→0.43 · 20→0.30 · 24→0.29 · 28→0.39 · 32→0.42 · 36→0.30 · 42→0.33 · 50→0.43;
  time 1.2 s (16) → 2.0 s (42 to 50). On screenshots the differences between 16 and 50 are at noise level (±5 characters out of 11
  thousand); **~30 px is not needed**, enlarging only increases the time. The opposite on scans: target 16 to 20 → CER 3.9%, ≥24 → 0.2%.
  Decision: flat-background screen **20** (compared with 18, total errors 108 → 88 characters, and the `-`→`*` error at Liberation
  Sans 11 px disappears), noisy scan **30**.
- **Language**: `tur` TR error 0.1 % · `tur+eng` 1.2 % (screen) / 3.5 % (mixed backgrounds) · `eng+tur` 1.8 / 4.4 % · `eng` 100 %.
  `tur+eng` has CER 0.00 on English text. Decision: default `tur`, with `eng` for q/Q on suspicious words only.
- **PSM** (order=geometri): 3 → screen 0.43 / mixed 0.55 · 4 → 0.32 / 1.23 · 6 → 0.32 / 1.06 · 11, 12 → 0.49 / 0.61. Decision: 3.
- **Binarisation**: gray 0.41 (all) · JS Otsu 0.57 · Tesseract `thresholding_method=1` 1.42 · `=2` 1.35 (both around 5% on scans).
  Decision: gray input, Otsu optional.
- **Skew** (5 scans): off 24.0% → auto 0.28%. Angles found: 2.4° (true 2.4), −4.2° (−4.2), 1.7° (1.7).
- Single line, pure black/white, 10 to 96 px Arial, light+dark (`test/buyukyazi.mjs`, re-run on the current texts): **60/60** letter for
  letter (on the earlier texts 59/60: one lost space at 10 px); 56 to 96 px text is read after shrinking by 0.5 to 0.67, 60 to 150 ms per line.

### Time (best / first read, ms)
| Core / data | `baslat` | table 776×516 (12 px) | order list 848×341 (dark) | note 584×261 | skewed scan 1320×1030 |
|---|---|---|---|---|---|
| simd-lstm, tur+eng loaded | 153 | 1646 / 1812 | 1848 / 1925 | 946 / 946 | 2324 / 2324 |
| simd-lstm, tur only | 109 | 1578 / 2086 | 1434 / 1434 | 889 / 895 | 1817 / 1894 |
| lstm (non-SIMD fallback), tur+eng | 137 | 4174 / 5782 | 3561 / 3605 | 2273 / 3748 | 3829 / 5678 |

`baslat` = wasm compilation + inflating the gzip of the two language files + `Init` (median of 3 attempts). 85 to 95% of the time is
Tesseract recognition; preprocessing (decoding + preparation) takes 50 to 160 ms on a screenshot and 340 to 460 ms on a skewed scan.
Variation between measurements ±20% (the same image took 1.4 to 2.3 s in separate runs). Roughly: **0.7 to 2 s per screenshot, 6 to
7 s for a 1920×1080 full screen** (the column in the default-settings table). The q repair adds 0.1 to 0.2 s on an English page.

### Memory
Consecutive reads on the same page; wasm heap (`durum().yiginBayt`) and RSS of the largest renderer process after every round:
| Run | Reads | wasm heap | Renderer RSS (round 1 → last) |
|---|---|---|---|
| default settings, 29 images × 6 rounds | 174 | 59 MB (constant) | 260 → 255 MB |
| `hedefYukseklik:42` (scale up to 5), 29 images × 8 rounds | 232 | 130 MB (constant) | 397 → 365 MB |
| `hedefYukseklik:42` + 1920×1080 full screen (enlarged to 16 MP), 30 images × 8 rounds | 240 | 130 MB (constant) | 385 → 401 MB |

No leak was seen. The wasm heap does not shrink (it carries the footprint of the largest image); it is released when the kernel
closes the engine after 5 minutes of idleness.

### Functional test: 49/49 passed
Coverage: opening on `file://`; simd-lstm start; Blob / Canvas / ImageBitmap / ImageData inputs give the same text; result shape;
boxes in source pixels (measured 0.5 px); progress events; dark theme; table mode (4 columns: 16/16 rows, 63/64 cells letter for
letter; 6 columns: 10/10 rows, 60/60 cells); skewed scan (2.4° found); mixed backgrounds (selected row, dark header, button
labels); q repair; number / date repair (16/16 dates, 11/16 without the repair); order of two-column text; language selection;
Turkish errors (language not loaded, corrupt image, no core, no language data, no assets at all); running with only `tur`
embedded; cancellation (signal, hard cancel + rebuild, preservation of the queued job, already aborted signal); protocol (only
`ilerleme/bitti/hata`); no OCR-originated global on the page; non-SIMD fallback core; running under a `connect-src 'none'` CSP;
on all three pages requests reaching the network layer = 0, console/page errors = 0. Re-run after the repository was prepared: 49/49.

### Trying it with the kernel (`test/cekirdek.mjs`)
With the core builder a full HTML with only the ocr engine was produced in a temporary folder (11.3 MB) and opened on `file://`
with the network off: `YZ.durum().roller.ocr.var === true`; `YZ.oku(blob,{dil:'tur'})`, `YZ.oku(canvas)`,
`YZ.oku(imageBitmap,{dil:['tur','eng']})` → "Müşteri hesap özeti 2024" (first call 0.36 s including engine start-up);
`{mod:'tablo'}` → 4 columns; corrupt image → `OCR_GORSEL`; `{dil:'deu'}` → `OCR_DIL_EKSIK`; cancel with `{sinyal}` →
`AbortError/IPTAL` in 301 ms, the next read works; 0 external requests, 0 page errors.

## Bugs found and fixed during development
- **Pure black (#000) / pure white (#fff) text was read corrupted** (the "garbled text" seen in the kernel smoke test): in local
  normalisation the ink value 255 collided with the "line to be erased" marker and the insides of the letters were erased. Ink is
  capped at 254; a 12 to 72 px light+dark regression test was added.
- When the kernel passed `ayar.diller = ['tur','eng']` the default language became `tur+eng` (Turkish letter error 0.1 → 1.2 to
  3.5 %). Now only `ayar.dil` sets the default.
- Cancellation through the engine manager only returned to the caller when the job had finished; the client now rejects immediately
  on the signal, and the worker closes the job with `IPTAL` as soon as recognition finishes.
- Large canvases are released explicitly after every read (`width=0`).

## Deviations from the spec / additions
1. **The default language is `tur`, not `tur+eng`.** Both languages are loaded; `eng` is used for the q/Q repair and when
   `dil:'tur+eng'|'eng'` is requested. The reason is the language measurement above. With only `tur` embedded the engine works (the
   q repair turns off: `request` → `reguest`).
2. In the `oku` result, in addition to the spec fields: `guven`, `bilgi`, `tablo`; on words `ham`, `q`.
3. The second argument of `YZ.oku` takes all the options above and `ilerleme` / `sinyal` besides the spec's `{dil}`.
4. Extra ops: `durum`, `kapat`. No `'parca'` event (no streaming).
5. The target letter height is not the ~30 px suggested in the original task: screen 20, scan 30 (according to the measurement).
6. No in-worker cancellation in the middle of recognition (synchronous wasm, no SharedArrayBuffer on `file://`); a hard cancel =
   killing the worker.
7. The non-SIMD fallback core is an optional asset (`zorunlu:false`); if it is absent and the browser has no SIMD: `OCR_SIMD_YOK`.

## Notes for the other modules
- core: the embedded files are `@tesseract.js-data` **`4.0.0_best_int`** (tessdata_best converted to integer), not "tessdata_fast".
- core: a build that skips optional assets also skips `eng.traineddata.gz` (`zorunlu:false`) while `manifestRol.dosyalar` lists it;
  so that the role does not appear "incomplete", either treat eng as required or drop it from the list.
- skills/pipeline: for a screenshot of a transaction table, `YZ.oku(g, {mod:'tablo'})` → `tablo.satirlar[i].hucreler`; `tablo.metin`
  pastes into a spreadsheet (tab / newline).
- İ/I/ı/i confusion with the `tur` model was 10/2130 on the measured set (4 on the heavily degraded scan, 2 "I" → "İ" on English
  text); no extra dictionary correction was made.

## Not verified
- Windows, Edge, stable Chrome, headed use; real (non-synthetic) screenshots, phone photos, handwriting, real scanner output.
  Windows ClearType (sub-pixel coloured anti-aliasing) was not tried: the test images were produced with Linux grayscale
  anti-aliasing; Segoe UI / Tahoma / the real Arial / Calibri were not available (Liberation Sans and Carlito are metric-compatible
  equivalents, the letter shapes differ).
- 1.5× / 2× display scale, 9 to 10 px text (10 px was only seen in the single-line trial), images larger than 16 MP, skew larger
  than 15°, pages rotated by 90° / 180° (OSD data is not embedded).
- A real browser without SIMD (the fallback path was tested by forcing it with `ayar.simd=false`). A browser without `DecompressionStream`.
- **The root cause of a "page closed" error seen twice in long measurement runs was not proven.** On an earlier build, when the
  31-image set including the full-screen image was scanned back to back on the same page (around the 200th read at the 7th variant
  of the `hedef` sweep, around the 95th read when switching to `thresholding_method=2` in the `ikili` sweep), Playwright reported
  "Target page, context or browser has been closed". The same settings work on their own on a fresh page. After explicit release
  of the canvases was added, the same load (target 42, full screen included, 240 reads) completed without a crash and with constant
  RSS (Memory table); the `ikili` sweep also completed, excluding the full screen. However, the crash was not deliberately
  reproduced with the build from before the fix, so it is not certain that the fix removed the cause. No crash was ever seen with
  the default settings.
- Table extraction was only tested on two layouts, with 4 and 6 columns; merged cells, multi-line cells and tables whose columns
  touch without a gap were not tried.
- The `relaxedsimd` core of `tesseract.js-core` was not tried.

## Fix round (tester findings)
- `oku(…, {sinyal})`: if it is cancelled while the engine is opening (including while a file dialog is waiting) it returns
  immediately with `AbortError` and closes the open "choose file" dialog (`kur.dosyaVazgec`). If the runtime (`rt/ocr/worker.js`)
  is missing, the kernel raises `MOTOR_YOK` without asking for a model file.
