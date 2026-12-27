# Fine-tuning the language model (LoRA): recipe and status

> **Status: the training, conversion and "quality with a real LoRA" steps of this recipe were NOT executed.**
> The development machine had no `torch` / `peft` / GPU. Only the parts marked "executed" below were tried.
> The recipe is written against pieces that exist in the kernel today and were tested (the LoRA slot, the Embed tab, the extraction prompt
> builder). Every unmarked step is "what would have to be done", not "what was done". No quality number can be given for a fine-tuned model.

| Step | Status |
|---|---|
| 1. Data preparation (build training lines with the kernel's own prompt builder) | **Executed**: [`examples/finetune/prepare-data.mjs`](examples/finetune/prepare-data.mjs) was run on the 12-row sample next to it (CSV input → 9 training lines + 1 validation line, 2 rows rejected on purpose). The files it writes were **never fed to a training run** |
| 2. LoRA training (transformers + peft) | Not executed |
| 3. Conversion to a GGUF LoRA adapter (`convert_lora_to_gguf.py`) | Not executed. **Support for the Qwen3.5 architecture in the converter was not verified** |
| 4. Plugging into the kernel (manifest `roller.llm.lora` / Embed tab) | The loading path was tested with a **random** adapter (engine test: it changes the output, `loraOlcek:[0]` restores the base output); not tested with a trained adapter |
| 5. Before/after measurement | The evaluation harness existed and was run for the base models; not run with a fine-tuned model |

## 0. Try these first (fine-tuning may not be needed)

Measured baseline (see [`MEASUREMENTS.md`](MEASUREMENTS.md), section 6): on 70 synthetic bank descriptions the chosen model (Qwen3.5-0.8B
Q4_K_M) gets "all three fields right" in 23% of rows without examples, 51% with 8 examples, 63% with 17 examples plus an instruction written
like rules. So the cheapest gains, in order:

1. **Rules.** Direction from the sign of the amount, known institution names from a fixed list. Do not ask the model for these.
2. **Instruction + examples**: `YZ.cikar(text, schema, {talimat, ornekler})`. The prefix (instruction + examples) stays in the engine's prompt
   cache, so 17 examples do not add time per row (measured: of a 1,500-token prefix only the last ~40 tokens are processed again).
3. **`YZ.ogret`** (embedding + kNN/logistic, seconds in the browser): faster than the language model whenever only a class label is needed.
4. If that is not enough: **LoRA**. Expectation: on a narrow, repetitive task a marked improvement with a few hundred corrected examples is
   common; but **this was not measured here**, so no number can be given.

## 1. Data: from pipeline output to a training file

The training prompt must be **exactly** the prompt used at run time. The way to guarantee that is to build each training line with the kernel's
own prompt builder, `cikarIstemi(text, schema, options)`, exported by `engines/llm/client.js` (it returns the chat messages that `YZ.cikar` sends).

Inputs:

- A task definition: `{ "sema": {…JSON Schema…}, "talimat": "…instruction…" }`, the very schema and instruction you pass to `YZ.cikar`.
- Corrected examples, one per row: `{"metin": "<input text>", "cikti": {<field>: <value>, …}}`. A CSV works too (first column the text, other
  column headers the schema's field names; empty cell → `null`): export the Pipeline tab's result as CSV, fix the wrong rows in a spreadsheet, save as CSV.

Output: one JSON line per example, in chat format. The answer is JSON without whitespace, fields in schema order, the same shape the
grammar-constrained generation produces:

```
{"messages":[{"role":"system","content":"<instruction + field list, as built by cikarIstemi>"},{"role":"user","content":"<text>"},{"role":"assistant","content":"{\"kategori\":…}"}]}
```

The script that does this is in the repository:

```
node docs/examples/finetune/prepare-data.mjs --gorev=task.json --ornek=examples.csv [--cikti=train.jsonl] [--dogrulama=0.1] [--tohum=7]
```

(`gorev` = task, `ornek` = examples as `.json`, `.jsonl` or `.csv`, `cikti` = output, `dogrulama` = validation share, `tohum` = shuffle seed.)
It needs only Node.js and imports `cikarIstemi` from `engines/llm/client.js`. It checks for values outside a schema `enum`, missing fields,
the same text with two different outputs and duplicate texts (such rows are skipped and reported), shuffles deterministically and holds out
10% as `<output>.validation.jsonl`. A tiny synthetic sample is next to it:

```
cd docs/examples/finetune
node prepare-data.mjs --gorev=sample-task.json --ornek=sample-examples.csv --cikti=/tmp/train.jsonl
# 12 examples read → 9 training + 1 validation lines; 1 problem reported (an enum value that is not in the schema), 1 duplicate dropped
```

**What was and was not run:** the script was run on that sample (headless, Node.js on the Linux development VM) and its output inspected.
The pipeline was **not run end to end**: no model was ever trained on a file it produced, so nothing here shows that the format is accepted
by the training script in section 2 as written.

How much data (not measured; an estimate from general experience): **300 to 1,000** corrected rows per task, at least 20 to 30 per category.
Deliberately include the rows the model gets wrong today. Routing/classification tasks use the same format (a schema with a single `enum` field).

**Privacy:** training on real personal or customer data must happen on a machine that is authorised to see that data. Do not upload such data to
a hosted notebook service; use rows with names and account numbers masked but the structure kept, or an in-house GPU machine.

## 2. LoRA training (not executed)

Tool: **Hugging Face `transformers` + `peft`** (Python). The base model must be the very model the embedded GGUF was converted from:
`Qwen/Qwen3.5-0.8B` (Apache-2.0; it is named in the GGUF header field `general.base_model.0.repo_url`). An adapter trained on another version or
derivative will not fit the embedded GGUF.

```python
# train.py: NOT EXECUTED; version compatibility (Qwen3.5 support in transformers) must be checked at install time
import json, torch
from datasets import load_dataset
from transformers import AutoTokenizer, AutoModelForCausalLM, TrainingArguments, Trainer, DataCollatorForSeq2Seq
from peft import LoraConfig, get_peft_model

BASE = "Qwen/Qwen3.5-0.8B"
tok = AutoTokenizer.from_pretrained(BASE)
model = AutoModelForCausalLM.from_pretrained(BASE, torch_dtype=torch.bfloat16, device_map="auto")
model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=0.05, target_modules="all-linear", task_type="CAUSAL_LM"))

def prepare(example):
    m = example["messages"]
    # template with thinking OFF: the kernel also calls the model with enable_thinking=false
    prompt = tok.apply_chat_template(m[:-1], tokenize=False, add_generation_prompt=True, enable_thinking=False)
    answer = m[-1]["content"] + tok.eos_token      # if the template closes the assistant turn differently (e.g. <|im_end|>), use that
    a = tok(prompt, add_special_tokens=False)["input_ids"]; b = tok(answer, add_special_tokens=False)["input_ids"]
    return {"input_ids": a + b, "attention_mask": [1] * (len(a) + len(b)), "labels": [-100] * len(a) + b}   # loss on the answer only

data = load_dataset("json", data_files={"train": "train.jsonl", "validation": "train.validation.jsonl"}).map(prepare, remove_columns=["messages"])
Trainer(model=model, train_dataset=data["train"], eval_dataset=data["validation"],
        data_collator=DataCollatorForSeq2Seq(tok, padding=True, label_pad_token_id=-100),
        args=TrainingArguments("out", num_train_epochs=3, per_device_train_batch_size=8, gradient_accumulation_steps=2,
                               learning_rate=2e-4, lr_scheduler_type="cosine", warmup_ratio=0.05, logging_steps=10,
                               eval_strategy="epoch", save_strategy="epoch", bf16=True, report_to=[])).train()
model.save_pretrained("lora-out")      # adapter_config.json + adapter_model.safetensors
```

Notes (none of this was tried here):

- `target_modules="all-linear"` is architecture-independent; if the adapter gets large, narrow it to the attention layers. `r=16` on a 0.8B
  model means an F16 adapter of a few tens of MB (it adds ×1.33 of its size to the HTML as base64).
- Hardware: LoRA on a 0.8B model should fit comfortably on a GPU with 8 GB of VRAM; it can be trained without a GPU but would take hours (not measured).
- Watch for over-fitting through the validation loss and the measurement in step 5; 1 to 2 epochs may be enough instead of 3.
- Alternative tool: Unsloth (produces an adapter in the same PEFT format). Its Qwen3.5 support depends on the version; not tried here.

## 3. Conversion to a GGUF LoRA adapter (not executed)

The script from the llama.cpp repository:

```
git clone https://github.com/ggml-org/llama.cpp && pip install -r llama.cpp/requirements.txt
python llama.cpp/convert_lora_to_gguf.py lora-out --base <Qwen3.5-0.8B HF folder> --outtype f16 --outfile my-lora-f16.gguf
```

Risks:

- **Architecture support.** The script maps adapter tensor names to the GGUF names of the base architecture. That this mapping is complete for
  `qwen35` was not verified. If the conversion fails, or some layers under `all-linear` cannot be mapped, narrow `target_modules` to the layers
  that can (attention `q/k/v/o` and MLP).
- **llama.cpp version.** The kernel uses the llama.cpp inside wllama 4.1.0 (build `b13358-08c00f2`). Producing the adapter with a newer
  llama.cpp is usually fine, but that was not verified. Try it on the desktop first: `llama-cli -m base.gguf --lora my-lora-f16.gguf`.
- **Run-time cost.** The adapter is applied without merging; every layer with a LoRA has an extra multiplication. The slow-down with a real
  adapter was not measured. If it hurts, merge the adapter into the base (`merge_and_unload`), produce a new full GGUF with
  `convert_hf_to_gguf.py` + `llama-quantize … Q4_K_M`, and put it in place of the model file (model slot instead of adapter slot; no extra run-time cost).

## 4. Plugging it into the kernel (the LoRA slot)

Two ways; both exist in the current kernel (the loading path was tested with a random adapter produced by `engines/llm/tools/make_lora.py`):

1. **Embed tab (no build).** Open the kernel HTML → **Embed (Göm)** tab → the button that selects a model file (**Model dosyası seç…**) → `my-lora-f16.gguf`. The embedder recognises from the
   GGUF header that the file is a LoRA adapter (added to the `llm` role) and writes it to `roller.llm.lora`. To make it permanent, download a
   new HTML with the save-as-single-file button (**Tek dosya olarak kaydet**).
2. **Manifest (with the builder).** `roller.llm.lora: "m/lora/my-lora-f16.gguf"` (or `{ "dosya": "…", "olcek": 1.0 }`, or an array), add the file
   path under `kaynaklar`, then `node core/build/build.mjs --manifest=… --out=…`.

Per-call on/off: `YZ.cikar(text, schema, { loraOlcek: [0] })` gives the base model; `[1]` the adapter. To keep the adapter off for chat and on
for extraction, pass `loraOlcek:[1]` in extraction calls and set `varsayilan: { loraOlcek: [0] }` in the manifest (this combination, too, was
not tested with a real adapter).

## 5. Measuring: before / after

Use the same held-out test set and the same page (Chromium, `file://`) for the base model and for the adapter, and score the same fields
(category, direction, counterparty in the development test set). The rows used for testing must **not** be in the training data (leakage). Keep
a separate test set from your own real data: the development set was invented data and may not represent your formats.

## Common mistakes

- Thinking-mode template on in training but off at run time (or the reverse): the model tries to emit `<think>` and the JSON breaks.
- A different instruction or field order in training: the gain is lost. The task definition and the run-time `sema`/`talimat` must be identical.
- Training on easy examples only: the model learns what it already knows. Collect the rows it gets wrong.
- Attaching the adapter to a different quantisation lineage or base version: silently poor results. Base = `Qwen/Qwen3.5-0.8B`.
