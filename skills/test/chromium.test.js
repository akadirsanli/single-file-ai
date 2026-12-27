// Chromium (Playwright) test: file://, network off (every http/https/ws request is aborted), verifies zero external requests.
// Pages: (1) test/test.html (relative <script src>), (2) embedded into a single file + strict CSP (no eval, wasm allowed),
//        (3) embedded into a single file + CSP (no eval, no wasm either → pure JS fallback).
// node test/chromium.test.js [--hizli]
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');
const { chromium } = require('playwright');
const D = path.join(__dirname, '..'), CIKTI = path.join(__dirname, 'out');
const hizli = process.argv.includes('--hizli');

function gomuluSayfa(csp, wasmBeklenen) {
  let html = fs.readFileSync(path.join(__dirname, 'test.html'), 'utf8');
  const ic = (f) => '<script>\n' + fs.readFileSync(path.join(D, f), 'utf8') + '\n</script>';
  html = html.replace('<script src="../skills.js"></script>', () => ic('skills.js')).replace('<script src="../mock.js"></script>', () => ic('mock.js'))
    .replace('<script src="suite.js"></script>', () => ic('test/suite.js')).replace('<script src="tarayici.js"></script>', () => ic('test/tarayici.js'));
  html = html.replace('<meta charset="utf-8">', () => '<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="' + csp + '">');
  html = html.replace('<html lang="en">', '<html lang="en" data-wasm-beklenen="' + wasmBeklenen + '">');
  if (/<script src=/.test(html)) throw new Error('inlining incomplete');
  return html;
}

(async () => {
  fs.mkdirSync(CIKTI, { recursive: true });
  const sayfalar = [
    { ad: 'test.html (relative scripts, no CSP)', dosya: path.join(__dirname, 'test.html'), sorgu: hizli ? '?hizli' : '' },
    { ad: 'single file + CSP (no eval, wasm-unsafe-eval allowed)', sorgu: '?hizli', dosya: path.join(CIKTI, 'tek-dosya-csp.html'),
      html: gomuluSayfa("default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src 'none'; worker-src blob:; img-src blob: data:", 'true') },
    { ad: 'single file + CSP (no eval, no wasm → pure JS)', sorgu: '?hizli', dosya: path.join(CIKTI, 'tek-dosya-csp-wasmsiz.html'),
      html: gomuluSayfa("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src blob: data:", 'false') }
  ];
  const tarayici = await chromium.launch();
  let kalanToplam = 0;
  const ozet = [];
  for (const s of sayfalar) {
    if (s.html) fs.writeFileSync(s.dosya, s.html);
    const baglam = await tarayici.newContext();
    const sayfa = await baglam.newPage();
    const istekler = [], disIstek = [], konsol = [], hatalar = [];
    await baglam.route('**/*', (rota) => {
      const u = rota.request().url();
      if (u.startsWith('file:')) return rota.continue();
      disIstek.push(u); return rota.abort();
    });
    sayfa.on('request', (r) => istekler.push(r.url()));
    sayfa.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') konsol.push(m.type() + ': ' + m.text()); });
    sayfa.on('pageerror', (e) => hatalar.push(String(e)));
    const t0 = Date.now();
    await sayfa.goto(pathToFileURL(s.dosya).href + s.sorgu);
    await sayfa.waitForFunction(() => document.documentElement.dataset.durum === 'bitti', null, { timeout: 600000 });
    const rapor = JSON.parse(await sayfa.evaluate(() => document.getElementById('rapor').textContent));
    const surum = tarayici.version();
    console.log(`\n== ${s.ad} — Chromium ${surum}, ${rapor.ortam.protokol} ==`);
    for (const t of rapor.testler) console.log('  ' + (t.ok ? '✓ ' : '✗ ') + t.ad + (t.ms != null ? ' (' + t.ms + ' ms)' : '') + (t.not ? '\n      ↳ ' + t.not : '') + (t.ok ? '' : '\n      ' + t.hata.split('\n').slice(0, 3).join('\n      ')));
    const disSayisi = disIstek.length, fileDisi = istekler.filter((u) => !u.startsWith('file:'));
    const beklenmeyenKonsol = konsol.filter((k) => !/Content Security Policy|unsafe-eval|wasm/i.test(k));
    const sorun = rapor.kalan + hatalar.length + fileDisi.length + disSayisi + beklenmeyenKonsol.length;
    kalanToplam += sorun;
    const satir = `${rapor.gecen} passed, ${rapor.kalan} failed, ${rapor.atlanan} skipped — ${Date.now() - t0} ms; requests: ${istekler.length} (all file://), external requests: ${fileDisi.length + disSayisi}; page errors: ${hatalar.length}; Function: ${rapor.ortam.fnYok ? 'no' : 'yes'}, WASM: ${rapor.ortam.wasm ? 'yes' : 'no'}`;
    console.log('  → ' + satir);
    if (hatalar.length) console.log('  page errors:', hatalar);
    if (beklenmeyenKonsol.length) console.log('  console:', beklenmeyenKonsol.slice(0, 5));
    if (konsol.length) console.log('  (CSP-related console messages: ' + (konsol.length - beklenmeyenKonsol.length) + ')');
    ozet.push({ sayfa: s.ad, ...rapor, testler: undefined, istek: istekler.length, disIstek: fileDisi.length + disSayisi, sayfaHatasi: hatalar.length, duvarMs: Date.now() - t0 });
    if (s === sayfalar[0]) await sayfa.screenshot({ path: path.join(CIKTI, 'test.png'), fullPage: false });
    await baglam.close();
  }
  await tarayici.close();
  fs.writeFileSync(path.join(CIKTI, 'chromium-sonuc.json'), JSON.stringify(ozet, null, 1));
  console.log('\n' + (kalanToplam ? 'FAILED: ' + kalanToplam + ' problem(s)' : 'All passed.'));
  process.exit(kalanToplam ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
