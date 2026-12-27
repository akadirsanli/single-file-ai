// Prints olc.mjs --cikti files as a short table: node test/ozet.mjs x.json ...   (CER% / Turkish letter error% / avg ms)
import fs from 'node:fs';
for (const f of process.argv.slice(2)) {
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  console.log('## ' + f + '  (' + j.tarih + ', external requests ' + j.disIstek.length + ')');
  for (const s of j.sonuc) {
    const g = (k) => s[k] ? `${(s[k].cer * 100).toFixed(2)}/${(s[k].tr * 100).toFixed(1)}/${s[k].ms}` : '-';
    console.log(s.ad.padEnd(46), 'screen', g('ekran'), '| mixed bg', g('karisik'), '| eng+mixed lang', g('yabanci'), '| scan', g('tarama'), '| full screen', g('tamekran'), '| all (excl. full screen)', g('hepsi'));
  }
}
