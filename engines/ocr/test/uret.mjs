// Generates the measurement images: synthetic Turkish office / commerce text rendered in Chromium (at screenshot sizes) + a "scan"-like page.
// The outputs are COMMITTED (test/veri); re-running needs the fonts named below to be installed, otherwise the rendering differs.
// Output: test/veri/<name>.png|jpg + test/veri/dizin.json (ground truth = the data written into the DOM)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const KOK = path.dirname(fileURLToPath(import.meta.url));
const VERI = path.join(KOK, 'veri');
fs.mkdirSync(VERI, { recursive: true });

const HAREKETLER = [
  ['02.12.2026', 'TEDARİKÇİ ÖDEMESİ - ÖZGE ÇAĞLAR', '-1.250,00', '48.317,45'],
  ['02.12.2026', 'SATIŞ TAHSİLATI - IŞIK İNŞAAT A.Ş.', '12.400,00', '60.717,45'],
  ['03.12.2026', 'Ofis mobilyası alımı', '-3.899,90', '56.817,55'],
  ['03.12.2026', 'KIRTASİYE GİDERİ - ŞİŞLİ KIRTASİYE İSTANBUL', '-214,75', '56.602,80'],
  ['04.12.2026', 'KARGO VE GÖNDERİM ÜCRETİ', '-12,50', '56.590,30'],
  ['05.12.2026', 'Toptan satış - AĞAOĞLU GIDA SAN. TİC. LTD. ŞTİ.', '37.500,00', '94.090,30'],
  ['07.12.2026', 'NAKİT AVANS - ÜSKÜDAR DEPOSU', '-2.000,00', '92.090,30'],
  ['08.12.2026', 'Fatura ödemesi - doğalgaz (aralık)', '-1.184,32', '90.905,98'],
  ['09.12.2026', 'İTHAL ÜRÜN ALIMI 500,00 USD KUR 41,2350', '-20.617,50', '70.288,48'],
  ['10.12.2026', 'Yıl sonu prim ödemesi', '-25.000,00', '45.288,48'],
  ['11.12.2026', 'GELEN ÖDEME - GÜLŞEN YILDIZ ÖZTÜRK', '750,00', '46.038,48'],
  ['12.12.2026', 'Sipariş tahsilatı - sipariş no 0047712', '18.960,00', '64.998,48'],
  ['14.12.2026', 'KİRA ÖDEMESİ - ARALIK - HÜSEYİN ŞENGÖZ', '-17.500,00', '47.498,48'],
  ['15.12.2026', 'Elektrik ve su faturası', '-86,14', '47.412,34'],
  ['16.12.2026', 'Otomatik ödeme talimatı - sigorta primi', '-942,00', '46.470,34'],
  ['17.12.2026', 'İADE - HASARLI ÜRÜN BEDELİ', '-5.000,00', '41.470,34']
];
const TABLO_BASLIK = 'Cari Hesap Ekstresi';
const TABLO_ALT = 'Örnek Kırtasiye Ltd. Şti. - cari kod 0417-5001 · 01.12.2026 - 17.12.2026';
const FORM = [
  ['Firma unvanı', 'Öğütçü Ambalaj San. Tic. Ltd. Şti.'],
  ['Cari kod', '40918273'],
  ['Yetkili kişi', 'Çağrı Öğüt'],
  ['Depo', '0417 - Kadıköy Çarşı Deposu'],
  ['Ürün grubu', 'Karton kutu ve ambalaj malzemeleri'],
  ['Sipariş kodu', 'SP47 0001 2009 4170 0058'],
  ['Açık sipariş tutarı', '41.470,34 TL'],
  ['Bekleyen iade', '1.250,00 TL'],
  ['Aylık alım limiti', '15.000,00 TL'],
  ['Son güncelleme', '17.12.2026 09:42'],
  ['Durum', 'Açık - siparişe uygun'],
  ['Teslim süresi', 'Kısa (güncelleme: 11.2026)'],
  ['İletişim izni', 'E-posta: var, SMS: yok, arama: yok']
];
const FORM_BASLIK = 'Tedarikçi Bilgileri';
const FORM_DUGME = ['Sipariş özeti görüntüle', 'Teslimat geçmişi'];
const NOT = [
  'Haftalık proje toplantısı - özet notu',
  'Toplantıda son üç aylık sipariş ve teslimat kayıtları gözden geçirilmiş, gecikmelerin büyük bölümünün ambalaj tedarikinden kaynaklandığı görülmüştür.',
  'Gecikmelerin çoğu aynı hafta içinde farklı depolardan çıkan, en çok da küçük partilere bölünmüş ve tek tek yola çıkan gönderilerde yaşanmıştır.',
  'Depoya ulaşan ürünler kısa süre içinde bayilere kargo ve kurye yoluyla dağıtılmış; alıcıların bir bölümü şehir dışında, bir bölümü de yurt dışındadır.',
  'Tedarikçiyle yapılan görüşmede gecikmenin nedenine ilişkin yazılı açıklama alınamamış, verilen tarihler çelişkili bulunmuştur.',
  'Öneri: ikinci bir tedarikçiyle görüşülmesi, stok ve adres bilgilerinin güncellenmesi, gerekirse sözleşme kapsamında yazılı bildirim yapılması.'
];
const YAZI = [
  'ÖRNEK KIRTASİYE VE OFİS ÜRÜNLERİ A.Ş. SATIN ALMA MÜDÜRLÜĞÜ',
  'Sayı: 2026/417-08                                   Tarih: 17.12.2026',
  'Konu: Kadıköy Çarşı Deposu yıl sonu stok sayımı tutanağı',
  'Depoda 01.07.2026 - 30.11.2026 döneminde giriş ve çıkışı yapılan ürünler örnekleme yöntemiyle sayılmış, aşağıdaki hususlar tespit edilmiştir.',
  '1. Üç sevk irsaliyesinde teslim tarihinin fatura tarihinden sonra yazıldığı, stok girişinin ise irsaliye beklenmeden yapıldığı görülmüştür.',
  '2. Öğütçü Ambalaj Ltd. Şti. firmasından alınan 4.750.000,00 TL tutarındaki siparişte fiyat listesinin güncel olmadığı, 2025 yılı sözleşmesinin dosyada bulunmadığı anlaşılmıştır.',
  '3. İki teslimatta alıcı imzalarının depo dışında alındığı, ürün sayımının görevli tarafından yapılmadığı belirlenmiştir.',
  '4. İade edilen ürünlerde stok adedinin sistemde güncellenmediği, raf etiketlerinin değiştirilmediği gözlenmiştir.',
  'Yukarıdaki eksikliklerin giderilmesi için depo sorumlusuna on beş iş günü süre verilmiş, sonuçların yazılı olarak bildirilmesi istenmiştir.',
  'Hazırlayan: Gülşen Işıktaş                    Depo Sorumlusu: İbrahim Çağan Güneş'
];

