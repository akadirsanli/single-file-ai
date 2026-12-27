#!/usr/bin/env node
/*
 * Split language-model pack — end-to-end test with REAL files (Chromium, file://, offline; every non-document request is aborted and counted).
 * OPT-IN: needs files that are not in the repository (a kernel build without a language model and a model pack); skips cleanly without them.
 *
 *   node test/e2e-paket.cjs --hafif=<kernel build without a language model .html> --paket=<pack definition .yzpaket.json> [cekirdek] [arac]
 *
 *   --hafif=   (or YZ_PAKET_CEKIRDEK)  kernel built from models/manifest.hafif.json (embed + imgEmbed + ocr, no llm)
 *   --paket=   (or YZ_PAKET_TANIM)     pack definition written by embedder/paket-cli.mjs; its parts (.p1, .p2, …, optional .gorsel) must sit next to it
 *   --calisma= (or YZ_PAKET_CALISMA)   working directory; the generated files (~1 GB each for a 0.5 GB model) go here and are removed at the end
 *                                      (default: <tmp>/yz-paket-e2e; YZ_SAKLA=1 keeps them)
 *   sections (default: both)           cekirdek = standalone kernel;  arac = kernel embedded in a host tool (the fixture demo-tool + its add-on)
 *
 * Flow (each section): open the file without a language model → through the UI (setInputFiles) pack definition + parts → verification +
 *   joining + store → chat → "Tek dosya olarak kaydet" (save as one file) → open the downloaded file in a FRESH browser (empty store) →
 *   chat + extraction + classification + OCR + SHA-256 of the embedded model.
 * The answer checks ("Ankara", field extraction) assume a small instruction-tuned chat model that understands Turkish; the test was written
 * against a Qwen 0.8B Q4_K_M pack with an optional mmproj part. The UI is located by its Turkish texts, hence the locale tr-TR.
 * Result: test/out/sonuc-paket.json
 */
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');
const KOK = path.join(__dirname, '..'), EVLER = path.join(__dirname, 'fixtures', 'hosts');
const secenek = (ad, ortam) => { const a = process.argv.find((x) => x.startsWith('--' + ad + '=')); return a ? a.slice(ad.length + 3) : (process.env[ortam] || ''); };
const HAFIF = secenek('hafif', 'YZ_PAKET_CEKIRDEK') && path.resolve(secenek('hafif', 'YZ_PAKET_CEKIRDEK'));
const TANIM = secenek('paket', 'YZ_PAKET_TANIM') && path.resolve(secenek('paket', 'YZ_PAKET_TANIM'));
{
  const eksik = [];
  if (!HAFIF) eksik.push('--hafif=<kernel build without a language model> (or YZ_PAKET_CEKIRDEK)'); else if (!fs.existsSync(HAFIF)) eksik.push('file not found: ' + HAFIF);
  if (!TANIM) eksik.push('--paket=<pack definition .yzpaket.json> (or YZ_PAKET_TANIM)'); else if (!fs.existsSync(TANIM)) eksik.push('file not found: ' + TANIM);
  if (eksik.length) { console.log('SKIPPED: test/e2e-paket.cjs is an opt-in suite and its inputs were not given.\n  ' + eksik.join('\n  ') + '\n  See test/README.md.'); process.exit(0); }
}
const { chromium } = require('playwright');
const SURUM = /YZ_SURUM\s*=\s*'([^']+)'/.exec(fs.readFileSync(path.join(KOK, 'core', 'version.js'), 'utf8'))[1];
const CAL = path.resolve(secenek('calisma', 'YZ_PAKET_CALISMA') || path.join(os.tmpdir(), 'yz-paket-e2e')); fs.mkdirSync(CAL, { recursive: true });
const SONUC = path.join(__dirname, 'out', 'sonuc-paket.json'); fs.mkdirSync(path.dirname(SONUC), { recursive: true });
// Everything that is expected of the pack comes from its definition: part names, sizes, SHA-256 digests, role definition.
const PT = JSON.parse(fs.readFileSync(TANIM, 'utf8')), PAKET = PT.ad;
const K_MODEL = PT.kalemler.find((k) => k.tur === 'model'), K_GORSEL = PT.kalemler.find((k) => k.tur === 'mmproj') || null;
const parcaYol = (p) => path.join(path.dirname(TANIM), p.ad);
const PARCALAR = K_MODEL.parcalar.map(parcaYol), P1 = PARCALAR[0], P2 = PARCALAR[PARCALAR.length - 1];
const GORSEL = K_GORSEL && fs.existsSync(parcaYol(K_GORSEL.parcalar[0])) ? parcaYol(K_GORSEL.parcalar[0]) : null;   // optional part
{
  const yok = PARCALAR.filter((f) => !fs.existsSync(f));
  if (yok.length || PARCALAR.length !== 2) { console.log('SKIPPED: ' + (yok.length ? 'pack parts not found next to the definition: ' + yok.map((f) => path.basename(f)).join(', ') : 'this test expects a language model split into exactly 2 parts (found ' + PARCALAR.length + ')')); process.exit(0); }
}
const MiB = (n) => +(n / 1048576).toFixed(1);
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sha256Dosya = (yol) => new Promise((coz, red) => { const h = crypto.createHash('sha256'); fs.createReadStream(yol).on('data', (d) => h.update(d)).on('end', () => coz(h.digest('hex'))).on('error', red); });

