#!/usr/bin/env python3
"""
Test models for the enc engine (random weights, real tokenizer.json) + Python onnxruntime references.
Hugging Face was unreachable from the development machine, so there is no real model here; what is verified is the code path
and numerical equivalence, not semantic quality.

  python3 test/gen_models.py            -> test/models/{enc-tiny,e5-tiny,img-tiny,statik-tiny,ham-tiny} + test/veri/aciklamalar.json
  python3 test/gen_models.py --bench    -> additionally test/bench-models/enc-minilm (MiniLM-L6 shape, q8) and enc-e5small (12 layers, 250k vocabulary, q8)

The outputs under test/models and test/veri are COMMITTED as fixtures, so the build and the tests do not need Python.
The graph builder (G) and the BERT tokenizer generator come from gen_base.py.
pip install onnx onnxruntime numpy 'tokenizers==0.23.3'
"""
import json, os, sys, shutil, struct, argparse, random
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gen_base as S  # noqa: E402
from gen_base import G, vi, wj, TP  # noqa: E402


# ---------------------------------------------------------------- synthetic bank transaction descriptions
def aciklamalar(n=5000, seed=7):
    r = random.Random(seed)
    ad = ["AHMET", "MEHMET", "AYŞE", "FATMA", "MUSTAFA", "ZEYNEP", "ELİF", "HÜSEYİN", "EMİNE", "İBRAHİM", "HATİCE", "ALİ",
          "ÖMER", "ŞÜKRÜ", "GÜLŞEN", "ÇAĞLA", "OĞUZ", "BÜŞRA", "İSMAİL", "YUSUF", "MERVE", "KEMAL", "SELİN", "TUĞBA"]
    soyad = ["YILMAZ", "KAYA", "DEMİR", "ŞAHİN", "ÇELİK", "YILDIZ", "YILDIRIM", "ÖZTÜRK", "AYDIN", "ÖZDEMİR", "ARSLAN",
             "DOĞAN", "KILIÇ", "ASLAN", "ÇETİN", "KARA", "KOÇ", "KURT", "ÖZKAN", "ŞİMŞEK", "POLAT", "GÜNEŞ", "ERDOĞAN"]
    firma = ["MİGROS", "BİM", "A101", "ŞOK MARKET", "CARREFOURSA", "TEKNOSA", "TRENDYOL", "HEPSİBURADA", "SHELL", "OPET",
             "PETROL OFİSİ", "TURKCELL", "VODAFONE", "TÜRK TELEKOM", "İGDAŞ", "İSKİ", "BEDAŞ", "ENERJİSA", "GETİR",
             "YEMEKSEPETİ", "LC WAİKİKİ", "KOTON", "DEFACTO", "MEDİAMARKT", "ECZANE", "THY", "PEGASUS", "NETFLIX", "SPOTIFY"]
    sehir = ["İSTANBUL", "ANKARA", "İZMİR", "BURSA", "ANTALYA", "ADANA", "KONYA", "GAZİANTEP", "KAYSERİ", "ESKİŞEHİR",
             "TRABZON", "SAMSUN", "DİYARBAKIR", "MERSİN", "ŞANLIURFA", "MUĞLA"]
    ay = ["OCAK", "ŞUBAT", "MART", "NİSAN", "MAYIS", "HAZİRAN", "TEMMUZ", "AĞUSTOS", "EYLÜL", "EKİM", "KASIM", "ARALIK"]
    konu = ["KİRA ÖDEMESİ", "AİDAT", "BORÇ ÖDEMESİ", "FATURA", "MAAŞ", "AVANS", "HARÇLIK", "ARAÇ TAKSİDİ", "SENET ÖDEMESİ",
            "ÇEK TAHSİLATI", "KAPORA", "DEPOZİTO İADESİ", "PRİM ÖDEMESİ", "OKUL TAKSİDİ", "KREDİ TAKSİDİ", "NAFAKA"]

    def kisi():
        return f"{r.choice(ad)} {r.choice(soyad)}"

    def iban():
        return "TR" + "".join(str(r.randint(0, 9)) for _ in range(24))

    def tutar():
        return f"{r.randint(1, 99)}.{r.randint(0, 999):03d},{r.randint(0, 99):02d} TL"

    kalip = [
        lambda: f"HAVALE {kisi()} {r.choice(konu)} {r.choice(ay)} {r.randint(2021, 2026)}",
        lambda: f"GELEN EFT {kisi()} {r.choice(konu)} REF:{r.randint(100000, 999999)}",
        lambda: f"GİDEN EFT {kisi()} {iban()} {r.choice(konu)}",
        lambda: f"POS HARCAMA {r.choice(firma)} {r.choice(sehir)} TR",
        lambda: f"SANAL POS {r.choice(firma)} SİPARİŞ NO {r.randint(10**8, 10**9 - 1)}",
        lambda: f"ATM NAKİT ÇEKİM {r.choice(sehir)} ŞUBESİ {r.randint(1, 9)}.{r.randint(0, 9)}00,00 TL",
        lambda: f"ATM PARA YATIRMA {r.choice(sehir)} {tutar()}",
        lambda: f"FATURA ÖDEMESİ {r.choice(firma)} ABONE NO {r.randint(10**6, 10**7 - 1)} {r.choice(ay)}",
        lambda: f"MAAŞ ÖDEMESİ {r.choice(ay)} {r.randint(2021, 2026)} {kisi()}",
        lambda: f"KREDİ KARTI BORCU ÖDEME {r.randint(1000, 9999)}****{r.randint(1000, 9999)}",
        lambda: f"VİRMAN {r.randint(1000, 9999)}-{r.randint(100000, 999999)} NOLU HESAPTAN {tutar()}",
        lambda: f"FAST {kisi()} {r.choice(konu)}",
        lambda: f"DÖVİZ ALIŞ USD {r.randint(100, 9999)} KUR {r.randint(30, 45)},{r.randint(1000, 9999)}",
        lambda: f"KREDİ TAKSİT TAHSİLATI {r.randint(1, 48)}/{r.choice([12, 24, 36, 48])} DOSYA {r.randint(10**6, 10**7 - 1)}",
        lambda: f"ÇEK ÖDEMESİ ÇEK NO {r.randint(10**6, 10**7 - 1)} KEŞİDECİ {kisi()}",
        lambda: f"HESAP İŞLETİM ÜCRETİ {r.choice(ay)} {r.randint(2021, 2026)} DÖNEMİ BSMV DAHİL",
        lambda: f"SGK PRİM TAHSİLATI {r.choice(ay)} SİCİL {r.randint(10**9, 10**10 - 1)}",
        lambda: f"VERGİ ÖDEMESİ MTV {r.randint(1, 81):02d} {r.choice('ABCDEFGHKLMNPRST')}{r.choice('ABCDEFGHKLMNPRST')} {r.randint(100, 9999)}",
    ]
    out, seen = [], set()
    while len(out) < n:
        s = r.choice(kalip)()
        if s not in seen:
            seen.add(s)
            out.append(s)
    return out