const TEMALAR = {
  acik: { zemin: '#ffffff', yazi: '#1f2933', ikincil: '#52606d', cizgi: '#e4e7eb', baslik: '#f5f7fa', eksi: '#b42318', arti: '#067647' },
  koyu: { zemin: '#1e1f22', yazi: '#dfe1e5', ikincil: '#9aa0a6', cizgi: '#3c3f44', baslik: '#2b2d31', eksi: '#ff8a80', arti: '#81c995' }
};

function tabloHtml(font, px, tema) {
  const t = TEMALAR[tema];
  const satirlar = HAREKETLER.map((h) => {
    const eksi = h[2].startsWith('-');
    return `<tr><td>${h[0]}</td><td>${h[1]}</td><td class="s" style="color:${eksi ? t.eksi : t.arti}">${h[2]}</td><td class="s">${h[3]}</td></tr>`;
  }).join('');
  return `<div id="kap" style="display:inline-block;background:${t.zemin};color:${t.yazi};font:${px}px '${font}',sans-serif;padding:14px 16px;width:${Math.round(px * 62)}px">
  <div style="font-weight:600;font-size:${px + 2}px;margin-bottom:4px">${TABLO_BASLIK}</div>
  <div style="color:${t.ikincil};margin-bottom:10px">${TABLO_ALT}</div>
  <table style="border-collapse:collapse;width:100%;font:inherit">
  <tr style="background:${t.baslik};font-weight:600"><td>İşlem tarihi</td><td>Açıklama</td><td class="s">Tutar (TL)</td><td class="s">Bakiye (TL)</td></tr>
  ${satirlar}</table>
  <style>td{padding:${Math.round(px * 0.42)}px ${Math.round(px * 0.7)}px;border-bottom:1px solid ${t.cizgi};white-space:nowrap}.s{text-align:right}</style></div>`;
}
function tabloGercek() {
  return [TABLO_BASLIK, TABLO_ALT, 'İşlem tarihi Açıklama Tutar (TL) Bakiye (TL)']
    .concat(HAREKETLER.map((h) => h.join(' '))).join('\n');
}
function tabloHucre() {
  return [['İşlem tarihi', 'Açıklama', 'Tutar (TL)', 'Bakiye (TL)']].concat(HAREKETLER);
}
function formHtml(font, px, tema) {
  const t = TEMALAR[tema];
  return `<div id="kap" style="display:inline-block;background:${t.zemin};color:${t.yazi};font:${px}px '${font}',sans-serif;padding:14px 16px;width:${Math.round(px * 44)}px">
  <div style="font-weight:600;font-size:${px + 2}px;margin-bottom:8px">${FORM_BASLIK}</div>
  ${FORM.map((f) => `<div style="display:flex;border-bottom:1px solid ${t.cizgi};padding:${Math.round(px * 0.4)}px 0"><div style="width:42%;color:${t.ikincil}">${f[0]}</div><div>${f[1]}</div></div>`).join('')}
  <div style="margin-top:10px"><span style="background:#1f6feb;color:#fff;padding:${Math.round(px * 0.4)}px ${px}px;border-radius:4px">${FORM_DUGME[0]}</span>
  <span style="margin-left:8px;border:1px solid ${t.cizgi};padding:${Math.round(px * 0.4)}px ${px}px;border-radius:4px">${FORM_DUGME[1]}</span></div></div>`;
}
function formGercek() {
  return [FORM_BASLIK].concat(FORM.map((f) => f.join(' '))).concat([FORM_DUGME.join(' ')]).join('\n');
}
function notHtml(font, px, tema) {
  const t = TEMALAR[tema];
  return `<div id="kap" style="display:inline-block;background:${t.zemin};color:${t.yazi};font:${px}px/1.45 '${font}',sans-serif;padding:14px 16px;width:${Math.round(px * 46)}px">
  <div style="font-weight:600;margin-bottom:6px">${NOT[0]}</div>${NOT.slice(1).map((p) => `<p style="margin:0 0 ${Math.round(px * 0.6)}px">${p}</p>`).join('')}</div>`;
}
function yaziHtml() {
  return `<div id="kap" style="background:#fff;color:#111;font:11pt/1.5 'Liberation Serif',serif;padding:60px 70px;width:794px;box-sizing:border-box">
  <div style="text-align:center;font-weight:700;margin-bottom:18px">${YAZI[0]}</div>
  <div style="white-space:pre-wrap;margin-bottom:6px">${YAZI[1]}</div><div style="font-weight:700;margin-bottom:14px">${YAZI[2]}</div>
  ${YAZI.slice(3, 9).map((p) => `<p style="margin:0 0 10px;text-align:justify">${p}</p>`).join('')}
  <div style="white-space:pre-wrap;margin-top:40px">${YAZI[9]}</div></div>`;
}

