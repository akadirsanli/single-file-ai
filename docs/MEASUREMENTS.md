# Measurements (v1.0.0)

## Read this first

- **One environment only.** Every number here comes from a 4-core Linux virtual machine (Intel Xeon 2.10 GHz, 15.7 GB RAM), Playwright
  Chromium **headless**, opened from `file://`, browser context offline, every request other than the document itself aborted and counted,
  single-threaded WASM. Each file was opened in its own fresh browser.
- **Nothing was run on Windows, in Edge, in a windowed browser, on a real laptop, or on a machine with 8 GB of RAM.** The 8 GB section below is an estimate, not a measurement.
- **All test data is synthetic**: invented transaction descriptions, generated signatures, rendered clean screenshots. Real data, scans, phone
  photos and real signatures were never used. Test sets are small (tens to a few hundred items for the language model); differences of
  ±6 to 10 points are not meaningful there.
- **Chat quality is weak.** The chosen 0.8B-parameter language model answers simple factual questions wrongly at times, makes arithmetic
  errors and appends irrelevant text. Failed checks are listed, not hidden (section 5).
- **Times are approximate.** Other jobs could run on the same machine (load average 0.6 to 1.9 during the final run; 2 to 10 during the model-selection
  runs, which is stated where it applies). Accuracy figures are not affected by load.
- Final-run numbers are from 23 December 2026, on the v1.0.0 files rebuilt after a final round of fixes. Raw records were kept in the development
  tree; the real-model harness is not published (its evaluation data is not public); the split-pack script is `test/e2e-paket.cjs`.

Memory = Linux RSS (`/proc/<pid>/smaps_rollup`), sampled every 1.5 s. "Renderer" = the page's process (models and workers live here);
"total" = all browser processes. The embedded payload is held as Blobs in the browser process, so "total" is always at least as high as the file size.
MB = 10^6 bytes unless MiB is written.

## 1. Files

| File | Bytes | MB | Contents |
|---|---:|---:|---|
| `YZ_Cekirdek_v1.0.0_Hafif.html` (Lite) | 162,035,591 | 162.0 | kernel + multilingual-e5-small q8 + dinov2-small q8 + Tesseract tur/eng; no language model |
| `YZ_Cekirdek_v1.0.0_Standart.html` (Standard, from the builder) | 872,018,488 | 872.0 | Lite + Qwen3.5-0.8B Q4_K_M |
| same, saved from the browser (Lite + pack) | 861,582,703 | 861.6 | same assets (names, sizes, digests identical) |
| `YZ_Cekirdek_v1.0.0_Tam.html` (Full, from the builder) | 1,026,584,960 | 1,026.6 | Standard + mmproj Q8_0 (vision projector) |
| same, saved from the browser (Lite + pack + vision add-on) | 1,006,053,944 | 1,006.1 | same assets |
| `YZ_Cekirdek_v1.0.0_Bos.html` (runtime only) | 26,084,272 | 26.1 | kernel + the three engine runtimes + Tesseract tur/eng; no models |
| pack: `.p1` / `.p2` / `.gorsel` | 268,435,456 / 264,081,664 / 115,923,616 | 268.4 / 264.1 / 115.9 | split language-model pack |

The language model, embedding models and OCR data in Standard and Full are byte-identical (equal content digests); the only difference is the 116 MB projector.
Rule of thumb: runtimes cost about 18 MB of HTML (gzip per chunk); models add 4/3 of their raw size (GGUF/ONNX do not compress).

## 2. Start-up and idle memory (3 cold opens per file)

| File | Open → ready (s) | Renderer / total RSS when ready (MB) | Peak total during start-up (MB) |
|---|---|---|---|
| Standard | 6.5 · 6.7 · 7.1 | 266–338 / 1,218–1,290 | 1,788–1,911 |
| Full | 7.9 · 8.2 · 8.3 | 264–304 / 1,326–1,371 | 2,193–2,300 |
| Runtime only | 0.58 · 0.65 · 0.68 | 196–198 / 488–494 | 488–494 |

The Lite file itself was not part of this three-cold-open table. A 154.5 MB file with the same model set (embedding models + OCR, no language
model) opened in 2.2 to 2.4 s (688–725 MB total when ready); the user guide's "about 2.5 s" for Lite comes from that.
Start-up only decodes the embedded payload; models are loaded on first use.

## 3. First-use latency and speed