# ---------------------------------------------------------------- graphs
def build_encoder(vocab, hidden, layers, heads, ff, max_pos=512, seed=1, type_ids=True):
    """BERT/MiniLM-shaped encoder; type_ids=False -> only input_ids + attention_mask, like XLM-R (e5)."""
    g = G(seed)
    hd = hidden // heads
    shp = g.op("Shape", ["input_ids"])
    seq = g.op("Gather", [shp, g.i64(1)], axis=0)
    pos = g.op("Range", [g.i64(0), seq, g.i64(1)])
    x = g.op("Gather", [g.w(vocab, hidden, name="tok_emb"), "input_ids"], axis=0)
    x = g.op("Add", [x, g.op("Gather", [g.w(max_pos, hidden, name="pos_emb"), pos], axis=0)])
    if type_ids:
        x = g.op("Add", [x, g.op("Gather", [g.w(2, hidden, name="type_emb"), "token_type_ids"], axis=0)])
    x = g.ln(x, hidden)
    m = g.op("Cast", ["attention_mask"], to=TP.FLOAT)
    m = g.op("Mul", [g.op("Sub", [g.f32(1.0), m]), g.f32(-10000.0)])
    m = g.op("Unsqueeze", [m, g.i64([1, 2])])
    scale = g.f32(1.0 / np.sqrt(hd))
    for _ in range(layers):
        q = g.split_heads(g.linear(x, hidden, hidden), heads, hd)
        k = g.split_heads(g.linear(x, hidden, hidden), heads, hd)
        v = g.split_heads(g.linear(x, hidden, hidden), heads, hd)
        s = g.op("MatMul", [q, g.op("Transpose", [k], perm=[0, 1, 3, 2])])
        s = g.op("Add", [g.op("Mul", [s, scale]), m])
        p = g.op("Softmax", [s], axis=-1)
        a = g.merge_heads(g.op("MatMul", [p, v]), hidden)
        x = g.ln(g.op("Add", [x, g.linear(a, hidden, hidden)]), hidden)
        f = g.linear(g.op("Gelu", [g.linear(x, hidden, ff)]), ff, hidden)
        x = g.ln(g.op("Add", [x, f]), hidden)
    g.op("Identity", [x], outputs=["last_hidden_state"])
    ins = [vi("input_ids", TP.INT64, ["batch_size", "sequence_length"]),
           vi("attention_mask", TP.INT64, ["batch_size", "sequence_length"])]
    if type_ids:
        ins.append(vi("token_type_ids", TP.INT64, ["batch_size", "sequence_length"]))
    return g.model("encoder", ins, [vi("last_hidden_state", TP.FLOAT, ["batch_size", "sequence_length", hidden])])


