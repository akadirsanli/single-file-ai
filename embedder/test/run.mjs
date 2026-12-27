// Embedder end-to-end test: CLI + Chromium (file://, network blocked) against a stub kernel and synthetic host pages.
//   node embedder/test/run.mjs
// Hosts: test/fixtures/hosts/{plain,strict,demo-tool_v1.0.0}.html (see make-fixtures.mjs there). Output: embedder/test/out/ (git-ignored).
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const D = path.dirname(fileURLToPath(import.meta.url)), KOK = path.join(D, '..'), T = path.join(D, 'tmp'), OUT = path.join(D, 'out');
const HOSTS = path.join(KOK, '..', 'test', 'fixtures', 'hosts');
const EV = { plain: path.join(HOSTS, 'plain.html'), strict: path.join(HOSTS, 'strict.html') };          // plain embedding (no add-on)
const EV_EKLENTI = path.join(HOSTS, 'demo-tool_v1.0.0.html'), KAYIT = path.join(HOSTS, 'demo-addon.js');   // add-on mechanism
const BEKLENEN_UYARI = { plain: [], strict: ['csp-var'] };   // strict.html carries its own (permissive enough) CSP → informational warning
const TARIH = '2026-12-22T00:00:00Z';
const sonuc = []; let kalan = 0;
function dene(ad, ok, ek) { sonuc.push({ ad, ok: !!ok, ek }); if (!ok) kalan++; console.log((ok ? 'PASS  ' : 'FAIL  ') + ad + (ek !== undefined ? '  — ' + (typeof ek === 'string' ? ek : JSON.stringify(ek)) : '')); }
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const shaB = (b) => crypto.createHash('sha256').update(b).digest('hex');
function cli(...a) { const r = execFileSync('node', [path.join(KOK, 'embed-cli.mjs'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return JSON.parse(r); }
function cliHata(...a) { try { execFileSync('node', [path.join(KOK, 'embed-cli.mjs'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return null; } catch (e) { return { kod: e.status, err: String(e.stderr) }; } }
/** Like cli(), but also returns what the CLI wrote to stderr (warnings). */
function cliUyari(...a) { const r = require('node:child_process').spawnSync('node', [path.join(KOK, 'embed-cli.mjs'), ...a], { encoding: 'utf8' }); return { rapor: JSON.parse(r.stdout), err: r.stderr, kod: r.status }; }
const esit = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sirali = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]])) : o);
const esitS = (a, b) => JSON.stringify(sirali(a)) === JSON.stringify(sirali(b));
// The kernel may add exactly one global (YZ) plus, in builds that have it, its English alias object (LocalAI).
const tekGlobal = (l) => l.includes('YZ') && l.every((g) => g === 'YZ' || g === 'LocalAI');
/** Is `asil` (original host bytes) equal to prefix + suffix of `g` (embedded output), split at byte offset k? */
const onEkSonEk = (asil, g, k) => asil.subarray(0, k).equals(g.subarray(0, k)) && asil.subarray(k).equals(g.subarray(g.length - (asil.length - k)));

execFileSync('node', [path.join(D, 'build-stub.mjs')]);
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const ORTAK = ['--cekirdek', path.join(T, 'stub-kernel.js'), '--css', path.join(T, 'stub.css'), '--tarih', TARIH, '--parca-mb', '1'];
const TAM = [...ORTAK, '--manifest', path.join(T, 'manifest.json'), '--varlik-dizini', path.join(T, 'varlik')];
const GZSIZ = ['--gz', '0'];

// ───────── 0. fixtures have the properties the tests rely on ─────────
{
  const p = fs.readFileSync(EV.plain), s = fs.readFileSync(EV.strict), sl = s.toString('latin1');
  dene('fixture plain.html: no BOM, LF only, lower-case closing body tag', p[0] !== 0xEF && !p.includes('\r\n') && p.includes('</body>'));
  dene('fixture strict.html: UTF-8 BOM, CRLF only, upper-case closing tags, "</body>" inside script strings before and after the real one',
    s[0] === 0xEF && s[1] === 0xBB && s[2] === 0xBF && !/[^\r]\n/.test(sl) && sl.split('</BODY>').length === 2 && sl.indexOf('</body>') < sl.indexOf('</BODY>') && sl.lastIndexOf('</body>') > sl.indexOf('</BODY>'));
}

// ───────── 1. CLI ─────────
const C = {};
C.bTam = cli('bagimsiz', ...TAM, '--mod', 'tam', '--cikti', path.join(OUT, 'YZ_stub_tam.html'));
C.bInce = cli('bagimsiz', ...ORTAK, '--manifest', path.join(T, 'manifest-bos.json'), '--mod', 'ince', '--cikti', path.join(OUT, 'YZ_stub_ince.html'));
dene('cli bagimsiz tam: 9 assets, the unused asset stays out', C.bTam.varliklar.length === 9 && !C.bTam.varliklar.some((v) => /kullanilmayan/.test(v.ad)), C.bTam.varliklar.map((v) => v.ad).join(' '));
for (const [ad, ev] of Object.entries(EV)) {
  const o = (s) => path.join(OUT, path.basename(ev).replace(/\.html$/, '') + s);
  const ince = cli('gom', '--ev', ev, ...TAM, '--mod', 'ince', '--cikti', o('_YZ_ince.html'));
  const tam = cli('gom', '--ev', ev, ...TAM, '--mod', 'tam', '--cikti', o('_YZ_tam.html'));
  const tamGzsiz = cli('gom', '--ev', ev, ...TAM, ...GZSIZ, '--mod', 'tam', '--cikti', path.join(T, ad + '_gzsiz.html'));
  C[ad] = { ince, tam, tamGzsiz, o };
  dene(ad + ': gzip is applied only to assets that compress, and makes the file smaller', tam.bayt < tamGzsiz.bayt, { gz: tam.bayt, gzsiz: tamGzsiz.bayt });
  dene(ad + ': cli gom ince/tam — only the expected warnings (' + (BEKLENEN_UYARI[ad].join(',') || 'none') + '), position = body', esit(ince.uyarilar.map((u) => u.kod), BEKLENEN_UYARI[ad]) && esit(tam.uyarilar.map((u) => u.kod), BEKLENEN_UYARI[ad]) && ince.konumTuru === 'body', { ince: ince.eklenenBayt, tam: tam.eklenenBayt });
  // byte identity: the host's head and tail are untouched
  const asil = fs.readFileSync(ev), g = fs.readFileSync(o('_YZ_tam.html')), k = ince.konum;
  dene(ad + ': host bytes unchanged (prefix + suffix); inserted right before the real closing body tag', onEkSonEk(asil, g, k) && /^<\/body>/i.test(asil.subarray(k, k + 7).toString('latin1')) && asil.subarray(k, k + 7).toString('latin1') === (ad === 'strict' ? '</BODY>' : '</body>'), k);
  // re-embedding: tam over ince → byte-identical to a direct tam embedding, a single marker pair
  const yine = cli('gom', '--ev', o('_YZ_ince.html'), ...TAM, '--mod', 'tam', '--cikti', path.join(T, ad + '_yeniden.html'));
  const metin = fs.readFileSync(path.join(T, ad + '_yeniden.html'), 'latin1');
  const yine2 = cli('gom', '--ev', o('_YZ_tam.html'), ...TAM, '--mod', 'tam', '--cikti', path.join(T, ad + '_yeniden2.html'));
  const yine3 = cli('gom', '--ev', o('_YZ_tam.html'), ...TAM, '--mod', 'ince', '--cikti', path.join(T, ad + '_yeniden3.html'));
  dene(ad + ': re-embedding replaces the previous one (one marker pair; ince→tam, tam→tam, tam→ince byte-identical to a direct embedding)', metin.split('<!' + '--YZ-CEKIRDEK:BASLA').length === 2 && metin.split('<!' + '--YZ-CEKIRDEK:BITIR').length === 2 && yine.onceki && yine.onceki.mod === 'ince' && yine.sha256 === tam.sha256 && yine2.sha256 === tam.sha256 && yine3.sha256 === ince.sha256,
    { onceki: yine.onceki && yine.onceki.etiket, boyutlar: [tam.bayt, yine.bayt, yine2.bayt, yine3.bayt] });
  for (const s of ['_YZ_ince.html', '_YZ_tam.html']) { const c = cli('cikar', '--ev', o(s), '--cikti', path.join(T, ad + '_sokuk.html')); dene(ad + ': cikar(' + s + ') has the same SHA-256 as the original file', c.degisti && c.sha256 === sha(ev), c.sha256.slice(0, 16)); }
}
dene('cli: --cikti == --ev is rejected', (cliHata('gom', '--ev', C.plain.o('_YZ_ince.html'), ...TAM, '--cikti', C.plain.o('_YZ_ince.html')) || {}).kod === 2);
dene('cli: missing asset error in tam mode', /Full embedding needs/.test((cliHata('gom', '--ev', EV.plain, ...ORTAK, '--manifest', path.join(T, 'manifest.json'), '--mod', 'tam', '--cikti', path.join(T, 'x.html')) || {}).err || ''));
const rolSuz = cli('gom', '--ev', EV.strict, ...TAM, '--mod', 'tam', '--roller', 'ocr', '--sohbet-dugmesi', '0', '--cikti', path.join(T, 'strict_ocr.html'));
dene('cli: --roller ocr → only the ocr assets', esit(rolSuz.varliklar.map((v) => v.ad), ['rt/ocr/worker.js', 'm/tess/tur.traineddata.gz']) && esit(rolSuz.roller, ['ocr']), rolSuz.varliklar.map((v) => v.ad).join(' '));

// ───────── 2. edge cases (node, embedder.js directly) ─────────
const G = require(path.join(KOK, 'embedder.js'));
const KAY = { kernelJs: fs.readFileSync(path.join(T, 'stub-kernel.js'), 'utf8'), css: '', manifest: { surum: '1.0.0', roller: {} }, varliklar: new Map() };
const gomMetin = async (host, o) => { const r = await G.gom(host, { kaynak: KAY, tarih: TARIH, ...o }); return { r, bayt: Buffer.from(await r.blob.arrayBuffer()) }; };
{
  let x = await gomMetin('<html><head><meta charset="utf-8"></head><body><p>a</p></html>');
  dene('edge: no closing body tag → inserted before the closing html tag', x.r.rapor.konumTuru === 'html' && x.bayt.toString('latin1').endsWith('\n</html>') && x.r.rapor.uyarilar.some((u) => u.kod === 'body-yok'));
  x = await gomMetin('<html><head><meta charset="utf-8"></head><body><p>a</p>');
  dene('edge: no closing tag at all → appended at the end of the file', x.r.rapor.konumTuru === 'son');
  const tuzak = '<html><head><meta charset="utf-8"></head><body><p>a</p>\n</body>\n</html>\n<script>var s="x</body>y";</scr' + 'ipt>';
  x = await gomMetin(tuzak);
  dene('edge: a closing body tag inside a script string is skipped', x.r.rapor.konumTuru === 'body' && x.r.rapor.konum === tuzak.indexOf('</body>'), x.r.rapor.konum);
  const tuzak2 = '<html><head><meta charset="utf-8"></head><body><script>var s="x</body></html>y";document.title=s.length;</scr' + 'ipt>';
  x = await gomMetin(tuzak2);
  dene('edge: if the only closing body tag is inside a script, the embedding goes to the end of the file', x.r.rapor.konumTuru === 'son', x.r.rapor.konumTuru);
  x = await gomMetin('<html><head><meta charset="utf-8"><script>window.YZ = {a:1};</scr' + 'ipt></head><body></body></html>');
  dene('edge: host defines window.YZ → warning', x.r.rapor.yzTanimli && x.r.rapor.uyarilar.some((u) => u.kod === 'yz-cakisma'), x.r.rapor.uyarilar.map((u) => u.mesaj).join(' | '));
  x = await gomMetin('<html><head><meta charset="utf-8"><script>var yz=1, XYZ=2; window.YZX=3; var s="QUJDYZ+gQE/w";</scr' + 'ipt></head><body></body></html>');
  dene('edge: yz / XYZ / YZX / base64 raise no false alarm', !x.r.rapor.yzTanimli);
  x = await gomMetin('<html><head><meta charset="utf-8"><script>if (window.YZ && window.YZ.sohbet) { window.YZ.sohbet("a"); } var v = window.YZ == null;</scr' + 'ipt></head><body></body></html>');
  dene('acceptance #12: no clash warning when the host merely USES the name window.YZ', !x.r.rapor.yzTanimli && !x.r.rapor.uyarilar.some((u) => u.kod === 'yz-cakisma'));
  x = await gomMetin('<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"></head><body></body></html>');
  dene('edge: strict CSP → warning', x.r.rapor.uyarilar.some((u) => u.kod === 'csp'));
  let hata = null; try { await G.gom(new Blob([new Uint8Array([0xFF, 0xFE, 60, 0, 104, 0])]), { kaynak: KAY }); } catch (e) { hata = e; }
  dene('edge: UTF-16 → error with code "kodlama"', hata && hata.kod === 'kodlama', hata && hata.message);
  hata = null; try { await G.gom('<html><body>' + G._ic.IM_BASLA + ' surum=1-->half</body></html>', { kaynak: KAY }); } catch (e) { hata = e; }
  dene('edge: an unfinished embedding (start marker without end marker) → error', hata && hata.kod === 'bozuk-gomme', hata && hata.message);
  // a closing body tag sitting on the 4 MiB window boundary + a huge host
  for (const kay of [-3, 0, 5]) {
    const dolgu = (4 << 20) * 2 + kay - 60, h = '<html><head><meta charset="utf-8"></head><body><!-- ' + 'x'.repeat(dolgu) + ' -->\n</body>\n</html>\n' + ' '.repeat(4 << 20);
    x = await gomMetin(h); const geri = await G.cikar(new Blob([x.bayt]));
    dene('edge: window boundary, shift ' + kay + ' → correct position, extract = original', x.r.rapor.konum === h.indexOf('</body>') && shaB(Buffer.from(await geri.blob.arrayBuffer())) === shaB(Buffer.from(h)), x.r.rapor.konum);
  }
  // windows-1254 host → ASCII-safe embedding
  const h1254 = Buffer.concat([Buffer.from('<html><head><meta charset="windows-1254"><title>'), Buffer.from([0xDE, 0xFE, 0xD0, 0xF0]), Buffer.from('</title></head><body><p id="p">'), Buffer.from([0xDD, 0xFD]), Buffer.from('</p>\n</body></html>')]);
  x = await gomMetin(new Blob([h1254]), { kaynak: { ...KAY, css: '/* ğ */' } });
  fs.writeFileSync(path.join(OUT, 'kenar_windows1254_YZ.html'), x.bayt);
  dene('edge: windows-1254 → warning + the embedding is pure ASCII', x.r.rapor.uyarilar.some((u) => u.kod === 'kodlama') && !x.bayt.subarray(x.r.rapor.konum, x.bayt.length - 15).some((b) => b > 127));
  dene('edge: closing tags / comment openers inside the kernel JS are escaped', (() => { const s = G._ic.jsGuvenli('a="</scr' + 'ipt>";b="<!' + '--";c="</SCR' + 'IPT>"'); return !/<\/script/i.test(s) && !s.includes('<!' + '--') && (0, eval)('var a,b,c;' + s + ';a+b+c') === '</scr' + 'ipt><!' + '--</SCR' + 'IPT>'; })());
  const g = await G._ic.ggufOku(new Blob([fs.readFileSync(path.join(T, 'varlik', 'm/tiny-tr/tiny-tr.gguf'))]));
  dene('GGUF metadata is read', g.gecerli && g.tur === 'llm' && !!g.mimari, g);
  // BOM / CRLF variants of the same small page: position, byte identity and extraction
  const kucuk = fs.readFileSync(EV.plain, 'utf8');
  for (const [ad, baytlar] of [['BOM + LF', Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(kucuk)])], ['CRLF, no BOM', Buffer.from(kucuk.replace(/\n/g, '\r\n'))], ['CR only', Buffer.from(kucuk.replace(/\n/g, '\r'))]]) {
    x = await gomMetin(new Blob([baytlar])); const geri = await G.cikar(new Blob([x.bayt]));
    dene('edge: ' + ad + ' → inserted before the closing body tag, host bytes unchanged, extract = original', x.r.rapor.konum === baytlar.indexOf('</body>') && onEkSonEk(baytlar, x.bayt, x.r.rapor.konum) && Buffer.from(await geri.blob.arrayBuffer()).equals(baytlar) && (ad.startsWith('BOM') ? x.r.rapor.bom === 'utf-8' : x.r.rapor.bom === null), { konum: x.r.rapor.konum, bom: x.r.rapor.bom });
  }
}