const ORNEKLER = [];
const ekle = (ad, html, gercek, ek) => ORNEKLER.push(Object.assign({ ad, html, gercek }, ek || {}));
// screenshot-like: 11-14 px UI fonts, light and dark theme
ekle('tablo-inter12-acik', tabloHtml('Inter', 12, 'acik'), tabloGercek(), { tur: 'tablo', px: 12, tema: 'acik', hucre: tabloHucre() });
ekle('tablo-inter12-koyu', tabloHtml('Inter', 12, 'koyu'), tabloGercek(), { tur: 'tablo', px: 12, tema: 'koyu', hucre: tabloHucre() });
ekle('tablo-arial11-acik', tabloHtml('Liberation Sans', 11, 'acik'), tabloGercek(), { tur: 'tablo', px: 11, tema: 'acik', hucre: tabloHucre() });
ekle('tablo-arial11-koyu', tabloHtml('Liberation Sans', 11, 'koyu'), tabloGercek(), { tur: 'tablo', px: 11, tema: 'koyu', hucre: tabloHucre() });
ekle('tablo-calibri13-acik', tabloHtml('Carlito', 13, 'acik'), tabloGercek(), { tur: 'tablo', px: 13, tema: 'acik', hucre: tabloHucre() });
ekle('tablo-dejavu12-koyu', tabloHtml('DejaVu Sans', 12, 'koyu'), tabloGercek(), { tur: 'tablo', px: 12, tema: 'koyu', hucre: tabloHucre() });
ekle('tablo-inter14-acik', tabloHtml('Inter', 14, 'acik'), tabloGercek(), { tur: 'tablo', px: 14, tema: 'acik', hucre: tabloHucre() });
ekle('form-inter13-acik', formHtml('Inter', 13, 'acik'), formGercek(), { tur: 'form', px: 13, tema: 'acik' });
ekle('form-arial12-koyu', formHtml('Liberation Sans', 12, 'koyu'), formGercek(), { tur: 'form', px: 12, tema: 'koyu' });
ekle('form-calibri14-koyu', formHtml('Carlito', 14, 'koyu'), formGercek(), { tur: 'form', px: 14, tema: 'koyu' });
ekle('not-inter12-acik', notHtml('Inter', 12, 'acik'), NOT.join('\n'), { tur: 'not', px: 12, tema: 'acik' });
ekle('not-arial13-koyu', notHtml('Liberation Sans', 13, 'koyu'), NOT.join('\n'), { tur: 'not', px: 13, tema: 'koyu' });
ekle('not-dejavu11-acik', notHtml('DejaVu Sans', 11, 'acik'), NOT.join('\n'), { tur: 'not', px: 11, tema: 'acik' });
// 125% Windows scaling (laptop)
ekle('tablo-inter12-acik-125', tabloHtml('Inter', 12, 'acik'), tabloGercek(), { tur: 'tablo', px: 12, tema: 'acik', dsf: 1.25, hucre: tabloHucre() });
// scan-like page (~150 dpi, skewed, noisy, JPEG)
ekle('tarama-serif-temiz', yaziHtml(), YAZI.join('\n'), { tur: 'tarama', dsf: 1.5625 });
ekle('tarama-serif-egik', yaziHtml(), YAZI.join('\n'), { tur: 'tarama', dsf: 1.5625, boz: { aci: 2.4, gurultu: 14, bulanik: 0.6, jpeg: 0.62 } });
ekle('tarama-serif-egik-agir', yaziHtml(), YAZI.join('\n'), { tur: 'tarama', dsf: 1.5625, boz: { aci: -4.2, gurultu: 26, bulanik: 0.9, jpeg: 0.45 } });
ekle('tarama-tablo-egik', tabloHtml('Liberation Serif', 15, 'acik'), tabloGercek(), { tur: 'tarama-tablo', dsf: 1.5625, hucre: tabloHucre(), boz: { aci: 1.7, gurultu: 12, bulanik: 0.5, jpeg: 0.6 } });