| Capability | Standard | Full |
|---|---|---|
| Text embedding, first call (worker + model, 3 texts) | 1.6 s | 1.8 s |
| Text embedding, warm single call (2 texts) | 27 ms | 35 ms |
| Text embedding, 600 distinct descriptions, default pool (2 workers), pool starting | 84 texts/s | 71 texts/s |
| Text embedding, 600 distinct descriptions, pool warm | **105 texts/s** | 91 texts/s |
| Image embedding (DINOv2), first / later image | 0.51 s / 0.33 s | 0.80 s / 0.40 s |
| Signature gallery: enrol / recognise (per image, embedding included) | 0.40 s / 0.37 s | 0.39 s / 0.42 s |
| OCR, first image (engine + language data; 900×506, 12 lines) | 1.0 s | 1.1 s |
| OCR, later images | **0.62–0.81 s/image** | 0.63–1.0 s/image |
| Language model, first chat (model load + cache probe): first chunk / total | 11.8 s / 13.2 s | 12.3 s / 13.7 s |
| Language model, generation | **7.1–8.2 tokens/s** | 6.7–7.7 tokens/s |
| Language model, prompt processing (new prompt of 200–242 tokens) | **14.7–16.1 tokens/s** | 15.3–15.5 tokens/s |
| Time to first chunk for a new prompt of about 240 tokens | 12.8–16.7 s | 13.4–16.0 s |
| Multi-turn chat (5 turns, short questions): time to first chunk | 2.3 · 1.6 · 1.9 · **9.4** · 2.3 s | 1.8 · 1.8 · 2.1 · **16.1** · 2.6 s |
| `YZ.cikar` (extraction), prompt with 17 examples: first row (prefix is processed) | 127 s | not run |
| `YZ.cikar`, later rows (mean of 19 rows) | **8.9 s/row** | not run |
| Image question, OCR + language-model route (8 questions): first / later | 43.0 s / 4.6–15.7 s | 35.7 s / 5.5–17.2 s |
| Image question, vision-model route (640×440 scene, 3 questions) | not available (warning in 0.1 s, model not called) | **30.8–35.0 s/question** (first chunk about 23–25 s) |
| Zero-shot classification, 200 rows × 8 labels | 1.7 s | 2.3 s |
| `YZ.ogret` (teach), 96 / 340 examples (logistic) | 1.8 s / 6.2 s | 1.6 s / not run |
| Name matching, 305 queries × 1,600 records | 0.07 s | 0.10 s |
| Pipeline: 2,000 rows (taught classifier + amount + rule) | **18.7–19.0 s** (about 105 rows/s) | not run |
| "Save as single file" (produce an 862 MB copy + download), three times in a row | 27.1 · 24.2 · 25.9 s | not run |
| Embedding the kernel with all models into a host HTML page (864 MB output) | 27.3 s | not run |

Notes:

- The first chunk of the first chat got slower between two builds (7.4 → 11.8 s). The likely cause is a one-time probe, during model load, of
  whether the chat history sits in the prompt cache (in exchange, later turns do not re-process the history). That share was not measured
  separately; part of it may be machine load.
- In multi-turn chat the delay in the fourth turn is the history being processed again after a long answer (Standard: 221 tokens from cache,
  130 re-processed; Full: 223 / 212). The cause was not fixed.
- On the vision-model route the same image is encoded again for every question (about 21 to 25 s of prompt processing per question). The cause was not investigated.

### Split language-model pack (Lite file + pack → one file; `test/e2e-paket.cjs`)

Same machine, real files, files selected through the UI. One run; RSS sampled every 0.5 s.

| Open file | Verify + join + store | Peak RSS (whole browser) | Save single file | Peak RSS | Resulting file |
|---|---|---|---|---|---|
| Lite (p1+p2) | 15.0 s | 1.3 GB | 24.7 s | 3.4 GB | Standard, 861,582,703 bytes (821.7 MiB) |
| same session, + vision add-on | 3.7 s | not measured | 31.1 / 28.6 s (2nd and 3rd save in a row) | 2.7 / 2.6 GB | Full, 1,006,053,944 bytes (959.4 MiB) |

- The JS heap stayed at 9.5 MiB while joining (parts are hashed in 4 MiB slices and joined as a `Blob`).
- The produced files were opened in a fresh browser with an empty store (7.1 to 8.7 s): the SHA-256 of the embedded language model equals the
  original GGUF (`bd258782…c517`), likewise for the vision add-on; the asset set (name + size + digest) equals the builder's Standard/Full
  files; chat ("Ankara"), schema extraction, zero-shot classification, OCR and (with the add-on) the vision model answered; external requests: 0.
  The vision model called a red square "blue": the path works, the answer was wrong (this was not a quality measurement).
- Negative cases tried: descriptor not selected, unrelated file, half-downloaded part, missing part, part with one flipped bit (caught in 16 s;
  the model was not activated and nothing was written to the store).
- The "Save as" (`showSaveFilePicker`) path was tried only with a mock writer (same byte count as the download path); the real dialog could not be driven.

## 4. Memory while working

| Moment | Standard: renderer / total (MB) | Full: renderer / total (MB) |
|---|---|---|
| ready (idle) | 268 / 1,221 | 375 / 1,434 |
| after embedding + classification + name matching (2 embedding workers open) | 1,213 / 2,170 | 1,213 / 2,279 |
| + signature + OCR + language model loaded, after chat | 1,865 / 2,824 | 1,994 / 3,062 |
| + after the vision model was used | n/a | 2,386 / 3,454 |
| after all flows | 2,706 / 3,669 | 2,471 / 3,545 |
| **peak** (whole run) | **3,479 / 4,441** | **2,664 / 3,895** |
| peak while producing the 862 MB copy three times in a row | 3,479 / 4,758 | not run |
| after `YZ.bosalt()` (unload) | 525 / 2,294 (the copy Blob stayed in the browser process) | 195 / 1,269 |

The Standard peak is higher than an earlier measurement (2,960 / 3,921 MB): a 5-turn chat and two extra saves were added to the run; which step
creates the peak was not measured separately. Runtime-only file + a 253 MB model added later + producing a copy: peak 891 / 1,406 MB.
Per embedding worker: about 640 MB peak / 475 MB idle for text (e5-small q8), about 245 MB for images (DINOv2-small q8).
In a 25-minute batch extraction + chat session during model selection the renderer grew to 2.0 GB (0.9 to 1.0 GB at load).

### Estimate for an 8 GB machine (NOT a measurement)

- Standard: about 2.2 GB with classification, matching and OCR only; about 2.8 to 3.7 GB with the language model loaded; peak about 4.4 GB
  (4.8 GB while producing a copy). Windows and the browser itself typically hold 3 to 4 GB, so it is **expected to fit on 8 GB, with a narrow
  margin**: with other heavy programs or many tabs open, paging (slow-down) is likely. This is arithmetic; it was not tried on an 8 GB machine.