// ───────── 3. browser ─────────
const tarayici = await chromium.launch();
async function sayfaAc(dosya, { hazirla, yerel } = {}) {
  // locale tr-TR by default: the panel is located by its Turkish texts below (section 6 opens English pages)
  const bag = await tarayici.newContext({ acceptDownloads: true, locale: yerel || 'tr-TR' });
  const s = await bag.newPage(), hatalar = [], disIstek = [];
  s.on('pageerror', (e) => hatalar.push('pageerror: ' + e.message)); s.on('console', (m) => { if (m.type() === 'error') hatalar.push('console: ' + m.text()); });
  s.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) disIstek.push(r.url()); });
  await bag.route(/^(?!file:|blob:|data:)/, (r) => r.abort());
  await s.goto(pathToFileURL(path.join(T, 'bos.html')).href); const once = await s.evaluate(() => Object.getOwnPropertyNames(window));
  if (hazirla) await s.addInitScript(hazirla);
  await s.goto(pathToFileURL(dosya).href);
  return { s, bag, hatalar, disIstek, once, kapat: () => bag.close() };
}
fs.writeFileSync(path.join(T, 'bos.html'), '<!doctype html><title>empty</title>');

/** Observable behaviour of a fixture host (see make-fixtures.mjs): snapshot, document-level shortcuts, paste, DOM shape. */
async function hostYokla(x) {
  const { s } = x;
  await s.waitForFunction(() => window.DemoHost, null, { timeout: 60000 });
  return s.evaluate(async (once) => {
    const H = window.DemoHost; await H.ready;
    const r = { globals: Object.getOwnPropertyNames(window).filter((k) => !once.includes(k)).sort() };
    r.oz = await H.snapshot();
    r.acikDialog = Array.from(document.querySelectorAll('dialog[open]')).map((d) => d.id);
    // document-level shortcuts and paste still work: "?" opens help, "2" selects row 2, "j" moves down, a pasted image is counted
    for (const key of ['?', '2', 'j']) document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array([1, 2, 3])], 'image.png', { type: 'image/png' }));
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    r.kisayol = await H.snapshot(); r.tuslar = H.keys.join(' ');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true })); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true })); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true })); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }));
    H.keys.length = 0;
    r.gec = document.documentElement.getAttribute('data-late-script');
    r.bodyCocuk = Array.from(document.body.children).filter((e) => !e.getAttributeNames().some((a) => a.startsWith('data-yz')) && !e.hasAttribute('data-bp')).map((e) => e.tagName + '#' + e.id + (e.type ? '[' + e.type + ']' : '')).join(',');
    r.yerel = Object.keys(localStorage).sort();
    return r;
  }, x.once);
}
async function yzYokla(x) {
  const { s } = x;
  return s.evaluate(async () => {
    const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join('');
    const h = await Promise.race([YZ.hazir, new Promise((r) => setTimeout(() => r({ zamanAsimi: true }), 20000))]);
    const r = { hazir: h, gomme: YZ._test.gomme, surum: YZ.durum().surum, roller: Object.keys(YZ.durum().roller), dogrulama: YZ._test.dogrulama.length, dogruHepsi: YZ._test.dogrulama.every((d) => d.ok), hatalar: YZ._test.hatalar };
    r.varlik = {}; for (const [ad, b] of await YZ._cekirdek.varliklar()) r.varlik[ad] = await hx(b); r.gzParca = YZ._test.gzParca;
    r.kalanYuk = document.querySelectorAll('[data-bp]').length;
    r.yzDugum = Array.from(document.querySelectorAll('script')).filter((e) => e.getAttributeNames().some((a) => a.startsWith('data-yz'))).map((e) => e.getAttributeNames().find((a) => a.startsWith('data-yz')));
    r.stil = (document.querySelector('[data-yz-stil]') || {}).tagName; r.stilMetin = (document.querySelector('[data-yz-stil]') || {}).textContent;
    r.genelStil = Array.from(document.querySelectorAll('style')).some((e) => /sahte çekirdek stili/.test(e.textContent));
    const d = document.querySelector('[data-yz-dugme]'); r.dugme = !!d;
    if (d) {
      const b = d.shadowRoot.querySelector('button'); r.dugmeBaslik = b.title;
      let sizdi = 0; const dinle = () => sizdi++; document.addEventListener('keydown', dinle);
      b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, composed: true })); b.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, composed: true }));
      document.removeEventListener('keydown', dinle); r.klavyeSizdi = sizdi;
      b.click(); await new Promise((res) => setTimeout(res, 50)); r.sohbetAcildi = YZ._test.sohbetAcildi; r.sohbetPenceresi = !!document.querySelector('[data-yz-sohbet]');
      YZ.arayuz.kapat();
    }
    r.isci = await YZ._test.isciDene();
    r.ids = document.querySelectorAll('[data-yz-dugme] [id], [id^="yz"], [class^="yz"]').length;
    return r;
  });
}
const kaynakSha = {}; (function yuru(dz, on) { for (const e of fs.readdirSync(dz, { withFileTypes: true })) { const p = path.join(dz, e.name), a = on ? on + '/' + e.name : e.name; if (e.isDirectory()) yuru(p, a); else kaynakSha[a] = sha(p); } })(path.join(T, 'varlik'), '');
const beklenenTam = Object.fromEntries(C.bTam.varliklar.map((v) => [v.ad, kaynakSha[v.ad]]));
const farklar = (a, b) => Object.keys({ ...a, ...b }).filter((k) => !esit(a[k], b[k]));

