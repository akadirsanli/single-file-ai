#!/usr/bin/env python3
"""
Writes a GGUF with RANDOM weights but REAL architecture dimensions + a real
tokenizer (vocab-only GGUFs committed in ggml-org/llama.cpp/models).

Purpose: Hugging Face is unreachable from the build machine, so real model
weights could not be downloaded. Inference speed (tokens/s) of llama.cpp does
not depend on the weight values, only on shapes + quantization type, so a
random model with the exact shapes of e.g. Qwen2.5-0.5B gives a realistic
single-thread WASM speed number. The generated TEXT is garbage by design.

usage: make_random_gguf.py <shape-name> <q4_0|q4_k|q8_0> <out.gguf> [split_max_tensors]
(with split_max_tensors, gguf-py writes llama-gguf-split compatible shards <out>-0000N-of-0000M.gguf)
"""
import sys, os
import numpy as np
import gguf
from gguf import GGUFReader, GGUFWriter, GGMLQuantizationType as T

HERE = os.path.dirname(os.path.abspath(__file__))
VOCABS = os.path.join(HERE, 'dl', 'llamacpp', 'models')

SHAPES = {
    # name: arch, vocab file, layers, dim, heads, kv heads, ffn, qkv bias, ctx
    'smollm2-135m': ('llama', 'ggml-vocab-gpt-2.gguf', 30, 576, 9, 3, 1536, False, 8192),
    'smollm2-360m': ('llama', 'ggml-vocab-gpt-2.gguf', 32, 960, 15, 5, 2560, False, 8192),
    'qwen2.5-0.5b': ('qwen2', 'ggml-vocab-qwen2.gguf', 24, 896, 14, 2, 4864, True, 32768),
    'qwen2.5-1.5b': ('qwen2', 'ggml-vocab-qwen2.gguf', 28, 1536, 12, 2, 8960, True, 32768),
}

rng = np.random.default_rng(1234)


