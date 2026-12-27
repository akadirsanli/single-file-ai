# models — build manifests, dev models, real-model download

A *build manifest* tells `core/build/build.mjs` which model files to embed and which role each one plays. It is the
manifest described in `docs/SPEC.md` plus two keys only the builder reads: `kaynaklar` (`{assetName: path relative to the
manifest file}`) and `aciklama` (a free-text description). No code depends on a model name: swapping models means writing
another manifest. Manifest keys are Turkish (`roller` = roles, `dosyalar` = files, `boyut` = dimension, …); see `docs/SPEC.md`.

| File | What it is |
|---|---|
| `hazirla.mjs` | Collects the dev assets into `dev/` and writes `manifest.dev.json`. Both are generated and gitignored. Runs automatically when `node core/build/build.mjs` is called without `--manifest`. Offline, deterministic. |
| `dev-src/tiny-tr.gguf` | 1.4 MB character-level toy language model (trained on synthetic "transaction line → JSON" pairs). It proves the llm path end to end; it cannot chat. `tiny-tr.ref.json` holds reference outputs. |
| `manifest.bos.json` | "Empty" edition: engines + OCR data, no models. |
| `manifest.hafif.json` | "Light" edition: text + image encoders + OCR, no language model. |
| `manifest.standart.json` | "Standard" edition: Light + Qwen3.5-0.8B Q4_K_M. |
| `manifest.tam.json` | "Full" edition: Standard + the mmproj vision projector. |
| `fetch.mjs` | Downloads the real model files into `real/` (gitignored) with pinned commits, sizes and SHA-256. |

## Dev models (no download needed)

`node models/hazirla.mjs` fills these roles:

- `llm` — `dev-src/tiny-tr.gguf`.
- `embed` / `imgEmbed` — the demo models of `engines/enc` (`e5-tiny`, `img-tiny`: **random weights**, no semantic quality; they only
  exercise the code path). They are committed under `engines/enc/test/models/` and can be regenerated with `engines/enc/test/gen_models.py`.
- `ocr` — the real Tesseract `tur` + `eng` data that the `engines/ocr` build places in `engines/ocr/dist/`.

Run it again whenever an engine has been rebuilt (the files are copied, not linked).

## Real models

Nothing larger than the toy model is committed. The four edition manifests expect the files below under `models/real/`,
laid out as `models/real/<owner>_<repo>/<path inside the repo>`:

| Asset name in the HTML | Hugging Face repository | File | Size (bytes) | Editions |
|---|---|---|---|---|
| `m/qwen35-0.8b/model.gguf` | `unsloth/Qwen3.5-0.8B-GGUF` | `Qwen3.5-0.8B-Q4_K_M.gguf` | 532 517 120 | standart, tam |
| `m/qwen35-0.8b/mmproj.gguf` | `ggml-org/Qwen3.5-0.8B-GGUF` | `mmproj-Qwen3.5-0.8B-Q8_0.gguf` | 115 923 616 | tam |
| `m/e5-small/config.json` | `Xenova/multilingual-e5-small` | `config.json` | 658 | hafif, standart, tam |
| `m/e5-small/tokenizer.json` | `Xenova/multilingual-e5-small` | `tokenizer.json` | 17 082 730 | hafif, standart, tam |
| `m/e5-small/tokenizer_config.json` | `Xenova/multilingual-e5-small` | `tokenizer_config.json` | 443 | hafif, standart, tam |
| `m/e5-small/onnx/model_quantized.onnx` | `Xenova/multilingual-e5-small` | `onnx/model_quantized.onnx` (q8) | 118 308 185 | hafif, standart, tam |
| `m/dinov2-small/config.json` | `Xenova/dinov2-small` | `config.json` | 899 | hafif, standart, tam |
| `m/dinov2-small/preprocessor_config.json` | `Xenova/dinov2-small` | `preprocessor_config.json` | 436 | hafif, standart, tam |
| `m/dinov2-small/onnx/model_quantized.onnx` | `Xenova/dinov2-small` | `onnx/model_quantized.onnx` (q8) | 24 451 943 | hafif, standart, tam |
| `m/tess/tur.traineddata.gz`, `m/tess/eng.traineddata.gz` | — (npm `@tesseract.js-data`, 4.0.0 `best_int`) | copied by the `engines/ocr` build to `engines/ocr/dist/` | | all |

Example: `models/real/unsloth_Qwen3.5-0.8B-GGUF/Qwen3.5-0.8B-Q4_K_M.gguf`, `models/real/Xenova_dinov2-small/onnx/model_quantized.onnx`.
The exact commits and SHA-256 values are in the table at the top of `fetch.mjs` (`node models/fetch.mjs --list`).

```
node models/fetch.mjs                  # all of the above (~808 MB);  --set=standart (~692 MB)  |  --set=hafif (~160 MB)
node models/fetch.mjs --check          # verify what is already in models/real/ (offline)
node models/fetch.mjs --remote         # compare the pinned sizes/hashes with what the hub reports (HEAD requests only)

node core/build/build.mjs --manifest=models/manifest.tam.json --mod=tam --hazirla=0 --out=dist/YZ_Cekirdek_v1.0.0_Tam.html
```

`fetch.mjs` needs Node ≥ 18 and nothing else. A file is written as `<name>.part`, hashed while it streams and renamed only
when size and SHA-256 match; a correct local file is never downloaded again. Behind an HTTPS proxy set `NODE_USE_ENV_PROXY=1`
(Node ≥ 22.21). You can also place the files by hand; the builder only looks at the paths in `kaynaklar`. A source file that
is missing is a build *warning*, not an error: the role stays in the manifest and the page asks for the file at run time
(model store or file picker).

The models are third-party works under their own licences (see each model card). This repository does not redistribute
them; check the licences before you share an HTML file that embeds them.

## Writing your own manifest

Copy one of the edition manifests, change the role definitions and `kaynaklar`, and pass it with `--manifest=<path>`.
Asset names must start with `m/` and match `[A-Za-z0-9_./-]+`. Role fields are documented in `docs/SPEC.md` and in the README of
each engine (`engines/llm`, `engines/enc`, `engines/ocr`).