// ---- second content: order list (mixed backgrounds: dark header band, selected row, badges, buttons)
const SIPARISLER = [
  ['S-2026-004417', 'ÖĞÜTÇÜ AMBALAJ SAN. TİC. LTD. ŞTİ.', 'Karton kutu', '4.750.000,00', '18.06.2029', 'Beklemede'],
  ['S-2026-004502', 'Şükrü Çalışır', 'Yazıcı kartuşu', '185.000,00', '05.03.2028', 'Onaylı'],
  ['S-2026-004618', 'GÜNEŞ TARIM ÜRÜNLERİ A.Ş.', 'Sulama hortumu', '12.300.000,00', '31.12.2027', 'Onaylı'],
  ['S-2026-004733', 'Ayşe Gül Öztürk Işık', 'Çelik dolap', '2.640.000,00', '14.09.2036', 'Gecikmede'],
  ['S-2026-004801', 'ÇAĞDAŞ LOJİSTİK VE DIŞ TİC. A.Ş.', 'Ahşap palet', '8.000.000,00', '22.02.2027', 'Onaylı'],
  ['S-2026-004856', 'İsmail Hakkı Özgüç', 'Toplantı masası', '920.500,00', '09.11.2029', 'Yeniden planlandı'],
  ['S-2026-004912', 'ŞENGÖZ MOBİLYA SAN. TİC.', 'Döşeme kumaşı', '1.475.250,75', '30.04.2028', 'İptal edildi'],
  ['S-2026-005004', 'Gülşen Işıktaş', 'Kırtasiye seti', '45.000,00', '-', 'Onaylı'],
  ['S-2026-005077', 'ÜÇGÜL İLAÇ ECZA DEPOSU LTD.', 'Soğutma ünitesi', '3.200.000,00', '17.08.2027', 'Onaylı'],
  ['S-2026-005130', 'Hüseyin Çiğdem Köroğlu', 'Yazıcı kartuşu', '72.400,00', '28.01.2028', 'Gecikmede']
];
const KBAS = ['Sipariş no', 'Müşteri / unvan', 'Ürün', 'Tutar (TL)', 'Teslim tarihi', 'Durum'];
const SIPARIS_BASLIK = 'Sipariş Listesi - Depo 0417';
const SIPARIS_ALT = '10 kayıt · toplam tutar 33.588.150,75 TL · güncelleme 17.12.2026 09:42';
function siparisHtml(font, px, tema, secili) {
  const t = TEMALAR[tema];
  const bant = tema === 'acik' ? '#1f3a5f' : '#0b57d0';
  const satirlar = SIPARISLER.map((k, i) => {
    const sec = i === secili;
    return `<tr style="${sec ? 'background:#1f6feb;color:#fff' : (i % 2 ? 'background:' + t.baslik : '')}"><td>${k[0]}</td><td>${k[1]}</td><td>${k[2]}</td><td class="s">${k[3]}</td><td>${k[4]}</td><td>${k[5]}</td></tr>`;
  }).join('');
  return `<div id="kap" style="display:inline-block;background:${t.zemin};color:${t.yazi};font:${px}px '${font}',sans-serif;padding:14px 16px;width:${Math.round(px * 68)}px">
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><div style="font-weight:600;font-size:${px + 3}px">${SIPARIS_BASLIK}</div>
  <div><span style="background:#1f6feb;color:#fff;padding:${Math.round(px * 0.4)}px ${px}px;border-radius:4px">Dışa aktar</span>
  <span style="margin-left:8px;border:1px solid ${t.ikincil};padding:${Math.round(px * 0.4)}px ${px}px;border-radius:4px">Süzgeç</span></div></div>
  <table style="border-collapse:collapse;width:100%;font:inherit">
  <tr style="background:${bant};color:#fff;font-weight:600">${KBAS.map((b, i) => `<td${i === 3 ? ' class="s"' : ''}>${b}</td>`).join('')}</tr>
  ${satirlar}</table>
  <div style="margin-top:8px;color:${t.ikincil}">${SIPARIS_ALT}</div>
  <style>td{padding:${Math.round(px * 0.45)}px ${Math.round(px * 0.7)}px;white-space:nowrap}.s{text-align:right}</style></div>`;
}
function siparisGercek() {
  return [SIPARIS_BASLIK + ' Dışa aktar Süzgeç', KBAS.join(' ')].concat(SIPARISLER.map((k) => k.join(' ')))
    .concat([SIPARIS_ALT]).join('\n');
}
ekle('siparis-inter12-acik', siparisHtml('Inter', 12, 'acik', 3), siparisGercek(), { tur: 'karisik', px: 12, tema: 'acik', hucre: [KBAS].concat(SIPARISLER) });
ekle('siparis-arial12-koyu', siparisHtml('Liberation Sans', 12, 'koyu', 6), siparisGercek(), { tur: 'karisik', px: 12, tema: 'koyu', hucre: [KBAS].concat(SIPARISLER) });
ekle('siparis-calibri13-acik', siparisHtml('Carlito', 13, 'acik', 0), siparisGercek(), { tur: 'karisik', px: 13, tema: 'acik', hucre: [KBAS].concat(SIPARISLER) });
ekle('siparis-dejavu11-acik', siparisHtml('DejaVu Sans', 11, 'acik', 8), siparisGercek(), { tur: 'karisik', px: 11, tema: 'acik', hucre: [KBAS].concat(SIPARISLER) });
ekle('siparis-inter13-koyu', siparisHtml('Inter', 13, 'koyu', 2), siparisGercek(), { tur: 'karisik', px: 13, tema: 'koyu', hucre: [KBAS].concat(SIPARISLER) });
ekle('siparis-arial14-acik-125', siparisHtml('Liberation Sans', 14, 'acik', 5), siparisGercek(), { tur: 'karisik', px: 14, tema: 'acik', dsf: 1.25, hucre: [KBAS].concat(SIPARISLER) });