const taban = {};
for (const ad of Object.keys(EV)) {
  let x = await sayfaAc(EV[ad]); taban[ad] = await hostYokla(x);
  const t = taban[ad];
  dene(ad + ': the original file opens without errors (baseline)' + (ad === 'strict' ? '; payload digest verified, IndexedDB round trip, modal dialog open, late script ran' : ''), x.hatalar.length === 0 && x.disIstek.length === 0 && esit(t.globals, ['DemoHost']) && t.oz.rows === 5 && t.oz.total === 62209.75 && t.kisayol.helpOpen === true && t.kisayol.sel === 3 && t.kisayol.pastes === 1 &&
    (ad !== 'strict' || (t.oz.payloadOk === true && t.oz.payloadLength === 262144 && t.oz.idb === 'merhaba dünya' && t.oz.welcomeShown === true && esit(t.acikDialog, ['welcome']) && t.gec === '36' && t.oz.charset === 'UTF-8')),
    { hatalar: x.hatalar, disIstek: x.disIstek, oz: t.oz, kisayol: [t.kisayol.helpOpen, t.kisayol.sel, t.kisayol.pastes], dialog: t.acikDialog, govde: t.bodyCocuk });
  await x.kapat();
  for (const kip of ['ince', 'tam']) {
    x = await sayfaAc(C[ad].o('_YZ_' + kip + '.html'));
    const y = await hostYokla(x), yz = await yzYokla(x);
    const f = farklar(taban[ad], y), ekGlobal = y.globals.filter((g) => !taban[ad].globals.includes(g));
    dene(`${ad}/${kip}: zero console errors, zero external requests`, x.hatalar.length === 0 && x.disIstek.length === 0, { hatalar: x.hatalar, disIstek: x.disIstek });
    dene(`${ad}/${kip}: host behaviour identical to the original (no difference apart from globals)`, esit(f, ['globals']), { farkliAlanlar: f });
    dene(`${ad}/${kip}: the only global added is YZ`, tekGlobal(ekGlobal) && taban[ad].globals.every((g) => y.globals.includes(g)), ekGlobal);
    dene(`${ad}/${kip}: kernel started, embedding settings read`, yz.hazir && !yz.hazir.zamanAsimi && yz.hatalar.length === 0 && yz.gomme && yz.gomme.mod === kip && yz.gomme.gomulu === true && yz.surum === '1.0.0' && esit(yz.roller, ['llm', 'embed', 'ocr']), { gomme: yz.gomme });
    dene(`${ad}/${kip}: assets ` + (kip === 'tam' ? 'have the same SHA-256 as the sources, payload nodes were removed' : 'were not embedded'), kip === 'tam' ? esitS(yz.varlik, beklenenTam) && yz.dogruHepsi && yz.dogrulama >= 9 && yz.kalanYuk === 0 && yz.gzParca >= 2 : Object.keys(yz.varlik).length === 0 && yz.dogrulama === 0, { n: Object.keys(yz.varlik).length, parcalar: yz.dogrulama, gzParca: yz.gzParca });
    dene(`${ad}/${kip}: style sits in an inert node (no global style), non-ASCII text intact`, yz.stil === 'SCRIPT' && !yz.genelStil && /ğüşiöç/.test(yz.stilMetin));
    dene(`${ad}/${kip}: chat button present, a click calls sohbetAc, keyboard events do not leak to the host`, yz.dugme && yz.sohbetAcildi === 1 && yz.sohbetPenceresi && yz.klavyeSizdi === 0 && /zekâ/.test(yz.dugmeBaslik), { sizdi: yz.klavyeSizdi, baslik: yz.dugmeBaslik });
    dene(`${ad}/${kip}: blob worker + fetch(blob:) + wasm work` + (ad === 'strict' ? ' under the host\'s own CSP' : ''), yz.isci && yz.isci.ok && yz.isci.toplam === 42, yz.isci);
    await x.kapat();
  }
}
// copy without a chat button + with role filtering
{ const x = await sayfaAc(path.join(T, 'strict_ocr.html')); await hostYokla(x); const yz = await yzYokla(x);
  dene('strict/ocr: sohbetDugmesi=0 → no button; only the ocr role', !yz.dugme && esit(yz.roller, ['ocr']) && Object.keys(yz.varlik).length === 2 && x.hatalar.length === 0, yz.roller); await x.kapat(); }
// windows-1254 host
{ const x = await sayfaAc(path.join(OUT, 'kenar_windows1254_YZ.html')); const r = await x.s.evaluate(async () => { await YZ.hazir; const b = document.querySelector('[data-yz-dugme]').shadowRoot.querySelector('button'); return { baslik: b.title, title: document.title, p: document.getElementById('p').textContent, cs: document.characterSet }; });
  dene('windows-1254 host: kernel text and host text are both correct', r.baslik === 'Yerel yapay zekâ sohbeti (çevrimdışı)' && r.title === 'ŞşĞğ' && r.p === 'İı' && x.hatalar.length === 0, r); await x.kapat(); }

