// Integration test of the embedder with the REAL kernel build (core + skills + ui, toy/dev models), against the synthetic host pages.
//   node core/build/build.mjs                       # writes dist/YZ_Cekirdek_v<version>.html
//   node embedder/test/gercek.mjs [path/to/YZ_Cekirdek_v<version>.html]      (or YZ_DIST=<directory holding the build>)
// The CURRENT embedder.js is injected into the page (the copy inside the build may be older); kernel and UI are used as built.
// Skips (exit code 0) when no build is found. Output: embedder/test/out/ (git-ignored).
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const D = path.dirname(fileURLToPath(import.meta.url)), KOK = path.join(D, '..'), REPO = path.join(KOK, '..'), OUT = path.join(D, 'out');
const SURUM = /YZ_SURUM\s*=\s*'([^']+)'/.exec(fs.readFileSync(path.join(REPO, 'core', 'version.js'), 'utf8'))[1];
const DIST = path.resolve(process.argv[2] || path.join(process.env.YZ_DIST || path.join(REPO, 'dist'), `YZ_Cekirdek_v${SURUM}.html`));
const HOSTS = path.join(REPO, 'test', 'fixtures', 'hosts');
const EV = { plain: path.join(HOSTS, 'plain.html'), strict: path.join(HOSTS, 'strict.html'), demo: path.join(HOSTS, 'demo-tool_v1.0.0.html') };
const KAYIT = fs.readFileSync(path.join(HOSTS, 'demo-addon.js'), 'utf8');
if (!fs.existsSync(DIST)) { console.log('SKIPPED: ' + DIST + ' not found (build first: node core/build/build.mjs)'); process.exit(0); }
fs.mkdirSync(OUT, { recursive: true });
const GOMUCU = fs.readFileSync(path.join(KOK, 'embedder.js'), 'utf8');
const sonuc = []; let kalan = 0;
const dene = (ad, ok, ek) => { sonuc.push({ ad, ok: !!ok, ek }); if (!ok) kalan++; console.log((ok ? 'PASS  ' : 'FAIL  ') + ad + (ek !== undefined ? '  — ' + JSON.stringify(ek).slice(0, 700) : '')); };
const esit = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tarayici = await chromium.launch();
async function ac(dosya) {
  const bag = await tarayici.newContext({ acceptDownloads: true, locale: 'tr-TR' }), s = await bag.newPage(), hatalar = [], dis = [];
  s.on('pageerror', (e) => hatalar.push('pageerror: ' + e.message)); s.on('console', (m) => { if (m.type() === 'error') hatalar.push('console: ' + m.text()); });
  s.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) dis.push(r.url()); });
  await bag.route(/^(?!file:|blob:|data:)/, (r) => r.abort());
  await s.addInitScript(() => { window.showSaveFilePicker = undefined; });
  await s.goto(pathToFileURL(dosya).href);
  return { s, hatalar, dis, kapat: () => bag.close() };
}
const yzDurum = (s) => s.evaluate(async () => {
  const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((x) => x.toString(16).padStart(2, '0')).join('');
  const h = await Promise.race([Promise.resolve(YZ.hazir).then(() => 'hazir', (e) => 'error: ' + (e && e.message)), new Promise((r) => setTimeout(() => r('timeout'), 120000))]);
  const v = {}; for (const [ad, b] of await YZ._cekirdek.varliklar()) v[ad] = b.size + ':' + (await hx(b)).slice(0, 16);
  const d = YZ.durum(), k = await YZ._cekirdek.kaynak();
  return { hazir: h, surum: d.surum, roller: Object.fromEntries(Object.keys(d.roller || {}).map((r) => [r, !!d.roller[r].var])), varlik: Object.fromEntries(Object.keys(v).sort().map((a) => [a, v[a]])), kabuk: k.bas != null && k.son != null, js: k.kernelJs.length,
    arayuz: Array.from(document.querySelectorAll('[data-yz-arayuz]')).map((e) => e.getAttribute('data-yz-arayuz')), dugme: !!document.querySelector('[data-yz-dugme]') || !!(document.querySelector('[data-yz-arayuz="sohbet"]') && document.querySelector('[data-yz-arayuz="sohbet"]').shadowRoot.querySelector('button')), kalanYuk: document.querySelectorAll('[data-bp],[data-yz][hidden]').length, gomme: (() => { const n = document.querySelector('script[data-yz-gomme]'); return n ? JSON.parse(n.textContent) : null; })() };
});
/** Host behaviour summary of a fixture page (see test/fixtures/hosts/make-fixtures.mjs). */
const hostOzet = async (s) => { await s.waitForFunction(() => window.DemoHost, null, { timeout: 120000 }); return s.evaluate(async () => { await DemoHost.ready; return DemoHost.snapshot(); }); };