const defter = (() => { try { return JSON.parse(fs.readFileSync(SONUC, 'utf8')); } catch (e) { return { bolumler: {} }; } })();   // sections of earlier runs are kept, so the sections can be run one at a time
let B = null;
function bolumBasla(ad) { B = defter.bolumler[ad] = { tarih: new Date().toISOString(), yuk: os.loadavg().map((x) => +x.toFixed(2)), denetimler: [], olcum: {} }; console.log('\n=== ' + ad + ' ==='); }
function dene(ad, ok, ek) { B.denetimler.push({ ad, ok: !!ok, ek: ek === undefined ? null : ek }); console.log((ok ? '  PASS  ' : '  FAIL  ') + ad + (ek !== undefined ? '  — ' + (typeof ek === 'string' ? ek : JSON.stringify(ek)).slice(0, 600) : '')); }
function olc(ad, v) { B.olcum[ad] = v; console.log('  measure  ' + ad + ' = ' + JSON.stringify(v).slice(0, 400)); }
function kaydet() {
  defter.ortam = { makine: `${os.cpus().length} cores ${os.cpus()[0].model}, ${(os.totalmem() / 2 ** 30).toFixed(1)} GB RAM, ${os.platform()}`, tarayici: 'Playwright Chromium (headless), file://, offline', not: 'RSS = /proc/<pid>/smaps_rollup, sampled every 0.5 s; "tum" = all processes of the browser', girdi: { cekirdek: path.basename(HAFIF), paket: PAKET, gorselEki: !!GORSEL } };
  let g = 0, k = 0; Object.values(defter.bolumler).forEach((b) => b.denetimler.forEach((d) => { if (d.ok) g++; else k++; })); defter.ozet = { gecti: g, kaldi: k };
  fs.writeFileSync(SONUC, JSON.stringify(defter, null, 1));
}

function rssMB(pid) { try { return Math.round(+(/^Rss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8')) || [0, 0])[1] / 1024); } catch (e) { return null; } }
/** Every call is a NEW browser (new temporary profile → empty IndexedDB store). */
async function ac(dosya) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ offline: true, acceptDownloads: true, locale: 'tr-TR', viewport: { width: 1360, height: 900 } });
  const engellenen = [], hatalar = [];
  await ctx.route('**', (r) => { const u = r.request().url(); if (u.startsWith('file://') && r.request().isNavigationRequest()) return r.continue(); engellenen.push(u.slice(0, 120)); return r.abort(); });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => hatalar.push(String(e && e.message || e).slice(0, 300)));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; });   // the "Save as" dialog cannot be driven headless → download path
  const cdp = await browser.newBrowserCDPSession();
  const rss = async () => {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    const l = processInfo.map((p) => ({ tur: p.type, mb: rssMB(p.id) })).filter((x) => x.mb != null);
    return { isleyici: Math.max(0, ...l.filter((x) => x.tur === 'renderer').map((x) => x.mb)), tum: l.reduce((a, b) => a + b.mb, 0) };
  };
  let tepe = { isleyici: 0, tum: 0 }, dur = false, mesgul = false;
  const z = setInterval(async () => { if (dur || mesgul) return; mesgul = true; try { const r = await rss(); tepe.isleyici = Math.max(tepe.isleyici, r.isleyici); tepe.tum = Math.max(tepe.tum, r.tum); } catch (e) { /* closing */ } mesgul = false; }, 500);
  const t0 = Date.now();
  await page.goto(pathToFileURL(dosya).href, { waitUntil: 'commit', timeout: 0 });
  await page.waitForFunction(() => window.YZ && window.YZ.durum && window.YZ.durum().hazir, null, { timeout: 900000, polling: 50 });
  return { browser, page, engellenen, hatalar, rss, hazirMs: Date.now() - t0, tepeSifirla: () => { tepe = { isleyici: 0, tum: 0 }; }, tepe: () => ({ ...tepe }), kapat: async () => { dur = true; clearInterval(z); await browser.close(); } };
}
const llmVar = (page) => page.evaluate(() => { const r = YZ.durum().roller.llm; return !!(r && r.var); });
const panelDurum = (page, kap) => page.locator(kap + ' [data-is="paket-durum"]').first().textContent();
/** Waits until the text of the locator (a Playwright selector, which pierces shadow DOM) matches the regular expression. */
async function bekleMetin(loc, re, ms = 600000) {
  const t0 = Date.now(); let son = '';
  for (;;) { try { son = (await loc.first().textContent({ timeout: 5000 })) || ''; } catch (e) { son = ''; } if (re.test(son)) return son; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + re + '; last text: ' + son.slice(0, 300)); await new Promise((r) => setTimeout(r, 250)); }
}
const bekleDurum = (page, sec, re, ms) => bekleMetin(page.locator(sec), re, ms);
async function bekleEtkin(loc, ms = 60000) { const t0 = Date.now(); while (await loc.isDisabled()) { if (Date.now() - t0 > ms) throw new Error('the button did not become enabled'); await new Promise((r) => setTimeout(r, 200)); } }

