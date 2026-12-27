// Stub kernel = stub-core.js + embedder.js (one classic script). Output: test/tmp/stub-kernel.js + trial assets + manifests.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url)), T = path.join(D, 'tmp'), V = path.join(T, 'varlik');
fs.rmSync(T, { recursive: true, force: true }); fs.mkdirSync(V, { recursive: true });
fs.writeFileSync(path.join(T, 'stub-kernel.js'), fs.readFileSync(path.join(D, 'stub-core.js'), 'utf8') + '\n' + fs.readFileSync(path.join(D, '../embedder.js'), 'utf8'));
fs.writeFileSync(path.join(T, 'stub.css'), '/* sahte çekirdek stili — ğüşiöç */\n:host{color:#123}\n');   // Turkish letters on purpose: checks that non-ASCII text survives
const yaz = (ad, buf) => { const p = path.join(V, ad); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, buf); };
// deterministic pseudo-random bytes (SHA-256 chain)
const rasgele = (n, tohum) => { const out = Buffer.alloc(n); let h = crypto.createHash('sha256').update(tohum).digest(); for (let o = 0; o < n; o += 32) { h = crypto.createHash('sha256').update(h).digest(); h.copy(out, o, 0, Math.min(32, n - o)); } return out; };
// the only real model file used here: the 1.4 MB toy GGUF that ships with the repository (read as data; only its header is parsed)
const gguf = path.join(D, '..', '..', 'models', 'dev-src', 'tiny-tr.gguf');
if (!fs.existsSync(gguf)) { console.error('missing toy model: ' + gguf); process.exit(1); }
yaz('rt/llm/worker.js', Buffer.from('/* stub llm worker */ onmessage=function(e){postMessage({id:e.data.id,ev:"bitti"})};\n'));
yaz('rt/llm/llama.wasm', rasgele(700001, 'wasm'));
yaz('rt/enc/worker.js', Buffer.from('/* stub enc worker */\n'));
yaz('rt/ocr/worker.js', Buffer.from('/* stub ocr worker */\n'));
yaz('m/tiny-tr/tiny-tr.gguf', fs.readFileSync(gguf));
yaz('m/e5-sahte/config.json', Buffer.from(JSON.stringify({ hidden_size: 384, model_type: 'bert' })));
yaz('m/e5-sahte/tokenizer.json', Buffer.from(JSON.stringify({ version: '1.0', model: { vocab: { 'ğ': 1, 'ş': 2 } } })));
yaz('m/e5-sahte/onnx/model_quantized.onnx', rasgele(2500003, 'onnx'));
yaz('m/tess/tur.traineddata.gz', zlib.gzipSync(rasgele(300000, 'tur')));
yaz('m/kullanilmayan/artik.bin', rasgele(1000, 'x'));   // "unused" asset: must stay out of full copies
fs.writeFileSync(path.join(T, 'manifest.json'), JSON.stringify({ surum: '1.0.0', roller: {
  llm: { id: 'tiny-tr', dosya: 'm/tiny-tr/tiny-tr.gguf', mmproj: null, n_ctx: 4096, sablon: 'gguf', lora: null },
  embed: { id: 'e5-sahte', tur: 'onnx', dosyalar: ['m/e5-sahte/config.json', 'm/e5-sahte/tokenizer.json', 'm/e5-sahte/onnx/model_quantized.onnx'], boyut: 384, onek: { sorgu: 'query: ', belge: 'passage: ' } },
  ocr: { diller: ['tur'], dosyalar: ['m/tess/tur.traineddata.gz'] } } }, null, 1));
fs.writeFileSync(path.join(T, 'manifest-bos.json'), JSON.stringify({ surum: '1.0.0', roller: {} }));
// user files for the "add a model from disk" test (a separate folder layout)
const K = path.join(T, 'kullanici'); fs.mkdirSync(path.join(K, 'benim-e5/onnx'), { recursive: true });
fs.copyFileSync(gguf, path.join(K, 'Tiny TR.gguf'));
fs.writeFileSync(path.join(K, 'tur.traineddata'), rasgele(120000, 'tur2'));
fs.writeFileSync(path.join(K, 'benim-e5/config.json'), JSON.stringify({ hidden_size: 384 }));
fs.writeFileSync(path.join(K, 'benim-e5/tokenizer.json'), '{"version":"1.0"}');
fs.writeFileSync(path.join(K, 'benim-e5/onnx/model_quantized.onnx'), rasgele(1200007, 'onnx2'));
fs.writeFileSync(path.join(K, 'degil.gguf'), 'this is not a gguf file');
console.log('stub ready:', path.relative(process.cwd(), T));
