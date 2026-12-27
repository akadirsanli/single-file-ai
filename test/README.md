# Tests

All browser tests run in headless Chromium through Playwright, over `file://`, with the network blocked: every request other than the
document itself is aborted and counted, and the expected count is zero. `require('playwright')` must resolve (install it, or point
`NODE_PATH` at an existing installation).

Everything here was measured only in headless Chromium on a 4-core Linux VM. **Nothing was run on Windows, Edge or a desktop Chrome.**

Identifiers, check helpers and the UI texts the tests look for are Turkish (the project's original language); the UI is located by its
Turkish texts, so every browser context is created with the locale `tr-TR`.

| suite | needs | checks | time |
|---|---|---|---|
| `test/e2e.cjs` | `node core/build/build.mjs` | 190 | about 3 min |
| `embedder/test/run.mjs` | nothing (stub kernel) | 129 | about 1 min |
| `embedder/test/gercek.mjs` | `node core/build/build.mjs` | 23 | about 1 min |
| `test/e2e-paket.cjs` | opt-in: a build without a language model + a model pack | 70 | about 10 min |

Module-level unit tests live next to their modules (`core/`, `engines/*/`, `skills/`, `ui/`).

## Main suite: `e2e.cjs`

```
node core/build/build.mjs          # writes dist/YZ_Cekirdek_v<version>.html (full, "tam") and …_ince.html (thin, "ince")
node test/e2e.cjs                  # exit code 0 = everything passed
```

It uses the dev (toy / random) models that the build takes from `models/dev-src/`, so it tests MECHANICS — formats, streaming,
cancellation, sizes, norms, persistence, the UI flows, self-copy, embedding — not answer quality. OCR is the real tesseract engine, so
Turkish text is matched literally.

| option | meaning |
|---|---|
| `--dist=<dir>` or `YZ_DIST=<dir>` | directory holding the built files (default: `<repo>/dist`) |
| `YZ_BOLUM=13,14` | run only the sections whose name starts with those numbers (sections 1–11 share one page; 12–14 can run alone) |
| `YZ_SAKLA=1` | keep the generated copies under `test/out/kopyalar/` (default: a temp directory, removed at the end) |
| `AYRINTI=1` | print the detail object of passing checks too |

Output: `test/out/sonuc.json` (every check with its details and the measurements) and `test/out/shots/*.png`. `test/out/` is git-ignored.

Sections: 1 start-up / globals (`YZ` and its alias `LocalAI`, nothing else) / CSP · 2 engines and the public API · 3 skills · 4 embeddable chat window · 5–8 the Chat, Pipeline,
Teach and Status tabs (+ 7b acceptance regressions) · 9 self-copy from the Embed tab · 10 embedding into host pages · 11 main page after
all flows · 12 thin file and the model store · 13–14 regression checks.

## Host fixtures: `fixtures/hosts/`

The embedder is tested against small synthetic single-file "tools", generated deterministically by `make-fixtures.mjs` and committed
(`.gitattributes` keeps their bytes untouched):

| file | what it exercises |
|---|---|
| `plain.html` | a plain page: UTF-8, LF, lower-case tags |
| `strict.html` | UTF-8 BOM + CRLF, upper-case `</BODY>`/`</HTML>`, its own CSP, a 192 KiB inline `<script type="application/json">` payload with a SHA-256 self-check, its own IndexedDB, a modal `<dialog>` open at start, `</body>` inside script strings before and after the real tag |
| `demo-tool_v1.0.0.html` | a tool with a version string in three places, a digest-checked protected JSON node and a plug-in registry |
| `demo-addon.js` | registration script of the demo add-on for `demo-tool`: detection strings, two verified text patches (three sites, 1.0.0 → 1.1.0), a protected range, an output-name transform, a plug-in that calls the kernel |

Every fixture exposes `window.DemoHost` (`ready`, `snapshot()`, `keys`, `state`) and reacts to document-level shortcuts (`?`, `1`–`9`,
`j`/`k`) and to pasted images; the tests compare this observable behaviour before and after embedding. Regenerate with
`node test/fixtures/hosts/make-fixtures.mjs` (the output is byte-identical unless the generator changes).

## Embedder suites

```
node embedder/test/run.mjs                 # stub kernel: CLI + browser, byte-level checks; output in embedder/test/out/
node embedder/test/gercek.mjs [build.html] # the real build (default dist/…; or YZ_DIST=<dir>); skips when there is no build
```

## Real-model quality runs

The quality numbers in `docs/MEASUREMENTS.md` were produced with a real-model harness whose evaluation data (synthetic transaction
descriptions, name lists, rendered documents and signatures) is not published, so that harness is not in the repository.
The split-pack suite below is the published suite that runs against real models.

## Opt-in suite: split model pack — `e2e-paket.cjs`

Drives the "add a language model" flow with real files: open a build without a language model → select the pack definition and its
parts in the UI → SHA-256 verification, joining, store → chat → "save as one file" → open the saved file in a fresh browser.

```
node test/e2e-paket.cjs --hafif=<kernel build without a language model .html> --paket=<pack definition .yzpaket.json> [cekirdek] [arac]
```

| option | env | meaning |
|---|---|---|
| `--hafif=<file>` | `YZ_PAKET_CEKIRDEK` | kernel built with `models/manifest.hafif.json` (embed + imgEmbed + ocr, no llm) |
| `--paket=<file>` | `YZ_PAKET_TANIM` | pack definition written by `embedder/paket-cli.mjs`; the parts (`.p1`, `.p2`, optional `.gorsel`) must sit next to it. The test expects a model split into exactly two parts. |
| `--calisma=<dir>` | `YZ_PAKET_CALISMA` | working directory for the generated files (about 1 GB each for a 0.5 GB model; several GB in total); removed at the end unless `YZ_SAKLA=1` |
| `cekirdek`, `arac` | | sections (default: both). `cekirdek` = standalone kernel; `arac` = kernel embedded in the fixture tool `demo-tool` together with its add-on |

Everything expected of the pack (part names, sizes, digests, role definition) is read from the pack definition. The answer checks
("Ankara", field extraction) assume a small instruction-tuned chat model that understands Turkish; the suite was written against a
0.8B-parameter Q4_K_M model with an mmproj part. Results: `test/out/sonuc-paket.json`.

## What the suites cannot show

* The real "Save as" dialog (`showSaveFilePicker`) cannot be driven headless; the streaming save path is exercised with a mock handle only.
* No real GPU, no Windows, no Edge; timings and memory figures belong to the VM the suites ran on.
* The dev models are toys: `e2e.cjs` says nothing about answer quality.
