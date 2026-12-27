#!/usr/bin/env bash
# Generates the test models (no Hugging Face needed; PyPI + github.com are enough).
#   test/models/tiny-tr-lora.gguf       : random LoRA adapter for the toy model (only exercises the loading path). COMMITTED.
#   test/models/rand-135m-q4_k.gguf     : SmolLM2-135M-shaped model with RANDOM weights (speed measurement; its output is meaningless)
#   test/models/rand-mmproj-q8.gguf     : SmolVLM-256M-shaped RANDOM vision projector (preproc_image_size = 2048)
# The trained toy model itself (tiny-tr.gguf + tiny-tr.ref.json) is committed once, under models/dev-src/ at the repository root.
# usage: tools/make_models.sh [--buyuk]        PY=<python> selects an interpreter that has gguf + numpy installed
set -euo pipefail
cd "$(dirname "$0")"
PY="${PY:-python3}"
"$PY" -c 'import gguf, numpy' 2>/dev/null || { python3 -m venv venv && ./venv/bin/pip -q install gguf numpy && PY=./venv/bin/python; }
mkdir -p ../test/models
"$PY" make_lora.py ../../../models/dev-src/tiny-tr.gguf ../test/models/tiny-tr-lora.gguf 4 0.5
if [ "${1:-}" = "--buyuk" ]; then
  [ -d dl/llamacpp ] || { git clone -q --depth 1 --filter=blob:none --sparse https://github.com/ggml-org/llama.cpp.git dl/llamacpp && git -C dl/llamacpp sparse-checkout set models; }
  VISION_TOKENS=1 "$PY" make_random_gguf.py smollm2-135m q4_k ../test/models/rand-135m-q4_k.gguf
  "$PY" make_random_mmproj.py ../test/models/rand-mmproj-q8.gguf q8 2048
fi
ls -la ../test/models
