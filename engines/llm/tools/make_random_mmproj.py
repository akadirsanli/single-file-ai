#!/usr/bin/env python3
"""
RANDOM-weights vision projector (mmproj) GGUF with the real shape of SmolVLM-256M's vision tower
(SigLIP-B/16 @512px, 12 layers, 768 dim, idefics3 pixel-shuffle x4 projector -> 576 dim, 64 tokens/tile).
Pairs with make_random_gguf.py smollm2-135m (SmolVLM-256M's text model has the SmolLM2-135M shape).
Purpose: exercise wllama's image path (libmtmd in WASM) end to end and measure image-encode time
single-thread, without access to Hugging Face. Output text is garbage by design.
usage: make_random_mmproj.py <out.gguf> [f16|f32|q8] [preproc_longest_edge, 0 = omit key]
"""
import sys, os, numpy as np
from gguf import GGUFWriter
out = sys.argv[1]; ft = sys.argv[2] if len(sys.argv) > 2 else 'f16'; longest = int(sys.argv[3]) if len(sys.argv) > 3 else 2048
E_, H_, FF, L, P, IMG, PROJ, SCALE = 768, 12, 3072, 12, 16, 512, 576, 4
rng = np.random.default_rng(5)
dt = np.float16 if ft == 'f16' else np.float32
from gguf.quants import quantize
from gguf import GGMLQuantizationType as T
w = GGUFWriter(out, 'clip')
w.add_name('RANDOM-WEIGHTS SmolVLM-256M-shape mmproj - benchmark only')
w.add_string('clip.projector_type', 'idefics3')
w.add_bool('clip.has_vision_encoder', True)
w.add_bool('clip.use_gelu', True)
w.add_uint32('clip.vision.embedding_length', E_); w.add_uint32('clip.vision.attention.head_count', H_)
w.add_uint32('clip.vision.feed_forward_length', FF); w.add_uint32('clip.vision.block_count', L)
w.add_uint32('clip.vision.projection_dim', PROJ); w.add_float32('clip.vision.attention.layer_norm_epsilon', 1e-6)
w.add_uint32('clip.vision.image_size', IMG); w.add_uint32('clip.vision.patch_size', P)
w.add_array('clip.vision.image_mean', [0.5, 0.5, 0.5]); w.add_array('clip.vision.image_std', [0.5, 0.5, 0.5])
w.add_uint32('clip.vision.projector.scale_factor', SCALE)
if longest: w.add_uint32('clip.vision.preproc_image_size', longest)
w.add_file_type({'f16': 1, 'f32': 0, 'q8': 7}[ft])
def mat(name, *shape):
    a = rng.standard_normal(shape, dtype=np.float32) * 0.02
    if ft == 'q8': w.add_tensor(name, quantize(a, T.Q8_0), raw_dtype=T.Q8_0)
    else: w.add_tensor(name, a.astype(dt))
def vec(name, n, val): w.add_tensor(name, np.full((n,), val, dtype=np.float32))
w.add_tensor('v.patch_embd.weight', (rng.standard_normal((E_, 3, P, P), dtype=np.float32) * 0.02).astype(dt))
vec('v.patch_embd.bias', E_, 0.0)
w.add_tensor('v.position_embd.weight', rng.standard_normal(((IMG // P) ** 2, E_), dtype=np.float32) * 0.02)  # must stay F32 (added, not mat-mul'ed)
for i in range(L):
    p = f'v.blk.{i}.'
    for n in ('attn_q', 'attn_k', 'attn_v', 'attn_out'):
        mat(p + n + '.weight', E_, E_); vec(p + n + '.bias', E_, 0.0)
    vec(p + 'ln1.weight', E_, 1.0); vec(p + 'ln1.bias', E_, 0.0); vec(p + 'ln2.weight', E_, 1.0); vec(p + 'ln2.bias', E_, 0.0)
    # legacy clip naming (llama.cpp swaps them for idefics3): "ffn_down" = fc1 (E->FF), "ffn_up" = fc2 (FF->E)
    mat(p + 'ffn_down.weight', FF, E_); vec(p + 'ffn_down.bias', FF, 0.0)
    mat(p + 'ffn_up.weight', E_, FF); vec(p + 'ffn_up.bias', E_, 0.0)
vec('v.post_ln.weight', E_, 1.0); vec('v.post_ln.bias', E_, 0.0)
mat('mm.model.fc.weight', PROJ, E_ * SCALE * SCALE)
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
print(out, round(os.path.getsize(out) / 1e6, 1), 'MB')