def build_vit(hidden=32, layers=1, heads=4, ff=64, patch=8, img=32, seed=5):
    """DINOv2-shaped small ViT: pixel_values [B,3,H,W] -> last_hidden_state [B, 1+N, hidden] (token 0 is CLS)."""
    g = G(seed)
    hd = hidden // heads
    n = (img // patch) ** 2
    x = g.op("Conv", ["pixel_values", g.w(hidden, 3, patch, patch, std=0.1), g.w(hidden, std=0.01)], strides=[patch, patch])
    x = g.op("Reshape", [x, g.i64([0, hidden, -1])])
    x = g.op("Transpose", [x], perm=[0, 2, 1])                      # [B, N, hidden]
    b = g.op("Gather", [g.op("Shape", [x]), g.i64([0])], axis=0)
    cls = g.op("Expand", [g.w(1, 1, hidden, std=0.5), g.op("Concat", [b, g.i64([1, hidden])], axis=0)])
    x = g.op("Concat", [cls, x], axis=1)
    x = g.op("Add", [x, g.w(1, n + 1, hidden, std=0.2)])
    scale = g.f32(1.0 / np.sqrt(hd))
    for _ in range(layers):
        h = g.ln(x, hidden)
        q = g.split_heads(g.linear(h, hidden, hidden), heads, hd)
        k = g.split_heads(g.linear(h, hidden, hidden), heads, hd)
        v = g.split_heads(g.linear(h, hidden, hidden), heads, hd)
        s = g.op("Mul", [g.op("MatMul", [q, g.op("Transpose", [k], perm=[0, 1, 3, 2])]), scale])
        a = g.merge_heads(g.op("MatMul", [g.op("Softmax", [s], axis=-1), v]), hidden)
        x = g.op("Add", [x, g.linear(a, hidden, hidden)])
        h = g.ln(x, hidden)
        x = g.op("Add", [x, g.linear(g.op("Gelu", [g.linear(h, hidden, ff)]), ff, hidden)])
    x = g.ln(x, hidden)
    g.op("Identity", [x], outputs=["last_hidden_state"])
    return g.model("vit", [vi("pixel_values", TP.FLOAT, ["batch_size", 3, img, img])],
                   [vi("last_hidden_state", TP.FLOAT, ["batch_size", n + 1, hidden])])


def build_raw(seed=9):
    """Small generic graph for the 'calistir' operation: two inputs (float32 + int64), two outputs."""
    g = G(seed)
    y = g.op("Add", [g.op("MatMul", ["x", g.w(4, 3, std=1.0)]), g.w(3, std=0.1)])
    g.op("Softmax", [y], axis=-1, outputs=["olasilik"])
    g.op("Add", [g.op("ArgMax", [y], axis=-1, keepdims=0), "kaydir"], outputs=["sinif"])
    return g.model("ham", [vi("x", TP.FLOAT, ["n", 4]), vi("kaydir", TP.INT64, ["n"])],
                   [vi("olasilik", TP.FLOAT, ["n", 3]), vi("sinif", TP.INT64, ["n"])])


# ---------------------------------------------------------------- tokenizers
def unigram_tokenizer(out, corpus, vocab_size=300):
    """XLM-R / e5 shape: Unigram + Metaspace, <s> $A </s>, pad=1."""
    from tokenizers import Tokenizer, models, trainers, normalizers, pre_tokenizers, processors, decoders
    tok = Tokenizer(models.Unigram())
    tok.normalizer = normalizers.Sequence([normalizers.NFKC(), normalizers.Replace("  ", " ")])
    tok.pre_tokenizer = pre_tokenizers.Metaspace(replacement="▁", prepend_scheme="always")
    tok.decoder = decoders.Metaspace(replacement="▁", prepend_scheme="always")
    tok.train_from_iterator(corpus, trainers.UnigramTrainer(
        vocab_size=vocab_size, special_tokens=["<s>", "<pad>", "</s>", "<unk>"], unk_token="<unk>"))
    tok.post_processor = processors.TemplateProcessing(
        single="<s> $A </s>", pair="<s> $A </s> </s> $B </s>", special_tokens=[("<s>", 0), ("</s>", 2)])
    tok.save(os.path.join(out, "tokenizer.json"))
    wj(os.path.join(out, "tokenizer_config.json"), {
        "tokenizer_class": "XLMRobertaTokenizer", "model_max_length": 512, "bos_token": "<s>", "eos_token": "</s>",
        "cls_token": "<s>", "sep_token": "</s>", "pad_token": "<pad>", "unk_token": "<unk>"})
    return tok


def wordpiece_trained(out, corpus, vocab_size):
    """For benchmarking: WordPiece trained on the corpus (realistic token counts)."""
    from tokenizers import Tokenizer, models, trainers, normalizers, pre_tokenizers, processors, decoders
    tok = Tokenizer(models.WordPiece(unk_token="[UNK]"))
    tok.normalizer = normalizers.BertNormalizer(lowercase=True, strip_accents=False)
    tok.pre_tokenizer = pre_tokenizers.BertPreTokenizer()
    tok.train_from_iterator(corpus, trainers.WordPieceTrainer(
        vocab_size=vocab_size, special_tokens=["[PAD]", "[UNK]", "[CLS]", "[SEP]", "[MASK]"]))
    tok.post_processor = processors.TemplateProcessing(
        single="[CLS] $A [SEP]", pair="[CLS] $A [SEP] $B:1 [SEP]:1",
        special_tokens=[("[CLS]", tok.token_to_id("[CLS]")), ("[SEP]", tok.token_to_id("[SEP]"))])
    tok.decoder = decoders.WordPiece()
    tok.save(os.path.join(out, "tokenizer.json"))
    wj(os.path.join(out, "tokenizer_config.json"), {
        "tokenizer_class": "BertTokenizer", "do_lower_case": True, "model_max_length": 512,
        "pad_token": "[PAD]", "unk_token": "[UNK]", "cls_token": "[CLS]", "sep_token": "[SEP]", "mask_token": "[MASK]"})
    return tok


# ---------------------------------------------------------------- references
METINLER = [
    "Müşteri hesabına yatırılan tutar başka bir hesaba havale edilmiştir.",
    "EFT",
    "Sözleşmedeki tarih ile fatura üzerindeki tarih karşılaştırılmıştır; yönetici onayı olmadan limit üzerinde işlem yapılamaz.",
    "ATM NAKİT ÇEKİM İSTANBUL 1.250,00 TL",
    "kira ödemesi mart 2024",
]


def l2(v):
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


def enc_refs(tok, path, type_ids, onek, max_len=None):
    """Every text is run ON ITS OWN (no padding): tests the correctness of the batch + padding + mask path in the browser."""
    import onnxruntime as ort
    sess = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
    out = []
    for tur, pre in (("sorgu", onek["sorgu"]), ("belge", onek["belge"])):
        for t in METINLER:
            e = tok.encode(pre + t)
            ids = e.ids
            if max_len and len(ids) > max_len:      # HF truncation: the content is cut, the last special token is kept
                ids = ids[:max_len - 1] + [ids[-1]]
            feeds = {"input_ids": np.array([ids], np.int64), "attention_mask": np.ones((1, len(ids)), np.int64)}
            if type_ids:
                feeds["token_type_ids"] = np.zeros((1, len(ids)), np.int64)
            y = sess.run(None, feeds)[0][0]
            out.append({"tur": tur, "metin": t, "ids": ids, "mean": [float(v) for v in l2(y.mean(0))],
                        "cls": [float(v) for v in l2(y[0])], "ham_mean": [float(v) for v in y.mean(0)[:8]]})
    return out


def make_encoder(out, tok_fn, hidden, layers, heads, ff, type_ids, model_type, onek, variants=("fp32", "q8"),
                 vocab_rows=None, refs=True, seed=1):
    os.makedirs(out, exist_ok=True)
    tok = tok_fn(out)
    V = max(tok.get_vocab_size(), vocab_rows or 0)
    made = S.write_variants(build_encoder(V, hidden, layers, heads, ff, type_ids=type_ids, seed=seed),
                            os.path.join(out, "onnx"), list(variants))
    wj(os.path.join(out, "config.json"), {
        "model_type": model_type, "vocab_size": V, "hidden_size": hidden, "num_hidden_layers": layers,
        "num_attention_heads": heads, "intermediate_size": ff, "max_position_embeddings": 512,
        "type_vocab_size": 2 if type_ids else 1, "pad_token_id": tok.token_to_id("[PAD]") if type_ids else 1})
    if refs:
        wj(os.path.join(out, "expected.json"), {
            "boyut": hidden, "onek": onek, "ornekler": enc_refs(tok, made["fp32"], type_ids, onek),
            "kisa8": enc_refs(tok, made["fp32"], type_ids, onek, max_len=8)[:len(METINLER)]})
    if "fp32" not in variants:
        os.remove(made["fp32"])
    return tok


def make_vit(out):
    import onnxruntime as ort
    os.makedirs(out, exist_ok=True)
    made = S.write_variants(build_vit(), os.path.join(out, "onnx"), ["fp32", "q8"])
    wj(os.path.join(out, "config.json"), {"model_type": "dinov2", "hidden_size": 32, "image_size": 32, "patch_size": 8,
                                          "num_channels": 3, "num_hidden_layers": 1, "num_attention_heads": 4})
    mean, std = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]
    wj(os.path.join(out, "preprocessor_config.json"), {
        "image_processor_type": "BitImageProcessor", "do_resize": True, "size": {"shortest_edge": 36}, "resample": 3,
        "do_center_crop": True, "crop_size": {"height": 32, "width": 32}, "do_rescale": True, "rescale_factor": 1 / 255,
        "do_normalize": True, "image_mean": mean, "image_std": std, "do_convert_rgb": True})
    sess = ort.InferenceSession(made["fp32"], providers=["CPUExecutionProvider"])
    refs = []
    for rgb in ((200, 100, 50), (10, 220, 130)):       # flat colour: independent of resizing
        px = np.empty((1, 3, 32, 32), np.float32)
        for c, v in enumerate(rgb):
            px[0, c] = (v / 255 - mean[c]) / std[c]
        y = sess.run(None, {"pixel_values": px})[0][0]
        refs.append({"rgb": rgb, "cls": [float(v) for v in l2(y[0])], "mean": [float(v) for v in l2(y.mean(0))],
                     "yama_mean": [float(v) for v in l2(y[1:].mean(0))]})
    # raw tensor reference (direct input to the same graph as with 'calistir')
    rng = np.random.default_rng(3)
    px = rng.standard_normal((2, 3, 32, 32)).astype(np.float32)
    y = sess.run(None, {"pixel_values": px})[0]
    wj(os.path.join(out, "expected.json"), {"boyut": 32, "duz": refs, "ham": {
        "girdi": [float(v) for v in px.ravel()], "boyut": list(px.shape),
        "cikti_bas": [float(v) for v in y.ravel()[:16]], "cikti_boyut": list(y.shape), "toplam": float(y.sum())}})


