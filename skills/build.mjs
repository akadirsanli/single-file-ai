// skills.js generator: src/*.js + ornekler/*.json + the WASM kernel → a single file (dependency-free UMD).
//   node build.mjs          → skills.js
//   node build.mjs --wasm   → recompiles src/cekirdek.wat (devDependency: wabt) and writes src/cekirdek.b64
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url));
const oku = (f) => fs.readFileSync(path.join(D, f), 'utf8');

if (process.argv.includes('--wasm')) {
  const { default: wabtYap } = await import('wabt');
  const wabt = await wabtYap();
  const mod = wabt.parseWat('cekirdek.wat', oku('src/cekirdek.wat'), { simd: true });
  const ikili = Buffer.from(mod.toBinary({}).buffer);
  fs.writeFileSync(path.join(D, 'src/cekirdek.b64'), ikili.toString('base64'));
  console.log('wasm:', ikili.length, 'bytes');
}
const wasm = oku('src/cekirdek.b64').trim();
const ornekler = {};
for (const f of fs.readdirSync(path.join(D, 'ornekler')).filter((x) => x.endsWith('.json')).sort()) {
  ornekler[f.replace(/\.json$/, '')] = JSON.parse(oku('ornekler/' + f));
}
const parcalar = fs.readdirSync(path.join(D, 'src')).filter((x) => /^\d\d-.*\.js$/.test(x)).sort();
let govde = parcalar.map((p) => oku('src/' + p)).join('\n');
const cikti = `/*! YZ kernel — skills v1.0.0 — generated file, do not edit by hand: sources in src/, build with: node build.mjs */
(function (kok, fabrika) {
  var m = fabrika();
  if (typeof module === 'object' && module && module.exports) module.exports = m;
  else m.otomatikBagla(kok);
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
'use strict';
var WASM_B64 = '${wasm}';
var ORNEK_HATLAR = ${JSON.stringify(ornekler)};
${govde}
return DISA;
});
`;
if (/<\/script|<!--/i.test(cikti)) throw new Error('skills.js contains a string that cannot be inlined into HTML (script close tag / comment opener).');
fs.writeFileSync(path.join(D, 'skills.js'), cikti);
console.log('skills.js', (cikti.length / 1024).toFixed(1), 'KB,', parcalar.length, 'parts,', Object.keys(ornekler).length, 'example pipelines');
