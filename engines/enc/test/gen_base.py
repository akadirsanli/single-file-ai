#!/usr/bin/env python3
"""
Shared helpers for gen_models.py: a tiny ONNX graph builder (G), the dtype-variant writer (fp32 / q8 / ...),
the hand-built WordPiece tokenizer and the small text corpus the test vocabularies are built from.
No torch needed:  pip install onnx onnxruntime numpy 'tokenizers==0.23.3'   (onnxconverter-common only for fp16 variants)

The corpus and the producer name are part of the committed fixtures under test/models (they determine the tokenizer
vocabulary and the bytes of the .onnx files); changing them means regenerating every fixture and its expected.json.
"""
import json, os, sys, shutil, argparse
import numpy as np
import onnx
from onnx import helper as H, TensorProto as TP, numpy_helper as NH

OPSET = 20
ROOT = os.path.dirname(os.path.abspath(__file__))

CORPUS = """
Muhasebe görevlisi hesap hareketlerini inceler ve hatalı işlemleri raporlar.
Müşteri hesabına yatırılan tutar aynı gün içinde başka bir hesaba havale edilmiştir.
Sözleşmedeki imza ile makbuz üzerindeki imza karşılaştırılmıştır.
Sipariş onay sürecinde teslimat belgeleri eksiksiz olarak dosyaya konulmalıdır.
Yönetici onayı olmadan limit üzerinde işlem yapılamaz.
Nakit çekim işlemleri günlük limitin üzerindedir ve açıklama alınmamıştır.
EFT, havale, virman, maaş ödemesi, kira ödemesi, fatura tahsilatı, kredi kartı borcu.
Yapay zeka modeli belgeyi okur, sınıflandırır ve ilgili birime yönlendirir.
Tarih, tutar, açıklama, alıcı, gönderen, IBAN, şube kodu, işlem referansı.
The quick brown fox jumps over the lazy dog. Hello world, this is a local AI kernel test.
0123456789 TR12 0000 1005 1978 6457 8413 26 1.250,00 TL 15.03.2024 %18 KDV
""".strip().split("\n")


class G:
    """Tiny ONNX graph builder."""

    def __init__(self, seed):
        self.nodes, self.inits, self.n = [], [], 0
        self.rng = np.random.default_rng(seed)

    def name(self, p="t"):
        self.n += 1
        return f"{p}_{self.n}"

    def const(self, arr, name=None):
        name = name or self.name("c")
        self.inits.append(NH.from_array(np.asarray(arr), name))
        return name

    def w(self, *shape, std=0.05, name=None):
        return self.const((self.rng.standard_normal(shape) * std).astype(np.float32), name or self.name("w"))

    def i64(self, vals):
        return self.const(np.asarray(vals, dtype=np.int64))

    def f32(self, v):
        return self.const(np.asarray(v, dtype=np.float32))

    def op(self, op_type, inputs, n_out=1, outputs=None, **attrs):
        outs = outputs or [self.name(op_type.lower()) for _ in range(n_out)]
        self.nodes.append(H.make_node(op_type, inputs, outs, name=self.name("n"), **attrs))
        return outs[0] if len(outs) == 1 else outs

    # --- composite helpers -------------------------------------------------
    def linear(self, x, din, dout, bias=True):
        y = self.op("MatMul", [x, self.w(din, dout)])
        if bias:
            y = self.op("Add", [y, self.w(dout, std=0.01)])
        return y

    def ln(self, x, d):
        return self.op("LayerNormalization",
                       [x, self.const(np.ones(d, np.float32)), self.const(np.zeros(d, np.float32))],
                       axis=-1, epsilon=1e-5)

    def split_heads(self, x, heads, hd):
        x = self.op("Reshape", [x, self.i64([0, 0, heads, hd])])
        return self.op("Transpose", [x], perm=[0, 2, 1, 3])

    def merge_heads(self, x, hidden):
        x = self.op("Transpose", [x], perm=[0, 2, 1, 3])
        return self.op("Reshape", [x, self.i64([0, 0, hidden])])

    def model(self, name, inputs, outputs):
        g = H.make_graph(self.nodes, name, inputs, outputs, self.inits)
        m = H.make_model(g, opset_imports=[H.make_opsetid("", OPSET)], producer_name="single-file-ai-test")
        m.ir_version = 9
        onnx.checker.check_model(m)
        return m


def vi(name, dtype, shape):
    return H.make_tensor_value_info(name, dtype, shape)



