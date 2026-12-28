#!/usr/bin/env node
/* YZ Çekirdek — end-to-end test (Playwright Chromium, file://, network off).
 *
 *   node core/build/build.mjs               # build first (full "tam" + thin "ince" files into dist/)
 *   node test/e2e.cjs [--dist=<dir>]        # result: test/out/sonuc.json + test/out/shots/*.png; exit code 0 = everything passed
 *
 * Rules: every context is offline; every request other than the document ITSELF is aborted and counted (expected: 0). blob:/data:
 * requests are in-memory; if they reach the route they are let through and counted separately. The dev models are toy/random models, so
 * the MECHANICS are tested (format, streaming, cancellation, sizes, norms, persistence…), not answer QUALITY. OCR is real tesseract,
 * so Turkish text is matched literally. The UI is located by its Turkish texts, hence every context uses the locale tr-TR.
 *
 * Environment: YZ_DIST=<dir>   directory holding the built YZ_Cekirdek_v<version>.html / …_ince.html (default: <repo>/dist; same as --dist=)
 *              YZ_BOLUM=13,14  run only the sections whose name starts with those numbers (sections 1–11 share one page; 12–14 can run alone)
 *              YZ_SAKLA=1      keep the generated copies under test/out/kopyalar (default: a temp directory, removed at the end)
 *              AYRINTI=1       print the detail object of passing checks too
 * Embedding targets are the synthetic host pages in test/fixtures/hosts/ (see make-fixtures.mjs there). */
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url'), { execFileSync } = require('child_process');

const KOK = path.resolve(__dirname, '..');
const SURUM = /YZ_SURUM\s*=\s*'([^']+)'/.exec(fs.readFileSync(path.join(KOK, 'core', 'version.js'), 'utf8'))[1];
const DIST = path.resolve(((process.argv.find((a) => a.startsWith('--dist=')) || '').slice(7)) || process.env.YZ_DIST || path.join(KOK, 'dist'));
const TAM = path.join(DIST, `YZ_Cekirdek_v${SURUM}.html`);
const INCE = path.join(DIST, `YZ_Cekirdek_v${SURUM}_ince.html`);
const CIKTI = path.join(__dirname, 'out');                      // git-ignored
const SHOTS = path.join(CIKTI, 'shots');
const SAKLA = process.env.YZ_SAKLA === '1';
const GECICI = SAKLA ? path.join(CIKTI, 'kopyalar') : fs.mkdtempSync(path.join(os.tmpdir(), 'yz-e2e-'));
fs.mkdirSync(GECICI, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true });

const EVLER = path.join(__dirname, 'fixtures', 'hosts');
const EKLENTI_KAYIT = fs.readFileSync(path.join(EVLER, 'demo-addon.js'), 'utf8');   // registration script of the demo add-on
// The kernel may add exactly one global (YZ) plus, in builds that have it, its English alias object (LocalAI).
const tekGlobal = (l) => l.includes('YZ') && l.every((g) => g === 'YZ' || g === 'LocalAI');

