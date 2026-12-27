#!/usr/bin/env python3
"""
Generates a RANDOM LoRA adapter (GGUF) for testing: lora_a / lora_b pairs for selected 2-D weights of the base model.
The only purpose is to exercise the LoRA loading path (wllama lora_adapters); the adapter has learned nothing.
usage: make_lora.py <base.gguf> <out.gguf> [rank=4] [scale=0.5]
"""
import sys, numpy as np
from gguf import GGUFReader, GGUFWriter
base, out = sys.argv[1], sys.argv[2]
rank = int(sys.argv[3]) if len(sys.argv) > 3 else 4
scale = float(sys.argv[4]) if len(sys.argv) > 4 else 0.5
r = GGUFReader(base)
arch = r.fields['general.architecture'].contents()
w = GGUFWriter(out, arch)
w.add_type('adapter')
w.add_string('adapter.type', 'lora')
w.add_name('RASTGELE deneme LoRA')
w.add_float32('adapter.lora.alpha', float(rank))
rng = np.random.default_rng(7)
n = 0
for t in r.tensors:
    if len(t.shape) != 2 or not t.name.endswith('.weight') or 'attn' not in t.name:
        continue
    n_in, n_out = int(t.shape[0]), int(t.shape[1])   # GGUF dimension order: [in, out]
    a = (rng.standard_normal((rank, n_in), dtype=np.float32) * scale)
    b = (rng.standard_normal((n_out, rank), dtype=np.float32) * scale)
    w.add_tensor(t.name + '.lora_a', a)
    w.add_tensor(t.name + '.lora_b', b)
    n += 1
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()
print(out, n, 'tensor pairs')
