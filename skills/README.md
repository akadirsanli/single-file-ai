# skills — the kernel's skills layer

Pure JS on top of the engine interfaces: matching, classification, teaching, clustering, routing, pipelines (`hat`), Turkish text helpers.
A single file `skills.js` (≈240 KB, dependency-free, classic script; can be inlined into HTML — it contains no script close tag / comment opener).

The public API, option names, result fields, error codes and runtime messages are Turkish (`YZ.siniflandir`, `esik`, `'emin değil'` …); this document
explains them in English. Quick glossary: `esle` match · `siniflandir` classify · `ogret` teach · `kumele` cluster · `yonlendir` route · `hat` pipeline ·
`imza` signature · `gom` embed · `oku` read (OCR) · `sohbet` chat · `cikar` extract · `gor` see (vision) · `kural` rule · `esik` threshold ·
`etiket` label · `ornek` example · `emin değil` not sure · `yedek` fallback · `karma` hybrid.

| file | what |
|---|---|
| `skills.js` | **the product** (generated). `node build.mjs` concatenates `src/*.js` + `ornekler/*.json` + `src/cekirdek.b64` |
| `src/00..08-*.js` | source parts (bas, tr, mat, ngram, gomme, ogret, kumele, kural, hat, imza-on, imza, son) |
| `src/cekirdek.wat` / `.b64` | 352-byte WASM SIMD matrix multiplication (optional accelerator; `node build.mjs --wasm` recompiles it, needs `npm i --no-save wabt`) |
| `mock.js` | deterministic fake engines (tests only; never embedded in the product) |
| `ornekler/*.json` | ready-made example pipeline definitions (the same content is also returned by `YZ.beceri.ornekHatlar()`) |
| `test/test.html` | self-contained test page (double-click, runs from file://; `?hizli` = fast, `?s=filter`) |
| `test/suite.js`, `test/tarayici.js` | shared test suite (node + browser) and browser-specific tests |
| `test/node.test.js`, `test/chromium.test.js` | runners (`npm test`) |
| `test/out/` | output of the last run (inlined CSP pages, screenshot, JSON summary); generated, not committed |

## Attaching to the kernel

When `skills.js` loads (in a browser) it attaches itself; **it adds no global of its own; everything hangs off `window.YZ`** (the kernel exposes the same members under English names on its second global, `window.LocalAI`; see [`../docs/API-names.md`](../docs/API-names.md)):

* If `YZ.ekle` exists (core): `YZ.ekle('skills', {benzerlik, esle, siniflandir, ogret, modeller, modelSil, modelDisaAktar, modelIceAktar, kumele, yonlendir, hat, beceri:{…}})`
  and `YZ.durumEkle('gommeOnbellegi', …)`. Tried together with `core/dist/core.js` (the hook works; the page then has exactly the kernel's two globals, `YZ` and `LocalAI`).
* If there is no `YZ`, it creates `window.YZ = {}` and writes the same names; if core loads later it takes them over (core's "onceki" merge).
* **Engines are resolved at call time through `window.YZ`**: `YZ.gom`, `YZ.gorselGom`, `YZ.sohbet`, `YZ.cikar`, `YZ.gor`, `YZ.oku`.
  Core's placeholders (`_yzBos`) count as "absent" → Turkish error (`kod:'motorYok'`). This file **does not register / overwrite** those six functions.
* The embedding model identity is read from `YZ.durum().roller.embed.id` / `imgEmbed.id` and written into the model (no model-name constant in the code).
* node / tests: `const S = require('./skills.js'); const b = S.olustur(motor, ayar)`; in a browser `YZ.beceri.olustur(motor, ayar)`.

Injected engine interface: `{gom(metinler,{tur,sinyal})→Float32Array[], gorselGom(gorseller)→Float32Array[], llm:{sohbet(mesajlar,sec), cikar(metin,sema,sec), gor(gorsel,soru,sec)}, ocr:{oku(gorsel,sec)}}`
(an object, or a function returning one). `ayar`: `{depo:'bellek'|{al,koy,sil,liste,kosuAl,kosuKoy,kosuSil}, dbAdi='yz_ogrenme', onbellekBoyutu=20000, yigin=32, gommeKimligi(girdi)}`.

## SPEC API (everything returns a Promise; `hat` returns an object synchronously)

```
YZ.benzerlik(a, b[, {tur}])            a,b: text or vector → cosine
YZ.esle(sorgular, adaylar, {k=1, esik, simetrik, karma, ham, kendiHaric, ilerleme(ratio), sinyal}) → [[{i, skor}]]
      input: text | text[] | Float32Array[] | {veri,n,d}. For text, queries are embedded with the 'sorgu' (query) prefix and candidates with 'belge' (document)
      (simetrik:true → both 'sorgu'). karma:true → adEsle. ham:true → {k, n, idx:Int32Array, skor:Float32Array}
YZ.siniflandir(text|texts, etiketler | {model:'name'}, sec) → [{etiket, skor, hepsi:[{etiket, skor, ham?}]}]   (an ARRAY even for a single text)
      zero-shot sec: {aciklamalar:{label:'…'|['…']}|['…'], sablon:'… {etiket} …', cokEtiket, sicaklik=0.05, esik, merkezle}
        skor = softmax(cosine / sicaklik); cokEtiket → sigmoid((cos − mean)/sicaklik) and r.etiketler (skor ≥ esik=0.75)
        if esik is given and skor is below it: etiket = 'emin değil', r.tahmin = the actual prediction, r.eminDegil = true
      model sec: {eminDegilEsik}; the result also carries yakinlik (cosine to the nearest training example)
YZ.ogret(ad, [{metin|gorsel|vektor, etiket}], {yontem:'knn'|'lojistik'|'mlp'|'oto', ekle, kat=5, k=5, dengele=true,
      eminDegilEsik:'oto'|0..1, hedefDogruluk=0.9, yakinlikDenetimi=true, gizli=64, devir, l2, tohum, ilerleme, sinyal})
      → {ad, n, dogruluk, yontem, etiketler, dengeliDogruluk, makroF1, sinifBasina:{label:{n,kesinlik,duyarlilik,f1}},
         karisiklik[actual][predicted], kat, gecerleme, eminDegilEsik, kapsama, kabulDogruluk, uyarilar[], sureMs, denenen?}
YZ.modeller() → [{ad, yontem, girdi:'metin'|'gorsel', n, etiketler, boyut, dogruluk, makroF1, eminDegilEsik, gommeKimligi, olusturma, guncelleme, tarih}]
YZ.modelSil(ad) → true      YZ.modelDisaAktar(ad[, {nesne:true}]) → JSON TEXT (string)      YZ.modelIceAktar(json|object[, {ad}]) → {ad, n, yontem, etiketler, dogruluk}
YZ.kumele(texts|vectors, {k | esik, enAz=1, terimSayisi=5, ilerleme(ratio), sinyal}) → [{kume, uyeler:[i], ornek, ornekI, boyut, ic, terimler?, gurultu?}]
YZ.yonlendir(text|texts, [{ad, ornekler | aciklama | kosul}], {esik, hamEsik, varsayilan, sicaklik}) → {ad, skor, hepsi, neden?, tahmin?}
YZ.hat(tanim) → {ad, tanim, uyarilar, adimSayisi, calistir(girdiler, sec) → Promise<results>}      (throws synchronously if the definition is invalid)
```

Extras under `YZ.beceri`: `adEsle`, `tahmin(ad, girdiler)`, `ornekEkle(ad, ornekler)`, `sifirAtis`, `hatDogrula(tanim) → {gecerli, hatalar[], uyarilar[]}`,
`gom` / `gorselGom` (cached), `gomMatris`, `onbellek.{durum(),temizle()}`, `ornekHatlar()`, `arac` (below), `olustur`, `bagla`, `surum`, `EMIN_DEGIL`.

Errors are `Error` + `kod` (`motorYok`, `girdi`, `boyut`, `model`, `modelYok`, `depo`, `hat`, `kural`, `js`, `devam`, `baglam`, `iptal`); messages are in Turkish. Cancellation is an `AbortError`.

### Teaching details
* **kNN**: cosine nearest k, similarity-weighted vote × class weight; accuracy = leave-one-out.
* **lojistik** (logistic): multinomial, mean subtraction + scaling, full-batch Adam, weighted cross-entropy + L2; **mlp**: one hidden layer (ReLU). Accuracy = stratified K-fold CV.
* If `yontem` is not given it is `'oto'`: kNN and logistic are both tried and the one with the higher balanced accuracy is stored (n > 2000 → logistic only).
* Imbalance: `dengele` (on by default) uses class weight n/(C·n_c); an imbalance of 5× or more adds an entry to `uyarilar` (warnings).
* **'emin değil'** (not sure): (a) from the CV predictions, the smallest confidence threshold that reaches `hedefDogruluk` among accepted predictions (`'oto'`), (b) for out-of-distribution input a
  "proximity floor" (the 2nd percentile of similarity to the nearest training example − 0.1; n ≥ 10). `'emin değil'` is a reserved label.
* **Incremental**: `{ekle:true}` / `ornekEkle` — the stored vectors of the old examples are used (not re-embedded); if the same text arrives with a new label it **replaces the old one** (correction); the head is retrained.
* Store: IndexedDB `yz_ogrenme` (object stores `modeller` keyPath `ad`, `kosular` keyPath `anahtar`); memory if there is no IndexedDB. A record is plain JSON
  (`bicim:'yz-ogrenme', surum:1`, example texts + base64 Float32 vectors + head). If it cannot be written the model stays in the session and a note is added to `uyarilar`.

### Pipeline (`hat`)
Definition: `{ad, adimlar:[{tur, ad?, girdi?, cikti?, kosul?, zorunlu?, varsayilan?, …}], baglam?}` — plain JSON. Common: `girdi` input field name (an `a.b.0` path or a `"{a} {b}"` template),
`cikti` output field name (must not start with `_`); if `kosul` (condition) does not hold the step is skipped for that row; empty input → `varsayilan ?? null` (or a row error if `zorunlu:true`).

| tur | properties | default input → output |
|---|---|---|
| `oku` | `dil`, `tam` (the whole OCR object) ; also `<cikti>_guven` | `gorsel` → `metin` |
| `gor` | `soru` (template) | `gorsel` → `yanit` |
| `siniflandir` | `etiketler`+`aciklamalar`+`cokEtiket`+`esik`+`sicaklik`+`sablon` **or** `model` ; `<cikti>_skor` (`skorAlani:false` turns it off) | `metin` → `etiket` |
| `cikar` | `sema`, `talimat`, `ornekler`, `yay` (spread the fields onto the row; without `cikti` no separate object is written), `onek` | `metin` → `cikarim` |
| `esle` | `adaylar: [text…]` or `{baglam:'name', alan?}`, `k`, `esik`, `karma`, `agirlik`, `simetrik` ; k=1 → text + `_skor` + `_i`, k>1 → `[{aday, skor, i, kayit?}]` | `metin` → `eslesme` |
| `yonlendir` | `rotalar:[{ad, ornekler\|aciklama\|kosul}]`, `esik`, `hamEsik`, `varsayilanRota` | `metin` → `rota` |
| `sohbet` | `istem` (template), `sistem`, `azamiToken`, `sicaklik`, `gorsel` (field) | → `yanit` |
| `kural` | `kurallar:[{eger, ise}]`+`degilse`+`hepsi` · or `fn`+`arg` (extractor) · or `kosulDeger` (boolean). Without `cikti` the `ise` object is written onto the row as fields | — |
| `js` | `ifade` (expression) or `kod` (multi-line, `return`), `kip:'oto'\|'function'\|'yorumlayici'`. Without `cikti` the returned object is spread onto the row | — |

Condition: `{alan, fn?, arg?, op, deger | degerAlan, duyarli?, bayrak?, sade?, esik?}` · `{hepsi:[…]}` (all) · `{biri:[…]}` (any) · `{degil:…}` (not) · array (= all) · `true/false`.
Operators: `esit esitDegil buyuk buyukEsit kucuk kucukEsit arasinda icerir icermez baslar biter regex icinde icindeDegil bos dolu benzer dogru yanlis`.
Text comparisons are Turkish-insensitive by default (İ/ı, diacritics); numbers such as "1.234,56", amounts such as "12.500,00 TL" and dates such as "15.03.2024" are understood.
`fn` names (`YZ.beceri.arac.islevler`): `sayi sayilar tutar tutarlar paraBirimi tarih tarihler yil ay gun iban ibanlar ibanGecerli tckn tcknler tcknGecerli vkn vknler vknGecerli telefon telefonlar eposta epostalar kartNo kartNolar kucuk buyuk baslik sade adNormal kelimeler uzunluk kelimeSayisi kirp maskele adBenzerligi jaroWinkler mutlak yuvarlakMi`.

`calistir(girdiler, {ilerleme, sinyal, eszamanlilik=1, yigin=32, baglam, devam, hatalariYinele=true, kayitAnahtari, yeniden, kayitSakla, tam})`
* inputs: object | text (→ `{metin}`) | Blob/Canvas/ImageBitmap (→ `{gorsel}`). Input objects are not mutated (shallow copy).
* returns: an array of rows; a non-enumerable `.ozet` (summary) = `{toplam, basarili, hatali, bekleyen, iptal, tamamlandi, sureMs, devralinanBirim, adimlar:[{ad,tur,sureMs,islenen,atlanan,hatali}], onbellek}` (`tam:true` → `{sonuclar, ozet}`).
* row error: `_hata:{adim, tur, ad, mesaj, kod?}`; later steps do not run for that row, its earlier outputs stay, other rows continue.
* `ilerleme({biten, toplam, oran, hatali, adim, adimAdi, asama:'basla'|'adim'|'bitti'|'iptal'})` — increases monotonically.
* cancellation (`sinyal`): **does not reject**, returns a partial result (`ozet.iptal`, `_adim` on unfinished rows). With `devam: previousResults` it resumes where it left off (a copy round-tripped through JSON works too).
* `kayitAnahtari:'name'`: a checkpoint in `yz_ogrenme/kosular` after every batch; even after a page reload it resumes with the same key + same definition + same input count, and is deleted on completion.
* batch steps (siniflandir / esle / yonlendir) make one embedding call per batch; LLM/OCR steps run `eszamanlilik` in parallel.
* The embedding cache is per instance (keyed by type + text, at most 20,000 entries); the same text is not embedded again.

### Guards of the `js` step
The expression sees `satir` (the row), the row's fields (on a name clash the field wins; the functions are always reachable as `f.iban(…)`), the functions above, `baglam`, `sira`, `Math JSON Number String Boolean Array Date RegExp parseInt parseFloat isNaN isFinite Object.{keys,values,entries}`.
* `Function` mode: a `with(Proxy)` scope → no global is visible (`window`, `fetch`, `YZ`… are `undefined`), the inner function is strict, `Function.prototype.constructor` (and its async/generator counterparts) is disabled for the duration of the run; the words `constructor __proto__ prototype import eval Function with` are rejected at compile time (even inside a string — a known false positive).
* If the page CSP does not grant `unsafe-eval` it automatically falls back to the **built-in expression interpreter** (arithmetic/comparison/logic, `?:`, `??`, `?.`, member/index, calls, arrow functions, array/object/regex literals; no assignment, `new`, `this`, template `${}`). A `kod` body is not supported by the interpreter → Turkish error.
* This is **not a security boundary**; it prevents accidents and known escapes. The real boundary is the page CSP (no network).

## Turkish / domain helpers (`YZ.beceri.arac`)
`trKucuk trBuyuk trBaslik trEsit sade kelimeler adNormal` · `jaro jaroWinkler levenshtein levOran belirtecKumeSkoru adBenzerligi` ·
`sayiCoz sayi sayilar tutar tutarlar tarih tarihler iban ibanlar ibanGecerli tcknler tcknGecerli vknler vknGecerli telefonlar epostalar kartNolar luhn maskele` ·
`kosinus paketle enIyiK hamdanListe softmax carp` · `kosulDegerlendir ifadeDerle sablonDoldur alanOku` · `wasmVar() wasmKapat()`.

`YZ.beceri.adEsle(sorgular, adaylar, {k=1, esik=0, agirlik=0.35, gomme, onAday=20})` → `[[{i, skor, karakter, gomme?}]]`: candidate generation = embedding top-N ∪ character 3-gram inverted index;
score = `agirlik`·cosine + (1−`agirlik`)·`adBenzerligi` (word order swaps, initials, abbreviations, fused spelling, company suffixes A.Ş./Ltd.Şti./San.Tic.). 1 when the normalised names are identical. Character only with `gomme:false` or when there is no embedding engine.
(The defaults of `adEsle` were changed later: see "Encoder tuning round" below.)

## Example pipelines (`ornekler/`, `YZ.beceri.ornekHatlar()`)
`banka-islem` (bank transaction: description → IBAN/amount extraction → category → counterparty extraction → risk flags → risk score → inceleme (review) / izleme (watch) / normal),
`ekran-goruntusu` (screenshot: image → OCR → IBAN/date/amount → schema-driven field extraction → check), `ad-eslestirme` (name matching: name → hybrid match against a reference list → kesin (certain) / olası (likely) / zayıf (weak) / yok (none); the list comes from `baglam.liste`).
The definitions carry informational extra fields (`aciklama`, `girdiAlanlari`, `ornekGirdi`, `ornekBaglam`); the engine ignores them.
All sample rows are synthetic. Labels, rule outputs and the LLM instructions (`talimat`) in the examples are deliberately Turkish, because the sample data is Turkish.

## Scale and speed (one machine: 4 vCPU Linux VM, headless Chromium 159, file://, single thread)
| job | node 22 | Chromium |
|---|---|---|
| `esle` 50,000 × 5,000 × 384, top 5 (ready-made vectors) | 14.0 s (6.8 GFlop/s) | 13.7 s (7.0 GFlop/s) |
| `kumele` 20,000 × 384 (150 hidden clusters) | 4.2 s | 4.5 s |
| `adEsle` 3,000 × 2,000 (character only) | 1.6 s | 1.5 s |
| pipeline, 5,000 rows × (taught classification + rule + js), fake embedding | 0.5 s | 0.4 s |

Without WASM SIMD (when the CSP does not grant `wasm-unsafe-eval`) the same code runs in pure JS (≈0.5–0.7 GFlop/s on this machine; roughly 8–10× slower).
Long loops yield the main thread every ≈30–40 ms; the longest measured freeze was 179 ms in a 12,000 × 12,000 match. No worker thread is used.
Clustering: full average-linkage agglomeration (NN-chain, O(n²)) up to 2,500 unique items; above that, "leader" micro-clusters first (≤ 2,000) + one reassignment round, then the same agglomeration. Identical texts are deduplicated up front.
Everything above was measured only in headless Chromium / node on that one Linux VM; nothing was run on Windows or Edge.

## Tests
Run with `npm test` (or `node build.mjs && node test/node.test.js && node test/chromium.test.js`); the Chromium runner needs Playwright. Current results on the machine above:
* `node test/node.test.js` → **64 passed, 0 failed**.
* `node test/chromium.test.js` (Playwright, file://, every non-file:// request aborted) →
  `test.html` **73/73**; embedded into a single file + CSP (no eval, wasm allowed) **68/68** (5 long tests skipped); single file + CSP (no eval, no wasm) **68/68** (5 skipped).
  0 external requests and 0 page errors on every page. Browser-specific: only the `YZ` global, lazy engine resolution, the `YZ.ekle` hook, IndexedDB `yz_ogrenme` persistence,
  persistent pipeline resume with Blob rows, teaching with canvas images, interpreter mode under CSP.
* `node test/cekirdek-entegrasyon.js` (needs a built `core/dist/core.js`): real core + `skills.js` on the same page — the module registers as `skills`, a call without an engine gives a Turkish error, and once fake `gom`/`cikar` are added the example pipeline runs.

## Deviations from / clarifications of the SPEC
1. `YZ.hat(tanim)` returns an object **synchronously**, not a Promise (the signature in the SPEC); on an invalid definition it throws synchronously (`e.hatalar` = Turkish list).
2. `siniflandir` returns an **array** even for a single text (so the SPEC return type has one shape). `yonlendir` returns an object for a single text and an array for an array.
3. `modelDisaAktar` returns **JSON text** (`{nesne:true}` → object); `modelIceAktar` accepts text, an object and double-encoded text.
4. The default method of `ogret` is `'oto'` (kNN vs logistic comparison) in addition to the two in the SPEC; there is also `'mlp'`. The `kumele` output has `ornekI, boyut, ic, terimler` on top of the SPEC fields.
5. A cancelled pipeline **does not reject**; it returns a partial result + `ozet.iptal` (so it can be resumed). The other cancellable functions reject with `AbortError`.
6. `YZ.gom` stays the kernel's/engine's; the cached version is `YZ.beceri.gom`. The SPEC rule "the embedding of the same text is not recomputed" holds inside the skills and the pipeline.
7. "Pure JS" + an embedded 352-byte WASM SIMD accelerator (silently pure JS when unavailable / forbidden).

## Not verified (first round)
* At the time of the first round nothing had been measured with a real embedding model (the model hub was unreachable). Zero-shot `sicaklik=0.05`, `adEsle` `agirlik=0.35`, the automatic `kumele` threshold (mean random-pair similarity + 1.5σ)
  and the 'emin değil' proximity margin were tuned on the fake (character n-gram) embedding; because cosines of e5-class models sit in a narrow range they **had to be re-tuned with a real model** (done later: see "Encoder tuning round").
* No end-to-end pipeline run with real LLM/OCR engines was done in this directory (only fake engines + the core hook); see the integration notes below.
* Windows, Edge and non-headless Chrome were not tried.

## Integration notes (together with the root README and `test/e2e.cjs`)
- `op:'regex'` inside `kural` / `kosul` is now insensitive to Turkish upper/lower case: because JS's `i` flag does not know the İ/ı pair (the pattern `nakit`
  did not find `NAKİT`), the Turkish lower- and upper-cased forms of the text are tried too. `sade:true` behaves as before.
- End to end with real engines: `test/e2e.cjs` section 3 (the three example pipelines + all nine step types on the real llm/enc/ocr engines).
- A single try with the real multilingual-e5-small: with the zero-shot defaults "ŞUBAT AYI ELEKTRİK FATURASI" (February electricity bill) came out as `maaş` (salary, 0.30); i.e.
  with description-less labels the default temperature/template had to be re-tuned on the real model (this confirmed the open item above).

## Fix round (tester findings) — behaviour changes
- `gomMatris` calls the engine with large chunks (`ayar.gomYigin`, default 1024; previously 32): `siniflandir` / `esle` / `hat` now use the enc worker pool.
  The default `hat` chunk is 128 (`ayar.hatYigin`). If a chunk fails as a batch it is retried row by row; only the offending row gets `_hata`.
- `ogret` / `tahmin`: the `gommeKimligi` in the record is compared with the current embedding model; if they differ → `YZHata('gommeUyumsuz')` (`{kimlikDenetimi:false}` skips it;
  not checked when called with vectors). The `ogret` result carries `uyarilar[]`: different labels for the same text, duplicate examples, no persistent store.
- Accuracy measurement: identical vectors (cosine ≥ 0.9999) count as "twins"; in kNN leave-one-out the twins are left out together, in k-fold they fall into the same fold.
- No prototype chain is used for label names (`constructor`, `toString`, `__proto__` can be labels). `modelIceAktar` checks the fields, the label list and the dimensions of the
  head arrays; on a mismatch → `YZHata('model')`.
- Store: if `yz_ogrenme` cannot be opened within 5 s, or errors, the session falls back to the memory store (it does not hang); `YZ.beceri.depoDurum()` →
  `{tur:'idb'|'bellek', gecici, neden}`.
- `kural`: in a `regex` pattern `\b \B \w \W` treat Turkish letters as word characters (rewritten to Unicode; the original pattern if that does not compile). Patterns with nested quantifiers
  ("(a+)+") are rejected at validation (can be forced with `guvensiz:true`); a pattern that takes more than 400 ms on one row is skipped with a Turkish error on later rows
  (a synchronous regex that is already running cannot be interrupted). `esit` / `icinde`: when both sides are text and one looks like an identifier (leading zero or 16+ digits) they are compared as text.
- `hat`: the caller's row objects are not mutated (not even through a nested output path); steps with the same `ad` use separate candidate caches; a `kayitAnahtari` checkpoint carries a
  digest of the inputs and is not taken over for different inputs; a `js` step error is in Turkish (`_hata.mesaj`, the original message in `_hata.ayrinti`).
- `benzerlik` with a missing / empty / non-text argument → `YZHata('girdi')`.

## Encoder tuning round — defaults changed by measurement, and new helpers

The numbers in this section come from an internal evaluation run with the real multilingual-e5-small q8 + DINOv2-small q8 in headless Chromium from `file://`
(4-core Linux VM; nothing was run on Windows/Edge). The evaluation corpora (all synthetic) and scripts are not part of this repository.
The source parts are now `src/00..08` + `02-ngram.js`, `07-imza-on.js`, `07-imza.js`.

**Text preprocessing** — `arac.gommeNormal(metin)`: Turkish lower-casing, removal of reference / receipt / long-number noise, expansion of banking abbreviations.
`siniflandir`, `yonlendir`, `ogret`, `kumele` pass text through it before embedding (`{onIsle:false}` turns it off, `{onIsle: fn | {…}}` customises it).

**Zero-shot** (`siniflandir(metinler, etiketler, sec)`, `yonlendir`) — new defaults (`YZ.beceri.sifirVarsayilan`):
- `sec.aciklamalar` (descriptions) and the new `sec.ornekler` (examples; `{label: ['example phrase', …]}` or an array): each is embedded separately, label score = the highest similarity.
- both sides are embedded with the query prefix; the mean of the label texts is subtracted (`merkezle:false` turns it off, `'belge'` uses the document mean in batch jobs).
- character n-gram similarity is added to the score (`sozcuksel: 1`; `0` → embedding only). With no embedding model **only** the n-gram is used and the result carries `yedek: true`.
- `skor = softmax(score / sicaklik)`; the temperature depends on the source: 0.09 (hybrid) / 0.05 (embedding) / 0.06 (n-gram). The result carries `marj` (1st − 2nd score) and `eminDegil: true` when `marj < 0.15`.
  With `{esik}` / `{marj}` / `{eminDegil:true}` the `etiket` of an uncertain row becomes `'emin değil'` and the actual prediction stays in `tahmin`.
- Measured (17 categories, 1,768 synthetic statement lines): bare label 32.9 → **57.5 %**; label + description + 5 examples **77.6 %**; routing (8 routes) 83.0 → **88 %**.

**Teaching** (`ogret`) — new `ozellik: 'oto' | 'karma' | 'gomme' | 'ngram'` (`oto`: `karma` = embedding ⊕ n-gram when a model is present, otherwise `ngram`), `karmaAlfa`, `ngramBoyut`.
The record stores its feature; `ngram` heads work whichever embedding model is embedded (or none at all). For examples given as a ready-made `vektor` the behaviour is as before.
Measured (17 classes; 5 / 10 / 20 / 50 examples per class): hybrid + logistic 67.9 / 80.1 / 89.4 / 96.5 % (on unseen templates 63.6 / 71.7 / 75.8 / 78.6 %).

When predicting with a taught head, an input that is **identical** (after preprocessing) to a training example takes that example's label and carries `ezber: true`; it never becomes `'emin değil'`
(`siniflandir(…, {model, ezber:false})` turns this off). An input unlike the training data still returns `'emin değil'` + `tahmin`.

**Clustering** (`kumele`) — the same `ozellik` option; default: preprocessing + centred embedding ⊕ n-gram. **Name matching** (`beceri.adEsle`) — default is character only
(measured: AUC 99.4; adding the embedding does not improve it), thresholds in `beceri.adEsikleri`: olası (likely) 0.88 / güçlü (strong) 0.93 / kesin (certain) 0.955; `{gomme:true}` is optional.

**Model-free fallback** — `arac.ngramVektor(metin)` / `ngramGom` (1,024 dimensions, character 3–5-grams + words + word bigrams, signed hashing, sub-linear tf). Turned off with
`olustur(motor, {yedekGomme:false})` (the old "Metin gömme motoru yok" — no text embedding engine — error comes back). In the kernel the fallback kicks in when the `embed` role is not defined in the manifest at all; if the role is defined but its file is missing,
the kernel's "model missing" error is kept.

### `YZ.imza` — signature recognition helper (similarity ranking; **not forgery detection**)

```
YZ.imza.kaydet(kisi, gorsel | gorseller, {galeri?, not?, kutu?, kucukResim?})  → {kisi, eklenen, n, kisiSayisi, tutarlilik, ozellik, uyarilar}
YZ.imza.tani(gorsel, {k=5, esik?, alt?, fark?, galeri?, kutu?, kafa?})       → {kisi | 'emin değil', tahmin, karar: 'eşleşti'|'emin değil'|'tanınmadı', eminDegil,
                                                                              benzerlik, skor, fark, adaylar:[{kisi, benzerlik, skor, n, olasilik?}], ozellik, merkezli, kafa, kutu, uyarilar, not}
YZ.imza.karsilastir(a, b)        → {benzerlik, skor, karar: 'benzer'|'emin değil'|'farklı', ozellik}          (no gallery, two images)
YZ.imza.ogren({galeri?})         → YZ.ogret result; the learnt head (logistic) takes part in the RANKING of tani() as long as the gallery is unchanged (model name "imza:<galeri>")
YZ.imza.kisiler() / ornekler(kisi) / sil(kisi[, ornekId]) / temizle() / onIsle(gorsel)
YZ.imza.disaAktar({kucukResim=false, nesne?})  → JSON text (default: vectors ONLY; thumbnails only with {kucukResim:true})
YZ.imza.iceAktar(json, {birlestir=true, zorla?}) → {kisi, ornek, atlanan, kisiSayisi}
```
(`kaydet` enrol · `tani` recognise · `karsilastir` compare · `ogren` learn · `kisiler` people · `sil` delete · `disaAktar` / `iceAktar` export / import ·
decisions: `eşleşti` matched · `emin değil` not sure · `tanınmadı` not recognised · `benzer` similar · `farklı` different.)
- Input: Blob (Ctrl+V), Canvas, ImageBitmap, `<img>`, ImageData, `{veri, en, boy}`; with `{gorsel, kutu:[x,y,w,h]}` or the `{kutu}` option a detector box is cropped out of a page image.
- Preprocessing `arac.imzaOnIsle` (background correction → Otsu → line / speck removal → crop to ink → 256×256 square), feature = image embedding (if available) ⊕ `arac.imzaOzellik`
  (orientation histogram pyramid, 728 dimensions, model-free). Without the `imgEmbed` role it runs on the shape feature only (`ozellik: 'bicim'`).
- Person score = cosine to the mean of the person's examples (prototype); once the gallery has ≥ 10 examples and ≥ 5 people the gallery mean is removed from the features (`merkezli: true`).
  Thresholds live under `YZ.imza.ayar.esikler`, separately for four cases (hybrid / shape × centred / raw); target: a ≈ 2–5 % rate of someone not in the gallery wrongly coming out as "eşleşti".
- The gallery lives in IndexedDB `yz_ogrenme` / `kosular` under `imza/<galeri>/…` keys (at most 40 examples per person; 64×64 grey thumbnail, never stored with `kucukResim:false`).
- Measured (**synthetic** signatures, a 60-writer set on which the thresholds were not chosen): 5 references per person + head → top-1 83.8 %, top-5 96.9 %; 3 references → 67.8 % / 89.7 %;
  96–97 % of those reported as "eşleşti" are correct, but only 24–33 % of the queries come out as "eşleşti". **Not validated** on real signatures.

### Test changes in that round
Two browser tests were updated for the new behaviour: with no engine the n-gram fallback is now expected instead of an error; the error path is tested with `{yedekGomme:false}`.
The image embedding of `mock.js` also accepts `{veri, en, boy}` input. (Current test counts are in "Tests" above.)

### Not verified (that round)
- No measurement at all with real signatures or real bank statements; every corpus is synthetic. Not run on Windows / Edge.
- The full kernel bundle was not rebuilt and the root end-to-end test (`test/e2e.cjs`) was not re-run as part of that round.
- There is no UI for `YZ.imza` (gallery management in the Teach tab); API only.
