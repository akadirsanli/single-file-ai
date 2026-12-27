// Playwright test of the English interface: file://, network blocked, mock YZ. Covers: no Turkish text left on any tab, switching the
// language at runtime, persistence across reload, navigator.language fallback, the programmatic overrides, kernel error-code mapping,
// English system prompts, and English number formats. Also writes the English screenshots to ../shots-en (1280×800, deviceScaleFactor 2).
// Run: node test/en.js        (the Turkish pass is test/test.js)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');

const KOK = path.resolve(__dirname, '..');
const SHOTS = path.join(KOK, 'shots-en');
const GECICI = require('./fixtures').hazirla();
fs.mkdirSync(SHOTS, { recursive: true });
const url = (p) => pathToFileURL(path.join(KOK, p)).href;

const sonuclar = [];
function kontrol(ad, kosul, ayrinti) {
  sonuclar.push({ ad, gecti: !!kosul, ayrinti });
  console.log((kosul ? '  PASS  ' : '  FAIL  ') + ad + (ayrinti !== undefined ? '  → ' + ayrinti : ''));
}
async function bolum(ad, fn) {
  console.log('\n== ' + ad);
  try { await fn(); } catch (e) { kontrol(ad + ' (unexpected error)', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
}

/* Looks for leftover Turkish in everything a user can see or a screen reader can read inside the UI's shadow roots: text nodes,
   placeholders, aria-labels, titles, alt texts. Turkish = a Turkish-specific letter, or one of the common Turkish UI words that have
   none. Skipped: elements marked lang="tr" (the "TR" switch button, titled "Türkçe") and the strings in `izin` (user data). */
const tara = (page, izin) => page.evaluate((izin) => {
  const HARF = /[çğıöşüÇĞİÖŞÜ]/;
  const SOZ = /(^|[^\p{L}\p{N}_"'{.\[-])(durum|dosya|dosyalar|metin|etiket|etiketler|kural|kurallar|veri|yeni|kaydet|temizle|kopyala|uygula|dene|sistem|motorlar|cihaz|bellek|boyut|kaynak|hata|yenile|sohbet|diller|dil|sekme|sayfa|yok|ekle|genel|belge|soru|siz|asistan|adaylar|rotalar|yerel|model yok|deneme|sahte)(?![\p{L}\p{N}_"'}\]-])/iu;
  const bulgu = [];
  const bak = (t, yer) => {
    if (!t) return;
    let s = t; izin.forEach((a) => { s = s.split(a).join(' '); });
    if (HARF.test(s) || SOZ.test(s)) bulgu.push(yer + ': ' + t.trim().slice(0, 90));
  };
  const gez = (n) => {
    if (n.nodeType === 3) return bak(n.nodeValue, 'text');
    if (n.nodeType === 11) return n.childNodes.forEach(gez);
    if (n.nodeType !== 1 || n.getAttribute('lang') === 'tr') return;
    for (const a of ['placeholder', 'aria-label', 'title', 'alt', 'data-rozet']) bak(n.getAttribute(a), a);
    n.childNodes.forEach(gez);
  };
  document.querySelectorAll('[data-yz-arayuz]').forEach((e) => gez(e.shadowRoot));
  return bulgu;
}, izin || []);

(async () => {
  // 0. static check of the language table
  console.log('== Language table');
  let statik = '';
  try { statik = String(execFileSync(process.execPath, [path.join(__dirname, 'i18n-check.js')])).trim(); } catch (e) { statik = String(e.stdout || e.message).trim(); }
  kontrol('every marked string has an English entry, no unused entry, placeholders match', /^i18n-check: ok/m.test(statik), statik.split('\n').slice(-3).join(' | '));

  const browser = await chromium.launch();
  const disIstekler = [], konsolHatalari = [];
  async function yeniSayfa(secenek) {
    const context = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, acceptDownloads: true, locale: 'en-US' }, secenek || {}));
    await context.route(/^(https?|wss?):/, (r) => { disIstekler.push(r.request().url()); r.abort(); });
    const page = await context.newPage();
    page.on('request', (r) => { if (!/^(file|blob|data|about):/.test(r.url())) disIstekler.push(r.url()); });
    page.on('console', (m) => { if (m.type() === 'error') konsolHatalari.push(m.text()); });
    page.on('pageerror', (e) => konsolHatalari.push('pageerror: ' + e.message));
    return { context, page };
  }
  const cek = (page, ad) => page.screenshot({ path: path.join(SHOTS, ad + '.png') });
  const hizlandir = (page, ms) => page.evaluate((g) => { window.YZ.sahteAyar.gecikme = g; }, ms == null ? 3 : ms);
  const sekme = async (page, id) => { await page.click(`[data-sekme="${id}"]`); await page.waitForSelector(`[data-panel="${id}"]:not([hidden])`); };
  const sekmeAdlari = (page) => page.locator('[role=tab]').allTextContents().then((l) => l.join('|'));
  const ac = async (page) => { await page.goto(url('dist/ui-deneme.html')); await page.waitForSelector('.yukleme', { state: 'hidden' }); };
  const temiz = async (page, ad, izin) => { const b = await tara(page, izin); kontrol(ad + ': no Turkish text left', b.length === 0, b.length ? b.length + ' found: ' + b.slice(0, 6).join(' || ') : undefined); };
  const HAT = '[data-panel="hat"]', CALISTIR = HAT + ' section.kart >> nth=2 >> .kart-bas .dugme.birincil';

  // test image (an English receipt) for the OCR card
  const PNG = path.join(GECICI, 'receipt-en.png');
  {
    const { context, page } = await yeniSayfa({ viewport: { width: 640, height: 420 }, deviceScaleFactor: 1 });
    await page.setContent('<body style="margin:0;background:#fff;font:22px Arial"><div style="padding:28px;line-height:1.9"><b>EXAMPLE BANK INC.</b><br>PAYMENT RECEIPT<br>Date: 03/14/2025 Time: 10:42<br>Sender: JOHN SMITH<br>Recipient: EXAMPLE CONSTRUCTION LLC<br>Amount: 125,000.00 USD<br>Description: Invoice payment 2025/117</div></body>');
    await page.screenshot({ path: PNG }); await context.close();
  }

  /* ============ standalone app, browser language English, no stored choice ============ */
  const { context, page } = await yeniSayfa();
  await bolum('Language selection', async () => {
    await ac(page);
    const d = await page.evaluate(() => ({ dil: window.YZ.arayuz.dil(), kayit: localStorage.getItem('yz_arayuz_dil'), lang: document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok').getAttribute('lang') }));
    kontrol('navigator.language "en-US", nothing stored → English (YZ.arayuz.dil() = "en", root lang="en")', d.dil === 'en' && d.kayit === null && d.lang === 'en', JSON.stringify(d));
    kontrol('tabs: Chat / Pipeline / Teach / Embed / Status', (await sekmeAdlari(page)) === 'Chat|Pipeline|Teach|Embed|Status', await sekmeAdlari(page));
    const dugmeler = await page.locator('.ust .dil-dugme').evaluateAll((l) => l.map((b) => b.textContent + ':' + b.getAttribute('aria-pressed')).join(' '));
    kontrol('header has a TR / EN switch, EN pressed', dugmeler === 'TR:false EN:true', dugmeler);
    kontrol('mock-mode banner is in English', /^Demo mode:/.test(await page.locator('.sahte-serit').textContent()));
  });

  await bolum('Chat tab in English', async () => {
    await hizlandir(page);
    await sekme(page, 'sohbet');
    await cek(page, '01-chat-empty');
    await temiz(page, 'chat, empty state');
    await page.click('.sohbet-ust .dugme[aria-expanded]');
    const sistem = await page.locator('.sistem-kutu textarea').inputValue();
    kontrol('default persona is English and answers in the user\'s language', /^You are a helpful assistant running locally/.test(sistem) && /Reply in the language the user writes in/.test(sistem), sistem.slice(0, 80));
    await page.click('.sohbet-ust .dugme[aria-expanded]');
    await page.evaluate(() => { const o = window.YZ.sohbet; window.__api = []; window.YZ.sohbet = function (m, s) { window.__api.push(m); return o.call(window.YZ, m, s); }; });
    await page.fill('.yazma textarea', 'Which of these transactions should I look at first?'); await page.keyboard.press('Enter');
    await page.waitForSelector('.mesaj.asistan .eylemler .dugme');
    const yanit = await page.locator('.mesaj.asistan .balon').textContent();
    kontrol('mock reply is in English', /mock reply in demo mode/.test(yanit) && /Is there anything else you need\?/.test(yanit), yanit.slice(0, 70));
    const api = await page.evaluate(() => window.__api[0].map((m) => m.rol + ':' + m.icerik.slice(0, 60)));
    kontrol('the system message sent to the model is the English preset', /^sistem:You are a helpful assistant running locally/.test(api[0]), api[0]);
    const olcum = await page.locator('.mesaj.asistan .olcum').textContent();
    kontrol('per-message metrics in English units (tok/s · s · first chunk)', /tok\/s · [\d.]+ s · first chunk [\d.]+ s$/.test(olcum), olcum);
    // OCR card
    const [secici] = await Promise.all([page.waitForEvent('filechooser'), page.click('.yazma .dugme[aria-label="Read text from image"]')]);
    await secici.setFiles(PNG);
    await page.waitForSelector('.oku-kart');
    const kart = await page.locator('.oku-kart').textContent();
    kontrol('OCR card: "7 lines · 29 words", average confidence as "88%", digit warning in English', /7 lines · \d+ words/.test(kart) && /average confidence \d+%/.test(kart) && /Check digits/.test(kart), kart.replace(/\s+/g, ' ').slice(-200, -120));
    await temiz(page, 'chat with a conversation and an OCR card');
    // presets
    const onayarlar = await page.locator('.sohbet-ust select option').allTextContents();
    kontrol('presets: General / Record review / Document reading / Custom', onayarlar.join('|') === 'General|Record review|Document reading|Custom', onayarlar.join('|'));
    await page.selectOption('.sohbet-ust select', 'belge');
    await page.click('.sohbet-ust .dugme[aria-expanded]');
    kontrol('preset "Document reading" switches to its English prompt', /^Read the document text or image you are given carefully/.test(await page.locator('.sistem-kutu textarea').inputValue()));
    await page.click('.sohbet-ust .dugme[aria-expanded]');
    await page.selectOption('.sohbet-ust select', 'genel');
    // screenshot: a short exchange without the OCR card
    await page.click('.sohbet-ust .dugme[aria-label="Clear conversation"]');
    await hizlandir(page, 1);
    await page.fill('.yazma textarea', 'Which of these transactions should I look at first?'); await page.keyboard.press('Enter');
    await page.waitForSelector('.mesaj.asistan .eylemler .dugme'); await page.waitForTimeout(200);
    await cek(page, '01-chat');
  });

  await bolum('Kernel error codes', async () => {
    const dene = async (hata) => {
      await page.evaluate((h) => { window.__o = window.__o || window.YZ.sohbet; window.YZ.sohbet = function () { var e = new Error(h.mesaj); if (h.kod) e.kod = h.kod; return Promise.reject(e); }; }, hata);
      await page.fill('.yazma textarea', 'x'); await page.keyboard.press('Enter');
      await page.waitForFunction((n) => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelectorAll('.mesaj.asistan .hata-kutu').length === n, ++hataSay);
      return page.locator('.mesaj.asistan .hata-kutu').last().textContent();
    };
    let hataSay = 0;
    const a = await dene({ kod: 'LLM_MODEL_YOK', mesaj: 'Bu dosyada dil modeli (GGUF) gömülü değil.' });
    kontrol('known code (LLM_MODEL_YOK) → English text', /^No language model \(GGUF\) is embedded in this file/.test(a), a.slice(0, 70));
    const b = await dene({ kod: 'GIRDI', mesaj: 'metinler boş olamaz' });
    kontrol('generic code (GIRDI) → English heading + the original detail', b === 'Invalid input: metinler boş olamaz', b);
    const c = await dene({ kod: 'BILINMEYEN_KOD', mesaj: 'Özgün ileti' });
    kontrol('unknown code → the original message', c === 'Özgün ileti', c);
    const d = await dene({ mesaj: 'Kodsuz hata' });
    kontrol('no code → the original message', d === 'Kodsuz hata', d);
    await page.evaluate(() => { window.YZ.sohbet = window.__o; });
    await page.click('.sohbet-ust .dugme[aria-label="Clear conversation"]');
  });

  await bolum('Pipeline tab in English', async () => {
    await hizlandir(page);
    await sekme(page, 'hat');
    await temiz(page, 'pipeline, empty');
    const menu = page.locator(HAT + ' details.menu').first();
    const adlar = await menu.locator('[role=menuitem]').evaluateAll((l) => l.map((b) => b.firstChild.nodeValue));
    kontrol('five English example pipelines', adlar.length === 5 && adlar[0] === 'Classify transaction descriptions' && adlar[3] === 'Route to a team', adlar.join(' | '));
    await menu.locator('summary').click(); await menu.locator('[role=menuitem]').nth(0).click();
    const rozet = await page.locator(HAT + ' .kart-bas .rozet').first().textContent();
    kontrol('English sample data: "12 rows · 4 columns · separator: tab"', rozet === '12 rows · 4 columns · separator: tab', rozet);
    await page.click(CALISTIR);
    await page.waitForSelector(HAT + ' table.tablo .sirala');
    const S = HAT + ' section[aria-label="Run and results"]';
    const ozet = await page.locator(S + ' .rozet.iyi').textContent();
    kontrol('run summary "Done: 12 rows, … s"', /^Done: 12 rows, [\d.]+ s$/.test(ozet), ozet);
    const satirlar = await page.locator(S + ' table.tablo tbody tr').evaluateAll((l) => l.map((tr) => [].map.call(tr.cells, (c) => c.textContent)));
    const kira = satirlar.find((r) => r[2] === 'RENT PAYMENT MARCH APT 4'), elden = satirlar.find((r) => /REPAID IN CASH/.test(r[2])), atm = satirlar.find((r) => r[2] === 'ATM CASH WITHDRAWAL');
    kontrol('mock classification "RENT PAYMENT" → rent; rule "PERSONAL LOAN … IN CASH" → review, "ATM CASH" → cash', kira && kira[5] === 'rent' && elden && elden[7] === 'review' && atm && atm[7] === 'cash', JSON.stringify([kira && kira.slice(5), elden && elden.slice(5), atm && atm.slice(5)]));
    kontrol('score column uses a decimal point', satirlar.every((r) => /^\d\.\d{3}$/.test(r[6])), satirlar[0][6]);
    await page.click(S + ' th.sirala >> nth=2');
    const tutarlar = await page.locator(S + ' table.tablo tbody tr td:nth-child(4)').allTextContents();
    kontrol('sorting is numeric for 1,284.35-style numbers (1,284.35 < 9,000.00 < 310,000.00)', tutarlar[0] === '1,284.35' && tutarlar[tutarlar.length - 1] === '310,000.00' && tutarlar.indexOf('9,000.00') < tutarlar.indexOf('18,000.00'), tutarlar.join(' '));
    await page.click(S + ' th.sirala >> nth=2'); await page.click(S + ' th.sirala >> nth=2');
    await page.waitForSelector('.bildirim', { state: 'detached' });          // let the toast go before the screenshots
    await page.evaluate(() => { document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('[data-panel="hat"]').scrollTop = 0; });
    await page.waitForTimeout(150);
    await cek(page, '02-pipeline');
    await page.evaluate(() => { const k = document.querySelector('[data-yz-arayuz]').shadowRoot, p = k.querySelector('[data-panel="hat"]'), s = k.querySelector('section[aria-label="Run and results"]'); p.scrollTop += s.getBoundingClientRect().top - p.getBoundingClientRect().top - 12; });
    await page.waitForTimeout(150);
    await cek(page, '02-pipeline-results');
    await temiz(page, 'pipeline with example 1 and results');
    for (let i = 1; i < 4; i++) {
      await menu.locator('summary').click(); await menu.locator('[role=menuitem]').nth(i).click();
      await page.click(CALISTIR); await page.waitForSelector(HAT + ' table.tablo .sirala'); await page.waitForTimeout(100);
      await temiz(page, 'pipeline example ' + (i + 1) + ' (' + adlar[i] + ') with results');
    }
    const yon = await page.locator(S + ' table.tablo tbody tr').evaluateAll((l) => l.map((tr) => [].map.call(tr.cells, (c) => c.textContent)).find((r) => /LOAN INSTALLMENT/.test(r[2])));
    kontrol('example "Route to a team" ran on the sample data (LOAN INSTALLMENT → Lending)', yon && yon[5] === 'Lending', JSON.stringify(yon && yon.slice(5)));
    await menu.locator('summary').click(); await menu.locator('[role=menuitem]').nth(4).click();
    await temiz(page, 'pipeline example 5 (image rows)');
    // every step form + the validation messages
    const diger = page.locator(HAT + ' details.menu').nth(1);
    await diger.locator('summary').click(); await diger.locator('[role=menuitem]').last().click();
    kontrol('new empty pipeline is named "New pipeline"', (await page.locator(HAT + ' input[aria-label="Pipeline name"]').inputValue()) === 'New pipeline');
    for (const t of ['siniflandir', 'cikar', 'esle', 'yonlendir', 'kural', 'oku', 'gor', 'sohbet', 'js']) await page.click(`[data-tur="${t}"]`);
    const ciktilar = await page.locator(HAT + ' .adim .akis').allTextContents();
    kontrol('default output columns are English (label, fields, match, route, flag, text, answer, answer2, calc)', ciktilar.map((x) => x.split('→ ')[1]).join(',') === 'label,fields,match,route,flag,text,answer,answer2,calc', ciktilar.join(' ; '));
    await page.click(HAT + ' .dugme[aria-expanded] >> text=JSON');
    await page.click(CALISTIR); await page.waitForSelector('[data-hat-hata="eksik"]');
    const eksik = await page.locator('[data-hat-hata="eksik"]').textContent();
    kontrol('validation list in English ("Step 1 (Classify): enter at least two labels…")', /^The pipeline could not run\. Things to fix:\n• Step 1 \(Classify\): enter at least two labels/.test(eksik), eksik.slice(0, 110).replace(/\n/g, ' / '));
    await temiz(page, 'pipeline with all nine step forms, JSON view and validation errors');
  });

  await bolum('Teach tab in English', async () => {
    await sekme(page, 'ogret');
    await temiz(page, 'teach, empty');
    await page.click('[data-panel="ogret"] .kart-bas .dugme >> nth=0');
    await page.waitForSelector('[data-panel="ogret"] .etiket-ozet .rozet');
    const ozet = await page.locator('[data-panel="ogret"] .etiket-ozet .rozet').allTextContents();
    kontrol('English labelled sample: 4 labels × 5 examples', ozet.sort().join(',') === 'bill · 5,cash · 5,rent · 5,salary · 5', ozet.join(','));
    kontrol('default model name is "transaction-type"', (await page.locator('[data-panel="ogret"] input[aria-label="Model name"]').inputValue()) === 'transaction-type');
    await page.click('[data-panel="ogret"] section[aria-label="Training"] .dugme.birincil');
    await page.waitForSelector('[data-olcu="dogruluk"]');
    const dogruluk = await page.locator('[data-olcu="dogruluk"]').textContent();
    kontrol('accuracy is written as "95.0%" (percent sign last, decimal point)', /^\d+\.\d%$/.test(dogruluk), dogruluk);
    await page.fill('[data-panel="ogret"] textarea[aria-label="Text to try"]', 'FEBRUARY ELECTRICITY BILL'); await page.keyboard.press('Enter');
    await page.waitForSelector('.tahmin-sira.ilk');
    kontrol('try box: top prediction is "bill"', (await page.locator('.tahmin-sira.ilk span').first().textContent()) === 'bill');
    await page.waitForSelector('[data-panel="ogret"] [data-ornek-duzenle]');
    await temiz(page, 'teach with examples, a trained model and the saved-models table');
  });

  await bolum('Embed and Status tabs in English', async () => {
    await sekme(page, 'gom');
    await temiz(page, 'embed placeholder');
    await sekme(page, 'durum'); await page.waitForSelector('[data-rol="llm"]');
    const kart = await page.locator('[data-rol="llm"]').textContent();
    kontrol('engine card in English (Language model · Model · Size · Context (tokens))', /^Language model/.test(kart) && /Modeldemo-llm \(mock\)/.test(kart) && /Size1\.4 MB/.test(kart) && /Context \(tokens\)4,096/.test(kart), kart.slice(0, 160));
    kontrol('a role that is not embedded shows "Not embedded"', /Not embedded/.test(await page.locator('[data-rol="imgEmbed"]').textContent()));
    await page.click('[data-panel="durum"] > .sayfa > .sira .dugme >> nth=0');
    await page.waitForSelector('[data-olcum="ocr"]');
    const olcumler = await page.locator('[data-olcum]').allTextContents();
    kontrol('speed measurement units: tok/s, texts/s, s / image', /tok\/s/.test(olcumler[0]) && /texts\/s/.test(olcumler[1]) && /s \/ image/.test(olcumler[2]), olcumler.join(' | ').slice(0, 160));
    await temiz(page, 'status with measurements', ['statik']);
    await page.waitForSelector('.bildirim', { state: 'detached' });
    await cek(page, '03-status');
  });

  await bolum('Switching the language at runtime', async () => {
    // state to carry over: a chat message, a pipeline with data, labelled examples (the Teach tab still has them)
    await sekme(page, 'sohbet');
    await page.fill('.yazma textarea', 'Message written before the switch'); await page.keyboard.press('Enter');
    await page.waitForSelector('.mesaj.asistan .eylemler .dugme');
    await sekme(page, 'hat');
    const menu = page.locator(HAT + ' details.menu').first();
    await menu.locator('summary').click(); await menu.locator('[role=menuitem]').nth(0).click();
    await page.evaluate(() => { window.__tutamac = window.YZ.arayuz.uygulamaAc(); window.__el = window.__tutamac.el; window.__golge = window.__tutamac.kok; });
    await page.click('.ust .dil-dugme[data-dil="tr"]');
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok').getAttribute('lang') === 'tr');
    kontrol('clicking TR re-renders in Turkish (tabs Sohbet / Hat / Öğret / Göm / Durum)', (await sekmeAdlari(page)) === 'Sohbet|Hat|Öğret|Göm|Durum', await sekmeAdlari(page));
    const d = await page.evaluate(() => ({ ayni: window.YZ.arayuz.uygulamaAc() === window.__tutamac && window.__tutamac.el === window.__el && window.__tutamac.kok === window.__golge, bagli: window.__el.isConnected, adet: document.querySelectorAll('[data-yz-arayuz]').length, kokAdet: window.__golge.querySelectorAll('.kok').length, aktif: window.__tutamac.aktifSekme(), dil: window.YZ.arayuz.dil(), kayit: localStorage.getItem('yz_arayuz_dil') }));
    kontrol('same host element, shadow root and handle; still on the Pipeline tab; choice stored', d.ayni && d.bagli && d.adet === 1 && d.kokAdet === 1 && d.aktif === 'hat' && d.dil === 'tr' && d.kayit === 'tr', JSON.stringify(d));
    const hat = await page.evaluate(() => { const k = window.__golge; return { ad: k.querySelector('[data-panel="hat"] input[aria-label="Hat adı"]').value, adim: k.querySelectorAll('[data-panel="hat"] .adim').length, rozet: k.querySelector('[data-panel="hat"] .kart-bas .rozet').textContent, baslik: k.querySelector('[data-panel="hat"] .adim h3').textContent }; });
    kontrol('pipeline definition and data carried over, labels now Turkish', hat.ad === 'Classify transaction descriptions' && hat.adim === 2 && hat.rozet === '12 satır · 4 sütun · ayırıcı: sekme' && hat.baslik === 'Sınıflandır', JSON.stringify(hat));
    await sekme(page, 'sohbet');
    const sohbet = await page.evaluate(() => { const k = window.__golge; return { ileti: [].map.call(k.querySelectorAll('.mesaj'), (m) => m.className.replace('mesaj ', '') + ':' + m.querySelector('.mesaj-bas b').textContent).join(','), metin: k.querySelector('.mesaj.kullanici .balon').textContent, yer: k.querySelector('.yazma textarea').placeholder }; });
    kontrol('conversation carried over (2 messages), chrome now Turkish', sohbet.ileti === 'kullanici:Siz,asistan:Asistan' && sohbet.metin === 'Message written before the switch' && /^Bir soru yazın/.test(sohbet.yer), JSON.stringify(sohbet));
    await page.click('.sohbet-ust .dugme[aria-expanded]');
    kontrol('the preset follows the language (Turkish system prompt)', /^Sen bu bilgisayarda yerel olarak çalışan/.test(await page.locator('.sistem-kutu textarea').inputValue()));
    await sekme(page, 'ogret');
    kontrol('labelled examples carried over (20 rows)', (await page.locator('[data-panel="ogret"] .tablo tbody tr').count()) >= 20);
    await sekme(page, 'hat');
    // back to English through the API
    const donen = await page.evaluate(() => window.YZ.arayuz.dil('en'));
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok').getAttribute('lang') === 'en');
    kontrol('YZ.arayuz.dil("en") returns "en" and re-renders in English', donen === 'en' && (await sekmeAdlari(page)) === 'Chat|Pipeline|Teach|Embed|Status', donen + ' ' + await sekmeAdlari(page));
    await temiz(page, 'after switching TR → EN (pipeline tab)');
    await sekme(page, 'sohbet');
    await temiz(page, 'after switching TR → EN (chat tab with the carried conversation)');
    kontrol('an unknown value changes nothing: dil("xx") → "en"', (await page.evaluate(() => window.YZ.arayuz.dil('xx'))) === 'en');
  });

  await bolum('Persistence and fallback', async () => {
    await page.click('.ust .dil-dugme[data-dil="tr"]');
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok').getAttribute('lang') === 'tr');
    await page.reload(); await page.waitForSelector('.yukleme', { state: 'hidden' });
    kontrol('the stored choice (tr) survives a reload even though the browser language is English', (await sekmeAdlari(page)) === 'Sohbet|Hat|Öğret|Göm|Durum' && (await page.evaluate(() => navigator.language)) === 'en-US', await sekmeAdlari(page));
    const oto = await page.evaluate(() => ({ dil: window.YZ.arayuz.dil('oto'), kayit: localStorage.getItem('yz_arayuz_dil') }));
    kontrol('dil("oto") forgets the stored choice → back to the browser language (en)', oto.dil === 'en' && oto.kayit === null && (await sekmeAdlari(page)) === 'Chat|Pipeline|Teach|Embed|Status', JSON.stringify(oto));
    await page.reload(); await page.waitForSelector('.yukleme', { state: 'hidden' });
    kontrol('after another reload: English again', (await sekmeAdlari(page)) === 'Chat|Pipeline|Teach|Embed|Status');
    for (const [yerel, beklenen] of [['tr-TR', 'tr'], ['tr', 'tr'], ['en-GB', 'en'], ['de-DE', 'en'], ['ja-JP', 'en']]) {
      const w = await yeniSayfa({ locale: yerel }); await ac(w.page);
      const dil = await w.page.evaluate(() => window.YZ.arayuz.dil());
      kontrol('navigator.language "' + yerel + '" → ' + beklenen, dil === beklenen && (await sekmeAdlari(w.page)) === (beklenen === 'tr' ? 'Sohbet|Hat|Öğret|Göm|Durum' : 'Chat|Pipeline|Teach|Embed|Status'), dil);
      await w.context.close();
    }
  });
  await context.close();

  await bolum('Programmatic overrides', async () => {
    // a) option on the open call: host default, used while the user has made no explicit choice
    let w = await yeniSayfa({ locale: 'en-US' }); let p = w.page;
    await p.goto(url('test/gecici/bos.html')); await p.addScriptTag({ path: path.join(KOK, 'ui.js') });
    await p.evaluate(() => { window.YZ.arayuz.uygulamaAc({ dil: 'tr' }); });
    await p.waitForSelector('.yukleme', { state: 'hidden' });
    let d = await p.evaluate(() => ({ dil: window.YZ.arayuz.dil(), kayit: localStorage.getItem('yz_arayuz_dil') }));
    kontrol('uygulamaAc({dil:"tr"}) in an English browser → Turkish, nothing stored', d.dil === 'tr' && d.kayit === null && (await sekmeAdlari(p)) === 'Sohbet|Hat|Öğret|Göm|Durum', JSON.stringify(d));
    await p.click('.ust .dil-dugme[data-dil="en"]');
    await p.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok').getAttribute('lang') === 'en');
    d = await p.evaluate(() => { window.YZ.arayuz.uygulamaAc({ dil: 'tr' }); return window.YZ.arayuz.dil(); });
    kontrol('the user\'s explicit choice (EN) wins over the host option', d === 'en' && (await sekmeAdlari(p)) === 'Chat|Pipeline|Teach|Embed|Status', d);
    await w.context.close();
    // b) data-yz-dil on the auto-open element
    w = await yeniSayfa({ locale: 'tr-TR' }); p = w.page;
    await p.goto(url('test/gecici/bos.html'));
    await p.evaluate(() => { document.body.setAttribute('data-yz-uygulama', 'durum'); document.body.setAttribute('data-yz-dil', 'en'); });
    await p.addScriptTag({ path: path.join(KOK, 'ui.js') });
    await p.waitForSelector('[data-rol="llm"]');
    kontrol('data-yz-dil="en" in a Turkish browser → English, start tab Status', (await sekmeAdlari(p)) === 'Chat|Pipeline|Teach|Embed|Status' && (await p.evaluate(() => window.YZ.arayuz.uygulamaAc().aktifSekme())) === 'durum');
    await temiz(p, 'status tab opened through data-yz-dil', ['statik']);
    await w.context.close();
  });

  await bolum('Embedded chat window in English', async () => {
    const w = await yeniSayfa(); const p = w.page;
    await p.goto(url('test/gecici/host-en.html'));
    await p.waitForSelector('.yuzen-dugme');
    kontrol('floating button carries the host\'s title; badge text is English', (await p.locator('.yuzen-dugme').textContent()) === 'List assistant' && (await p.locator('.yuzen-dugme').getAttribute('data-rozet')) === 'no model');
    await p.click('.yuzen-dugme'); await p.waitForSelector('.pencere-panel:not([hidden])');
    await hizlandir(p, 1);
    kontrol('window header has the TR / EN switch, EN pressed', (await p.locator('.pencere-bas .dil-dugme').evaluateAll((l) => l.map((b) => b.textContent + ':' + b.getAttribute('aria-pressed')).join(' '))) === 'TR:false EN:true');
    await temiz(p, 'chat window, empty state');
    await p.evaluate(() => { const o = window.YZ.sohbet; window.__api = []; window.YZ.sohbet = function (m, s) { window.__api.push(m); return o.call(window.YZ, m, s); }; });
    await p.click('.oneriler .dugme');
    await p.waitForSelector('.mesaj.asistan .eylemler .dugme');
    const sistem = await p.evaluate(() => window.__api[0][0].icerik);
    kontrol('tool context is appended in English ("Tool context (Branch transaction list) — …")', /Tool context \(Branch transaction list\) — the data currently on the user's screen:\nDate \| Description \| Amount/.test(sistem), sistem.slice(sistem.indexOf('Tool context'), sistem.indexOf('Tool context') + 70));
    kontrol('the mock engine saw the tool context', /tool context included/.test(await p.locator('.mesaj.asistan .balon').textContent()));
    await temiz(p, 'chat window with a conversation');
    await p.evaluate(() => { document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.mesajlar').scrollTop = 0; });
    await p.waitForTimeout(200);
    await cek(p, '04-chat-window');
    kontrol('host table reaches the model: 7 context lines (header + 6 rows)', sistem.split('\n').filter((x) => / \| /.test(x)).length === 7);
    // switch inside the window
    await p.click('.pencere-bas .dil-dugme[data-dil="tr"]');
    await p.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok').getAttribute('lang') === 'tr');
    const tr = await p.evaluate(() => { const k = document.querySelector('[data-yz-arayuz]').shadowRoot; return { acik: !k.querySelector('.pencere-panel').hidden, ileti: k.querySelectorAll('.mesaj').length, alt: k.querySelector('.pencere-alt').textContent, yer: k.querySelector('.yazma textarea').placeholder, rozet: k.querySelector('.yuzen-dugme').getAttribute('data-rozet'), baslik: k.querySelector('.pencere-bas b').textContent }; });
    kontrol('TR in the window header: panel stays open, conversation kept, chrome Turkish, host title untouched', tr.acik && tr.ileti === 2 && /Yerel çalışır/.test(tr.alt) && /^Bir soru yazın/.test(tr.yer) && tr.rozet === 'model yok' && tr.baslik === 'List assistant', JSON.stringify(tr));
    await p.click('.pencere-bas .dil-dugme[data-dil="en"]');
    await p.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok').getAttribute('lang') === 'en');
    await temiz(p, 'chat window after TR → EN');
    // sohbetAc({dil}) alone must not rebuild the window
    const ayni = await p.evaluate(() => { const t = window.pencereTutamaci; window.YZ.arayuz.dil('oto'); const r = window.YZ.arayuz.sohbetAc({ dil: 'tr' }); return { ayni: r === t, dil: window.YZ.arayuz.dil(), ileti: t.mesajlar().length }; });
    kontrol('sohbetAc({dil:"tr"}) sets the default language without rebuilding the window', ayni.ayni && ayni.dil === 'tr' && ayni.ileti === 2, JSON.stringify(ayni));
    await w.context.close();
  });

  await bolum('Narrow screen in English', async () => {
    const d = await yeniSayfa({ viewport: { width: 760, height: 700 } });
    await ac(d.page);
    for (const id of ['sohbet', 'hat', 'ogret', 'durum']) {
      await sekme(d.page, id);
      const t = await d.page.evaluate(() => { const k = document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok'), u = k.querySelector('.ust'); return { kok: k.scrollWidth - k.clientWidth, ust: u.scrollWidth - u.clientWidth }; });
      kontrol('no horizontal overflow at 760 px width: ' + id, t.kok <= 0 && t.ust <= 0, JSON.stringify(t));
    }
    await cek(d.page, '05-narrow');
    await d.context.close();
  });

  /* Regression: the TR/EN switch must not squeeze the tab strip. At 340 px the strip used to be 46 px wide (17 px in English), so the
     arrow could not bring a tab into view. Both languages, since the labels differ in width. */
  await bolum('Header at narrow widths (tr and en)', async () => {
    for (const yerel of ['tr-TR', 'en-US']) for (const gen of [340, 480, 760]) {
      const d = await yeniSayfa({ viewport: { width: gen, height: 700 }, locale: yerel });
      await ac(d.page);
      const o = await d.page.evaluate(async () => {
        const k = document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok'), ust = k.querySelector('.ust'), cubuk = k.querySelector('.sekmeler');
        const bekle = (ms) => new Promise((z) => setTimeout(z, ms));
        const icinde = (id) => { const a = k.querySelector('[data-sekme="' + id + '"]').getBoundingClientRect(), c = cubuk.getBoundingClientRect(); return a.left >= c.left - 1 && a.right <= c.right + 1; };
        const sag = [].map.call(ust.querySelectorAll(':scope > .rozet, :scope > .dil-sec, :scope > .dugme'), (e) => Math.round(e.getBoundingClientRect().width));
        k.querySelector('[data-sekme="sohbet"]').click(); await bekle(250);
        const r = { cubuk: cubuk.clientWidth, tasma: cubuk.scrollWidth > cubuk.clientWidth + 1, ustTasma: ust.scrollWidth - ust.clientWidth, sag: sag, ilkSekme: Math.round(k.querySelector('[data-sekme="sohbet"]').getBoundingClientRect().width),
          oklar: [].map.call(k.querySelectorAll('.sekme-ok'), (x) => !x.hidden), hepsi: ['sohbet', 'hat', 'ogret', 'gom', 'durum'].every(icinde) };
        if (r.oklar[1]) { k.querySelectorAll('.sekme-ok')[1].click(); await bekle(500); r.okKaydirdi = cubuk.scrollLeft > 0; }
        k.querySelector('[data-sekme="durum"]').click(); await bekle(300); r.durumGorunur = icinde('durum'); r.oklarSonra = [].map.call(k.querySelectorAll('.sekme-ok'), (x) => !x.hidden);
        return r;
      });
      const sagTam = o.sag.length === 3 && o.sag[1] >= 56 && o.sag[2] >= 30;   // language switch and theme button keep their size
      if (gen >= 760) kontrol(yerel + ' ' + gen + ' px: every tab fits, no arrows, nothing in the header is squeezed', o.hepsi && !o.tasma && !o.oklar[0] && !o.oklar[1] && o.ustTasma <= 0 && sagTam, JSON.stringify(o));
      else kontrol(yerel + ' ' + gen + ' px: the tab strip keeps room for a whole tab; the "›" arrow scrolls and the selected tab comes into view',
        o.cubuk >= o.ilkSekme && o.cubuk >= 100 && o.tasma && o.oklar[1] && o.okKaydirdi && o.durumGorunur && o.oklarSonra[0] && o.ustTasma <= 0 && sagTam, JSON.stringify(o));
      if (gen === 340) await cek(d.page, '06-narrow-340-' + yerel.slice(0, 2));
      await d.context.close();
    }
  });

  await browser.close();
  console.log('\n== Network and console');
  kontrol('zero external requests (http/https/ws)', disIstekler.length === 0, disIstekler.length ? disIstekler.join(', ') : '0 requests');
  kontrol('no console error / CSP violation', konsolHatalari.length === 0, konsolHatalari.length ? konsolHatalari.slice(0, 5).join(' || ') : '0 errors');

  const kalan = sonuclar.filter((s) => !s.gecti);
  console.log('\nTOTAL (English UI): ' + (sonuclar.length - kalan.length) + ' / ' + sonuclar.length + ' passed' + (kalan.length ? '\nFAILED:\n' + kalan.map((k) => ' - ' + k.ad + (k.ayrinti !== undefined ? ' → ' + k.ayrinti : '')).join('\n') : ''));
  process.exit(kalan.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