def to_fp16(m):
    """fp32 -> fp16 including graph inputs/outputs (like HF *_fp16.onnx exports: KV cache + logits are float16)."""
    from onnxconverter_common import float16
    m = float16.convert_float_to_float16(m, keep_io_types=False, op_block_list=[])
    for n in m.graph.node:               # the converter leaves Cast(to=FLOAT) untouched -> invalid graph
        if n.op_type == "Cast":
            for a in n.attribute:
                if a.name == "to" and a.i == TP.FLOAT:
                    a.i = TP.FLOAT16
    return m


def validate(made):
    """Every variant must at least load in python onnxruntime, so a browser failure is the runtime's, not the file's."""
    import onnxruntime as ort
    for k, p in made.items():
        ort.InferenceSession(p, providers=["CPUExecutionProvider"])


def write_variants(m, onnx_dir, variants):
    os.makedirs(onnx_dir, exist_ok=True)
    base = os.path.join(onnx_dir, "model.onnx")
    onnx.save(m, base)
    made = {"fp32": base}
    if "fp16" in variants:
        from onnxconverter_common import float16
        p = os.path.join(onnx_dir, "model_fp16.onnx")
        onnx.save(to_fp16(onnx.load(base)), p)
        made["fp16"] = p
    from onnxruntime.quantization import quantize_dynamic, QuantType
    for key, fname, qt in (("q8", "model_quantized.onnx", QuantType.QUInt8),
                           ("uint8", "model_uint8.onnx", QuantType.QUInt8),
                           ("int8", "model_int8.onnx", QuantType.QInt8)):
        if key in variants:
            p = os.path.join(onnx_dir, fname)
            quantize_dynamic(base, p, weight_type=qt)
            made[key] = p
    if "q4" in variants or "q4f16" in variants:
        from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer
        q = MatMulNBitsQuantizer(onnx.load(base), block_size=32, is_symmetric=True, accuracy_level=4)
        q.process()
        p = os.path.join(onnx_dir, "model_q4.onnx")
        onnx.save(q.model.model, p)
        if "q4" in variants:
            made["q4"] = p
        if "q4f16" in variants:
            from onnxconverter_common import float16
            p2 = os.path.join(onnx_dir, "model_q4f16.onnx")
            onnx.save(to_fp16(onnx.load(p)), p2)
            made["q4f16"] = p2
        if "q4" not in variants:
            os.remove(p)
    validate(made)
    return made


def wj(path, obj):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1, sort_keys=True)


# ---------------------------------------------------------------- tokenizers
def bert_tokenizer(out, vocab_size=400):
    from tokenizers import Tokenizer, models, trainers, normalizers, pre_tokenizers, processors, decoders
    # WordPieceTrainer is not reproducible run-to-run (hash-order tie breaks), so the vocab is built by hand:
    # specials, every character (+ "##" continuation form), then the most frequent whole words.
    norm = normalizers.BertNormalizer(lowercase=True, strip_accents=False)
    pre = pre_tokenizers.BertPreTokenizer()
    freq = {}
    for line in CORPUS:
        for word, _ in pre.pre_tokenize_str(norm.normalize_str(line)):
            freq[word] = freq.get(word, 0) + 1
    chars = sorted({c for w in freq for c in w})
    vocab = ["[PAD]", "[UNK]", "[CLS]", "[SEP]", "[MASK]"] + chars + ["##" + c for c in chars]
    for word in sorted(freq, key=lambda w: (-freq[w], w)):
        if len(vocab) >= vocab_size:
            break
        if word not in vocab:
            vocab.append(word)
    tok = Tokenizer(models.WordPiece(vocab={t: i for i, t in enumerate(vocab)}, unk_token="[UNK]"))
    tok.normalizer = norm
    tok.pre_tokenizer = pre
    tok.post_processor = processors.TemplateProcessing(
        single="[CLS] $A [SEP]", pair="[CLS] $A [SEP] $B:1 [SEP]:1",
        special_tokens=[("[CLS]", tok.token_to_id("[CLS]")), ("[SEP]", tok.token_to_id("[SEP]"))])
    tok.decoder = decoders.WordPiece()
    tok.save(os.path.join(out, "tokenizer.json"))
    wj(os.path.join(out, "tokenizer_config.json"), {
        "tokenizer_class": "BertTokenizer", "do_lower_case": True, "model_max_length": 512,
        "pad_token": "[PAD]", "unk_token": "[UNK]", "cls_token": "[CLS]", "sep_token": "[SEP]", "mask_token": "[MASK]"})
    return tok