def safetensors(path, tensors, meta=None):
    """Hand-written safetensors: 8-byte LE header length + JSON + raw data."""
    code = {np.dtype("float32"): "F32", np.dtype("float16"): "F16", np.dtype("int8"): "I8", np.dtype("float64"): "F64",
            np.dtype("int64"): "I64"}
    head, blob, off = {}, b"", 0
    if meta:
        head["__metadata__"] = meta
    for name, a in tensors.items():
        raw = np.ascontiguousarray(a).tobytes()
        head[name] = {"dtype": code[a.dtype], "shape": list(a.shape), "data_offsets": [off, off + len(raw)]}
        blob += raw
        off += len(raw)
    hj = json.dumps(head, separators=(",", ":")).encode()
    hj += b" " * ((8 - len(hj) % 8) % 8)
    with open(path, "wb") as f:
        f.write(struct.pack("<Q", len(hj)) + hj + blob)


def make_static(out, dim=48, big_rows=0):
    """model2vec format: tokenizer.json + model.safetensors('embeddings') + config.json{normalize}."""
    os.makedirs(out, exist_ok=True)
    tok = S.bert_tokenizer(out)
    V = tok.get_vocab_size()
    rng = np.random.default_rng(11)
    E = (rng.standard_normal((V, dim)) * 0.3).astype(np.float32)
    E8 = np.clip(np.round(E / (np.abs(E).max() / 127)), -127, 127).astype(np.int8)
    W = rng.uniform(0.2, 1.5, V).astype(np.float32)                      # model2vec >=0.6 'weights' (per-token weight)
    safetensors(os.path.join(out, "model.safetensors"), {"embeddings": E}, {"format": "pt"})
    safetensors(os.path.join(out, "model_int8.safetensors"), {"embeddings": E8})
    safetensors(os.path.join(out, "model_f16w.safetensors"), {"embeddings": E.astype(np.float16), "weights": W.astype(np.float64)})
    E.tofile(os.path.join(out, "embeddings_f32.bin"))
    E8.tofile(os.path.join(out, "embeddings_i8.bin"))
    wj(os.path.join(out, "config.json"), {"model_type": "model2vec", "architectures": ["StaticModel"], "hidden_dim": dim,
                                          "normalize": True, "tokenizer_name": "deneme"})
    unk = tok.token_to_id("[UNK]")
    refs = []
    for t in METINLER + ["", "§§§"]:
        ids = [i for i in tok.encode(t, add_special_tokens=False).ids if i != unk]

        def emb(M, w=None):
            if not ids:
                return [0.0] * dim
            rows = M[ids].astype(np.float32)
            if w is not None:
                rows = rows * w[ids][:, None]
            return [float(v) for v in l2(rows.mean(0))]
        refs.append({"metin": t, "ids": ids, "f32": emb(E), "i8": emb(E8), "f16w": emb(E.astype(np.float16), W),
                     "ilk3": [float(v) for v in l2(E[ids[:3]].mean(0))] if ids else [0.0] * dim})
    wj(os.path.join(out, "expected.json"), {"boyut": dim, "satir": V, "ornekler": refs})