- In the measurement the pool opened 2 embedding workers (budget 1,280 MB; the device reported 16 GB). The budget adapts to device memory; how
  many workers open on a device that reports 8 GB was not tried. One worker means about 0.6 GB less memory and roughly half the embedding speed.
  There is no UI to lower the budget (`YZ.ayar.enc.bellekMB`).
- Full: about +0.25 GB when the vision model is used.
- Chromium may move large Blobs to disk (the user profile) instead of memory; on a low-memory machine about 1 GB of free profile disk may be needed (not verified).
- 16 GB: expected to be enough for every file (the measurement machine had 16 GB; peak 4.8 GB).
- Speed depends on single-core performance; 7 to 8 tokens/s was measured on this VM's 2.1 GHz Xeon core. Laptop CPUs may be faster or slower; not measured.

## 5. Quality checks with the real models

**Failed kernel checks in the final run: four.**

1. and 2. Chat, "How many days are there in a week?" asked on its own: **"A week is 4 days."** In both Standard and Full. A real model error.
3. `YZ.gor` on two images with text, 8 questions, OCR route: **Standard 4/8, below the threshold of 5** (Full: 7/8). The same questions run three
   times each in fresh pages gave 6, 5, 7 on the final Standard build and 6, 6, 5 on the build before the fixes: the result swings between
   4 and 7 of 8 from run to run (model sampling).
4. Full: one chat turn ran into the 256-token limit (56 s; not repetition, a long and wrong "solution" explanation). The limit and the note
   under the answer work; the model can still write unnecessarily long and wrong text.