// ───────── 4. gom() in the browser — through the panel and through the API ─────────
const seciciYok = () => { try { delete window.showSaveFilePicker; } catch (e) {} window.showSaveFilePicker = undefined; };
{
  const x = await sayfaAc(path.join(OUT, 'YZ_stub_tam.html'), { hazirla: seciciYok });
  const yz = await yzYokla(x);
  dene('standalone tam (built by the CLI): opens, worker/wasm work under the CSP, assets correct', x.hatalar.length === 0 && esitS(yz.varlik, beklenenTam) && yz.isci.ok && !yz.gomme && !yz.dugme && yz.stil === 'STYLE', { hatalar: x.hatalar, isci: yz.isci });
  const csp = await x.s.evaluate(async () => { let fetchHata = null; try { await fetch('https://example.com/'); } catch (e) { fetchHata = String(e); } return { meta: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]'), fetchHata }; });
  dene('standalone: CSP meta present, external fetch is blocked', csp.meta && !!csp.fetchHata, csp.fetchHata);
  x.hatalar.length = 0; // console error of the deliberate fetch attempt above
  await x.s.waitForFunction(() => window.YZ && YZ._test.panel); await x.s.evaluate(() => YZ._test.panel.hazir);
  const kok = x.s.locator('[data-yz-gomucu]');
  for (const ad of Object.keys(EV)) {
    // API: is the browser output byte-identical to the CLI output?
    await kok.locator('input[data-is="ev-dosya"]').setInputFiles(EV[ad]);
    const api = await x.s.evaluate(async (tarih) => {
      const f = YZ._test.panel.kok.querySelector('input[data-is="ev-dosya"]').files[0];
      const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join('');
      const out = {};
      for (const mod of ['ince', 'tam']) { const r = await YZ.gomucu.gom(f, { mod, tarih, parcaBoyu: 1 << 20, gz: false, kaydet: false }); out[mod] = { sha: await hx(r.blob), boyut: r.blob.size, uyari: r.rapor.uyarilar.map((u) => u.kod), ad: r.dosyaAdi, varlik: r.rapor.varliklar.length }; }
      const c = await YZ.gomucu.cikar(await (await YZ.gomucu.gom(f, { mod: 'tam', kaydet: false })).blob); out.sokuk = await hx(c.blob);
      return out;
    }, TARIH);
    dene(`${ad}: gom() output in the browser is byte-identical to the CLI output (ince + tam without gzip)`, api.ince.sha === C[ad].ince.sha256 && api.tam.sha === C[ad].tamGzsiz.sha256 && esit(api.ince.uyari, BEKLENEN_UYARI[ad]) && api.tam.ad === ad + '_YZ_tam.html', { ince: api.ince.boyut, tam: api.tam.boyut, ad: api.tam.ad });
    dene(`${ad}: cikar(gom(x)) = x in the browser`, api.sokuk === sha(EV[ad]));
    // panel: "Göm ve kaydet" (embed and save) → download
    await kok.locator('section[data-bolum="gom"] input[type=radio][value=tam]').check();
    const [ind] = await Promise.all([x.s.waitForEvent('download'), kok.locator('button[data-is="gom"]').click()]);
    const hedef = path.join(OUT, 'panel_' + ind.suggestedFilename()); await ind.saveAs(hedef);
    const durum = await kok.locator('section[data-bolum="gom"] .durum').textContent();
    dene(`${ad}: panel "Göm ve kaydet" → downloaded`, fs.statSync(hedef).size > fs.statSync(EV[ad]).size && /Gömüldü/.test(durum), { dosya: path.basename(hedef), boyut: fs.statSync(hedef).size, durum: durum.slice(0, 110) });
    const y = await sayfaAc(hedef); const yy = await hostYokla(y), yz2 = await yzYokla(y);
    dene(`${ad}: the copy downloaded from the panel opens without errors, behaves the same, assets correct`, y.hatalar.length === 0 && y.disIstek.length === 0 && esit(farklar(taban[ad], yy), ['globals']) && esitS(yz2.varlik, beklenenTam) && yz2.sohbetAcildi === 1, { hatalar: y.hatalar, fark: farklar(taban[ad], yy) });
    await y.kapat();
  }
  // panel: "Gömmeyi sök" (remove the embedding)
  await kok.locator('input[data-is="ev-dosya"]').setInputFiles(C.strict.o('_YZ_tam.html'));
  await x.s.waitForFunction(() => /mevcut gömme: sürüm 1.0.0/.test(YZ._test.panel.kok.querySelector('section[data-bolum="gom"] .durum').textContent));
  const [ind2] = await Promise.all([x.s.waitForEvent('download'), kok.locator('button[data-is="cikar"]').click()]);
  const sp = path.join(T, 'panel_sokuk.html'); await ind2.saveAs(sp);
  dene('panel "Gömmeyi sök" → the original strict.html (same SHA-256, BOM and CRLF intact)', sha(sp) === sha(EV.strict) && ind2.suggestedFilename() === 'strict.html', ind2.suggestedFilename());
  dene('standalone tam page: no console errors during the whole test', x.hatalar.length === 0, x.hatalar);
  await x.kapat();
}

// ───────── 5. modelYukle + kendiniKopyala ─────────
{
  const K = path.join(T, 'kullanici');
  const x = await sayfaAc(path.join(OUT, 'YZ_stub_ince.html'), { hazirla: seciciYok });
  await x.s.waitForFunction(() => window.YZ && YZ._test.panel); await x.s.evaluate(async () => { await YZ._cekirdek.depo.temizle(); await YZ._test.panel.yenile(); });
  const kok = x.s.locator('[data-yz-gomucu]');
  let r = await x.s.evaluate(async () => { try { await YZ.gomucu.kendiniKopyala({ mod: 'tam', kaydet: false, varliklar: ['m/yok/x.gguf'] }); return null; } catch (e) { return { kod: e.kod, m: e.message }; } });
  dene('kendiniKopyala tam: a clear error for a missing asset', r && r.kod === 'eksik-varlik', r && r.m);
  await kok.locator('input[data-is="model-dosya"]').setInputFiles([path.join(K, 'Tiny TR.gguf'), path.join(K, 'tur.traineddata'), path.join(K, 'degil.gguf')]);
  await x.s.waitForFunction(() => /depoya eklendi/.test(YZ._test.panel.kok.querySelector('section[data-bolum="model"] .durum').textContent), null, { timeout: 30000 });
  const d1 = await kok.locator('section[data-bolum="model"] .durum').textContent();
  await kok.locator('input[data-is="model-klasor"]').setInputFiles(path.join(K, 'benim-e5'));
  await x.s.waitForFunction(() => /Metin gömme modeli/.test(YZ._test.panel.kok.querySelector('section[data-bolum="model"] .durum').textContent), null, { timeout: 30000 });
  r = await x.s.evaluate(async () => ({ man: await YZ.gomucu.manifest(), depo: await YZ.gomucu.depoListe(), formlar: Array.from(YZ._test.panel.kok.querySelectorAll('fieldset[data-rol]')).map((f) => f.getAttribute('data-rol')), kutular: YZ._test.panel.kok.querySelectorAll('[data-rol-kutulari="kopya"] input').length }));
  dene('modelYukle (panel): GGUF + traineddata + ONNX folder are in the store, roles were suggested, the broken GGUF was skipped', esit(r.depo.map((d) => d.ad), ['m/benim-e5/config.json', 'm/benim-e5/onnx/model_quantized.onnx', 'm/benim-e5/tokenizer.json', 'm/tess/tur.traineddata', 'm/tiny-tr/Tiny_TR.gguf']) && /GGUF imzası yok/.test(d1), { depo: r.depo.map((d) => d.ad + ':' + d.boyut), durum: d1.slice(0, 200) });
  dene('modelYukle: manifest roles are correct', r.man.roller.llm && r.man.roller.llm.id === 'tiny-tr' && /\.gguf$/.test(r.man.roller.llm.dosya) && r.man.roller.llm.sablon === 'gguf' && r.man.roller.llm.n_ctx === 128 && r.man.roller.embed.tur === 'onnx' && r.man.roller.embed.boyut === 384 && r.man.roller.embed.dosyalar.length === 3 && esit(r.man.roller.ocr.diller, ['tur']) && esit(r.formlar.sort(), ['embed', 'llm', 'ocr']) && r.kutular === 3, r.man.roller);
  // role form: edit the embed prefixes + save; change n_ctx of the llm role
  await x.s.evaluate(() => { YZ._test.panel.kok.querySelector('details[data-is="gelismis"]').open = true; });
  await kok.locator('fieldset[data-rol="embed"] [data-alan="onek.sorgu"]').fill('query: ');
  await kok.locator('fieldset[data-rol="embed"] [data-alan="onek.belge"]').fill('passage: ');
  await kok.locator('fieldset[data-rol="llm"] [data-alan="n_ctx"]').fill('2048');
  await kok.locator('fieldset[data-rol="embed"] button[data-is="rol-kaydet"]').click();
  await x.s.waitForFunction(() => /Metin gömme rolü kaydedildi/.test(YZ._test.panel.kok.querySelector('section[data-bolum="model"] .durum').textContent));
  await x.s.evaluate(() => YZ._test.panel.yenile());   // saving re-renders the role forms asynchronously: let that settle before typing into the next form
  await kok.locator('fieldset[data-rol="llm"] [data-alan="n_ctx"]').fill('2048');
  await kok.locator('fieldset[data-rol="llm"] button[data-is="rol-kaydet"]').click();
  await x.s.waitForFunction(() => /Dil modeli rolü kaydedildi/.test(YZ._test.panel.kok.querySelector('section[data-bolum="model"] .durum').textContent));
  r = await x.s.evaluate(async () => (await YZ.gomucu.manifest()).roller);
  dene('role form: editing updates the manifest', r.embed.onek.sorgu === 'query: ' && r.embed.onek.belge === 'passage: ' && r.llm.n_ctx === 2048 && r.llm.mmproj === null, { onek: r.embed.onek, n_ctx: r.llm.n_ctx });
  // panel: save as one file (tam)
  const [ind] = await Promise.all([x.s.waitForEvent('download'), kok.locator('button[data-is="kopyala"]').click()]);
  const kopya = path.join(OUT, 'YZ_stub_kopya_tam.html'); await ind.saveAs(kopya);
  dene('kendiniKopyala (panel, ince → tam): downloaded, file-name rule', ind.suggestedFilename() === 'YZ_Cekirdek_v1.0.0.html' && fs.statSync(kopya).size > 3.5e6, { ad: ind.suggestedFilename(), boyut: fs.statSync(kopya).size, durum: (await kok.locator('section[data-bolum="kopya"] .durum').textContent()).slice(0, 120) });
  // streaming path: a mock showSaveFilePicker (the real picker cannot be driven headless)
  r = await x.s.evaluate(async (tarih) => {
    const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join('');
    const parcalar = []; let kapandi = false, azamiDize = 0;
    window.showSaveFilePicker = async (o) => ({ name: 'secilen.html', oneri: o.suggestedName, createWritable: async () => ({ write: async (p) => { if (typeof p === 'string') azamiDize = Math.max(azamiDize, p.length); parcalar.push(p); }, close: async () => { kapandi = true; } }) });
    const a = await YZ.gomucu.kendiniKopyala({ mod: 'tam', tarih, parcaBoyu: 1 << 20 });
    window.showSaveFilePicker = undefined;
    const b = await YZ.gomucu.kendiniKopyala({ mod: 'tam', tarih, parcaBoyu: 1 << 20, kaydet: false });
    return { yol: a.yol, ad: a.dosyaAdi, kapandi, n: parcalar.length, azamiDize, akisSha: await hx(new Blob(parcalar)), blobSha: await hx(b.blob), yolB: b.yol, boyut: b.blob.size };
  }, TARIH);
  dene('kendiniKopyala: picker (mock) streaming path = Blob path, chunk strings ≤ 1 MiB of base64', r.yol === 'secici' && r.kapandi && r.akisSha === r.blobSha && r.azamiDize <= 1398104 && r.yolB === 'yok', r);
  dene('thin kernel page: no console errors', x.hatalar.length === 0 && x.disIstek.length === 0, x.hatalar);
  await x.kapat();

  // open the copy: are the assets identical to the user's files; a copy of the copy
  const y = await sayfaAc(kopya, { hazirla: seciciYok }); const yz = await yzYokla(y);
  const kul = { 'm/tiny-tr/Tiny_TR.gguf': sha(path.join(K, 'Tiny TR.gguf')), 'm/tess/tur.traineddata': sha(path.join(K, 'tur.traineddata')), 'm/benim-e5/config.json': sha(path.join(K, 'benim-e5/config.json')), 'm/benim-e5/tokenizer.json': sha(path.join(K, 'benim-e5/tokenizer.json')), 'm/benim-e5/onnx/model_quantized.onnx': sha(path.join(K, 'benim-e5/onnx/model_quantized.onnx')) };
  dene('the tam copy opens: embedded assets have the same SHA-256 as the user\'s files, roles preserved', y.hatalar.length === 0 && esitS(yz.varlik, kul) && esit(yz.roller.sort(), ['embed', 'llm', 'ocr']) && yz.isci.ok && !yz.gomme, { hatalar: y.hatalar, varlik: Object.keys(yz.varlik), hazir: yz.hazir });
  await y.s.waitForFunction(() => YZ._test.panel);
  r = await y.s.evaluate(async (tarih) => {
    const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join('');
    await YZ._cekirdek.depo.temizle(); // must also be able to produce copies from its in-memory assets when the store is empty
    const man = await YZ.gomucu.manifest();
    const ince = await YZ.gomucu.kendiniKopyala({ mod: 'ince', tarih, kaydet: false }), it = await ince.blob.text();
    const t1 = await YZ.gomucu.kendiniKopyala({ mod: 'tam', tarih, kaydet: false });
    const yalnizOcr = await YZ.gomucu.kendiniKopyala({ mod: 'tam', tarih, kaydet: false, roller: ['ocr'] });
    return { n_ctx: man.roller.llm.n_ctx, onek: man.roller.embed.onek, ince: { boyut: ince.blob.size, yuk: /data-bp=/.test(it.replace(/<script data-yz-cekirdek>[\s\S]*?\n<\/script>/, '')), ad: ince.dosyaAdi, manifestVar: /data-yz-manifest>\{"surum":"1.0.0","roller":\{"llm"/.test(it) }, tam: { boyut: t1.blob.size, sha: await hx(t1.blob), varlik: t1.varliklar }, ocr: { varlik: yalnizOcr.varliklar, roller: yalnizOcr.roller } };
  }, TARIH);
  dene('thin copy from the copy: no payload, the manifest stays; role filtering works', !r.ince.yuk && r.ince.manifestVar && r.ince.boyut < 200000 && r.ince.ad === 'YZ_Cekirdek_v1.0.0_ince.html' && esit(r.ocr.varlik, ['m/tess/tur.traineddata']) && r.n_ctx === 2048 && r.onek.sorgu === 'query: ', { ince: r.ince, ocr: r.ocr });
  // 2nd generation: save the tam copy produced by the copy, open it, produce the 3rd generation → byte-identical (stable across generations)
  const k2 = path.join(OUT, 'YZ_stub_kopya_kusak2.html');
  fs.writeFileSync(k2, Buffer.from(await y.s.evaluate(async (tarih) => { const b = (await YZ.gomucu.kendiniKopyala({ mod: 'tam', tarih, kaydet: false })).blob; return Array.from(new Uint8Array(await b.arrayBuffer())); }, TARIH)));
  await y.kapat();
  const z = await sayfaAc(k2, { hazirla: seciciYok }); const yz3 = await yzYokla(z);
  const k3 = await z.s.evaluate(async (tarih) => { const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join(''); return hx((await YZ.gomucu.kendiniKopyala({ mod: 'tam', tarih, kaydet: false })).blob); }, TARIH);
  dene('generations: the 2nd generation opens, the 3rd generation is byte-identical to the 2nd', z.hatalar.length === 0 && esitS(yz3.varlik, kul) && k3 === sha(k2) && r.tam.sha === sha(k2), { k2: sha(k2).slice(0, 16), k3: k3.slice(0, 16) });
  await z.kapat();
}

// ───────── 6. host add-ons ("eklenti"): registry, detection, verified text patches, skipped patches, byte-exact extraction ─────────
{
  const asil = fs.readFileSync(EV_EKLENTI), asilMetin = asil.toString('latin1');
  const EK = ['--eklenti-kayit', KAYIT, '--eklenti', 'oto'];
  const o = (s) => path.join(OUT, 'demo-tool' + s);
  const korunan = (b) => { const s = b.toString('latin1'), i = s.indexOf('<script type="application/json" id="protected-data"'); return s.slice(i, s.indexOf('</scr' + 'ipt>', i)); };
  const disi = (b) => { const s = b.toString('latin1'), i = s.indexOf('<!' + '--YZ-CEKIRDEK:BASLA'), j = s.indexOf('<!' + '--YZ-CEKIRDEK:BITIR-->') + 24; return s.slice(0, i) + s.slice(j); };   // the host's own part
  // CLI: detection + patches
  const ek = cliUyari('gom', '--ev', EV_EKLENTI, ...TAM, ...EK, '--mod', 'ince', '--cikti', o('_eklentili_ince.html'));
  const eb = fs.readFileSync(o('_eklentili_ince.html')), ed = disi(eb);
  dene('add-on (cli, --eklenti oto): the host is recognised, the add-on is embedded in its own script node, 3 patch sites recorded, no warning', esit(ek.rapor.eklentiler.map((e) => e.ad + '@' + e.surum), ['demo@1.1.0']) && ek.rapor.yamalar.length === 3 && ek.rapor.uyarilar.length === 0 && eb.toString('latin1').includes('<script data-yz-eklenti="demo" data-surum="1.1.0">'), { eklentiler: ek.rapor.eklentiler, yama: ek.rapor.yamalar.length, uyari: ek.rapor.uyarilar });
  dene('add-on: version strings were bumped in the host\'s own bytes (title, footer, tag), nothing else changed, the protected node is byte-identical', ed.split('Demo Tool v1.1.0').length === 3 && !ed.includes('Demo Tool v1.0.0') && ed.includes('id="versionTag">v1.1.0<') && korunan(eb) === korunan(asil) && ed.replace(/v1\.1\.0/g, 'v1.0.0') === asilMetin.slice(0, ek.rapor.konum) + '\n\n' + asilMetin.slice(ek.rapor.konum), { konum: ek.rapor.konum });
  let c = cli('cikar', '--ev', o('_eklentili_ince.html'), '--cikti', path.join(T, 'demo_sokuk.html'));
  dene('add-on: cikar reverts the patches too → same SHA-256 as the original file', c.degisti && c.sha256 === sha(EV_EKLENTI), c.sha256.slice(0, 16));
  // re-embedding over a patched copy
  const ekTam = cli('gom', '--ev', EV_EKLENTI, ...TAM, ...EK, '--mod', 'tam', '--cikti', o('_eklentili_tam.html'));
  const yine = cli('gom', '--ev', o('_eklentili_ince.html'), ...TAM, ...EK, '--mod', 'tam', '--cikti', path.join(T, 'demo_yeniden.html'));
  const yalin = cli('gom', '--ev', EV_EKLENTI, ...TAM, '--mod', 'ince', '--cikti', o('_yalin_ince.html'));
  const yalinUstune = cli('gom', '--ev', o('_eklentili_tam.html'), ...TAM, '--mod', 'ince', '--cikti', path.join(T, 'demo_yalin2.html'));
  dene('add-on: re-embedding a patched copy with the add-on = direct embedding; without the add-on the patches are reverted (= plain embedding of the original)', yine.sha256 === ekTam.sha256 && yalinUstune.sha256 === yalin.sha256 && yalin.eklentiler.length === 0 && yalin.yamalar.length === 0, { yine: yine.sha256.slice(0, 12), tam: ekTam.sha256.slice(0, 12), yalin: yalin.sha256.slice(0, 12), ustune: yalinUstune.sha256.slice(0, 12) });
  dene('add-on: without --eklenti the host bytes are untouched (prefix + suffix)', onEkSonEk(asil, fs.readFileSync(o('_yalin_ince.html')), yalin.konum));
  dene('add-on (cli): an explicitly named add-on behaves like "oto"; an unknown name is an error', cli('gom', '--ev', EV_EKLENTI, ...TAM, '--eklenti-kayit', KAYIT, '--eklenti', 'demo', '--mod', 'ince', '--cikti', path.join(T, 'demo_adli.html')).sha256 === ek.rapor.sha256 && /yok-boyle|eklenti yok/.test((cliHata('gom', '--ev', EV_EKLENTI, ...TAM, '--eklenti-kayit', KAYIT, '--eklenti', 'yok-boyle', '--mod', 'ince', '--cikti', path.join(T, 'x2.html')) || {}).err || ''));
  // "patch skipped" paths: count mismatch, and a match inside the protected range
  const fazla = path.join(T, 'demo-tool_fazla.html'), korumali = path.join(T, 'demo-tool_korumali.html');
  fs.writeFileSync(fazla, asilMetin.replace('</body>', '<p hidden>Demo Tool v1.0.0 (third occurrence)</p>\n</body>'), 'latin1');
  fs.writeFileSync(korumali, asilMetin.replace('<footer>Demo Tool v1.0.0', '<footer>Demo Tool').replace('"builtWith":"Demo Tool 1.0.0"', '"builtWith":"Demo Tool v1.0.0"'), 'latin1');
  for (const [ad, dosya, neden, nedenEn] of [['count mismatch (3 matches, 2 expected)', fazla, /2 kez bekleniyordu, 3 kez bulundu/, /was expected 2 times but found 3 times/], ['a match inside the protected node', korumali, /korunan bir düğümün içinde/, /lies inside a protected node/]]) {
    const r = cliUyari('gom', '--ev', dosya, ...TAM, ...EK, '--mod', 'ince', '--dil', 'tr', '--cikti', path.join(T, 'demo_atla.html'));
    {   // the CLI's message language: English by default, Turkish with --dil tr; the produced file is the same either way
      const en = cliUyari('gom', '--ev', dosya, ...TAM, ...EK, '--mod', 'ince', '--cikti', path.join(T, 'demo_atla_en.html')), ue = en.rapor.uyarilar.filter((x) => x.kod === 'yama-atlandi');
      dene('add-on, patch skipped — ' + ad + ': the CLI reports the reason in English by default (Turkish with --dil tr) and writes the same bytes', ue.length === 1 && nedenEn.test(ue[0].mesaj) && !/[ğüşıöçĞÜŞİÖÇ]/.test(en.err) && sha(path.join(T, 'demo_atla_en.html')) === sha(path.join(T, 'demo_atla.html')), ue[0] && ue[0].mesaj);
    }
    const u = r.rapor.uyarilar.filter((x) => x.kod === 'yama-atlandi'), a = fs.readFileSync(dosya);
    dene('add-on, patch skipped — ' + ad + ': warning "yama-atlandi" with the reason, NO patch applied (all-or-nothing), the add-on is still embedded, host bytes untouched', u.length === 1 && neden.test(u[0].mesaj) && /WARNING \[yama-atlandi\]/.test(r.err) && r.rapor.yamalar.length === 0 && esit(r.rapor.eklentiler.map((e) => e.ad), ['demo']) && onEkSonEk(a, fs.readFileSync(path.join(T, 'demo_atla.html')), r.rapor.konum), u[0] && u[0].mesaj);
    c = cli('cikar', '--ev', path.join(T, 'demo_atla.html'), '--cikti', path.join(T, 'demo_atla_sokuk.html'));
    dene('add-on, patch skipped — ' + ad + ': cikar returns the original bytes', c.sha256 === sha(dosya));
  }
  // node API: registry + detection
  new Function('window', fs.readFileSync(KAYIT, 'utf8'))({ YZ: { gomucu: G } });
  const tani = { demo: (await G.eklentiTani(await fs.openAsBlob(EV_EKLENTI))).map((e) => e.ad), plain: (await G.eklentiTani(await fs.openAsBlob(EV.plain))).map((e) => e.ad), gomulu: (await G.eklentiTani(await fs.openAsBlob(o('_yalin_ince.html')))).map((e) => e.ad) };
  dene('add-on (node API): eklentiler() lists the registration; eklentiTani matches only the right host (also when it already carries an embedding)', esit(G.eklentiler().map((e) => e.ad + ':' + e.yama), ['demo:2']) && esit(tani.demo, ['demo']) && esit(tani.plain, []) && esit(tani.gomulu, ['demo']), tani);
  let bozuk = null; { const b = Buffer.from(eb); const i = b.indexOf('id="versionTag">v1.1.0'); b[i + 18] = 0x39; try { await G.cikar(new Blob([b])); } catch (e) { bozuk = e; } }
  dene('add-on: if a patched site was edited after embedding, cikar refuses (code "bozuk-yama") instead of returning wrong bytes', bozuk && bozuk.kod === 'bozuk-yama', bozuk && bozuk.message);

  // browser: the embedded copy
  let x = await sayfaAc(EV_EKLENTI); const tb = await hostYokla(x); await x.kapat();
  x = await sayfaAc(o('_eklentili_tam.html'));
  const y = await hostYokla(x), yz = await yzYokla(x);
  const f = farklar(tb.oz, y.oz).sort();
  dene('add-on (browser): the embedded copy opens without errors; visible version is 1.1.0, the host\'s digest check of the protected node still passes, the add-on plugged itself into the host', x.hatalar.length === 0 && x.disIstek.length === 0 && y.oz.title === 'Demo Tool v1.1.0' && y.oz.versionTag === 'v1.1.0' && /^Demo Tool v1\.1\.0/.test(y.oz.footer) && y.oz.protectedOk === true && y.oz.protectedSha === tb.oz.protectedSha && tb.oz.protectedOk === true && esit(tb.oz.plugins, []) && esit(y.oz.plugins, ['ai@1.1.0']), { hatalar: x.hatalar, oz: y.oz });
  dene('add-on (browser): apart from what the add-on changes on purpose, host behaviour is identical to the original', esit(f, ['footer', 'mainElements', 'mainTextSha', 'plugins', 'title', 'versionTag']) && esit(y.kisayol.sel, tb.kisayol.sel) && y.bodyCocuk === tb.bodyCocuk && tekGlobal(y.globals.filter((g) => !tb.globals.includes(g))), { fark: f });
  const ic = await x.s.evaluate(async (tarih) => {
    const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join('');
    const g = JSON.parse(document.querySelector('script[data-yz-gomme]').textContent);
    return { eklenti: (YZ.eklentiler || {}).demo, ayar: g.eklentiler, yama: (g.yamalar || []).map((y) => y.e + '→' + y.y), kayitli: YZ.gomucu.eklentiler().map((e) => e.ad + '@' + e.surum), dugum: document.querySelectorAll('script[data-yz-eklenti="demo"]').length };
  }, TARIH);
  dene('add-on (browser): settings record the add-on and the 3 patch sites; the embedded add-on registered itself again (the copy can reproduce itself)', yz.hazir && ic.eklenti && ic.eklenti.surum === '1.1.0' && esit(ic.ayar, [{ ad: 'demo', surum: '1.1.0' }]) && ic.yama.length === 3 && ic.yama.every((s) => /1\.0\.0.*→.*1\.1\.0/.test(s)) && esit(ic.kayitli, ['demo@1.1.0']) && ic.dugum === 1 && esitS(yz.varlik, beklenenTam), ic);
  await x.kapat();
  // browser: panel suggestion + API parity with the CLI (the registration script is loaded into a standalone kernel page)
  x = await sayfaAc(path.join(OUT, 'YZ_stub_tam.html'), { hazirla: seciciYok });
  await x.s.waitForFunction(() => window.YZ && YZ._test.panel); await x.s.evaluate(() => YZ._test.panel.hazir);
  await x.s.evaluate(fs.readFileSync(KAYIT, 'utf8'));
  const kok = x.s.locator('[data-yz-gomucu]');
  await kok.locator('input[data-is="ev-dosya"]').setInputFiles(EV.plain);
  await x.s.waitForFunction(() => /plain\.html/.test(YZ._test.panel.kok.querySelector('section[data-bolum="gom"] .durum').textContent));
  const oneriYok = await kok.locator('[data-is="eklentiler"]').isHidden();
  await kok.locator('input[data-is="ev-dosya"]').setInputFiles(EV_EKLENTI);
  const oneri = await kok.locator('[data-is="eklentiler"]:not([hidden]) label', { hasText: 'Demo Tool add-on 1.1.0' }).waitFor({ state: 'attached', timeout: 8000 }).then(() => true, () => false);
  dene('add-on (panel): selecting the recognised host suggests its add-on, ticked; an unrelated host gets no suggestion', oneri && oneriYok && await kok.locator('[data-is="eklentiler"] input:checked').count() === 1, await kok.locator('[data-is="eklentiler"]').textContent());
  const api = await x.s.evaluate(async (tarih) => {
    const f = YZ._test.panel.kok.querySelector('input[data-is="ev-dosya"]').files[0];
    const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((b) => b.toString(16).padStart(2, '0')).join('');
    const r = await YZ.gomucu.gom(f, { mod: 'ince', tarih, eklenti: 'oto', kaydet: false }), c = await YZ.gomucu.cikar(new File([r.blob], r.dosyaAdi));
    return { sha: await hx(r.blob), ad: r.dosyaAdi, yama: r.rapor.yamalar, eklenti: r.rapor.eklentiler, sokuk: await hx(c.blob), sokukAd: c.dosyaAdi };
  }, TARIH);
  dene('add-on (browser API): gom(…, {eklenti:"oto"}) is byte-identical to the CLI output; the output name follows adDonustur (v1.0.0 → v1.1.0); cikar gives back the original', api.sha === ek.rapor.sha256 && api.ad === 'demo-tool_v1.1.0_YZ_ince.html' && api.yama === 3 && api.sokuk === sha(EV_EKLENTI), api);
  await kok.locator('section[data-bolum="gom"] input[type=radio][value=tam]').check();
  const [ind] = await Promise.all([x.s.waitForEvent('download'), kok.locator('button[data-is="gom"]').click()]);
  const hedef = path.join(OUT, 'panel_' + ind.suggestedFilename()); await ind.saveAs(hedef);
  const durum = await kok.locator('section[data-bolum="gom"] .durum').textContent();
  dene('add-on (panel): "Göm ve kaydet" with the suggestion ticked → downloaded under the bumped name, the status line reports the add-on and its patches', ind.suggestedFilename() === 'demo-tool_v1.1.0_YZ_tam.html' && /Eklenti: demo 1\.1\.0 \(3 metin yaması\)/.test(durum), { ad: ind.suggestedFilename(), durum: durum.slice(0, 200) });
  dene('add-on page: no console errors', x.hatalar.length === 0 && x.disIstek.length === 0, x.hatalar);
  await x.kapat();
}

// ───────── 6. interface language: English panels, the selection rule, Turkish untouched ─────────
{
  /* Every string a user can see or a screen reader can read in the embedder's shadow roots (text, title, aria-label, placeholder).
     Asset names, file names and the manifest's own values (onnx / statik) are data, not interface text, and are skipped. */
  const metinler = (x) => x.s.evaluate(() => {
    const o = [];
    const gez = (kok) => { const w = document.createTreeWalker(kok, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) {
        if (n.nodeType === 3) { const p = n.parentNode; if (p.nodeName !== 'STYLE' && n.data.trim() && !(p.matches && p.matches('td.ad, select:not([data-is="dugme-konumu"]):not([data-is="yeni-rol"]) > option'))) o.push(n.data.trim()); }
        else { for (const a of ['title', 'aria-label', 'placeholder']) if (n.getAttribute(a)) o.push(n.getAttribute(a)); if (n.shadowRoot) gez(n.shadowRoot); }
      } };
    document.querySelectorAll('[data-yz-gomucu],[data-yz-paket]').forEach((e) => gez(e.shadowRoot));
    return o;
  });
  const TR_HARF = /[çğıöşüÇĞİÖŞÜâ]/, TR_SOZ = /(^|[^\p{L}\p{N}_.\/-])(dosya|dosyalar|kaydet|ekle|sil|rol|rolü|boyut|durum|nerede|yok|bayt|kip|paket|depo|depoya|sn)(?![\p{L}\p{N}_.\/-])/iu;
  const turkce = (l) => l.filter((t) => TR_HARF.test(t) || TR_SOZ.test(t));
  const baslik = (x, bolum) => x.s.evaluate((b) => YZ._test.panel.kok.querySelector('section[data-bolum="' + b + '"] h3').textContent, bolum);
  const durumBekle = (x, bolum, re) => x.s.waitForFunction(([b, k]) => new RegExp(k).test(YZ._test.panel.kok.querySelector('section[data-bolum="' + b + '"] .durum').textContent), [bolum, re.source], { timeout: 30000 });

  // a) English browser, no stored choice, no UI module (the stub has no YZ.arayuz.dil) → English
  let x = await sayfaAc(path.join(OUT, 'YZ_stub_tam.html'), { hazirla: seciciYok, yerel: 'en-US' });
  await x.s.waitForFunction(() => window.YZ && YZ._test.panel); await x.s.evaluate(async () => { await YZ._cekirdek.depo.temizle(); await YZ._test.panel.hazir; await YZ._test.panel.yenile(); });
  const kok = x.s.locator('[data-yz-gomucu]');
  let l = await metinler(x), kalan0 = turkce(l);
  dene('en: Embed tab — headings, buttons and notes are English, the panel is marked lang="en"',
    await baslik(x, 'kopya') === 'Save this kernel as a single file' && await baslik(x, 'gom') === 'Embed the kernel into another HTML tool' && await baslik(x, 'model') === 'Add a model and edit the roles' &&
    ['Embed and save', 'Remove embedding', 'Save as a single file', 'Full (models inside the file)', 'Thin (models come from model storage)', 'Choose an HTML file…', 'No file chosen', 'bottom right corner', 'Language model', 'Text embeddings', 'Text recognition (OCR)', 'Save role', 'Model file (GGUF)'].every((t) => l.includes(t)) &&
    await x.s.evaluate(() => YZ.gomucu.dil() === 'en' && YZ._test.panel.el.getAttribute('lang') === 'en'), l.length + ' strings');
  dene('en: Embed tab (first render) — no Turkish text left', kalan0.length === 0, kalan0.slice(0, 6));
  const kurulu = await x.s.evaluate(async () => { const y = document.createElement('div'); document.body.appendChild(y); const p = YZ.gomucu.paketPanel(y); await p.hazir; const t = p.kok.querySelector('section').textContent; p.kaldir(); y.remove(); return t; });   // language model still inside the file
  // status lines, warnings and errors
  await kok.locator('button[data-is="gom"]').click(); await durumBekle(x, 'gom', /Choose an HTML file first\./);
  await kok.locator('input[data-is="ev-dosya"]').setInputFiles(EV.strict); await durumBekle(x, 'gom', /strict\.html — [\d.]+ KB, encoding utf-8, no embedding\n• The host has a Content-Security-Policy/);
  await kok.locator('button[data-is="cikar"]').click(); await durumBekle(x, 'gom', /This file contains no YZ embedding\./);
  await kok.locator('section[data-bolum="gom"] input[type=radio][value=ince]').check();
  const [indEn] = await Promise.all([x.s.waitForEvent('download'), kok.locator('button[data-is="gom"]').click()]);
  await indEn.saveAs(path.join(T, 'en_' + indEn.suggestedFilename()));
  await durumBekle(x, 'gom', /Embedded: strict_YZ_ince\.html \([\d.]+ (KB|MB)\) — version 1\.0\.0, thin mode\. The original file was not touched\.\nThin mode: this file looks for the models/);
  await kok.locator('input[data-is="model-dosya"]').setInputFiles([path.join(T, 'kullanici/degil.gguf')]); await durumBekle(x, 'model', /No recognised model among the selected files\. degil\.gguf: no GGUF signature, skipped\./);
  await kok.locator('input[data-is="model-dosya"]').setInputFiles([path.join(T, 'kullanici/Tiny TR.gguf'), path.join(T, 'kullanici/tur.traineddata')]);
  await durumBekle(x, 'model', /2 files were added to model storage \(1\.5 MB\)\.\n• Language model \(GGUF, llama, training context \d+\)\n• OCR language data: tur/);
  await x.s.evaluate(() => { YZ._test.panel.kok.querySelector('details[data-is="gelismis"]').open = true; });
  await kok.locator('fieldset[data-rol="embed"] button[data-is="rol-kaydet"]').click(); await durumBekle(x, 'model', /The Text embeddings role was saved\./);
  l = await metinler(x); let kalan = turkce(l);
  dene('en: Embed tab after choosing a host, embedding, adding models and saving a role — status lines and warnings are English, no Turkish text left',
    kalan.length === 0 && l.includes('in browser storage') && l.includes('in this file') && l.includes('used by a capability') && l.includes('Delete'), kalan.slice(0, 6));
  const ayniBayt = await x.s.evaluate(async (tarih) => {
    const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((v) => v.toString(16).padStart(2, '0')).join('');
    const f = YZ._test.panel.kok.querySelector('input[data-is="ev-dosya"]').files[0], o = { mod: 'tam', tarih: tarih, kaydet: false };
    const en = await hx((await YZ.gomucu.gom(f, o)).blob); YZ.gomucu.dil('tr'); const tr = await hx((await YZ.gomucu.gom(f, o)).blob); YZ.gomucu.dil('oto');
    return { en, tr };
  }, TARIH);
  dene('en: the embedded output is byte-identical whatever the interface language (the language never reaches the produced file)', ayniBayt.en === ayniBayt.tr && ayniBayt.en.length === 64, ayniBayt);

  // b) the "add a language model" panel: installed state, then the not-installed state with its steps, then package errors
  const paketMetin = () => x.s.evaluate(() => YZ._test.paket.kok.querySelector('section').textContent);
  await x.s.evaluate(async () => { const y = document.createElement('div'); document.body.appendChild(y); YZ._test.paket = YZ.gomucu.paketPanel(y); await YZ._test.paket.hazir; });
  await x.s.evaluate(async () => { await YZ.gomucu.rolAyarla('llm', null); await YZ._test.paket.yenile(); await YZ._test.panel.yenile(); });
  const yokMetin = await paketMetin();
  dene('en: add-model panel — installed state ("Language model installed: … inside this file") and empty state ("Add a language model" + three steps) are English',
    /^Language modelYou can add the vision add-on too/.test(kurulu) && /Language model installed: tiny-tr — inside this file\. Vision add-on: none \(questions about images without text are not possible; images with text are read by OCR\)\./.test(kurulu) && /Choose the vision add-on…/.test(kurulu) &&
    /^Add a language model/.test(yokMetin) && /This file has no language model\./.test(yokMetin) && /Download these files into the same folder: YZ_Model_….yzpaket\.json, \.p1 and \.p2/.test(yokMetin) && /Choose package files…/.test(yokMetin) && /or drag and drop the files onto this box/.test(yokMetin), { kurulu: kurulu.slice(0, 420), yok: yokMetin.slice(0, 160) });
  const pk = await x.s.evaluate(async () => {
    const P = YZ._test.paket, durum = () => P.kok.querySelector('[data-is="paket-durum"]').textContent, tablo = () => Array.from(P.kok.querySelectorAll('[data-is="paket-tablo"] td:last-child')).map((t) => t.textContent);
    const r = {}, sha = 'a'.repeat(64);
    await P.ekle([new File(['abc'], 'x.p1')]); r.tanimsiz = durum(); r.tanimsizTablo = tablo();
    P.kok.querySelector('[data-is="paket-temizle"]').click();
    const tanim = { yzpaket: 1, ad: 'Pack', baslik: 'Örnek (dil modeli)', baslik_en: 'Sample (language model)', rol: 'llm', tanim: { id: 'x', dosya: 'm/x/x.gguf' }, kalemler: [
      { tur: 'model', varlik: 'm/x/x.gguf', zorunlu: true, boyut: 7, parcalar: [{ ad: 'Pack.p1', boyut: 3, sha256: sha }, { ad: 'Pack.p2', boyut: 4, sha256: sha }] },
      { tur: 'mmproj', varlik: 'm/x/mm.gguf', zorunlu: false, boyut: 5, parcalar: [{ ad: 'Pack.gorsel', boyut: 5, sha256: sha }], rolYama: { mmproj: 'm/x/mm.gguf' } }] };
    const tf = () => new File([JSON.stringify(tanim)], 'Pack.yzpaket.json');
    await P.ekle([tf(), new File(['abc'], 'Pack.p1'), new File(['zz'], 'Pack.p2'), new File(['123456789'], 'other.bin')]); r.yarim = durum(); r.yarimTablo = tablo();
    P.kok.querySelector('[data-is="paket-temizle"]').click();
    await P.ekle([tf(), new File(['abc'], 'Pack.p1')]); r.eksik = durum(); r.eksikTablo = tablo();
    await P.ekle([new File(['abcd'], 'Pack.p2')]); r.bozuk = durum(); r.bozukTablo = tablo();
    try { await YZ.gomucu.paketEtkinlestir(); } catch (e) { r.etkin = e.kod + ': ' + e.message; }
    YZ.gomucu.dil('tr'); r.trBaslik = (await YZ.gomucu.paketCozumle([tf()])).paket.baslik; const y = document.createElement('div'); const Q = YZ.gomucu.paketPanel(y); await Q.hazir; await Q.ekle([tf(), new File(['abc'], 'Pack.p1')]);
    r.trTablo = Array.from(Q.kok.querySelectorAll('[data-is="paket-tablo"] td:last-child')).map((t) => t.textContent); r.trDurum = Q.kok.querySelector('[data-is="paket-durum"]').textContent; r.trDil = Q.el.getAttribute('lang');
    r.geri = YZ.gomucu.dil('oto');
    return r;
  });
  dene('en: add-model panel — missing definition, half-downloaded part, missing part and SHA-256 mismatch are reported in English; the package title comes from baslik_en',
    /^No package definition file was chosen\. Choose the file ending in “\.yzpaket\.json” TOGETHER with the parts \(\.p1, \.p2\) \(chosen: x\.p1\)\.$/.test(pk.tanimsiz) && esit(pk.tanimsizTablo, ['waiting for the definition file']) &&
    /^Pack\.p2: the file is incomplete or only partly downloaded \(2 bytes; it should be 4 bytes\)\. Download this file again\.\nOnce you have chosen the missing files too, the operation starts by itself\.$/.test(pk.yarim) &&
    esit(pk.yarimTablo, ['package definition ✓ — Sample (language model)', 'chosen ✓', 'incomplete / damaged: should be 4 bytes', 'not chosen (optional: vision add-on)', 'not part of this package — ignored']) &&
    /^Missing part: Pack\.p2 \(4 bytes\)\. Choose this file too\.\nOnce you have chosen the missing files too, the operation starts by itself\.$/.test(pk.eksik) && pk.eksikTablo[2] === 'MISSING — choose this file too' &&
    /^Pack\.p1: the content is damaged \(SHA-256 mismatch; expected aaaaaaaaaaaa…, found [0-9a-f]{12}…\)\. This file was corrupted while downloading; download it again and choose it once more\.$/.test(pk.bozuk) && pk.bozukTablo.includes('DAMAGED — download again') &&
    /^paket-yok: This browser's model storage holds no language-model package to enable\.$/.test(pk.etkin), pk);
  l = await metinler(x); kalan = turkce(l.filter((t) => !/^(Pack|x|other)\./.test(t)));
  dene('en: add-model panel (all states above) and the Embed tab without a language model — no Turkish text left', kalan.length === 0, kalan.slice(0, 6));
  dene('YZ.gomucu.dil("tr") in the English page: new panels and messages are Turkish again (lang="tr", baslik instead of baslik_en); dil("oto") returns to the browser language',
    pk.trDil === 'tr' && pk.trBaslik === 'Örnek (dil modeli)' && esit(pk.trTablo.slice(0, 3), ['paket tanımı ✓ — Örnek (dil modeli)', 'seçildi ✓', 'EKSİK — bu dosyayı da seçin']) && /^Eksik parça: Pack\.p2 \(4 bayt\)\. Bu dosyayı da seçin\.\nEksik dosyaları da seçince işlem kendiliğinden başlar\.$/.test(pk.trDurum) && pk.geri === 'en', pk);
  dene('en page: no console errors, no external requests', x.hatalar.length === 0 && x.disIstek.length === 0, x.hatalar);
  await x.kapat();

  // c) selection rule: stored UI choice beats the browser language; YZ.arayuz.dil() (when the UI module is there) beats both
  const dilAyar = (kayit, arayuz) => 'try{' + (kayit ? 'localStorage.setItem("yz_arayuz_dil",' + JSON.stringify(kayit) + ')' : 'localStorage.removeItem("yz_arayuz_dil")') + '}catch(e){}' + (arayuz ? ';window.__dil=' + JSON.stringify(arayuz) : '');
  const sor = async (yerel, kayit, arayuz) => {
    const y = await sayfaAc(path.join(OUT, 'YZ_stub_tam.html'), { hazirla: dilAyar(kayit, arayuz), yerel });
    await y.s.waitForFunction(() => window.YZ && YZ._test.panel);
    const r = await y.s.evaluate(async () => {
      if (window.__dil) { YZ.arayuz.dil = () => window.__dil; const k = document.createElement('div'); YZ._test.panel = YZ.gomucu.panel(k); }   // what the UI does on a language switch: it builds the tab again
      await YZ._test.panel.hazir;
      return { dil: YZ.gomucu.dil(), dugme: YZ._test.panel.kok.querySelector('button[data-is="gom"]').textContent, lang: YZ._test.panel.el.getAttribute('lang') };
    });
    await y.kapat(); return r.dil + ':' + r.lang + ':' + r.dugme;
  };
  const secim = [await sor('en-US', 'tr'), await sor('tr-TR', 'en'), await sor('tr-TR', null), await sor('de-DE', null), await sor('en-US', 'tr', 'en'), await sor('tr-TR', 'en', 'tr')];
  dene('language rule: stored "yz_arayuz_dil" beats navigator.language; "tr…" → Turkish, any other browser language → English; YZ.arayuz.dil() beats both',
    esit(secim, ['tr:tr:Göm ve kaydet', 'en:en:Embed and save', 'tr:tr:Göm ve kaydet', 'en:en:Embed and save', 'en:en:Embed and save', 'tr:tr:Göm ve kaydet']), secim);

  // d) the bootstrapper's own chat button (shown when the kernel copy has no chat-button UI): its title follows the same rule at run time
  const dugmeBasligi = async (yerel, kayit) => {
    const y = await sayfaAc(C.plain.o('_YZ_ince.html'), { hazirla: dilAyar(kayit), yerel });
    await y.s.waitForFunction(() => window.YZ && document.querySelector('[data-yz-dugme]'));
    const r = await y.s.evaluate(() => { const b = document.querySelector('[data-yz-dugme]').shadowRoot.querySelector('button'); return b.title + '|' + b.getAttribute('aria-label'); });
    await y.kapat(); return r;
  };
  const basliklar = [await dugmeBasligi('en-US', null), await dugmeBasligi('tr-TR', null), await dugmeBasligi('en-US', 'tr'), await dugmeBasligi('tr-TR', 'en')];
  dene('chat button of an embedded copy: "Local AI chat (offline)" in English, the Turkish title in Turkish, stored choice first', esit(basliklar, ['Local AI chat (offline)|Local AI chat (offline)', 'Yerel yapay zekâ sohbeti (çevrimdışı)|Yerel yapay zekâ sohbeti (çevrimdışı)', 'Yerel yapay zekâ sohbeti (çevrimdışı)|Yerel yapay zekâ sohbeti (çevrimdışı)', 'Local AI chat (offline)|Local AI chat (offline)']), basliklar);

  // e) node: the language can be forced; the pack builder writes both languages
  {
    const eski = G.dil();
    const tr = (G.dil('tr'), (await G.incele('merhaba')).uyarilar.map((u) => u.mesaj)), en = (G.dil('en'), (await G.incele('merhaba')).uyarilar.map((u) => u.mesaj));
    G.dil('oto');
    dene('node: dil("tr") / dil("en") switch the warning texts; dil("oto") restores the default', tr[0] === 'Dosyanın başı HTML\'e benzemiyor; yine de gömme denenecek.' && en[0] === 'The start of the file does not look like HTML; embedding will be attempted anyway.' && tr.length === en.length && G.dil() === eski, { tr: tr[0], en: en[0] });
    const pd = path.join(T, 'paket-dil'); fs.mkdirSync(pd, { recursive: true });
    fs.writeFileSync(path.join(pd, 'm.json'), JSON.stringify({ surum: '1.0.0', roller: { llm: { id: 'tiny-tr', dosya: 'm/tiny-tr/tiny-tr.gguf', mmproj: null, n_ctx: 4096 } }, kaynaklar: { 'm/tiny-tr/tiny-tr.gguf': '../varlik/m/tiny-tr/tiny-tr.gguf' } }));
    execFileSync('node', [path.join(KOK, 'paket-cli.mjs'), '--manifest', path.join(pd, 'm.json'), '--ad', 'Dil', '--cikti', pd, '--parca-mib', '1'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const p = JSON.parse(fs.readFileSync(path.join(pd, 'Dil.yzpaket.json'), 'utf8'));
    dene('paket-cli: the definition carries Turkish and English texts (baslik / baslik_en, aciklama / aciklama_en, also per item)', p.baslik === 'tiny-tr (dil modeli)' && p.baslik_en === 'tiny-tr (language model)' && /^YZ Çekirdek model paketi\. Bu dosyayı ve parçaları \(Dil\.p1, Dil\.p2\) aynı klasöre indirin;/.test(p.aciklama) &&
      /^YZ Kernel model package\. Download this file and the parts \(Dil\.p1, Dil\.p2\) into the same folder;/.test(p.aciklama_en) && !TR_HARF.test(p.aciklama_en + p.baslik_en + p.kalemler[0].aciklama_en) && p.kalemler[0].aciklama === 'Dil modeli (GGUF)' && p.kalemler[0].aciklama_en === 'Language model (GGUF)', { baslik_en: p.baslik_en });
  }
}
await tarayici.close();
console.log('\n' + sonuc.filter((s) => s.ok).length + ' / ' + sonuc.length + ' passed');
fs.writeFileSync(path.join(OUT, 'sonuc.json'), JSON.stringify(sonuc, null, 1));
process.exit(kalan ? 1 : 0);
