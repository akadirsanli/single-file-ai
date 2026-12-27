# Third-party notices

This project's own code is licensed under the Apache License 2.0 (see `LICENSE`). It builds on the third-party components listed below.
Some are **bundled** into the engine workers / runtime files that every build contains; others are **models** that a build may embed
(the Standard and Full builds) or that a user downloads separately. Each keeps its own licence.

How the entries were verified (27 December 2026):

- **npm**: the `package.json` and the licence file inside the installed package (`engines/<engine>/node_modules/<package>`), at the exact version in the lockfile.
- **GitHub**: the licence file fetched from the upstream repository's default branch.
- **Hugging Face**: the `license:` field of the model card (`README.md` front matter) and the repository's `LICENSE` file where one exists; file
  hashes were compared with the hashes the Hub reports for the repository.
- Anything that could not be confirmed from such a source is marked **NOT VERIFIED**.

This file is an inventory made in good faith, not legal advice.

## 1. Bundled runtime components

### 1.1 wllama (WebAssembly binding for llama.cpp)

| | |
|---|---|
| Packages | `@wllama/wllama` 4.1.0 and `@wllama/wllama-compat` 4.1.0 |
| Upstream | https://github.com/ngxson/wllama |
| Licence | MIT |
| Copyright | Copyright (c) 2024 Xuan Son NGUYEN |
| Verified from | `LICENCE` in the installed `@wllama/wllama` package; identical text in the upstream repository; `package.json` `"license": "MIT"` in both packages. `@wllama/wllama-compat` ships no licence file of its own (its `package.json` says MIT, same repository). |
| Used as | JS bundled into `rt/llm/worker.js`; `wllama.wasm` (10,126,184 bytes, SHA-256 `4479bbad…62f5`, byte-identical to the npm file) as `rt/llm/wllama.wasm`; the optional asyncify build as `rt/llm/wllama-compat.wasm` |

### 1.2 llama.cpp (compiled into the wllama wasm)

| | |
|---|---|
| Version | build `b13358-08c00f2` (version string found inside `wllama.wasm`) |
| Upstream | https://github.com/ggml-org/llama.cpp |
| Licence | MIT |
| Copyright | Copyright (c) 2023-2026 The ggml authors |
| Verified from | `LICENSE` on the upstream default branch (the year range at the exact build commit may differ) |
| NOT VERIFIED | The licences of the libraries llama.cpp itself vendors and that are compiled into the wasm, and of the Emscripten runtime glue stored inside the wasm. These were not inventoried. |

### 1.3 transformers.js