(The run's overall tally was 93 passed of 98. The fifth failure was expected: chat was asked of a file that contained no language model.)

| Check (Standard; same result on Full unless stated) | Result |
|---|---|
| Zero-shot, 8 categories, 200 rows, bare labels | 76.0% |
| Zero-shot, description + example phrases | 88.0% (93.0% on the 93% of rows marked "sure") |
| `YZ.ogret` 8 classes × 12 examples → 200 separate rows | 93.0% |
| `YZ.yonlendir` (route) 8 routes, 120 requests | 90.8% |
| Name matching, 168 queries × 1,600 records, rank 1 | 99.4% |
| Name matching, precision at score ≥ 0.955 | 129/132; of 137 queries not in the gallery, 3 wrongly "certain" |
| Signature gallery, 9 people × 3 samples, 27 queries | top-1 24/27, top-3 27/27; "matched" 11/11 correct; 0 false matches on 9 unknown signatures |
| OCR, 12-line Turkish screenshot | character error rate 0%; 8/8 critical phrases |
| OCR, statement-table image | name, balance, rent recipient and amount read |
| Chat: capital city | "Türkiye'nin başkenti Ankara'dır." (12 chunks, streamed) |
| Chat: "How many days are there in a week?" (single question) | **FAILED: "4 days"** (Standard and Full) |
| Chat: summary of a Turkish paragraph | passed (date and amount correct; sentence structure broken) |
| Chat: number from a document | "50.000 TL" (correct) |
| 5-turn chat, earlier answers from the cache | passed: 21–30 tokens re-processed in 4 of 5 turns; in the fourth turn 130 (Standard) / 212 (Full) tokens re-processed |
| 256-token limit, repetition guard | Standard passed (5 turns of 40–101 tokens, all ended by themselves). **Full FAILED**: fourth turn hit the limit |
| Standard: question about an image without text | warning "no vision model, use the Full build" in 0.1 s, model not called |
| Saving several times in a row | three of three succeeded (861,536,110 bytes; 27.1 · 24.2 · 25.9 s) |
| `YZ.cikar`, 20 held-out descriptions, 17 examples | 20/20 valid JSON; all three fields right: **13/20**; category 18, direction 18, counterparty 16 |
| `YZ.gor`, two images with text, 8 questions (OCR route) | **Standard 4/8, FAILED (threshold 5)**; Full 7/8; varies 4–7 between runs |
| `YZ.gor`, scene without text (Full only, vision model) | colour correct; scene + chart: 4 of 6 questions |
| Chat tab: Ctrl+V image + question | the answer contains the right amount (73,480.25); it then produced unrelated and wrong sentences (both files) |
| Pipeline, 2,000 rows, 17 classes × 20 examples, random split | 85.9%, and 85.7% on a re-run (1,383–1,387 / 1,614); 0 row errors; 50 progress notifications |
| Pipeline, same job, training from only 4 patterns per class (unseen patterns) | 69.5–69.6% (`oto` chose kNN) |
| Pipeline, `cikar` + rule on an 8-row subset | 8/8 valid; 80.1 s. Content weak (for example a severance-pay line → category "loan") |
| Self-copy | 861,536,110 bytes; the copy opened in 7.6 s; four roles, identical digests; classification + OCR + chat worked |
| Runtime-only file: add GGUF from disk → chat → save single file → open | worked (345,323,366 bytes) |
| Runtime-only file: classification / teaching / name matching without a model | 75.0% bare, 89.0% with descriptions; teach 92.5%; names 99.4% |
| External requests (all kernel flows) | 0 |

### Test-suite counts of the published tree

Run in the last week of December 2026 (the three engine suites last on 27 December 2026, after their test fixtures were regenerated) in the same environment as everything else here (4-core Linux VM, Playwright Chromium headless, `file://`,
network blocked; Node.js for the runners). Nothing was run on Windows or in Edge. The suites other than the last one use the small
committed toy / random-weight models, so they check plumbing, byte-exactness, protocol, cancellation and UI flows, not answer quality.

| Suite | Result |
|---|---|
| `node core/test/calistir.mjs` (kernel: echo engine + synthetic assets) | 112 / 112 |
| `node skills/test/node.test.js` | 64 / 64 |
| `node skills/test/chromium.test.js`: `test.html` | 73 / 73 |
| same runner: single file + CSP (no eval, wasm allowed) | 68 / 68 (5 long tests skipped) |
| same runner: single file + CSP (no eval, no wasm) | 68 / 68 (5 long tests skipped) |
| `engines/llm`: `npm test` | 57 / 57 |
| `engines/enc`: `npm test` | 65 / 65 |
| `engines/ocr`: `npm test` | 49 / 49 |
| `node ui/test/test.js` (Turkish interface, mock engine) | 121 / 121 |
| `node ui/test/en.js` (English interface + language switching) | 84 / 84 |
| `node embedder/test/run.mjs` (stub kernel, CLI + browser) | 129 / 129 |
| `node embedder/test/gercek.mjs` (real kernel build, toy models) | 23 / 23 |
| `node test/e2e.cjs` (toy models, end to end) | 190 / 190 |
| real-model harness (not published; start-up, Standard and embed sections only) | 42 / 44 |

The two failures of the real-model suite are the known answer-quality failures of the 0.8B language model listed above ("how many days are
there in a week" answered with 4; 4 instead of the required 5 of 8 questions on the two text images). The other sections of that suite
(`tam`, `bos`, `hat`) were not repeated on the published tree; their numbers in this document are from the final run of 23 December 2026.
The real-model suite needs model files and evaluation data that are not in the repository (see [`../test/README.md`](../test/README.md)).

## 6. Language-model selection data (model-selection runs)

Environment as above, but with other jobs running on the machine (load average 2 to 10): **speed figures in this section are indicative only**.
Everything goes through the kernel's own llm engine (wllama / llama.cpp WASM, one thread).

### 6.1 Speed, load, memory (2 rounds per model)

| Model (GGUF) | File | Load (cold / warm disk) | Renderer RSS (loaded → after chat) | Prompt tok/s | Generation tok/s | HTML with this model |
|---|---|---|---|---|---|---|
| gemma-3-270m-it Q4_K_M | 253 MB | 16.1 / 2.8–3.9 s | 525 → 508 MB | 58–68 | 10.1–11.7 | about 551 MB (computed) |
| Qwen3-0.6B Q4_K_M | 397 MB | 17.8 / 5.3 s | 1,046 → 1,087 MB | 17.8–21.7 | 7.4–7.8 | about 743 MB (computed) |
| **Qwen3.5-0.8B Q4_K_M** (chosen) | 533 MB | 22.5 / 6.1–6.8 s | 886–930 → 983 MB | 10.6–16.9 | **5.5–6.9** | 923.9 MB (measured, earlier build) |
| SmolVLM-500M Q8_0 | 437 MB | 16.7 / 4.6 s | 855 → 775 MB | 29.9–33.5 | 7.4–8.0 | about 941 MB (with mmproj, computed) |
| gemma-3-1b-it Q4_K_M | 806 MB | 32.5 / 8.2 s | 1,075–1,100 → 1,030 MB | 9.7–11.5 | 3.0–3.5 | about 1,289 MB (computed) |

Generation speed came out inversely proportional to file size (on one thread every token reads all the weights from memory); prompt processing
is batched and 2 to 5 times faster. Practical consequence: keep the output short (short enum codes, JSON without whitespace); a long prefix with a short answer is cheap.

### 6.2 Schema-constrained extraction (`YZ.cikar`; 70 synthetic bank descriptions → {category (12 options), counterparty, direction})

Conditions: **zero** = instruction only; **few-shot** = instruction + 8 examples; **v2** = instruction written like rules (keyword lists) + 17 examples.
No example is in the test set. "Counterparty (lenient)" = exact, or one contains the other with ≥ 50% of the length. Scored automatically.

| Model | Condition | Category % | Direction % | Counterparty % (exact / lenient) | **All three right % (lenient)** |
|---|---|---|---|---|---|
| gemma-3-270m | zero / few-shot | 17.1 / 45.7 | 38.6 / 60.0 | 0 / 0 · 10.0 / 17.1 | **0 / 4.3** |
| Qwen3-0.6B | zero / few-shot | 57.1 / 58.6 | 62.9 / 72.9 | 21.4 / 32.9 · 44.3 / 58.6 | **8.6 / 21.4** |
| **Qwen3.5-0.8B Q4_K_M** | zero / few-shot / v2 | 71.4 / 72.9 / **82.9** | 61.4 / 90.0 / **92.9** | 31.4 / 44.3 · 64.3 / 74.3 · **68.6 / 78.6** | **22.9 / 51.4 / 62.9** |
| Qwen3.5-0.8B Q8_0 | v2 | 82.9 | 94.3 | 70.0 / 80.0 | 64.3 |
| SmolVLM-500M | few-shot | 40.0 | 61.4 | 15.7 / 21.4 | 5.7 |
| gemma-3-1b | zero / few-shot / v2 | 58.6 / 61.4 / 57.1 | 58.6 / 61.4 / 50.0 | 25.7 / 37.1 · 42.9 / 50.0 · 47.1 / 51.4 | **11.4 / 17.1 / 11.4** |

- Every output was valid, schema-conforming JSON (0 errors across 5 models; the grammar constraint works). The mistakes are content mistakes.
- Typical mistakes of the chosen model under v2: an incoming transfer with a positive amount → direction "out"; a betting company → category
  "crypto"; a crypto exchange → category "transfer"; a pension line → counterparty that includes the reference number. It errs even on fields
  that a **rule** solves (direction from the sign, betting/crypto from a fixed list), so those should not be left to the language model.
- The v2 result of gemma-3-1b is surprisingly poor (direction always "in"). A cache/batch error was ruled out: the same row gave byte-identical output without the cache and in a single batch.
- Time (chosen model, under load): the first row processes the whole prefix (8 examples, 1,000 tokens: about 99 s; 17 examples, 1,700 tokens:
  121 to 211 s); later rows take the prefix from the cache: **10.4 to 13.2 s/row**, about 300 to 350 rows per hour.
- The v2 condition was not run for gemma-3-270m / Qwen3-0.6B / SmolVLM, nor the zero condition for SmolVLM (time).

### 6.3 Routing / classification by the language model (enum-only schema; 30 routing items + 16 risk-type items)

| Model | Route % (zero → 5 examples) | Risk type % (zero → 5 examples) |
|---|---|---|
| gemma-3-270m | 20.0 → 26.7 | 18.8 → 18.8 |
| Qwen3-0.6B | 20.0 → 70.0 | 31.3 → 62.5 |
| **Qwen3.5-0.8B** | 43.3 → **80.0** | 25.0 → **75.0** |
| SmolVLM-500M | 23.3 → 23.3 | 18.8 → 18.8 |
| gemma-3-1b | 30.0 → **83.3** | 43.8 → 43.8 |

Routing without examples is unusable with every model (chance is 20% with 5 classes). With 5 examples it is 75 to 83%, which is not "very good":
the embedding-based `YZ.yonlendir` / `YZ.ogret` should be primary and the language model secondary.

### 6.4 Chat (12 short Turkish tasks; temperature 0.3, top-p 0.9; **read by hand**)

Tasks: 2 summaries, 2 formal rewrites, 3 banking terms, 3 answers from a table, 2 three-sentence notes from given findings.

| Model | Acceptable (by hand) | Note |
|---|---|---|
| gemma-3-270m | 0 / 12 | writes the question or the input back |
| Qwen3-0.6B | about 2 / 12 | copies numbers correctly in the note tasks; summaries/terms/table wrong |
| **Qwen3.5-0.8B** | about 3 / 12 | finding one row in a table is right (2/3); summaries distort the meaning; term definitions are **wrong**; formal rewrite fails |
| SmolVLM-500M | 0 / 12 | cannot produce Turkish |
| gemma-3-1b | about 4 / 12 | most fluent Turkish and correct formal register; but drops numbers, terms still wrong |

Typical outputs of the chosen model: a summary with the right numbers but an inverted meaning in the second sentence; a rewrite that invents
"within 24 hours" and loses "by Friday"; wrong definitions of banking terms; a table question "total amount and count for one merchant"
answered 31,450.00 / 5 where the truth is 4,000.00 / 2. **Do not make it add or count.**
Conclusion: no model of ≤ 1 billion parameters explains domain knowledge reliably. The chat window is useful at the level of "find this field
in the text/table I gave you, shorten this"; for knowledge questions, arithmetic and report sentences the output must always be read.

Sampling settings (chosen model, same 12 tasks, same seed): A = temperature 0.3, top-p 0.9 (**the default**). B = temperature 0.7, top-p 0.8,
top-k 20: worse (repetition loops up to the token limit, invented numbers). C = A + repetition penalty 1.1: worse (numbers that must be copied
got corrupted). So no repetition penalty by default. Thinking mode: off by default (11 tokens for "17 + 26 = 43"); switched on it produced 245
tokens for the same answer, about 20 times the tokens, so it stays off.

### 6.5 Copying numbers vs. making them up (12 questions; 10 answerable from the document, 2 not)

| Model | Correct (default / temperature 0.2) | Answers containing a number not in the document | Said "not in the document" when it should |
|---|---|---|---|
| gemma-3-270m | 0/10 · 0/10 | 0 · 0 | 2/2 · 2/2 (wrote the instruction back to every question; meaningless) |
| Qwen3-0.6B | 7/10 · 8/10 | 1 · 1 | 0/2 · 0/2 |
| **Qwen3.5-0.8B** | **9/10** · 8/10 | 1 · 0 | 0/2 · 1/2 |
| SmolVLM-500M | 3/10 · 2/10 | 3 · 1 | 0/2 · 0/2 |
| gemma-3-1b | 8/10 · 8/10 | **0 · 0** | **2/2 · 2/2** |

The chosen model copies a number that **is** in the document well (IBAN, receipt number, amount, date-time verbatim). Its weak side is
**inventing what is not there**: asked for a credit-card debt that the document does not contain, it produced an amount. So do not leave the
"null when the field is absent" decision to the model; verify in code that the extracted value occurs in the source text.

### 6.6 Vision (9 synthetic Turkish images, 32 questions; 512 px edge limit)

Images: statement table, application form, transfer receipt, bar chart, scene of simple shapes, ID-card layout (invented data), signature
block, error dialog, cheque. The automatic score is coarse; the "by hand" column was corrected by reading the outputs.

| Route | Auto score | By hand | Time to first chunk (under load) | Total per question | Note |
|---|---|---|---|---|---|
| Qwen3.5-0.8B + mmproj Q8, image only (`vlm`) | 20/32 | about 20/32 | mean 29 s; 22–29 s when calm | mean 44 s; 28–43 s calm | **every** question re-encodes the same image (0 tokens from cache) |
| Qwen3.5-0.8B, **OCR + LLM** (`ocr`) | 25/32 | about 23/32 | first question 17 s, later 4.6–9 s | mean 12 s; 9.5–19.5 s calm | OCR 0.4–2.6 s; "no readable text" on images without text |
| Qwen3.5-0.8B + mmproj Q8, OCR text + image (`ikisi`) | 25/32 | about 24/32 | first 28–63 s, later 5–9 s | mean 26 s | prefix is cached; counted the signatures correctly |
| same, mmproj **F16** (`vlm`, 9 questions) | 5/9 | n/a | heavily loaded run (60–100 s) | n/a | same reading errors as Q8; +119 MB of HTML → not needed |
| same, mmproj Q8, **896 px edge** (`vlm`, 8 questions) | 7/8 | 6/8 | mean 49 s | mean 61 s | names/balance misread at 512 are correct; image tokens 133 → 326 |
| SmolVLM-500M + mmproj Q8 (`vlm`) | 4/32 | about 4/32 | first 26–57 s, later 0.7–2 s | mean 14 s | writes the Turkish question back; **eliminated** |

At 512 px the vision model can **misread text** (names with swapped letters, a wrong balance, 330 for 310 on a chart). On the OCR route all those
fields were right. For documents and screenshots **the OCR route is both more accurate and 3 to 4 times faster**. The vision model's only
advantage is content without text (colour of an object, count of objects), and it makes things up when listing a scene; it got "is there a
signature?" wrong on a cheque. Blind spots of the OCR route: scenes, the tallest bar of a chart, whether a signature is present.

## 7. Encoder skills: classification, routing, few-shot learning, matching, clustering

Embeddings were computed through the kernel with the real `Xenova/multilingual-e5-small` (q8) and `Xenova/dinov2-small` (q8); head, threshold
and clustering experiments ran in Node on those vectors with the **same** `skills/skills.js` code as the product. The machine was busy (load
average 7 to 9 on 4 cores), so **speed figures here are indicative only**. All corpora are synthetic and seeded: 1,768 transaction descriptions in
17 categories × 104 (340 distinct patterns, 170 rows marked "hard"; written the way bank-statement lines usually look: upper case, abbreviations, truncated names,
reference numbers, missing diacritics); a name-matching set (gallery of 1,600, 1,219 queries of which 550 are not in the gallery, 1,469 pairs
including confusable negatives); 224 hand-written routing requests for 8 routes.

### 7.1 Zero-shot classification (1,768 rows, 17 categories; accuracy %, all rows / hard rows)

| Setup | bare label | label + description | label + 5 examples | label + description + 5 examples |
|---|---|---|---|---|
| OLD default (raw text, query↔passage prefixes, embedding only) | 32.9 / 27.1 | n/a | n/a | n/a |
| e5-small only, new preprocessing + centring | 49.4 / 49.4 | 62.4 / 57.1 | 67.8 / 60.0 | 68.7 / 63.5 |
| **new default: e5-small ⊕ character n-grams** | **57.5 / 57.6** | **70.5 / 65.3** | **76.7 / 71.8** | **77.6 / 75.3** |
| NO MODEL (n-gram fallback only) | 55.9 / 55.3 | 69.1 / 60.6 | 75.6 / 71.8 | 75.9 / 73.5 |

Calibration and the "not sure" flag (margin = top score minus second; margin < 0.15 → not sure):

| Setup | ECE | margin ≥ 0.15: coverage → accuracy | margin ≥ 0.5: coverage → accuracy |
|---|---|---|---|
| bare label | 13.2% | 79.6% → 67.8 | 61.4% → 75.9 |
| label + description + 5 examples | 6.3% | 89.1% → 83.5 | 75.5% → 88.2 |
| routing (description + 6 examples) | 3.8% (at the best temperature) | 89.7% → 93.0 | 78.1% → 96.0 |

**Honest conclusion:** on abbreviated statement lines with 17 categories, zero-shot alone gives 58 to 78%; a "very good" result needs
`YZ.ogret` with a few labelled examples.

### 7.2 Routing (224 requests, 8 routes; accuracy %)

| Setup | description only | description + 3 examples | 6 examples only | description + 6 examples |
|---|---|---|---|---|
| OLD setting | 75.4 | 73.7 | 83.0 | 83.0 |
| e5-small only (new preprocessing) | 73.7 | 79.9 | 87.1 | 87.9 |
| **new default (e5-small ⊕ n-gram)** | **80.8** | 79.0 | **88.4** | **87.9** |
| NO MODEL | 67.0 | 66.1 | 74.6 | 75.0 |

### 7.3 Few-shot learning, `YZ.ogret` (17 classes, mean of 3 seeds, test accuracy %)

**R** = random stratified split (40% test). **U** = unseen patterns: test rows come from description patterns never seen in training (more honest, harder).
Columns = examples per class.

| Features / method | R: 5 | R: 10 | R: 20 | R: 50 | U: 5 | U: 10 | U: 20 | U: 50 |
|---|---|---|---|---|---|---|---|---|
| embedding, raw text (OLD), kNN | 45.7 | 60.3 | 72.8 | 86.0 | 42.0 | 49.1 | 53.8 | 60.2 |
| embedding, raw text (OLD), logistic | 52.4 | 68.4 | 78.3 | 88.2 | 51.7 | 60.3 | 66.6 | 71.1 |
| embedding, normalised, logistic | 62.1 | 75.2 | 85.9 | 92.8 | 58.7 | 68.2 | 72.5 | 77.9 |
| embedding, normalised, MLP | 62.1 | 75.9 | 85.3 | 94.1 | 58.3 | 68.6 | 72.8 | 78.1 |
| n-grams only (no model), logistic | 66.9 | 78.4 | 88.4 | 96.3 | 61.7 | 69.8 | 73.8 | 77.4 |
| hybrid (embedding ⊕ n-gram), kNN | 62.2 | 74.8 | 82.7 | 93.3 | 57.3 | 61.4 | 64.6 | 67.7 |
| **hybrid (embedding ⊕ n-gram), logistic** (default) | **67.9** | **80.1** | **89.4** | **96.5** | **63.6** | **71.7** | **75.8** | **78.6** |
| hybrid, MLP | 68.0 | 80.4 | 89.9 | 97.3 | 64.3 | 72.3 | 76.3 | 79.8 |

For known patterns, 20 to 50 examples per class give 90 to 97%; on patterns never seen the ceiling is about 80%, so examples have to be added
as new patterns appear. Logistic ≈ MLP (MLP is 4 times slower); kNN is clearly behind. Note that on this kind of text the model-free n-gram
features are close to or equal to e5-small; the clear gain of e5-small is in free-text routing (+13 points) and in phrases that are close in
meaning but different in spelling.

### 7.4 Name matching

Pair classification, 1,469 pairs (669 same, 400 hard negatives, 400 random negatives):

| Method | AUC | best F1 (threshold; precision / recall) | recall at precision ≥ 95% | recall at precision ≥ 98% |
|---|---|---|---|---|
| **characters only** (default) | **99.4** | 95.7 (0.878; 92.6 / 99.1) | **94.8** | **83.9** |
| embedding only (lower-cased) | 89.0 | 79.3 (0.913; 70.0 / 91.5) | 34.2 | 12.0 |
| embedding only (name-normalised) | 96.6 | 88.6 (0.926; 84.9 / 92.7) | 75.6 | 68.3 |
| hybrid, scaled, embedding weight 0.15 | 99.0 | 96.0 (0.850; 93.2 / 99.0) | 94.6 | 74.9 |

Gallery search (1,219 queries × 1,600 records), rank-1 hit: characters 98.8%, embedding only 82.1%, hybrid (0.15) 99.3%.
Default thresholds: possible ≥ 0.88 (precision 84.9 / recall 97.6), strong ≥ 0.93 (93.1 / 93.1), certain ≥ 0.955 (97.3 / 81.0).
Conclusion: for name matching the embedding model **does not help** (the cosine of two random names averages 0.83); the default is the
character-based matcher, which needs no model. Remaining errors are genuinely near-identical names; anything below "strong" should be checked by a person.

### 7.5 Clustering (1,768 unlabelled rows, 17 hidden categories)

| Features | k = 17: purity / NMI / categories found | automatic threshold: clusters / purity / NMI |
|---|---|---|
| embedding, raw text (OLD) | 15.1 / 17.3 / 2 | 208 / 82.2 / 62.0 |
| embedding, normalised + centred | 47.0 / 48.3 / 9 | 126 / 79.4 / 64.1 |
| n-grams only (no model) | 42.9 / 49.3 / 8 | 97 / 76.5 / 64.9 |
| **hybrid** (product default) | **58.9 / 59.7 / 11** | 111 / 80.9 / 67.0 |

It finds the categories **partly**: asked for k = 17, 11 of the 17 categories become the majority of a cluster of their own; with the automatic
threshold it gives about 110 small clusters that are 81% pure (clusters of *patterns*, not categories). Suitable for exploration and for speeding
up labelling; it does not replace category assignment.

### 7.6 Signature similarity (`YZ.imza`): SYNTHETIC signatures, similarity ranking only

> Every number in this section was obtained with signatures drawn by a generator. **They are not real signatures**; on real signatures the
> result may be better or worse. What is measured is a **similarity ranking** (whom in the gallery does this signature resemble); it is **not
> forgery / skilled-imitation detection** and must not be used as such.

Effect of preprocessing and features (40 writers × 8 samples; same-writer vs. different-writer over all pairs, and top-1 with 1 / 3 / 5 references per person):

| Feature | AUC | EER | top-1 (1 / 3 / 5 references) |
|---|---|---|---|
| DINOv2-small, raw crop | 66.4 | 38.7 | 15.7 / 21.4 / 23.8 |
| DINOv2-small, binarise + remove lines/specks + crop to ink + square + fixed scale | 78.7 | 28.9 | 28.7 / 40.7 / 47.5 |
| same + mean subtraction | 86.2 | 22.4 | 30.8 / 42.1 / 47.3 |
| **shape feature** (pyramid of orientation histograms, no model, 728 dims) | 88.0 | 20.5 | 46.1 / 64.6 / 71.7 |
| shape feature + centring | 91.0 | 17.0 | 48.2 / 65.6 / 73.0 |

Finding: the CLS embedding of DINOv2-small separates thin-stroke signatures **poorly**; preprocessing lifts AUC from 66 to 79 (86 with centring), but
the hand-defined shape feature alone is better. The two together (hybrid) are best, and a learned head improves the ranking further.

With the product code (`YZ.imza.kaydet / tani / ogren`), on a **separate set on which no threshold was chosen** (60 writers × 10 samples,
different seed; 5 splits; in each split 25% of the writers are never enrolled):

| Setup | top-1 | top-3 | top-5 | "matched": coverage → accuracy | person not in gallery wrongly "matched" |
|---|---|---|---|---|---|
| hybrid (DINOv2 ⊕ shape), 1 reference | 47.8 | 65.5 | 74.1 | 10.7% → 94.9 | 2.2% |
| hybrid, 3 references | 67.8 | 83.1 | 89.7 | 24.4% → 96.1 | 2.5% |
| hybrid, 3 references + learned head | 75.4 | 88.6 | 93.6 | 24.3% → 96.1 | 2.5% |
| hybrid, 5 references | 75.8 | 90.0 | 93.5 | 32.7% → 97.0 | 1.6% |
| **hybrid, 5 references + learned head** | **83.8** | **94.5** | **96.9** | 32.5% → 97.5 | 1.6% |
| shape only (no model), 3 references | 64.8 | 78.9 | 85.0 | 24.3% → 95.3 | 2.1% |
| shape only (no model), 5 references + head | 80.0 | 90.8 | 94.0 | 29.4% → 97.9 | 2.9% |

Reading: **useful as a ranked candidate list** (with 5 references the right person is in the top 5 in 94 to 97% of cases), not a decision-maker on
its own. Thresholds are deliberately conservative (wrongly accepting someone not in the gallery: about 2 to 3%), so only about a quarter to a
third of queries come out "matched"; the rest are left to a person as "not sure" / "not recognised". With a single reference it is unreliable (48%).

### 7.7 Model-free fallback

In a kernel without an embedding model (0.65 MB build), `siniflandir`, `ogret`, `esle`, `kumele`, `yonlendir` run on a character n-gram +
word hash vector (1,024 dims, pure JS, no model file) and `imza` on the shape feature; results carry `yedek: true`. Measured: zero-shot 55.9 to
75.9%, routing 67 to 75%, `ogret` (8 classes × 12 examples) 92.5%, signature top-1 24/27 (the "NO MODEL" rows above). The static-embedding
(model2vec) back end exists in the engine but was never tried with a real file.

### 7.8 Embedding speed and memory under load (real e5-small q8, 384 short lines, no cache)

| Workers | texts/s | single-text latency | peak PSS (idle) | images/s (DINOv2, 256×256) | image peak PSS |
|---|---|---|---|---|---|
| 1 | 32.5 | 48 ms | 1,092 MB (830) | 1.43 | 663 MB |
| 2 | 37.1 | 48 ms | 1,709 MB (1,332) | 1.60 | 938 MB |
| 3 | 34.5 | 112 ms | 2,379 MB (1,834) | 1.26 | 1,183 MB |
| 4 | 36.3 | 73 ms | 3,019 MB (2,256) | 1.34 | 1,397 MB |

In this run the machine was saturated (load average 8.6 to 9.6 on 4 cores), **so speed did NOT scale with the number of workers; read the speed
columns as lower bounds** (compare 105 texts/s with 2 workers in section 3, on a calm machine). The memory columns do not depend on load.

## 8. Payload embedding cost (prototype measurements)

Recommended setup: HTML comment inside a hidden `div`, 16 MiB chunks, streaming decode, SHA-256 on. Chromium 159 headless, no DevTools client attached.

| Payload | HTML size | Ready (decoded + verified + DOMContentLoaded) | Peak renderer RSS | Peak RSS, all processes | Renderer after load + GC | Longest gap between frames while loading |
|---|---|---|---|---|---|---|
| 200 MB | 267 MB | 1.9 s | 0.93 GB | 1.51 GB | 0.65 GB | 75 ms |
| 500 MB (3 payloads) | 667 MB | 4.5 s | 1.84 GB | 2.42 GB | 0.95 GB | 76 ms |
| 1,024 MB | 1,365 MB | 8.8 s | 2.88 GB | 3.45 GB | 1.48 GB | 74 ms |
| 2,048 MB | 2,731 MB | 17.3 s | 5.28 GB | 5.86 GB | 2.51 GB | 71 ms |

Per 100 MB of payload: +133 MB of file, about 0.85 to 0.95 s of load time, about 235 MB of *transient* peak RAM on top of the 100 MB that stay.
In the product kernel (each chunk moved into a Blob, Playwright attached): 400 MB HTML → ready in 3.2 s, 1,333 MB HTML → 17.8 s.
Details and the reasoning: [`DESIGN.md`](DESIGN.md).

## 9. Open issues and what was not measured

Open (not fixed in this version):

- Language-model quality: wrong on a simple fact ("4 days"), an addition error (149,999.99), irrelevant sentences after a correct answer. A limit of the model's size.
- Multi-turn chat: 9 to 16 s delay in the turn after a long answer; long answers that hit the token limit. Of 10 turns, 9 ended by themselves and 1 hit the limit.
- Chat history and the draft text in the Teach tab are not persisted.
- OCR digit errors only produce a warning; reading accuracy is unchanged.
- Zero-shot category confidence is not calibrated.
- Accuracy on image questions with text varies between 4 and 7 of 8 from run to run.
- The rule form takes one condition per row; compound conditions need the JSON view.
- The ready-made classification pipeline and the new fields of the pipeline form were not run separately with the real model (they were checked with toy models and unit tests).
- A worker that dies silently goes unnoticed for up to 3 minutes with the default watchdog setting.
- The CSP contains `'unsafe-inline'` and `'unsafe-eval'`; whether the engines work without `'unsafe-eval'` was not tried.

Not measured: Windows / Edge / a real Chrome window; 8 GB and 4 GB of RAM; laptop CPUs; battery / thermal throttling; WebGPU; multi-threading;
real-world data, real signatures, scanned or phone-photographed documents; memory over sessions lasting hours; a chat long enough to fill the
context; the `showSaveFilePicker` ("Save as") dialog; LoRA training and quality with a trained adapter; embedded payloads above 1 GB in the
product kernel (the prototype went to 2 GB); IndexedDB eviction under storage pressure; lower quantisations of the chosen model.
