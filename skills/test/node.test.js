// node test/node.test.js [--hizli] [filter]      (--hizli = fast: skip the long scale tests)
const path = require('path');
const S = require(path.join(__dirname, '..', 'skills.js'));
const sahteMotor = require(path.join(__dirname, '..', 'mock.js'));
const testleriKur = require('./suite.js');
(async () => {
  const hizli = process.argv.includes('--hizli'), suzgec = process.argv.slice(2).filter((x) => !x.startsWith('--'))[0];
  const testler = testleriKur(S, sahteMotor, { tarayici: false });
  let gecen = 0, kalan = 0, atlanan = 0;
  const t0 = Date.now();
  for (const t of testler) {
    if ((hizli && t.yavas) || (suzgec && !t.ad.includes(suzgec))) { atlanan++; continue; }
    const tb = Date.now();
    try { const not = await t.fn(); gecen++; console.log('  ✓ ' + t.ad + ' (' + (Date.now() - tb) + ' ms)' + (typeof not === 'string' ? '\n      ↳ ' + not : '')); }
    catch (e) { kalan++; console.log('  ✗ ' + t.ad + '\n      ' + (e && e.stack || e).split('\n').slice(0, 4).join('\n      ')); }
  }
  console.log(`\nnode ${process.version}: ${gecen} passed, ${kalan} failed, ${atlanan} skipped — ${Date.now() - t0} ms`);
  process.exit(kalan ? 1 : 0);
})();
