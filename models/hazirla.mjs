#!/usr/bin/env node
/* Collects the development (dev) model assets under models/dev/ and writes models/manifest.dev.json.
 * Deterministic; never touches the network. Both outputs are generated files (gitignored).
 *   node models/hazirla.mjs
 * Sources (everything lives inside this repository):
 *   llm      : models/dev-src/tiny-tr.gguf — a 1.4 MB character-level toy model, committed to the repo
 *   embed    : the demo models of engines/enc (dist/assets.json → "deneme"); if the engine has not been built yet,
 *              the same committed files are read straight from engines/enc/test/models/ (e5-tiny)
 *   imgEmbed : same rule (img-tiny)
 *   ocr      : the real tesseract tur/eng data in engines/ocr/dist (present once the ocr engine has been built)
 * The demo encoders have random weights and can be regenerated with engines/enc/test/gen_models.py.
 * Swapping in real models only means writing another manifest (see models/README.md); no code depends on a model name. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const KOK = path.resolve(BURASI, '..');           // repository root (the kernel root)
const DEV = path.join(BURASI, 'dev');
const varMi = (p) => fs.existsSync(p);
const kopyala = (kaynak, ad) => { const h = path.join(DEV, ad); fs.mkdirSync(path.dirname(h), { recursive: true }); fs.copyFileSync(kaynak, h); return 'dev/' + ad; };
const SURUM = /YZ_SURUM\s*=\s*'([^']+)'/.exec(fs.readFileSync(path.join(KOK, 'core', 'version.js'), 'utf8'))[1];

fs.rmSync(DEV, { recursive: true, force: true });
const roller = {}, kaynaklar = {}, notlar = [];

/* llm */
const gguf = path.join(BURASI, 'dev-src', 'tiny-tr.gguf');
if (varMi(gguf)) {
  kaynaklar['m/tiny-tr/model.gguf'] = kopyala(gguf, 'm/tiny-tr/model.gguf');
  roller.llm = { id: 'tiny-tr', dosya: 'm/tiny-tr/model.gguf', mmproj: null, n_ctx: 128, sablon: 'gguf', lora: null };
  notlar.push('llm: tiny-tr.gguf — character-level toy model (synthetic transaction line → JSON); it has NO general chat ability.');
} else notlar.push('llm: models/dev-src/tiny-tr.gguf not found; role not written.');

/* embed / imgEmbed */
const encDist = path.join(KOK, 'engines', 'enc', 'dist');
const encTest = path.join(KOK, 'engines', 'enc', 'test', 'models');
let encDeneme = null;
try { encDeneme = JSON.parse(fs.readFileSync(path.join(encDist, 'assets.json'), 'utf8')).deneme; } catch {}
if (encDeneme && encDeneme.roller && Object.values(encDeneme.dosyalar || {}).every((d) => varMi(path.resolve(encDist, d.dosya)))) {
  for (const [ad, d] of Object.entries(encDeneme.dosyalar)) kaynaklar[ad] = kopyala(path.resolve(encDist, d.dosya), ad);
  Object.assign(roller, JSON.parse(JSON.stringify(encDeneme.roller)));
  notlar.push('embed/imgEmbed: engines/enc demo models (random weights; NO semantic quality, they only exercise the code path).');
} else {
  // engines/enc not built yet: use the committed demo models directly (same files, same role definitions as the engine build writes)
  const al = (model, dosyalar) => dosyalar.map((f) => { const ad = `m/${model}/${f}`; kaynaklar[ad] = kopyala(path.join(encTest, model, f), ad); return ad; });
  const hepsiVar = (model, dosyalar) => dosyalar.every((f) => varMi(path.join(encTest, model, f)));
  const metin = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx'];
  const gorsel = ['config.json', 'preprocessor_config.json', 'onnx/model_quantized.onnx'];
  if (hepsiVar('e5-tiny', metin)) roller.embed = { id: 'e5-tiny', tur: 'onnx', dosyalar: al('e5-tiny', metin), boyut: 64, onek: { sorgu: 'query: ', belge: 'passage: ' }, havuzlama: 'mean' };
  if (hepsiVar('img-tiny', gorsel)) roller.imgEmbed = { id: 'img-tiny', tur: 'onnx', dosyalar: al('img-tiny', gorsel), boyut: 32, havuzlama: 'cls' };
  notlar.push(roller.embed || roller.imgEmbed
    ? 'embed/imgEmbed: demo models from engines/enc/test/models (random weights; NO semantic quality). engines/enc/dist/assets.json was not found: build the engine before building the kernel.'
    : 'embed/imgEmbed: no demo models found (engines/enc/test/models is empty; regenerate with engines/enc/test/gen_models.py); roles not written.');
}

/* ocr */
const ocrDist = path.join(KOK, 'engines', 'ocr', 'dist');
const diller = ['tur', 'eng'].filter((d) => varMi(path.join(ocrDist, d + '.traineddata.gz')));
if (diller.length) {
  roller.ocr = { diller, dosyalar: diller.map((d) => { const ad = `m/tess/${d}.traineddata.gz`; kaynaklar[ad] = kopyala(path.join(ocrDist, `${d}.traineddata.gz`), ad); return ad; }) };
  notlar.push('ocr: real tesseract data (@tesseract.js-data 4.0.0 best_int) ' + diller.join('+') + ', from engines/ocr/dist.');
} else notlar.push('ocr: no traineddata in engines/ocr/dist; role not written (build the ocr engine, then run this script again).');

const sirali = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const manifest = { surum: SURUM, aciklama: 'DEVELOPMENT manifest — generated by models/hazirla.mjs. ' + notlar.join(' '), roller: sirali(roller), kaynaklar: sirali(kaynaklar) };
fs.writeFileSync(path.join(BURASI, 'manifest.dev.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('manifest.dev.json: roles = ' + Object.keys(manifest.roller).join(', ') + '; ' + Object.keys(kaynaklar).length + ' files');
notlar.forEach((n) => console.log('  ' + n));