/** Capability checks run in the fresh page: chat + extraction + classification + OCR + digest of the embedded model. */
async function yetenekler(o, beklenen) {
  const { page } = o;
  const r = await page.evaluate(async ({ gorselVar }) => {
    const out = {}, t = () => performance.now();
    const man = YZ.manifest(), llm = man.roller.llm;
    out.depoBasta = (await YZ.depo.liste()).length;
    out.rol = llm; out.roller = Object.fromEntries(Object.entries(YZ.durum().roller).map(([k, v]) => [k, !!v.var]));
    out.yer = { model: YZ.varlik.nerede(llm.dosya), mmproj: llm.mmproj ? YZ.varlik.nerede(llm.mmproj) : null };
    out.varliklar = Object.fromEntries(Object.entries(man.varliklar).map(([k, v]) => [k, v.boyut + ':' + v.ozet]));
    let t0 = t(); const blob = await YZ.varlik.al(llm.dosya); out.modelBoyut = blob.size; out.modelSha = await YZ.gomucu.sha256Akis(blob); out.modelYz16 = await YZ.depo.ozet(blob); out.shaSn = +((t() - t0) / 1000).toFixed(1);
    if (llm.mmproj) { const b2 = await YZ.varlik.al(llm.mmproj); out.mmprojSha = await YZ.gomucu.sha256Akis(b2); }
    // classification (zero-shot, embedding model)
    t0 = t(); const s = await YZ.siniflandir(['ŞUBAT AYI ELEKTRİK FATURASI ÖDEMESİ', 'MART 2025 MAAŞ ÖDEMESİ', 'KONUT KREDİSİ TAKSİT TAHSİLATI'], ['fatura', 'maaş', 'kredi'], { aciklamalar: { fatura: 'elektrik, su, doğalgaz, telefon faturası ödemesi', 'maaş': 'maaş, ücret, bordro ödemesi', kredi: 'kredi taksiti, kredi ödemesi' } });
    out.sinif = s.map((x) => x.etiket); out.sinifSn = +((t() - t0) / 1000).toFixed(1);
    // OCR
    const c = document.createElement('canvas'); c.width = 900; c.height = 260; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 260); x.fillStyle = '#111'; x.font = '40px Arial, sans-serif';
    x.fillText('Örnek Bankası A.Ş. dekont', 30, 70); x.fillText('Tutar: 125.000,00 TL', 30, 140); x.fillText('Tarih: 14.03.2025 İĞÜŞÖÇ', 30, 210);
    t0 = t(); const ok = await YZ.oku(c); out.ocr = ok.metin; out.ocrSn = +((t() - t0) / 1000).toFixed(1);
    // chat (streaming)
    let parca = 0; t0 = t(); const sb = await YZ.sohbet([{ rol: 'kullanici', icerik: "Türkiye'nin başkenti neresidir? Tek cümleyle yanıtla." }], { azamiToken: 48, sicaklik: 0, parca: () => { parca++; } });
    out.sohbet = sb.metin; out.sohbetParca = parca; out.sohbetSn = +((t() - t0) / 1000).toFixed(1); out.tokSn = sb.tokenSn;
    // extraction (schema-constrained)
    t0 = t(); out.cikar = await YZ.cikar('12.03.2025 tarihinde Ahmet Yılmaz hesabına 18.500,00 TL kira ödemesi yapıldı.', { type: 'object', properties: { kisi: { type: 'string' }, tutar: { type: 'string' }, tur: { type: 'string', enum: ['kira', 'maaş', 'fatura'] } }, required: ['kisi', 'tutar', 'tur'] });
    out.cikarSn = +((t() - t0) / 1000).toFixed(1);
    if (gorselVar) {   // an image without text → the vision (mmproj) path
      const g = document.createElement('canvas'); g.width = 320; g.height = 240; const y = g.getContext('2d'); y.fillStyle = '#d00000'; y.fillRect(0, 0, 320, 240);
      t0 = t(); try { const gr = await YZ.gor(g, 'Bu görseldeki ana renk nedir? Tek kelimeyle yanıtla.'); out.gor = gr.metin; out.gorYol = gr.yol; } catch (e) { out.gorHata = e.message; } out.gorSn = +((t() - t0) / 1000).toFixed(1);
    }
    out.depoSonda = (await YZ.depo.liste()).length;
    return out;
  }, { gorselVar: !!beklenen.gorsel });
  dene('fresh browser: the store is empty (the model comes only from inside the file)', r.depoBasta === 0 && r.depoSonda === 0 && r.yer.model === 'gomulu', { depo: [r.depoBasta, r.depoSonda], yer: r.yer });
  dene('all four roles are usable', r.roller.llm && r.roller.embed && r.roller.imgEmbed && r.roller.ocr, r.roller);
  dene('SHA-256 and size of the embedded language model equal those of the original model file (as recorded in the pack definition)', r.modelSha === K_MODEL.sha256 && r.modelBoyut === K_MODEL.boyut, { sha: r.modelSha, boyut: r.modelBoyut, sn: r.shaSn });
  if (beklenen.gorsel) dene('SHA-256 of the embedded vision part equals that of the original mmproj file', r.mmprojSha === K_GORSEL.sha256 && r.yer.mmproj === 'gomulu', r.mmprojSha);
  dene('the llm role definition is the one from the pack definition (per-model defaults included' + (beklenen.gorsel ? '; with the vision part\'s role patch' : '') + ')', JSON.stringify(r.rol) === JSON.stringify(beklenen.rol), r.rol);
  const fark = Object.keys(beklenen.varliklar).filter((a) => r.varliklar[a] !== beklenen.varliklar[a]), fazla = Object.keys(r.varliklar).filter((a) => !(a in beklenen.varliklar));
  dene('asset set (name + size + yz16 digest) = assets of the file without a language model + the pack items (' + Object.keys(beklenen.varliklar).length + ' assets)', !fark.length && !fazla.length, { fark, fazla });
  dene('classification (zero-shot): fatura / maaş / kredi', r.sinif.join(',') === 'fatura,maaş,kredi', { sinif: r.sinif, sn: r.sinifSn });
  dene('OCR: the Turkish text was read', /125\.000,00/.test(r.ocr) && /Örnek Bankası/.test(r.ocr) && /İĞÜŞÖÇ/.test(r.ocr), { metin: r.ocr.replace(/\n/g, ' | '), sn: r.ocrSn });
  dene('chat: streamed reply, "Ankara"', /Ankara/i.test(r.sohbet) && r.sohbetParca >= 2, { metin: r.sohbet, parca: r.sohbetParca, sn: r.sohbetSn, tokSn: r.tokSn });
  dene('extraction: an object matching the schema, person and type correct', r.cikar && /Ahmet/.test(r.cikar.kisi || '') && r.cikar.tur === 'kira' && typeof r.cikar.tutar === 'string', { cikar: r.cikar, sn: r.cikarSn });
  if (beklenen.gorsel) dene('gor: the vision model answered for an image without text', !r.gorHata && typeof r.gor === 'string' && r.gor.length > 0, { metin: r.gor, yol: r.gorYol, sn: r.gorSn, hata: r.gorHata });
  return r;
}
/** Expected role + asset set of a saved copy: what the language-model-less page had (name → "size:digest") plus the pack items. */
function beklenenYap(tabanVarlik, gorsel) {
  const varliklar = { ...tabanVarlik, [K_MODEL.varlik]: K_MODEL.boyut + ':' + K_MODEL.ozet };
  if (gorsel) varliklar[K_GORSEL.varlik] = K_GORSEL.boyut + ':' + K_GORSEL.ozet;
  return { rol: gorsel ? { ...PT.tanim, ...(K_GORSEL.rolYama || {}) } : PT.tanim, varliklar, gorsel };
}
const varlikOzet = (page) => page.evaluate(() => Object.fromEntries(Object.entries(YZ.manifest().varliklar).map(([k, v]) => [k, v.boyut + ':' + v.ozet])));
/** Clicks the button and saves the downloaded file to the target → {yol, bayt, sn, tepe} */
async function kaydetIndir(o, dugme, hedef) {
  o.tepeSifirla(); const t0 = Date.now();
  const [d] = await Promise.all([o.page.waitForEvent('download', { timeout: 900000 }), dugme.click()]);
  const ad = d.suggestedFilename(); await d.saveAs(hedef);
  const sn = +((Date.now() - t0) / 1000).toFixed(1), tepe = o.tepe();
  return { ad, yol: hedef, bayt: fs.statSync(hedef).size, sn, tepe };
}

