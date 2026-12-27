# single-file-ai

**Local AI in one HTML file.** Double-click a file: a small language model, text and image embeddings and OCR run inside
the page from `file://`, on your CPU, with zero network requests. No install, no server, no account.

[Live demo and overview](https://akadirsanli.github.io/single-file-ai/) ·
[User guide](docs/USER-GUIDE.md) · [API names](docs/API-names.md) · [Design notes](docs/DESIGN.md) ·
[Measurements](docs/MEASUREMENTS.md) · [Spec](docs/SPEC.md)

![Pipeline tab: classify pasted rows locally](docs/img/pipeline.png)

> **Status: early, and tested narrowly.** Everything here was developed and measured only in headless Chromium on a
> 4-core Linux VM with 16 GB RAM, on synthetic data. Nothing has been run on Windows, Edge, a real laptop or an 8 GB
> machine yet. The built-in language model is small and its chat quality is weak. Read [Limits](#limits) first.

## What it is

- **One self-contained HTML file.** The WebAssembly runtimes and the model weights are embedded in the file as base64
  chunks (gzip + SHA-256 per chunk, streaming decode). A `default-src 'none'` Content-Security-Policy forbids every
  network request; the end-to-end tests count 0.
- **Four engines, each in its own worker, loaded on first use.** A GGUF language model on llama.cpp WASM (via
  [wllama](https://github.com/ngxson/wllama)), text and image encoders on ONNX Runtime Web (via transformers.js), and
  Tesseract OCR.
- **Skills that do not need a big model.** Similarity, name matching, zero-shot classification, few-shot teaching,
  routing, clustering, rules, schema-constrained extraction (always valid JSON) and row pipelines that chain them.
- **A kernel, not just an app.** One API (`window.LocalAI`, Turkish original `window.YZ`), a shadow-DOM UI
  (Chat, Pipeline, Teach, Embed, Status; English and Turkish), and an *embedder* that splices the kernel into any other
  single-file HTML tool and can take it out again byte for byte.
- **Bring your own model.** No code depends on a model name. Swap the build manifest, add a GGUF or ONNX folder from
  disk, or add the language model in the browser from a split pack and save the result as one file.

```js
await LocalAI.ready;

// zero-shot classification (result fields keep their Turkish names: etiket = label, skor = score)
const [r] = await LocalAI.classify('rent payment for March', ['rent', 'salary', 'utilities']);

// teach a classifier from a few examples, then use it
await LocalAI.teach('my-categories', [{ metin: 'ATM cash withdrawal', etiket: 'cash' }, /* … */]);
const [t] = await LocalAI.classify('cash taken from ATM', { model: 'my-categories' });

// name matching, OCR, chat with streaming
const [[best]] = await LocalAI.match(['Jon Smiht'], ['John Smith', 'Joan Smythe']);   // [{ i, skor }]
const page = await LocalAI.read(imageBlob);
await LocalAI.chat([{ rol: 'kullanici', icerik: 'Summarise: …' }], { parca: (t) => out.append(t) });
```

Method names are English on `LocalAI`; option names, result fields and error codes are still Turkish
(see [docs/API-names.md](docs/API-names.md) for the full table).

## Try it

**In the browser:** the [demo page](https://akadirsanli.github.io/single-file-ai/) serves the runtime-only build
(about 26 MB: engines + OCR data, no models). Matching, teaching, classification (character n-gram fallback), pipelines
and OCR work immediately; chat needs a language model, which you can add from the release pack or from any GGUF on disk.

**Offline, as intended:** download `single-file-ai-<version>-runtime.html` from
[Releases](https://github.com/akadirsanli/single-file-ai/releases), open it from disk, and optionally add the language
model pack (`.yzpaket.json` + `.p1` + `.p2`, optional `.gorsel` vision projector) from the same release in the
*Add language model* panel. *Save as single file* then writes one HTML that contains everything.

**Build an edition with all models embedded:**

```bash
git clone https://github.com/akadirsanli/single-file-ai && cd single-file-ai
npm run build:engines        # npm ci + bundle the three engines (WASM runtimes, OCR data)
npm run build:lite           # text + image encoders + OCR            ~162 MB
npm run build:standard       # Lite + Qwen3.5-0.8B Q4_K_M             ~870 MB
npm run build:full           # Standard + vision projector            ~1.03 GB
```

The model builds download pinned files from Hugging Face with SHA-256 verification (`models/fetch.mjs`). Models are
third-party works under their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) before you
redistribute a file that embeds them.

## What to expect (measured, with caveats)

All numbers: headless Chromium, 4-core 2.1 GHz Linux VM, 16 GB RAM, `file://`, network blocked, synthetic test data.
Full tables and every failed check are in [docs/MEASUREMENTS.md](docs/MEASUREMENTS.md).

| Capability | Measured |
|---|---|
| Name matching (no model needed) | 99.4% correct at rank 1, 168 queries × 1,600 records |
| Taught classifier | 93.0% from 8 classes × 12 examples; about 70% on patterns it has never seen |
| Zero-shot classification | 88.0% with label descriptions and example phrases; 76.0% with bare labels |
| Routing | 90.8% (8 routes, 120 requests) |
| Pipeline throughput | 2,000 rows (taught classifier + amount + rule) in about 19 s |
| OCR | 0.6–0.8 s per screenshot; clean print reads well, small or blurry digits can be misread |
| Schema-constrained extraction | 20/20 valid JSON; all three fields right in 13/20; about 9 s per row |
| Chat (Qwen3.5-0.8B, one thread) | 7–8 tokens/s; first answer after 12–13 s; **quality is weak** |
| Start-up | runtime-only build 0.6 s; Standard build 6.5–7.1 s |
| Memory | Standard build peaked at 4.4 GB across browser processes |

## Limits

- **Platform coverage:** tested only in headless Chromium on Linux. Windows, Edge, stable desktop Chrome, real laptops
  and 8 GB machines are untested. Bug reports from those are very welcome.
- **The language model is small (0.8 B parameters).** It states wrong facts (it answered that a week has 4 days in the
  recorded test run), cannot be trusted with arithmetic and wanders off topic. Use it to find or reshape text you give
  it, with constrained output, not as a source of knowledge.
- **Slow by design:** `file://` pages get no `SharedArrayBuffer`, so WASM runs on one thread.
- **Big files:** 162 MB without a language model, about 870 MB with one. Opening needs roughly 2.4× the payload in
  transient memory.
- **Synthetic evaluation data,** small test sets.
- **Signature similarity (`LocalAI.signature`)** is a ranking aid measured on synthetic signatures. It is not forgery
  detection.
- **Naming:** the project was developed in Turkish. Internals, option names, result fields and error codes are Turkish;
  method names have English aliases and the UI is bilingual. Renaming the rest is on the roadmap.
- **Fine-tuning:** a LoRA slot and a recipe exist ([docs/FINE-TUNING.md](docs/FINE-TUNING.md)); training was never run.
- The CSP needs `'unsafe-inline'` and `'unsafe-eval'` (inline kernel, WASM glue).

## How it works

`file://` is a hostile place for web apps: no `fetch` of local files, no `SharedArrayBuffer`, no OPFS, module workers
blocked. The kernel works around each of these: payload in hidden DOM nodes decoded in 16 MiB chunks, classic Blob-URL
workers, single-thread WASM, and IndexedDB (shared by all `file://` pages in Chromium) as a cross-file model store.
[docs/DESIGN.md](docs/DESIGN.md) explains the constraints, the measurements behind each decision, the model selection
and the prior art (notably [slm-in-a-box](https://github.com/JoeySalmons/slm-in-a-box), which embedded a small chat
model in a single HTML file before this project).

## Repository layout

| Path | Contents |
|---|---|
| `core/` | payload decoder, model store, engine manager, the `YZ` / `LocalAI` globals, the builder (`core/build/build.mjs`) |
| `engines/llm`, `engines/enc`, `engines/ocr` | worker bundles for wllama, transformers.js + ONNX Runtime Web, tesseract.js-core |
| `skills/` | similarity, matching, classification, teaching, clustering, routing, rules, pipelines |
| `ui/` | standalone app and embeddable chat window (shadow DOM, English + Turkish) |
| `embedder/` | embed the kernel into other HTML files, self-copy, split model packs, CLI tools |
| `models/` | build manifests, toy dev models, `fetch.mjs` |
| `test/` | end-to-end suites and synthetic host fixtures |
| `docs/` | spec, user guide, design notes, measurements |
| `site/` | the GitHub Pages landing page |

## Development

Requires Node.js 22+ and, for the browser tests, Playwright with Chromium.

```bash
npm run build:engines    # once, and after engine changes
npm run build            # dev build with toy models -> dist/
npm test                 # unit + browser suites (headless Chromium, file://, offline)
```

The toy models make the whole test suite run in CI without downloading anything. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [test/README.md](test/README.md).

## Licence

Apache-2.0 for this project's code ([LICENSE](LICENSE)). Bundled runtimes and downloadable models keep their own
licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