// ---- English and mixed-language text (containing q, w, x): to measure how well the "tur" model reads English
const ENG = [
  'Purchase order confirmation - export shipment',
  'We acknowledge receipt of your request dated 14 December 2026 to deliver 248 boxes of printer paper, valued at USD 24,850.00, to Maxwell and Quincy Exports Ltd.',
  'The freight forwarder is Westbrook Express Logistics, New York; shipping charges will be shared equally between the buyer and the supplier.',
  'Please review the attached delivery questionnaire, fix the warehouse address box and sign every page before the weekly cut-off on Wednesday.',
  'Orders exceeding the weekly quota require explicit approval from the purchasing manager and a quality check by the back office.'
];
const KARMA = [
  'Dış ticaret işlemi - sevkiyat özeti',
  'Müşteri Gülöz Tekstil A.Ş. adına Westbrook Express Logistics üzerinden 248.500,00 USD tutarında door-to-door shipment planlanmıştır.',
  'Yükleme belgeleri (bill of lading, packing list, commercial invoice) eksiksiz hazırlanmış; purchase order onayı 14.12.2026 tarihinde gönderilmiştir.',
  'Ürün kataloğu güncel değil; quality birimi ek belge istedi, sipariş "pending review" statüsünde bekliyor.',
  'Kur farkı için fixed price anlaşması yapılmadı; müşteri güncel kurdan (41,2350) fiyat talep etti.'
];
const metinHtml = (satirlar, font, px, tema) => { const t = TEMALAR[tema]; return `<div id="kap" style="display:inline-block;background:${t.zemin};color:${t.yazi};font:${px}px/1.45 '${font}',sans-serif;padding:14px 16px;width:${Math.round(px * 46)}px">
  <div style="font-weight:600;margin-bottom:6px">${satirlar[0]}</div>${satirlar.slice(1).map((p) => `<p style="margin:0 0 ${Math.round(px * 0.6)}px">${p}</p>`).join('')}</div>`; };