| | |
|---|---|
| Package | `@huggingface/transformers` 4.3.2 |
| Upstream | https://github.com/huggingface/transformers.js |
| Licence | Apache-2.0 |
| Copyright | Hugging Face (the package's `LICENSE` is the unmodified Apache-2.0 text with no filled-in copyright line; the package author field is "Hugging Face") |
| Verified from | `LICENSE` and `package.json` in the installed package |
| Used as | `dist/transformers.web.js` bundled into `rt/enc/worker.js` |
| **Modified** | Yes. At build time `engines/enc/build.mjs` patches two promise chains in `transformers.web.js` (session-creation and inference queues) so that one failed load does not poison later loads. Apache-2.0 section 4(b) requires stating that the file was changed; this entry is that statement. |
| Bundled dependencies | The dist file inlines `@huggingface/jinja` (0.5.13 in the lockfile; MIT; Copyright (c) 2023 Hugging Face; verified from the package `LICENSE`) and `@huggingface/tokenizers` (0.2.0 in the lockfile; Apache-2.0; verified from the package `LICENSE`). That the inlined copies are exactly these versions is NOT VERIFIED. |

### 1.4 ONNX Runtime Web

| | |
|---|---|
| Package | `onnxruntime-web` 1.31.0-dev.20260914-8d85527a0 (a development build pulled in by transformers.js 4.3.2; upstream commit `8d85527a010e294a26b274749f74294b2a32cec5`) |
| Upstream | https://github.com/microsoft/onnxruntime |
| Licence | MIT |
| Copyright | Copyright (c) Microsoft Corporation |
| Verified from | `package.json` `"license": "MIT"` in the installed package (the npm package contains **no licence file**); `LICENSE` on the upstream default branch |
| Used as | `ort.wasm.bundle.min.mjs` bundled into `rt/enc/worker.js`; `ort-wasm-simd-threaded.wasm` (SHA-256 `06ba0577…f9e3`, byte-identical to the npm file) as `rt/enc/ort.wasm`; `ort-wasm-simd-threaded.asyncify.wasm` for the optional WebGPU-capable worker |
| NOT VERIFIED | ONNX Runtime contains third-party code of its own, listed upstream in `ThirdPartyNotices.txt` (about 335 KB). Which of those components are compiled into the wasm build was not determined. Anyone redistributing the wasm should ship that upstream notices file with it. |

### 1.5 tesseract.js-core (Tesseract OCR compiled to WebAssembly)

| | |
|---|---|
| Package | `tesseract.js-core` 7.0.0 |
| Upstream | https://github.com/naptha/tesseract.js-core |
| Licence | Apache-2.0 |
| Copyright | NOT VERIFIED (the package `LICENSE` is the Apache-2.0 text with no filled-in copyright line) |
| Verified from | `LICENSE` and `package.json` in the installed package |
| Used as | the Emscripten glue of the `simd-lstm` and `lstm` builds wrapped into `rt/ocr/worker.js`; `tesseract-core-simd-lstm.wasm` (2,857,601 bytes, SHA-256 `34e8d50c…0bea`, byte-identical to the npm file) and the optional `tesseract-core-lstm.wasm` |
| Contains | **Tesseract OCR** (https://github.com/tesseract-ocr/tesseract, Apache-2.0, verified from the upstream `LICENSE`; the wasm reports version string `5.1.0-288-g2a9c1`; per the tesseract.js-core README it is built from a modified fork, with the changes listed there). **Leptonica** (https://github.com/DanBloomberg/leptonica, BSD 2-clause style licence, "Copyright (C) 2001-2020 Leptonica. All rights reserved.", verified from the upstream `leptonica-license.txt`; the exact Leptonica version in the wasm is NOT VERIFIED). |
| NOT VERIFIED | Other libraries that may be compiled into the wasm (image codecs, zlib and similar) were not inventoried. |

`tesseract.js` (the high-level wrapper, 7.0.0, Apache-2.0) is installed as a development dependency but is **not** bundled: the kernel uses its own worker around the core.

### 1.6 Tesseract language data (`tur`, `eng`)

| | |
|---|---|
| Packages | `@tesseract.js-data/tur` 1.0.0 and `@tesseract.js-data/eng` 1.0.0 |
| Variant | `4.0.0_best_int`: the integerised version of "tessdata_best", LSTM only, gzip-compressed (`tur.traineddata.gz` 2,141,291 bytes, SHA-256 `384ba0dc…8c04`; `eng.traineddata.gz` 2,952,873 bytes, SHA-256 `45b4cb34…ff91`; both byte-identical to the npm files) |
| Upstream | packaging: https://github.com/naptha/tessdata ; original data: https://github.com/tesseract-ocr/tessdata_best (and https://github.com/tesseract-ocr/tessdata) |
| Licence | **Apache-2.0** for the data (the `LICENSE` of tesseract-ocr/tessdata_best, of tesseract-ocr/tessdata and of naptha/tessdata are all the Apache-2.0 text). The npm packages' `package.json` says `"license": "MIT"`, which **disagrees** with the licence file of the repository they are published from. Both are permissive; this file treats the data as Apache-2.0. |
| Copyright | NOT VERIFIED (no copyright line in the licence files; the data originates from the Tesseract OCR project) |
| Used as | `m/tess/tur.traineddata.gz` (always) and `m/tess/eng.traineddata.gz` (optional) |

### 1.7 Build-time only (not distributed)

`esbuild` (MIT) bundles the workers; Playwright is used by the tests. Neither is part of a build, apart from the small helper code esbuild emits into bundles.

## 2. Models

None of the model weights is stored in this git repository. The Lite, Standard and Full builds embed them; the split language-model pack
contains the language model (and optionally the vision projector) as raw byte slices.

### 2.1 Qwen3.5-0.8B, language model (Standard and Full builds, and the pack)

| | |
|---|---|
| File used | `Qwen3.5-0.8B-Q4_K_M.gguf`, 532,517,120 bytes, SHA-256 `bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517` |
| Taken from | https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF (repository revision `6ab461498e2023f6e3c1baea90a8f0fe38ab64d0`; the Hub reports the same SHA-256 for this file) |
| Original model | https://huggingface.co/Qwen/Qwen3.5-0.8B |
| Licence | Apache-2.0 |
| Copyright | Copyright 2026 Alibaba Cloud |
| Verified from | model card of `unsloth/Qwen3.5-0.8B-GGUF`: `license: apache-2.0`, `license_link: https://huggingface.co/Qwen/Qwen3.5-0.8B/blob/main/LICENSE`; model card of `Qwen/Qwen3.5-0.8B`: `license: apache-2.0`; the `LICENSE` file in `Qwen/Qwen3.5-0.8B` (Apache-2.0 text ending "Copyright 2026 Alibaba Cloud") |

### 2.2 Qwen3.5-0.8B vision projector (Full build, and the pack's optional add-on)

| | |
|---|---|
| File used | `mmproj-Qwen3.5-0.8B-Q8_0.gguf`, 115,923,616 bytes, SHA-256 `6c956be1be0cedf25f0c0452c0ec3d084608a5207ffca064f28ced88ace4d84d` |
| Taken from | https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF (repository revision `1c0b5292de5ccd62235595d1557c0d70d46c3d9d`; the Hub reports the same SHA-256) |
| Original model | https://huggingface.co/Qwen/Qwen3.5-0.8B |
| Licence | Apache-2.0 |
| Copyright | Copyright 2026 Alibaba Cloud (from the original model's `LICENSE`) |
| Verified from | model card of `ggml-org/Qwen3.5-0.8B-GGUF`: `license: apache-2.0`, `base_model: Qwen/Qwen3.5-0.8B`; the original model's `LICENSE` as above |

Note that the language model and its projector come from two different conversion repositories of the same original model.

### 2.3 multilingual-e5-small, text embedding (Lite, Standard, Full)

| | |
|---|---|
| Files used | `onnx/model_quantized.onnx` (q8), 118,308,185 bytes, SHA-256 `f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193`; `tokenizer.json` (17,082,730 bytes, SHA-256 `0b44a9d7…4c39`), `tokenizer_config.json`, `config.json` |
| Taken from | https://huggingface.co/Xenova/multilingual-e5-small (ONNX conversion for transformers.js; repository revision `761b726dd34fb83930e26aab4e9ac3899aa1fa78`; the Hub reports the same SHA-256 values) |
| Original model | https://huggingface.co/intfloat/multilingual-e5-small |
| Licence | **MIT** for the original model (model card of `intfloat/multilingual-e5-small`: `license: mit`). **The conversion repository `Xenova/multilingual-e5-small` states no licence**: its model card has no `license:` field (only `base_model: intfloat/multilingual-e5-small`) and the repository has no licence file. Treating the converted files as MIT relies on them being a format conversion of the MIT original; that inference is **NOT VERIFIED** by any statement of the converter. |
| Copyright | NOT VERIFIED. Neither repository contains a licence file or a copyright line (MIT normally requires reproducing one). |

### 2.4 DINOv2-small, image embedding (Lite, Standard, Full)

| | |
|---|---|
| Files used | `onnx/model_quantized.onnx` (q8), 24,451,943 bytes, SHA-256 `3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917`; `config.json`, `preprocessor_config.json` |
| Taken from | https://huggingface.co/Xenova/dinov2-small (ONNX conversion for transformers.js; repository revision `c2bb04a51fab207c420665f1946016107bffc701`; the Hub reports the same SHA-256) |
| Original model | https://huggingface.co/facebook/dinov2-small ; code and weights: https://github.com/facebookresearch/dinov2 |
| Licence | **Apache-2.0** for the original model (model card of `facebook/dinov2-small`: `license: apache-2.0`; `LICENSE` of facebookresearch/dinov2 is the Apache-2.0 text). **The conversion repository `Xenova/dinov2-small` states no licence**: its model card has no `license:` field (only `base_model: facebook/dinov2-small`) and there is no licence file. Treating the converted files as Apache-2.0 is an inference, **NOT VERIFIED** by any statement of the converter. |
| Copyright | NOT VERIFIED (the upstream `LICENSE` carries no filled-in copyright line; the original authors are Meta AI Research) |

### 2.5 Development and test models in this repository

`models/dev-src/tiny-tr.gguf` (1.38 MB) is a toy character-level model trained by this project on synthetic data; it is covered by the
project's own licence. Other test models are generated with random weights by scripts in the repository. Tokenizer files used by test-model
generators were not inventoried here: NOT VERIFIED.

## 3. Redistribution summary

| Component | Licence | Clearly redistributable? | Condition / open point |
|---|---|---|---|
| wllama JS + wasm | MIT | Yes | keep the copyright + permission notice |
| llama.cpp (inside the wasm) | MIT | Yes | keep the notice; vendored sub-components not inventoried |
| transformers.js (patched) | Apache-2.0 | Yes | include the licence text; state the modification (done in 1.3) |
| onnxruntime-web JS + wasm | MIT | Yes | keep the notice; ship upstream `ThirdPartyNotices.txt` (not inventoried here) |
| tesseract.js-core JS + wasm (Tesseract, Leptonica) | Apache-2.0, BSD-2-Clause | Yes | include the licence texts; other compiled-in libraries not inventoried |
| Tesseract `tur`/`eng` data | Apache-2.0 (npm metadata says MIT) | Yes | metadata inconsistency noted in 1.6 |
| Qwen3.5-0.8B GGUF (unsloth conversion) | Apache-2.0 | Yes | include the licence text and "Copyright 2026 Alibaba Cloud" |
| Qwen3.5-0.8B mmproj (ggml-org conversion) | Apache-2.0 | Yes | same |
| multilingual-e5-small q8 ONNX (Xenova conversion) | MIT upstream; **conversion repo states none** | **Not clearly stated** | permissive upstream, but the converted files carry no licence statement and no copyright line was found |
| DINOv2-small q8 ONNX (Xenova conversion) | Apache-2.0 upstream; **conversion repo states none** | **Not clearly stated** | same |

No component with a non-commercial, copyleft or field-of-use-restricted licence was found among the items above. The two open points for
anyone who redistributes **prebuilt files that contain models** are (a) the two Xenova conversion repositories that declare no licence of
their own, and (b) the un-inventoried sub-components of the three wasm runtimes.

A prebuilt single HTML file is a binary distribution of everything above. The MIT, BSD and Apache-2.0 licences all require their notice or
licence text to accompany such a distribution, so a prebuilt file should be published together with this notices file and the licence texts
(or carry them inside). The v1.0.0 builds do not appear to carry the full licence texts inside the HTML: a search of the uncompressed part of a
runtime-only build found none (the enc and OCR workers start with a one-line banner naming the bundled library and its licence, but the workers
are stored compressed).