/** The "Save as" (showSaveFilePicker) path: the real dialog cannot be driven in a headless browser, so a MOCK handle is used — the file
 *  streams to the writer chunk by chunk (no Blob is built); returns the total bytes written. The real dialog and real disk writes are NOT covered by this test. */
async function seciciIle(o, dugme, durumSec) {
  await o.page.evaluate(() => { window.__yzYazilan = { bayt: 0, parca: 0, ad: null, kapandi: false };
    window.showSaveFilePicker = async (sec) => { window.__yzYazilan.ad = sec && sec.suggestedName; return { name: sec && sec.suggestedName, createWritable: async () => ({ write: async (x) => { window.__yzYazilan.bayt += typeof x === 'string' ? new Blob([x]).size : (x.size != null ? x.size : x.byteLength); window.__yzYazilan.parca++; }, close: async () => { window.__yzYazilan.kapandi = true; } }) }; }; });
  const t0 = Date.now(); o.tepeSifirla();
  await dugme.click(); await bekleMetin(o.page.locator(durumSec), /Kaydedildi|iptal|dolu|hata|Failed/i, 900000);
  const r = await o.page.evaluate(() => { const y = window.__yzYazilan; window.showSaveFilePicker = undefined; return y; });
  return { ...r, sn: +((Date.now() - t0) / 1000).toFixed(1), tepe: o.tepe() };
}