ekle('eng-inter12-acik', metinHtml(ENG, 'Inter', 12, 'acik'), ENG.join('\n'), { tur: 'ingilizce', px: 12, tema: 'acik' });
ekle('eng-arial13-koyu', metinHtml(ENG, 'Liberation Sans', 13, 'koyu'), ENG.join('\n'), { tur: 'ingilizce', px: 13, tema: 'koyu' });
ekle('karma-inter12-acik', metinHtml(KARMA, 'Inter', 12, 'acik'), KARMA.join('\n'), { tur: 'karma', px: 12, tema: 'acik' });
ekle('karma-calibri13-koyu', metinHtml(KARMA, 'Carlito', 13, 'koyu'), KARMA.join('\n'), { tur: 'karma', px: 13, tema: 'koyu' });

// ---- two-column running text (reading-order trial: geometric lines must not mix the columns)
function ikiSutunHtml() {
  return `<div id="kap" style="background:#fff;color:#111;font:10.5pt/1.45 'Liberation Serif',serif;padding:40px 50px;width:794px;box-sizing:border-box">
  <div style="font-weight:700;margin-bottom:12px;text-align:center">${NOT[0]}</div>
  <div style="display:flex;gap:36px"><div style="flex:1">${NOT.slice(1, 4).map((p) => `<p style="margin:0 0 8px">${p}</p>`).join('')}</div>
  <div style="flex:1">${NOT.slice(4).concat(YAZI.slice(4, 6)).map((p) => `<p style="margin:0 0 8px">${p}</p>`).join('')}</div></div></div>`;
}
ekle('tarama-iki-sutun', ikiSutunHtml(), NOT.concat(YAZI.slice(4, 6)).join('\n'), { tur: 'tarama-sutun', dsf: 1.5625 });