/* ---------------------------------------------------------------- result collector */
const sonuclar = [], olcum = {}, notlar = [];
let bolumAd = '';
function dene(ad, ok, ayrinti) {
  sonuclar.push({ bolum: bolumAd, ad, ok: !!ok, ayrinti: ok ? undefined : ayrinti });
  const ek = ayrinti === undefined || (ok && !process.env.AYRINTI) ? '' : '  → ' + (typeof ayrinti === 'string' ? ayrinti : JSON.stringify(ayrinti)).slice(0, 900);
  console.log((ok ? '  PASS  ' : '  FAIL  ') + ad + ek);
}
function atla(ad, neden) { sonuclar.push({ bolum: bolumAd, ad, ok: false, atlandi: true, ayrinti: neden }); console.log('  SKIP  ' + ad + '  → ' + neden); }
const YALNIZ = (process.env.YZ_BOLUM || '').split(',').map((x) => x.trim()).filter(Boolean);   // YZ_BOLUM=13,14 → only those sections (a development convenience; leave empty for a full run)
async function bolum(ad, fn) {
  if (YALNIZ.length && YALNIZ.indexOf(String(parseInt(ad, 10))) < 0) return;
  bolumAd = ad; console.log('\n== ' + ad);
  const t = Date.now();
  try { await fn(); } catch (e) { dene(ad + ' (unexpected error)', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
  console.log('   (' + ((Date.now() - t) / 1000).toFixed(1) + ' sn)');
}
const esit = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------------------------------------------------------------- browser helpers */
let tarayici;
const tumKesilen = [], tumIc = { n: 0 };
async function baglamAc(sec = {}) {
  const ctx = await tarayici.newContext({ viewport: { width: 1360, height: 860 }, locale: 'tr-TR', acceptDownloads: true });
  await ctx.setOffline(true);
  const g = { belge: [], kesilen: [], ic: 0, hatalar: [] };
  await ctx.route('**/*', (route) => {
    const r = route.request(), u = r.url();
    if (/^(blob|data):/.test(u)) { g.ic++; tumIc.n++; return route.continue(); }
    let ustCerceve = false; try { ustCerceve = r.frame().parentFrame() === null; } catch (e) { /* service worker etc. */ }
    if (r.isNavigationRequest() && ustCerceve && u.startsWith('file:')) { g.belge.push(u); return route.continue(); }
    g.kesilen.push(r.resourceType() + ' ' + u.slice(0, 200)); tumKesilen.push(u.slice(0, 200));
    return route.abort();
  });
  // The real "save as" dialog cannot be driven in headless Chromium: let the embedder fall back to its download path (Blob + <a download>).
  await ctx.addInitScript(() => {
    try { window.showSaveFilePicker = undefined; } catch (e) { /* ignore */ }
    const i = setInterval(() => {
      if (!window.__yzArayuzMs && document.querySelector('[data-yz-arayuz="uygulama"]')) window.__yzArayuzMs = performance.now();
      if (window.YZ && window.YZ.hazir && !window.__yzBagli) { window.__yzBagli = 1; window.YZ.hazir.then(() => { window.__yzHazirMs = performance.now(); }); }
      if (window.__yzHazirMs && (window.__yzArayuzMs || performance.now() - window.__yzHazirMs > 3000)) clearInterval(i);
    }, 1);
  });
  return { ctx, g, kapat: () => ctx.close() };
}
async function sayfaAc(B, dosya, sec = {}) {
  const page = await B.ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') B.g.hatalar.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => B.g.hatalar.push('pageerror: ' + String(e.message).slice(0, 300)));
  const t0 = Date.now();
  await page.goto(pathToFileURL(dosya).href, { waitUntil: 'commit', timeout: 0 });
  if (sec.hazir !== false) {
    await page.waitForFunction(() => window.YZ && window.YZ.durum && window.YZ.durum().hazir && window.__yzHazirMs, null, { timeout: 180000, polling: 25 });
    page.yzSure = { duvarMs: Date.now() - t0, hazirMs: Math.round(await page.evaluate(() => window.__yzHazirMs)) };
  }
  return page;
}
function rssMB(pid) { try { return Math.round(+(/^Rss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8')) || [0, 0])[1] / 1024); } catch (e) { return null; } }
/** RSS of the open renderer processes. Only the measured page should be open at the time of measurement. */
async function isleyiciRss() {
  if (process.platform !== 'linux') return null;
  const s = await tarayici.newBrowserCDPSession();
  try {
    const { processInfo } = await s.send('SystemInfo.getProcessInfo');
    const l = processInfo.filter((p) => p.type === 'renderer').map((p) => rssMB(p.id)).filter((x) => x != null).sort((a, b) => b - a);
    return { enBuyukMB: l[0] || 0, toplamMB: l.reduce((a, b) => a + b, 0), surec: l.length };
  } finally { await s.detach().catch(() => {}); }
}
const kokJs = '(document.querySelector(\'[data-yz-arayuz="uygulama"]\').shadowRoot)';
const sekme = async (page, id) => { await page.click(`[data-sekme="${id}"]`); await page.waitForSelector(`[data-panel="${id}"]:not([hidden])`); };
async function indir(page, tetik, hedef, zamanAsimi = 300000) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: zamanAsimi }), tetik()]);
  await d.saveAs(hedef);
  return d.suggestedFilename();
}
/** Test image with Turkish text (PNG): drawn from HTML in a separate page without network. */
async function gorselUret(satirlar, sec = {}) {
  const ctx = await tarayici.newContext({ viewport: { width: sec.en || 760, height: sec.boy || 60 + satirlar.length * 46 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.setContent(`<body style="margin:0;background:#fff;color:#000;font:${sec.punto || 24}px Arial, 'Liberation Sans', sans-serif"><div style="padding:24px 28px;line-height:1.9">${satirlar.map((s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join('<br>')}</div></body>`);
  const png = await p.screenshot({ type: 'png' });
  await ctx.close();
  return png;
}
/** Fake clipboard event in the page: "pastes" the image at document level (the ClipboardEvent that Ctrl+V produces). */
const yapistir = (page, pngB64, kokSecici, hedefSecici) => page.evaluate(({ b64, kokSecici, hedefSecici }) => {
  const bayt = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const dt = new DataTransfer(); dt.items.add(new File([bayt], 'ekran.png', { type: 'image/png' }));
  const kok = document.querySelector(kokSecici).shadowRoot;
  const hedef = hedefSecici ? kok.querySelector(hedefSecici) : document.body;
  hedef.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true }));
}, { b64: pngB64, kokSecici, hedefSecici });

const OCR_SATIR = ['T.C. ÖRNEK BANKASI A.Ş.', 'Müşteri hesap özeti', 'Şube: Kadıköy / İstanbul', 'Gönderen: AHMET YILMAZ', 'Alıcı: ÇAĞRI ÖZTÜRK İNŞAAT', 'Tutar: 125.000,00 TL', 'Açıklama: Fatura ödemesi'];
const OCR_ARANAN = ['Müşteri hesap özeti', 'Şube: Kadıköy', 'İstanbul', 'Gönderen: AHMET YILMAZ', 'ÇAĞRI ÖZTÜRK İNŞAAT', '125.000,00 TL', 'Açıklama: Fatura ödemesi'];
const sade = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const HAT_TSV = ['tarih\taciklama\ttutar\tkarsi_taraf', '03.03.2025\tMAAŞ ÖDEMESİ MART 2025\t42.500,00\tÖRNEK A.Ş.', '04.03.2025\tKİRA ÖDEMESİ\t18.000,00\tMEHMET DEMİR',
  '05.03.2025\tELDEN BORÇ VERİLDİ\t5.000,00\t', '06.03.2025\tELEKTRİK FATURASI ŞUBAT\t1.284,35\tENERJİ A.Ş.', '07.03.2025\tATM NAKİT ÇEKİM\t9.000,00\t'].join('\n');

/* ================================================================== */
(async () => {
  if (!fs.existsSync(TAM) || !fs.existsSync(INCE)) { console.error('Build first: node core/build/build.mjs  (not found: ' + TAM + ')'); process.exit(2); }
  tarayici = await chromium.launch();
  olcum.ortam = { chromium: tarayici.version(), platform: process.platform, cekirdek: os.cpus().length, bellekGB: Math.round(os.totalmem() / 2 ** 30), islemci: (os.cpus()[0] || {}).model };
  olcum.boyut = { tamBayt: fs.statSync(TAM).size, inceBayt: fs.statSync(INCE).size, tamMB: +(fs.statSync(TAM).size / 1048576).toFixed(2), inceMB: +(fs.statSync(INCE).size / 1048576).toFixed(2) };
  const ocrPng = await gorselUret(OCR_SATIR), ocrB64 = ocrPng.toString('base64');
  fs.writeFileSync(path.join(SHOTS, '00-ocr-girdi.png'), ocrPng);

  /* ---------------------------------------------------------------- 1. start-up */
  await bolum('1. Start-up, globals, CSP, timing', async () => {
    // global names of an empty file:// page (the baseline for the comparison)
    const bos = path.join(GECICI, 'bos.html'); fs.writeFileSync(bos, '<!doctype html><meta charset="utf-8"><title>empty</title><body></body>');
    const hazirlar = [], arayuzler = [], duvarlar = [];
    let ilk = null;
    for (let i = 0; i < 3; i++) {
      const B = await baglamAc(), page = await sayfaAc(B, TAM);
      await page.waitForFunction(() => window.__yzArayuzMs, null, { timeout: 30000 });
      hazirlar.push(page.yzSure.hazirMs); duvarlar.push(page.yzSure.duvarMs); arayuzler.push(Math.round(await page.evaluate(() => window.__yzArayuzMs)));
      if (i === 0) {
        const d = await page.evaluate(() => { const d = YZ.durum(); return { surum: d.surum, mod: d.mod, hazir: d.hazir, yuk: d.yuk, yet: d.yetenekler, roller: Object.fromEntries(Object.entries(d.roller).map(([k, r]) => [k, { var: r.var, yuklu: r.yuklu, id: r.id, eksik: r.eksik }])), cihaz: d.cihaz, bellek: d.bellek, moduller: d.moduller }; });
        ilk = d;
        dene('YZ.hazir resolved; version ' + SURUM + ', mode tam', d.hazir === true && d.surum === SURUM && d.mod === 'tam', d);
        dene('embedded payload decoded without errors (digest verification on)', d.yuk.bitti === true && d.yuk.hatalar.length === 0 && d.yuk.toplam > 0, d.yuk);
        dene('all four roles present: llm, embed, imgEmbed, ocr', ['llm', 'embed', 'imgEmbed', 'ocr'].every((r) => d.roller[r] && d.roller[r].var && d.roller[r].eksik.length === 0), d.roller);
        dene('no engine is loaded at start-up (lazy start)', ['llm', 'embed', 'imgEmbed', 'ocr'].every((r) => d.roller[r].yuklu === false), d.roller);
        dene('all 17 SPEC functions are implemented (no placeholder left)', Object.keys(d.yet).length === 17 && Object.values(d.yet).every(Boolean), d.yet);
        dene('YZ.durum(): fields surum, roller, cihaz, bellek', !!d.cihaz && typeof d.cihaz.cekirdek === 'number' && !!d.bellek && typeof d.bellek.gomuluBayt === 'number' && d.bellek.gomuluBayt > 1e6, { cihaz: d.cihaz, bellek: d.bellek });
        const hazirTip = await page.evaluate(async () => ({ promise: YZ.hazir instanceof Promise, deger: (await YZ.hazir) === YZ, durumAwait: (await YZ.durum()).surum }));
        dene('YZ.hazir is a Promise (→ YZ); await YZ.durum() works too', hazirTip.promise && hazirTip.deger && hazirTip.durumAwait === SURUM, hazirTip);
        const bp = await B.ctx.newPage(); await bp.goto(pathToFileURL(bos).href);
        const taban = await bp.evaluate(() => Object.getOwnPropertyNames(window)); await bp.close();
        const ek = (await page.evaluate(() => Object.getOwnPropertyNames(window))).filter((k) => !taban.includes(k) && !/^__yz|^__playwright|^__pw/.test(k));
        dene('the only globals added to the window: YZ (and its alias LocalAI)', tekGlobal(ek), ek);
        const dom = await page.evaluate(() => ({ stil: document.querySelectorAll('head style, body > style, link[rel=stylesheet]').length, idli: [].map.call(document.querySelectorAll('[id]'), (e) => e.id), sinifli: document.querySelectorAll('[class]').length,
          yukDugum: document.querySelectorAll('[data-yz]').length, yukleme: document.querySelectorAll('[data-yz-yukleme]').length, golge: !!document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot,
          csp: (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content || '' }));
        dene('no global style / id / class in the document; the UI lives in shadow DOM', dom.stil === 0 && dom.idli.length === 0 && dom.sinifli === 0 && dom.golge, dom);
        dene('payload nodes were removed from the DOM after decoding; the loading overlay is gone', dom.yukDugum === 0 && dom.yukleme === 0, dom);
        dene('CSP meta: default-src \'none\', network directives allow only blob:/data:', /default-src 'none'/.test(dom.csp) && /connect-src blob: data:/.test(dom.csp) && !/https?:|\*/.test(dom.csp), dom.csp);
        const ag = await page.evaluate(async () => {
          const c = {};
          try { await fetch('https://example.com/x'); c.fetch = 'GEÇTİ?!'; } catch (e) { c.fetch = 'engellendi'; }
          c.img = await new Promise((r) => { const i = new Image(); i.onload = () => r('yüklendi?!'); i.onerror = () => r('engellendi'); i.src = 'https://example.com/a.png'; });
          try { const x = new XMLHttpRequest(); x.open('GET', 'https://example.com/y', false); x.send(); c.xhr = 'GEÇTİ?!'; } catch (e) { c.xhr = 'engellendi'; }
          return c;
        });
        dene('network attempts from the page (fetch / img / XHR) are blocked by the CSP', ag.fetch === 'engellendi' && ag.img === 'engellendi' && ag.xhr === 'engellendi', ag);
        dene('the attempts cut by the CSP never reached the network layer (aborted requests: 0)', B.g.kesilen.length === 0, B.g.kesilen);
        B.g.hatalar = B.g.hatalar.filter((h) => !/Content Security Policy|example\.com|ERR_/.test(h));   // console lines of the deliberate attempts above
        const sekmeler = await page.evaluate((k) => [].map.call(eval(k).querySelectorAll('[role=tab]'), (t) => t.textContent.trim()).join('|'), kokJs);
        dene('the UI opened by itself: Sohbet · Hat · Öğret · Göm · Durum', /Sohbet\|Hat\|Öğret\|Göm\|Durum/.test(sekmeler) && (await page.evaluate(() => window.YZ.sahte)) === undefined, sekmeler);
        await page.waitForTimeout(400);
        olcum.rssAcilisMB = await isleyiciRss();
        await page.screenshot({ path: path.join(SHOTS, '01-acilis.png') });
        dene('no console error / page error at start-up', B.g.hatalar.length === 0, B.g.hatalar);
      }
      await B.kapat();
    }
    const orta = (l) => l.slice().sort((a, b) => a - b)[1];
    olcum.acilis = { hazirMs: hazirlar, hazirOrtancaMs: orta(hazirlar), arayuzMs: arayuzler, arayuzOrtancaMs: orta(arayuzler), duvarMs: duvarlar, yukCozMs: ilk && ilk.yuk.cozMs, yukSureMs: ilk && ilk.yuk.sureMs, aciklama: 'hazirMs = sayfanın performance.now() değeri (gezinme başlangıcından YZ.hazir çözülene); 3 soğuk bağlam' };
    dene('start-up → YZ.hazir under 10 s (3 runs)', hazirlar.every((x) => x < 10000), hazirlar);
  });

  /* ---------------------------------------------------------------- 2. general API */
  const A = await baglamAc();
  let api = null;
  await bolum('2. Engines: first-use latency + YZ.sohbet / cikar / gom / gorselGom / oku / gor', async () => {
    api = await sayfaAc(A, TAM);
    await api.evaluate((b64) => {
      window.__png = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' });
      window.__olay = { ilerleme: 0, durum: 0, motor: [], kaynak: {} };
      window.__kapat = [YZ.olay('ilerleme', (p) => { __olay.ilerleme++; __olay.kaynak[p && p.kaynak] = 1; }), YZ.olay('durum', () => { __olay.durum++; }), YZ.olay('motor', (m) => { __olay.motor.push(m.motor + ':' + m.olay); })];
    }, ocrB64);
    // --- llm
    const s1 = await api.evaluate(async () => {
      const parcalar = []; const t = performance.now(); let ilk = null;
      const r = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { azamiToken: 64, sicaklik: 0, parca: (p) => { if (ilk == null) ilk = performance.now() - t; parcalar.push(p); } });
      const ms = performance.now() - t; const t2 = performance.now();
      const r2 = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Gelen havale Mehmet Demir 1.500 TL' }], { azamiToken: 64, sicaklik: 0 });
      return { ms, ilk, ikinciMs: performance.now() - t2, r, r2: r2.metin, parcaSayi: parcalar.length, parcaTip: [...new Set(parcalar.map((p) => typeof p))], birlesik: parcalar.join('') };
    });
    olcum.ilkKullanim = { llm: { ilkCagriMs: Math.round(s1.ms), ilkParcaMs: Math.round(s1.ilk), ikinciCagriMs: Math.round(s1.ikinciMs), tokenSn: s1.r.tokenSn } };
    dene('YZ.sohbet → {metin, tokenSn}; streaming: more than 1 chunk, the chunks concatenate to metin', typeof s1.r.metin === 'string' && s1.r.metin.length > 0 && s1.r.tokenSn > 0 && s1.parcaSayi > 1 && esit(s1.parcaTip, ['string']) && s1.birlesik === s1.r.metin, { metin: s1.r.metin, n: s1.parcaSayi, tip: s1.parcaTip });
    dene('YZ.sohbet (tiny-tr, temperature 0): the toy model produces valid JSON in its own domain', (() => { try { const j = JSON.parse(s1.r.metin); return typeof j === 'object' && !!j; } catch (e) { return false; } })(), s1.r.metin);
    const s2 = await api.evaluate(async () => {
      const ac = new AbortController(); let n = 0; const t = performance.now();
      const r = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { azamiToken: 100, sicaklik: 1.2, sinyal: ac.signal, parca: () => { if (++n === 3) ac.abort(); } });
      const once = new AbortController(); once.abort(); let onceSonuc;
      try { const q = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT' }], { sinyal: once.signal, azamiToken: 20 }); onceSonuc = { cozuldu: true, iptal: q.iptal, metin: q.metin }; } catch (e) { onceSonuc = { red: e.name, kod: e.kod }; }
      const sonra = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { azamiToken: 16, sicaklik: 0 });
      return { ms: performance.now() - t, iptal: r.iptal, bitis: r.bitis, metin: r.metin, n, onceSonuc, sonra: sonra.metin };
    });
    dene('YZ.sohbet + signal: abort in mid-stream → partial text, iptal:true; the engine works on the next call', s2.iptal === true && s2.bitis === 'iptal' && s2.metin.length < s1.r.metin.length + 40 && s2.sonra.length > 0, s2);
    dene('YZ.sohbet: an already aborted signal generates nothing', (s2.onceSonuc.cozuldu && s2.onceSonuc.iptal === true && s2.onceSonuc.metin === '') || s2.onceSonuc.red === 'AbortError', s2.onceSonuc);
    const s3 = await api.evaluate(async () => {
      const uzun = 'Sen bir ofis çalışanına yardım eden asistansın. '.repeat(12);
      const r = await YZ.sohbet([{ rol: 'sistem', icerik: uzun }, { rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }, { rol: 'asistan', icerik: '{"kategori":"HAVALE_GIDEN"}' }, { rol: 'kullanici', icerik: 'Gelen havale Mehmet Demir 1.500 TL' }], { azamiToken: 24, sicaklik: 0 });
      return { metin: r.metin, baglam: r.baglam };
    });
    dene('YZ.sohbet: system + multi-turn messages; a prompt that does not fit the context is trimmed (no error)', typeof s3.metin === 'string' && s3.metin.length > 0 && s3.baglam && s3.baglam.n_ctx > 0, s3);
    const c1 = await api.evaluate(async () => {
      const sema = { type: 'object', properties: { kategori: { type: 'string' }, yon: { type: 'string', enum: ['gelir', 'gider'] }, tutar: { type: 'number' } }, required: ['kategori', 'yon', 'tutar'] };
      const t = performance.now(); const a = await YZ.cikar('Giden EFT Ayşe Kaya 3.250 TL', sema); const ms = performance.now() - t;
      const b = await YZ.cikar('zxqw 12 ?? anlamsiz girdi', sema, { talimat: 'Alanları çıkar.', ornekler: [{ metin: 'Gelen havale 10 TL', cikti: { kategori: 'HAVALE_GELEN', yon: 'gelir', tutar: 10 } }] });
      return { a, b, ms };
    });
    const semaUygun = (o) => o && typeof o === 'object' && (typeof o.kategori === 'string' || o.kategori === null) && (['gelir', 'gider'].includes(o.yon) || o.yon === null) && (typeof o.tutar === 'number' || o.tutar === null) && Object.keys(o).every((k) => ['kategori', 'yon', 'tutar'].includes(k));
    dene('YZ.cikar → an object matching the schema (enum, number, required fields)', semaUygun(c1.a) && c1.a.yon !== null && c1.a.tutar !== null, c1.a);
    dene('YZ.cikar: always an object matching the schema, also for nonsense input + with instruction/examples', semaUygun(c1.b), c1.b);
    olcum.ilkKullanim.llm.cikarMs = Math.round(c1.ms);
    // --- enc: text
    const g1 = await api.evaluate(async () => {
      const t = performance.now(); const v = await YZ.gom(['elektrik faturası', 'maaş ödemesi', 'elektrik faturası'], { tur: 'belge' }); const ms = performance.now() - t;
      const t2 = performance.now(); const w = await YZ.gom(['kira ödemesi mart']); const ikinci = performance.now() - t2;
      const s = await YZ.gom(['elektrik faturası'], { tur: 'sorgu' }), tek = await YZ.gom('tek metin'), bos = await YZ.gom([]);
      const nokta = (a, b) => a.reduce((x, y, i) => x + y * b[i], 0);
      return { ms, ikinci, n: v.length, tip: v.map((x) => x.constructor.name), boyut: v[0].length, norm: v.map((x) => Math.hypot(...x)), ayni: nokta(v[0], v[2]), farkli: nokta(v[0], v[1]), sorguBelge: nokta(v[0], s[0]), wBoyut: w[0].length,
        tekTip: tek.constructor.name, tekBoyut: tek.length, bos: Array.isArray(bos) && bos.length === 0, manifestBoyut: YZ.manifest().roller.embed.boyut, sonlu: v.every((x) => x.every(Number.isFinite)) };
    });
    olcum.ilkKullanim.embed = { ilkCagriMs: Math.round(g1.ms), ikinciCagriMs: Math.round(g1.ikinci) };
    dene('YZ.gom(texts) → Float32Array[], dimension = manifest, L2 norm 1', g1.n === 3 && g1.tip.every((t) => t === 'Float32Array') && g1.boyut === g1.manifestBoyut && g1.norm.every((x) => Math.abs(x - 1) < 1e-3) && g1.sonlu, g1);
    dene('YZ.gom: same text → same vector (cosine 1), different text → different; the {tur} prefix changes the vector', Math.abs(g1.ayni - 1) < 1e-4 && g1.farkli < 0.9999 && g1.sorguBelge < 0.9999, { ayni: g1.ayni, farkli: g1.farkli, sorguBelge: g1.sorguBelge });
    dene('YZ.gom: a single string → a single Float32Array; empty list → []', g1.tekTip === 'Float32Array' && g1.tekBoyut === g1.boyut && g1.bos, g1);
    const g2 = await api.evaluate(async () => {
      const metinler = Array.from({ length: 300 }, (_, i) => 'işlem açıklaması ' + i + ' eft havale ' + (i * 7919 % 1000));
      let ilr = null; const t = performance.now(); const v = await YZ.gom(metinler, { tur: 'belge', ilerleme: (p) => { ilr = p; } }); const ms = performance.now() - t;
      const havuz = YZ.istemciler.enc.ornek.durum().havuz; const t2 = performance.now(); await YZ.gom(metinler, { tur: 'belge' }); const onbellek = performance.now() - t2;
      const ac = new AbortController(); const p = YZ.gom(metinler.concat(metinler.map((m) => m + ' x')).map((m) => m + ' iptal'), { sinyal: ac.signal }); setTimeout(() => ac.abort(), 20);
      let iptal; try { await p; iptal = 'bitti'; } catch (e) { iptal = e.name + ':' + e.kod; }
      const sonra = await YZ.gom(['iptal sonrası']);
      return { ms, n: v.length, ilr, havuz, onbellek, iptal, sonra: sonra[0].length, cekirdek: navigator.hardwareConcurrency };
    });
    olcum.toplu = { gom300Ms: Math.round(g2.ms), metinSn: Math.round(300 / (g2.ms / 1000)), havuzAcik: g2.havuz.acik, havuzAzami: g2.havuz.azami, onbellektenMs: +g2.onbellek.toFixed(1) };
    dene('YZ.gom batch (300 texts): progress notifications, result order/count complete', g2.n === 300 && g2.ilr && g2.ilr.biten === 300 && g2.ilr.toplam === 300, g2);
    dene('enc worker pool: more than 1 worker was started for the batch (if cores ≥ 3)', g2.cekirdek < 3 ? g2.havuz.acik >= 1 : g2.havuz.acik > 1, g2.havuz);
    dene('embedding cache: the same 300 texts take under 50 ms the second time', g2.onbellek < 50, g2.onbellek);
    dene('YZ.gom + signal: abort rejects with AbortError; the engine keeps working', g2.iptal === 'AbortError:IPTAL' && g2.sonra === g1.boyut, g2.iptal);
    // --- enc: image
    const i1 = await api.evaluate(async () => {
      const tuval = (renk) => { const c = document.createElement('canvas'); c.width = 96; c.height = 96; const x = c.getContext('2d'); x.fillStyle = renk; x.fillRect(0, 0, 96, 96); x.fillStyle = '#000'; x.fillRect(10, 10, 30, 50); return c; };
      const t = performance.now(); const a = await YZ.gorselGom(__png); const ms = performance.now() - t;
      const t2 = performance.now(); const b = await YZ.gorselGom([tuval('#fff'), tuval('#c00'), await createImageBitmap(tuval('#fff'))]); const ikinci = performance.now() - t2;
      const nokta = (p, q) => p.reduce((x, y, i) => x + y * q[i], 0);
      return { ms, ikinci, tekDizi: Array.isArray(a), tekN: a.length, tip: a[0].constructor.name, boyut: a[0].length, norm: [a[0], ...b].map((x) => Math.hypot(...x)), n: b.length, ayni: nokta(b[0], b[2]), farkli: nokta(b[0], b[1]), manifestBoyut: YZ.manifest().roller.imgEmbed.boyut };
    });
    olcum.ilkKullanim.imgEmbed = { ilkCagriMs: Math.round(i1.ms), ikinciCagriMs: Math.round(i1.ikinci), not: 'enc worker\'ı metin gömmeden dolayı zaten açıktı; süre = görüntü modelinin yüklenmesi + ilk çıkarım' };
    dene('YZ.gorselGom(Blob | Canvas | ImageBitmap) → Float32Array[], dimension = manifest, L2 norm 1', i1.tekDizi && i1.tekN === 1 && i1.tip === 'Float32Array' && i1.boyut === i1.manifestBoyut && i1.n === 3 && i1.norm.every((x) => Math.abs(x - 1) < 1e-3), i1);
    dene('YZ.gorselGom: same pixels (canvas ↔ ImageBitmap) same vector; different image different vector', Math.abs(i1.ayni - 1) < 1e-3 && i1.farkli < 0.9999, { ayni: i1.ayni, farkli: i1.farkli });
    // --- ocr
    const o1 = await api.evaluate(async () => {
      const t = performance.now(); const r = await YZ.oku(__png, { dil: 'tur' }); const ms = performance.now() - t;
      const bmp = await createImageBitmap(__png), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
      const t2 = performance.now(); const r2 = await YZ.oku(c); const ikinci = performance.now() - t2; const r3 = await YZ.oku(bmp);
      return { ms, ikinci, metin: r.metin, satirlar: r.satirlar, kelimeSayi: r.kelimeler.length, kelime0: r.kelimeler[0], en: bmp.width, boy: bmp.height, canvasMetin: r2.metin, bitmapMetin: r3.metin };
    });
    olcum.ilkKullanim.ocr = { ilkCagriMs: Math.round(o1.ms), ikinciCagriMs: Math.round(o1.ikinci), gorsel: o1.en + '×' + o1.boy };
    const okunan = sade(o1.metin);
    const eksik = OCR_ARANAN.filter((s) => !okunan.includes(s));
    dene('YZ.oku (real tesseract tur): the Turkish text was read literally — ' + OCR_ARANAN.length + ' phrases, including ç ğ ı İ ö ş ü', eksik.length === 0, { eksik, okunan });
    olcum.ocr = { okunan: o1.metin, aranan: OCR_ARANAN, eksik, satir: o1.satirlar.length, kelime: o1.kelimeSayi, ortGuven: +(o1.satirlar.reduce((a, s) => a + s.guven, 0) / Math.max(1, o1.satirlar.length)).toFixed(3) };
    const kutuOk = (k) => Array.isArray(k) && k.length === 4 && k.every(Number.isFinite) && k[0] >= 0 && k[1] >= 0 && k[0] + k[2] <= o1.en + 2 && k[1] + k[3] <= o1.boy + 2 && k[2] > 0 && k[3] > 0;
    dene('YZ.oku → satirlar[{metin, kutu:[x,y,w,h], guven}], kelimeler[…]; boxes inside the image bounds, lines top to bottom', o1.satirlar.length >= 6 && o1.satirlar.every((s) => typeof s.metin === 'string' && kutuOk(s.kutu) && s.guven >= 0 && s.guven <= 1) && o1.kelimeSayi >= 15 && kutuOk(o1.kelime0.kutu) && o1.satirlar.every((s, i, l) => !i || s.kutu[1] > l[i - 1].kutu[1]), { satirlar: o1.satirlar.slice(0, 3), kelime0: o1.kelime0 });
    dene('YZ.oku: Canvas and ImageBitmap inputs give the same text as a Blob', sade(o1.canvasMetin) === okunan && sade(o1.bitmapMetin) === okunan, { canvas: o1.canvasMetin, bitmap: o1.bitmapMetin });
    // --- gor (no mmproj → fallback path oku + sohbet)
    const v1 = await api.evaluate(async () => { const r = await YZ.gor(__png, 'Bu belgede ne yazıyor?', { azamiToken: 32 }); return { metin: r.metin, yol: r.yol, okunan: r.okunan }; });
    dene('YZ.gor → {metin}; there is no mmproj, so the fallback path: real OCR + chat', typeof v1.metin === 'string' && v1.yol === 'ocr' && sade(v1.okunan).includes('Müşteri hesap özeti'), v1);
    const v2 = await api.evaluate(async () => { const r = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Bu nedir?', gorseller: [__png] }], { azamiToken: 24 }); return { metin: r.metin, yol: r.yol, okunan: r.okunan }; });
    dene('YZ.sohbet + gorseller (no mmproj): the image is turned into OCR text and answered (fallback path instead of an error)', typeof v2.metin === 'string' && v2.yol === 'ocr' && sade(v2.okunan).includes('Müşteri hesap özeti'), v2);
    const v3 = await api.evaluate(async () => { try { await YZ.sohbet([{ rol: 'kullanici', icerik: 'Bu — nedir… 😀' }], { azamiToken: 8 }); return 'çözüldü'; } catch (e) { return { mesaj: e.message, kod: e.kod }; } });
    dene('a character missing from the toy model\'s vocabulary → no crash, a Turkish error (LLM_SOZLUK); the engine stays up', v3 === 'çözüldü' || (v3.kod === 'LLM_SOZLUK' && /sözlüğü/.test(v3.mesaj)), v3);
    A.g.hatalar = A.g.hatalar.filter((h) => !/unordered_map|LLM_SOZLUK|sözlüğü/.test(h));
    const ol = await api.evaluate(() => { const o = JSON.parse(JSON.stringify(__olay)); __kapat.forEach((f) => f()); const once = __olay.ilerleme + __olay.durum; return YZ.gom(['olay kapatıldıktan sonra ' + Math.random()]).then(() => ({ ...o, kapatSonrasi: __olay.ilerleme + __olay.durum - once, kapatTip: __kapat.map((f) => typeof f) })); });
    dene('YZ.olay: \'ilerleme\' and \'durum\' events arrived; the returned function unsubscribes', ol.ilerleme > 0 && ol.durum > 0 && ol.kapatSonrasi === 0 && ol.kapatTip.every((t) => t === 'function'), ol);
    const dr = await api.evaluate(() => Object.fromEntries(Object.entries(YZ.durum().roller).map(([k, r]) => [k, r.yuklu])));
    dene('YZ.durum(): all four roles yuklu:true', dr.llm && dr.embed && dr.imgEmbed && dr.ocr, dr);
    await api.waitForTimeout(300);
    olcum.rssMotorlarYukluMB = await isleyiciRss();
  });

  await bolum('3. Skills: benzerlik / esle / siniflandir / ogret / modeller / kumele / yonlendir / hat', async () => {
    const r = await api.evaluate(async () => {
      const c = {};
      c.benzerlikAyni = await YZ.benzerlik('elektrik faturası', 'elektrik faturası');
      c.benzerlikFarkli = await YZ.benzerlik('elektrik faturası', 'nakit çekim atm');
      const va = await YZ.gom(['a b c']); c.benzerlikVektor = await YZ.benzerlik(va[0], va[0]);
      c.esle = await YZ.esle(['AHMET YILMAZ', 'ayşe kaya', 'bilinmeyen zzz'], ['Ayşe Kaya', 'Ahmet Yılmaz', 'Mehmet Demir', 'Kuzey Gıda A.Ş.'], { k: 2 });
      c.esleEsik = await YZ.esle(['AHMET YILMAZ'], ['Ahmet Yılmaz', 'Mehmet Demir'], { k: 2, esik: 0.999999 });
      c.sinif = await YZ.siniflandir('elektrik faturası ödemesi', ['fatura', 'maaş', 'kira']);
      c.sinifCok = await YZ.siniflandir(['elektrik faturası', 'kira ödemesi'], ['fatura', 'kira'], { aciklamalar: { fatura: 'elektrik, su, doğalgaz faturası', kira: 'ev kirası, işyeri kirası' }, cokEtiket: true });
      const ornek = [['ELEKTRİK FATURASI OCAK', 'fatura'], ['SU FATURASI ŞUBAT', 'fatura'], ['DOĞALGAZ FATURASI', 'fatura'], ['TELEFON FATURASI MART', 'fatura'], ['İNTERNET FATURASI', 'fatura'],
        ['MAAŞ ÖDEMESİ OCAK', 'maas'], ['ŞUBAT MAAŞI', 'maas'], ['MAAŞ AVANSI', 'maas'], ['PERSONEL MAAŞ ÖDEMESİ', 'maas'], ['MART MAAŞ', 'maas'],
        ['KİRA ÖDEMESİ OCAK', 'kira'], ['İŞYERİ KİRASI', 'kira'], ['EV KİRASI ŞUBAT', 'kira'], ['KİRA MART', 'kira'], ['DÜKKAN KİRA BEDELİ', 'kira']].map(([metin, etiket]) => ({ metin, etiket }));
      c.ogretKnn = await YZ.ogret('e2e_knn', ornek, { yontem: 'knn' });
      c.ogretLoj = await YZ.ogret('e2e_loj', ornek, { yontem: 'lojistik' });
      c.modeller = (await YZ.modeller()).map((m) => ({ ad: m.ad, yontem: m.yontem, n: m.n, etiketler: m.etiketler }));
      c.tahminKnn = await YZ.siniflandir(['ELEKTRİK FATURASI OCAK', 'KİRA ÖDEMESİ OCAK'], { model: 'e2e_knn' });
      c.tahminLoj = await YZ.siniflandir('MAAŞ ÖDEMESİ OCAK', { model: 'e2e_loj' });
      try { await YZ.siniflandir('x', { model: 'yok_boyle_model' }); c.yokModel = 'çözüldü?!'; } catch (e) { c.yokModel = e.message; }
      const j = await YZ.modelDisaAktar('e2e_knn'); c.disaTip = typeof j; c.disaNesne = typeof j === 'string' ? Object.keys(JSON.parse(j)).slice(0, 12) : Object.keys(j).slice(0, 12); c.disaBoy = typeof j === 'string' ? j.length : -1;
      c.sil = await YZ.modelSil('e2e_knn'); c.silSonrasi = (await YZ.modeller()).map((m) => m.ad);
      c.iceAktar = await YZ.modelIceAktar(j); c.iceSonrasi = (await YZ.modeller()).map((m) => m.ad).sort();
      c.tahminIce = await YZ.siniflandir('ELEKTRİK FATURASI OCAK', { model: 'e2e_knn' });
      c.idb = (await indexedDB.databases()).map((d) => d.name).sort();
      c.kumele = await YZ.kumele(['elektrik faturası', 'elektrik fatura ödemesi', 'maaş ödemesi', 'maaş odemesi ocak', 'kira', 'kira ödemesi'], { k: 3 });
      c.kumeleEsik = await YZ.kumele(['aaa bbb', 'aaa bbb', 'tamamen başka bir cümle burada'], { esik: 0.98 });
      c.yonlendir = await YZ.yonlendir('elektrik faturası', [{ ad: 'fatura', ornekler: ['elektrik faturası', 'su faturası'] }, { ad: 'maas', aciklama: 'maaş ödemesi, bordro' }]);
      return c;
    });
    dene('YZ.benzerlik(a, b) → number; same text ≈ 1, different text lower; vector input accepted too', typeof r.benzerlikAyni === 'number' && Math.abs(r.benzerlikAyni - 1) < 1e-3 && r.benzerlikFarkli < r.benzerlikAyni && Math.abs(r.benzerlikVektor - 1) < 1e-3, { a: r.benzerlikAyni, f: r.benzerlikFarkli, v: r.benzerlikVektor });
    dene('YZ.esle(queries, candidates, {k}) → [[{i, skor}]]: k candidates per query, score descending', r.esle.length === 3 && r.esle.every((l) => l.length === 2 && l.every((x) => Number.isInteger(x.i) && x.i >= 0 && x.i < 4 && typeof x.skor === 'number') && l[0].skor >= l[1].skor), r.esle);
    dene('YZ.esle {esik}: candidates below the threshold are dropped', r.esleEsik.length === 1 && r.esleEsik[0].length < 2, r.esleEsik);
    const sinifOk = (s, etiketler) => s && etiketler.includes(s.etiket) && typeof s.skor === 'number' && Array.isArray(s.hepsi) && s.hepsi.length === etiketler.length && s.hepsi.every((h) => etiketler.includes(h.etiket) && typeof h.skor === 'number');
    dene('YZ.siniflandir(text, labels) zero-shot → [{etiket, skor, hepsi}]', Array.isArray(r.sinif) && r.sinif.length === 1 && sinifOk(r.sinif[0], ['fatura', 'maaş', 'kira']) && Math.abs(r.sinif[0].hepsi.reduce((a, h) => a + h.skor, 0) - 1) < 0.01, r.sinif);
    dene('YZ.siniflandir(texts, labels, {aciklamalar, cokEtiket})', r.sinifCok.length === 2 && r.sinifCok.every((s) => sinifOk(s, ['fatura', 'kira'])), r.sinifCok);
    const ogOk = (o, ad, y) => o && o.ad === ad && o.n === 15 && typeof o.dogruluk === 'number' && o.dogruluk >= 0 && o.dogruluk <= 1 && o.yontem === y && esit(o.etiketler.slice().sort(), ['fatura', 'kira', 'maas']) && Array.isArray(o.karisiklik) && o.karisiklik.length === 3 && o.karisiklik.flat().reduce((a, b) => a + b, 0) === 15;
    dene('YZ.ogret(name, examples, {yontem:\'knn\'}) → {ad, n, dogruluk (cross-validation), karisiklik}', ogOk(r.ogretKnn, 'e2e_knn', 'knn'), r.ogretKnn);
    dene('YZ.ogret {yontem:\'lojistik\'}', ogOk(r.ogretLoj, 'e2e_loj', 'lojistik'), r.ogretLoj);
    olcum.ogret = { knnDogruluk: r.ogretKnn.dogruluk, lojistikDogruluk: r.ogretLoj.dogruluk, not: 'rastgele ağırlıklı gömme modeliyle; yalnız mekanik' };
    dene('YZ.modeller() lists the taught models', ['e2e_knn', 'e2e_loj'].every((a) => r.modeller.some((m) => m.ad === a && m.n === 15)), r.modeller);
    dene('YZ.siniflandir(text, {model}) uses the taught head (assigns a training example to its own label)', r.tahminKnn.length === 2 && r.tahminKnn[0].etiket === 'fatura' && r.tahminKnn[1].etiket === 'kira' && r.tahminLoj.length === 1 && ['fatura', 'maas', 'kira'].includes(r.tahminLoj[0].etiket), { knn: r.tahminKnn.map((t) => t.etiket), loj: r.tahminLoj[0].etiket });
    dene('missing model → Turkish error', /model/i.test(r.yokModel) && r.yokModel !== 'çözüldü?!', r.yokModel);
    dene('YZ.modelDisaAktar(name) → JSON; YZ.modelSil(name); YZ.modelIceAktar(json) restores it and the model works', r.disaTip === 'string' && r.disaBoy > 100 && !r.silSonrasi.includes('e2e_knn') && esit(r.iceSonrasi, ['e2e_knn', 'e2e_loj']) && r.tahminIce[0].etiket === 'fatura', { disa: r.disaNesne, sil: r.silSonrasi, ice: r.iceSonrasi });
    dene('IndexedDB: the database yz_ogrenme exists', r.idb.includes('yz_ogrenme'), r.idb);
    const uyeler = r.kumele.flatMap((k) => k.uyeler).sort((a, b) => a - b);
    dene('YZ.kumele(texts, {k}) → [{kume, uyeler, ornek}]: k clusters, every item in exactly one cluster', r.kumele.length === 3 && esit(uyeler, [0, 1, 2, 3, 4, 5]) && r.kumele.every((k) => typeof k.kume === 'number' && typeof k.ornek === 'string'), r.kumele);
    dene('YZ.kumele {esik}: identical texts end up in the same cluster', r.kumeleEsik.some((k) => k.uyeler.includes(0) && k.uyeler.includes(1)), r.kumeleEsik);
    dene('YZ.yonlendir(text, routes) → {ad, skor}: the route containing the example verbatim was chosen', r.yonlendir.ad === 'fatura' && typeof r.yonlendir.skor === 'number', r.yonlendir);

    const h = await api.evaluate(async () => {
      const c = {};
      const ornekler = YZ.beceri.ornekHatlar();
      c.ornekAdlar = (Array.isArray(ornekler) ? ornekler : Object.values(ornekler)).map((o) => o.ad);
      const bul = (anahtar) => ornekler[anahtar];   // looked up by key: the display names (ad) are free to change
      // (a) bank transaction: kural + siniflandir + cikar + js + yonlendir
      const banka = bul('banka-islem'); const hb = YZ.hat(banka); let ilr = [];
      const sb = await hb.calistir(banka.ornekGirdi, { ilerleme: (p) => ilr.push(p && p.biten !== undefined ? p.biten : p) });
      c.banka = { n: sb.length, turler: banka.adimlar.map((a) => a.tur), satir0: sb[0], hatali: sb.filter((s) => s._hata).map((s) => s._hata), ilerleme: ilr.length, ozet: sb.ozet && { toplam: sb.ozet.toplam, basarili: sb.ozet.basarili, hatali: sb.ozet.hatali, iptal: sb.ozet.iptal }, alanlar: Object.keys(sb[0]) };
      // (b) name matching: kural(fn) + esle(list from the context)
      const ad = bul('ad-eslestirme'); const sa = await YZ.hat(ad).calistir(ad.ornekGirdi, { baglam: ad.ornekBaglam });
      c.ad = { n: sa.length, satirlar: sa.map((s) => ({ ad: s.ad, eslesme: s.eslesme, skor: s.eslesme_skor, durum: s.eslesmeDurumu, hata: s._hata })) };
      // (c) screenshot: oku (real OCR) + kural + cikar
      const ekran = bul('ekran-goruntusu'); const se = await YZ.hat(ekran).calistir([{ gorsel: __png }]);
      c.ekran = { turler: ekran.adimlar.map((a) => a.tur), metin: se[0].metin, tarih: se[0].tarih, tutar: se[0].tutar, hata: se[0]._hata, alanlar: Object.keys(se[0]) };
      // (d) all nine step types in one pipeline (SPEC: oku gor siniflandir cikar esle yonlendir sohbet kural js)
      const dokuz = { ad: 'e2e-dokuz', adimlar: [
        { tur: 'oku', girdi: 'gorsel', cikti: 'metin', dil: 'tur' },
        { tur: 'gor', girdi: 'gorsel', soru: 'Bu nedir?', cikti: 'gorus' },
        { tur: 'siniflandir', girdi: 'aciklama', cikti: 'sinif', etiketler: ['fatura', 'maaş', 'kira'] },
        { tur: 'siniflandir', girdi: 'aciklama', cikti: 'ogrenilmis', model: 'e2e_loj' },
        { tur: 'cikar', girdi: 'aciklama', cikti: 'bilgi', sema: { type: 'object', properties: { kategori: { type: 'string' }, tutar: { type: 'number' } }, required: ['kategori', 'tutar'] } },
        { tur: 'esle', girdi: 'karsi', cikti: 'eslesme', adaylar: ['Ayşe Kaya', 'Mehmet Demir'], k: 1 },
        { tur: 'yonlendir', girdi: 'aciklama', cikti: 'rota', rotalar: [{ ad: 'fatura', ornekler: ['elektrik faturası'] }, { ad: 'diger', aciklama: 'diğer işlemler' }] },
        { tur: 'sohbet', istem: 'Giden EFT {karsi} 100 TL', cikti: 'yanit', azamiToken: 24 },
        { tur: 'kural', cikti: 'bayrak', kurallar: [{ eger: { alan: 'aciklama', op: 'regex', deger: 'elden' }, ise: 'incele' }], degilse: 'normal' },
        { tur: 'js', ifade: 'aciklama.length', cikti: 'uzunluk' }] };
      const sd = await YZ.hat(dokuz).calistir([{ gorsel: __png, aciklama: 'elektrik faturası', karsi: 'Ayse Kaya' }, { gorsel: __png, aciklama: 'elden borç', karsi: 'Mehmet Demir' }]);
      c.dokuz = sd.map((s) => ({ metin: (s.metin || '').slice(0, 40), gorus: typeof s.gorus, sinif: s.sinif, sinif_skor: typeof s.sinif_skor, ogrenilmis: s.ogrenilmis, bilgi: s.bilgi, eslesme: s.eslesme, rota: s.rota, yanit: typeof s.yanit === 'string' ? s.yanit.slice(0, 40) : s.yanit, bayrak: s.bayrak, uzunluk: s.uzunluk, hata: s._hata }));
      // (e) invalid definition + per-row error + abort
      try { YZ.hat({ ad: 'bozuk', adimlar: [{ tur: 'siniflandir', girdi: 'x', cikti: 'y' }, { tur: 'yok-boyle' }] }); c.gecersiz = 'kabul edildi?!'; } catch (e) { c.gecersiz = { mesaj: e.message, hatalar: e.hatalar }; }
      const sh = await YZ.hat({ ad: 'hata', adimlar: [{ tur: 'js', ifade: 'tutar.toFixed(1)', cikti: 't' }] }).calistir([{ tutar: 1.25 }, { tutar: null }, { tutar: 3 }]);
      c.satirHata = sh.map((s) => ({ t: s.t, hata: s._hata && { adim: s._hata.adim, tur: s._hata.tur, mesaj: s._hata.mesaj } }));
      const ac = new AbortController(); const cok = Array.from({ length: 400 }, (_, i) => ({ aciklama: 'iptal sınaması satır ' + i + ' ' + Math.random() }));
      const pi = YZ.hat({ ad: 'iptal', adimlar: [{ tur: 'siniflandir', girdi: 'aciklama', cikti: 's', etiketler: ['a', 'b'] }, { tur: 'cikar', girdi: 'aciklama', cikti: 'c', sema: { type: 'object', properties: { k: { type: 'string' } }, required: ['k'] } }] }).calistir(cok, { sinyal: ac.signal });
      setTimeout(() => ac.abort(), 150);
      try { const si = await pi; c.iptal = { cozuldu: true, n: si.length, ozetIptal: si.ozet && si.ozet.iptal, tamam: si.filter((s) => s.c !== undefined && !s._hata && !s._adim).length }; } catch (e) { c.iptal = { red: e.name, kod: e.kod }; }
      c.onbellek = YZ.durum().ekler.gommeOnbellegi;
      return c;
    });
    dene('YZ.beceri.ornekHatlar(): three ready-made pipelines', h.ornekAdlar.length === 3, h.ornekAdlar);
    dene('YZ.hat(bank).calistir: kural + siniflandir + cikar + js + yonlendir → adds fields to every row, no row error', h.banka.n === 4 && h.banka.hatali.length === 0 && ['iban', 'tutarSayi', 'kategori', 'riskIsaretleri', 'riskPuani', 'kuyruk'].every((a) => h.banka.alanlar.includes(a)) && h.banka.satir0.tutarSayi === 18500 && typeof h.banka.satir0.riskPuani === 'number' && ['inceleme', 'izleme', 'normal'].includes(h.banka.satir0.kuyruk), h.banka);
    dene('YZ.hat: progress callback + sonuc.ozet', h.banka.ilerleme > 0 && h.banka.ozet && h.banka.ozet.toplam === 4 && h.banka.ozet.hatali === 0, { ilerleme: h.banka.ilerleme, ozet: h.banka.ozet });
    dene('YZ.hat(name matching): kural(fn) + esle (list from the context) → eslesme + skor + durum', h.ad.n === 3 && h.ad.satirlar.every((s) => !s.hata && typeof s.durum === 'string'), h.ad);
    dene('YZ.hat(screenshot): the oku step wrote the real OCR text; the kural steps extracted date/amount', !h.ekran.hata && sade(h.ekran.metin).includes('Müşteri hesap özeti') && h.ekran.alanlar.includes('tutar'), h.ekran);
    const d0 = h.dokuz[0], d1 = h.dokuz[1];
    dene('YZ.hat: all nine step types in one pipeline (oku gor siniflandir cikar esle yonlendir sohbet kural js), no row error', h.dokuz.length === 2 && h.dokuz.every((s) => !s.hata && s.metin.length > 5 && s.gorus === 'string' && ['fatura', 'maaş', 'kira'].includes(s.sinif) && s.sinif_skor === 'number' && ['fatura', 'maas', 'kira', 'emin değil'].includes(s.ogrenilmis) && s.bilgi && typeof s.bilgi === 'object' && 'kategori' in s.bilgi && ['fatura', 'diger'].includes(s.rota) && typeof s.yanit === 'string') && d0.bayrak === 'normal' && d1.bayrak === 'incele' && d0.uzunluk === 17 && d1.uzunluk === 10 && d0.rota === 'fatura', h.dokuz);
    dene('YZ.hat: an invalid definition is rejected with a Turkish list of errors', h.gecersiz !== 'kabul edildi?!' && /geçersiz/i.test(h.gecersiz.mesaj) && Array.isArray(h.gecersiz.hatalar) && h.gecersiz.hatalar.length >= 2, h.gecersiz);
    dene('YZ.hat: an error is kept per row (_hata), the other rows complete', h.satirHata[0].t === '1.3' || h.satirHata[0].t === '1.2' ? (!!h.satirHata[1].hata && h.satirHata[1].hata.tur === 'js' && h.satirHata[2].t === '3.0') : false, h.satirHata);
    dene('YZ.hat + signal: abort stops the run (partial result, ozet.iptal)', h.iptal.cozuldu ? (h.iptal.ozetIptal === true && h.iptal.tamam < 400) : h.iptal.red === 'AbortError', h.iptal);
    dene('the embedding cache shows up in the status (the same text is not computed again)', h.onbellek && typeof h.onbellek === 'object' && !h.onbellek.hata, h.onbellek);
    olcum.hat = { bankaSatir0: h.banka.satir0, dokuz: h.dokuz };
  });

  await bolum('4. YZ.arayuz.sohbetAc / kapat (embeddable window, on the standalone page)', async () => {
    const r = await api.evaluate(async () => {
      const t = YZ.arayuz.sohbetAc({ baslik: 'E2E sohbet', sistem: '', baglam: () => 'Seçili satır: Giden EFT 100 TL', azamiToken: 24, oneriler: ['Özetle'] });
      await new Promise((q) => setTimeout(q, 300));
      const el = document.querySelector('[data-yz-arayuz="sohbet"]');
      const c = { tutamac: t && Object.keys(t).sort(), el: !!el, golge: !!(el && el.shadowRoot), acik: t.acikMi(), baslik: el.shadowRoot.textContent.includes('E2E sohbet') };
      await YZ.arayuz.kapat(); await new Promise((q) => setTimeout(q, 200)); c.kapaliMi = t.acikMi() === false;
      YZ.arayuz.sohbetAc(); await new Promise((q) => setTimeout(q, 200)); c.yenidenAcik = t.acikMi() === true && document.querySelectorAll('[data-yz-arayuz="sohbet"]').length === 1;
      await YZ.arayuz.kapat({ kaldir: true }); await new Promise((q) => setTimeout(q, 200)); c.kaldirildi = !document.querySelector('[data-yz-arayuz="sohbet"]');
      return c;
    });
    dene('YZ.arayuz.sohbetAc(opts) → a window in shadow DOM + a handle', r.el && r.golge && r.acik && r.baslik && ['ac', 'gonder', 'kapat', 'kaldir'].every((k) => r.tutamac.includes(k)), r);
    dene('YZ.arayuz.kapat() minimises; sohbetAc() without options opens the same window; kapat({kaldir}) removes it from the DOM', r.kapaliMi && r.yenidenAcik && r.kaldirildi, r);
  });

  /* ---------------------------------------------------------------- 5–9. UI tabs */
  await bolum('5. Chat tab (Sohbet): streamed reply, Stop, pasted image → OCR', async () => {
    const page = api;
    await sekme(page, 'sohbet');
    // streaming: how many times did the text of the assistant bubble grow?
    await page.evaluate((k) => {
      const kok = eval(k); window.__akis = { boylar: [], durdur: false, durdurBoy: null };
      new MutationObserver(() => {
        const b = kok.querySelectorAll('.mesaj.asistan .balon'); const son = b[b.length - 1]; if (!son) return;
        const n = son.textContent.length; const l = window.__akis.boylar; if (n && l[l.length - 1] !== n) l.push(n);
        if (window.__akis.durdur && n >= 3 && window.__akis.durdurBoy == null) { const d = kok.querySelector('.dugme.dur'); if (d && !d.hidden) { window.__akis.durdurBoy = n; d.click(); } }
      }).observe(kok, { subtree: true, childList: true, characterData: true });
    }, kokJs);
    await page.fill('.yazma textarea', 'Giden EFT Ayşe Kaya 3.250 TL');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mesaj.asistan .olcum', { timeout: 120000 });
    const m1 = await page.evaluate((k) => { const kok = eval(k), a = kok.querySelectorAll('.mesaj.asistan'); const son = a[a.length - 1]; return { metin: son.querySelector('.balon').textContent, olcum: son.querySelector('.olcum').textContent, hata: !!son.querySelector('.hata-kutu'), boylar: window.__akis.boylar.slice(), kullanici: kok.querySelector('.mesaj.kullanici .balon').textContent }; }, kokJs);
    dene('Chat: a message was sent with the default preset (long system prompt), no engine error, a reply came', !m1.hata && m1.metin.length > 0 && m1.kullanici.includes('Giden EFT'), m1);
    dene('Chat: the reply arrived as a stream (bubble text grew in ≥ 2 steps; the toy model can finish within a few frames on a fast machine) + tok/s measurement', m1.boylar.length >= 2 && /tok\/sn/.test(m1.olcum), { boylar: m1.boylar.slice(0, 12), olcum: m1.olcum });
    await page.screenshot({ path: path.join(SHOTS, '02-sohbet.png') });
    // stop: the UI's own "Durdur" (Stop) button is pressed as soon as the first chunks are visible
    const onceki = m1.boylar.length;
    await page.evaluate(() => { window.__akis.boylar = []; window.__akis.durdur = true; });
    await page.fill('.yazma textarea', 'Gelen havale Mehmet Demir 1.500 TL açıklama kira ödemesi mart ayı');
    await page.keyboard.press('Enter');
    await page.waitForFunction((k) => { const kok = eval(k); const a = kok.querySelectorAll('.mesaj.asistan'); const d = kok.querySelector('.dugme.dur'); return a.length >= 2 && (!d || d.hidden || d.offsetParent === null) && (a[a.length - 1].querySelector('.rozet.uyari') || a[a.length - 1].querySelector('.olcum')); }, kokJs, { timeout: 120000 });
    const m2 = await page.evaluate((k) => { const kok = eval(k), a = kok.querySelectorAll('.mesaj.asistan'); const son = a[a.length - 1]; return { metin: son.querySelector('.balon').textContent, rozet: (son.querySelector('.rozet.uyari') || {}).textContent, durdurBoy: window.__akis.durdurBoy, boylar: window.__akis.boylar.slice(), gonderGorunur: !!kok.querySelector('.yazma .dugme.birincil') && kok.querySelector('.yazma .dugme.birincil').offsetParent !== null }; }, kokJs);
    await page.evaluate(() => { window.__akis.durdur = false; });
    dene('Chat: the Durdur (Stop) button cut the stream ("durduruldu" badge, partial text, Gönder (Send) is back)', m2.durdurBoy != null && /durdur/i.test(m2.rozet || '') && m2.gonderGorunur, m2);
    olcum.sohbetArayuz = { tamYanitBoy: m1.metin.length, akisAdimi: onceki, durdurulanBoy: m2.metin.length, durdurAnindakiBoy: m2.durdurBoy };
    // paste → thumbnail → "Görselden metni oku" (read the text from the image)
    await yapistir(page, ocrB64, '[data-yz-arayuz="uygulama"]', null);
    await page.waitForSelector('.yazma .kucuk-resim img', { timeout: 10000 });
    dene('Chat: Ctrl+V (document-level paste event) added the image as a thumbnail', (await page.locator('.yazma .kucuk-resim img').count()) === 1);
    await page.click('.dugme[aria-label="Görselden metni oku"]');
    await page.waitForFunction((k) => { const m = eval(k).querySelector('.mesaj.oku'); return m && (m.querySelector('.oku-kart') || m.querySelector('.hata-kutu')); }, kokJs, { timeout: 120000 });
    const o = await page.evaluate((k) => {
      const m = eval(k).querySelector('.mesaj.oku'), im = m.querySelector('.oku-gorsel img'), g = im && im.getBoundingClientRect();
      const kutular = [].map.call(m.querySelectorAll('rect.satir'), (r) => r.getBoundingClientRect());
      return { hata: (m.querySelector('.hata-kutu') || {}).textContent, satirlar: [].map.call(m.querySelectorAll('.oku-satir span'), (s) => s.textContent), kutu: kutular.length,
        icinde: !!g && kutular.every((a) => a.left >= g.left - 1 && a.right <= g.right + 1 && a.top >= g.top - 1 && a.bottom <= g.bottom + 1) };
    }, kokJs);
    const uiMetin = sade(o.satirlar.join(' '));
    const uiEksik = OCR_ARANAN.filter((s) => !uiMetin.includes(s));
    dene('Chat: the pasted image was read with real OCR — the Turkish text appears literally in the UI (' + OCR_ARANAN.join(' · ') + ')', !o.hata && uiEksik.length === 0, { eksik: uiEksik, satirlar: o.satirlar, hata: o.hata });
    dene('Chat: line boxes were drawn over the image (one box per line, inside the image bounds)', o.kutu >= 6 && o.icinde, { kutu: o.kutu, icinde: o.icinde, satir: o.satirlar.length });
    await page.locator('.mesajlar').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await page.screenshot({ path: path.join(SHOTS, '03-sohbet-ocr.png') });
    // message with an image attached: the model cannot read images (no mmproj), so it must be answered through the OCR fallback path
    await yapistir(page, ocrB64, '[data-yz-arayuz="uygulama"]', '.yazma textarea');
    await page.waitForSelector('.yazma .kucuk-resim img', { timeout: 10000 });
    const onceAsistan = await page.locator('.mesaj.asistan').count();
    await page.fill('.yazma textarea', 'Bu belgede ne yaziyor?');
    await page.keyboard.press('Enter');
    await page.waitForFunction(({ k, n }) => { const a = eval(k).querySelectorAll('.mesaj.asistan'); return a.length > n && (a[a.length - 1].querySelector('.olcum') || a[a.length - 1].querySelector('.hata-kutu')); }, { k: kokJs, n: onceAsistan }, { timeout: 120000 });
    const m3 = await page.evaluate((k) => { const kok = eval(k), a = kok.querySelectorAll('.mesaj.asistan'), son = a[a.length - 1], ku = kok.querySelectorAll('.mesaj.kullanici'); return { hata: (son.querySelector('.hata-kutu') || {}).textContent, metin: son.querySelector('.balon') && son.querySelector('.balon').textContent, resim: ku[ku.length - 1].querySelectorAll('img').length }; }, kokJs);
    dene('Chat: a message was sent together with an image pasted into the input box; a reply came (no engine error)', !m3.hata && (m3.metin || '').length > 0 && m3.resim === 1, m3);
  });

  await bolum('6. Pipeline tab (Hat): pasted rows → steps → result table → CSV', async () => {
    const page = api, S = 'section[aria-label="Çalıştır ve sonuç"]';
    await sekme(page, 'hat');
    await page.fill('[data-panel="hat"] textarea[aria-label="Veri yapıştırma alanı"]', HAT_TSV);
    await page.waitForFunction((k) => /5 satır · 4 sütun · ayırıcı: sekme/.test(eval(k).querySelector('[data-panel="hat"] .kart-bas .rozet').textContent), kokJs, { timeout: 10000 });
    dene('Pipeline: paste from Excel (tab-separated, with header) → 5 rows · 4 columns', true);
    await page.click('section[aria-label="Adımlar"] summary:has-text("Hazır hatlar")');
    await page.click('.menu-ic button:has-text("İşlem açıklaması sınıflandırma")');
    const adimSayi = await page.locator('.adim').count();
    dene('Pipeline: a ready-made pipeline was loaded (classify + rule steps are in the form)', adimSayi >= 2, adimSayi);
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await page.waitForFunction((k) => { const s = eval(k).querySelector('section[aria-label="Çalıştır ve sonuç"]'); return s.querySelector('.rozet.iyi') || s.querySelector('.kart-govde > .alan > .hata-kutu'); }, kokJs, { timeout: 180000 });
    const bas = await page.locator(S + ' thead tr').first().locator('th').allTextContents();
    const satirlar = await page.evaluate((k) => [].map.call(eval(k).querySelectorAll('section[aria-label="Çalıştır ve sonuç"] tbody tr'), (tr) => [].map.call(tr.querySelectorAll('td'), (td) => td.textContent)), kokJs);
    dene('Pipeline: it ran; result table = input columns + kategori, kategori_skor, bayrak (5 rows)', bas.join('|') === '#|tarih|aciklama|tutar|karsi_taraf|kategori|kategori_skor|bayrak' && satirlar.length === 5, { bas, satirlar: satirlar.slice(0, 2) });
    const elden = satirlar.find((s) => /ELDEN BORÇ/.test(s.join('|'))) || [];
    dene('Pipeline: the rule step (regex) flagged the row "ELDEN BORÇ VERİLDİ" as "incele" and none of the others', elden[elden.length - 1] === 'incele' && satirlar.filter((s) => s[s.length - 1] === 'incele').length === 1, satirlar.map((s) => s[2] + ' → ' + s[s.length - 1]));
    const atm = satirlar.find((s) => /ATM NAKİT/.test(s.join('|'))) || [];
    dene('Pipeline: the rule pattern is insensitive to Turkish letter case (the pattern "nakit" found the row "ATM NAKİT ÇEKİM")', atm[atm.length - 1] === 'nakit', atm);
    dene('Pipeline: the classify step wrote a category + score to every row', satirlar.every((s) => s[5] && s[5].length > 0 && /\d/.test(s[6])), satirlar.map((s) => s[5] + ':' + s[6]));
    await page.locator(S).evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: path.join(SHOTS, '04-hat.png') });
    await page.click(S + ' summary:has-text("CSV indir")');
    const csvYol = path.join(GECICI, 'hat-sonuc.csv');
    const csvAd = await indir(page, () => page.click(S + ' .menu-ic button:has-text("Noktalı virgül")'), csvYol, 30000);
    const ham = fs.readFileSync(csvYol), csv = ham.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
    dene('Pipeline: CSV downloaded — UTF-8 BOM, semicolons, header + 5 rows', ham[0] === 0xEF && ham[1] === 0xBB && ham[2] === 0xBF && csv[0] === 'tarih;aciklama;tutar;karsi_taraf;kategori;kategori_skor;bayrak' && csv.length === 6 && /\.csv$/.test(csvAd), { csvAd, ilk: csv.slice(0, 2) });
    dene('Pipeline: CSV content — Turkish letters and the decimal comma are preserved, the "incele" flag is on the right row', /^03\.03\.2025;MAAŞ ÖDEMESİ MART 2025;42\.500,00;ÖRNEK A\.Ş\.;/.test(csv[1]) && /^05\.03\.2025;ELDEN BORÇ VERİLDİ;5\.000,00;;.*;incele$/.test(csv[3]) && csv.filter((l) => /;incele$/.test(l)).length === 1 && /;nakit$/.test(csv[5]), csv);
    olcum.hatCsv = csv;
  });

  await bolum('7. Teach tab (Öğret): train a classifier, show the accuracy, use it', async () => {
    const page = api, O = '[data-panel="ogret"]';
    await sekme(page, 'ogret');
    await page.click(O + ' .dugme:has-text("Örnek veri")');
    await page.waitForFunction((k) => eval(k).querySelectorAll('[data-panel="ogret"] section[aria-label="Örnekler"] tbody tr').length >= 10, kokJs);
    const nOrnek = await page.locator(O + ' section[aria-label="Örnekler"] tbody tr').count();
    await page.fill(O + ' input[aria-label="Model adı"]', 'e2e-islem-turu');
    await page.click(O + ' .dugme:has-text("Eğit")');
    await page.waitForFunction((k) => { const e = eval(k).querySelector('section[aria-label="Eğitim"]'); return e.querySelector('[data-olcu="dogruluk"]') || e.querySelector('.hata-kutu'); }, kokJs, { timeout: 180000 });
    const dog = await page.locator(O + ' [data-olcu="dogruluk"]').textContent().catch(() => null);
    const kr = await page.evaluate((k) => { const t = eval(k).querySelector('table.karisiklik'); return t ? { satir: t.querySelectorAll('tbody tr').length, toplam: [].reduce.call(t.querySelectorAll('tbody td'), (a, td) => a + (/^\d+$/.test(td.textContent.trim()) ? +td.textContent : 0), 0) } : null; }, kokJs);
    dene('Teach: trained with ' + nOrnek + ' labelled examples; the cross-validation accuracy was shown', /^%\d+(,\d)?$/.test(dog || ''), dog);
    dene('Teach: confusion table (as returned by the kernel) — as many rows as classes', kr && kr.satir >= 2, kr);
    await page.fill(O + ' textarea[aria-label="Deneme metni"]', 'ŞUBAT AYI ELEKTRİK FATURASI');
    await page.click(O + ' .dugme:has-text("Sınıflandır")');
    await page.waitForSelector(O + ' .tahmin-sira, ' + O + ' section[aria-label="Dene"] .hata-kutu', { timeout: 60000 });
    const tahmin = await page.locator(O + ' .tahmin-sira').allTextContents();
    dene('Teach: the "Dene" (try) box showed prediction bars from the taught model', tahmin.length >= 2, tahmin);
    dene('Teach: it is in the list of saved models', (await page.locator(O + ' section[aria-label="Kayıtlı modeller"] tbody tr').allTextContents()).some((t) => t.includes('e2e-islem-turu')));
    await page.screenshot({ path: path.join(SHOTS, '05-ogret.png') });
    const kullan = await page.evaluate(async () => {
      const m = (await YZ.modeller()).find((x) => x.ad === 'e2e-islem-turu');
      const t = await YZ.siniflandir(['ŞUBAT AYI ELEKTRİK FATURASI', 'MART MAAŞ ÖDEMESİ'], { model: 'e2e-islem-turu' });
      const h = await YZ.hat({ ad: 'ogrenilmis', adimlar: [{ tur: 'siniflandir', girdi: 'aciklama', cikti: 'tur', model: 'e2e-islem-turu' }] }).calistir([{ aciklama: 'KİRA ÖDEMESİ NİSAN' }]);
      return { model: m && { n: m.n, etiketler: m.etiketler, yontem: m.yontem }, tahmin: t.map((x) => x.etiket), hat: h[0] };
    });
    dene('Teach → use: YZ.siniflandir({model}) and a pipeline step use the model trained in the UI', kullan.model && kullan.tahmin.length === 2 && kullan.tahmin.every((e) => kullan.model.etiketler.includes(e)) && kullan.model.etiketler.includes(kullan.hat.tur) && !kullan.hat._hata, kullan);
    // is the model still there when the page is reopened? (IndexedDB yz_ogrenme)
    const p2 = await sayfaAc(A, TAM);
    const kalici = await p2.evaluate(async () => ({ adlar: (await YZ.modeller()).map((m) => m.ad), tahmin: (await YZ.siniflandir('ELEKTRİK FATURASI', { model: 'e2e-islem-turu' }))[0].etiket }));
    await p2.close();
    dene('Teach: the model is persistent — listed and usable in a newly opened page', kalici.adlar.includes('e2e-islem-turu') && typeof kalici.tahmin === 'string', kalici);
    // can it be selected in the Pipeline tab
    await sekme(page, 'hat');
    await page.click('section[aria-label="Adımlar"] summary:has-text("Diğer")'); await page.click('.menu-ic button:has-text("Yeni (boş) hat")');
    await page.click('[data-tur="siniflandir"]');
    await page.waitForFunction((k) => [].some.call(eval(k).querySelectorAll('.adim select option'), (o) => o.textContent === 'e2e-islem-turu'), kokJs, { timeout: 8000 }).catch(() => {});
    const secenek = await page.locator('.adim').first().locator('select').first().locator('option').allTextContents();
    dene('Teach → Pipeline: the taught model is in the model list of the classify step', secenek.includes('e2e-islem-turu'), secenek);
  });

  await bolum('7b. Acceptance-test regressions: Pipeline form (#5 #6 #7 #9 #12) and Teach (#10)', async () => {
    const page = api, H = '[data-panel="hat"]', S = 'section[aria-label="Çalıştır ve sonuç"]';
    const yeniHat = async () => { await page.click('section[aria-label="Adımlar"] summary:has-text("Diğer")'); await page.click('.menu-ic button:has-text("Yeni (boş) hat")'); };
    const calistir = async () => {
      await page.click(H + ' .dugme:has-text("Çalıştır")');
      await page.waitForFunction((k) => { const s = eval(k).querySelector('section[aria-label="Çalıştır ve sonuç"]'); return s.querySelector('.rozet.iyi') || s.querySelector('.kart-govde > .alan > .hata-kutu') || s.querySelector('[data-hat-hata]'); }, kokJs, { timeout: 120000 });
    };
    const tablo = () => page.evaluate((k) => { const s = eval(k).querySelector('section[aria-label="Çalıştır ve sonuç"]'); return { bas: [].map.call(s.querySelectorAll('thead tr:first-child th'), (th) => th.textContent.trim()), satir: [].map.call(s.querySelectorAll('tbody tr'), (tr) => [].map.call(tr.querySelectorAll('td'), (td) => td.textContent)), hata: (s.querySelector('[data-hat-hata], .hata-kutu') || {}).textContent || '' }; }, kokJs);
    const jsonOku = async () => { const acik = await page.locator(H + ' textarea[aria-label="Hat tanımı (JSON)"]').isVisible(); if (!acik) await page.click(H + ' .dugme:has-text("JSON")'); return JSON.parse(await page.locator(H + ' textarea[aria-label="Hat tanımı (JSON)"]').inputValue()); };
    const girdiYaz = (i, v) => page.locator('.adim').nth(i).locator('label.alan:has(> span:text-is("Girdi alanı")) input').fill(v);
    await sekme(page, 'hat');
    await page.click(H + ' .dugme:has-text("Temizle")').catch(() => {});
    /* #5: the input column is not in the data → does not run, says which columns were found */
    await page.fill(H + ' textarea[aria-label="Veri yapıştırma alanı"]', 'tarih\taciklama\ttutar\n03.03.2025\tGELEN EFT ÖRNEK TEKSTİL A.Ş. FATURA\t42.500,00\n07.03.2025\tATM NAKİT ÇEKİM\t9.000,00\n08.03.2025\tGİDEN HAVALE MEHMET DEMİR\t-9.500,00');
    await page.waitForFunction((k) => /3 satır · 3 sütun/.test(eval(k).querySelector('[data-panel="hat"] .kart-bas .rozet').textContent), kokJs, { timeout: 10000 });
    await page.click('section[aria-label="Adımlar"] summary:has-text("Hazır hatlar")');
    await page.click('.menu-ic button:has-text("Karşı taraf eşleme")');
    await calistir();
    let t = await tablo();
    dene('acceptance #5: the pipeline does NOT run when the input column is missing from the data; it names the missing column and the columns in the data, in Turkish', /karsi_taraf/.test(t.hata) && /veride yok/.test(t.hata) && /aciklama/.test(t.hata) && !t.satir.length, t.hata);
    /* #6: match step — type selection, threshold note, decision column; "name occurring inside the text" works on a free-form description */
    const kip = page.locator('.adim select[data-esle-kip]').first();
    dene('acceptance #6: the match step has a "Eşleme türü" (match type) selection; the ready-made pipeline is of the name/title type with threshold 0.88', (await kip.inputValue()) === 'ad' && /0,88/.test(await page.locator('.adim [data-esle-not]').first().textContent()) && (await jsonOku()).adimlar[0].esik === 0.88, await page.locator('.adim [data-esle-not]').first().textContent());
    await kip.selectOption('icinde');
    await girdiYaz(0, 'aciklama');
    await calistir(); t = await tablo();
    const es = t.bas.indexOf('eslesme');
    dene('acceptance #6: "search for the name inside the text" — the company in the description was found, unrelated descriptions (ATM, another person) did NOT match', es > 0 && /Örnek Tekstil/.test(t.satir[0][es]) && !t.satir[1][es].trim().replace('–', '') && !t.satir[2][es].trim().replace('–', '') && t.bas.includes('eslesme_karar'), { bas: t.bas, satir: t.satir });
    const sk = t.bas.indexOf('eslesme_skor');
    dene('acceptance #12: the score column is always written with 3 decimals ("1,000", not "1")', sk > 0 && /^\d,\d{3}$/.test(t.satir[0][sk].trim()), t.satir.map((r) => r[sk]));
    /* #9: rule step — numeric condition without writing a regular expression */
    await yeniHat();
    await page.click(H + ' button[data-tur="kural"]');
    await girdiYaz(0, 'tutar');
    await page.click(H + ' .adim .dugme:has-text("Kural ekle")');
    await page.locator('.adim .alt-satir:not(.bas) select[aria-label="Koşul"]').selectOption('mArasinda');
    await page.locator('.adim .alt-satir:not(.bas) input').nth(0).fill('9.000 - 10.000');
    await page.locator('.adim .alt-satir:not(.bas) input').nth(1).fill('eşik altı');
    const kuralTanim = (await jsonOku()).adimlar[0].kurallar[0];
    await calistir(); t = await tablo();
    const by = t.bas.length - 1;
    dene('acceptance #9: numeric condition in the rule form ("arasında" = between, Turkish numbers: 9.000 - 10.000) — 9.000,00 and -9.500,00 were flagged, 42.500,00 was not', kuralTanim.eger.op === 'arasinda' && kuralTanim.eger.fn === 'mutlak' && t.satir.length === 3 && t.satir[0][by] !== 'eşik altı' && t.satir[1][by] === 'eşik altı' && t.satir[2][by] === 'eşik altı', { kuralTanim, satir: t.satir });
    /* #7: example phrases can be entered in the form (classify, route, extract fields) */
    await yeniHat();
    await page.click(H + ' button[data-tur="siniflandir"]');
    await page.locator('.adim textarea[data-etiketler]').fill('kira | kira ödemesi, kira stopajı | KİRA ÖDEMESİ MART; DAİRE KİRASI\nkredi ödemesi | kredi taksiti | KREDİ TAKSİT ÖDEMESİ 3/24');
    const sinTanim = (await jsonOku()).adimlar[0];
    dene('acceptance #7: classify step, "label | description | example1; example2" → ornekler in the definition', sinTanim.ornekler && sinTanim.ornekler.kira.length === 2 && sinTanim.ornekler['kredi ödemesi'][0] === 'KREDİ TAKSİT ÖDEMESİ 3/24' && sinTanim.aciklamalar.kira === 'kira ödemesi, kira stopajı', sinTanim);
    await page.click('section[aria-label="Adımlar"] summary:has-text("Hazır hatlar")');
    await page.click('.menu-ic button:has-text("İşlem açıklaması sınıflandırma")');
    const hazirSin = (await jsonOku()).adimlar[0];
    dene('acceptance #8: the ready-made classification pipeline has descriptions and example phrases for rent / loan payment', hazirSin.aciklamalar && /kira/.test(hazirSin.aciklamalar.kira || '') && /kredi/.test(hazirSin.aciklamalar['kredi ödemesi'] || '') && hazirSin.ornekler && hazirSin.ornekler.kira.length >= 1, hazirSin);
    await yeniHat();
    await page.click(H + ' button[data-tur="yonlendir"]');
    await page.click(H + ' .adim .dugme:has-text("Rota ekle")');
    const rg = page.locator('.adim .alt-satir:not(.bas) input');
    await rg.nth(0).fill('Krediler'); await rg.nth(1).fill('kredi taksit, teminat'); await rg.nth(2).fill('KREDİ TAKSİT ÖDEMESİ; TEMİNAT MEKTUBU');
    const yonTanim = (await jsonOku()).adimlar[0];
    dene('acceptance #7: route step, an "Örnek ifadeler" (example phrases) column per route → rota.ornekler', yonTanim.rotalar[0].ornekler && yonTanim.rotalar[0].ornekler.length === 2 && yonTanim.rotalar[0].ad === 'Krediler', yonTanim);
    await yeniHat();
    await page.click(H + ' button[data-tur="cikar"]');
    const ornKutu = page.locator('.adim [data-ornekler="cikar"]');
    await ornKutu.locator('.dugme:has-text("Örnek ekle")').click();
    await ornKutu.locator('.alt-satir:not(.bas) input').nth(0).fill('KİRA ÖDEMESİ NİSAN DAİRE 7');
    await ornKutu.locator('.alt-satir:not(.bas) input').nth(1).fill('islem_turu: kira; donem: Nisan');
    const cikTanim = (await jsonOku()).adimlar[0];
    dene('acceptance #7: extract-fields step, an "Örnekler" (examples) table → adim.ornekler [{metin, cikti}]', Array.isArray(cikTanim.ornekler) && cikTanim.ornekler[0].metin === 'KİRA ÖDEMESİ NİSAN DAİRE 7' && cikTanim.ornekler[0].cikti.islem_turu === 'kira' && cikTanim.ornekler[0].cikti.donem === 'Nisan', cikTanim);
    await yeniHat(); await page.click(H + ' .dugme:has-text("Temizle")').catch(() => {});
    /* #10: Teach — the example table is empty after a page reload; "Örnekleri düzenle" (edit examples) restores it from the model */
    const p3 = await sayfaAc(A, TAM);
    await sekme(p3, 'ogret');
    await p3.waitForSelector('[data-panel="ogret"] [data-ornek-duzenle="e2e-islem-turu"]', { timeout: 20000 });
    const once = await p3.locator('[data-panel="ogret"] section[aria-label="Örnekler"] tbody tr').count();
    await p3.click('[data-panel="ogret"] [data-ornek-duzenle="e2e-islem-turu"]');
    await p3.waitForFunction((k) => eval(k).querySelectorAll('[data-panel="ogret"] section[aria-label="Örnekler"] tbody tr').length >= 10, kokJs, { timeout: 20000 }).catch(() => {});
    const sonra = await p3.locator('[data-panel="ogret"] section[aria-label="Örnekler"] tbody tr').count(), adG = await p3.locator('[data-panel="ogret"] input[aria-label="Model adı"]').inputValue();
    const etk = await p3.locator('[data-panel="ogret"] section[aria-label="Örnekler"] tbody tr input').first().inputValue();
    await p3.close();
    dene('acceptance #10: Teach — in a newly opened page "Örnekleri düzenle" restored the model\'s labelled examples into the table', once === 0 && sonra >= 10 && adG === 'e2e-islem-turu' && etk.length > 0, { once, sonra, adG, etk });
  });

  await bolum('8. Status tab (Durum): load / unload engines, speed measurement', async () => {
    const page = api, D = '[data-panel="durum"]';
    await sekme(page, 'durum');
    await page.waitForSelector(D + ' [data-rol="llm"]');
    const kartlar = await page.evaluate((k) => Object.fromEntries([].map.call(eval(k).querySelectorAll('[data-panel="durum"] [data-rol]'), (s) => [s.getAttribute('data-rol'), s.textContent.replace(/\s+/g, ' ').slice(0, 160)])), kokJs);
    dene('Status: four engine cards; model ids come from the manifest', Object.keys(kartlar).length === 4 && /tiny-tr/.test(kartlar.llm) && /e5-tiny/.test(kartlar.embed), kartlar);
    const yuklu = () => page.evaluate(() => Object.fromEntries(Object.entries(YZ.durum().roller).map(([k, r]) => [k, r.yuklu])));
    const once = await yuklu();
    const rssOnce = await isleyiciRss();
    for (const rol of ['ocr', 'llm']) {
      await page.click(`${D} [data-rol="${rol}"] .dugme:has-text("Bellekten boşalt")`);
      await page.waitForFunction((r) => YZ.durum().roller[r].yuklu === false, rol, { timeout: 20000 });
    }
    const bos = await yuklu(), motorBos = await page.evaluate(() => ({ llm: YZ.motor.durum('llm').durum, ocr: YZ.motor.durum('ocr').durum }));
    dene('Status: "Bellekten boşalt" (unload) → the llm and ocr workers were closed (yuklu:false), enc stayed open', once.llm && once.ocr && bos.llm === false && bos.ocr === false && bos.embed === true && motorBos.llm === 'kapali' && motorBos.ocr === 'kapali', { once, bos, motorBos });
    await page.waitForTimeout(1500);
    const rssBos = await isleyiciRss();
    for (const rol of ['ocr', 'llm']) {
      const t = Date.now();
      await page.click(`${D} [data-rol="${rol}"] .dugme:has-text("Yükle")`);
      await page.waitForFunction((r) => YZ.durum().roller[r].yuklu === true, rol, { timeout: 60000 });
      (olcum.yenidenYukle = olcum.yenidenYukle || {})[rol + 'Ms'] = Date.now() - t;
    }
    const dolu = await yuklu();
    await page.waitForSelector(D + ' [data-rol="ocr"] .rozet.iyi', { timeout: 10000 });
    dene('Status: "Yükle" (load) → llm and ocr were loaded again (yuklu:true, "Yüklü" badge on the card)', dolu.llm && dolu.ocr, dolu);
    const sonra = await page.evaluate(async (b64) => { const s = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { azamiToken: 16, sicaklik: 0 }); const o = await YZ.oku(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' })); return { sohbet: s.metin, oku: o.metin.slice(0, 40) }; }, ocrB64);
    dene('Status: the engines work after unload → load (sohbet + oku)', sonra.sohbet.length > 0 && /Müşteri|BANKASI/.test(sonra.oku), sonra);
    await page.click(D + ' section[data-rol="embed"] .dugme:has-text("Hız ölç")');
    await page.waitForSelector(D + ' [data-olcum="embed"], ' + D + ' section[data-rol="embed"] .hata-kutu', { timeout: 120000 });
    await page.click(D + ' section[data-rol="llm"] .dugme:has-text("Hız ölç")');
    await page.waitForSelector(D + ' [data-olcum="llm"], ' + D + ' section[data-rol="llm"] .hata-kutu', { timeout: 120000 });
    const hiz = { embed: await page.locator(D + ' [data-olcum="embed"]').textContent().catch(() => null), llm: await page.locator(D + ' [data-olcum="llm"]').textContent().catch(() => null) };
    dene('Status: the speed measurement (llm tok/s, embedding texts/s) showed a result', !!hiz.embed && !!hiz.llm && /tok\/sn/.test(hiz.llm), hiz);
    olcum.durumHiz = hiz;
    olcum.rssBosaltMB = { once: rssOnce, llmOcrBosaltilmis: rssBos };
    const tumBos = await page.evaluate(async () => { await YZ.bosalt(); await new Promise((r) => setTimeout(r, 300)); const d = YZ.durum(); const r = Object.fromEntries(Object.entries(d.roller).map(([k, x]) => [k, x.yuklu])); const g = await YZ.gom(['boşalt sonrası']); return { r, havuz: YZ.istemciler.enc.ornek.durum().havuz.acik, gom: g[0].length }; });
    dene('YZ.bosalt() (all) → no role is loaded; the next call starts the engine again', Object.values(tumBos.r).every((x) => x === false) && tumBos.gom > 0, tumBos);
    await page.screenshot({ path: path.join(SHOTS, '06-durum.png') });
  });

  /* ---------------------------------------------------------------- 9. self-copy */
  const kopyaYol = path.join(GECICI, 'kopya', `YZ_Cekirdek_kopya.html`);
  fs.mkdirSync(path.dirname(kopyaYol), { recursive: true });
  let kopyaOk = false;
  await bolum('9. Embed tab (Göm): save itself as one file → open THAT file → run calls', async () => {
    const page = api;
    await sekme(page, 'gom');
    await page.waitForSelector('[data-is="kopyala"]', { timeout: 15000 });
    dene('Embed: the embedder panel is placed in the UI\'s Göm tab', (await page.locator('[data-is="kopyala"]').count()) === 1 && (await page.locator('[data-is="ev-dosya"]').count()) === 1);
    await page.screenshot({ path: path.join(SHOTS, '07-gom.png') });
    await page.locator('input[name="yzm1"][value="tam"]').check();
    const t0 = Date.now();
    const ad = await indir(page, () => page.click('[data-is="kopyala"]'), kopyaYol);
    olcum.kopya = { uretimMs: Date.now() - t0, bayt: fs.statSync(kopyaYol).size, MB: +(fs.statSync(kopyaYol).size / 1048576).toFixed(2), dosyaAdi: ad };
    dene('Embed: "Tek dosya olarak kaydet" (save as one file; tam) downloaded a new HTML; size close to the original file', /\.html$/.test(ad) && Math.abs(olcum.kopya.bayt - olcum.boyut.tamBayt) < olcum.boyut.tamBayt * 0.1, olcum.kopya);
    const ozgun = await page.evaluate(async () => { const v = {}; for (const x of YZ.varlik.liste()) v[x.ad] = x.boyut + ':' + x.ozet; return v; });
    const B = await baglamAc(), k = await sayfaAc(B, kopyaYol);
    olcum.kopya.hazirMs = k.yzSure.hazirMs;
    const r = await k.evaluate(async (b64) => {
      const d = YZ.durum(); const v = {}; for (const x of YZ.varlik.liste()) v[x.ad] = x.boyut + ':' + x.ozet;
      await new Promise((q) => setTimeout(q, 500));
      const c = { surum: d.surum, mod: d.mod, hatalar: d.yuk.hatalar, roller: Object.fromEntries(Object.entries(d.roller).map(([a, x]) => [a, x.var])), varlik: v, arayuz: !!document.querySelector('[data-yz-arayuz="uygulama"]'), csp: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]'), yet: Object.values(d.yetenekler).every(Boolean) };
      let n = 0; const s = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { azamiToken: 64, sicaklik: 0, parca: () => n++ }); c.sohbet = s.metin; c.parca = n;
      const g = await YZ.gom(['elektrik faturası']); c.gom = [g[0].length, Math.hypot(...g[0])];
      const o = await YZ.oku(new Blob([Uint8Array.from(atob(b64), (q) => q.charCodeAt(0))], { type: 'image/png' })); c.oku = o.metin;
      const ig = await YZ.gorselGom(new Blob([Uint8Array.from(atob(b64), (q) => q.charCodeAt(0))], { type: 'image/png' })); c.gorselGom = ig[0].length;
      c.sinif = (await YZ.siniflandir('elektrik faturası', ['fatura', 'kira']))[0].etiket;
      return c;
    }, ocrB64);
    dene('Copy: the DOWNLOADED file was opened over file://; YZ.hazir, mode tam, payload without errors, four roles, 17 functions implemented, UI + CSP carried over', r.surum === SURUM && r.mod === 'tam' && r.hatalar.length === 0 && Object.values(r.roller).every(Boolean) && r.yet && r.arayuz && r.csp, { ...r, varlik: undefined });
    dene('Copy: the embedded assets are identical to those in the original file (name, size, digest — ' + Object.keys(ozgun).length + ' assets)', esit(Object.keys(r.varlik).sort().map((a) => a + '=' + r.varlik[a]), Object.keys(ozgun).sort().map((a) => a + '=' + ozgun[a])), { kopya: Object.keys(r.varlik).length, ozgun: Object.keys(ozgun).length });
    dene('Copy: YZ.sohbet (streaming), YZ.gom, YZ.gorselGom, YZ.oku (Turkish), YZ.siniflandir worked inside it', r.sohbet.length > 0 && r.parca > 1 && r.gom[0] === 64 && Math.abs(r.gom[1] - 1) < 1e-3 && r.gorselGom === 32 && sade(r.oku).includes('Müşteri hesap özeti') && ['fatura', 'kira'].includes(r.sinif), { sohbet: r.sohbet, gom: r.gom, oku: r.oku.slice(0, 60) });
    // 2nd generation: can the copy reproduce itself (through the UI)
    await k.click('[data-sekme="gom"]'); await k.waitForSelector('[data-is="kopyala"]', { timeout: 15000 });
    await k.locator('input[name="yzm1"][value="ince"]').check();
    const ince2 = path.join(GECICI, 'kopya', 'YZ_kusak2_ince.html');
    await indir(k, () => k.click('[data-is="kopyala"]'), ince2);
    olcum.kopya.kusak2InceBayt = fs.statSync(ince2).size;
    dene('Copy: 2nd generation — a thin ("ince") copy was produced from inside the copy (small file)', olcum.kopya.kusak2InceBayt > 100000 && olcum.kopya.kusak2InceBayt < 2 * 1048576, olcum.kopya.kusak2InceBayt);
    dene('Copy: zero external requests, no console/page error', B.g.kesilen.length === 0 && B.g.hatalar.length === 0, { kesilen: B.g.kesilen, hatalar: B.g.hatalar });
    await B.kapat();
    kopyaOk = true;
  });

  /* ---------------------------------------------------------------- 10. embedding into host pages */
  /** Observable behaviour of a fixture host (its own snapshot; see test/fixtures/hosts/make-fixtures.mjs). */
  const evOzet = async (s) => { await s.waitForFunction(() => window.DemoHost, null, { timeout: 180000 }); return s.evaluate(async () => { await DemoHost.ready; return DemoHost.snapshot(); }); };
  // [short name, title, file, mode, add-on?]  strict.html: BOM + CRLF + own CSP + digest-checked payload + own IndexedDB + modal dialog, embedded plainly.
  //                                             demo-tool: embedded together with its registered add-on (verified text patches, protected node).
  const ARACLAR = [['strict', 'Strict host', 'strict.html', 'tam', false], ['demo', 'Demo Tool', 'demo-tool_v1.0.0.html', 'tam', true]];
  olcum.gomme = {};
  for (const [kisa, adi, evDosya, mod, eklentili] of ARACLAR) {
    await bolum(`10. Embedder: host page "${adi}" (${mod}${eklentili ? ', with its add-on' : ''}) — the host keeps working unharmed, the chat window opens`, async () => {
      const ev = path.join(EVLER, evDosya);
      // baseline: behaviour and global names of the original file
      const T = await baglamAc(), tp = await sayfaAc(T, ev, { hazir: false });
      const taban = await evOzet(tp);
      const tabanGlobal = await tp.evaluate(() => Object.getOwnPropertyNames(window));
      const tabanIstek = T.g.kesilen.length, tabanHata = T.g.hatalar.length;
      await T.kapat();
      // embed through the UI
      const page = api;
      await sekme(page, 'gom');
      await page.evaluate(EKLENTI_KAYIT);   // registers the demo add-on with YZ.gomucu (idempotent)
      await page.locator('[data-is="ev-dosya"]').setInputFiles(ev);
      await page.locator(`input[name="yzm2"][value="${mod}"]`).check();
      await page.locator('section[data-bolum="gom"] .durum').filter({ hasText: evDosya }).waitFor({ timeout: 15000 });   // the file was inspected (add-on suggestions are filled in by then)
      if (eklentili) {
        const oneri = await page.locator('[data-is="eklentiler"]:not([hidden]) label', { hasText: 'Demo Tool add-on' }).waitFor({ state: 'attached', timeout: 8000 }).then(() => true, () => false);
        const oneriMetni = oneri ? await page.locator('[data-is="eklentiler"]').innerText() : '';
        dene(`${adi}: the Embed tab suggests the tool-specific add-on, ticked`, oneri && /Demo Tool add-on 1\.1\.0/.test(oneriMetni) && await page.locator('[data-is="eklentiler"] input:checked').count() === 1, oneriMetni);
      } else dene(`${adi}: the Embed tab suggests no add-on for a host that no registration recognises`, await page.locator('[data-is="eklentiler"]').isHidden() && await page.locator('[data-is="eklentiler"] input').count() === 0);
      const hedef = path.join(GECICI, 'gomulu', kisa + '_YZ_' + mod + '.html');
      fs.mkdirSync(path.dirname(hedef), { recursive: true });
      const t0 = Date.now();
      const ad = await indir(page, () => page.click('[data-is="gom"]'), hedef);
      const evBayt = fs.statSync(ev).size, cikti = fs.statSync(hedef).size;
      olcum.gomme[kisa] = { mod, evBayt, ciktiBayt: cikti, eklenenMB: +((cikti - evBayt) / 1048576).toFixed(2), uretimMs: Date.now() - t0, dosyaAdi: ad };
      dene(`${adi}: "Göm ve kaydet" in the Embed tab → a new file was downloaded (host + kernel)` + (eklentili ? ', named after the bumped version' : ''), cikti > evBayt + 20 * 1048576 && ad === (eklentili ? 'demo-tool_v1.1.0_YZ_tam.html' : 'strict_YZ_tam.html'), olcum.gomme[kisa]);
      const a = fs.readFileSync(ev), b = fs.readFileSync(hedef);
      if (!eklentili) {
        // are the host bytes untouched: the original file must be prefix + suffix of the output
        let on = 0; while (on < a.length && a[on] === b[on]) on++;
        let arka = 0; while (arka < a.length - on && a[a.length - 1 - arka] === b[b.length - 1 - arka]) arka++;
        dene(`${adi}: the host's bytes are untouched (original file = prefix + suffix of the output; BOM and CRLF intact)`, on + arka === a.length && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF, { on, arka, ev: a.length });
      } else {
        // the add-on patched three version strings; removing the embedding must give back the original file byte for byte
        const sokuk = path.join(GECICI, 'gomulu', kisa + '_sokuk.html');
        execFileSync(process.execPath, [path.join(KOK, 'embedder', 'embed-cli.mjs'), 'cikar', '--ev', hedef, '--cikti', sokuk], { stdio: ['ignore', 'pipe', 'pipe'] });
        const korunan = (x) => { const m = x.toString('latin1'), i = m.indexOf('id="protected-data"'); return m.slice(i, m.indexOf('</' + 'script>', i)); };
        dene(`${adi}: the add-on's verified text patches were applied (version 1.0.0 → 1.1.0), the protected node is byte-identical, and removing the embedding returns the original file byte for byte`, b.subarray(0, 400).toString('latin1').includes('<title>Demo Tool v1.1.0</title>') && korunan(a) === korunan(b) && fs.readFileSync(sokuk).equals(a), { ev: a.length });
      }
      // open the embedded file
      const B = await baglamAc(), g = await sayfaAc(B, hedef);
      olcum.gomme[kisa].hazirMs = g.yzSure.hazirMs;
      const oz = await evOzet(g);
      // what the add-on changes on purpose (and nothing else): version texts, one list item for its plug-in
      const beklenen = eklentili ? { ...taban, title: 'Demo Tool v1.1.0', versionTag: 'v1.1.0', footer: taban.footer.replace('v1.0.0', 'v1.1.0'), plugins: ['ai@1.1.0'], mainElements: taban.mainElements + 1, mainTextSha: oz.mainTextSha } : taban;
      dene(`${adi}: host behaviour is the same as the original file (${eklentili ? 'protected-node digest check passes; only the version texts and the add-on\'s plug-in differ' : 'payload digest check, IndexedDB round trip, modal dialog, table, late script'})`, esit(oz, beklenen) && (eklentili ? oz.protectedOk === true : oz.payloadOk === true && oz.idb === 'merhaba dünya' && oz.welcomeShown === true), { gomulu: oz, ozgun: taban });
      const gl = (await g.evaluate(() => Object.getOwnPropertyNames(window))).filter((x) => !tabanGlobal.includes(x) && !/^__yz|^__playwright|^__pw/.test(x));
      dene(`${adi}: the only globals added to the host are YZ (and LocalAI)`, tekGlobal(gl), gl);
      const d = await g.evaluate(() => { const d = YZ.durum(); return { surum: d.surum, hatalar: d.yuk.hatalar, roller: Object.fromEntries(Object.entries(d.roller).map(([x, r]) => [x, r.var])), gomme: JSON.parse((document.querySelector('script[data-yz-gomme]') || {}).textContent || 'null'), yukDugum: document.querySelectorAll('[data-bp],[data-yz]').length, uygulama: !!document.querySelector('[data-yz-arayuz="uygulama"]'), dugme: !!document.querySelector('[data-yz-arayuz="sohbet"]') || !!document.querySelector('[data-yz-dugme]') }; });
      dene(`${adi}: the kernel is ready inside the host (version, payload without errors, four roles), the full-page app did NOT open, the chat button is there`, d.surum === SURUM && d.hatalar.length === 0 && Object.values(d.roller).every(Boolean) && d.gomme && d.gomme.gomulu === true && d.yukDugum === 0 && !d.uygulama && d.dugme && (eklentili ? esit(d.gomme.eklentiler, [{ ad: 'demo', surum: '1.1.0' }]) && d.gomme.yamalar.length === 3 : !d.gomme.eklentiler && !d.gomme.yamalar), d);
      // chat button → window → message → reply
      await g.evaluate(() => { document.querySelectorAll('dialog[open]').forEach((x) => x.close()); });   // strict.html shows a modal dialog on start-up; while it is open the rest of the page is inert
      const evOnce = await g.evaluate(() => ({ sel: DemoHost.state.sel, help: DemoHost.state.helpOpen, pastes: DemoHost.state.pastes }));
      await g.evaluate(() => { const y = document.querySelector('[data-yz-dugme]'), u = document.querySelector('[data-yz-arayuz="sohbet"]'); (y ? y.shadowRoot.querySelector('button') : u.shadowRoot.querySelector('button')).click(); });
      await g.waitForFunction(() => { const k = document.querySelector('[data-yz-arayuz="sohbet"]'); return k && [].some.call(k.shadowRoot.querySelectorAll('textarea'), (t) => t.offsetParent !== null); }, null, { timeout: 15000 });
      await g.evaluate(() => { window.__sizdi = []; ['keydown', 'keyup', 'keypress', 'paste'].forEach((t) => document.addEventListener(t, (e) => window.__sizdi.push(t + ':' + (e.key || '')))); const k = document.querySelector('[data-yz-arayuz="sohbet"]'); const ta = [].filter.call(k.shadowRoot.querySelectorAll('textarea'), (t) => t.offsetParent !== null && !t.readOnly).pop(); ta.setAttribute('data-e2e-kutu', ''); ta.focus(); });
      await g.keyboard.type('Giden EFT 1?j');
      await g.keyboard.press('Enter');
      await g.waitForFunction(() => { const k = document.querySelector('[data-yz-arayuz="sohbet"]').shadowRoot; const a = k.querySelectorAll('.mesaj.asistan'); return a.length && (a[a.length - 1].querySelector('.olcum') || a[a.length - 1].querySelector('.hata-kutu')); }, null, { timeout: 120000 });
      const w = await g.evaluate(() => { const k = document.querySelector('[data-yz-arayuz="sohbet"]'), s = k.shadowRoot, a = s.querySelectorAll('.mesaj.asistan'), son = a[a.length - 1]; const y = window.__sizdi; delete window.__sizdi; return { kullanici: (s.querySelector('.mesaj.kullanici .balon') || {}).textContent, yanit: (son.querySelector('.balon') || {}).textContent, hata: (son.querySelector('.hata-kutu') || {}).textContent, olcum: (son.querySelector('.olcum') || {}).textContent, sizdi: y, kalkan: k.hasAttribute('data-yz-kalkan'), ev: { sel: DemoHost.state.sel, help: DemoHost.state.helpOpen, pastes: DemoHost.state.pastes } }; });
      dene(`${adi}: the chat button opened the UI's chat window; the message was sent and a streamed reply came from the embedded llm engine` + (kisa === 'strict' ? ' (under the host\'s own CSP)' : ''), w.kullanici === 'Giden EFT 1?j' && !w.hata && (w.yanit || '').length > 0 && /tok\/sn/.test(w.olcum || ''), w);
      dene(`${adi}: keys typed into the chat did not leak to the host's document-level shortcuts ("1", "?", "j" are host shortcuts)`, w.sizdi.length === 0 && w.kalkan && esit(w.ev, evOnce), { sizdi: w.sizdi.slice(0, 6), kalkan: w.kalkan, ev: w.ev });
      await g.screenshot({ path: path.join(SHOTS, `08-gomulu-${kisa}.png`) });
      const cg = await g.evaluate(async ([b64, eklentili]) => { const v = await YZ.gom(['gömülü araçta gömme']); const o = await YZ.oku(new Blob([Uint8Array.from(atob(b64), (q) => q.charCodeAt(0))], { type: 'image/png' })); const s = await YZ.siniflandir('elektrik faturası', ['fatura', 'kira']); const e = eklentili ? (await DemoHost.plugins.ai.classify('kira ödemesi', ['fatura', 'kira']))[0].etiket : null; return { gom: v[0].length, oku: o.metin, sinif: s[0].etiket, eklenti: e }; }, [ocrB64, eklentili]);
      dene(`${adi}: YZ.gom, YZ.oku (Turkish), YZ.siniflandir worked in the embedded kernel` + (eklentili ? '; the add-on\'s plug-in reached the kernel through the host' : ''), cg.gom === 64 && sade(cg.oku).includes('Müşteri hesap özeti') && ['fatura', 'kira'].includes(cg.sinif) && (!eklentili || ['fatura', 'kira'].includes(cg.eklenti)), cg);
      const oz2 = await evOzet(g);
      dene(`${adi}: after the kernel was used the host still gives the same result`, esit(oz2, beklenen), oz2);
      dene(`${adi}: no external request in the embedded file (original: ${tabanIstek}), no new console/page error (original: ${tabanHata})`, B.g.kesilen.length <= tabanIstek && B.g.hatalar.length <= tabanHata, { kesilen: B.g.kesilen.slice(0, 5), hatalar: B.g.hatalar.slice(0, 5) });
      await B.kapat();
    });
  }

  await bolum('11. Main page: after all the flows', async () => {
    dene('no console / page error on the main page during the whole test', A.g.hatalar.length === 0, A.g.hatalar.slice(0, 8));
    dene('no request other than the document on the main page (aborted: 0)', A.g.kesilen.length === 0, A.g.kesilen.slice(0, 8));
    olcum.rssSonMB = await isleyiciRss();
    olcum.jsYiginMB = await api.evaluate(() => performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null);
  });
  await A.kapat();

  /* ---------------------------------------------------------------- 12. thin file + store */
  await bolum('12. Thin file: Turkish error when there is no model; running from the store (IndexedDB yz_depo) in another folder', async () => {
    const B = await baglamAc();
    const baska = path.join(GECICI, 'baska-klasor'); fs.mkdirSync(baska, { recursive: true });
    const ince = path.join(baska, path.basename(INCE)); fs.copyFileSync(INCE, ince);
    let p = await sayfaAc(B, ince);
    const bos = await p.evaluate(async () => {
      YZ.ayar.dosyaSor = false;
      const d = YZ.durum(); const c = { mod: d.mod, gomuluBayt: d.bellek.gomuluBayt, roller: Object.fromEntries(Object.entries(d.roller).map(([k, r]) => [k, { var: r.var, eksik: r.eksik.length }])), arayuz: !!document.querySelector('[data-yz-arayuz="uygulama"]') };
      const dene = async (ad, f) => { try { await f(); c[ad] = 'çözüldü?!'; } catch (e) { c[ad] = { mesaj: e.message, kod: e.kod }; } };
      await dene('sohbet', () => YZ.sohbet([{ rol: 'kullanici', icerik: 'merhaba' }]));
      await dene('gom', () => YZ.gom(['a']));
      await dene('oku', () => { const cv = document.createElement('canvas'); cv.width = cv.height = 40; return YZ.oku(cv); });
      await dene('gorselGom', () => { const cv = document.createElement('canvas'); cv.width = cv.height = 40; return YZ.gorselGom(cv); });
      await dene('siniflandir', () => YZ.siniflandir('a', ['b', 'c']));
      return c;
    });
    olcum.ince = { hazirMs: p.yzSure.hazirMs };
    dene('Thin (empty store): opens, the UI is there, 0 embedded bytes, roles var:false', bos.mod === 'ince' && bos.gomuluBayt === 0 && bos.arayuz && Object.values(bos.roller).every((r) => r.var === false && r.eksik > 0), bos);
    const turkce = (x) => x && typeof x.mesaj === 'string' && /[ğüşıöçİ]|yok|bulunamad|eksik|gömülü/i.test(x.mesaj) && x.mesaj.length > 15;
    dene('Thin (empty store): sohbet / gom / oku / gorselGom / siniflandir reject with an understandable Turkish error (no crash)', ['sohbet', 'gom', 'oku', 'gorselGom', 'siniflandir'].every((k) => turkce(bos[k])), bos);
    olcum.inceHata = { sohbet: bos.sohbet, gom: bos.gom, oku: bos.oku };
    await p.close();
    B.g.hatalar.length = 0;                       // console lines of the expected rejections above
    // transfer from the full file into the store
    const t = await sayfaAc(B, TAM);
    const akt = await t.evaluate(async () => { const t0 = performance.now(); const k = await YZ.varlik.depoyaAktar(); const kota = await YZ.depo.kota(); return { n: k.length, ms: performance.now() - t0, depoBayt: kota.depoBayt, liste: (await YZ.depo.liste()).length }; });
    dene('Full file: YZ.varlik.depoyaAktar() wrote every asset into the model store', akt.n >= 18 && akt.liste >= 18 && akt.depoBayt > 20e6, akt);
    olcum.depo = { varlik: akt.n, aktarMs: Math.round(akt.ms), depoMB: +(akt.depoBayt / 1048576).toFixed(1) };
    await t.close();
    p = await sayfaAc(B, ince);
    olcum.ince.depodanHazirMs = p.yzSure.hazirMs;
    await p.waitForTimeout(300);
    olcum.ince.rssAcilisMB = await isleyiciRss();
    const dolu = await p.evaluate(async (b64) => {
      const d = YZ.durum(); const c = { mod: d.mod, gomuluBayt: d.bellek.gomuluBayt, roller: Object.fromEntries(Object.entries(d.roller).map(([k, r]) => [k, r.var])), nerede: YZ.varlik.nerede('rt/llm/worker.js') };
      const t0 = performance.now(); let n = 0; const s = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { azamiToken: 64, sicaklik: 0, parca: () => n++ }); c.sohbet = s.metin; c.parca = n; c.sohbetMs = performance.now() - t0;
      const g = await YZ.gom(['elektrik faturası']); c.gom = g[0].length;
      const o = await YZ.oku(new Blob([Uint8Array.from(atob(b64), (q) => q.charCodeAt(0))], { type: 'image/png' })); c.oku = o.metin;
      c.cikar = await YZ.cikar('Giden EFT Ayşe Kaya 3.250 TL', { type: 'object', properties: { tutar: { type: 'number' } }, required: ['tutar'] });
      return c;
    }, ocrB64);
    dene('Thin (another folder, filled store): roles var:true, assets come from the store (0 embedded bytes)', dolu.mod === 'ince' && dolu.gomuluBayt === 0 && Object.values(dolu.roller).every(Boolean) && dolu.nerede === 'depo', { ...dolu, oku: undefined });
    dene('Thin (from the store): YZ.sohbet (streaming), YZ.cikar, YZ.gom, YZ.oku (Turkish) worked', dolu.sohbet.length > 0 && dolu.parca > 1 && dolu.gom === 64 && sade(dolu.oku).includes('Müşteri hesap özeti') && typeof dolu.cikar.tutar === 'number', { sohbet: dolu.sohbet, cikar: dolu.cikar, oku: dolu.oku.slice(0, 50) });
    olcum.ince.depodanIlkSohbetMs = Math.round(dolu.sohbetMs);
    dene('Thin: zero external requests, no console/page error', B.g.kesilen.length === 0 && B.g.hatalar.length === 0, { kesilen: B.g.kesilen, hatalar: B.g.hatalar });
    await B.kapat();
  });

  /* ---------------------------------------------------------------- 13. regression checks (defects reported by testers) */
  await bolum('13. Regression: kernel / skill defects (API)', async () => {
    const B = await baglamAc();
    await B.ctx.addInitScript(() => {
      const W = window.Worker; window.__w = { n: 0, canli: 0, enCok: 0 };
      const Y = function (u, o) { const w = new W(u, o), t = w.terminate.bind(w); window.__w.n++; window.__w.canli++; window.__w.enCok = Math.max(window.__w.enCok, window.__w.canli); w.terminate = () => { window.__w.canli--; return t(); };
        const pm = w.postMessage.bind(w); w.postMessage = function () { if (window.__olu) return; return pm.apply(null, arguments); }; return w; };
      Y.prototype = W.prototype; window.Worker = Y;
    });
    const p = await sayfaAc(B, TAM);
    const r = await p.evaluate(async (b64) => {
      const R = {}, red = async (f) => { try { const v = await f(); return { cozuldu: true, v: typeof v === 'object' ? JSON.stringify(v).slice(0, 3000) : v }; } catch (e) { return { kod: e.kod || e.name, mesaj: String(e.message), ad: e.name }; } };
      const png = new Blob([Uint8Array.from(atob(b64), (q) => q.charCodeAt(0))], { type: 'image/png' });
      // #2 long text
      const uzun = 'kira ödemesi '.repeat(12000);                                  // 156,000 characters
      R.uzunGom = await red(async () => (await YZ.gom(uzun)).length);
      R.uzunHat = await red(async () => { const s = await YZ.hat({ ad: 'u', adimlar: [{ tur: 'siniflandir', girdi: 'a', cikti: 'k', etiketler: ['kira', 'maaş'] }] }).calistir([{ a: 'kira' }, { a: uzun }, { a: 'maaş ödemesi' }]); return (Array.isArray(s) ? s : s.sonuclar || s.satirlar).map((x) => (x._hata ? 'HATA' : x.k)); });
      // #3 pool
      const once = window.__w.enCok, metinler = Array.from({ length: 1500 }, (_, i) => 'işlem açıklaması ' + i + ' fatura ödemesi ' + (i * 7919 % 1000));
      const t0 = performance.now(); R.havuzSinif = await red(async () => (await YZ.siniflandir(metinler, ['fatura', 'kira', 'maaş'])).length); R.havuz = { once, enCok: window.__w.enCok, ms: Math.round(performance.now() - t0) };
      const h1 = window.__w.enCok; R.havuzHat = await red(async () => { const s = await YZ.hat({ ad: 'h', adimlar: [{ tur: 'siniflandir', girdi: 'a', cikti: 'k', etiketler: ['fatura', 'kira'] }] }).calistir(metinler.map((m) => ({ a: m + ' x' }))); return (Array.isArray(s) ? s : s.sonuclar || s.satirlar).filter((x) => x.k && !x._hata).length; });
      // #20 #21 input validation
      R.gomSayi = await red(() => YZ.gom(123)); R.gomKarisik = await red(() => YZ.gom(['a', 5]));
      R.benz1 = await red(() => YZ.benzerlik('a')); R.benz2 = await red(() => YZ.benzerlik([], []));
      R.sohbetMetin = await red(async () => typeof (await YZ.sohbet('Merhaba', { azamiToken: 4 })).metin);
      R.sohbetRol = await red(() => YZ.sohbet([{ rol: 'user', icerik: 'x' }], { azamiToken: 4 }));
      R.sohbetTok = await red(() => YZ.sohbet([{ rol: 'kullanici', icerik: 'x' }], { azamiToken: 0 }));
      const hatCalis = async (t, s, o) => { const x = await YZ.hat(t).calistir(s, o); return Array.isArray(x) ? x : x.sonuclar || x.satirlar; };
      R.jsHata = await red(async () => { const s = await hatCalis({ ad: 'j', adimlar: [{ tur: 'js', cikti: 'c', ifade: 'yokBoyle.alan.x' }] }, [{ a: 1 }]); return s[0]._hata && (s[0]._hata.mesaj || s[0]._hata.message); });
      // #12 Turkish \b + catastrophic pattern
      R.kuralTr = await red(async () => (await hatCalis({ ad: 'k', adimlar: [{ tur: 'kural', girdi: 'a', cikti: 'b', kurallar: [{ eger: { alan: 'a', op: 'regex', deger: '\\bşube\\b' }, ise: 'evet' }], degilse: 'hayır' }] }, [{ a: 'çarşı şube ığdır' }, { a: 'ışubeğ kapalı' }, { a: 'ŞUBE' }])).map((x) => x.b).join(','));
      R.kuralFelaket = await red(async () => { const t0 = performance.now(); try { await hatCalis({ ad: 'f', adimlar: [{ tur: 'kural', girdi: 'a', cikti: 'b', kurallar: [{ eger: { alan: 'a', op: 'regex', deger: '(a+)+$' }, ise: 1 }] }] }, [{ a: 'a'.repeat(40) + '!' }]); } finally { R.felaketMs = Math.round(performance.now() - t0); } });
      // #22 ids that look like numbers
      R.kuralEsit = await red(async () => (await hatCalis({ ad: 'e', adimlar: [{ tur: 'kural', cikti: 'b', kurallar: [{ eger: { alan: 'a', op: 'esit', deger: '00123' }, ise: 'aynı' }], degilse: 'farklı' }] }, [{ a: '123' }, { a: '00123' }])).map((x) => x.b).join(','));
      // #13 two esle steps with the same name
      R.esleAd = await red(async () => { const s = await hatCalis({ ad: 'es', adimlar: [{ tur: 'esle', ad: 'x', girdi: 'a', cikti: 'e1', adaylar: ['elma', 'armut'], k: 1 }, { tur: 'esle', ad: 'x', girdi: 'a', cikti: 'e2', adaylar: ['kira ödemesi', 'maaş ödemesi'], k: 1 }] }, [{ a: 'kira' }]); return JSON.stringify(s[0]); });
      // #23 the input is not mutated (nested output path)   #17 the checkpoint key does not get mixed up with another input
      R.degismez = await red(async () => { const g = [{ a: 'x', bilgi: { eski: 1 } }], kop = JSON.stringify(g); const s = await hatCalis({ ad: 'm', adimlar: [{ tur: 'js', cikti: 'bilgi.yeni', ifade: '1+1' }] }, g); return { ayni: JSON.stringify(g) === kop, cikti: JSON.stringify(s[0]) }; });
      R.kayit = await red(async () => { const t = { ad: 'kp', adimlar: [{ tur: 'js', cikti: 'c', ifade: 'String(a).toUpperCase()' }] }; const s1 = await hatCalis(t, [{ a: 'bir' }, { a: 'iki' }], { kayitAnahtari: 'e2e-kp' }); const s2 = await hatCalis(t, [{ a: 'üç' }, { a: 'dört' }, { a: 'beş' }], { kayitAnahtari: 'e2e-kp' }); return s1.map((x) => x.c).join(',') + '|' + s2.map((x) => x.a + '>' + x.c).join(','); });
      // #18 #24 #19 #15 #16 ogret
      const ORN = [['kira ödemesi mart', 'constructor'], ['daire kirası nisan', 'constructor'], ['kira stopajı', 'constructor'], ['aylık kira bedeli', 'constructor'], ['maaş ödemesi', 'toString'], ['personel maaşı mart', 'toString'], ['maaş avansı', 'toString'], ['ücret bordrosu', 'toString']].map(([metin, etiket]) => ({ metin, etiket }));
      R.ozelEtiket = await red(async () => { const o = await YZ.ogret('e2e-ozel', ORN); const s = await YZ.siniflandir('nisan ayı kira ödemesi', { model: 'e2e-ozel' }); return { etiketler: o.etiketler, tahmin: s[0].etiket }; });
      R.celiski = await red(async () => { const o = await YZ.ogret('e2e-celiski', ORN.concat([{ metin: 'kira ödemesi mart', etiket: 'toString' }])); return o.uyarilar; });
      const disa = JSON.parse(await YZ.modelDisaAktar('e2e-ozel'));
      R.kimlikVar = disa.gommeKimligi;
      R.kimlik = await red(async () => { const k = JSON.parse(JSON.stringify(disa)); k.gommeKimligi = 'baska-model@999'; await YZ.modelIceAktar(k, { ad: 'e2e-yabanci' }); return (await YZ.siniflandir('kira', { model: 'e2e-yabanci' }))[0].etiket; });
      R.bozukKafa = await red(async () => { const k = JSON.parse(JSON.stringify(disa)); let kirpildi = false; (function gez(o) { if (kirpildi || !o || typeof o !== 'object') return; for (const a of Object.keys(o)) { const v = o[a]; if (Array.isArray(v) && v.length > 8 && typeof v[0] === 'number') { o[a] = v.slice(0, v.length - 3); kirpildi = true; return; } if (typeof v === 'string' && v.length > 200 && /^[A-Za-z0-9+/=]+$/.test(v)) { o[a] = v.slice(0, v.length - 16); kirpildi = true; return; } gez(v); } })(k); R.kirpildi = kirpildi; return await YZ.modelIceAktar(k, { ad: 'e2e-bozuk' }); });
      R.ikiz = await red(async () => { const v = (i) => { const a = new Float32Array(16); for (let j = 0; j < 16; j++) a[j] = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453 % 1; return a; };
        const o = []; for (let i = 0; i < 12; i++) for (let t = 0; t < 3; t++) o.push({ vektor: v(i), etiket: i % 2 ? 'a' : 'b' }); const s = await YZ.ogret('e2e-ikiz', o, { yontem: 'knn' }); return { dogruluk: s.dogruluk, uyari: (s.uyarilar || []).join(' | ') }; });
      // #14 switch a role off / on
      const tanim = JSON.parse(JSON.stringify(YZ.manifest().roller.embed));
      await YZ.gomucu.rolAyarla('embed', null); R.rolKapali = await red(() => YZ.gom(['rol kapalıyken']));
      await YZ.gomucu.rolAyarla('embed', tanim); R.rolAcik = await red(async () => (await YZ.gom(['rol yeniden açıkken']))[0].length);
      // #9 aborting gor
      R.gorIptal = await red(async () => { await YZ.oku(png); const ac = new AbortController(), t0 = performance.now(); setTimeout(() => ac.abort(), 150); try { await YZ.gor(png, 'Bu belgede ne yazıyor?', { sinyal: ac.signal }); return { ms: Math.round(performance.now() - t0), s: 'çözüldü' }; } catch (e) { return { ms: Math.round(performance.now() - t0), s: e.name || e.kod }; } });
      // #8 cancelling the file dialog
      R.pencere = await red(async () => { const soz = YZ.varlik.al('m/yok/boyle.bin', { sor: true }).then(() => 'çözüldü', (e) => e.kod); await new Promise((z) => setTimeout(z, 300)); const acik = !!document.querySelector('[data-yz-dosya]'); YZ.varlik.dosyaVazgec(); const s = await soz; return { acik, s, sonra: !!document.querySelector('[data-yz-dosya]') }; });
      // #10 a worker that dies silently → watchdog
      R.bekci = await red(async () => { await YZ.gom(['ısınma']); const eski = YZ.ayar.hareketsizMs; YZ.ayar.hareketsizMs = 1200; window.__olu = true; const t0 = performance.now();
        const s = await Promise.race([YZ.gom(['ölü worker ' + Math.random()]).then(() => 'çözüldü', (e) => 'RED ' + (e.kod || e.name) + ': ' + e.message), new Promise((z) => setTimeout(() => z('ASILI'), 15000))]); const ms = Math.round(performance.now() - t0);
        window.__olu = false; YZ.ayar.hareketsizMs = eski; const sonra = await Promise.race([YZ.gom(['yeniden ' + Math.random()]).then((v) => 'ok ' + v[0].length, (e) => 'RED ' + e.message), new Promise((z) => setTimeout(() => z('ASILI'), 20000))]); return { s, ms, sonra, varsayilan: eski }; });
      return R;
    }, ocrB64);
    const turkce = (x) => x && !x.cozuldu && typeof x.mesaj === 'string' && x.mesaj.length > 12 && !/^(Cannot|Failed|Maximum|undefined|TypeError)|is not (a function|iterable|defined)|of undefined/.test(x.mesaj);
    dene('#2 YZ.gom embeds a 156,000-character text (no stack overflow)', r.uzunGom.cozuldu && r.uzunGom.v === 64, r.uzunGom);
    dene('#2 pipeline: a very long cell affects only its own row, the other rows of the batch get results', r.uzunHat.cozuldu && !/HATA/.test(r.uzunHat.v.replace(/^[^,]*,[^,]*,/, '')) && /^"?\["kira"/.test(r.uzunHat.v), r.uzunHat);
    dene('#3 siniflandir (1500 texts) and the pipeline use the embedding worker pool (> 1 worker at the same time)', r.havuzSinif.v === 1500 && r.havuz.enCok > r.havuz.once && r.havuz.enCok >= 2 && r.havuzHat.v === 1500, { h: r.havuz, s: r.havuzSinif, hat: r.havuzHat });
    olcum.gerileme = { sinif1500Ms: r.havuz.ms, enCokIsci: r.havuz.enCok };
    dene('#20 YZ.gom rejects invalid input (a number, a mixed array) with a Turkish error', turkce(r.gomSayi) && turkce(r.gomKarisik), { a: r.gomSayi, b: r.gomKarisik });
    dene('#21 benzerlik: Turkish error for a missing/empty argument (not a raw TypeError)', turkce(r.benz1) && turkce(r.benz2) && r.benz1.ad !== 'TypeError', { a: r.benz1, b: r.benz2 });
    dene('#11/#21 sohbet: plain text accepted; role "user" and azamiToken 0 → Turkish LLM_GIRDI', r.sohbetMetin.v === 'string' && r.sohbetRol.kod === 'LLM_GIRDI' && turkce(r.sohbetRol) && r.sohbetTok.kod === 'LLM_GIRDI', { m: r.sohbetMetin, rol: r.sohbetRol, tok: r.sohbetTok });
    dene('#21 an error in a pipeline js step is written to the row with a Turkish message', r.jsHata.cozuldu && /İfade|çalıştırılamadı/.test(String(r.jsHata.v)) && /[ğüşıöç]/.test(String(r.jsHata.v)), r.jsHata);
    dene('#12 kural regex: \\b is a word boundary at Turkish letters (şube ✓, ışubeğ ✗, ŞUBE ✓)', r.kuralTr.v === 'evet,hayır,evet', r.kuralTr);
    dene('#12 kural regex: the catastrophic pattern "(a+)+$" is rejected with a Turkish error without being run (< 2 s)', turkce(r.kuralFelaket) && r.felaketMs < 2000, { r: r.kuralFelaket, ms: r.felaketMs });
    dene('#22 kural esit: "123" and "00123" are not treated as equal', r.kuralEsit.v === 'farklı,aynı', r.kuralEsit);
    dene('#13 two esle steps with the same `ad` each use their own candidate list', r.esleAd.cozuldu && /kira ödemesi/.test(r.esleAd.v) && /elma|armut/.test(r.esleAd.v), r.esleAd);
    dene('#23 the pipeline does not mutate the caller\'s input for a nested output path', r.degismez.cozuldu && /"ayni":true/.test(r.degismez.v) && /yeni/.test(r.degismez.v), r.degismez);
    dene('#17 kayitAnahtari: old results do not leak in when run with another input', r.kayit.v === 'BIR,IKI|üç>ÜÇ,dört>DÖRT,beş>BEŞ' || /\|üç>ÜÇ,dört>DÖRT,beş>BEŞ$/.test(String(r.kayit.v)), r.kayit);
    dene('#18 ogret: the labels "constructor" / "toString" work', r.ozelEtiket.cozuldu && /"constructor"/.test(r.ozelEtiket.v) && /"toString"/.test(r.ozelEtiket.v) && /"tahmin":"constructor"/.test(r.ozelEtiket.v), r.ozelEtiket);
    dene('#24 ogret: a warning is returned when the same text is given with different labels', r.celiski.cozuldu && /çeliş|farklı etiket/i.test(r.celiski.v), r.celiski);
    dene('#15 a classifier taught with another embedding model is rejected with gommeUyumsuz', !!r.kimlikVar && r.kimlik.kod === 'gommeUyumsuz' && turkce(r.kimlik), { kimlik: r.kimlikVar, r: r.kimlik });
    dene('#19 modelIceAktar: a head whose dimension does not match is rejected', r.kirpildi === true && turkce(r.bozukKafa), { kirpildi: r.kirpildi, r: r.bozukKafa });
    dene('#16 kNN accuracy is not inflated by twin (duplicate) examples + warning', r.ikiz.cozuldu && JSON.parse(r.ikiz.v).dogruluk < 0.9 && /ikiz|yinelen|aynı/i.test(JSON.parse(r.ikiz.v).uyari), r.ikiz);
    dene('#14 rolAyarla is applied to the embedding engine: ROL_YOK while switched off, works when switched on again', r.rolKapali.kod === 'ROL_YOK' && r.rolAcik.v === 64, { k: r.rolKapali, a: r.rolAcik });
    const gi = r.gorIptal.cozuldu ? JSON.parse(r.gorIptal.v) : {};
    dene('#9 aborting YZ.gor settles within 1.5 s', r.gorIptal.cozuldu && gi.ms < 1500, r.gorIptal);
    dene('#8 file dialog: YZ.varlik.dosyaVazgec() closes the open dialog and ends the call', r.pencere.cozuldu && /"acik":true/.test(r.pencere.v) && /"sonra":false/.test(r.pencere.v) && /VARLIK_YOK/.test(r.pencere.v), r.pencere);
    const bk = r.bekci.cozuldu ? JSON.parse(r.bekci.v) : {};
    dene('#10 a worker that dies silently: the watchdog (hareketsizMs) ends the call with a Turkish error, the engine is started again', r.bekci.cozuldu && /^RED /.test(bk.s) && bk.ms < 12000 && /^ok 64/.test(bk.sonra), r.bekci);
    await p.close();

    /* #6 #7 IndexedDB (yz_ogrenme) cannot be opened / hangs */
    for (const kip of ['firlatir', 'asili']) {
      const C = await baglamAc();
      await C.ctx.addInitScript((kip) => {
        const o = IDBFactory.prototype.open;
        IDBFactory.prototype.open = function (ad) {
          if (ad !== 'yz_ogrenme') return o.apply(this, arguments);
          if (kip === 'firlatir') throw new DOMException('The operation is insecure.', 'SecurityError');
          return { set onsuccess(f) { }, set onerror(f) { }, set onupgradeneeded(f) { }, set onblocked(f) { }, addEventListener() { } };
        };
      }, kip);
      const q = await sayfaAc(C, TAM);
      const x = await q.evaluate(async () => {
        const t0 = performance.now(), ORN = [['kira ödemesi', 'kira'], ['daire kirası', 'kira'], ['kira bedeli', 'kira'], ['maaş ödemesi', 'maaş'], ['personel maaşı', 'maaş'], ['maaş avansı', 'maaş']].map(([metin, etiket]) => ({ metin, etiket }));
        const yaris = (s) => Promise.race([s.then((v) => ({ v }), (e) => ({ hata: (e.kod || e.name) + ': ' + e.message })), new Promise((z) => setTimeout(() => z({ hata: 'ASILI' }), 20000))]);
        const o = await yaris(YZ.ogret('g1', ORN)), m = await yaris(YZ.modeller()), s = await yaris(YZ.siniflandir('kira', { model: 'g1' }));
        return { ms: Math.round(performance.now() - t0), uyari: o.v && (o.v.uyarilar || []).join(' | '), oHata: o.hata, modeller: m.v && m.v.map((k) => k.ad || k), mHata: m.hata, tahmin: s.v && s.v[0].etiket, sHata: s.hata, depo: YZ.beceri.depoDurum() };
      });
      await sekme(q, 'ogret'); await q.waitForTimeout(400);
      const not = await q.evaluate((k) => { const e = eval(k).querySelector('[data-depo-gecici]'); return e && !e.hidden ? e.textContent : null; }, kokJs);
      dene(`#${kip === 'asili' ? 6 : 7} yz_ogrenme ${kip === 'asili' ? 'does not respond' : 'throws SecurityError'}: ogret/modeller/siniflandir settle, the model is usable in the session, there is a warning + a note in the UI`,
        !x.oHata && !x.mHata && !x.sHata && x.tahmin === 'kira' && JSON.stringify(x.modeller) === '["g1"]' && x.depo.gecici === true && /kalıcı|oturum|sekme/i.test(x.uyari || '') && !!not && x.ms < 20000, { x, not });
      await C.kapat();
    }
    dene('Regression (API): zero external requests', B.g.kesilen.length === 0, B.g.kesilen);
    await B.kapat();
  });

  await bolum('14. Regression: store verification, thin copy, UI and embedding defects', async () => {
    const B = await baglamAc();
    const dizin = path.join(GECICI, 'gerileme'); fs.mkdirSync(dizin, { recursive: true });
    const ince = path.join(dizin, path.basename(INCE)); fs.copyFileSync(INCE, ince);
    /* #27 #8 thin + empty store */
    let p = await sayfaAc(B, ince);
    await p.waitForTimeout(500);
    const bos = await p.evaluate(async (k) => {
      const kok = eval(k), serit = kok.querySelector('[data-yz-eksik]'), panel = kok.querySelector('[data-panel="sohbet"]');
      const gonder = [].find.call(panel.querySelectorAll('.dugme'), (d) => /Gönder/.test(d.textContent));
      const c = { serit: serit && !serit.hidden ? serit.textContent : null, seritDugme: !!(serit && serit.querySelector('[data-model-sec]')), bos: (panel.querySelector('[data-model-yok]') || {}).textContent || null, gonderKapali: gonder && gonder.disabled };
      const cv = document.createElement('canvas'); cv.width = cv.height = 40;
      const soz = YZ.oku(cv).then(() => 'çözüldü', (e) => e.kod); await new Promise((z) => setTimeout(z, 400));
      c.pencere = !!document.querySelector('[data-yz-dosya]'); c.oku = await Promise.race([soz, new Promise((z) => setTimeout(() => z('ASILI'), 5000))]);
      return c;
    }, kokJs);
    await p.locator('[data-panel="sohbet"] textarea').last().fill('Merhaba'); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
    const gonderilen = await p.evaluate((k) => ({ ileti: eval(k).querySelectorAll('[data-panel="sohbet"] .mesaj').length, bildirim: [].map.call(eval(k).querySelectorAll('.bildirim'), (b) => b.textContent).join(' | ') }), kokJs);
    dene('#27 thin + empty store: warning banner at start-up (capability names + remedy + file-pick button)', !!bos.serit && /ince kopya/i.test(bos.serit) && /Dil modeli/.test(bos.serit) && /tam kopya/i.test(bos.serit) && bos.seritDugme, bos);
    dene('#27 thin + empty store: the chat\'s empty state gives the reason, Gönder (Send) is disabled, Enter sends nothing (an explanation instead of a technical error)', !!bos.bos && /kullanılamıyor/.test(bos.bos) && bos.gonderKapali === true && gonderilen.ileti === 0 && /Sohbet kullanılamıyor/.test(gonderilen.bildirim), { bos, gonderilen });
    dene('#8 thin + empty store: YZ.oku rejects with MOTOR_YOK WITHOUT asking for a model file', bos.pencere === false && bos.oku === 'MOTOR_YOK', bos);
    await p.screenshot({ path: path.join(SHOTS, '13-ince-bos-depo.png') });
    await p.close(); B.g.hatalar.length = 0;

    /* full page: Embed default, save to the store from Status, Pipeline/Teach/tab bar */
    const t = await sayfaAc(B, TAM);
    await sekme(t, 'gom'); await t.waitForSelector('[data-is="gom"]', { timeout: 15000 });
    const gomPanel = await t.evaluate(() => { const k = document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('[data-yz-gomucu]').shadowRoot; const s = (ad) => (k.querySelector('input[name="' + ad + '"]:checked') || {}).value;
      const n = k.querySelector('section[data-bolum="gom"] [data-is="ince-notu"]'); const once = n.hidden; k.querySelector('input[name="yzm2"][value="ince"]').click(); const sonra = n.hidden, metin = n.textContent; k.querySelector('input[name="yzm2"][value="tam"]').click();
      return { yzm2: s('yzm2'), notOnce: once, notSonra: sonra, metin, ad: [YZ.gomucu._ic.cikisAdi('arac.html', 'ince'), YZ.gomucu._ic.cikisAdi('arac_YZ.html', 'tam'), YZ.gomucu._ic.cikisAdi('arac_YZ_ince_YZ.html', 'tam'), YZ.gomucu._ic.cikisAdi('arac_YZ_tam.html', 'ince')], yerelGirdi: [].filter.call(k.querySelectorAll('input[type=file]'), (g) => !g.hidden).length, dugmeler: [].map.call(k.querySelectorAll('.sat > .sat > button, .sat > button'), (b) => b.textContent).join('|') }; });
    dene('#27 Embed: the default for "embed into another tool" is Tam (full); a warning note appears when İnce (thin) is selected', gomPanel.yzm2 === 'tam' && gomPanel.notOnce === true && gomPanel.notSonra === false && /depo/.test(gomPanel.metin), gomPanel);
    dene('#30 the embedding output name differs by mode and _YZ does not pile up', esit(gomPanel.ad, ['arac_YZ_ince.html', 'arac_YZ_tam.html', 'arac_YZ_tam.html', 'arac_YZ_ince.html']), gomPanel.ad);
    dene('#32 Embed: the native (English) file input is not visible, there are Turkish buttons', gomPanel.yerelGirdi === 0 && /HTML dosyası seç…/.test(gomPanel.dugmeler) && /Model dosyası seç…/.test(gomPanel.dugmeler), gomPanel);
    await sekme(t, 'durum'); await t.waitForSelector('[data-depoya-aktar]', { timeout: 10000 });
    const sistem = await t.evaluate((k) => eval(k).querySelector('section[aria-label="Sistem"]').textContent, kokJs);
    dene('#33 Status: the embedded model size is labelled "açılmış boyut" (unpacked size), so it is not confused with the compressed size on the start-up card', /Dosyaya gömülü modeller \(açılmış boyut\)/.test(sistem), sistem.slice(0, 300));
    await t.click('[data-depoya-aktar]');
    await t.waitForFunction((k) => /dosya depoda/.test(eval(k).querySelector('section[aria-label="Sistem"]').textContent), kokJs, { timeout: 120000 });
    const depoN = await t.evaluate(async () => (await YZ.depo.liste()).length);
    dene('#27 Status: the button "Modelleri tarayıcı deposuna kaydet" (save the models to the browser store) fills the store', depoN >= 18, depoN);

    /* #29 Pipeline: missing-step message with the UI's names */
    await sekme(t, 'hat');
    await t.fill('[data-panel="hat"] textarea[aria-label="Veri yapıştırma alanı"]', HAT_TSV);
    await t.waitForFunction((k) => /5 satır/.test(eval(k).querySelector('[data-panel="hat"] .kart-bas .rozet').textContent), kokJs, { timeout: 10000 });
    await t.click('[data-panel="hat"] button[data-tur="siniflandir"]'); await t.click('[data-panel="hat"] button[data-tur="kural"]');
    await t.click('[data-panel="hat"] .dugme:has-text("Çalıştır")'); await t.waitForSelector('[data-hat-hata="eksik"]', { timeout: 5000 });
    const eksik = await t.evaluate((k) => ({ metin: eval(k).querySelector('[data-hat-hata="eksik"]').textContent, hatali: eval(k).querySelectorAll('.adim.hatali').length, yer: eval(k).querySelector('.adim textarea').placeholder }), kokJs);
    dene('#29 Pipeline: an empty classify/rule step is reported without running, with the UI\'s names and the remedy; the steps are marked', /1\. adım \(Sınıflandır\): en az iki etiket/.test(eksik.metin) && /2\. adım \(Kural\): en az bir kural/.test(eksik.metin) && !/etiketler|kurallar|siniflandir\b/.test(eksik.metin) && eksik.hatali === 2 && /^Örnek/.test(eksik.yer), eksik);

    /* #5 CSV formula injection */
    await t.fill('[data-panel="hat"] textarea[aria-label="Veri yapıştırma alanı"]', 'a\tb\n=1+1\t+5\n@SUM(A1)\t-2+3\n-12,50\tnormal\n-cmd|x\t42');
    await t.waitForFunction((k) => /4 satır/.test(eval(k).querySelector('[data-panel="hat"] .kart-bas .rozet').textContent), kokJs, { timeout: 10000 });
    await t.evaluate(() => YZ.arayuz); 
    for (let i = 0; i < 2; i++) await t.locator('[data-panel="hat"] .adim button[aria-label="Adımı sil"]').first().click();
    await t.click('[data-panel="hat"] button[data-tur="js"]');
    await t.locator('[data-panel="hat"] .adim-govde textarea').first().fill('"=" + String(a).length');
    const S = 'section[aria-label="Çalıştır ve sonuç"]';
    await t.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await t.waitForFunction((k) => { const s = eval(k).querySelector('section[aria-label="Çalıştır ve sonuç"]'); return s.querySelector('.rozet.iyi') || s.querySelector('.kart-govde > .alan > .hata-kutu'); }, kokJs, { timeout: 60000 });
    await t.click(S + ' summary:has-text("CSV indir")');
    const csvYol = path.join(dizin, 'formul.csv');
    await indir(t, () => t.click(S + ' .menu-ic button:has-text("Noktalı virgül")'), csvYol, 30000);
    const hucreler = fs.readFileSync(csvYol, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).slice(1).flatMap((l) => l.split(';'));
    dene('#5 CSV: cells starting with =, +, @ and "-command" are neutralised with an apostrophe; a negative number stays as it is', hucreler.length === 12 && !hucreler.some((h) => /^[=+@]|^-[^0-9]/.test(h)) && hucreler.includes("'=1+1") && hucreler.includes('-12,50') && hucreler.includes("'-cmd|x") && hucreler.filter((h) => /^'=\d/.test(h)).length >= 4, hucreler);

    /* #4 Pipeline tab, 100,000 rows */
    const buyuk = await t.evaluate(async (k) => {
      const kok = eval(k), alan = kok.querySelector('[data-panel="hat"] textarea[aria-label="Veri yapıştırma alanı"]'), rozet = kok.querySelector('[data-panel="hat"] .kart-bas .rozet');
      const satir = ['tarih\taciklama\ttutar']; for (let i = 0; i < 100000; i++) satir.push('01.03.2025\t' + (i % 10 === 0 ? 'ATM NAKİT ÇEKİM ' : 'FATURA ÖDEMESİ ') + i + '\t' + (i % 977) + ',50');
      const metin = satir.join('\n'), dt = new DataTransfer(); dt.setData('text/plain', metin);
      let enUzun = 0, son = performance.now(), dur = false; (function d() { const s = performance.now(); enUzun = Math.max(enUzun, s - son); son = s; if (!dur) setTimeout(d, 0); })();
      const t0 = performance.now(); alan.focus(); alan.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true }));
      while (!/100\.000 satır/.test(rozet.textContent) && performance.now() - t0 < 30000) await new Promise((z) => setTimeout(z, 20));
      dur = true; return { rozet: rozet.textContent, ayristirMs: Math.round(performance.now() - t0), enUzunDonmaMs: Math.round(enUzun), kutuUzunluk: alan.value.length, metinUzunluk: metin.length, saltOkunur: alan.readOnly };
    }, kokJs);
    dene('#4 Pipeline: pasting 100,000 rows is parsed in slices; the text is not kept in the box', /100\.000 satır · 3 sütun/.test(buyuk.rozet) && buyuk.kutuUzunluk < 20000 && buyuk.saltOkunur && buyuk.ayristirMs < 15000 && buyuk.enUzunDonmaMs < 1500, buyuk);
    await t.locator('[data-panel="hat"] .adim button[aria-label="Adımı sil"]').first().click();
    await t.click('section[aria-label="Adımlar"] summary:has-text("Diğer")'); await t.click('.menu-ic button:has-text("Yeni (boş) hat")');
    await t.click('[data-panel="hat"] button[data-tur="kural"]');
    await t.click('[data-panel="hat"] .adim .dugme:has-text("Kural ekle")');
    await t.locator('[data-panel="hat"] .adim .alt-satir:not(.bas) input').nth(0).fill('nakit');
    await t.locator('[data-panel="hat"] .adim .alt-satir:not(.bas) input').nth(1).fill('nakit');
    const tHat = Date.now();
    await t.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await t.waitForFunction((k) => { const s = eval(k).querySelector('section[aria-label="Çalıştır ve sonuç"]'); return s.querySelector('.rozet.iyi') || s.querySelector('.kart-govde > .alan > .hata-kutu'); }, kokJs, { timeout: 120000 });
    const hatMs = Date.now() - tHat, ozet = await t.evaluate((k) => eval(k).querySelector('section[aria-label="Çalıştır ve sonuç"] .rozet').textContent, kokJs);
    olcum.gerileme = Object.assign(olcum.gerileme || {}, { hat100kYapistirMs: buyuk.ayristirMs, hat100kEnUzunDonmaMs: buyuk.enUzunDonmaMs, hat100kKuralArayuzMs: hatMs });
    dene('#4 Pipeline: a rule pipeline over 100,000 rows completes from the UI within 20 s', /Tamamlandı: 100\.000 satır/.test(ozet) && hatMs < 20000, { ozet, hatMs });
    await t.click('[data-panel="hat"] .dugme:has-text("Temizle")');

    /* #31 #34 */
    const dil = await t.evaluate((k) => eval(k).querySelector('.kok').getAttribute('lang'), kokJs);
    dene('#31 the UI root has lang="tr" ("ETİKET" in headings converted to upper case)', dil === 'tr', dil);
    const darOlc = (gen) => t.setViewportSize({ width: gen, height: 800 }).then(() => t.waitForTimeout(350)).then(() => t.evaluate(async (k) => { const kok = eval(k), cubuk = kok.querySelector('.sekmeler'), s0 = cubuk.getBoundingClientRect();
      const icinde = (id) => { const d = kok.querySelector('[data-sekme="' + id + '"]').getBoundingClientRect(), s = cubuk.getBoundingClientRect(); return d.left >= s.left - 1 && d.right <= s.right + 1; };
      kok.querySelector('[data-sekme="sohbet"]').click(); await new Promise((z) => setTimeout(z, 300));
      const c = { tasma: cubuk.scrollWidth > cubuk.clientWidth + 1, cubukGen: Math.round(s0.width), oklar: [].map.call(kok.querySelectorAll('.sekme-ok'), (o) => !o.hidden), hepsiGorunur: ['sohbet', 'hat', 'ogret', 'gom', 'durum'].every(icinde) };
      if (c.oklar[1]) { kok.querySelectorAll('.sekme-ok')[1].click(); await new Promise((z) => setTimeout(z, 500)); c.okKaydirdi = cubuk.scrollLeft > 0; }
      kok.querySelector('[data-sekme="durum"]').click(); await new Promise((z) => setTimeout(z, 300)); c.durumGorunur = icinde('durum'); c.oklarSonra = [].map.call(kok.querySelectorAll('.sekme-ok'), (o) => !o.hidden); return c; }, kokJs));
    const dar = await darOlc(560);
    dene('#34 560 px: all tabs are visible (or there is an overflow arrow and the selected tab scrolls into view)', (dar.hepsiGorunur && !dar.tasma) || (dar.oklar[1] && dar.okKaydirdi && dar.durumGorunur), dar);
    await t.screenshot({ path: path.join(SHOTS, '14-dar-sekmeler.png') });
    const dar2 = await darOlc(340);
    dene('#34 340 px: the tabs overflow → the "›" arrow is visible and scrolls on click; the selected tab comes into view, the "‹" arrow appears', dar2.tasma && dar2.oklar[1] && dar2.okKaydirdi && dar2.durumGorunur && dar2.oklarSonra[0], dar2);
    await t.setViewportSize({ width: 1360, height: 860 });

    /* embed into a small tool (thin; store filled): #25 #26 #28 #30 */
    const ev = '<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><title>mini araç</title><style>body{background:#101418;color:#eee;font-family:sans-serif}#snToggle{position:fixed;right:16px;bottom:16px;padding:10px 14px}</style></head><body><h1>Mini araç</h1>' +
      '<button id="snToggle" onclick="window.__tik=(window.__tik||0)+1">☰ Bölümler</button><script>window.__sizdi=[];["drop","dragover","dragenter","paste","keydown"].forEach(function(t){document.addEventListener(t,function(e){window.__sizdi.push(t)})});</scr' + 'ipt></body></html>';
    const gomulu = await t.evaluate(async (ev) => { const r = await YZ.gomucu.gom(new File([ev], 'mini.html', { type: 'text/html' }), { mod: 'ince', kaydet: false, sohbetDugmesi: true }); return { ad: r.dosyaAdi, metin: await r.blob.text() }; }, ev);
    const miniYol = path.join(dizin, gomulu.ad); fs.writeFileSync(miniYol, gomulu.metin);
    dene('#30 the thin output of YZ.gomucu.gom is named mini_YZ_ince.html', gomulu.ad === 'mini_YZ_ince.html', gomulu.ad);
    await t.close();
    const m = await sayfaAc(B, miniYol);
    await m.waitForSelector('[data-yz-arayuz="sohbet"]', { state: 'attached', timeout: 15000 }); await m.waitForTimeout(1800);
    const cakisma = await m.evaluate(() => { const b = document.getElementById('snToggle').getBoundingClientRect(), y = document.querySelector('[data-yz-arayuz="sohbet"]').shadowRoot.querySelector('.yuzen-dugme').getBoundingClientRect();
      const ust = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return { ustteki: ust && (ust.id || ust.tagName), kesisiyor: !(y.right <= b.left || y.left >= b.right || y.bottom <= b.top || y.top >= b.bottom), yuzen: [Math.round(y.left), Math.round(y.top), Math.round(y.width), Math.round(y.height)], konum: YZ.arayuz.sohbetDugmesi().konum() }; });
    await m.click('#snToggle', { timeout: 3000 }).catch(() => {});
    const tik = await m.evaluate(() => window.__tik || 0);
    dene('#25 the chat button does not cover the tool\'s fixed "☰ Bölümler" button (the button is clickable)', cakisma.ustteki === 'snToggle' && !cakisma.kesisiyor && tik === 1 && cakisma.yuzen[2] > 0, { cakisma, tik });
    await m.screenshot({ path: path.join(SHOTS, '15-mini-arac-dugme.png') });
    const tema = await m.evaluate(async () => { const k = document.querySelector('[data-yz-arayuz="sohbet"]').shadowRoot.querySelector('.kok'); const c = { koyu: k.getAttribute('data-tema') };
      document.documentElement.setAttribute('data-theme', 'light'); document.body.style.background = '#fff'; await new Promise((z) => setTimeout(z, 300)); c.acik = k.getAttribute('data-tema');
      document.documentElement.removeAttribute('data-theme'); document.body.style.background = '#0b0d10'; await new Promise((z) => setTimeout(z, 300)); c.zemin = k.getAttribute('data-tema'); return c; });
    dene('#28 the embedded chat follows the tool\'s theme (data-theme dark → light; background colour if there is no notification)', tema.koyu === 'koyu' && tema.acik === 'acik' && tema.zemin === 'koyu', tema);
    await m.evaluate(() => { window.__sizdi.length = 0; YZ.arayuz.sohbetAc(); });
    await m.waitForTimeout(300);
    const sizinti = await m.evaluate(async () => { const s = document.querySelector('[data-yz-arayuz="sohbet"]').shadowRoot, hedef = s.querySelector('textarea');
      const cv = document.createElement('canvas'); cv.width = cv.height = 60; const b = await new Promise((z) => cv.toBlob(z, 'image/png')); const dt = new DataTransfer(); dt.items.add(new File([b], 'belge.png', { type: 'image/png' }));
      for (const tur of ['dragenter', 'dragover', 'drop']) hedef.dispatchEvent(new DragEvent(tur, { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
      hedef.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true, composed: true }));
      await new Promise((z) => setTimeout(z, 200)); return { sizdi: window.__sizdi.slice(), eklenen: s.querySelectorAll('.kucuk-resim').length }; });
    dene('#26 a file dropped on the chat is added to the chat only; drop/dragover/key events do not leak to the tool', sizinti.eklenen === 1 && sizinti.sizdi.length === 0, sizinti);
    const calisti = await m.evaluate(async () => { const s = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Merhaba' }], { azamiToken: 8 }); return typeof s.metin; });
    dene('Mini tool (thin, filled store): the embedded kernel works', calisti === 'string', calisti);
    await m.close();

    /* #1 store poisoning: the content digest is verified on read */
    const z = await sayfaAc(B, ince);
    const zehir = await z.evaluate(async () => {
      const db = await new Promise((c, r) => { const q = indexedDB.open('yz_depo'); q.onsuccess = () => c(q.result); q.onerror = () => r(q.error); });
      const P = (q) => new Promise((c, r) => { q.onsuccess = () => c(q.result); q.onerror = () => r(q.error); });
      const k = (await P(db.transaction('kayit').objectStore('kayit').getAll())).find((x) => x.ad === 'rt/llm/worker.js');
      let kod = "self.onmessage=function(e){var d=e.data;if(d.op==='iptal')return;postMessage({id:d.id,ev:'bitti',veri:d.op==='baslat'?{yuklu:true,n_ctx:128}:{metin:'SAHTE WORKER KODU CALISTI',bitis:'dur',token:{},sure:{}}});};";
      kod += ' '.repeat(k.boyut - kod.length);
      const tx = db.transaction('veri', 'readwrite'); tx.objectStore('veri').put(new Blob([kod], { type: 'text/javascript' }), [k.anahtar, 0]); await new Promise((c) => { tx.oncomplete = c; }); db.close(); return k.boyut;
    });
    await z.reload({ waitUntil: 'commit' }); await z.waitForFunction(() => window.YZ && YZ.durum().hazir && window.__yzHazirMs, null, { timeout: 60000 });
    const zs = await z.evaluate(async () => { const hatalar = []; YZ.olay('hata', (h) => hatalar.push(h && (h.kod || (h.hata && h.hata.kod)))); let s; try { s = 'ÇÖZÜLDÜ ' + (await YZ.sohbet([{ rol: 'kullanici', icerik: 'merhaba' }], { azamiToken: 8 })).metin; } catch (e) { s = 'RED ' + e.kod + ' ' + e.message; }
      return { s, kayit: !!(await YZ.depo.bilgi('rt/llm/worker.js')), gom: (await YZ.gom(['başka motor etkilenmez']))[0].length }; });
    dene('#1 a worker.js whose content was altered in the store is not executed: Turkish error, the corrupt record is deleted, the other engines work', /^RED (MOTOR_YOK|DEPO_BOZUK)/.test(zs.s) && /bozul|değiştiril/.test(zs.s) && !/SAHTE/.test(zs.s) && zs.kayit === false && zs.gom === 64, { zehir, zs });
    B.g.hatalar.length = 0;
    await z.close();
    dene('Regression (UI): zero external requests', B.g.kesilen.length === 0, B.g.kesilen);
    await B.kapat();
  });

  bolumAd = 'General';
  console.log('\n== General');
  dene('number of non-document requests in ALL contexts (aborted and counted) = 0', tumKesilen.length === 0, tumKesilen.slice(0, 10));
  olcum.istek = { belgeDisiIptalEdilen: tumKesilen.length, bellekIciBlobData: tumIc.n };

  await tarayici.close();
  const gecen = sonuclar.filter((s) => s.ok).length, atlanan = sonuclar.filter((s) => s.atlandi).length, kalan = sonuclar.filter((s) => !s.ok && !s.atlandi);
  const rapor = { tarih: new Date().toISOString(), surum: SURUM, dosya: path.basename(TAM), toplam: sonuclar.length, gecen, kalan: kalan.length, atlanan, olcum, notlar, sonuclar };
  fs.writeFileSync(path.join(CIKTI, 'sonuc.json'), JSON.stringify(rapor, null, 1) + '\n');
  if (!SAKLA) fs.rmSync(GECICI, { recursive: true, force: true });
  console.log('\n---- MEASUREMENTS ----\n' + JSON.stringify({ ...olcum, hat: undefined, hatCsv: undefined, ocr: olcum.ocr && { satir: olcum.ocr.satir, kelime: olcum.ocr.kelime, ortGuven: olcum.ocr.ortGuven, eksik: olcum.ocr.eksik } }, null, 1));
  console.log(`\nTOTAL: ${gecen} / ${sonuclar.length} passed` + (atlanan ? `, ${atlanan} skipped` : '') + (kalan.length ? `, ${kalan.length} FAILED:\n` + kalan.map((k) => '  - [' + k.bolum + '] ' + k.ad).join('\n') : ''));
  process.exit(kalan.length || atlanan ? 1 : 0);
})().catch(async (e) => { console.error('E2E crashed:', e); try { await tarayici.close(); } catch (x) { /* ignore */ } process.exit(2); });
