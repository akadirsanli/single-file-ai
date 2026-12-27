#!/usr/bin/env node
// Fine-tuning data preparation: turns corrected extraction / classification examples into chat-format JSONL, building every
// prompt with the kernel's own run-time prompt builder (engines/llm/client.js → cikarIstemi), so that the training prompt is
// exactly the prompt YZ.cikar sends. See docs/FINE-TUNING.md, section 1.
//
// Usage:  node prepare-data.mjs --gorev=task.json --ornek=examples.json|.jsonl|.csv [--cikti=train.jsonl] [--dogrulama=0.1] [--tohum=7]
//   --gorev      task file: { "sema": {JSON Schema}, "talimat": "…" }   (the SAME schema and instruction you pass to YZ.cikar)
//   --ornek      examples: [{ "metin": "…", "cikti": {…} }], or JSONL (one such object per line), or CSV (first column = the text,
//                the other column headers = the schema's field names; an empty cell → null). The CSV exported from the Pipeline
//                tab can be used directly after the wrong rows have been corrected by hand.
//   --cikti      output file (default train.jsonl); the validation part is written next to it as <name>.validation.jsonl
//   --dogrulama  share of the examples held out for validation (default 0.1)
//   --tohum      seed of the deterministic shuffle (default 7)
// Output lines: {"messages":[{"role":"system",…},{"role":"user",…},{"role":"assistant","content":"{…}"}]}
// (Option names are Turkish like everywhere in this repository: gorev = task, ornek = example, cikti = output,
//  dogrulama = validation, tohum = seed, sema = schema, talimat = instruction, metin = text.)
import fs from 'node:fs';
import { cikarIstemi } from '../../../engines/llm/client.js';

const arg = Object.fromEntries(process.argv.slice(2).map((a) => { const m = /^--([^=]+)=(.*)$/.exec(a); return m ? [m[1], m[2]] : [a.replace(/^--/, ''), '1']; }));
if (!arg.gorev || !arg.ornek) { console.error('usage: node prepare-data.mjs --gorev=task.json --ornek=examples.json|.jsonl|.csv [--cikti=train.jsonl] [--dogrulama=0.1] [--tohum=7]'); process.exit(2); }
const gorev = JSON.parse(fs.readFileSync(arg.gorev, 'utf8'));
const alanlar = Object.keys((gorev.sema && gorev.sema.properties) || {});
if (!alanlar.length) { console.error('the task file has no sema.properties'); process.exit(2); }

function csvOku(s) {   // close to RFC 4180; the separator (; or ,) is detected from the first line
  const ilk = s.split('\n')[0];
  const ayirici = (ilk.match(/;/g) || []).length > (ilk.match(/,/g) || []).length ? ';' : ',';
  const satirlar = []; let hucre = '', satir = [], tirnak = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (tirnak) { if (c === '"' && s[i + 1] === '"') { hucre += '"'; i++; } else if (c === '"') tirnak = false; else hucre += c; }
    else if (c === '"') tirnak = true;
    else if (c === ayirici) { satir.push(hucre); hucre = ''; }
    else if (c === '\n') { satir.push(hucre); satirlar.push(satir); satir = []; hucre = ''; }
    else if (c !== '\r') hucre += c;
  }
  if (hucre || satir.length) { satir.push(hucre); satirlar.push(satir); }
  const bas = satirlar.shift().map((h) => h.replace(/^\uFEFF/, '').trim());
  return satirlar.filter((r) => r.some((h) => h.trim())).map((r) => {
    const cikti = {};
    for (const a of alanlar) { const j = bas.indexOf(a); const d = j >= 0 ? (r[j] || '').replace(/^'/, '').trim() : ''; cikti[a] = d === '' || d === 'null' ? null : d; }
    return { metin: r[0], cikti };
  });
}
const ham = fs.readFileSync(arg.ornek, 'utf8');
let ornekler = /\.csv$/i.test(arg.ornek) ? csvOku(ham)
  : /\.jsonl$/i.test(arg.ornek) ? ham.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
  : JSON.parse(ham);
if (!Array.isArray(ornekler)) ornekler = ornekler.ornekler || [];

// checks: a value outside a schema enum, a missing field, the same text with two different outputs, duplicate texts
const sorun = []; const gorulen = new Map(); const temiz = [];
for (const [i, o] of ornekler.entries()) {
  const metin = o.metin !== undefined ? o.metin : o.girdi;
  const cikti = o.cikti;
  if (typeof metin !== 'string' || !metin.trim() || !cikti || typeof cikti !== 'object') { sorun.push(`#${i + 1}: no text ("metin") or no output ("cikti")`); continue; }
  let iyi = true;
  for (const a of alanlar) {
    const t = gorev.sema.properties[a];
    if (!(a in cikti)) { sorun.push(`#${i + 1}: field "${a}" is missing`); iyi = false; }
    else if (t.enum && !t.enum.includes(cikti[a])) { sorun.push(`#${i + 1}: ${a}="${cikti[a]}" is not one of the schema's enum values`); iyi = false; }
  }
  // field order = schema order (the grammar-constrained generation emits the fields in this order too), no whitespace
  const sirali = JSON.stringify(Object.fromEntries(alanlar.map((a) => [a, cikti[a] === undefined ? null : cikti[a]])));
  if (gorulen.has(metin)) { if (gorulen.get(metin) !== sirali) sorun.push(`#${i + 1}: the same text has two different outputs: ${metin.slice(0, 60)}`); continue; }
  gorulen.set(metin, sirali);
  if (iyi) temiz.push({ metin, sirali });
}
// deterministic shuffle + split
let t = +(arg.tohum || 7); const rnd = () => ((t = (Math.imul(t, 1664525) + 1013904223) >>> 0) / 4294967296);
for (let i = temiz.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [temiz[i], temiz[j]] = [temiz[j], temiz[i]]; }
const nD = Math.floor(temiz.length * +(arg.dogrulama === undefined ? 0.1 : arg.dogrulama));
const ROL = { sistem: 'system', kullanici: 'user', asistan: 'assistant' };
const satir = (o) => JSON.stringify({ messages: [
  ...cikarIstemi(o.metin, gorev.sema, { talimat: gorev.talimat }).map((m) => ({ role: ROL[m.rol], content: m.icerik })),
  { role: 'assistant', content: o.sirali }] });
const cikti = arg.cikti || 'train.jsonl';
const dogrulamaDosya = cikti.replace(/\.jsonl$/, '') + '.validation.jsonl';
fs.writeFileSync(cikti, temiz.slice(nD).map(satir).join('\n') + '\n');
if (nD) fs.writeFileSync(dogrulamaDosya, temiz.slice(0, nD).map(satir).join('\n') + '\n');
console.log(`${ornekler.length} examples read → ${temiz.length - nD} training + ${nD} validation lines (${cikti}${nD ? ', ' + dogrulamaDosya : ''})`);
if (sorun.length) console.log(`${sorun.length} problem(s) (these rows were skipped or are warnings):\n  ` + sorun.slice(0, 30).join('\n  '));