// ---- full screen (1920x1080) dense UI: time measurement and word recall (panels side by side; line order is not measured)
function tamEkranHtml() {
  const t = TEMALAR.acik;
  return `<div id="kap" style="width:1920px;height:1080px;box-sizing:border-box;background:#eef1f5;padding:12px;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:auto auto;gap:12px;overflow:hidden">
  <div style="background:#fff">${tabloHtml('Inter', 12, 'acik').replace('id="kap"', '')}</div>
  <div style="background:#fff">${siparisHtml('Liberation Sans', 12, 'acik', 4).replace('id="kap"', '')}</div>
  <div style="background:#fff;display:flex;gap:8px">${formHtml('Inter', 12, 'acik').replace('id="kap"', '')}</div>
  <div style="background:${TEMALAR.koyu.zemin}">${notHtml('Carlito', 13, 'koyu').replace('id="kap"', '')}${metinHtml(KARMA, 'Inter', 12, 'koyu').replace('id="kap"', '')}</div></div>`;
}
ekle('tamekran-1920', tamEkranHtml(), [tabloGercek(), siparisGercek(), formGercek(), NOT.join('\n'), KARMA.join('\n')].join('\n'), { tur: 'tamekran', dsf: 1, gorunum: [1960, 1120] });

const tarayici = await chromium.launch();
const dizin = [];
for (const o of ORNEKLER) {
  const ctx = await tarayici.newContext({ deviceScaleFactor: o.dsf || 1, viewport: o.gorunum ? { width: o.gorunum[0], height: o.gorunum[1] } : { width: 1400, height: 1400 } });
  const s = await ctx.newPage();
  await s.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#888">${o.html}</body>`);
  await s.evaluate(() => document.fonts.ready);
  let buf = await s.locator('#kap').screenshot({ type: 'png' });
  let uz = 'png';
  if (o.boz) {
    // scan simulation: rotate + blur + noise + JPEG
    const b64 = await s.evaluate(async ({ png, boz }) => {
      const blob = await (await fetch('data:image/png;base64,' + png)).blob();
      const bmp = await createImageBitmap(blob);
      const r = boz.aci * Math.PI / 180, co = Math.abs(Math.cos(r)), si = Math.abs(Math.sin(r));
      const W = Math.ceil(bmp.width * co + bmp.height * si) + 40, H = Math.ceil(bmp.width * si + bmp.height * co) + 40;
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d');
      x.fillStyle = '#f3f1ea'; x.fillRect(0, 0, W, H);
      x.filter = `blur(${boz.bulanik}px)`;
      x.translate(W / 2, H / 2); x.rotate(r); x.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
      x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none';
      const id = x.getImageData(0, 0, W, H), d = id.data;
      let tohum = 12345;
      const rnd = () => { tohum = (tohum * 1664525 + 1013904223) >>> 0; return tohum / 4294967296; };
      for (let i = 0; i < d.length; i += 4) {
        const g = (rnd() + rnd() + rnd() - 1.5) * boz.gurultu * 1.6;
        // paper tone: dim the white slightly, add noise
        d[i] = d[i] * 0.94 + 6 + g; d[i + 1] = d[i + 1] * 0.94 + 5 + g; d[i + 2] = d[i + 2] * 0.92 + 3 + g;
      }
      x.putImageData(id, 0, 0);
      return c.toDataURL('image/jpeg', boz.jpeg).split(',')[1];
    }, { png: buf.toString('base64'), boz: o.boz });
    buf = Buffer.from(b64, 'base64');
    uz = 'jpg';
  }
  const dosya = `${o.ad}.${uz}`;
  fs.writeFileSync(path.join(VERI, dosya), buf);
  const { html, ...kalan } = o;
  dizin.push(Object.assign(kalan, { dosya, bayt: buf.length }));
  await ctx.close();
  console.log(dosya, buf.length);
}
fs.writeFileSync(path.join(VERI, 'dizin.json'), JSON.stringify(dizin, null, 1));
await tarayici.close();
