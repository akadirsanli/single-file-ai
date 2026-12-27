// Static check of the interface-language table (src/15-dil.js): every string marked with L / N / Lb / NB in src/ has an English entry,
// every English entry is used, and the {n} placeholders of a pair match. Run: node test/i18n-check.js
const fs = require('fs'), path = require('path');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src');
const dil = fs.readFileSync(path.join(SRC, '15-dil.js'), 'utf8');
const EN = new Function('return ' + /\/\*EN-BAS\*\/([\s\S]*?)\/\*EN-SON\*\//.exec(dil)[1])();
const used = new Set(); let bad = 0;
const lit = "'((?:[^'\\\\\\n]|\\\\.)*)'";
for (const f of fs.readdirSync(SRC).filter((x) => /^\d+.*\.js$/.test(x))) {
  let s = fs.readFileSync(path.join(SRC, f), 'utf8');
  if (f === '15-dil.js') s = s.replace(/\/\*EN-BAS\*\/[\s\S]*?\/\*EN-SON\*\//, '{}');
  let m; const r1 = new RegExp('\\b(?:L|N)\\(' + lit, 'g'), r2 = new RegExp('\\b(?:Lb|NB)\\(' + lit + ', ' + lit, 'g');
  while ((m = r1.exec(s))) { const k = new Function("return '" + m[1] + "'")(); if (k in EN) used.add(k); else { bad++; console.log(f + ': no English entry for ' + JSON.stringify(k)); } }
  while ((m = r2.exec(s))) { const k = new Function("return '" + m[1] + "|" + m[2] + "'")(); if (k in EN) used.add(k); else { bad++; console.log(f + ': no English entry for ' + JSON.stringify(k)); } }
}
for (const k of Object.keys(EN)) if (!used.has(k)) { bad++; console.log('unused English entry: ' + JSON.stringify(k)); }
// placeholders must match
for (const k of Object.keys(EN)) { const a = (k.match(/\{\d/g) || []).sort().filter((x, i, l) => l.indexOf(x) === i).join(), b = (EN[k].match(/\{\d/g) || []).sort().filter((x, i, l) => l.indexOf(x) === i).join(); if (a !== b) { bad++; console.log('placeholder mismatch: ' + JSON.stringify(k)); } }
console.log(bad ? 'i18n-check: FAIL (' + bad + ' problems)' : 'i18n-check: ok, ' + Object.keys(EN).length + ' entries');
process.exit(bad ? 1 : 0);
