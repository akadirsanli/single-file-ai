// Integration smoke test: the REAL kernel built by core/build + skills + engines + this UI (full embed, dev test models). Turkish UI,
// then a short English pass on the same page.
// First:  node build.mjs && node ../core/build/build.mjs --mod=tam --out=test/gecici/tumlesik-tam.html     Then: node test/tumlesik.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');
const HTML = path.join(__dirname, 'gecici', 'tumlesik-tam.html'), SHOTS = path.resolve(__dirname, '..', 'shots'), PNG = path.join(__dirname, 'gecici', 'dekont.png');
const sonuc = []; const kontrol = (ad, k, a) => { sonuc.push(!!k); console.log((k ? '  PASS  ' : '  FAIL  ') + ad + (a !== undefined ? '  → ' + a : '')); };
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  if (!fs.existsSync(HTML)) { console.log('integration HTML not found: ' + HTML + '\nbuild it first:  node build.mjs && node ../core/build/build.mjs --mod=tam --out=test/gecici/tumlesik-tam.html'); process.exit(2); }
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 2, locale: 'tr-TR' });
  const dis = [], hatalar = [];
  if (!fs.existsSync(PNG)) {      // test image for the OCR step (test.js writes the same file)
    const p0 = await context.newPage();
    await p0.setViewportSize({ width: 640, height: 420 });
    await p0.setContent('<body style="margin:0;background:#fff;font:22px Arial"><div style="padding:28px;line-height:1.9"><b>T.C. ÖRNEK BANKASI A.Ş.</b><br>DEKONT / İŞLEM FİŞİ<br>Tarih: 14.03.2025 Saat: 10:42<br>Gönderen: AHMET YILMAZ<br>Alıcı: ÖRNEK İNŞAAT LTD. ŞTİ.<br>Tutar: 125.000,00 TL<br>Açıklama: Fatura ödemesi 2025/117</div></body>');
    await p0.screenshot({ path: PNG }); await p0.close();
  }
  await context.route(/^(https?|wss?):/, (r) => { dis.push(r.request().url()); r.abort(); });
  await context.addInitScript(() => { try { if (!sessionStorage.getItem('yz_test_dil')) { sessionStorage.setItem('yz_test_dil', '1'); localStorage.setItem('yz_arayuz_dil', 'tr'); } } catch (e) { } });   // start in Turkish
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') hatalar.push(m.text()); });
  page.on('pageerror', (e) => hatalar.push('pageerror: ' + e.message));
  const adim = async (ad, fn) => { try { await fn(); } catch (e) { kontrol(ad + ' (unexpected error)', false, String(e.message).split('\n').slice(0, 3).join(' | ')); } };
  const kokSec = (s) => `document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector(${JSON.stringify(s)})`;
  await page.goto(pathToFileURL(HTML).href);
  await page.waitForSelector('[data-yz-arayuz="uygulama"]', { state: 'attached', timeout: 60000 });
  await page.evaluate(() => window.YZ.hazir);
  await adim('kabuk', async () => {
    const d = await page.evaluate(() => ({ sahte: window.YZ.sahte, moduller: Object.keys(window.YZ.moduller).join(), surum: window.YZ.durum().surum, sekmeler: [].map.call(document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelectorAll('[role=tab]'), (t) => t.textContent).join('|') }));
    kontrol('the app fills the whole viewport (slot without height)', (await page.evaluate(() => document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('.kok').getBoundingClientRect().height)) === 860);
    kontrol('on the real kernel the UI opened by itself, NO mock engine', d.sahte === undefined && /Sohbet\|Hat\|Öğret\|Göm\|Durum/.test(d.sekmeler), JSON.stringify(d));
    await page.waitForFunction(() => !document.querySelector('[data-yz-yukleme]'), null, { timeout: 15000 }).catch(() => {});
    kontrol('the kernel\'s loading layer went away once the UI opened', (await page.locator('[data-yz-yukleme]').count()) === 0);
  });
  await adim('durum', async () => {
    await page.click('[data-sekme="durum"]'); await page.waitForSelector('section[data-rol="llm"]');
    const kart = await page.locator('section[data-rol="llm"]').textContent();
    kontrol('Status: model name and size from the real manifest', /Modeltiny-tr/.test(kart) && /Boyut[\d,]+ (KB|MB)/.test(kart), kart.slice(0, 140));
    await page.screenshot({ path: path.join(SHOTS, '30-tumlesik-durum.png') });
  });
  await adim('sohbet', async () => {
    await page.click('[data-sekme="sohbet"]');
    await page.fill('.yazma textarea', 'EFT GELEN AHMET YILMAZ 1500 TL'); await page.keyboard.press('Enter');
    await page.waitForSelector('.mesaj.asistan .olcum', { timeout: 120000 });
    const ilk = await page.locator('.mesaj.asistan').last().textContent();
    // the llm engine trims a system prompt that does not fit the context: a reply instead of an error
    kontrol('Chat: the default (long) system prompt does not fit the test model\'s 128-token context, yet the engine trims it and answers', /tok\/sn/.test(ilk) && !/bağlama sığmıyor/.test(ilk), ilk.slice(0, 160));
    // empty the system prompt for the toy model (preset "Özel")
    await page.click('.sohbet-ust .dugme[aria-label="Sistem istemi"]'); await page.fill('.sistem-kutu textarea', ''); await page.fill('.sistem-kutu input[type=number] >> nth=0', '48');
    await page.locator('.sistem-kutu input[type=number]').first().dispatchEvent('change');
    await page.click('.sohbet-ust .dugme:has-text("Temizle")');
    await page.fill('.yazma textarea', 'EFT GELEN AHMET YILMAZ 1500 TL'); await page.keyboard.press('Enter');
    await page.waitForSelector('.mesaj.asistan .olcum', { timeout: 120000 });
    const m = await page.locator('.mesaj.asistan').last().textContent();
    kontrol('Chat: streamed reply + tok/s from the real llm engine (tiny-tr.gguf, wllama)', /tok\/sn/.test(m) && !/hata-kutu/.test(await page.locator('.mesaj.asistan').last().innerHTML()), m.slice(0, 200).replace(/\n/g, ' '));
    await page.screenshot({ path: path.join(SHOTS, '31-tumlesik-sohbet.png') });
  });
  await adim('oku', async () => {
    await page.click('.sohbet-ust .dugme[aria-label="Sistem istemi"]');
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.dugme[aria-label="Görselden metni oku"]')]);
    await fc.setFiles(PNG);
    await page.waitForFunction(() => { const k = document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('.mesaj.oku'); return k && (k.querySelector('.oku-kart') || k.querySelector('.hata-kutu')); }, null, { timeout: 180000 });
    const o = await page.evaluate(() => { const k = document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('.mesaj.oku'); const im = k.querySelector('.oku-gorsel img'), r = k.querySelector('rect.satir'); const a = r && r.getBoundingClientRect(), g = im && im.getBoundingClientRect(); return { hata: (k.querySelector('.hata-kutu') || {}).textContent, satir: k.querySelectorAll('.oku-satir').length, kutu: k.querySelectorAll('rect.satir').length, metin: [].map.call(k.querySelectorAll('.oku-satir span'), (s) => s.textContent).join(' / ').slice(0, 200), icinde: !!a && a.left >= g.left - 1 && a.right <= g.right + 1 && a.top >= g.top - 1 && a.bottom <= g.bottom + 1 }; });
    kontrol('Read text from image: the real OCR engine returned a result, line boxes sit on top of the image (reading quality is reported separately)', !o.hata && o.satir >= 1 && o.kutu === o.satir && o.icinde, JSON.stringify(o));
    await page.locator('.mesajlar').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await page.screenshot({ path: path.join(SHOTS, '32-tumlesik-oku.png') });
  });
  await adim('hat', async () => {
    await page.click('[data-sekme="hat"]');
    await page.click('[data-panel="hat"] .dugme:has-text("Örnek veri")');
    await page.click('section[aria-label="Adımlar"] summary:has-text("Hazır hatlar")');
    await page.click('.menu-ic button:has-text("İşlem açıklaması sınıflandırma")');
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    const S = 'section[aria-label="Çalıştır ve sonuç"]';
    await page.waitForFunction(() => { const s = document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('section[aria-label="Çalıştır ve sonuç"]'); return s.querySelector('.rozet.iyi') || s.querySelector('.kart-govde > .alan > .hata-kutu'); }, null, { timeout: 180000 });
    const govde = await page.locator(S + ' .kart-govde').textContent();
    const bas = await page.locator(S + ' thead tr').first().locator('th').allTextContents().catch(() => []);
    const r7 = await page.locator(S + ' tbody tr').nth(6).locator('td').allTextContents().catch(() => []);
    kontrol('Pipeline: the definition produced by the UI was accepted and run by the REAL YZ.hat (skills)', bas.join('|') === '#|tarih|aciklama|tutar|karsi_taraf|kategori|kategori_skor|bayrak' && (await page.locator(S + ' tbody tr').count()) === 12, bas.join('|') || govde.slice(0, 300));
    kontrol('Pipeline: the real "kural" step (regex) wrote "incele" on the ELDEN BORÇ row', r7[r7.length - 1] === 'incele', r7.join('|'));
    await page.locator(S).evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: path.join(SHOTS, '33-tumlesik-hat.png') });
    // invalid definition → validation message
    await page.click('section[aria-label="Adımlar"] summary:has-text("Diğer")'); await page.click('.menu-ic button:has-text("Yeni (boş) hat")');
    await page.click('[data-tur="siniflandir"]');
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await page.waitForSelector(S + ' .hata-kutu');
    const h = await page.locator(S + ' .hata-kutu').textContent();
    kontrol('Pipeline: incomplete form → the validation message is in the box', /Hat çalıştırılamadı/.test(h) && /en az iki etiket/.test(h), h.replace(/\n/g, ' ⏎ ').slice(0, 200));
  });
  await adim('ogret', async () => {
    await page.click('[data-sekme="ogret"]');
    await page.click('[data-panel="ogret"] .dugme:has-text("Örnek veri")');
    await page.click('[data-panel="ogret"] .dugme:has-text("Eğit")');
    await page.waitForFunction(() => { const e = document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('section[aria-label="Eğitim"]'); return e.querySelector('[data-olcu="dogruluk"]') || e.querySelector('.hata-kutu'); }, null, { timeout: 180000 });
    const e = await page.locator('section[aria-label="Eğitim"]').textContent();
    kontrol('Teach: the real YZ.ogret trained; accuracy + the kernel\'s confusion matrix (4×4) shown', /Doğruluk/.test(e) && (await page.locator('table.karisiklik tbody tr').count()) === 4 && !/arayüzde hesaplandı/.test(e), e.slice(0, 220));
    await page.fill('[data-panel="ogret"] textarea[aria-label="Deneme metni"]', 'ŞUBAT AYI ELEKTRİK FATURASI');
    await page.click('[data-panel="ogret"] .dugme:has-text("Sınıflandır")');
    await page.waitForSelector('[data-panel="ogret"] .tahmin-sira, [data-panel="ogret"] section[aria-label="Dene"] .hata-kutu', { timeout: 60000 });
    kontrol('Teach: the try box showed the real YZ.siniflandir({model}) result as bars', (await page.locator('[data-panel="ogret"] .tahmin-sira').count()) >= 2, (await page.locator('[data-panel="ogret"] section[aria-label="Dene"]').textContent()).slice(-80));
    kontrol('Teach: the model list (YZ.modeller) is filled', (await page.locator('section[aria-label="Kayıtlı modeller"] tbody tr').count()) >= 1);
    await page.screenshot({ path: path.join(SHOTS, '34-tumlesik-ogret.png') });
  });
  await adim('gom', async () => {
    await page.click('[data-sekme="gom"]');
    await page.waitForTimeout(500);
    const t = await page.evaluate(() => { const y = document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('[data-yz-yuva="gom"]'); const ic = y && y.querySelector('*'); const g = y && [].map.call(y.querySelectorAll('*'), (e) => e.shadowRoot).filter(Boolean)[0]; return { yertutucu: /modülü bu sayfada yüklü değil/.test(y ? y.textContent : ''), cocuk: y ? y.children.length : -1, golge: !!g, metin: ((g ? g.textContent : '') + (y ? y.textContent : '')).replace(/\s+/g, ' ').slice(0, 140), yukseklik: y ? y.getBoundingClientRect().height : 0 }; });
    kontrol('Embed: the real Embedder module placed itself in the slot through kaydetSekme("gom")', !t.yertutucu && t.cocuk > 0 && t.yukseklik > 100, JSON.stringify(t));
    await page.screenshot({ path: path.join(SHOTS, '35-tumlesik-gom.png') });
  });
  await adim('olc', async () => {
    await page.click('[data-sekme="durum"]');
    await page.click('section[data-rol="embed"] .dugme:has-text("Hız ölç")');
    await page.waitForSelector('[data-olcum="embed"], section[data-rol="embed"] .hata-kutu', { timeout: 120000 });
    kontrol('Status: speed measurement on the real embedding engine', (await page.locator('[data-olcum="embed"]').count()) === 1, (await page.locator('section[data-rol="embed"]').textContent()).slice(-160));
  });
  await adim('english', async () => {
    const K = `document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot`;
    await page.evaluate(() => window.YZ.arayuz.dil('en'));
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('.kok').getAttribute('lang') === 'en');
    const sekmeler = (await page.locator('[role=tab]').allTextContents()).join('|');
    kontrol('English: YZ.arayuz.dil("en") re-renders the app on the real kernel', sekmeler === 'Chat|Pipeline|Teach|Embed|Status', sekmeler);
    await page.waitForSelector('section[data-rol="llm"]');
    const kart = await page.locator('section[data-rol="llm"]').textContent();
    kontrol('English: status card of the real engine (Language model · Model tiny-tr · Size … MB)', /^Language model/.test(kart) && /Modeltiny-tr/.test(kart) && /Size[\d.]+ (KB|MB)/.test(kart), kart.slice(0, 120));
    await page.click('[data-sekme="hat"]');
    await page.click('section[aria-label="Data"] .dugme:has-text("Clear")');        // the Turkish sample data was carried across the switch
    await page.click('[data-panel="hat"] .dugme:has-text("Sample data")');
    await page.click('section[aria-label="Steps"] summary:has-text("Example pipelines")');
    await page.click('.menu-ic button:has-text("Classify transaction descriptions")');
    await page.click('[data-panel="hat"] .dugme:has-text("Run")');
    const S = 'section[aria-label="Run and results"]';
    await page.waitForFunction(() => { const s = document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('section[aria-label="Run and results"]'); return s.querySelector('.rozet.iyi') || s.querySelector('.kart-govde > .alan > .hata-kutu'); }, null, { timeout: 180000 });
    const bas = await page.locator(S + ' thead tr').first().locator('th').allTextContents().catch(() => []);
    const r7 = await page.locator(S + ' tbody tr').nth(6).locator('td').allTextContents().catch(() => []);
    kontrol('English: the English example pipeline + sample data run on the REAL YZ.hat; the rule step flags the IN CASH row', bas.join('|') === '#|date|description|amount|counterparty|category|category_skor|flag' && r7[r7.length - 1] === 'review', bas.join('|') + ' ; ' + r7.join('|') + (bas.length ? '' : (await page.locator(S + ' .kart-govde').textContent()).slice(0, 300)));
    await page.locator(S).evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: path.join(SHOTS, '36-integration-pipeline-en.png') });
    // the Embedder draws its own panels (Embed tab); it follows YZ.arayuz.dil() and is rebuilt together with the app on a language switch
    const gomOku = () => page.evaluate(() => {
      const y = document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('[data-yz-yuva="gom"]'), g = y && y.querySelector('[data-yz-gomucu]');
      if (!g) return null;
      const metin = [], gez = (k) => { const w = document.createTreeWalker(k, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.nodeType === 3) { if (n.parentNode.nodeName !== 'STYLE' && !n.parentNode.matches('td.ad, option') && n.data.trim()) metin.push(n.data.trim()); } else if (n.shadowRoot) gez(n.shadowRoot); } };
      gez(g.shadowRoot);
      return { lang: g.getAttribute('lang'), basliklar: [].map.call(g.shadowRoot.querySelectorAll('section[data-bolum] > h3'), (h) => h.textContent), dugme: g.shadowRoot.querySelector('button[data-is="gom"]').textContent, turkce: metin.filter((t) => /[çğıöşüÇĞİÖŞÜ]/.test(t)), dil: window.YZ.gomucu.dil() };
    });
    await page.click('[data-sekme="gom"]'); await page.waitForTimeout(600);
    const ge = await gomOku();
    kontrol('English: the real Embedder panel is English after the switch (headings, button, lang="en"), no Turkish text left', !!ge && ge.lang === 'en' && ge.dil === 'en' && ge.dugme === 'Embed and save' && ge.basliklar.includes('Save this kernel as a single file') && ge.basliklar.includes('Embed the kernel into another HTML tool') && ge.turkce.length === 0, JSON.stringify(ge).slice(0, 400));
    await page.screenshot({ path: path.join(SHOTS, '37-integration-embed-en.png') });
    await page.evaluate(() => window.YZ.arayuz.dil('tr'));
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz="uygulama"]').shadowRoot.querySelector('.kok').getAttribute('lang') === 'tr');
    await page.waitForTimeout(600);
    const gt = await gomOku();
    kontrol('Back to Turkish: the Embedder panel is rebuilt in Turkish', !!gt && gt.lang === 'tr' && gt.dugme === 'Göm ve kaydet' && gt.basliklar.includes('Bu çekirdeği tek dosya olarak kaydet'), JSON.stringify(gt).slice(0, 300));
  });
  await browser.close();
  kontrol('zero external requests', dis.length === 0, dis.join(', ') || '0');
  console.log('console errors (' + hatalar.length + '): ' + hatalar.slice(0, 6).join(' || ').slice(0, 900));
  console.log('\nTOTAL (real kernel): ' + sonuc.filter(Boolean).length + ' / ' + sonuc.length + ' passed');
  process.exit(sonuc.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