def rand_q4_0(rows, cols):
    assert cols % 32 == 0
    nb = rows * cols // 32
    blk = np.empty((nb, 18), dtype=np.uint8)
    blk[:, 0:2] = np.frombuffer(np.float16(0.004).tobytes(), dtype=np.uint8)
    blk[:, 2:] = rng.integers(0, 256, size=(nb, 16), dtype=np.uint8)
    return blk.reshape(rows, cols // 32 * 18)


def rand_q8_0(rows, cols):
    assert cols % 32 == 0
    nb = rows * cols // 32
    blk = np.empty((nb, 34), dtype=np.uint8)
    blk[:, 0:2] = np.frombuffer(np.float16(0.00025).tobytes(), dtype=np.uint8)
    blk[:, 2:] = rng.integers(0, 256, size=(nb, 32), dtype=np.uint8)
    return blk.reshape(rows, cols // 32 * 34)


def rand_q4_k(rows, cols):
    # block_q4_K: f16 d, f16 dmin, u8 scales[12] (6-bit packed), u8 qs[128]  = 144 bytes / 256 weights
    assert cols % 256 == 0
    nb = rows * cols // 256
    blk = np.empty((nb, 144), dtype=np.uint8)
    blk[:, 0:2] = np.frombuffer(np.float16(0.0001).tobytes(), dtype=np.uint8)
    blk[:, 2:4] = np.frombuffer(np.float16(0.0001).tobytes(), dtype=np.uint8)
    blk[:, 4:] = rng.integers(0, 256, size=(nb, 140), dtype=np.uint8)
    return blk.reshape(rows, cols // 256 * 144)


def main():
    shape, quant, out = sys.argv[1], sys.argv[2], sys.argv[3]
    arch, vocab_file, n_layer, dim, n_head, n_kv, ffn, qkv_bias, ctx = SHAPES[shape]
    r = GGUFReader(os.path.join(VOCABS, vocab_file))
    split = int(sys.argv[4]) if len(sys.argv) > 4 else 0
    w = GGUFWriter(out, arch, split_max_tensors=split)
    w.add_name(f'RANDOM-WEIGHTS {shape} shape ({quant}) - speed benchmark only')
    w.add_block_count(n_layer)
    w.add_context_length(ctx)
    w.add_embedding_length(dim)
    w.add_feed_forward_length(ffn)
    w.add_head_count(n_head)
    w.add_head_count_kv(n_kv)
    w.add_layer_norm_rms_eps(1e-6)
    w.add_rope_freq_base(10000.0 if arch == 'llama' else 1000000.0)
    w.add_file_type({'q4_0': 2, 'q8_0': 7, 'q4_k': 15}[quant])
    # copy every tokenizer.* key verbatim from the vocab-only GGUF
    n_vocab = None
    for key, f in r.fields.items():
        if not key.startswith('tokenizer.'):
            continue
        val = f.contents()
        if key == 'tokenizer.ggml.tokens':
            n_vocab = len(val)
            if os.environ.get('VISION_TOKENS'):  # idefics3 (SmolVLM) image markers must be single vocab tokens
                val = list(val); val[n_vocab - 3] = '<fake_token_around_image>'; val[n_vocab - 2] = '<global-img>'
        if key == 'tokenizer.ggml.token_type' and os.environ.get('VISION_TOKENS'):
            val = list(val); val[len(val) - 3] = 3; val[len(val) - 2] = 3
        vt = f.types[0]
        if vt == gguf.GGUFValueType.ARRAY:
            w.add_array(key, val)
        else:
            w.add_key_value(key, val, vt)
    if 'tokenizer.chat_template' not in r.fields:
        w.add_chat_template(
            "{% for message in messages %}{{'<|im_start|>' + message['role'] + '\n' + message['content'] + '<|im_end|>' + '\n'}}"
            "{% endfor %}{% if add_generation_prompt %}{{ '<|im_start|>assistant\n' }}{% endif %}")

    if quant == 'q4_k':
        qf, qt = rand_q4_k, T.Q4_K
    elif quant == 'q8_0':
        qf, qt = rand_q8_0, T.Q8_0
    else:
        qf, qt = rand_q4_0, T.Q4_0

    def mat(name, rows, cols):
        if cols % 256 != 0 and quant == 'q4_k':  # same fallback llama-quantize does
            w.add_tensor(name, rand_q4_0(rows, cols), raw_dtype=T.Q4_0)
        else:
            w.add_tensor(name, qf(rows, cols), raw_dtype=qt)

    def vec(name, n, val):
        w.add_tensor(name, np.full((n,), val, dtype=np.float32))

    head_dim = dim // n_head
    mat('token_embd.weight', n_vocab, dim)
    for i in range(n_layer):
        p = f'blk.{i}.'
        vec(p + 'attn_norm.weight', dim, 1.0)
        mat(p + 'attn_q.weight', dim, dim)
        mat(p + 'attn_k.weight', n_kv * head_dim, dim)
        mat(p + 'attn_v.weight', n_kv * head_dim, dim)
        if qkv_bias:
            vec(p + 'attn_q.bias', dim, 0.0)
            vec(p + 'attn_k.bias', n_kv * head_dim, 0.0)
            vec(p + 'attn_v.bias', n_kv * head_dim, 0.0)
        mat(p + 'attn_output.weight', dim, dim)
        vec(p + 'ffn_norm.weight', dim, 1.0)
        mat(p + 'ffn_gate.weight', ffn, dim)
        mat(p + 'ffn_up.weight', ffn, dim)
        mat(p + 'ffn_down.weight', dim, ffn)
    vec('output_norm.weight', dim, 1.0)
    # output.weight omitted -> tied to token_embd (as in SmolLM2 / Qwen2.5)
    w.write_header_to_file()
    w.write_kv_data_to_file()
    w.write_tensors_to_file()
    w.close()
    if not split:
        print(out, os.path.getsize(out) / 1e6, 'MB', 'vocab', n_vocab)


if __name__ == '__main__':
    main()