/* ───────────── 1) standalone kernel: no language model → pack → file with the model → + vision part → file with model and vision part ───────────── */
async function bolumCekirdek() {
  bolumBasla('cekirdek');
  // corrupt / truncated / unrelated files
  const bozuk = path.join(CAL, path.basename(P2)), yarimDizin = path.join(CAL, 'yarim'), yarim = path.join(yarimDizin, path.basename(P2)), ilgisiz = path.join(CAL, 'holiday-photo.bin'), adsiz = path.join(CAL, 'download (1).bin');
  fs.mkdirSync(yarimDizin, { recursive: true });
  const p2Boyut = fs.statSync(P2).size, bozukKonum = Math.floor(p2Boyut / 2) + 1, yarimBoyut = Math.min(10 << 20, Math.floor(p2Boyut / 2));
  fs.copyFileSync(P2, bozuk); { const fd = fs.openSync(bozuk, 'r+'); const b = Buffer.alloc(1); fs.readSync(fd, b, 0, 1, bozukKonum); b[0] ^= 0x01; fs.writeSync(fd, b, 0, 1, bozukKonum); fs.closeSync(fd); }   // a single bit
  { const fd = fs.openSync(P2, 'r'), b = Buffer.alloc(yarimBoyut); fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd); fs.writeFileSync(yarim, b); }
  fs.writeFileSync(ilgisiz, crypto.randomBytes(3 << 20));
  fs.copyFileSync(P2, adsiz);   // a renamed part (the browser added "(1)" / the extension changed)
  const hafifBayt = fs.statSync(HAFIF).size, eksikRe = new RegExp('Eksik parça: .*' + esc(path.basename(P1)) + '[\\s\\S]*Eksik parça: .*' + esc(path.basename(P2))), eksikP2 = new RegExp('Eksik parça: .*' + esc(path.basename(P2)));

  let o = await ac(HAFIF);
  const { page } = o;
  olc('acilisSn', +(o.hazirMs / 1000).toFixed(1));
  dene('no-LLM file: opened, no language model, the other three roles are there', !(await llmVar(page)) && await page.evaluate(() => { const r = YZ.durum().roller; return r.embed.var && r.imgEmbed.var && r.ocr.var; }));
  const taban = await varlikOzet(page);
  const hata0 = await page.evaluate(async () => { const o2 = {}; for (const [ad, f] of [['sohbet', () => YZ.sohbet('Merhaba')], ['cikar', () => YZ.cikar('a', { type: 'object', properties: { a: { type: 'string' } } })], ['gor', () => { const c = document.createElement('canvas'); c.width = c.height = 40; return YZ.gor(c, 'ne var?'); }]]) { try { await f(); o2[ad] = 'RAN'; } catch (e) { o2[ad] = e.kod + ': ' + e.message; } } return o2; });
  dene('no-LLM file: sohbet / cikar / gor give the Turkish message "language model not installed + how to add one"', ['sohbet', 'cikar', 'gor'].every((k) => /^LLM_MODEL_YOK: Dil modeli bu dosyada kurulu değil/.test(hata0[k]) && /Dil modeli ekle/.test(hata0[k]) && /yzpaket\.json/.test(hata0[k])), hata0.sohbet.slice(0, 160));
  const dm = await page.evaluate(async () => {   // functions that need no language model
    const s = await YZ.siniflandir(['ŞUBAT AYI ELEKTRİK FATURASI ÖDEMESİ'], ['fatura', 'maaş'], { aciklamalar: { fatura: 'elektrik, su faturası ödemesi', 'maaş': 'maaş, ücret ödemesi' } });
    const e = await YZ.esle(['AHMET YILMAZ'], ['Yılmaz Ahmet', 'Mehmet Kaya'], { k: 1 }), y = await YZ.yonlendir('kredi kartı borcumu ödemek istiyorum', [{ ad: 'kart', ornekler: ['kredi kartı ödemesi', 'kart borcu'] }, { ad: 'eft', ornekler: ['havale göndermek', 'eft yapmak'] }]);
    const k = await YZ.kumele(['elektrik faturası', 'su faturası', 'maaş ödemesi', 'ücret bordrosu'], { k: 2 });
    const m = await YZ.ogret('paket-e2e', [['elektrik faturası', 'f'], ['su faturası', 'f'], ['doğalgaz faturası', 'f'], ['telefon faturası', 'f'], ['maaş ödemesi', 'm'], ['ücret bordrosu', 'm'], ['aylık maaş', 'm'], ['personel maaşı', 'm']].map(([metin, etiket]) => ({ metin, etiket })));
    const h = await YZ.hat({ ad: 'd', adimlar: [{ tur: 'siniflandir', girdi: 'a', cikti: 'k', model: 'paket-e2e' }] }).calistir([{ a: 'internet faturası' }]);
    const c = document.createElement('canvas'); c.width = 224; c.height = 224; c.getContext('2d').fillRect(20, 20, 100, 60); const g = await YZ.gorselGom(c);
    const imza = YZ.imza ? Object.keys(YZ.imza).length : 0;
    return { sinif: s[0].etiket, esle: e[0][0] && e[0][0].i, yon: y.ad, kume: k.length, ogret: m.n, hat: h[0] && h[0].k, gorselBoyut: (Array.isArray(g) ? g[0] : g).length, gorselBeklenen: YZ.manifest().roller.imgEmbed.boyut, imza };
  });
  dene('no-LLM file: classification, matching, routing, clustering, teaching, pipeline, image embedding and the signature-gallery API work without a language model', dm.sinif === 'fatura' && dm.esle === 0 && dm.yon === 'kart' && dm.kume === 2 && dm.ogret === 8 && dm.hat === 'f' && dm.gorselBoyut === dm.gorselBeklenen && dm.imza > 0, dm);

  // Status tab: the panel is visible
  await page.click('[data-sekme="durum"]'); await page.waitForSelector('[data-panel="durum"]:not([hidden])');
  const D = '[data-panel="durum"] [data-yz-paket]', girdi = page.locator(D + ' input[data-is="paket-dosya"]');
  dene('the "Dil modeli ekle" (add a language model) panel is visible in the Status tab', await page.locator(D + ' [data-is="paket-sec"]').isVisible() && /Dil modeli ekle/.test(await page.locator(D + ' h3').first().textContent()) && /dil modeli yok/.test(await page.locator(D + ' [data-is="paket-kurulu"]').textContent()));
  const temizle = () => page.locator(D + ' [data-is="paket-temizle"]').click();
  // (0) drag and drop: only the definition file is dropped → two parts missing
  { const dt = await page.evaluateHandle(([ad, metin]) => { const d = new DataTransfer(); d.items.add(new File([metin], ad, { type: 'application/json' })); return d; }, [path.basename(TANIM), fs.readFileSync(TANIM, 'utf8')]);
    await page.locator(D + ' [data-is="paket-birak"]').dispatchEvent('drop', { dataTransfer: dt });
    await bekleDurum(page, D + ' [data-is="paket-durum"]', eksikRe, 20000);
    dene('drag and drop (synthetic drop event): the definition file was taken, the missing parts were listed', true, (await panelDurum(page, D)).replace(/\n/g, ' | ').slice(0, 120)); await temizle(); }
  // (a) no definition
  await girdi.setInputFiles([P1, P2]); await bekleDurum(page, D + ' [data-is="paket-durum"]', /tanım dosyası seçilmedi/);
  dene('error: parts without the definition file → "Paket tanım dosyası seçilmedi"', true, (await panelDurum(page, D)).slice(0, 140)); await temizle();
  // (b) unrelated file + definition
  await girdi.setInputFiles([TANIM, ilgisiz]); await bekleDurum(page, D + ' [data-is="paket-durum"]', eksikRe);
  dene('error: unrelated file → the table says "bu pakete ait değil" (not part of this pack), two parts reported missing', /bu pakete ait değil/.test(await page.locator(D + ' [data-is="paket-tablo"]').textContent()), (await panelDurum(page, D)).replace(/\n/g, ' | ').slice(0, 200)); await temizle();
  // (c) truncated part
  await girdi.setInputFiles([TANIM, P1, yarim]); await bekleDurum(page, D + ' [data-is="paket-durum"]', /yarım inmiş/);
  dene('error: truncated part (right name, size too small) → "eksik ya da yarım inmiş … yeniden indirin" (incomplete download, download again)', !(await llmVar(page)), (await panelDurum(page, D)).replace(/\n/g, ' | ').slice(0, 220)); await temizle();
  // (d) missing part → then a corrupt part → then the right part (added one by one, renamed file)
  await girdi.setInputFiles([P1, TANIM]); await bekleDurum(page, D + ' [data-is="paket-durum"]', eksikP2);
  dene('error: missing part → "Eksik parça: …" naming the second part', !(await llmVar(page)), (await panelDurum(page, D)).replace(/\n/g, ' | ').slice(0, 160));
  let t0 = Date.now();
  await girdi.setInputFiles([bozuk]); await bekleDurum(page, D + ' [data-is="paket-durum"]', /içerik bozuk/);
  dene('error: a part with one flipped bit → caught by the SHA-256 verification, the model was not activated, nothing was written to the store', !(await llmVar(page)) && (await page.evaluate(() => YZ.depo.liste())).length === 0, { ileti: (await panelDurum(page, D)).slice(0, 200), sn: +((Date.now() - t0) / 1000).toFixed(1) });
  // the right part under another name (recognised by its size)
  o.tepeSifirla(); t0 = Date.now(); const js0 = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : 0);
  let jsTepe = 0; const jsZ = setInterval(async () => { try { jsTepe = Math.max(jsTepe, await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : 0)); } catch (e) { /* */ } }, 400);
  await girdi.setInputFiles([adsiz]); await bekleDurum(page, D + ' [data-is="paket-durum"]', /eklendi ve etkin/);
  clearInterval(jsZ);
  const birlesSn = +((Date.now() - t0) / 1000).toFixed(1), birlesTepe = o.tepe();
  dene('parts added one by one and from a renamed file → verified, joined, the llm role is active immediately', await llmVar(page), (await panelDurum(page, D)).slice(0, 200));
  olc('birlestirme', { sn: birlesSn, tepeRssMB: birlesTepe, jsYiginMB: { once: MiB(js0), tepe: MiB(jsTepe) }, not: 'part 1 had already been verified once; this time covers verifying part 1 + part 2 (' + MiB(K_MODEL.boyut) + ' MiB) + writing to the store' });
  dene('the JS heap did not take the file in while joining (peak growth < 64 MiB)', jsTepe - js0 < (64 << 20), { onceMiB: MiB(js0), tepeMiB: MiB(jsTepe) });
  const depo1 = await page.evaluate(async () => (await YZ.depo.liste()).map((x) => x.ad + ':' + x.boyut + ':' + x.ozet));
  dene('the joined model in the store: size and yz16 digest equal those in the pack definition', depo1.some((x) => x === K_MODEL.varlik + ':' + K_MODEL.boyut + ':' + K_MODEL.ozet), depo1);
  // chat (through the UI)
  await page.click('[data-sekme="sohbet"]'); await page.waitForSelector('[data-panel="sohbet"]:not([hidden])');
  t0 = Date.now();
  await page.locator('[data-panel="sohbet"] .yazma textarea').first().fill("Türkiye'nin başkenti neresidir? Tek cümleyle yanıtla.");
  await page.locator('[data-panel="sohbet"] .yazma textarea').first().press('Enter');
  await bekleMetin(page.locator('[data-panel="sohbet"] .mesaj.asistan').last(), /Ankara/i, 300000);
  dene('Chat tab: a reply came right after the pack was added ("Ankara")', true, { sn: +((Date.now() - t0) / 1000).toFixed(1) });
  // save #1 → file with the language model
  await page.click('[data-sekme="durum"]');
  const adStandart = `YZ_Cekirdek_v${SURUM}_Standart.html`, adTam = `YZ_Cekirdek_v${SURUM}_Tam.html`;
  dene('panel: the "Tek dosya olarak kaydet" (save as one file) part opened, target name ' + adStandart, (await page.locator(D + ' [data-is="paket-kayit-not"]').textContent()).includes(adStandart));
  const s1 = await kaydetIndir(o, page.locator(D + ' [data-is="paket-kaydet"]'), path.join(CAL, 'kopya_Standart.html'));
  dene('save #1: a single file with the language model was downloaded (' + MiB(s1.bayt) + ' MiB)', s1.ad === adStandart && s1.bayt > hafifBayt + K_MODEL.boyut, { ad: s1.ad, bayt: s1.bayt });
  olc('kaydet1', { sn: s1.sn, bayt: s1.bayt, MiB: MiB(s1.bayt), tepeRssMB: s1.tepe });
  let s2 = null;
  if (GORSEL) {
    // vision part (definition + .gorsel) → save #2, #3 (back to back)
    await girdi.setInputFiles([GORSEL, TANIM]); await bekleDurum(page, D + ' [data-is="paket-durum"]', /eklendi ve etkin \(görsel ekiyle\)/);
    dene('the vision part was added later (definition + .gorsel) → the role has an mmproj', await page.evaluate(() => !!YZ.manifest().roller.llm.mmproj && YZ.durum().roller.llm.var), (await panelDurum(page, D)).slice(0, 160));
    s2 = await kaydetIndir(o, page.locator(D + ' [data-is="paket-kaydet"]'), path.join(CAL, 'kopya_Tam.html'));
    dene('save #2 (second full save in a row, ' + MiB(s2.bayt) + ' MiB): no "Failed to fetch", the file was downloaded', s2.ad === adTam && s2.bayt > s1.bayt + K_GORSEL.boyut, { ad: s2.ad, bayt: s2.bayt, durum: (await page.locator(D + ' [data-is="paket-kayit-durum"]').textContent()).slice(0, 120) });
    olc('kaydet2', { sn: s2.sn, bayt: s2.bayt, MiB: MiB(s2.bayt), tepeRssMB: s2.tepe });
  } else console.log('  note: the pack has no vision part (.gorsel) next to its definition; the vision checks are left out');
  const son = s2 || s1, sonAd = s2 ? adTam : adStandart;
  const s3 = await kaydetIndir(o, page.locator(D + ' [data-is="paket-kaydet"]'), path.join(CAL, 'kopya_3.html'));
  dene('save #3 (another one in a row): downloaded again, same size as the previous save', s3.bayt === son.bayt, { bayt: s3.bayt });
  olc('kaydet3', { sn: s3.sn, tepeRssMB: s3.tepe }); fs.unlinkSync(s3.yol);
  const s4 = await seciciIle(o, page.locator(D + ' [data-is="paket-kaydet"]'), D + ' [data-is="paket-kayit-durum"]');
  dene('save #4, the "Save as" path (mock handle): the file was written as a stream, byte count equal to the download path', s4.kapandi && s4.bayt === son.bayt && s4.ad === sonAd, { bayt: s4.bayt, parca: s4.parca, ad: s4.ad });
  olc('kaydet4Secici', { sn: s4.sn, tepeRssMB: s4.tepe });
  // is the panel in the Embed tab too
  await page.click('[data-sekme="gom"]'); await page.waitForSelector('[data-panel="gom"]:not([hidden])');
  dene('the same panel is in the Embed tab too', await page.locator('[data-panel="gom"] [data-yz-paket] [data-is="paket-kaydet"]').count() === 1);
  // after a page reload: the role is gone, the pack in the store is activated with one click
  await page.reload({ waitUntil: 'commit' }); await page.waitForFunction(() => window.YZ && YZ.durum && YZ.durum().hazir, null, { timeout: 300000 });
  const yeniden0 = await llmVar(page);
  await page.click('[data-sekme="durum"]'); await page.locator(D + ' [data-is="paket-etkin"]').click(); await bekleDurum(page, D + ' [data-is="paket-durum"]', /etkinleştirildi/);
  dene('after a page reload the language model is off; "activate the language model added earlier" brought it back from the store (no file selection)', !yeniden0 && await llmVar(page) && await page.evaluate(() => !!YZ.manifest().roller.llm.mmproj) === !!GORSEL);
  dene('no-LLM session: no page error, no external request', !o.hatalar.length && !o.engellenen.length, { hatalar: o.hatalar, engellenen: o.engellenen });
  await o.kapat();

  // fresh browser: the file with the language model
  bolumBasla('cekirdek-kopya-standart');
  o = await ac(s1.yol); olc('acilisSn', +(o.hazirMs / 1000).toFixed(1));
  await yetenekler(o, beklenenYap(taban, false));
  dene('no page error, no external request', !o.hatalar.length && !o.engellenen.length, { hatalar: o.hatalar, engellenen: o.engellenen });
  await o.kapat(); if (!process.env.YZ_SAKLA) fs.unlinkSync(s1.yol);
  if (s2) {
    bolumBasla('cekirdek-kopya-tam');
    o = await ac(s2.yol); olc('acilisSn', +(o.hazirMs / 1000).toFixed(1));
    await yetenekler(o, beklenenYap(taban, true));
    dene('no page error, no external request', !o.hatalar.length && !o.engellenen.length, { hatalar: o.hatalar, engellenen: o.engellenen });
    await o.kapat(); if (!process.env.YZ_SAKLA) fs.unlinkSync(s2.yol);
  }
  [bozuk, yarim, ilgisiz, adsiz].forEach((f) => { try { fs.unlinkSync(f); } catch (e) { /* */ } });
}

