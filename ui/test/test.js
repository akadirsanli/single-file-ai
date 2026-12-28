// Playwright test of the UI with the interface language forced to Turkish: file://, network blocked (every http/https request is aborted and counted), mock YZ.
// Run: node test/test.js   (screenshots go to ../shots; the English pass is test/en.js)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const KOK = path.resolve(__dirname, '..');
const SHOTS = path.join(KOK, 'shots');
const GECICI = require('./fixtures').hazirla();          // builds ../ui.js and writes the fixture pages into test/gecici/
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

(async () => {
  const browser = await chromium.launch();
  const disIstekler = [], konsolHatalari = [];
  async function yeniSayfa(secenek) {
    const context = await browser.newContext(Object.assign({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 2, acceptDownloads: true, locale: 'tr-TR' }, secenek || {}));
    await context.route(/^(https?|wss?):/, (r) => { disIstekler.push(r.request().url()); r.abort(); });
    // the interface language is forced to Turkish (an explicit stored choice wins over the browser language)
    await context.addInitScript(() => { try { localStorage.setItem('yz_arayuz_dil', 'tr'); } catch (e) { } });
    const page = await context.newPage();
    page.on('request', (r) => { if (!/^(file|blob|data|about):/.test(r.url())) disIstekler.push(r.url()); });
    page.on('console', (m) => { if (m.type() === 'error') konsolHatalari.push(m.text()); });
    page.on('pageerror', (e) => konsolHatalari.push('pageerror: ' + e.message));
    return { context, page };
  }
  const cek = (page, ad) => page.screenshot({ path: path.join(SHOTS, ad + '.png') });
  const hizlandir = (page, ms) => page.evaluate((g) => { window.YZ.sahteAyar.gecikme = g; }, ms == null ? 3 : ms);
  const sekme = async (page, id) => { await page.click(`[data-sekme="${id}"]`); await page.waitForSelector(`[data-panel="${id}"]:not([hidden])`); };

  // test image (for the file picker and for pasting)
  const PNG = path.join(GECICI, 'dekont.png');
  {
    const { context, page } = await yeniSayfa({ viewport: { width: 640, height: 420 }, deviceScaleFactor: 1 });
    await page.setContent('<body style="margin:0;background:#fff;font:22px Arial"><div style="padding:28px;line-height:1.9"><b>T.C. ÖRNEK BANKASI A.Ş.</b><br>DEKONT / İŞLEM FİŞİ<br>Tarih: 14.03.2025 Saat: 10:42<br>Gönderen: AHMET YILMAZ<br>Alıcı: ÖRNEK İNŞAAT LTD. ŞTİ.<br>Tutar: 125.000,00 TL<br>Açıklama: Fatura ödemesi 2025/117</div></body>');
    await page.screenshot({ path: PNG }); await context.close();
  }
  const pngB64 = fs.readFileSync(PNG).toString('base64');
  // produces a fake clipboard / drag event inside the page
  const gorselOlayi = (page, tur, secici) => page.evaluate(async ({ tur, secici, b64 }) => {
    const bayt = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bayt], 'dekont.png', { type: 'image/png' }));
    const kok = document.querySelector('[data-yz-arayuz]').shadowRoot;
    const hedef = secici ? kok.querySelector(secici) : document.body;
    if (tur === 'paste') hedef.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true }));
    else for (const t of ['dragenter', 'dragover', 'drop']) hedef.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
  }, { tur, secici, b64: pngB64 });

  /* ============ standalone app (single file, inline script, strict CSP) ============ */
  const { context, page } = await yeniSayfa();
  await bolum('Shell and loading', async () => {
    const temiz = await yeniSayfa(); await temiz.page.goto(url('test/gecici/bos.html'));
    const bosAnahtarlar = await temiz.page.evaluate(() => Object.getOwnPropertyNames(window)); await temiz.context.close();
    await page.goto(url('dist/ui-deneme.html'));
    await page.waitForSelector('[data-yz-arayuz="uygulama"]');
    kontrol('loading bar is visible at first paint (the page is never blank)', await page.locator('.yukleme').isVisible());
    await cek(page, '00-yukleme');
    await page.waitForSelector('.yukleme', { state: 'hidden' });
    const adlar = await page.locator('[role=tab]').allTextContents();
    kontrol('tabs: Sohbet / Hat / Öğret / Göm / Durum', adlar.join('|') === 'Sohbet|Hat|Öğret|Göm|Durum', adlar.join('|'));
    const yeni = await page.evaluate((bos) => Object.getOwnPropertyNames(window).filter((k) => bos.indexOf(k) < 0), bosAnahtarlar);
    kontrol('single global: window.YZ', yeni.length === 1 && yeni[0] === 'YZ', yeni.join(','));
    const sizinti = await page.evaluate(() => ({ stil: document.querySelectorAll('style,link[rel=stylesheet]').length, kimlik: document.querySelectorAll('[id]').length, sinif: document.querySelectorAll('[class]').length, cocuk: document.body.children.length }));
    kontrol('no global style / id / class added to the document', sizinti.stil === 0 && sizinti.kimlik === 0 && sizinti.sinif === 0, JSON.stringify(sizinti));
    kontrol('mock-mode banner is visible', await page.locator('.sahte-serit').isVisible());
    kontrol('version in the header', (await page.locator('.marka small').textContent()) === 'v1.0.0');
    const renk = await page.evaluate(() => getComputedStyle(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.dugme.birincil')).backgroundColor);
    kontrol('styles apply under the strict CSP (style-src none, adoptedStyleSheets)', renk === 'rgb(29, 79, 124)', renk);
  });

  await bolum('Chat', async () => {
    await sekme(page, 'sohbet');
    await cek(page, '01-sohbet-bos');
    await page.evaluate(() => { window.YZ.sahteAyar.gecikme = 25; });
    await page.fill('.yazma textarea', 'Bu işlem listesinde nelere dikkat etmeliyim?');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.dugme.dur:not([hidden])');
    await page.waitForFunction(() => { const b = document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.mesaj.asistan .balon'); return b && b.textContent.length > 30; });
    const ara = (await page.locator('.mesaj.asistan .balon').last().textContent()).length;
    kontrol('while streaming, Stop is visible and Send is hidden', await page.locator('.dugme.dur').isVisible() && !(await page.locator('.yazma .dugme.birincil').isVisible()));
    await cek(page, '02-sohbet-akis');
    await page.waitForSelector('.dugme.dur', { state: 'hidden', timeout: 20000 });
    const son = (await page.locator('.mesaj.asistan .balon').last().textContent()).length;
    kontrol('the reply arrived piece by piece (intermediate length < final length)', ara > 0 && ara < son, ara + ' < ' + son);
    const olcum = await page.locator('.mesaj.asistan .olcum').last().textContent();
    kontrol('per-message metrics: tok/s · s · first chunk', /[\d,]+ tok\/sn · [\d,]+ sn · ilk parça [\d,]+ sn/.test(olcum), olcum);
    kontrol('code block and list are formatted', (await page.locator('.mesaj.asistan .kod-blok pre').count()) === 1 && (await page.locator('.mesaj.asistan li').count()) === 3);

    // stop
    await page.fill('.yazma textarea', 'İkinci soru');
    await page.click('.yazma .dugme.birincil');
    await page.waitForFunction(() => { const b = document.querySelector('[data-yz-arayuz]').shadowRoot.querySelectorAll('.mesaj.asistan .balon'); return b.length === 2 && b[1].textContent.length > 20; });
    await page.click('.dugme.dur');
    await page.waitForSelector('.dugme.dur', { state: 'hidden' });
    const kesik = (await page.locator('.mesaj.asistan .balon').last().textContent()).length;
    kontrol('Stop cut the stream and the "durduruldu" (stopped) badge appeared', (await page.locator('.mesaj.asistan .rozet.uyari').count()) === 1 && kesik < son, kesik + ' < ' + son);
    await hizlandir(page);

    // images: paste (document level), drag-and-drop, file picker
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await gorselOlayi(page, 'paste', null);
    kontrol('Ctrl+V (focus not in a field, document-level paste event) attached a thumbnail', (await page.locator('.yazma .kucuk-resim img').count()) === 1);
    await gorselOlayi(page, 'paste', '.yazma textarea');
    kontrol('paste in the message box attached the second image (no double attach)', (await page.locator('.yazma .kucuk-resim img').count()) === 2);
    await gorselOlayi(page, 'drop', '.mesajlar');
    kontrol('drag-and-drop attached an image', (await page.locator('.yazma .kucuk-resim img').count()) === 3);
    const [secici] = await Promise.all([page.waitForEvent('filechooser'), page.click('.yazma .dugme[aria-label="Görsel ekle"]')]);
    await secici.setFiles(PNG);
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelectorAll('.yazma .kucuk-resim img').length === 4);
    kontrol('file picker attached an image', true);
    await page.locator('.yazma .kucuk-resim .dugme').first().click();
    await page.locator('.yazma .kucuk-resim .dugme').first().click();
    kontrol('a thumbnail can be removed', (await page.locator('.yazma .kucuk-resim img').count()) === 2);
    const boyut = await page.locator('.yazma .kucuk-resim img').first().evaluate(async (i) => { if (!i.complete || !i.naturalWidth) await new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); setTimeout(r, 10000); }); return i.naturalWidth + 'x' + i.naturalHeight; });   // wait for the decode: slow machines reach this line before the image has loaded
    kontrol('the thumbnail really decoded (blob: img, CSP img-src blob:)', boyut === '640x420', boyut);
    await cek(page, '03-sohbet-gorsel-ekli');

    // message with an image: does it reach the model as a Blob
    await page.evaluate(() => { const o = window.YZ.sohbet; window.__yakalanan = []; window.YZ.sohbet = function (m, s) { window.__yakalanan.push(m.map((x) => ({ rol: x.rol, n: (x.icerik || '').length, g: (x.gorseller || []).map((b) => b instanceof Blob && b.type) }))); return o.call(this, m, s); }; });
    await page.locator('.yazma .kucuk-resim .dugme').first().click();
    await page.fill('.yazma textarea', 'Bu dekontta tutar ne?');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.dugme.dur', { state: 'hidden' });
    const yak = await page.evaluate(() => window.__yakalanan.pop());
    kontrol('the image went to the API as gorseller:[Blob], first message is the system one', yak[0].rol === 'sistem' && yak[yak.length - 1].g.join() === 'image/png', JSON.stringify(yak[yak.length - 1]));
    kontrol('thumbnail in the user bubble', (await page.locator('.mesaj.kullanici .balon .kucuk-resim img').count()) === 1);

    // presets
    await page.selectOption('.sohbet-ust select', 'inceleme');
    await page.click('.sohbet-ust .dugme:has-text("Sistem istemi")');
    const sis = await page.locator('.sistem-kutu textarea').inputValue();
    kontrol('preset "Kayıt incelemesi" changed the system prompt', /inceleyen bir analiste yardımcı olan analiz asistanısın/.test(sis));
    const secenekler = await page.locator('.sohbet-ust select option').allTextContents();
    kontrol('presets: Genel / Kayıt incelemesi / Belge okuma (+Özel)', secenekler.join('|') === 'Genel|Kayıt incelemesi|Belge okuma|Özel', secenekler.join('|'));
    await cek(page, '04-sohbet-sistem-istemi');
    await page.click('.sohbet-ust .dugme:has-text("Sistem istemi")');

    // read text from image
    await gorselOlayi(page, 'paste', '.yazma textarea');
    await page.click('.dugme[aria-label="Görselden metni oku"]');
    await page.waitForSelector('.mesaj.oku .oku-kart');
    const oku = await page.evaluate(() => { const k = document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.mesaj.oku'); const svg = k.querySelector('svg:not(.ikon)'); const img = k.querySelector('.oku-gorsel img'); const r = svg.querySelector('rect.satir').getBoundingClientRect(), g = img.getBoundingClientRect(); return { satir: k.querySelectorAll('.oku-satir').length, kutu: svg.querySelectorAll('rect.satir').length, kelime: svg.querySelectorAll('rect.kelime').length, vb: svg.getAttribute('viewBox'), icinde: r.left >= g.left && r.right <= g.right && r.top >= g.top && r.bottom <= g.bottom && r.width > 20 }; });
    kontrol('YZ.oku result: text lines + box layer (on top of the image, scaled)', oku.satir === 7 && oku.kutu === 7 && oku.kelime > 7 && oku.vb === '0 0 640 420' && oku.icinde, JSON.stringify(oku));
    await page.locator('.mesaj.oku .oku-satir').nth(5).hover();
    kontrol('hovering a line highlights its box', (await page.locator('.mesaj.oku rect.secili').count()) === 1);
    await page.locator('.mesajlar').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await cek(page, '05-sohbet-gorselden-oku');
    await page.mouse.move(5, 5);

    // copying
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => { });
    await page.locator('.mesaj.oku .dugme:has-text("Metni kopyala")').click();
    await page.waitForSelector('.bildirim');
    const bil = await page.locator('.bildirim').last().textContent();
    let pano = null; try { pano = await page.evaluate(() => navigator.clipboard.readText()); } catch (e) { pano = 'OKUNAMADI: ' + e.message.split('\n')[0]; }
    kontrol('the copy button showed a toast', /kopyalandı/.test(bil), bil);
    kontrol('clipboard holds the recognized text', /ÖRNEK BANKASI/.test(pano || ''), String(pano).slice(0, 60));

    // export
    await page.click('.sohbet-ust summary:has-text("Dışa aktar")');
    const [md] = await Promise.all([page.waitForEvent('download'), page.click('.menu-ic button:has-text("Markdown")')]);
    const mdYol = path.join(GECICI, 'sohbet.md'); await md.saveAs(mdYol);
    const mdMetin = fs.readFileSync(mdYol, 'utf8');
    kontrol('Markdown export', /^sohbet_\d{4}-\d\d-\d\d_\d{4}\.md$/.test(md.suggestedFilename()) && /## Siz/.test(mdMetin) && /## Asistan {2}\(.*tok\/sn/.test(mdMetin) && /Görselden okunan metin/.test(mdMetin), md.suggestedFilename() + ' ' + mdMetin.length + ' karakter');
    await page.click('.sohbet-ust summary:has-text("Dışa aktar")');
    const [js] = await Promise.all([page.waitForEvent('download'), page.click('.menu-ic button:has-text("JSON")')]);
    const jsYol = path.join(GECICI, 'sohbet.json'); await js.saveAs(jsYol);
    const j = JSON.parse(fs.readFileSync(jsYol, 'utf8'));
    kontrol('JSON export (with metrics)', j.bicim === 'yz-sohbet-1' && j.mesajlar.length >= 6 && j.mesajlar.some((m) => typeof m.tokenSn === 'number') && j.mesajlar.some((m) => m.rol === 'oku' && m.okuSonuc.satirlar.length === 7), j.mesajlar.length + ' ileti');

    // error display
    await page.evaluate(() => { window.YZ.sahteAyar.hata = 'Dil modeli bu dosyaya gömülmemiş.'; });
    await page.fill('.yazma textarea', 'hata denemesi'); await page.keyboard.press('Enter');
    await page.waitForSelector('.mesaj.asistan.hata .hata-kutu');
    kontrol('an engine error is shown in Turkish, inside the message', (await page.locator('.mesaj.asistan.hata .hata-kutu').textContent()) === 'Dil modeli bu dosyaya gömülmemiş.');
    await page.evaluate(() => { window.YZ.sahteAyar.hata = null; });
    await page.click('.sohbet-ust .dugme:has-text("Temizle")');
    kontrol('Clear reset the conversation', (await page.locator('.mesaj').count()) === 0 && await page.locator('.bos-durum').isVisible());
  });

  await bolum('Pipeline studio', async () => {
    await sekme(page, 'hat');
    await cek(page, '06-hat-bos');
    // parsing: semicolon + quotes + decimal comma
    await page.fill('[data-panel="hat"] textarea[aria-label="Veri yapıştırma alanı"]', 'Tarih;Açıklama;Tutar\n01.02.2025;"Havale; elden ""acil""";1.250,50\n02.02.2025;Kira;18.000,00\n');
    await page.waitForFunction(() => /2 satır · 3 sütun · ayırıcı: noktalı virgül/.test(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('[data-panel="hat"] .kart-bas .rozet').textContent));
    const h1 = await page.locator('[data-panel="hat"] section[aria-label="Veri"] tbody tr').first().locator('td').allTextContents();
    kontrol('CSV: semicolon detected, quoted cell and header correct', h1.join('|') === '01.02.2025|Havale; elden "acil"|1.250,50', h1.join('|'));
    await page.fill('[data-panel="hat"] textarea[aria-label="Veri yapıştırma alanı"]', 'ad,sehir,yas\nAli,Ankara,34\nAyşe,"İzmir, Bornova",29');
    await page.waitForFunction(() => /2 satır · 3 sütun · ayırıcı: virgül/.test(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('[data-panel="hat"] .kart-bas .rozet').textContent));
    kontrol('CSV: comma detected', true);
    await page.fill('[data-panel="hat"] textarea[aria-label="Veri yapıştırma alanı"]', '12\tATM NAKİT\n13\tKİRA');
    await page.waitForFunction(() => /2 satır · 2 sütun · ayırıcı: sekme/.test(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('[data-panel="hat"] .kart-bas .rozet').textContent));
    const bas = await page.locator('[data-panel="hat"] section[aria-label="Veri"] thead th').allTextContents();
    kontrol('Excel paste (tab), headerless data → sutun1/sutun2', bas.join('|') === 'sutun1|sutun2', bas.join('|'));

    await page.click('[data-panel="hat"] .dugme:has-text("Örnek veri")');
    await page.waitForFunction(() => /12 satır · 4 sütun · ayırıcı: sekme/.test(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('[data-panel="hat"] .kart-bas .rozet').textContent));
    kontrol('sample data: 12 rows · 4 columns · tab', true);

    // build the steps with the form (without writing JSON)
    await page.click('[data-tur="siniflandir"]');
    const girdi = await page.locator('.adim').first().locator('.adim-govde input').first().inputValue();
    kontrol('the new step\'s input column was preselected as "aciklama"', girdi === 'aciklama', girdi);
    await page.locator('.adim').first().locator('textarea').fill('maaş\nkira\nfatura | elektrik, su, doğalgaz\nnakit çekim\nkredi\nhavale/EFT');
    await page.click('[data-tur="kural"]');
    await page.locator('.adim').nth(1).locator('.dugme:has-text("Kural ekle")').click();
    await page.locator('.adim').nth(1).locator('.alt-satir:not(.bas) select').nth(1).selectOption('regex');   // Condition: "regular expression" (the default "contains" looks for plain text)
    await page.locator('.adim').nth(1).locator('.alt-satir:not(.bas) input').nth(0).fill('elden|borç');
    await page.locator('.adim').nth(1).locator('.alt-satir:not(.bas) input').nth(1).fill('incele');
    await page.click('[data-tur="cikar"]');
    for (const [ad, tip] of [['donem', 'metin'], ['tutar_sayi', 'sayi']]) {
      await page.locator('.adim').nth(2).locator('.dugme:has-text("Alan ekle")').click();
      const satir = page.locator('.adim').nth(2).locator('.alt-satir:not(.bas)').last();
      await satir.locator('input').first().fill(ad); await satir.locator('select').selectOption(tip);
    }
    await page.locator('.adim').nth(2).locator('.adim-bas [data-yon="yukari"]').click();
    const sira = await page.locator('.adim h3').allTextContents();
    kontrol('adding a step + moving it up', sira.join('|') === 'Sınıflandır|Alan çıkar|Kural', sira.join('|'));
    await page.fill('[data-panel="hat"] input[aria-label="Hat adı"]', 'Deneme hattı');
    await page.click('[data-panel="hat"] .kart-bas .dugme:has-text("JSON")');
    const tanim = JSON.parse(await page.locator('textarea[aria-label="Hat tanımı (JSON)"]').inputValue());
    kontrol('the definition produced by the form is in the spec\'s format', tanim.ad === 'Deneme hattı' && tanim.adimlar.length === 3 && tanim.adimlar[0].tur === 'siniflandir' && tanim.adimlar[0].girdi === 'aciklama' && tanim.adimlar[0].etiketler.length === 6 && tanim.adimlar[0].aciklamalar.fatura === 'elektrik, su, doğalgaz'
      && tanim.adimlar[1].sema.properties.tutar_sayi.type === 'number' && tanim.adimlar[1].sema.required.length === 2 && tanim.adimlar[2].kurallar[0].eger.deger === 'elden|borç' && tanim.adimlar[2].kurallar[0].eger.op === 'regex' && tanim.adimlar[2].kurallar[0].eger.alan === 'aciklama' && tanim.adimlar[2].kurallar[0].ise === 'incele', JSON.stringify(tanim).slice(0, 160) + '…');
    await page.locator('[data-panel="hat"] section[aria-label="Adımlar"]').scrollIntoViewIfNeeded();
    await cek(page, '07-hat-adimlar');
    await page.locator('textarea[aria-label="Hat tanımı (JSON)"]').scrollIntoViewIfNeeded();
    await cek(page, '08-hat-json');
    // edit the raw JSON → apply
    tanim.adimlar[2].cikti = 'isaret';
    await page.locator('textarea[aria-label="Hat tanımı (JSON)"]').fill(JSON.stringify(tanim));
    await page.click('[data-panel="hat"] .dugme:has-text("Uygula")');
    kontrol('a raw JSON edit is reflected in the form', (await page.locator('.adim').nth(2).locator('.akis').textContent()) === 'aciklama → isaret');
    await page.locator('textarea[aria-label="Hat tanımı (JSON)"]').fill('{bozuk');
    await page.click('[data-panel="hat"] .dugme:has-text("Uygula")');
    kontrol('broken JSON gives an understandable error', /JSON okunamadı/.test(await page.locator('[data-panel="hat"] section[aria-label="Adımlar"] .hata-kutu').textContent()));
    await page.click('[data-panel="hat"] .kart-bas .dugme:has-text("JSON")');

    // save (IndexedDB)
    await page.click('[data-panel="hat"] .kart-bas .dugme:has-text("Kaydet")');
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('select[aria-label="Kayıtlı hatlar"]').value === 'Deneme hattı');
    kontrol('the pipeline was saved to IndexedDB', true);

    // run: progress + cancel
    await page.evaluate(() => { window.YZ.sahteAyar.gecikme = 40; });
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await page.waitForFunction(() => /^[3-9] \/ 12 satır/.test(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('section[aria-label="Çalıştır ve sonuç"] [role=status]').textContent));
    const ilerleme = await page.locator('section[aria-label="Çalıştır ve sonuç"] [role=status]').textContent();
    await page.locator('section[aria-label="Çalıştır ve sonuç"]').scrollIntoViewIfNeeded();
    await cek(page, '09-hat-calisiyor');
    await page.click('[data-panel="hat"] .dugme.dur');
    await page.waitForSelector('section[aria-label="Çalıştır ve sonuç"] .rozet.uyari');
    const iptal = await page.locator('section[aria-label="Çalıştır ve sonuç"] .rozet.uyari').textContent();
    kontrol('progress (rows/s, time left) shown while running', /satır\/sn · kalan ≈ \d+ sn/.test(ilerleme), ilerleme);
    kontrol('Cancel stopped the run, partial results are in the table', /^İptal edildi: \d+ \/ 12 satır işlendi$/.test(iptal) && (await page.locator('section[aria-label="Çalıştır ve sonuç"] tbody tr').count()) < 12, iptal);
    await hizlandir(page);
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await page.waitForSelector('section[aria-label="Çalıştır ve sonuç"] .rozet.iyi');
    const S = 'section[aria-label="Çalıştır ve sonuç"]';
    const basliklar = await page.locator(S + ' thead tr').first().locator('th').allTextContents();
    kontrol('results table: input columns + new (flattened) columns', basliklar.join('|') === '#|tarih|aciklama|tutar|karsi_taraf|sinif|sinif_skor|bilgi.donem|bilgi.tutar_sayi|isaret' && (await page.locator(S + ' tbody tr').count()) === 12, basliklar.join('|'));
    const s1 = await page.locator(S + ' tbody tr').nth(1).locator('td').allTextContents();
    kontrol('mock classification "KİRA ÖDEMESİ" → kira; rule "ELDEN BORÇ" → incele', s1[5] === 'kira' && (await page.locator(S + ' tbody tr').nth(6).locator('td').last().textContent()) === 'incele', s1.join('|'));
    // sorting (Turkish number format)
    await page.click(S + ' th button:has-text("tutar")');
    const artan = await page.locator(S + ' tbody tr td:nth-child(4)').allTextContents();
    await page.click(S + ' th button:has-text("tutar")');
    const azalan = await page.locator(S + ' tbody tr td:nth-child(4)').allTextContents();
    kontrol('sorting is numeric (1.284,35 < 9.000,00 < 310.000,00)', artan[0] === '1.284,35' && artan[11] === '310.000,00' && azalan[0] === '310.000,00', artan.join(' '));
    // filtering
    await page.locator(S + ' tr.suzgec input').nth(1).fill('nakit');
    kontrol('column filter ("nakit" in aciklama) left 2 rows', (await page.locator(S + ' tbody tr').count()) === 2 && /2 \/ 12 satır/.test(await page.locator(S + ' .sayfalama').textContent()));
    await page.locator(S + ' tr.suzgec input').nth(1).fill('');
    await page.fill(S + ' input[type=search]', 'İNŞAAT');
    kontrol('global search is case-insensitive the Turkish way (İNŞAAT → 1 row; ORNEK INSAAT is separate)', (await page.locator(S + ' tbody tr').count()) === 1);
    await page.fill(S + ' input[type=search]', '');
    await page.click(S + ' th button:has-text("tutar")');
    await page.locator(S).evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(2800);
    await cek(page, '10-hat-sonuc');
    // TSV to clipboard
    await page.click(S + ' .dugme:has-text("Panoya kopyala")');
    let tsv = null; try { tsv = await page.evaluate(() => navigator.clipboard.readText()); } catch (e) { tsv = ''; }
    const tsvSatir = tsv.split('\r\n');
    kontrol('TSV to clipboard: 13 lines, tab-separated, header correct', tsvSatir.length === 13 && tsvSatir[0].split('\t').length === 9 && tsvSatir[0].split('\t')[1] === 'aciklama', tsvSatir[0]);
    // CSV download
    await page.click(S + ' summary:has-text("CSV indir")');
    const [csv] = await Promise.all([page.waitForEvent('download'), page.click(S + ' .menu-ic button:has-text("Noktalı virgül")')]);
    const csvYol = path.join(GECICI, 'sonuc.csv'); await csv.saveAs(csvYol);
    const ham = fs.readFileSync(csvYol);
    const csvMetin = ham.toString('utf8');
    kontrol('CSV: UTF-8 BOM + semicolon + Turkish characters + decimal comma', ham[0] === 0xEF && ham[1] === 0xBB && ham[2] === 0xBF && csvMetin.split('\r\n')[0].replace('\uFEFF', '') === 'tarih;aciklama;tutar;karsi_taraf;sinif;sinif_skor;bilgi.donem;bilgi.tutar_sayi;isaret' && /MAAŞ ÖDEMESİ MART 2025;42\.500,00;ÖRNEK TEKSTİL A\.Ş\.;maaş;0,\d+;MAAŞ ÖDEMESİ MART;2025;$/m.test(csvMetin.replace(/\r/g, '')) && /^Deneme_hatti_\d{4}-\d\d-\d\d_\d{4}\.csv$/.test(csv.suggestedFilename()), csv.suggestedFilename() + ' | ' + csvMetin.split('\r\n')[1]);
    await page.click(S + ' summary:has-text("CSV indir")');
    const [csv2] = await Promise.all([page.waitForEvent('download'), page.click(S + ' .menu-ic button:has-text("Virgül ( , )")')]);
    const csv2Yol = path.join(GECICI, 'sonuc-virgul.csv'); await csv2.saveAs(csv2Yol);
    kontrol('CSV comma option: a cell containing a comma is quoted', /"42\.500,00"/.test(fs.readFileSync(csv2Yol, 'utf8')));

    // per-row error
    await page.evaluate(() => { const o = window.YZ.cikar; let n = 0; window.YZ.cikar = function () { n++; return n === 3 ? Promise.reject(new Error('Satır işlenemedi (deneme hatası)')) : o.apply(this, arguments); }; window.__cikarGeri = () => { window.YZ.cikar = o; }; });
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await page.waitForSelector(S + ' .rozet.kotu');
    kontrol('per-row error: badge + Hata column, the other rows are fine', (await page.locator(S + ' .rozet.kotu').textContent()) === '1 satırda hata' && (await page.locator(S + ' td.hata').count()) === 1 && (await page.locator(S + ' tbody tr').count()) === 12 && /^Satır işlenemedi \(deneme hatası\)  \[cikar→bilgi #2\]$/.test(await page.locator(S + ' td.hata').textContent()), await page.locator(S + ' td.hata').textContent());
    await page.evaluate(() => window.__cikarGeri());

    // download the pipeline definition as a JSON file + load it back
    await page.click('section[aria-label="Adımlar"] summary:has-text("Diğer")');
    const [hj] = await Promise.all([page.waitForEvent('download'), page.click('.menu-ic button:has-text("JSON dosyası olarak indir")')]);
    const hjYol = path.join(GECICI, 'hat.json'); await hj.saveAs(hjYol);
    kontrol('pipeline definition as a JSON file', hj.suggestedFilename() === 'hat_Deneme_hatti.json' && JSON.parse(fs.readFileSync(hjYol, 'utf8')).adimlar.length === 3, hj.suggestedFilename());
    await page.click('section[aria-label="Adımlar"] summary:has-text("Diğer")');
    await page.click('.menu-ic button:has-text("Yeni (boş) hat")');
    kontrol('new empty pipeline', (await page.locator('.adim').count()) === 0);
    await page.click('section[aria-label="Adımlar"] summary:has-text("Diğer")');
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.menu-ic button:has-text("JSON dosyasından yükle")')]);
    await fc.setFiles(hjYol);
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelectorAll('.adim').length === 3);
    kontrol('pipeline loaded from a JSON file', true);
    // JS expression and "Ask the model" steps (no input column; template/expression instead)
    await page.click('[data-tur="js"]'); await page.click('[data-tur="sohbet"]');
    const ifade = await page.locator('.adim').nth(3).locator('textarea').inputValue();
    await page.locator('.adim').nth(3).locator('textarea').fill('String(aciklama).length + karsi_taraf.length');
    const istem = await page.locator('.adim').nth(4).locator('textarea').last().inputValue();
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await page.waitForFunction(() => /hesap/.test(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('section[aria-label="Çalıştır ve sonuç"]').textContent) && !!document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('section[aria-label="Çalıştır ve sonuç"] .rozet.iyi'));
    const sonS = await page.locator(S + ' tbody tr').first().locator('td').allTextContents();
    kontrol('JS expression (column names in scope) and Ask the model ({column} template) steps', ifade === 'String(satir["aciklama"] || "").trim()' && istem === 'Şu metni tek cümleyle özetle: {aciklama}' && sonS[sonS.length - 2] === '40' && /sahte/.test(sonS[sonS.length - 1]), ifade + ' | ' + istem + ' | ' + sonS.slice(-2).join(' | ').slice(0, 60));
    await page.locator('.adim').nth(4).locator('.adim-bas .dugme.tehlike').click(); await page.locator('.adim').nth(3).locator('.adim-bas .dugme.tehlike').click();
  });

  await bolum('Teach', async () => {
    // send to labelling from the pipeline results
    const S = 'section[aria-label="Çalıştır ve sonuç"]';
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await page.waitForSelector(S + ' .rozet.iyi');
    await page.click(S + ' .dugme:has-text("Öğret\'e gönder")');
    kontrol('the label column defaults to the first new column (sinif)', (await page.locator(S + ' select[aria-label="Etiket sütunu"]').inputValue()) === 'sinif');
    await page.click(S + ' .dugme:has-text("Öğret sekmesine aktar")');
    await page.waitForSelector('[data-panel="ogret"]:not([hidden])');
    const O = '[data-panel="ogret"]';
    kontrol('pipeline results were sent to Teach as labelled examples (12 examples)', (await page.locator(O + ' section[aria-label="Örnekler"] tbody tr').count()) === 12 && /12 örnek aktarıldı/.test(await page.locator(O + ' .bilgi-kutu').first().textContent()));
    await page.locator(O + ' section[aria-label="Örnekler"] tbody tr').nth(3).locator('input').fill('nakit');
    kontrol('a label can be corrected by hand (summary updated)', /nakit · 1/.test(await page.locator(O + ' .etiket-ozet').textContent()), await page.locator(O + ' .etiket-ozet').textContent());
    await cek(page, '11-ogret-hattan-gelen');

    // by pasting
    await page.click(O + ' .dugme:has-text("Örnek veri")');
    kontrol('pasting "text<TAB>label": 20 examples, 4 labels', (await page.locator(O + ' section[aria-label="Örnekler"] tbody tr').count()) === 20 && (await page.locator(O + ' .etiket-ozet .rozet').count()) === 4);
    await page.fill(O + ' textarea[aria-label="Etiketli örnekleri yapıştırma alanı"]', 'metin;etiket\nATM NAKİT ÇEKİM;nakit\nKİRA ÖDEMESİ;kira\nEtiketsiz satır');
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelectorAll('[data-panel="ogret"] section[aria-label="Örnekler"] tbody tr').length === 3);
    kontrol('semicolon paste + header skipped + unlabelled row', /etiketsiz · 1/.test(await page.locator(O + ' .etiket-ozet').textContent()), await page.locator(O + ' .etiket-ozet').textContent());
    await page.click(O + ' .dugme:has-text("Örnek veri")');
    await page.fill(O + ' input[aria-label="Model adı"]', 'islem-turu');
    await page.click(O + ' .dugme:has-text("Eğit")');
    await page.waitForSelector(O + ' [data-olcu="dogruluk"]');
    const dog = await page.locator(O + ' [data-olcu="dogruluk"]').textContent();
    const kr = await page.evaluate(() => { const t = document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('table.karisiklik'); return { satir: t.querySelectorAll('tbody tr').length, sutun: t.querySelectorAll('thead th').length, toplam: [].reduce.call(t.querySelectorAll('tbody td.h:not(:last-child)'), (a, td) => a + +td.textContent, 0), kosegen: [].reduce.call(t.querySelectorAll('td.kosegen'), (a, td) => a + +td.textContent, 0) }; });
    kontrol('training: cross-validation accuracy shown', /^%\d+(,\d)?$/.test(dog), dog);
    kontrol('confusion matrix 4×4, cell total = 20 examples', kr.satir === 4 && kr.sutun === 6 && kr.toplam === 20, JSON.stringify(kr));
    kontrol('when the kernel returns no confusion matrix the UI computes it (said in the caption)', /5 katlı çapraz geçerleme \(arayüzde hesaplandı/.test(await page.locator(O + ' section[aria-label="Eğitim"]').textContent()));
    kontrol('temporary cross-validation models were deleted', (await page.evaluate(() => window.YZ.modeller().then((l) => l.map((m) => m.ad).join()))) === 'islem-turu');
    // when the kernel returns the confusion matrix itself (skills does) that one is used
    await page.evaluate(() => { window.YZ.sahteAyar.karisiklik = true; });
    await page.click(O + ' .dugme:has-text("Eğit")');
    await page.waitForFunction(() => { const e = document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('section[aria-label="Eğitim"]'); return !!e.querySelector('table.karisiklik') && !/arayüzde hesaplandı/.test(e.textContent) && !/Eğitiliyor/.test(e.textContent); });
    kontrol('the {etiketler, karisiklik} returned by the kernel is shown directly', (await page.locator(O + ' table.karisiklik tbody tr').count()) === 4);
    await page.evaluate(() => { window.YZ.sahteAyar.karisiklik = false; });
    // try it
    await page.fill(O + ' textarea[aria-label="Deneme metni"]', 'ŞUBAT AYI ELEKTRİK FATURASI');
    await page.click(O + ' .dugme:has-text("Sınıflandır")');
    await page.waitForSelector(O + ' .tahmin-sira');
    kontrol('try box: top prediction is "fatura"', (await page.locator(O + ' .tahmin-sira.ilk span').first().textContent()) === 'fatura', (await page.locator(O + ' .tahmin-sira').allTextContents()).join(' / '));
    await cek(page, '12-ogret-egitildi');
    // export → delete → import
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click(O + ' .dugme:has-text("Dışa aktar")')]);
    const mYol = path.join(GECICI, 'model.json'); await dl.saveAs(mYol);
    kontrol('model exported', dl.suggestedFilename() === 'model_islem-turu.json' && JSON.parse(fs.readFileSync(mYol, 'utf8')).ad === 'islem-turu');
    await page.click(O + ' section[aria-label="Kayıtlı modeller"] .dugme:has-text("Sil")');
    await page.waitForFunction(() => /Henüz kayıtlı model yok/.test(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('section[aria-label="Kayıtlı modeller"]').textContent));
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click(O + ' .dugme:has-text("İçe aktar")')]);
    await fc.setFiles(mYol);
    await page.waitForSelector(O + ' section[aria-label="Kayıtlı modeller"] tbody tr');
    kontrol('model deleted and imported from the file', (await page.locator(O + ' section[aria-label="Kayıtlı modeller"] tbody tr td').first().textContent()) === 'islem-turu');
    // can a trained model be selected in the pipeline
    await sekme(page, 'hat');
    const secenek = await page.locator('.adim').first().locator('select').first().locator('option').allTextContents();
    kontrol('a trained model can be selected in the Pipeline → Classify step', secenek.indexOf('islem-turu') >= 0, secenek.join('|'));
    await page.locator('.adim').first().locator('select').first().selectOption('islem-turu');
    await page.click('[data-panel="hat"] .kart-bas .dugme:has-text("JSON")');
    const t = JSON.parse(await page.locator('textarea[aria-label="Hat tanımı (JSON)"]').inputValue());
    kontrol('with a model selected the definition has model and no etiketler', t.adimlar[0].model === 'islem-turu' && !('etiketler' in t.adimlar[0]));
    await page.click('[data-panel="hat"] .kart-bas .dugme:has-text("JSON")');
  });

  await bolum('Status', async () => {
    await sekme(page, 'durum');
    const D = '[data-panel="durum"]';
    await page.waitForSelector(D + ' [data-rol="llm"]');
    kontrol('four engine cards', (await page.locator(D + ' [data-rol]').count()) === 4);
    kontrol('privacy statement is plain', /Hiçbir veri bu bilgisayardan çıkmaz\./.test(await page.locator(D + ' .gizlilik').textContent()) && /dış ağ isteği: 0\./.test(await page.locator(D + ' .gizlilik').textContent()));
    kontrol('a role that is not embedded shows "Gömülü değil"', (await page.locator(D + ' [data-rol="imgEmbed"] .rozet').textContent()) === 'Gömülü değil');
    const llm = await page.locator(D + ' [data-rol="llm"] dl').textContent();
    kontrol('model name and size', /Modeldeneme-llm \(sahte\)Boyut1,4 MB/.test(llm), llm);
    await page.click(D + ' [data-rol="ocr"] .dugme:has-text("Bellekten boşalt")');
    await page.waitForSelector(D + ' [data-rol="ocr"] .rozet.vurgu');
    kontrol('Unload → "Hazır, bellekte değil"', true);
    await page.click(D + ' [data-rol="ocr"] .dugme:has-text("Yükle")');
    await page.waitForSelector(D + ' [data-rol="ocr"] .rozet.iyi');
    kontrol('Load → "Yüklü"', true);
    await page.click(D + ' .dugme:has-text("Tümünü ölç")');
    await page.waitForSelector(D + ' [data-olcum="ocr"]', { timeout: 30000 });
    const o1 = await page.locator(D + ' [data-olcum="llm"] b').textContent(), o2 = await page.locator(D + ' [data-olcum="embed"] b').textContent(), o3 = await page.locator(D + ' [data-olcum="ocr"] b').textContent();
    kontrol('speed measurement: tok/s, texts/s, s/image', /tok\/sn$/.test(o1) && /metin\/sn$/.test(o2) && /sn \/ görsel$/.test(o3), [o1, o2, o3].join(' | '));
    const sis = await page.locator(D + ' section[aria-label="Sistem"] dl').textContent();
    kontrol('system: version + memory estimate', /SürümYZ Çekirdek 1\.0\.0/.test(sis) && /Bellek \(tahmin\)[\d,]+ MB/.test(sis), sis.slice(0, 140));
    // a kernel without yukle/bosalt (not in the spec): load through a warm-up call, unload disabled
    await page.evaluate(() => { window.__y = window.YZ.yukle; window.__b = window.YZ.bosalt; window.YZ.bosalt('embed'); delete window.YZ.yukle; delete window.YZ.bosalt; });
    await page.click(D + ' .dugme:has-text("Yenile")');
    await page.click(D + ' [data-rol="embed"] .dugme:has-text("Yükle")');
    await page.waitForSelector(D + ' [data-rol="embed"] .rozet.iyi');
    kontrol('without YZ.yukle, "Yükle" works through a warm-up call; "Boşalt" is disabled', await page.locator(D + ' [data-rol="embed"] .dugme:has-text("Bellekten boşalt")').isDisabled());
    await page.evaluate(() => { window.YZ.yukle = window.__y; window.YZ.bosalt = window.__b; });
    await page.click(D + ' .dugme:has-text("Yenile")');
    await cek(page, '13-durum');
  });

  await bolum('Embed slot and kaydetSekme', async () => {
    await sekme(page, 'gom');
    kontrol('the Embed tab shows a placeholder when the module is absent', /modülü bu sayfada yüklü değil/.test(await page.locator('[data-panel="gom"]').textContent()));
    await cek(page, '14-gom-yertutucu');
    const r = await page.evaluate(() => {
      window.__gom = { kur: 0, goster: 0, gizle: 0 };
      window.YZ.arayuz.kaydetSekme('gom', { kur: function (el, api) {
        window.__gom.kur++; window.__gom.api = Object.keys(api).join(',');
        el.appendChild(api.h('section', { 'class': 'kart' }, api.h('div', { 'class': 'kart-bas' }, api.h('h2', { text: 'Gömücü (deneme modülü)' })), api.h('div', { 'class': 'kart-govde' }, api.h('p', { text: 'GOMUCU-DENEME: bu içerik kaydetSekme ile başka bir modülden geldi.' }), api.dugme('Tek dosya olarak kaydet', { 'class': 'birincil' }, 'indir'))));
        return { goster: function () { window.__gom.goster++; }, gizle: function () { window.__gom.gizle++; } };
      } });
      window.YZ.arayuz.kaydetSekme('rapor', { baslik: 'Rapor', kur: function (el) { el.textContent = 'EK-SEKME-ICERIGI'; } });
      return window.__gom;
    });
    kontrol('kaydetSekme("gom") built the open tab right away', r.kur === 1 && r.goster === 1 && /GOMUCU-DENEME/.test(await page.locator('[data-panel="gom"] [data-yz-yuva="gom"]').textContent()), r.api);
    await cek(page, '15-gom-kayitli');
    const adlar = await page.locator('[role=tab]').allTextContents();
    kontrol('kaydetSekme with a new id adds a new tab (before Status)', adlar.join('|') === 'Sohbet|Hat|Öğret|Göm|Rapor|Durum', adlar.join('|'));
    await sekme(page, 'rapor');
    kontrol('extension tab content', (await page.locator('[data-panel="rapor"]').textContent()) === 'EK-SEKME-ICERIGI');
    await sekme(page, 'gom');
    const g = await page.evaluate(() => window.__gom);
    kontrol('goster/gizle hooks were called, kur only once', g.kur === 1 && g.goster === 2 && g.gizle === 1, JSON.stringify({ kur: g.kur, goster: g.goster, gizle: g.gizle }));
  });

  await bolum('Theme and keyboard', async () => {
    await sekme(page, 'sohbet');
    const once = await page.locator('.kok.uygulama').getAttribute('data-tema');
    await page.click('.ust .dugme.sade.kare');
    const sonra = await page.locator('.kok.uygulama').getAttribute('data-tema');
    const zemin = await page.evaluate(() => getComputedStyle(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok')).backgroundColor);
    kontrol('theme button light ↔ dark', once === 'acik' && sonra === 'koyu' && zemin === 'rgb(16, 20, 26)', once + ' → ' + sonra + ' ' + zemin);
    await hizlandir(page);
    await page.fill('.yazma textarea', 'Koyu temada deneme'); await page.keyboard.press('Enter');
    await page.waitForSelector('.mesaj.asistan .olcum');
    await cek(page, '16-sohbet-koyu');
    for (const [id, ad] of [['hat', '17-hat-koyu'], ['ogret', '18-ogret-koyu'], ['durum', '19-durum-koyu']]) { await sekme(page, id); await page.waitForTimeout(150); await cek(page, ad); }
    // keyboard: arrow keys on the tab bar, Alt+digit
    await page.locator('[data-sekme="durum"]').focus();
    await page.keyboard.press('Home');
    kontrol('Home goes to the first tab', (await page.evaluate(() => window.YZ.arayuz.sekmeSec && document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('[role=tab][aria-selected=true]').textContent)) === 'Sohbet');
    await page.keyboard.press('ArrowRight');
    const odak = await page.evaluate(() => { const k = document.querySelector('[data-yz-arayuz]').shadowRoot; return k.activeElement && k.activeElement.textContent + '/' + k.querySelector('[role=tab][aria-selected=true]').textContent; });
    kontrol('right arrow selects and focuses the next tab', odak === 'Hat/Hat', odak);
    await page.keyboard.press('Alt+3');
    kontrol('Alt+3 → Teach', (await page.locator('[role=tab][aria-selected=true]').textContent()) === 'Öğret');
    // keyboard only in chat: can the message box be reached with Tab
    await sekme(page, 'sohbet');
    await page.locator('[data-sekme="sohbet"]').focus();
    let ulasildi = false;
    for (let i = 0; i < 25 && !ulasildi; i++) { await page.keyboard.press('Tab'); ulasildi = await page.evaluate(() => { const a = document.querySelector('[data-yz-arayuz]').shadowRoot.activeElement; return !!a && a.getAttribute('aria-label') === 'İleti'; }); }
    kontrol('the message box can be reached with Tab', ulasildi);
    const halka = await page.evaluate(() => { const k = document.querySelector('[data-yz-arayuz]').shadowRoot; const d = k.querySelector('.sohbet-ust .dugme'); d.focus(); return getComputedStyle(d).outlineStyle; });
    kontrol('no unlabelled button (every button has text or an aria-label)', (await page.evaluate(() => [].filter.call(document.querySelector('[data-yz-arayuz]').shadowRoot.querySelectorAll('button'), (b) => !b.textContent.trim() && !b.getAttribute('aria-label')).length)) === 0, 'odak halkası: ' + halka);
    await page.click('.ust .dugme.sade.kare');
    // persistence: reload → is the saved pipeline still there
    await page.reload(); await page.waitForSelector('.yukleme', { state: 'hidden' });
    await sekme(page, 'hat');
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('select[aria-label="Kayıtlı hatlar"]').options.length === 2);
    await page.selectOption('select[aria-label="Kayıtlı hatlar"]', 'Deneme hattı');
    await page.waitForFunction(() => document.querySelector('[data-yz-arayuz]').shadowRoot.querySelectorAll('.adim').length === 3);
    kontrol('after a reload the saved pipeline came back from IndexedDB', true);
    // example pipeline
    await page.click('section[aria-label="Adımlar"] summary:has-text("Hazır hatlar")');
    await cek(page, '20-hat-hazir-menusu');
    await page.click('.menu-ic button:has-text("Birime yönlendirme")');
    await hizlandir(page);
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await page.waitForSelector('section[aria-label="Çalıştır ve sonuç"] .rozet.iyi');
    const birim = await page.locator('section[aria-label="Çalıştır ve sonuç"] tbody tr').nth(5).locator('td').nth(5).textContent();
    kontrol('example pipeline "Birime yönlendirme" ran on the sample data (KREDİ TAKSİT → Krediler)', birim === 'Krediler', birim);
    // image rows + OCR pipeline
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-panel="hat"] .dugme:has-text("Görselleri satır yap")')]);
    await fc.setFiles([PNG, PNG]);
    await page.click('section[aria-label="Adımlar"] summary:has-text("Hazır hatlar")');
    await page.click('.menu-ic button:has-text("Belge görselinden alan çıkarma")');
    await page.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await page.waitForSelector('section[aria-label="Çalıştır ve sonuç"] .rozet.iyi');
    kontrol('image rows: 2 rows · 2 columns', /2 satır · 2 sütun/.test(await page.locator('[data-panel="hat"] .kart-bas .rozet').first().textContent()));
    const ocrBas = await page.locator('section[aria-label="Çalıştır ve sonuç"] thead tr').first().locator('th').allTextContents();
    kontrol('OCR → field extraction pipeline on image rows', ocrBas.join('|') === '#|dosya|gorsel|metin|belge.tarih|belge.tutar|belge.gonderen|belge.alici' && (await page.locator('section[aria-label="Çalıştır ve sonuç"] tbody td img').count()) === 2, ocrBas.join('|'));
    await page.locator('section[aria-label="Çalıştır ve sonuç"]').scrollIntoViewIfNeeded();
    await cek(page, '21-hat-gorsel-ocr');
  });
  await context.close();

  /* ============ narrow screen ============ */
  await bolum('Narrow screen', async () => {
    const d = await yeniSayfa({ viewport: { width: 760, height: 900 } });
    await d.page.goto(url('dist/ui-deneme.html')); await d.page.waitForSelector('.yukleme', { state: 'hidden' });
    for (const id of ['sohbet', 'hat', 'ogret', 'durum']) {
      await sekme(d.page, id); await d.page.waitForTimeout(100);
      if (id === 'hat') { await d.page.click('[data-panel="hat"] .dugme:has-text("Örnek veri")'); await d.page.click('[data-tur="cikar"]'); }
      const tasma = await d.page.evaluate(() => { const k = document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.kok'); const p = k.querySelector('.panel:not([hidden])'); return { ust: k.querySelector('.ust').scrollWidth - k.querySelector('.ust').clientWidth, panel: p.scrollWidth - p.clientWidth }; });
      kontrol('no horizontal overflow at 760 px width: ' + id, tasma.panel <= 1 && tasma.ust <= 1, JSON.stringify(tasma));
      await cek(d.page, '22-dar-' + id);
    }
    await d.context.close();
  });

  /* ============ embedded chat window (inside a host tool, <script src>) ============ */
  await bolum('Embedded chat window', async () => {
    const w = await yeniSayfa({ viewport: { width: 1200, height: 800 } });
    const p = w.page;
    await p.goto(url('test/gecici/arac-ornek.html'));
    await p.waitForSelector('[data-yz-arayuz="sohbet"]', { state: 'attached' });
    kontrol('acik:false → only the floating button', await p.locator('.yuzen-dugme').isVisible() && !(await p.locator('.pencere-panel').isVisible()));
    await cek(p, '23-pencere-kapali');
    await p.click('.yuzen-dugme');
    await p.waitForSelector('.pencere-panel:not([hidden])');
    const yalitim = await p.evaluate(() => {
      const k = document.querySelector('[data-yz-arayuz]').shadowRoot, d = k.querySelector('.dugme.birincil'), ta = k.querySelector('.yazma textarea'), ev = document.getElementById('ev-dugme');
      const cs = getComputedStyle(d);
      return { font: cs.fontFamily.slice(0, 10), zemin: cs.backgroundColor, kenar: cs.borderTopWidth, yaricap: cs.borderTopLeftRadius, goster: getComputedStyle(k.querySelector('.kok')).display, ta: getComputedStyle(ta).backgroundColor, evZemin: getComputedStyle(ev).backgroundColor, evFont: getComputedStyle(ev).fontFamily.slice(0, 12), h1: getComputedStyle(document.getElementById('baslik')).fontSize };
    });
    kontrol('the host\'s aggressive CSS (* !important, button, .kok, .dugme) does not affect the window', /Segoe UI/.test(yalitim.font) && yalitim.zemin === 'rgb(29, 79, 124)' && yalitim.kenar === '1px' && yalitim.yaricap === '6px' && yalitim.goster !== 'none' && yalitim.ta === 'rgba(0, 0, 0, 0)', JSON.stringify(yalitim));
    kontrol('the window\'s CSS does not leak into the host', yalitim.evZemin === 'rgb(255, 105, 180)' && /Comic Sans/.test(yalitim.evFont) && yalitim.h1 === '32px', yalitim.evZemin + ' ' + yalitim.evFont + ' ' + yalitim.h1);
    kontrol('on open, focus is in the message box and the title comes from the host', (await p.evaluate(() => document.querySelector('[data-yz-arayuz]').shadowRoot.activeElement.getAttribute('aria-label'))) === 'İleti' && (await p.locator('.pencere-bas b').textContent()) === 'Liste asistanı');
    await cek(p, '24-pencere-acik');
    await p.evaluate(() => { window.YZ.sahteAyar.gecikme = 3; const o = window.YZ.sohbet; window.__sistem = null; window.YZ.sohbet = function (m, s) { window.__sistem = m[0]; return o.call(this, m, s); }; });
    await p.click('.oneriler .dugme');
    await p.waitForSelector('.mesaj.asistan .olcum');
    const sis = await p.evaluate(() => window.__sistem);
    kontrol('the context provider is called for every message and appended to the system message', sis.rol === 'sistem' && /Araç bağlamı \(Şube işlem listesi\)/.test(sis.icerik) && /12\.03\.2025 \| HAVALE ELDEN BORÇ İADESİ \| 60\.000,00/.test(sis.icerik), sis.icerik.slice(-90).replace(/\n/g, '⏎'));
    // is the context live: change the table, ask again
    await p.evaluate(() => { document.querySelector('#veri tbody tr td:nth-child(2)').textContent = 'DEĞİŞEN SATIR'; });
    await p.evaluate(() => window.pencereTutamaci.gonder('Peki şimdi?'));
    kontrol('the context reflects current data (via tutamac.gonder)', /DEĞİŞEN SATIR/.test(await p.evaluate(() => window.__sistem.icerik)));
    await p.locator('.sohbet-ust .onay input').uncheck();
    await p.evaluate(() => window.pencereTutamaci.gonder('Bağlamsız soru'));
    kontrol('with the "Araç bağlamı" box unchecked no context is sent', !/Araç bağlamı/.test(await p.evaluate(() => window.__sistem.icerik)));
    await cek(p, '25-pencere-konusma');
    await p.locator('.yazma textarea').focus();
    await p.keyboard.press('Escape');
    kontrol('Esc minimizes the window, focus returns to the floating button', !(await p.locator('.pencere-panel').isVisible()) && (await p.evaluate(() => document.querySelector('[data-yz-arayuz]').shadowRoot.activeElement.className)) === 'yuzen-dugme');
    await p.evaluate(() => window.pencereTutamaci.ac());
    kontrol('the conversation is still there after reopening', (await p.locator('.mesaj').count()) === 6);
    await p.evaluate(() => window.YZ.arayuz.kapat());
    kontrol('YZ.arayuz.kapat() closes the window', !(await p.locator('.pencere-panel').isVisible()) && await p.locator('.yuzen-dugme').isVisible());
    await p.evaluate(() => { window.YZ.arayuz.kapat({ kaldir: true }); });
    kontrol('kapat({kaldir:true}) removes it from the DOM', (await p.locator('[data-yz-arayuz]').count()) === 0);
    await p.evaluate(() => { window.YZ.arayuz.sohbetAc({ baslik: 'Sol üst', konum: 'sol-ust', tema: 'koyu' }); });
    const kutu = await p.locator('.pencere-panel').boundingBox();
    kontrol('options konum: "sol-ust" and tema: "koyu"', kutu.x === 20 && kutu.y === 20 && (await p.locator('.kok.pencere').getAttribute('data-tema')) === 'koyu', JSON.stringify(kutu));
    await cek(p, '26-pencere-sol-ust-koyu');
    await w.context.close();
  });

  /* ============ load order: UI first, kernel afterwards (by assignment) ============ */
  await bolum('With a real YZ present / arriving later', async () => {
    const w = await yeniSayfa(); const p = w.page;
    await p.goto(url('test/gecici/sira.html'));
    await p.waitForSelector('[data-panel="durum"]:not([hidden]) [data-rol="llm"]');
    const d = await p.evaluate(() => ({ once: window.onceArayuz, arayuz: typeof window.YZ.arayuz.sohbetAc, sahte: window.YZ.sahte, serit: !!document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.sahte-serit'), surum: document.querySelector('[data-yz-arayuz]').shadowRoot.querySelector('.marka small').textContent }));
    kontrol('the window.YZ = {...} assignment kept YZ.arayuz; the mock engine was not installed', d.once && d.arayuz === 'function' && d.sahte === undefined && !d.serit && d.surum === 'v9.9.9', JSON.stringify(d));
    kontrol('data-yz-uygulama="durum" selected the start tab', true);
    const k = await p.locator('[data-rol="llm"] dl').textContent();
    kontrol('unknown status fields are shown too (bayt → Boyut, n_ctx → Bağlam)', /Modelgercek-taklitBoyut300,0 MBBağlam \(token\)2\.048/.test(k), k);
    kontrol('missing roles show "Gömülü değil"', (await p.locator('[data-rol="embed"] .rozet').textContent()) === 'Gömülü değil' && (await p.locator('[data-rol="ocr"] .rozet').textContent()) === 'Gömülü değil');
    await sekme(p, 'gom');
    kontrol('a kaydetSekme("gom") made before the app opens takes effect', /ONCEDEN-KAYITLI-GOMUCU/.test(await p.locator('[data-panel="gom"]').textContent()));
    await sekme(p, 'sohbet');
    await p.fill('.yazma textarea', 'merhaba'); await p.keyboard.press('Enter');
    await p.waitForSelector('.mesaj.asistan .olcum');
    kontrol('chat used the real (imitated) YZ.sohbet; the kernel\'s tokenSn value is shown', (await p.locator('.mesaj.asistan .balon').textContent()) === 'GERÇEK YANIT' && /^7,5 tok\/sn/.test(await p.locator('.mesaj.asistan .olcum').textContent()), await p.locator('.mesaj.asistan .olcum').textContent());
    await sekme(p, 'hat');
    await p.click('[data-panel="hat"] .dugme:has-text("Örnek veri")'); await p.click('[data-tur="kural"]');
    await p.click('[data-panel="hat"] .dugme:has-text("Çalıştır")');
    await p.waitForSelector('section[aria-label="Çalıştır ve sonuç"] .hata-kutu');
    kontrol('a function missing from the kernel (YZ.hat) gives an error box instead of a crash', /Hat çalıştırılamadı/.test(await p.locator('section[aria-label="Çalıştır ve sonuç"] .hata-kutu').textContent()));
    await w.context.close();
  });

  await bolum('Kernel loaded first (YZ.ekle hook, placeholder arayuz)', async () => {
    const w = await yeniSayfa(); const p = w.page;
    await p.goto(url('test/gecici/cekirdek-once.html'));
    await p.waitForSelector('[data-yz-arayuz="uygulama"]', { state: 'attached' });
    const d = await p.evaluate(() => ({ bos: window.YZ.arayuz.sohbetAc._yzBos, ac: typeof window.YZ.arayuz.uygulamaAc, modul: Object.keys(window.YZ.moduller).join(), sahte: window.YZ.sahte }));
    kontrol('YZ.ekle("arayuz", …) overwrote the placeholders, the mock was not installed', d.bos === undefined && d.ac === 'function' && d.modul === 'arayuz' && d.sahte === undefined, JSON.stringify(d));
    await p.waitForSelector('[data-rol="llm"]');
    const kart = await p.locator('[data-rol="llm"]').textContent(), kart2 = await p.locator('[data-rol="ocr"]').textContent();
    kontrol('kernel-shaped durum(): size from the YZ.varlik.liste() total, tanim fields, missing-file warning', /Boyut1,5 GB/.test(kart) && /Bağlam \(token\)4\.096/.test(kart) && /Motorllm · boşta/.test(kart) && /Dosya eksik/.test(kart2) && /1 eksik: m\/tess\/tur\.traineddata\.gz/.test(kart2), kart.slice(0, 150));
    await cek(p, '27-durum-cekirdek-bicimi');
    await w.context.close();
  });

  await browser.close();
  console.log('\n== Network and console');
  kontrol('zero external requests (http/https/ws)', disIstekler.length === 0, disIstekler.length ? disIstekler.join(', ') : '0 requests');
  const beklenen = konsolHatalari.filter((h) => /hat is not a function/.test(h));
  const gercek = konsolHatalari.filter((h) => beklenen.indexOf(h) < 0);
  kontrol('no console error / CSP violation', gercek.length === 0, gercek.length ? gercek.slice(0, 5).join(' || ') : '0 errors');

  const kalan = sonuclar.filter((s) => !s.gecti);
  console.log('\nTOTAL (Turkish UI): ' + (sonuclar.length - kalan.length) + ' / ' + sonuclar.length + ' passed' + (kalan.length ? '\nFAILED:\n' + kalan.map((k) => ' - ' + k.ad + (k.ayrinti !== undefined ? ' → ' + k.ayrinti : '')).join('\n') : ''));
  fs.writeFileSync(path.join(__dirname, 'sonuc.json'), JSON.stringify({ tarih: new Date().toISOString(), gecen: sonuclar.length - kalan.length, toplam: sonuclar.length, sonuclar }, null, 1));
  process.exit(kalan.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
