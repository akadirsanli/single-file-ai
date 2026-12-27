/* ---------- sortable / filterable results table ---------- */
/* Reads a number written the Turkish way (1.234,56); in the English UI the 1,234.56 notation is tried first. */
function trSayi(v) {
  if (typeof v === 'number') return v;
  var s = String(v == null ? '' : v).trim();
  if (DIL !== 'tr' && /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return parseFloat(s.replace(/,/g, ''));
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || /^-?\d+,\d+$/.test(s)) return parseFloat(s.replace(/\./g, '').replace(',', '.'));
  if (/^-?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  return NaN;
}
function izgara(ayar) {
  var sutunlar = ayar.sutunlar, satirlar = ayar.satirlar, yeni = ayar.yeni || {}, basliklar = ayar.basliklar || {};
  var sirala = { k: null, yon: 1 }, suzgec = {}, ara = '', sayfa = 0, BOY = ayar.sayfaBoyu || 100, gorunen = satirlar;
  var govde = h('tbody'), bilgi = h('span'), sayfaBilgi = h('span');
  var onceki = dugme('', { 'class': 'ufak kare', 'aria-label': L('Önceki sayfa'), onclick: function () { sayfa--; govdeCiz(); } }, 'yukari');
  var sonraki = dugme('', { 'class': 'ufak kare', 'aria-label': L('Sonraki sayfa'), onclick: function () { sayfa++; govdeCiz(); } }, 'asagi');
  var basSatir = h('tr', null, h('th', { 'class': 'sayi', text: '#' }));
  var suzSatir = h('tr', { 'class': 'suzgec' }, h('th'));
  var okIsaret = {};
  sutunlar.forEach(function (k) {
    var ok = h('span', { 'aria-hidden': 'true' }); okIsaret[k] = ok;
    var th = h('th', { 'class': 'sirala' + (yeni[k] ? ' yeni' : ''), 'aria-sort': 'none', scope: 'col' },
      h('button', { type: 'button', title: L('Sırala: {0}', basliklar[k] || k), onclick: function () {
        if (sirala.k === k) { if (sirala.yon === 1) sirala.yon = -1; else sirala = { k: null, yon: 1 }; } else sirala = { k: k, yon: 1 };
        sutunlar.forEach(function (x) { okIsaret[x].textContent = sirala.k === x ? (sirala.yon === 1 ? '▲' : '▼') : ''; okIsaret[x].parentNode.parentNode.setAttribute('aria-sort', sirala.k === x ? (sirala.yon === 1 ? 'ascending' : 'descending') : 'none'); });
        sayfa = 0; hesapla();
      } }, basliklar[k] || k, ok));
    basSatir.appendChild(th);
    var g = h('input', { type: 'text', placeholder: L('süz…'), 'aria-label': L('{0} sütununu süz', basliklar[k] || k), oninput: function () { suzgec[k] = g.value.toLocaleLowerCase(YEREL); sayfa = 0; hesapla(); } });
    suzSatir.appendChild(h('th', null, g));
  });
  var tablo = h('table', { 'class': 'tablo' }, h('thead', null, basSatir, suzSatir), govde);
  var el = h('div', { 'class': 'alan' }, h('div', { 'class': 'tablo-sar', tabindex: '0', role: 'region', 'aria-label': ayar.ad || L('Sonuç tablosu') }, tablo),
    h('div', { 'class': 'sayfalama' }, bilgi, h('span', { 'class': 'bosluk' }), onceki, sayfaBilgi, sonraki));
  function hesapla() {
    var anahtarlar = Object.keys(suzgec).filter(function (k) { return suzgec[k]; }), a = ara;
    gorunen = satirlar.filter(function (r) {
      for (var i = 0; i < anahtarlar.length; i++) if (hucreMetni(r[anahtarlar[i]]).toLocaleLowerCase(YEREL).indexOf(suzgec[anahtarlar[i]]) < 0) return false;
      if (a) { for (var j = 0; j < sutunlar.length; j++) if (hucreMetni(r[sutunlar[j]]).toLocaleLowerCase(YEREL).indexOf(a) >= 0) return true; return false; }
      return true;
    });
    if (sirala.k) {
      var k = sirala.k, yon = sirala.yon;
      gorunen = gorunen.map(function (r, i) { return { r: r, i: i }; }).sort(function (x, y) {
        var p = x.r[k], q = y.r[k], pn = trSayi(p), qn = trSayi(q), c;
        var pb = p == null || p === '', qb = q == null || q === '';
        if (pb || qb) return pb && qb ? x.i - y.i : (pb ? 1 : -1);
        if (!isNaN(pn) && !isNaN(qn)) c = pn - qn; else c = hucreMetni(p).localeCompare(hucreMetni(q), YEREL, { numeric: true, sensitivity: 'base' });
        return c ? c * yon : x.i - y.i;
      }).map(function (x) { return x.r; });
    }
    govdeCiz();
  }
  function govdeCiz() {
    var sayfaSay = Math.max(1, Math.ceil(gorunen.length / BOY));
    sayfa = Math.min(Math.max(0, sayfa), sayfaSay - 1);
    temizle(govde);
    gorunen.slice(sayfa * BOY, sayfa * BOY + BOY).forEach(function (r, i) {
      var tr = h('tr', null, h('td', { 'class': 'no', text: String(satirlar.indexOf(r) + 1) }));
      sutunlar.forEach(function (k) {
        var v = r[k], td = h('td', { 'class': (typeof v === 'number' ? 'sayi ' : '') + (k === '_hata' && v ? 'hata' : '') });
        if (v instanceof Blob && /^image\//.test(v.type)) { var img = h('img', { alt: '' }); img.src = URL.createObjectURL(v); img.onload = function () { URL.revokeObjectURL(img.src); }; td.appendChild(img); td.appendChild(belge.createTextNode(v.name || L('görsel'))); }
        else { var m = typeof v === 'number' ? sayi(v, /(^|_)(skor|guven)$/.test(k) ? 3 : Number.isInteger(v) ? 0 : Math.min(3, (String(v).split('.')[1] || '').length)) : hucreMetni(v);   /* score columns always show 3 decimals (so that "1" and "1,000" are not confused) */ td.textContent = m; if (m.length > 40) td.title = m.slice(0, 2000); }
        tr.appendChild(td);
      });
      govde.appendChild(tr);
    });
    if (!gorunen.length) govde.appendChild(h('tr', null, h('td', { colspan: sutunlar.length + 1, 'class': 'soluk', text: satirlar.length ? L('Süzgece uyan satır yok.') : L('Satır yok.') })));
    bilgi.textContent = gorunen.length === satirlar.length ? L('{0} satır', sayi(satirlar.length)) : L('{0} / {1} satır gösteriliyor', sayi(gorunen.length), sayi(satirlar.length));
    sayfaBilgi.textContent = L('Sayfa {0} / {1}', sayfa + 1, sayfaSay);
    onceki.disabled = sayfa <= 0; sonraki.disabled = sayfa >= sayfaSay - 1;
  }
  hesapla();
  return { el: el, gorunen: function () { return gorunen; }, ara: function (t) { ara = String(t || '').toLocaleLowerCase(YEREL); sayfa = 0; hesapla(); } };
}

/* ---------- pipeline ("hat") studio ---------- */
var ADIM_TURLERI = [
  { tur: 'siniflandir', ad: N('Sınıflandır'), aciklama: N('Metni verdiğiniz etiketlerden birine ya da öğretilmiş modele göre ayırır'), varsayilan: { cikti: 'sinif', etiketler: [] } },
  { tur: 'cikar', ad: N('Alan çıkar'), aciklama: N('Serbest metinden tanımladığınız alanları çıkarır'), varsayilan: { cikti: 'bilgi', talimat: '', sema: { type: 'object', properties: {}, required: [] } } },
  { tur: 'esle', ad: N('Eşle'), aciklama: N('Metni aday listesindeki en benzer kayıtla eşler'), varsayilan: { cikti: 'eslesme', kip: 'ad', adaylar: [], k: 1, esik: 0.88 } },
  { tur: 'yonlendir', ad: N('Yönlendir'), aciklama: N('Metni tarif ettiğiniz rotalardan en uygununa gönderir'), varsayilan: { cikti: 'rota', rotalar: [] } },
  { tur: 'kural', ad: N('Kural'), aciklama: N('Desene uyan ilk kuralın değerini yazar; model kullanmaz'), varsayilan: { cikti: 'bayrak', kurallar: [] } },
  { tur: 'oku', ad: N('Görselden oku'), aciklama: N('Görseldeki yazıyı metne çevirir (OCR)'), varsayilan: { cikti: 'metin' } },
  { tur: 'gor', ad: N('Görsele sor'), aciklama: N('Görsel hakkında bir soruyu yanıtlar'), varsayilan: { cikti: 'yanit', soru: '' } },
  { tur: 'sohbet', ad: N('Modele sor'), aciklama: N('Her satır için serbest bir istem çalıştırır'), varsayilan: { cikti: 'yanit', sistem: '', istem: '', azamiToken: 128, sicaklik: 0.2 } },
  { tur: 'js', ad: N('JS ifadesi'), aciklama: N('Satır üzerinde küçük bir hesap ya da dönüşüm yapar'), varsayilan: { cikti: 'hesap', ifade: '' } }
];
/* Default output column names are Turkish identifiers; the English UI suggests these instead. */
var CIKTI_EN = { sinif: 'label', bilgi: 'fields', eslesme: 'match', rota: 'route', bayrak: 'flag', metin: 'text', yanit: 'answer', hesap: 'calc' };
var ORNEK_VERI_EN = 'date\tdescription\tamount\tcounterparty\n' +
  '03/03/2025\tSALARY PAYMENT MARCH 2025\t42,500.00\tEXAMPLE TEXTILES INC.\n' +
  '03/05/2025\tRENT PAYMENT MARCH APT 4\t18,000.00\tMICHAEL STONE\n' +
  '03/06/2025\tELECTRICITY BILL 2025/02\t1,284.35\tENERGY DISTRIBUTION CO.\n' +
  '03/07/2025\tATM CASH WITHDRAWAL\t9,000.00\t\n' +
  '03/10/2025\tINCOMING TRANSFER INVOICE 117 COLLECTION\t125,000.00\tEXAMPLE CONSTRUCTION LLC\n' +
  '03/11/2025\tLOAN INSTALLMENT PAYMENT 14/36\t7,412.90\t\n' +
  '03/12/2025\tWIRE TRANSFER PERSONAL LOAN REPAID IN CASH\t60,000.00\tANNA DEMIR\n' +
  '03/13/2025\tNATURAL GAS BILL FEBRUARY\t2,105.10\tGAS DISTRIBUTION CO.\n' +
  '03/14/2025\tATM CASH WITHDRAWAL\t9,500.00\t\n' +
  '03/17/2025\tOUTGOING TRANSFER PAYMENT FOR GOODS\t310,000.00\tEXAMPLE CONSTRUCTION LIMITED\n' +
  '03/18/2025\tSALARY ADVANCE\t5,000.00\tEXAMPLE TEXTILES INC.\n' +
  '03/20/2025\tRENT WITHHOLDING TAX PAYMENT\t3,600.00\tTAX OFFICE';
var HAZIR_HATLAR_EN = [
  { ad: 'Classify transaction descriptions', aciklama: 'Sorts each description into a category and flags it with a rule', adimlar: [
    { tur: 'siniflandir', girdi: 'description', cikti: 'category', etiketler: ['salary', 'rent', 'utility bill', 'cash withdrawal', 'loan payment', 'transfer'],
      aciklamalar: { 'salary': 'salary payment, wages, salary advance', 'rent': 'rent payment, rent withholding tax, apartment or shop rent', 'utility bill': 'electricity, water, natural gas, phone bill', 'cash withdrawal': 'cash from an ATM or a teller', 'loan payment': 'loan installment, loan installment payment', 'transfer': 'incoming or outgoing money transfer' },
      ornekler: { 'rent': ['RENT PAYMENT APRIL', 'RENT WITHHOLDING TAX'], 'loan payment': ['LOAN INSTALLMENT PAYMENT 3/24'], 'salary': ['SALARY PAYMENT', 'SALARY ADVANCE'] } },
    { tur: 'kural', girdi: 'description', cikti: 'flag', kurallar: [{ eger: { alan: 'description', op: 'regex', deger: 'in cash|personal loan' }, ise: 'review' }, { eger: { alan: 'description', op: 'regex', deger: 'cash' }, ise: 'cash' }], degilse: '' }] },
  { ad: 'Extract fields from descriptions', aciklama: 'Structured fields out of free text', adimlar: [
    { tur: 'cikar', girdi: 'description', cikti: 'fields', talimat: 'Extract the fields from the bank transaction description.', sema: { type: 'object', properties: { transaction_type: { type: 'string', 'enum': ['salary', 'rent', 'bill', 'cash', 'loan', 'transfer'] }, period: { type: 'string', description: 'Month or period' }, document_no: { type: 'string', description: 'Invoice or document number, if any' } }, required: ['transaction_type', 'period', 'document_no'] },
      ornekler: [{ metin: 'RENT PAYMENT APRIL APT 7', cikti: { transaction_type: 'rent', period: 'April', document_no: '' } }, { metin: 'INCOMING TRANSFER INVOICE 2041 COLLECTION', cikti: { transaction_type: 'transfer', period: '', document_no: '2041' } }, { metin: 'WATER BILL 2025/01', cikti: { transaction_type: 'bill', period: '2025/01', document_no: '' } }] }] },
  { ad: 'Match counterparties', aciklama: 'Matches each name to the most similar entry in a master list', adimlar: [
    { tur: 'esle', kip: 'ad', girdi: 'counterparty', cikti: 'match', adaylar: ['Example Construction LLC', 'Example Textiles Inc.', 'Energy Distribution Co.', 'Gas Distribution Co.', 'Tax Office'], k: 1, esik: 0.88 }] },
  { ad: 'Route to a team', aciklama: 'Assigns each record to the team that should review it', adimlar: [
    { tur: 'yonlendir', girdi: 'description', cikti: 'team', rotalar: [{ ad: 'Lending', aciklama: 'loan installment, loan payment, collateral', ornekler: ['LOAN INSTALLMENT PAYMENT 5/36'] }, { ad: 'Cash management', aciklama: 'ATM, cash withdrawal, vault', ornekler: ['ATM CASH WITHDRAWAL'] }, { ad: 'Payments', aciklama: 'wire transfer, bill, salary, rent payment', ornekler: ['ELECTRICITY BILL', 'OUTGOING TRANSFER PAYMENT FOR GOODS'] }] }] },
  { ad: 'Extract fields from a document image', aciklama: 'OCR first, then field extraction (with image rows)', adimlar: [
    { tur: 'oku', girdi: 'image', cikti: 'text' },
    { tur: 'cikar', girdi: 'text', cikti: 'document', talimat: 'Extract the fields from the receipt text.', sema: { type: 'object', properties: { date: { type: 'string', description: 'Transaction date' }, amount: { type: 'number' }, sender: { type: 'string' }, recipient: { type: 'string' } }, required: ['date', 'amount', 'sender', 'recipient'] } }] }
];
function ornekVeri() { return DIL === 'tr' ? ORNEK_VERI : ORNEK_VERI_EN; }
function hazirHatlar() { return DIL === 'tr' ? HAZIR_HATLAR : HAZIR_HATLAR_EN; }
var ORNEK_VERI = 'tarih\taciklama\ttutar\tkarsi_taraf\n' +
  '03.03.2025\tMAAŞ ÖDEMESİ MART 2025\t42.500,00\tÖRNEK TEKSTİL A.Ş.\n' +
  '05.03.2025\tKİRA ÖDEMESİ MART DAİRE 4\t18.000,00\tMEHMET KAYA\n' +
  '06.03.2025\tELEKTRİK FATURASI 2025/02\t1.284,35\tENERJİ DAĞITIM A.Ş.\n' +
  '07.03.2025\tATM NAKİT ÇEKİM\t9.000,00\t\n' +
  '10.03.2025\tGELEN EFT FATURA 117 TAHSİLAT\t125.000,00\tÖRNEK İNŞAAT LTD. ŞTİ.\n' +
  '11.03.2025\tKREDİ TAKSİT ÖDEMESİ 14/36\t7.412,90\t\n' +
  '12.03.2025\tHAVALE ELDEN BORÇ İADESİ\t60.000,00\tAYŞE DEMİR\n' +
  '13.03.2025\tDOĞALGAZ FATURASI ŞUBAT\t2.105,10\tGAZ DAĞITIM A.Ş.\n' +
  '14.03.2025\tATM NAKİT ÇEKİM\t9.500,00\t\n' +
  '17.03.2025\tGİDEN EFT MAL BEDELİ\t310.000,00\tORNEK INSAAT LIMITED\n' +
  '18.03.2025\tMAAŞ AVANSI\t5.000,00\tÖRNEK TEKSTİL A.Ş.\n' +
  '20.03.2025\tKİRA STOPAJ ÖDEMESİ\t3.600,00\tVERGİ DAİRESİ';
var HAZIR_HATLAR = [
  { ad: 'İşlem açıklaması sınıflandırma', aciklama: 'Açıklamayı kategoriye ayırır, kural ile bayrak koyar', adimlar: [
    { tur: 'siniflandir', girdi: 'aciklama', cikti: 'kategori', etiketler: ['maaş', 'kira', 'fatura', 'nakit çekim', 'kredi ödemesi', 'havale/EFT'],
      aciklamalar: { 'maaş': 'maaş ödemesi, ücret, maaş avansı', 'kira': 'kira ödemesi, kira stopajı, daire ya da dükkân kirası', 'fatura': 'elektrik, su, doğalgaz, telefon faturası', 'nakit çekim': 'ATM ya da gişeden nakit', 'kredi ödemesi': 'kredi taksiti, kredi taksit ödemesi', 'havale/EFT': 'gelen ya da giden para transferi' },
      ornekler: { 'kira': ['KİRA ÖDEMESİ NİSAN', 'KİRA STOPAJI'], 'kredi ödemesi': ['KREDİ TAKSİT ÖDEMESİ 3/24'], 'maaş': ['MAAŞ ÖDEMESİ', 'MAAŞ AVANSI'] } },
    { tur: 'kural', girdi: 'aciklama', cikti: 'bayrak', kurallar: [{ eger: { alan: 'aciklama', op: 'regex', deger: 'elden|borç' }, ise: 'incele' }, { eger: { alan: 'aciklama', op: 'regex', deger: 'nakit' }, ise: 'nakit' }], degilse: '' }] },
  { ad: 'Açıklamadan alan çıkarma', aciklama: 'Serbest metinden yapılandırılmış alanlar', adimlar: [
    { tur: 'cikar', girdi: 'aciklama', cikti: 'bilgi', talimat: 'Banka işlem açıklamasından alanları çıkar.', sema: { type: 'object', properties: { islem_turu: { type: 'string', 'enum': ['maaş', 'kira', 'fatura', 'nakit', 'kredi', 'transfer'] }, donem: { type: 'string', description: 'Ay ya da dönem' }, belge_no: { type: 'string', description: 'Varsa fatura/belge numarası' } }, required: ['islem_turu', 'donem', 'belge_no'] },
      ornekler: [{ metin: 'KİRA ÖDEMESİ NİSAN DAİRE 7', cikti: { islem_turu: 'kira', donem: 'Nisan', belge_no: '' } }, { metin: 'GELEN EFT FATURA 2041 TAHSİLAT', cikti: { islem_turu: 'transfer', donem: '', belge_no: '2041' } }, { metin: 'SU FATURASI 2025/01', cikti: { islem_turu: 'fatura', donem: '2025/01', belge_no: '' } }] }] },
  { ad: 'Karşı taraf eşleme', aciklama: 'Unvanı ana listedeki en benzer kayıtla eşler', adimlar: [
    { tur: 'esle', kip: 'ad', girdi: 'karsi_taraf', cikti: 'eslesme', adaylar: ['Örnek İnşaat Ltd. Şti.', 'Örnek Tekstil A.Ş.', 'Enerji Dağıtım A.Ş.', 'Gaz Dağıtım A.Ş.', 'Vergi Dairesi'], k: 1, esik: 0.88 }] },
  { ad: 'Birime yönlendirme', aciklama: 'Kaydı incelemesi gereken birime atar', adimlar: [
    { tur: 'yonlendir', girdi: 'aciklama', cikti: 'birim', rotalar: [{ ad: 'Krediler', aciklama: 'kredi taksit, kredi ödemesi, teminat', ornekler: ['KREDİ TAKSİT ÖDEMESİ 5/36'] }, { ad: 'Nakit yönetimi', aciklama: 'ATM, nakit çekim, kasa', ornekler: ['ATM NAKİT ÇEKİM'] }, { ad: 'Ödemeler', aciklama: 'EFT, havale, fatura, maaş, kira ödemesi', ornekler: ['ELEKTRİK FATURASI', 'GİDEN EFT MAL BEDELİ'] }] }] },
  { ad: 'Belge görselinden alan çıkarma', aciklama: 'Önce OCR, sonra alan çıkarma (görsel satırlarıyla)', adimlar: [
    { tur: 'oku', girdi: 'gorsel', cikti: 'metin' },
    { tur: 'cikar', girdi: 'metin', cikti: 'belge', talimat: 'Dekont metninden alanları çıkar.', sema: { type: 'object', properties: { tarih: { type: 'string', description: 'İşlem tarihi' }, tutar: { type: 'number' }, gonderen: { type: 'string' }, alici: { type: 'string' } }, required: ['tarih', 'tutar', 'gonderen', 'alici'] } }] }
];
var kimlikSay = 0;

function hatSekmesi(ctx, devral) {
  var veri = { basliklar: [], satirlar: [], ayirici: '' }, tanim = { ad: L('Yeni hat'), adimlar: [] };
  var sonuc = null, tablo = null, calisan = null, jsonAcik = false;
  /* column names given to image rows */
  var SUT_GORSEL = DIL === 'tr' ? 'gorsel' : 'image', SUT_DOSYA = DIL === 'tr' ? 'dosya' : 'file';

  /* --- 1. data --- */
  var veriRozet = h('span', { 'class': 'rozet', text: L('veri yok') });
  var yapistirAlan = h('textarea', { 'class': 'girdi es', rows: 5, spellcheck: 'false', 'aria-label': L('Veri yapıştırma alanı'), placeholder: L('Excel ya da CSV satırlarını buraya yapıştırın (Ctrl+V). İlk satır başlık olabilir; sekme, noktalı virgül ve virgül ayırıcıları kendiliğinden tanınır.') });
  var ayiriciSec = secim([['oto', L('Ayırıcı: otomatik')], ['\t', L('Sekme')], [';', L('Noktalı virgül ( ; )')], [',', L('Virgül ( , )')], ['|', L('Dikey çizgi ( | )')]], 'oto', veriAyristir, { 'class': 'dar', 'aria-label': L('Ayırıcı') });
  var baslikSec = secim([['oto', L('Başlık satırı: otomatik')], ['evet', L('İlk satır başlık')], ['hayir', L('Başlık yok')]], 'oto', veriAyristir, { 'class': 'dar', 'aria-label': L('Başlık satırı') });
  var onizleme = h('div');
  var zamanlayici = null;
  /* Large data (≥ BUYUK_VERI characters): the text is NOT kept in the box. A textarea holding megabytes of text is laid out again on every
     progress update (a 100,000-row run was ~100 times slower). The raw text stays in memory; the box shows only the first rows. */
  var BUYUK_VERI = 200000, hamMetin = null, ayristirmaNo = 0;
  var buyukNot = h('div', { 'class': 'bilgi-kutu kucuk', hidden: true });
  function buyukKoy(metin) {
    hamMetin = metin;
    var i = 0, k = 0; while (k < 20 && i >= 0) { i = metin.indexOf('\n', i + 1); k++; }
    yapistirAlan.value = (i > 0 ? metin.slice(0, Math.min(i, 8000)) : metin.slice(0, 8000)) + '\n…';
    yapistirAlan.readOnly = true; buyukNot.hidden = false;
    buyukNot.textContent = L('Büyük veri ({0}): kutuda yalnız ilk satırlar gösteriliyor, verinin tamamı bellekte. Değiştirmek için yeniden yapıştırın ya da "Temizle"ye basın.', bayt(metin.length));
  }
  function buyukBirak() { hamMetin = null; yapistirAlan.readOnly = false; buyukNot.hidden = true; }
  function metinKoy(metin) { if (metin.length >= BUYUK_VERI) buyukKoy(metin); else { buyukBirak(); yapistirAlan.value = metin; } veriAyristir(); }
  yapistirAlan.addEventListener('paste', function (e) {
    var t = ''; try { t = e.clipboardData.getData('text/plain') || ''; } catch (x) { }
    if (t.length < BUYUK_VERI && hamMetin == null) return;               /* small paste: the browser's normal behaviour */
    e.preventDefault(); if (t) metinKoy(t);
  });
  yapistirAlan.addEventListener('input', function () {
    if (hamMetin != null) return;
    if (yapistirAlan.value.length >= BUYUK_VERI) { metinKoy(yapistirAlan.value); return; }
    clearTimeout(zamanlayici); zamanlayici = setTimeout(veriAyristir, 150);
  });
  function veriAyristir() {
    clearTimeout(zamanlayici);
    var b = baslikSec.value, metin = hamMetin != null ? hamMetin : yapistirAlan.value, ay = { ayirici: ayiriciSec.value, baslik: b === 'oto' ? 'oto' : b === 'evet' }, no = ++ayristirmaNo;
    if (metin.length < BUYUK_VERI) { var r = tabloAyristir(metin, ay); veriKoy(r.basliklar, r.satirlar, r.ayirici); return; }
    veriRozet.textContent = L('ayrıştırılıyor…'); veriRozet.className = 'rozet';
    ay.iptal = function () { return no !== ayristirmaNo; };
    tabloAyristirParcali(metin, ay, function (o) { if (no === ayristirmaNo) veriRozet.textContent = L('ayrıştırılıyor… %{0}', Math.round(o * 100)); }).then(function (r2) {
      if (r2 && no === ayristirmaNo) veriKoy(r2.basliklar, r2.satirlar, r2.ayirici);
    }, function (e) { if (no === ayristirmaNo) { veriRozet.textContent = L('veri okunamadı'); ctx.bildir(L('Veri ayrıştırılamadı: {0}', hataMetni(e)), 'kotu'); } });
  }
  function veriKoy(basliklar, satirlar, ayirici) {
    veri = { basliklar: basliklar, satirlar: satirlar, ayirici: ayirici };
    veriRozet.textContent = satirlar.length ? (ayirici != null ? L('{0} satır · {1} sütun · ayırıcı: {2}', sayi(satirlar.length), basliklar.length, L(AYIRICI_ADI[ayirici] || ayirici)) : L('{0} satır · {1} sütun', sayi(satirlar.length), basliklar.length)) : L('veri yok');
    veriRozet.className = 'rozet' + (satirlar.length ? ' iyi' : '');
    temizle(onizleme);
    if (satirlar.length) {
      var t = h('table', { 'class': 'tablo' }, h('thead', null, h('tr', null, basliklar.map(function (k) { return h('th', { text: k, scope: 'col' }); }))),
        h('tbody', null, satirlar.slice(0, 5).map(function (r) { return h('tr', null, basliklar.map(function (k) { return h('td', { text: hucreMetni(r[k]) }); })); })));
      onizleme.appendChild(h('div', { 'class': 'alan' }, h('div', { 'class': 'tablo-sar' }, t),
        satirlar.length > 5 ? h('span', { 'class': 'kucuk soluk', text: L('İlk 5 satır gösteriliyor; toplam {0} satır.', sayi(satirlar.length)) }) : null));
    }
    adimlarCiz();
  }
  var veriKart = h('section', { 'class': 'kart', 'aria-label': L('Veri') },
    h('div', { 'class': 'kart-bas' }, h('span', { 'class': 'asama-no', text: '1' }), h('h2', { text: L('Veri') }), veriRozet, h('span', { 'class': 'bosluk' }),
      dugme(L('Örnek veri'), { onclick: function () { metinKoy(ornekVeri()); } }),
      dugme(L('Dosyadan…'), { title: L('CSV ya da metin dosyası seç'), onclick: function () { dosyaSec('.csv,.tsv,.txt,text/csv,text/plain').then(function (d) { if (d[0]) return dosyaMetin(d[0]).then(function (t) { metinKoy(t); }); }); } }, 'yukle'),
      dugme(L('Görselleri satır yap…'), { title: L('Seçilen her görsel bir satır olur (OCR adımı için)'), onclick: function () {
        dosyaSec('image/*', true).then(function (d) { d = d.filter(gorselMi); if (!d.length) return; buyukBirak(); ayristirmaNo++; yapistirAlan.value = ''; veriKoy([SUT_DOSYA, SUT_GORSEL], d.map(function (f) { var o = {}; o[SUT_DOSYA] = f.name; o[SUT_GORSEL] = f; return o; }), null); });
      } }, 'gorsel'),
      dugme(L('Temizle'), { onclick: function () { metinKoy(''); } }, 'cop')),
    h('div', { 'class': 'kart-govde' }, yapistirAlan, buyukNot, h('div', { 'class': 'sira' }, ayiriciSec, baslikSec), onizleme));

  /* --- 2. steps --- */
  var adInput = h('input', { 'class': 'girdi', type: 'text', 'aria-label': L('Hat adı'), value: tanim.ad, oninput: function () { tanim.ad = adInput.value; jsonYenile(); } });
  var kayitliSec = h('select', { 'class': 'girdi dar', 'aria-label': L('Kayıtlı hatlar'), onchange: function () {
    var ad = kayitliSec.value; if (!ad) return;
    depo.al('hatlar', ad).then(function (k) { if (k && k.tanim) { tanimKoy(k.tanim); ctx.bildir(L('"{0}" yüklendi', ad)); } });
  } });
  function kayitlilariYenile(secili) {
    return depo.hepsi('hatlar').then(function (l) {
      l = (l || []).sort(function (a, b) { return String(a.ad).localeCompare(String(b.ad), YEREL); });
      temizle(kayitliSec, h('option', { value: '', text: l.length ? L('Kayıtlı hatlar ({0})…', l.length) : L('Kayıtlı hat yok') }), l.map(function (k) { return h('option', { value: k.ad, text: k.ad }); }));
      kayitliSec.value = secili && l.some(function (k) { return k.ad === secili; }) ? secili : '';
    });
  }
  function temizTanim() {
    var t = JSON.parse(JSON.stringify(tanim));
    t.adimlar.forEach(function (a) { if (a.model) { delete a.etiketler; delete a.aciklamalar; } else delete a.model; });
    return t;
  }
  function tanimKoy(t) {
    if (!t || !Array.isArray(t.adimlar)) throw new Error(L('Hat tanımında "adimlar" dizisi yok.'));
    tanim = JSON.parse(JSON.stringify({ ad: t.ad || L('Adsız hat'), adimlar: t.adimlar }));
    adInput.value = tanim.ad; adimlarCiz();
  }
  var adimListe = h('div', { 'class': 'adimlar' });
  var jsonAlan = h('textarea', { 'class': 'girdi es', rows: 14, spellcheck: 'false', 'aria-label': L('Hat tanımı (JSON)') });
  var jsonHata = h('div', { 'class': 'hata-kutu', hidden: true });
  var jsonKutu = h('div', { 'class': 'alan', hidden: true }, h('span', null, L('Hat tanımı (JSON) — elle düzenleyip "Uygula"ya basabilirsiniz')), jsonAlan, jsonHata,
    h('div', { 'class': 'sira' },
      dugme(L('Uygula'), { 'class': 'birincil', onclick: function () {
        try { tanimKoy(JSON.parse(jsonAlan.value)); jsonHata.hidden = true; ctx.bildir(L('Tanım uygulandı')); }
        catch (e) { jsonHata.hidden = false; jsonHata.textContent = L('JSON okunamadı: {0}', hataMetni(e)); }
      } }, 'onay'),
      dugme(L('Kopyala'), { onclick: function () { ctx.kopyala(jsonAlan.value, L('Tanım kopyalandı')); } }, 'kopya')));
  function jsonYenile() { if (jsonAcik) { jsonAlan.value = JSON.stringify(temizTanim(), null, 2); jsonHata.hidden = true; } }
  var jsonDugme = dugme('JSON', { 'aria-expanded': 'false', title: L('Ham JSON görünümünü aç/kapat'), onclick: function () { jsonAcik = !jsonAcik; jsonKutu.hidden = !jsonAcik; jsonDugme.setAttribute('aria-expanded', String(jsonAcik)); jsonYenile(); } }, 'kod');

  function mevcutSutunlar(i) {
    var s = veri.basliklar.slice();
    tanim.adimlar.slice(0, i).forEach(function (a) { if (a.cikti && s.indexOf(a.cikti) < 0) s.push(a.cikti); });
    return s;
  }
  function metinGirdi(nesne, anahtar, degisti, oz) {
    oz = oz || {};
    /* oz.yer is a Turkish source string (translated here) unless oz.yerHam says it is user data. A placeholder that could be mistaken for a
       real value gets an "e.g." prefix; that is decided on the source text so that both languages prefix the same fields. */
    var yer = oz.yer;
    if (yer) { var onek = !/^(örn|Örn|\(|yalnız|yeni|sütun|modele)/.test(yer); if (!oz.yerHam) yer = L(yer); if (onek) yer = L('örn. {0}', yer); }
    var el = h(oz.uzun ? 'textarea' : 'input', { 'class': 'girdi' + (oz.es ? ' es' : ''), placeholder: yer || null, rows: oz.uzun ? (oz.satir || 3) : null, type: oz.uzun ? null : (oz.sayi ? 'number' : 'text'), step: oz.adim || null, min: oz.enaz == null ? null : oz.enaz, spellcheck: oz.es ? 'false' : null, list: oz.liste || null });
    el.value = nesne[anahtar] == null ? '' : nesne[anahtar];
    el.addEventListener('input', function () {
      if (oz.sayi) { var x = parseFloat(String(el.value).replace(',', '.')); if (isFinite(x)) nesne[anahtar] = x; else delete nesne[anahtar]; }
      else nesne[anahtar] = el.value;
      degisti();
    });
    return el;
  }
  /* a small table edited row by row (schema fields, routes, rules) */
  function altTablo(dizi, sutunlar, degisti, ekleMetni) {
    var kutu = h('div', { 'class': 'alt-tablo' });
    var kalip = sutunlar.map(function (s) { return s.en || '1fr'; }).join(' ') + ' 28px';
    function ciz() {
      temizle(kutu);
      if (dizi.length) kutu.appendChild(h('div', { 'class': 'alt-satir bas', style: { 'grid-template-columns': kalip } }, sutunlar.map(function (s) { return h('span', { text: s.baslik }); }), h('span')));
      dizi.forEach(function (oge, i) {
        kutu.appendChild(h('div', { 'class': 'alt-satir', style: { 'grid-template-columns': kalip } }, sutunlar.map(function (s) {
          if (s.secenekler) { var sel = secim(s.secenekler, oge[s.anahtar], function (v) { oge[s.anahtar] = v; degisti(); }, { 'aria-label': s.baslik }); return sel; }
          var g = metinGirdi(oge, s.anahtar, degisti, { yer: s.yer, yerHam: s.yerHam, es: s.es }); g.setAttribute('aria-label', s.baslik + ' ' + (i + 1)); return g;
        }), dugme('', { 'class': 'sade ufak kare', 'aria-label': L('Satırı sil'), title: L('Sil'), onclick: function () { dizi.splice(i, 1); degisti(); ciz(); } }, 'kapat')));
      });
      kutu.appendChild(h('div', null, dugme(ekleMetni, { 'class': 'ufak', onclick: function () {
        var y = {}; sutunlar.forEach(function (s) { y[s.anahtar] = s.varsayilan == null ? '' : s.varsayilan; }); dizi.push(y); degisti(); ciz();
        var g = kutu.querySelectorAll('.alt-satir:not(.bas)'); g = g[g.length - 1]; if (g) g.querySelector('input,select').focus();
      } }, 'arti')));
    }
    ciz(); return kutu;
  }
  var SEMA_TIP = [['metin', L('metin')], ['sayi', L('sayı')], ['tam', L('tam sayı')], ['mantik', L('evet/hayır')], ['secenek', L('seçenek')]];
  function semaAlanlari(sema) {
    var p = (sema && sema.properties) || {};
    return Object.keys(p).map(function (k) {
      var s = p[k] || {}, tip = s['enum'] ? 'secenek' : s.type === 'number' ? 'sayi' : s.type === 'integer' ? 'tam' : s.type === 'boolean' ? 'mantik' : 'metin';
      return { ad: k, tip: tip, secenekler: (s['enum'] || []).join(', '), aciklama: s.description || '' };
    });
  }
  function semaYap(alanlar) {
    var sema = { type: 'object', properties: {}, required: [] };
    alanlar.forEach(function (a) {
      var ad = String(a.ad || '').trim(); if (!ad) return;
      var s = a.tip === 'sayi' ? { type: 'number' } : a.tip === 'tam' ? { type: 'integer' } : a.tip === 'mantik' ? { type: 'boolean' } : { type: 'string' };
      if (a.tip === 'secenek') { var sec = String(a.secenekler || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); if (sec.length) s['enum'] = sec; }
      if (a.aciklama) s.description = a.aciklama;
      sema.properties[ad] = s; sema.required.push(ad);
    });
    return sema;
  }
  /* --- rule row ↔ kernel rule --- */
  var KURAL_OP = [['icerir', L('içerir')], ['icermez', L('içermez')], ['esit', L('eşittir')], ['baslar', L('ile başlar')], ['buyuk', L('büyüktür ( > )')], ['buyukEsit', L('en az ( ≥ )')], ['kucuk', L('küçüktür ( < )')], ['kucukEsit', L('en çok ( ≤ )')],
    ['arasinda', L('arasında (alt - üst)')], ['mArasinda', L('arasında, eksi/artı ayırmadan')], ['mBuyukEsit', L('en az, eksi/artı ayırmadan')], ['bos', L('boş')], ['dolu', L('dolu')], ['regex', L('düzenli ifade (gelişmiş)')]];
  var ARALIK_RE = DIL === 'tr' ? /^\s*(-?[\d.,]+)\s*(?:[-–—]|\.\.|ile|ve)\s*(-?[\d.,]+)\s*(?:TL|₺)?\s*$/i : /^\s*(-?[\d.,]+)\s*(?:[-–—]|\.\.|ile|ve|to|and)\s*(-?[\d.,]+)\s*(?:TL|₺)?\s*$/i;
  function aralikCoz(t) { var m = ARALIK_RE.exec(String(t == null ? '' : t)); return m ? [m[1], m[2]] : null; }
  function satirdanKural(r, girdi) {
    var e = { alan: r.alan || girdi, op: r.op || 'icerir' }, d = String(r.desen == null ? '' : r.desen).trim();
    if (e.op === 'mArasinda' || e.op === 'mBuyukEsit') { e.fn = 'mutlak'; e.op = e.op === 'mArasinda' ? 'arasinda' : 'buyukEsit'; }
    if (e.op === 'arasinda') e.deger = aralikCoz(d) || [d, d];
    else if (e.op !== 'bos' && e.op !== 'dolu') e.deger = d;
    return { eger: e, ise: r.deger };
  }
  function kuraldanSatir(k, girdi) {
    var e = k && k.eger;
    if (!e || Array.isArray(e) || typeof e !== 'object' || (k.ise != null && typeof k.ise === 'object')) return null;
    var izinli = { alan: 1, op: 1, deger: 1, fn: 1 }; if (Object.keys(e).some(function (x) { return !izinli[x]; })) return null;
    var op = e.op || 'esit', desen;
    if (e.fn != null) { if (e.fn !== 'mutlak' || (op !== 'arasinda' && op !== 'buyukEsit')) return null; }
    if (!KURAL_OP.some(function (o) { return o[0] === op; })) return null;
    if (op === 'arasinda') { if (!Array.isArray(e.deger) || e.deger.length !== 2) return null; desen = e.deger[0] + ' - ' + e.deger[1]; }
    else if (op === 'bos' || op === 'dolu') desen = '';
    else if (typeof e.deger === 'string' || typeof e.deger === 'number') desen = String(e.deger);
    else return null;
    if (e.fn === 'mutlak') op = op === 'arasinda' ? 'mArasinda' : 'mBuyukEsit';
    return { alan: e.alan == null || e.alan === girdi ? '' : String(e.alan), op: op, desen: desen, deger: k.ise == null ? '' : String(k.ise) };
  }
  /* --- field-extraction examples: "field: value; field: value" (or JSON) ↔ object --- */
  function ornekCiktiYaz(o) { if (o == null) return ''; if (typeof o !== 'object') return String(o); return Object.keys(o).map(function (k) { return k + ': ' + (o[k] == null ? '' : (typeof o[k] === 'object' ? JSON.stringify(o[k]) : o[k])); }).join('; '); }
  function ornekCiktiCoz(t, sema) {
    t = String(t == null ? '' : t).trim(); if (!t) return null;
    var p = (sema && sema.properties) || {}, o = {};
    if (t[0] === '{') { try { return JSON.parse(t); } catch (e) { return null; } }
    Object.keys(p).forEach(function (k) { o[k] = p[k].type === 'string' ? '' : null; });
    t.split(/;|\n/).forEach(function (c) {
      var i = c.indexOf(':'); if (i < 0) return;
      var k = c.slice(0, i).trim(), v = c.slice(i + 1).trim(), tip = p[k] && p[k].type; if (!k) return;
      if (tip === 'number' || tip === 'integer') { var n = trSayi(v); o[k] = isNaN(n) ? null : n; }
      else if (tip === 'boolean') o[k] = (DIL === 'tr' ? /^(evet|true|var|1)$/i : /^(evet|yes|true|var|1)$/i).test(v);
      else o[k] = v;
    });
    return o;
  }
  function adimFormu(a, i, degisti) {
    var lid = 'yz-sutun-' + (++kimlikSay), sutunlar = mevcutSutunlar(i), c = [];
    c.push(h('datalist', { id: lid }, sutunlar.map(function (s) { return h('option', { value: s }); })));
    var kuralSatir = null;
    if (a.tur === 'kural') {
      /* kernel format: kurallar:[{eger:{alan, op, deger, fn?}, ise}], degilse. The form edits single-condition rules: text (contains, equals…),
         number (greater, less, between; the kernel parses the Turkish "9.000" / "9.000,50" notation) and regular expression. Others via the JSON view. */
      kuralSatir = (a.kurallar || []).map(function (k) { return kuraldanSatir(k, a.girdi); });
      if (kuralSatir.some(function (x) { return !x; })) kuralSatir = null;
      var ham = degisti;
      degisti = function () { if (kuralSatir) a.kurallar = kuralSatir.filter(function (r) { return String(r.desen == null ? '' : r.desen).trim() || r.op === 'bos' || r.op === 'dolu'; }).map(function (r) { return satirdanKural(r, a.girdi); }); ham(); };
    }
    if (a.tur !== 'sohbet' && a.tur !== 'js') c.push(alan(L('Girdi alanı'), metinGirdi(a, 'girdi', degisti, { liste: lid, yer: sutunlar[0] || N('sütun adı'), yerHam: !!sutunlar[0] }), null, ''));
    c.push(alan(L('Çıktı alanı'), metinGirdi(a, 'cikti', degisti, { yer: N('yeni sütun adı') }), null, ''));
    if (a.tur === 'siniflandir') {
      var modelSec = h('select', { 'class': 'girdi' }, h('option', { value: '', text: L('Yok — aşağıdaki etiketlerle (sıfır-atış)') }));
      if (a.model) { modelSec.appendChild(h('option', { value: a.model, text: a.model })); modelSec.value = a.model; }
      Promise.resolve().then(function () { return ctx.yz().modeller(); }).then(function (l) {
        (l || []).forEach(function (m) { var ad = typeof m === 'string' ? m : m.ad; if (ad && ad !== a.model && ad.indexOf('__') !== 0) modelSec.appendChild(h('option', { value: ad, text: ad })); });
      }, function () { });
      var etiketAlan = h('textarea', { 'class': 'girdi', rows: 5, 'data-etiketler': '', placeholder: L('Örnek (kendi etiketlerinizi yazın):\nmaaş\nkira | kira ödemesi, kira stopajı | KİRA ÖDEMESİ MART; DAİRE KİRASI\nfatura | elektrik, su, doğalgaz') });
      etiketAlan.value = (a.etiketler || []).map(function (e) {
        var ac = a.aciklamalar && !Array.isArray(a.aciklamalar) && a.aciklamalar[e], orn = a.ornekler && !Array.isArray(a.ornekler) && a.ornekler[e];
        orn = orn ? [].concat(orn).join('; ') : '';
        return e + (ac || orn ? ' | ' + (ac ? [].concat(ac).join(', ') : '') : '') + (orn ? ' | ' + orn : '');
      }).join('\n');
      etiketAlan.addEventListener('input', function () {
        a.etiketler = []; a.aciklamalar = {}; a.ornekler = {};
        etiketAlan.value.split('\n').forEach(function (s) {
          var p = s.split('|'), e = p[0].trim(); if (!e) return; a.etiketler.push(e);
          var ac = (p[1] || '').trim(); if (ac) a.aciklamalar[e] = ac;
          var orn = p.slice(2).join('|').split(';').map(function (x) { return x.trim(); }).filter(Boolean); if (orn.length) a.ornekler[e] = orn;
        });
        if (!Object.keys(a.aciklamalar).length) delete a.aciklamalar;
        if (!Object.keys(a.ornekler).length) delete a.ornekler;
        degisti();
      });
      var etiketKutu = alan(L('Etiketler — satır başına bir etiket. Biçim: etiket | açıklama | örnek ifade 1; örnek ifade 2  (açıklama ve örnekler isteğe bağlıdır ama doğruluğu belirgin artırır)'), etiketAlan, null, 'g4');
      modelSec.addEventListener('change', function () { if (modelSec.value) a.model = modelSec.value; else delete a.model; etiketKutu.hidden = !!a.model; degisti(); });
      etiketKutu.hidden = !!a.model;
      c.push(alan(L('Öğretilmiş model'), modelSec, null, 'g2'), etiketKutu,
        h('div', { 'class': 'g4' }, onayKutusu(L('Birden çok etiket verilebilsin'), a.cokEtiket, function (v) { if (v) a.cokEtiket = true; else delete a.cokEtiket; degisti(); })));
    } else if (a.tur === 'cikar') {
      var alanlar = semaAlanlari(a.sema);
      c.push(alan(L('Talimat (isteğe bağlı)'), metinGirdi(a, 'talimat', degisti, { yer: N('Örn. Dekont metninden alanları çıkar.') }), null, 'g2'));
      c.push(h('div', { 'class': 'alan g4' }, h('span', { text: L('Çıkarılacak alanlar') }), altTablo(alanlar, [
        { anahtar: 'ad', baslik: L('Alan adı'), yer: N('tutar'), en: '1fr' }, { anahtar: 'tip', baslik: L('Tür'), secenekler: SEMA_TIP, varsayilan: 'metin', en: '120px' },
        { anahtar: 'secenekler', baslik: L('Seçenekler (virgülle)'), yer: N('yalnız "seçenek" türünde'), en: '1.2fr' }, { anahtar: 'aciklama', baslik: L('Açıklama'), yer: N('modele ipucu'), en: '1.4fr' }
      ], function () { a.sema = semaYap(alanlar); degisti(); }, L('Alan ekle'))));
      var ornSatir = (a.ornekler || []).map(function (o) { return { metin: o.metin != null ? o.metin : (o.girdi || ''), cikti: ornekCiktiYaz(o.cikti !== undefined ? o.cikti : o.sonuc) }; });
      var ornIpucu = Object.keys((a.sema && a.sema.properties) || {}).map(function (k) { return k + ': …'; }).join('; ') || L('alan: değer; alan: değer');
      c.push(h('div', { 'class': 'alan g4', 'data-ornekler': 'cikar' }, h('span', { text: L('Örnekler — birkaç gerçek satır ve onlardan çıkması gereken değerler (10–20 örnek önerilir; model kalıbı örneklerden öğrenir)') }), altTablo(ornSatir, [
        { anahtar: 'metin', baslik: L('Örnek metin'), yer: N('KİRA ÖDEMESİ NİSAN DAİRE 7'), en: '1.3fr' }, { anahtar: 'cikti', baslik: L('Beklenen değerler (alan: değer; alan: değer)'), yer: ornIpucu, yerHam: true, en: '1.7fr' }
      ], function () {
        a.ornekler = ornSatir.filter(function (r) { return String(r.metin || '').trim() && String(r.cikti || '').trim(); }).map(function (r) { return { metin: r.metin, cikti: ornekCiktiCoz(r.cikti, a.sema) }; }).filter(function (o) { return o.cikti; });
        if (!a.ornekler.length) delete a.ornekler;
        degisti();
      }, L('Örnek ekle'))));
    } else if (a.tur === 'esle') {
      var adayAlan = h('textarea', { 'class': 'girdi', rows: 4, placeholder: L('Her satıra bir aday yazın (örn. ana listedeki unvanlar)') });
      adayAlan.value = (a.adaylar || []).join('\n');
      adayAlan.addEventListener('input', function () { a.adaylar = adayAlan.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean); degisti(); });
      var kip0 = a.kip || (a.karma ? 'ad' : 'anlam');
      var KIP_NOT = { ad: L('Skor yazım benzerliğidir (0–1). Önerilen eşik 0,88: 0,955 ve üstü “kesin”, 0,93 “güçlü”, 0,88 “olası”; altı eşleşme sayılmaz. Karar ayrı sütuna yazılır.'),
        icinde: L('Aday adın sözcükleri metnin içinde aranır (örn. işlem açıklamasında geçen firma). Skor = adın bulunan kısmı (0–1); önerilen eşik 0,85. Hiçbir sözcüğü geçmeyen aday eşleşmez.'),
        anlam: L('Anlam benzerliği skoru ayırt edici DEĞİLDİR: ilgisiz metinler de 0,80–0,85 alır. Ad, unvan ya da açıklama içinde ad aramak için diğer iki türü kullanın; bu türde eşik olarak en az 0,90 deneyin.') };
      var kipNot = h('div', { 'class': 'bilgi-kutu kucuk g4', 'data-esle-not': '', text: KIP_NOT[kip0] });
      c.push(alan(L('Eşleme türü'), secim([['ad', L('Ad / unvan (yazım benzerliği)')], ['icinde', L('Metnin içinde geçen adı ara')], ['anlam', L('Anlamca benzer metin (gömme)')]], kip0, function (v) {
        a.kip = v; delete a.karma; kipNot.textContent = KIP_NOT[v];
        if (v === 'ad' && (a.esik == null || a.esik === 0.85 || a.esik === 0.9)) a.esik = 0.88; else if (v === 'icinde' && (a.esik == null || a.esik === 0.88 || a.esik === 0.9)) a.esik = 0.85; else if (v === 'anlam' && (a.esik === 0.88 || a.esik === 0.85)) a.esik = 0.9;
        esikGirdi.value = a.esik == null ? '' : a.esik; degisti();
      }, { 'aria-label': L('Eşleme türü'), 'data-esle-kip': '' }), null, 'g2'));
      var esikGirdi = metinGirdi(a, 'esik', degisti, { sayi: true, adim: 0.01, enaz: 0 });
      c.push(alan(L('En çok kaç eşleşme'), metinGirdi(a, 'k', degisti, { sayi: true, enaz: 1, adim: 1 })), alan(L('Eşik (0–1, boş = yok)'), esikGirdi),
        kipNot, alan(L('Adaylar'), adayAlan, null, 'g4'));
    } else if (a.tur === 'yonlendir') {
      a.rotalar = a.rotalar || [];
      var rotaSatir = a.rotalar.map(function (r) { return { ad: r.ad || '', aciklama: r.aciklama || '', ornek: (r.ornekler || []).join('; '), _oz: r }; });
      c.push(h('div', { 'class': 'alan g4' }, h('span', { text: L('Rotalar — tarif ve birkaç örnek ifade doğruluğu belirgin artırır') }), altTablo(rotaSatir, [{ anahtar: 'ad', baslik: L('Rota adı'), yer: N('Krediler'), en: '1fr' }, { anahtar: 'aciklama', baslik: L('Tarif (hangi kayıtlar buraya gider)'), yer: N('kredi taksit, teminat…'), en: '1.8fr' }, { anahtar: 'ornek', baslik: L('Örnek ifadeler ( ; ile ayırın)'), yer: N('KREDİ TAKSİT ÖDEMESİ; TEMİNAT MEKTUBU'), en: '1.8fr' }], function () {
        a.rotalar = rotaSatir.map(function (r) {
          var o = Object.assign({}, r._oz || {}, { ad: r.ad, aciklama: r.aciklama }), orn = String(r.ornek || '').split(';').map(function (x) { return x.trim(); }).filter(Boolean);
          if (orn.length) o.ornekler = orn; else delete o.ornekler;
          return o;
        });
        degisti();
      }, L('Rota ekle'))));
    } else if (a.tur === 'kural') {
      var degilseGirdi = h('input', { 'class': 'girdi', type: 'text', placeholder: L('(boş)') });
      degilseGirdi.value = a.degilse == null ? '' : (typeof a.degilse === 'object' ? JSON.stringify(a.degilse) : a.degilse);
      degilseGirdi.addEventListener('input', function () { if (degilseGirdi.value === '') delete a.degilse; else a.degilse = degilseGirdi.value; degisti(); });
      c.push(alan(L('Hiçbiri uymazsa'), degilseGirdi, null, 'g2'));
      if (kuralSatir) c.push(h('div', { 'class': 'alan g4' }, h('span', { text: L('Kurallar (yukarıdan aşağı, ilk uyan geçerli; büyük/küçük harf ayrımı yok). Sayı koşullarında Türkçe yazım geçerlidir: 9.000 · 9.500,50 · aralık için "9.000 - 10.000".') }), altTablo(kuralSatir, [
        { anahtar: 'alan', baslik: L('Sütun'), secenekler: [['', L('(girdi alanı)')]].concat(sutunlar.concat(kuralSatir.map(function (r) { return r.alan; })).filter(function (x, j, l) { return x && l.indexOf(x) === j; }).map(function (x) { return [x, x]; })), varsayilan: '', en: '0.9fr' },
        { anahtar: 'op', baslik: L('Koşul'), secenekler: KURAL_OP, varsayilan: 'icerir', en: '1.2fr' },
        { anahtar: 'desen', baslik: L('Değer (sayıda: 9.000 ya da 9.000 - 10.000)'), yer: N('nakit'), en: '1.4fr' },
        { anahtar: 'deger', baslik: L('Yazılacak değer'), yer: N('incele'), en: '1fr' }], degisti, L('Kural ekle'))));
      else c.push(h('div', { 'class': 'uyari-kutu g4', text: L('Bu adımda formun gösteremediği gelişmiş koşullar var ({0} kural). Düzenlemek için JSON görünümünü kullanın.', (a.kurallar || []).length) }));
    } else if (a.tur === 'oku') {
      c.push(alan(L('Dil'), secim([['', L('Varsayılan')], ['tur', L('Türkçe')], ['eng', L('İngilizce')], ['tur+eng', L('Türkçe + İngilizce')]], a.dil || '', function (v) { if (v) a.dil = v; else delete a.dil; degisti(); }), null, 'g2'));
    } else if (a.tur === 'gor') {
      c.push(alan(L('Soru'), metinGirdi(a, 'soru', degisti, { yer: N('Bu belgede imza var mı?') }), null, 'g4'));
    } else if (a.tur === 'sohbet') {
      c.push(alan(L('En çok token'), metinGirdi(a, 'azamiToken', degisti, { sayi: true, enaz: 1, adim: 16 })), alan(L('Sıcaklık'), metinGirdi(a, 'sicaklik', degisti, { sayi: true, enaz: 0, adim: 0.1 })),
        alan(L('Sistem istemi (isteğe bağlı)'), metinGirdi(a, 'sistem', degisti, { uzun: true, satir: 2 }), null, 'g4'),
        alan(L('İstem — {sütun_adı} yazdığınız yere o satırın değeri konur'), metinGirdi(a, 'istem', degisti, { uzun: true, satir: 3, yer: N('Şu işlem açıklamasını tek cümleyle özetle: {aciklama}') }), null, 'g4'));
    } else if (a.tur === 'js') {
      c.push(alan(L('İfade — sütun adlarını doğrudan, tüm satırı "satir" ile kullanabilirsiniz (ör. satir["tutar"])'), metinGirdi(a, a.kod != null ? 'kod' : 'ifade', degisti, { uzun: true, satir: 2, es: true, yer: N('String(aciklama).length') }), null, 'g4'));
    } else {
      c.push(h('div', { 'class': 'uyari-kutu g4', text: L('Bu adım türü için form yok; JSON görünümünden düzenleyin.') }));
    }
    return c;
  }
  function turAdi(tur) { var t = ADIM_TURLERI.filter(function (x) { return x.tur === tur; })[0]; return t ? L(t.ad) : tur; }
  function adimlarCiz() {
    temizle(adimListe);
    tanim.adimlar.forEach(function (a, i) {
      var akis = h('span', { 'class': 'akis' });
      function akisYaz() { akis.textContent = (a.tur === 'sohbet' || a.tur === 'js' ? '' : (a.girdi || '?') + ' ') + '→ ' + (a.cikti || '?'); }
      function degisti() { akisYaz(); jsonYenile(); }
      function tasi(yon) { var j = i + yon; if (j < 0 || j >= tanim.adimlar.length) return; tanim.adimlar.splice(i, 1); tanim.adimlar.splice(j, 0, a); adimlarCiz(); var d = adimListe.children[j]; if (d) d.querySelector(yon < 0 ? '[data-yon="yukari"]' : '[data-yon="asagi"]').focus(); }
      akisYaz();
      adimListe.appendChild(h('div', { 'class': 'adim', 'data-adim': String(i), role: 'group', 'aria-label': L('{0}. adım: {1}', i + 1, turAdi(a.tur)) },
        h('div', { 'class': 'adim-bas' }, h('span', { 'class': 'rozet vurgu', text: String(i + 1) }), h('h3', { text: turAdi(a.tur) }), akis, h('span', { 'class': 'bosluk' }),
          dugme('', { 'class': 'sade ufak kare', 'data-yon': 'yukari', disabled: i === 0, 'aria-label': L('Adımı yukarı taşı'), title: L('Yukarı taşı'), onclick: function () { tasi(-1); } }, 'yukari'),
          dugme('', { 'class': 'sade ufak kare', 'data-yon': 'asagi', disabled: i === tanim.adimlar.length - 1, 'aria-label': L('Adımı aşağı taşı'), title: L('Aşağı taşı'), onclick: function () { tasi(1); } }, 'asagi'),
          dugme('', { 'class': 'sade ufak kare tehlike', 'aria-label': L('Adımı sil'), title: L('Adımı sil'), onclick: function () { tanim.adimlar.splice(i, 1); adimlarCiz(); } }, 'cop')),
        h('div', { 'class': 'adim-govde' }, adimFormu(a, i, degisti))));
    });
    if (!tanim.adimlar.length) adimListe.appendChild(h('div', { 'class': 'bilgi-kutu', text: L('Henüz adım yok. Aşağıdan bir adım türü seçin ya da "Hazır hatlar"dan birini açın.') }));
    jsonYenile();
  }
  function adimEkle(t) {
    var a = Object.assign({ tur: t.tur, girdi: '' }, JSON.parse(JSON.stringify(t.varsayilan)));
    if (DIL !== 'tr' && CIKTI_EN[a.cikti]) a.cikti = CIKTI_EN[a.cikti];
    var s = mevcutSutunlar(tanim.adimlar.length);
    var onceki = tanim.adimlar[tanim.adimlar.length - 1], metinGibi = veri.basliklar.filter(function (b) { return (DIL === 'tr' ? /a[cç][ıi]klama|metin|text|not/i : /a[cç][ıi]klama|metin|text|not|description/i).test(b); })[0];
    if (t.tur === 'oku' || t.tur === 'gor') a.girdi = s.indexOf(SUT_GORSEL) >= 0 ? SUT_GORSEL : (s[0] || '');
    else if (onceki && /^(oku|gor|sohbet)$/.test(onceki.tur) && onceki.cikti) a.girdi = onceki.cikti;   /* the output of a text-producing step is chained */
    else if (onceki && onceki.girdi) a.girdi = onceki.girdi;                                                /* otherwise carry on with the same column */
    else a.girdi = metinGibi || veri.basliklar.filter(function (x) { return x !== SUT_GORSEL && x !== SUT_DOSYA; })[0] || s[0] || '';
    if (t.tur === 'sohbet') { a.istem = L('Şu metni tek cümleyle özetle: {0}', '{' + (a.girdi || L('metin')) + '}'); delete a.girdi; }
    if (t.tur === 'js') { a.ifade = 'String(satir[' + JSON.stringify(a.girdi || L('metin')) + '] || "").trim()'; delete a.girdi; }
    var taban = a.cikti, k = 2; while (s.indexOf(a.cikti) >= 0) a.cikti = taban + (k++);
    tanim.adimlar.push(a); adimlarCiz();
    var son = adimListe.lastElementChild; if (son) { var g = son.querySelector('.adim-govde input'); if (g) g.focus(); }
  }
  var adimKart = h('section', { 'class': 'kart', 'aria-label': L('Adımlar') },
    h('div', { 'class': 'kart-bas' }, h('span', { 'class': 'asama-no', text: '2' }), h('h2', { text: L('Adımlar') }), h('span', { 'class': 'bosluk' }),
      menu(L('Hazır hatlar'), null, hazirHatlar().map(function (hz) { return { ad: hz.ad, aciklama: hz.aciklama, yap: function () { tanimKoy(hz); if (!veri.satirlar.length && hamMetin == null && hz.adimlar[0].tur !== 'oku') { metinKoy(ornekVeri()); } ctx.bildir(L('"{0}" açıldı', hz.ad)); } }; })),
      kayitliSec,
      dugme(L('Kaydet'), { title: L('Bu tarayıcıya kaydet (IndexedDB)'), onclick: function () {
        var ad = (tanim.ad || '').trim(); if (!ad) { ctx.bildir(L('Önce hatta bir ad verin'), 'kotu'); adInput.focus(); return; }
        depo.koy('hatlar', { ad: ad, tanim: temizTanim(), tarih: new Date().toISOString() }).then(function () { return kayitlilariYenile(ad); }).then(function () { ctx.bildir(L('"{0}" kaydedildi', ad)); });
      } }, 'onay'),
      menu(L('Diğer'), null, [
        { ad: L('JSON dosyası olarak indir'), yap: function () { indir(L('hat') + '_' + dosyaAdi(tanim.ad) + '.json', JSON.stringify(temizTanim(), null, 2), 'application/json'); } },
        { ad: L('JSON dosyasından yükle…'), yap: function () { dosyaSec('.json,application/json').then(function (d) { if (!d[0]) return; return dosyaMetin(d[0]).then(function (t) { tanimKoy(JSON.parse(t)); ctx.bildir(L('Hat dosyadan yüklendi')); }); }).catch(function (e) { ctx.bildir(L('Dosya okunamadı: {0}', hataMetni(e)), 'kotu'); }); } },
        { ad: L('Kayıtlı hattı sil'), aciklama: L('Listede seçili olanı ya da bu adı taşıyanı'), yap: function () { var ad = kayitliSec.value || tanim.ad; depo.sil('hatlar', ad).then(function () { return kayitlilariYenile(); }).then(function () { ctx.bildir(L('"{0}" silindi', ad)); }); } },
        { ad: L('Yeni (boş) hat'), yap: function () { tanimKoy({ ad: L('Yeni hat'), adimlar: [] }); } }
      ]),
      jsonDugme),
    h('div', { 'class': 'kart-govde' },
      alan(L('Hat adı'), adInput), adimListe,
      h('div', { 'class': 'alan' }, h('span', { text: L('Adım ekle') }), h('div', { 'class': 'tur-secici' }, ADIM_TURLERI.map(function (t) {
        return h('button', { type: 'button', 'data-tur': t.tur, onclick: function () { adimEkle(t); } }, h('b', { text: L(t.ad) }), h('small', { text: L(t.aciklama) }));
      }))),
      jsonKutu));

  /* --- 3. run + results --- */
  var calistirDugme = dugme(L('Çalıştır'), { 'class': 'birincil', onclick: calistir }, 'oynat');
  var iptalDugme = dugme(L('İptal'), { 'class': 'dur', hidden: true, onclick: function () { if (calisan) calisan.abort(); } }, 'dur');
  var sinirGirdi = h('input', { 'class': 'girdi dar', type: 'number', min: 1, placeholder: L('tümü'), 'aria-label': L('Yalnız ilk kaç satır'), style: { width: '90px' } });
  var cubukIc = h('i'), cubuk = h('div', { 'class': 'cubuk', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': L('Çalışma ilerlemesi'), hidden: true }, cubukIc);
  var ilerlemeYazi = h('span', { 'class': 'kucuk soluk ilerleme-yazi', role: 'status', 'aria-live': 'polite' });
  var sonCizim = 0;
  /* Reports the steps whose form is not filled in, using the names shown in the UI rather than the kernel's internal ones ("etiketler", "kurallar"). → [{i, mesaj}] */
  function eksikAdimlar() {
    var c = [];
    tanim.adimlar.forEach(function (a, i) {
      var m = null;
      var sut = mevcutSutunlar(i), g0 = String(a.girdi || '').trim();
      var belirsiz = tanim.adimlar.slice(0, i).some(function (o) { return (o.tur === 'cikar' && o.yay) || ((o.tur === 'js' || o.tur === 'kural') && o.cikti == null); });
      if (a.tur !== 'sohbet' && a.tur !== 'js' && !(a.tur === 'kural' && a.girdi == null) && !g0) m = L('“Girdi alanı” boş; hangi sütunun işleneceğini yazın.');
      else if (a.tur !== 'sohbet' && a.tur !== 'js' && g0 && g0.indexOf('{') < 0 && !belirsiz && sut.length && sut.indexOf(g0) < 0 && sut.indexOf(g0.split('.')[0]) < 0) m = L('girdi alanı “{0}” veride yok. Verideki sütunlar: {1}. “Girdi alanı”nı bunlardan biriyle değiştirin.', g0, sut.join(', '));
      else if (a.tur === 'kural' && (a.kurallar || []).some(function (k) { var e = k && k.eger; return e && !Array.isArray(e) && e.op === 'arasinda' && Array.isArray(e.deger) && (trSayi(e.deger[0]) !== trSayi(e.deger[0]) || trSayi(e.deger[1]) !== trSayi(e.deger[1])); })) m = L('“arasında” koşulunda değer “alt - üst” biçiminde iki sayı olmalı (örn. 9.000 - 10.000).');
      else if (a.tur === 'kural' && (a.kurallar || []).some(function (k) { var e = k && k.eger; return e && !Array.isArray(e) && /^(buyuk|buyukEsit|kucuk|kucukEsit)$/.test(e.op) && trSayi(e.deger) !== trSayi(e.deger); })) m = L('büyük/küçük koşulunda değer bir sayı olmalı (örn. 9.000 ya da 9.500,50).');
      else if (a.tur === 'siniflandir' && !a.model && (a.etiketler || []).length < 2) m = L('en az iki etiket yazın (her satıra bir etiket) ya da öğretilmiş bir model seçin.');
      else if (a.tur === 'kural' && a.fn === undefined && a.kosulDeger === undefined && !(a.kurallar || []).length) m = L('en az bir kural ekleyin (“Kural ekle”: desen ve yazılacak değer).');
      else if (a.tur === 'esle' && Array.isArray(a.adaylar) && !a.adaylar.length) m = L('en az bir aday yazın (her satıra bir aday).');
      else if (a.tur === 'yonlendir' && !(a.rotalar || []).filter(function (r) { return r && String(r.ad || '').trim(); }).length) m = L('en az bir rota ekleyin (“Rota ekle”: ad ve tarif).');
      else if (a.tur === 'yonlendir' && a.rotalar.some(function (r) { return !String(r.ad || '').trim() || (!String(r.aciklama || '').trim() && !(r.ornekler || []).length && r.kosul === undefined); })) m = L('her rotanın adı ve tarifi dolu olmalı.');
      else if (a.tur === 'cikar' && !Object.keys((a.sema && a.sema.properties) || {}).length) m = L('çıkarılacak en az bir alan ekleyin (“Alan ekle”).');
      else if (a.tur === 'gor' && !String(a.soru || '').trim()) m = L('“Soru” boş.');
      else if (a.tur === 'sohbet' && !String(a.istem || '').trim()) m = L('“İstem” boş.');
      else if (a.tur === 'js' && !String(a.ifade != null ? a.ifade : a.kod || '').trim()) m = L('“İfade” boş.');
      if (m) c.push({ i: i, mesaj: L('{0}. adım ({1}): {2}', i + 1, turAdi(a.tur), m) });
    });
    return c;
  }
  function hataliIsaretle(dizinler) {
    Array.prototype.forEach.call(adimListe.querySelectorAll('.adim'), function (el) { el.classList.toggle('hatali', dizinler.indexOf(+el.getAttribute('data-adim')) >= 0); });
    var ilk = adimListe.querySelector('.adim.hatali'); if (ilk) { try { ilk.scrollIntoView({ block: 'nearest' }); } catch (e) { } var g = ilk.querySelector('.adim-govde textarea, .adim-govde input:not([list])') || ilk.querySelector('.adim-govde input'); if (g) g.focus(); }
  }
  /* The kernel's validation message ("Adım 1 (siniflandir): …") → "1. adım (Sınıflandır): …" (English UI: "Step 1 (Classify): …"; the rest of the
     message is kernel text and stays Turkish) */
  function hatHatasiYaz(e) {
    var l = e && Array.isArray(e.hatalar) ? e.hatalar : null, dizinler = [];
    if (!l) return L('Hat çalıştırılamadı: {0}', hataMetni(e));
    return L('Hat çalıştırılamadı. Düzeltilmesi gerekenler:\n') + l.map(function (m) {
      return '• ' + String(m).replace(/^Adım (\d+)(?: \(([^)]*)\))?: /, function (_, no, tur) { dizinler.push(+no - 1); return tur ? L('{0}. adım ({1}): ', no, turAdi(tur)) : L('{0}. adım: ', no); });
    }).join('\n') + (hataliIsaretle(dizinler), '');
  }
  var sonucKutu = h('div', { 'class': 'alan' });
  function ilerlemeGoster(biten, toplam, t0, zorla) {
    var an = performance.now();
    if (!zorla && biten < toplam && an - sonCizim < 250) return;        /* at most ~4 DOM updates per second */
    sonCizim = an;
    var o = toplam ? Math.min(1, biten / toplam) : 0, gecen = (performance.now() - t0) / 1000, hiz = biten / Math.max(gecen, 0.001);
    cubukIc.style.width = (o * 100).toFixed(1) + '%'; cubuk.setAttribute('aria-valuenow', String(Math.round(o * 100)));
    ilerlemeYazi.textContent = L('{0} / {1} satır', sayi(biten), sayi(toplam)) + (biten ? L(' · {0} satır/sn', sayi(hiz, 1)) + (biten < toplam ? L(' · kalan ≈ {0} sn', sayi((toplam - biten) / hiz, 0)) : '') : '');
  }
  function calistir() {
    if (calisan) return;
    if (!veri.satirlar.length) { ctx.bildir(L('Önce veri yapıştırın ya da "Örnek veri"yi seçin'), 'kotu'); yapistirAlan.focus(); return; }
    if (!tanim.adimlar.length) { ctx.bildir(L('Önce en az bir adım ekleyin'), 'kotu'); return; }
    var eksik = eksikAdimlar();
    hataliIsaretle(eksik.map(function (x) { return x.i; }));
    if (eksik.length) { temizle(sonucKutu, h('div', { 'class': 'hata-kutu', 'data-hat-hata': 'eksik', text: L('Hat çalıştırılamadı. Düzeltilmesi gerekenler:\n') + eksik.map(function (x) { return '• ' + x.mesaj; }).join('\n') })); return; }
    var sinir = parseInt(sinirGirdi.value, 10), girdiler = (sinir > 0 ? veri.satirlar.slice(0, sinir) : veri.satirlar).map(function (r) { return Object.assign({}, r); });
    var ac = new AbortController(), t0 = performance.now(), n = girdiler.length, kismi = [], girdiSutun = veri.basliklar.slice();
    calisan = ac; calistirDugme.hidden = true; iptalDugme.hidden = false; cubuk.hidden = false; ilerlemeGoster(0, n, t0, true);
    temizle(sonucKutu, h('p', { 'class': 'soluk', text: L('Çalışıyor… Sonuçlar bitince burada görünecek; "İptal" ile o ana kadar işlenen satırları alabilirsiniz.') })); sonuc = null; tablo = null;
    var yz = ctx.yz();
    Promise.resolve(yz.hazir).then(function () { return yz.hat(temizTanim()); }).then(function (hat) {
      return hat.calistir(girdiler, {
        sinyal: ac.signal,
        ilerleme: function (a, b) {
          var biten, toplam = n;
          if (typeof a === 'number') { biten = a; if (typeof b === 'number') toplam = b; }
          else if (a) { biten = a.biten != null ? a.biten : a.tamam != null ? a.tamam : a.i != null ? a.i + 1 : a.oran != null ? Math.round(a.oran * n) : kismi.length + 1; toplam = a.toplam || a.n || n; if (a.satir) kismi.push(a.satir); }
          ilerlemeGoster(biten || 0, toplam, t0);
        }
      });
    }).then(function (r) {
      var s = Array.isArray(r) ? r : (r && (r.sonuclar || r.satirlar)) || [], oz = r && r.ozet;
      if (ac.signal.aborted || (oz && oz.iptal)) {   /* the kernel does not reject on cancel; it marks unfinished rows with _adim and returns */
        var biten = s.filter(function (x) { return x && x._adim == null; });
        sonucGoster(biten, girdiSutun, L('İptal edildi: {0} / {1} satır işlendi', sayi(biten.length), sayi(n)), 'uyari'); return;
      }
      ilerlemeGoster(s.length, s.length, t0, true);
      sonucGoster(s, girdiSutun, L('Tamamlandı: {0} satır, {1} sn', sayi(s.length), sayi((performance.now() - t0) / 1000, 1)));
    }, function (e) {
      if (iptalMi(e) || ac.signal.aborted) { sonucGoster(kismi, girdiSutun, L('İptal edildi: {0} / {1} satır işlendi', sayi(kismi.length), sayi(n)), 'uyari'); }
      else { temizle(sonucKutu, h('div', { 'class': 'hata-kutu', text: hatHatasiYaz(e) })); ilerlemeYazi.textContent = ''; }
    }).then(function () { calisan = null; calistirDugme.hidden = false; iptalDugme.hidden = true; cubuk.hidden = true; });
  }
  function sonucGoster(ham, girdiSutun, ozet, tur) {
    var satirlar = ham.map(function (r) {
      r = Object.assign({}, r); delete r._adim;
      var hh = r._hata;
      if (hh && typeof hh === 'object') r._hata = String(hh.mesaj || hh.message || JSON.stringify(hh)) + (hh.ad ? '  [' + hh.ad + ']' : '');
      return duzlestir(r);
    });
    var sutunlar = [], gor = {}, yeni = {}, hataSay = 0;
    girdiSutun.forEach(function (k) { gor[k] = 1; sutunlar.push(k); });
    satirlar.forEach(function (r) { Object.keys(r).forEach(function (k) { if (!gor[k] && k !== '_hata') { gor[k] = 1; sutunlar.push(k); yeni[k] = 1; } }); if (r._hata) hataSay++; });
    if (hataSay) sutunlar.push('_hata');
    sonuc = { sutunlar: sutunlar, satirlar: satirlar };
    tablo = izgara({ sutunlar: sutunlar, satirlar: satirlar, yeni: yeni, basliklar: { _hata: L('Hata') } });
    var araGirdi = h('input', { 'class': 'girdi dar', type: 'search', placeholder: L('Tabloda ara…'), 'aria-label': L('Tabloda ara'), style: { width: '200px' }, oninput: function () { tablo.ara(araGirdi.value); } });
    var metinSec = secim(sutunlar.filter(function (k) { return k !== '_hata'; }), girdiSutun.filter(function (k) { return (DIL === 'tr' ? /a[cç][ıi]klama|metin/i : /a[cç][ıi]klama|metin|description|text/i).test(k); })[0] || sutunlar[0], null, { 'class': 'dar', 'aria-label': L('Metin sütunu') });
    var etiketSec = secim([['', L('(etiketsiz — Öğret sekmesinde elle)')]].concat(sutunlar.filter(function (k) { return k !== '_hata'; }).map(function (k) { return [k, k]; })), Object.keys(yeni).filter(function (k) { return !/skor|guven|_i$/.test(k); })[0] || '', null, { 'class': 'dar', 'aria-label': L('Etiket sütunu') });
    var ogretKutu = h('div', { 'class': 'bilgi-kutu sira', hidden: true }, L('Metin sütunu:'), metinSec, L('Etiket sütunu:'), etiketSec,
      dugme(L('Öğret sekmesine aktar'), { 'class': 'birincil', onclick: function () {
        var o = tablo.gorunen().map(function (r) { return { metin: hucreMetni(r[metinSec.value]), etiket: etiketSec.value ? hucreMetni(r[etiketSec.value]) : '' }; }).filter(function (x) { return x.metin; });
        ctx.ogreteGonder(o, tanim.ad);
      } }),
      h('span', { 'class': 'kucuk soluk', text: L('Görünen (süzülmüş) satırlar aktarılır; etiketleri orada düzeltip eğitebilirsiniz.') }));
    function disari(ayirici) { return ayracliYaz(sutunlar, tablo.gorunen(), ayirici, { _hata: L('hata') }); }
    temizle(sonucKutu,
      h('div', { 'class': 'sira' }, h('span', { 'class': 'rozet ' + (tur || 'iyi'), text: ozet }), hataSay ? h('span', { 'class': 'rozet kotu', text: L('{0} satırda hata', sayi(hataSay)) }) : null,
        h('span', { 'class': 'bosluk' }), araGirdi,
        dugme(L('Panoya kopyala'), { title: L('Sekmeyle ayrılmış (TSV) — Excel\'e doğrudan yapıştırılır'), onclick: function () { ctx.kopyala(disari('\t'), L('{0} satır panoya kopyalandı (Excel\'e yapıştırabilirsiniz)', sayi(tablo.gorunen().length))); } }, 'kopya'),
        menu(L('CSV indir'), 'indir', [
          { ad: L('Noktalı virgül ( ; )'), aciklama: L('Türkçe Excel için önerilir'), yap: function () { indir(dosyaAdi(tanim.ad) + '_' + zamanDamga() + '.csv', '\uFEFF' + disari(';'), 'text/csv;charset=utf-8'); } },
          { ad: L('Virgül ( , )'), aciklama: L('Uluslararası biçim'), yap: function () { indir(dosyaAdi(tanim.ad) + '_' + zamanDamga() + '.csv', '\uFEFF' + disari(','), 'text/csv;charset=utf-8'); } }
        ]),
        dugme(L('Öğret\'e gönder'), { title: L('Bu sonuçlardan etiketli örnek oluştur'), 'aria-expanded': 'false', onclick: function (e) { ogretKutu.hidden = !ogretKutu.hidden; e.currentTarget.setAttribute('aria-expanded', String(!ogretKutu.hidden)); } })),
      ogretKutu, tablo.el);
  }
  var calisKart = h('section', { 'class': 'kart', 'aria-label': L('Çalıştır ve sonuç') },
    h('div', { 'class': 'kart-bas' }, h('span', { 'class': 'asama-no', text: '3' }), h('h2', { text: L('Çalıştır ve sonuç') }), h('span', { 'class': 'bosluk' }),
      cubuk, ilerlemeYazi, h('label', { 'class': 'sira sik kucuk soluk' }, L('Deneme için ilk'), sinirGirdi, L('satır')), iptalDugme, calistirDugme),
    h('div', { 'class': 'kart-govde' }, sonucKutu));
  temizle(sonucKutu, h('p', { 'class': 'soluk', text: L('Sonuçlar burada tablo olarak görünecek. Tabloyu sıralayabilir, süzebilir, panoya ya da CSV dosyasına aktarabilirsiniz.') }));

  /* take over the definition and the data of the view this one replaces (interface language change); results are not carried over */
  if (devral) {
    try {
      tanim = devral.tanim; if (tanim.ad === L('Yeni hat') || tanim.ad === EN[L('Yeni hat')]) tanim.ad = L('Yeni hat');
      adInput.value = tanim.ad; ayiriciSec.value = devral.ayirici; baslikSec.value = devral.baslik;
      if (devral.metin) metinKoy(devral.metin); else if (devral.veri.satirlar.length) veriKoy(devral.veri.basliklar, devral.veri.satirlar, devral.veri.ayirici);
    } catch (e) { }
  }
  adimlarCiz(); kayitlilariYenile();
  var el = h('div', { 'class': 'sayfa' }, veriKart, adimKart, calisKart);
  return { el: el,
    devret: function () { if (calisan) calisan.abort(); return { tanim: JSON.parse(JSON.stringify(tanim)), metin: hamMetin != null ? hamMetin : yapistirAlan.value, veri: veri, ayirici: ayiriciSec.value, baslik: baslikSec.value }; }, goster: function () { adimlarCiz(); kayitlilariYenile(kayitliSec.value); }, tanim: function () { return temizTanim(); }, sonuc: function () { return sonuc; } };
}