/* ───────────── 2) kernel embedded in a tool: tool without a language model → pack (from the chat window) → tool file with the language model ─────────────
 * The tool is the synthetic fixture test/fixtures/hosts/demo-tool_v1.0.0.html; the kernel is embedded into it here, together with the demo add-on. */
async function bolumArac() {
  bolumBasla('arac');
  const OZGUN = path.join(EVLER, 'demo-tool_v1.0.0.html'), KAYIT = fs.readFileSync(path.join(EVLER, 'demo-addon.js'), 'utf8');
  const dosya = path.join(CAL, 'demo-tool_v1.1.0_YZ_Hafif.html'), yanlis = path.join(CAL, 'plain_YZ_ince.html'), hedef = 'demo-tool_v1.1.0_YZ.html', gorsel = !!GORSEL;
  // preparation: embed the no-LLM kernel into the fixture tool (with its add-on; motorlar:['llm'] puts the LLM runtime in although no role uses it yet),
  // and thinly into another host (the "wrong file")
  let o = await ac(HAFIF);
  await o.page.evaluate(KAYIT);
  await o.page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.setAttribute('data-test-ev', ''); i.style.display = 'none'; document.body.appendChild(i); });
  for (const [ev, cikti, secenekler] of [[OZGUN, dosya, { mod: 'tam', eklenti: 'oto', motorlar: ['llm'] }], [path.join(EVLER, 'plain.html'), yanlis, { mod: 'ince' }]]) {
    await o.page.locator('input[data-test-ev]').setInputFiles(ev);
    const [d] = await Promise.all([o.page.waitForEvent('download', { timeout: 900000 }), o.page.evaluate((s) => { YZ.gomucu.gom(document.querySelector('input[data-test-ev]').files[0], { ...s, kaydet: true, secici: false }); }, secenekler)]);
    await d.saveAs(cikti);
  }
  dene('preparation: the no-LLM kernel was embedded into the fixture tool together with its add-on (' + MiB(fs.statSync(dosya).size) + ' MiB)', fs.statSync(dosya).size > fs.statSync(HAFIF).size * 0.9 && !o.hatalar.length, { hatalar: o.hatalar });
  await o.kapat();

  o = await ac(dosya); const { page } = o;
  olc('acilisSn', +(o.hazirMs / 1000).toFixed(1));
  dene('tool: opened, no language model; the engine runtime is in the file', !(await llmVar(page)) && await page.evaluate(() => YZ.varlik.var('rt/llm/worker.js')));
  const taban = await varlikOzet(page);
  // chat button → window → "Dil modeli ekle" panel
  await page.locator('button.yuzen-dugme').first().click();
  const S = '.pencere-panel [data-yz-paket]';
  await page.waitForSelector(S + ' [data-is="paket-sec"]', { timeout: 20000 });
  await page.waitForTimeout(2500);   // an add-on may rebuild the chat window with its own settings; the window must stay open
  dene('the chat window stayed open: the "language model not installed" explanation + the "Dil modeli ekle" panel', await page.locator(S + ' [data-is="paket-sec"]').isVisible() && /Dil modeli bu dosyada kurulu değil/.test(await page.locator('.pencere-panel [data-model-yok]').first().textContent()));
  o.tepeSifirla(); let t0 = Date.now();
  await page.locator(S + ' input[data-is="paket-dosya"]').setInputFiles(gorsel ? [P2, GORSEL, TANIM, P1] : [P2, TANIM, P1]);   // all at once, in mixed order
  await bekleDurum(page, S + ' [data-is="paket-durum"]', /eklendi ve etkin/);
  const birlesSn = +((Date.now() - t0) / 1000).toFixed(1);
  dene('the pack (mixed order, one selection) was added → llm active' + (gorsel ? ', with the vision part' : ''), await llmVar(page) && (await page.evaluate(() => !!YZ.manifest().roller.llm.mmproj)) === gorsel, (await panelDurum(page, S)).slice(0, 180));
  olc('birlestirme', { sn: birlesSn, tepeRssMB: o.tepe() });
  const sb = await page.evaluate(async () => { const t = performance.now(); const r = await YZ.sohbet([{ rol: 'kullanici', icerik: "Türkiye'nin başkenti neresidir? Tek cümleyle yanıtla." }], { azamiToken: 48, sicaklik: 0 }); return { metin: r.metin, sn: +((performance.now() - t) / 1000).toFixed(1) }; });
  dene('chat works inside the tool ("Ankara")', /Ankara/i.test(sb.metin), sb);
  // wrong tool file → Turkish error; right file → save
  const kayitBolumu = page.locator(S + ' [data-is="paket-kayit"]');
  dene('save part: the tool\'s own file is asked for first, the button is disabled', await kayitBolumu.isVisible() && await page.locator(S + ' [data-is="paket-kaydet"]').isDisabled() && (await page.locator(S + ' [data-is="paket-kayit-not"]').textContent()).includes(hedef));
  await page.locator(S + ' input[data-is="paket-ev"]').setInputFiles(yanlis);
  await bekleDurum(page, S + ' [data-is="paket-kayit-durum"]', /başka bir araca ait/);
  const yanlis1 = (await page.locator(S + ' [data-is="paket-kayit-durum"]').textContent()).slice(0, 160), kapali1 = await page.locator(S + ' [data-is="paket-kaydet"]').isDisabled();
  await page.locator(S + ' input[data-is="paket-ev"]').setInputFiles(OZGUN);
  await bekleDurum(page, S + ' [data-is="paket-kayit-durum"]', /YZ eklentisi yok/);
  dene('error: another tool\'s file ("başka bir araca ait") and a file without an embedding ("YZ eklentisi yok") give a Turkish message, the button stays disabled', kapali1 && await page.locator(S + ' [data-is="paket-kaydet"]').isDisabled(), [yanlis1, (await page.locator(S + ' [data-is="paket-kayit-durum"]').textContent()).slice(0, 160)]);
  await page.locator(S + ' input[data-is="paket-ev"]').setInputFiles(dosya);
  await bekleEtkin(page.locator(S + ' [data-is="paket-kaydet"]'));
  const s1 = await kaydetIndir(o, page.locator(S + ' [data-is="paket-kaydet"]'), path.join(CAL, hedef));
  dene('save #1: ' + hedef + ' was downloaded (' + MiB(s1.bayt) + ' MiB)', s1.ad === hedef && s1.bayt > fs.statSync(dosya).size + K_MODEL.boyut, { ad: s1.ad, bayt: s1.bayt });
  olc('kaydet1', { sn: s1.sn, bayt: s1.bayt, MiB: MiB(s1.bayt), tepeRssMB: s1.tepe });
  const s2 = await kaydetIndir(o, page.locator(S + ' [data-is="paket-kaydet"]'), path.join(CAL, 'ikinci_' + hedef));
  dene('save #2 (in a row): downloaded again, same size', s2.bayt === s1.bayt, { bayt: s2.bayt, durum: (await page.locator(S + ' [data-is="paket-kayit-durum"]').textContent()).slice(0, 100) });
  olc('kaydet2', { sn: s2.sn, tepeRssMB: s2.tepe }); fs.unlinkSync(s2.yol);
  const s3 = await seciciIle(o, page.locator(S + ' [data-is="paket-kaydet"]'), S + ' [data-is="paket-kayit-durum"]');
  dene('save #3, the "Save as" path (mock handle): the tool file was written as a stream, same byte count', s3.kapandi && s3.bayt === s1.bayt && s3.ad === hedef, { bayt: s3.bayt, parca: s3.parca, ad: s3.ad });
  olc('kaydet3Secici', { sn: s3.sn, tepeRssMB: s3.tepe });
  dene('tool session: no page error; neither the kernel nor the add-on made an external request', !o.hatalar.length && !o.engellenen.length, { hatalar: o.hatalar, engellenen: [...new Set(o.engellenen)].slice(0, 6) });
  await o.kapat();

  bolumBasla('arac-kopya');
  // host bytes: removing the embedding from the produced file must give back the original tool file
  const sokulen = path.join(CAL, 'sokulen.html');
  execFileSync(process.execPath, [path.join(KOK, 'embedder', 'embed-cli.mjs'), 'cikar', '--ev', s1.yol, '--cikti', sokulen], { maxBuffer: 1 << 26 });
  dene('removing the embedding from the produced file gives back the original tool file byte for byte', (await sha256Dosya(sokulen)) === (await sha256Dosya(OZGUN)), path.basename(OZGUN)); fs.unlinkSync(sokulen);
  o = await ac(s1.yol); olc('acilisSn', +(o.hazirMs / 1000).toFixed(1));
  const ev = await o.page.evaluate(async () => { await DemoHost.ready; const oz = await DemoHost.snapshot(), g = JSON.parse(document.querySelector('script[data-yz-gomme]').textContent), e = (g.eklentiler || [])[0] || {};
    return { ok: oz.protectedOk === true && oz.versionTag === 'v1.1.0' && oz.plugins.join() === 'ai@1.1.0' && !!document.querySelector('script[data-yz-eklenti="demo"]') && e.ad === 'demo' && e.surum === '1.1.0' && (g.yamalar || []).length === 3 && g.roller.includes('llm'), eklenti: e, yama: (g.yamalar || []).length, roller: g.roller, baslik: document.title }; });
  dene('the host tool and its add-on work (digest check of the protected node, version 1.1.0, 3 patches recorded, llm among the embedded roles)', ev.ok, ev);
  await yetenekler(o, beklenenYap(taban, gorsel));
  dene('no page error; neither the kernel nor the add-on made an external request', !o.hatalar.length && !o.engellenen.length, { hatalar: o.hatalar, engellenen: [...new Set(o.engellenen)].slice(0, 6) });
  await o.kapat(); if (!process.env.YZ_SAKLA) [s1.yol, dosya, yanlis].forEach((f) => { try { fs.unlinkSync(f); } catch (e) { /* */ } });
}