def make_raw(out):
    import onnxruntime as ort
    import onnx
    os.makedirs(out, exist_ok=True)
    p = os.path.join(out, "siniflayici.onnx")
    onnx.save(build_raw(), p)
    x = np.array([[0.1, -0.4, 2.0, 0.3], [1.5, 0.2, -0.7, 0.9], [0.0, 0.0, 0.0, 0.0]], np.float32)
    k = np.array([10, 20, 30], np.int64)
    o = ort.InferenceSession(p, providers=["CPUExecutionProvider"]).run(None, {"x": x, "kaydir": k})
    wj(os.path.join(out, "expected.json"), {"x": [float(v) for v in x.ravel()], "kaydir": [int(v) for v in k],
                                           "olasilik": [float(v) for v in o[0].ravel()], "sinif": [int(v) for v in o[1]]})


def report(root):
    for d, _, files in sorted(os.walk(root)):
        for f in sorted(files):
            p = os.path.join(d, f)
            print(f"  {os.path.relpath(p, root):52s} {os.path.getsize(p):>12,d}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--bench", action="store_true")
    ap.add_argument("--only-bench", action="store_true")
    a = ap.parse_args()
    veri = aciklamalar()
    os.makedirs(os.path.join(HERE, "veri"), exist_ok=True)
    with open(os.path.join(HERE, "veri", "aciklamalar.json"), "w", encoding="utf-8") as f:
        json.dump(veri, f, ensure_ascii=False)
    if not a.only_bench:
        root = os.path.join(HERE, "models")
        shutil.rmtree(root, ignore_errors=True)
        make_encoder(os.path.join(root, "enc-tiny"), S.bert_tokenizer, 64, 2, 4, 128, True, "bert",
                     {"sorgu": "", "belge": ""})
        make_encoder(os.path.join(root, "e5-tiny"), lambda o: unigram_tokenizer(o, S.CORPUS + veri[:300]), 64, 2, 4, 128, False,
                     "xlm-roberta", {"sorgu": "query: ", "belge": "passage: "}, seed=4)
        make_vit(os.path.join(root, "img-tiny"))
        make_static(os.path.join(root, "statik-tiny"))
        make_raw(os.path.join(root, "ham-tiny"))
        report(root)
    if a.bench or a.only_bench:
        root = os.path.join(HERE, "bench-models")
        shutil.rmtree(root, ignore_errors=True)
        # all-MiniLM-L6-v2 shape: 6 layers, 384 hidden, 12 heads, ff 1536, 30522 vocabulary rows
        tok = make_encoder(os.path.join(root, "enc-minilm"), lambda o: wordpiece_trained(o, veri + S.CORPUS, 4000),
                           384, 6, 12, 1536, True, "bert", {"sorgu": "", "belge": ""}, variants=("fp32", "q8"),
                           vocab_rows=30522, refs=False)
        os.remove(os.path.join(root, "enc-minilm", "onnx", "model.onnx"))
        n = [len(e.ids) for e in tok.encode_batch(veri)]
        wj(os.path.join(root, "enc-minilm", "simge_istatistik.json"),
           {"n": len(n), "ort": float(np.mean(n)), "enaz": int(min(n)), "encok": int(max(n)), "p50": float(np.percentile(n, 50)),
            "p95": float(np.percentile(n, 95))})
        # multilingual-e5-small shape: 12 layers, 384 hidden, 250037 vocabulary rows (for the RAM measurement)
        make_encoder(os.path.join(root, "enc-e5small"), lambda o: unigram_tokenizer(o, veri + S.CORPUS, 4000),
                     384, 12, 12, 1536, False, "xlm-roberta", {"sorgu": "query: ", "belge": "passage: "},
                     variants=("fp32", "q8"), vocab_rows=250037, refs=False, seed=4)
        os.remove(os.path.join(root, "enc-e5small", "onnx", "model.onnx"))
        report(root)