const taban = {}; for (const ad of Object.keys(EV)) { const x = await ac(EV[ad]); taban[ad] = await hostOzet(x.s); await x.kapat(); }

const ana = await ac(DIST);
const d0 = await yzDurum(ana.s);
dene('the real kernel opened', d0.hazir === 'hazir' && ana.hatalar.length === 0, { ...d0, varlik: Object.keys(d0.varlik).length + ' assets', hatalar: ana.hatalar });
await ana.s.evaluate(GOMUCU);   // attach the current embedder (overwrites YZ.gomucu)
await ana.s.evaluate(KAYIT);    // register the demo add-on with it
async function indirt(js, arg, hedef) { const [ind] = await Promise.all([ana.s.waitForEvent('download', { timeout: 300000 }), ana.s.evaluate(js, arg)]); await ind.saveAs(hedef); return ind.suggestedFilename(); }
await ana.s.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.setAttribute('data-test-ev', ''); i.style.display = 'none'; document.body.appendChild(i); });

for (const [ad, mod, eklenti] of [['strict', 'tam'], ['plain', 'ince'], ['plain', 'tam'], ['demo', 'tam', 'oto']]) {
  await ana.s.locator('input[data-test-ev]').setInputFiles(EV[ad]);
  const hedef = path.join(OUT, `gercek_${ad}_YZ_${mod}.html`);
  const t0 = Date.now();
  const rapor = await ana.s.evaluate(async ([mod, eklenti]) => { const f = document.querySelector('input[data-test-ev]').files[0]; const r = await YZ.gomucu.gom(f, { mod, eklenti, kaydet: false }); window.__sonBlob = r.blob; return { uyari: r.rapor.uyarilar.map((u) => u.kod), varlik: r.rapor.varliklar.length, boyut: r.blob.size, roller: r.rapor.roller, ad: r.dosyaAdi, eklenti: r.rapor.eklentiler, yama: r.rapor.yamalar }; }, [mod, eklenti]);
  await indirt(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(window.__sonBlob); a.download = 'x.html'; document.body.appendChild(a); a.click(); a.remove(); }, null, hedef);
  dene(`${ad}/${mod}: gom() with the real kernel` + (eklenti ? ' + demo add-on (3 verified patches, bumped output name)' : ''), fs.statSync(hedef).size === rapor.boyut && esit(rapor.uyari, ad === 'strict' ? ['csp-var'] : []) && (eklenti ? esit(rapor.eklenti, [{ ad: 'demo', surum: '1.1.0' }]) && rapor.yama === 3 && rapor.ad === 'demo-tool_v1.1.0_YZ_tam.html' : rapor.eklenti.length === 0), { ...rapor, ms: Date.now() - t0 });
  const x = await ac(hedef); const oz = await hostOzet(x.s), d = await yzDurum(x.s);
  if (!eklenti) dene(`${ad}/${mod}: embedded copy — host behaviour identical, zero console errors, zero external requests`, esit(oz, taban[ad]) && x.hatalar.length === 0 && x.dis.length === 0, { oz, hatalar: x.hatalar, dis: x.dis });
  else {
    const sinif = await x.s.evaluate(async () => { try { const r = await DemoHost.plugins.ai.classify('elektrik faturası', ['fatura', 'kira']); return r[0].etiket; } catch (e) { return 'error: ' + e.message; } });
    dene(`${ad}/${mod}: embedded copy — version shown is 1.1.0, protected node still passes the host's digest check, the add-on's plug-in calls the real kernel (YZ.siniflandir), zero errors / external requests`, oz.title === 'Demo Tool v1.1.0' && oz.versionTag === 'v1.1.0' && oz.protectedOk === true && oz.protectedSha === taban[ad].protectedSha && esit(oz.plugins, ['ai@1.1.0']) && ['fatura', 'kira'].includes(sinif) && x.hatalar.length === 0 && x.dis.length === 0, { oz, sinif, hatalar: x.hatalar, dis: x.dis });
  }
  dene(`${ad}/${mod}: embedded copy — real kernel ready, assets ` + (mod === 'tam' ? 'identical to the source' : 'not embedded'), d.hazir === 'hazir' && d.surum === d0.surum && (mod === 'tam' ? esit(d.varlik, d0.varlik) : Object.keys(d.varlik).length === 0) && d.dugme && d.kalanYuk === 0 && d.gomme && d.gomme.mod === mod, { hazir: d.hazir, roller: d.roller, n: Object.keys(d.varlik).length, dugme: d.dugme, kalanYuk: d.kalanYuk });
  // click the button (the UI's own floating button, or the embedder's fallback button), type into the chat box with real keystrokes; no key may leak to the host
  const sohbet = await x.s.evaluate(async () => {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());   // strict.html shows a modal dialog on start-up; while it is open the rest of the page (the chat included) is inert
    DemoHost.keys.length = 0;
    const yedek = document.querySelector('[data-yz-dugme]'), ui = document.querySelector('[data-yz-arayuz="sohbet"]');
    (yedek ? yedek.shadowRoot.querySelector('button') : ui.shadowRoot.querySelector('button')).click();
    await new Promise((r) => setTimeout(r, 800));
    const kok = document.querySelector('[data-yz-arayuz="sohbet"]'); let ta = null;
    if (kok) { const gor = Array.from(kok.shadowRoot.querySelectorAll('textarea')).filter((t) => t.offsetParent !== null && !t.readOnly && !t.disabled); ta = gor[gor.length - 1] || null; if (ta) { ta.focus(); ta.value = ''; ta.setAttribute('data-test-kutu', ''); } }
    return { odak: !!(kok && kok.shadowRoot.activeElement === ta && document.activeElement === kok), kim: yedek ? 'embedder-button' : 'ui-button', arayuz: Array.from(document.querySelectorAll('[data-yz-arayuz]')).map((e) => e.getAttribute('data-yz-arayuz')), kutu: !!ta, kalkan: !!(kok && kok.hasAttribute('data-yz-kalkan')) };
  });
  let yazilan = null, sizdi = null, evTepki = null;
  if (sohbet.kutu) {
    const once = await x.s.evaluate(() => ({ dialog: document.querySelectorAll('dialog[open]').length, sel: DemoHost.state.sel, help: DemoHost.state.helpOpen }));
    await x.s.keyboard.type('1?j'); await x.s.waitForTimeout(300);
    const sonra = await x.s.evaluate(() => ({ dialog: document.querySelectorAll('dialog[open]').length, sel: DemoHost.state.sel, help: DemoHost.state.helpOpen, yazilan: document.querySelector('[data-yz-arayuz="sohbet"]').shadowRoot.querySelector('[data-test-kutu]').value, sizdi: DemoHost.keys.slice() }));
    yazilan = sonra.yazilan; sizdi = sonra.sizdi; evTepki = !esit(once, { dialog: sonra.dialog, sel: sonra.sel, help: sonra.help });
  }
  dene(`${ad}/${mod}: the chat button opens the real UI's chat window; typed keys do not leak to the host's shortcuts`, sohbet.arayuz.includes('sohbet') && sohbet.kutu && yazilan === '1?j' && sizdi.length === 0 && evTepki === false && x.hatalar.length === 0, { ...sohbet, yazilan, sizdi, evTepki, hatalar: x.hatalar });
  await x.kapat();
}
for (const mod of ['tam', 'ince']) {
  const hedef = path.join(OUT, `gercek_kopya_${mod}.html`), t0 = Date.now();
  const adi = await indirt((mod) => { YZ.gomucu.kendiniKopyala({ mod, secici: false }).then((r) => { window.__kopya = { yol: r.yol, n: r.varliklar.length, boyut: r.boyut }; }, (e) => { window.__kopya = { hata: e.message }; }); }, mod, hedef);
  const r = await ana.s.evaluate(async () => { for (let i = 0; i < 100 && !window.__kopya; i++) await new Promise((r) => setTimeout(r, 100)); const k = window.__kopya; window.__kopya = null; return k; });
  dene(`kendiniKopyala ${mod}: downloaded from the real kernel`, r && r.yol === 'indirme' && fs.statSync(hedef).size === r.boyut, { adi, ...r, ms: Date.now() - t0 });
  const x = await ac(hedef), d = await yzDurum(x.s);
  await x.s.waitForTimeout(500);
  const ui = await x.s.evaluate(async () => { const a = Array.from(document.querySelectorAll('[data-yz-arayuz]')).map((e) => e.getAttribute('data-yz-arayuz')); let sekme = null, panel = false; try { sekme = YZ.arayuz.sekmeSec('gom'); await new Promise((r) => setTimeout(r, 300)); const kok = document.querySelector('[data-yz-arayuz="uygulama"]'); panel = !!(kok && kok.shadowRoot && kok.shadowRoot.querySelector('[data-yz-gomucu]')); } catch (e) { sekme = String(e); } return { a, sekme, panel, csp: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]'), baslik: document.title }; });
  dene(`copy ${mod}: opens, kernel ready, shell carried over (UI + CSP), embedder panel in the Embed tab`, d.hazir === 'hazir' && x.hatalar.length === 0 && x.dis.length === 0 && d.kabuk && ui.a.includes('uygulama') && ui.panel && ui.csp && (mod === 'tam' ? esit(d.varlik, d0.varlik) : Object.keys(d.varlik).length === 0), { hazir: d.hazir, ui, n: Object.keys(d.varlik).length, roller: d.roller, hatalar: x.hatalar, dis: x.dis });
  if (mod === 'tam') { // 2nd generation: can the copy reproduce itself?
    await x.s.evaluate(GOMUCU);
    const k2 = await x.s.evaluate(async () => { const r = await YZ.gomucu.kendiniKopyala({ mod: 'tam', kaydet: false, tarih: '' }), r2 = await YZ.gomucu.kendiniKopyala({ mod: 'tam', kaydet: false, tarih: '' }); const hx = async (b) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))).map((x) => x.toString(16).padStart(2, '0')).join(''); return { boyut: r.blob.size, n: r.varliklar.length, ayni: (await hx(r.blob)) === (await hx(r2.blob)) }; });
    dene('copy tam: producing the 2nd generation is deterministic, size within ±2 KB of the 1st generation', k2.ayni && k2.boyut > 0 && Math.abs(k2.boyut - fs.statSync(hedef).size) < 2048, { ...k2, kusak1: fs.statSync(hedef).size });
  }
  await x.kapat();
}
dene('main page: no console errors during the whole test', ana.hatalar.length === 0, ana.hatalar);
await ana.kapat(); await tarayici.close();
console.log('\n' + sonuc.filter((s) => s.ok).length + ' / ' + sonuc.length + ' passed');
fs.writeFileSync(path.join(OUT, 'sonuc-gercek.json'), JSON.stringify({ dist: path.basename(DIST), distBoyut: fs.statSync(DIST).size, sonuc }, null, 1));
process.exit(kalan ? 1 : 0);