(async () => {
  const istenen = process.argv.slice(2).filter((a) => !a.startsWith('--')), bolumler = istenen.length ? istenen : ['cekirdek', 'arac'];
  console.log('kernel without a language model: ' + path.basename(HAFIF) + ' (' + MiB(fs.statSync(HAFIF).size) + ' MiB)\npack: ' + PAKET + ' — model ' + MiB(K_MODEL.boyut) + ' MiB in ' + PARCALAR.length + ' parts' + (GORSEL ? ', vision part ' + MiB(K_GORSEL.boyut) + ' MiB' : ', no vision part') + '\nworking directory: ' + CAL);
  try {
    if (bolumler.includes('cekirdek')) { await bolumCekirdek(); kaydet(); }
    if (bolumler.includes('arac')) { await bolumArac(); kaydet(); }
  } catch (e) { console.error('UNEXPECTED ERROR:', e); if (B) dene('unexpected error', false, String(e && e.stack || e).slice(0, 600)); kaydet(); process.exitCode = 2; }
  kaydet();
  console.log('\nSUMMARY: ' + defter.ozet.gecti + ' passed, ' + defter.ozet.kaldi + ' failed → ' + path.relative(process.cwd(), SONUC));
  process.exit(process.exitCode || (defter.ozet.kaldi ? 1 : 0));   // a browser process left open on an error path must not keep node hanging
})();
