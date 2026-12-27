// Generates the pages the tests load into test/gecici/ (gitignored), so the suite runs from a fresh clone:
//   bos.html            empty page (baseline for the "single global" check)
//   arac-ornek.html     a host tool with deliberately aggressive CSS that opens the embedded chat window (Turkish host)
//   host-en.html        the same host tool in English (English pass + screenshots)
//   sira.html           load order: UI first, the "kernel" assigned to window.YZ afterwards
//   cekirdek-once.html  kernel first: placeholder API + YZ.ekle hook + kernel-shaped durum()
// ../ui.js itself is built by ../build.mjs (the test scripts run it first).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const KOK = path.resolve(__dirname, '..');
const GECICI = path.join(__dirname, 'gecici');

const CSP = `default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: file:; img-src blob: data:; style-src 'unsafe-inline'; connect-src 'none'`;
const SALDIRGAN_CSS = `
  /* deliberately aggressive global rules: the UI must not be affected by them */
  * { font-family: "Comic Sans MS", cursive !important; }
  button { background: hotpink !important; border: 5px solid lime !important; border-radius: 0 !important; }
  div { color: purple; } textarea, input, select { background: yellow !important; } .kok, .dugme, .kart { display: none !important; }
  body { margin: 24px; background: #fafafa; } table { border-collapse: collapse; } td, th { border: 1px solid #999; padding: 4px 10px; }
`;
/* the English host page is also used for a screenshot, so it gets an ordinary stylesheet */
const DUZ_CSS = `
  body { margin: 40px 48px; background: #f6f7f9; color: #1b2430; font: 15px/1.55 system-ui, "Segoe UI", Arial, sans-serif; }
  h1 { font-size: 24px; margin: 0 0 6px; } p { color: #5a6676; max-width: 720px; }
  table { border-collapse: collapse; background: #fff; margin-top: 18px; } th { background: #eef0f3; text-align: left; }
  td, th { border: 1px solid #d5dae1; padding: 7px 16px; } td:last-child, th:last-child { text-align: right; }
  button { font: inherit; padding: 6px 14px; border: 1px solid #c3cad3; border-radius: 6px; background: #fff; }
`;
const hostPage = (m) => `<!doctype html>
<html lang="${m.lang}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<title>${m.title}</title>
<style>${m.css || SALDIRGAN_CSS}</style></head>
<body>
<h1 id="baslik">${m.h1}</h1>
<p>${m.p}</p>
<table id="veri"><thead><tr>${m.head.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>
${m.rows.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('\n')}</tbody></table>
<p><button id="ev-dugme">${m.button}</button></p>
<script src="../../ui.js"></script>
<script>
  window.pencereTutamaci = YZ.arayuz.sohbetAc({
    ${m.title2 ? `baslik: ${JSON.stringify(m.title2)}, ` : ''}konum: 'sag-alt', acik: false,
    oneriler: [${JSON.stringify(m.suggestion)}],
    baglam: function () {
      var satirlar = [].map.call(document.querySelectorAll('#veri tr'), function (tr) { return [].map.call(tr.cells, function (c) { return c.textContent; }).join(' | '); });
      return { baslik: ${JSON.stringify(m.context)}, metin: satirlar.join('\\n') };
    }
  });
</script>
</body></html>
`;
const SAYFALAR = {
  'bos.html': '<!doctype html><title>bos</title><body></body>',
  'arac-ornek.html': hostPage({
    lang: 'tr', title: 'Örnek ev sahibi araç (gömülü sohbet denemesi)', h1: 'Şube işlem listesi (örnek araç)',
    p: 'Bu sayfa bir "ev sahibi" aracı taklit eder. Sağ alttaki düğme YZ.arayuz.sohbetAc ile açılır; tablo içeriği bağlam olarak verilir.',
    head: ['Tarih', 'Açıklama', 'Tutar'],
    rows: [['07.03.2025', 'ATM NAKİT ÇEKİM', '9.000,00'], ['12.03.2025', 'HAVALE ELDEN BORÇ İADESİ', '60.000,00'], ['14.03.2025', 'ATM NAKİT ÇEKİM', '9.500,00']],
    button: 'Ev sahibinin kendi düğmesi', title2: 'Liste asistanı', suggestion: 'Bu listede olağan dışı ne var?', context: 'Şube işlem listesi'
  }),
  'host-en.html': hostPage({
    lang: 'en', title: 'Sample host tool (embedded chat demo)', h1: 'Branch transaction list (sample tool)',
    p: 'This page stands in for a "host" tool. The button at the bottom right is opened with YZ.arayuz.sohbetAc; the table content is given to the model as context.',
    head: ['Date', 'Description', 'Amount'],
    css: DUZ_CSS,
    rows: [['03/03/2025', 'SALARY PAYMENT MARCH 2025', '42,500.00'], ['03/05/2025', 'RENT PAYMENT MARCH APT 4', '18,000.00'], ['03/07/2025', 'ATM CASH WITHDRAWAL', '9,000.00'],
      ['03/12/2025', 'WIRE TRANSFER PERSONAL LOAN REPAID IN CASH', '60,000.00'], ['03/14/2025', 'ATM CASH WITHDRAWAL', '9,500.00'], ['03/17/2025', 'OUTGOING TRANSFER PAYMENT FOR GOODS', '310,000.00']],
    button: 'The host\'s own button', title2: 'List assistant', suggestion: 'What is unusual in this list?', context: 'Branch transaction list'
  }),
  'sira.html': `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>Load order test</title></head>
<body data-yz-uygulama="durum">
<script src="../../ui.js"></script>
<script>
  // the "real" kernel arrives AFTER the UI and by assignment: YZ.arayuz must survive and the mock engine must not be installed
  window.onceArayuz = !!(window.YZ && window.YZ.arayuz);
  window.YZ = {
    hazir: Promise.resolve(),
    durum: function () { return { surum: '9.9.9', roller: { llm: { var: true, yuklu: true, id: 'gercek-taklit', bayt: 300000000, n_ctx: 2048 }, embed: { var: false } }, cihaz: 'CPU (wasm, tek iş parçacığı)', bellek: 345000000 }; },
    olay: function () {},
    sohbet: function (m, s) { s.parca('GERÇEK'); s.parca(' YANIT'); return Promise.resolve({ metin: 'GERÇEK YANIT', tokenSn: 7.5 }); },
    modeller: function () { return Promise.resolve([]); }
  };
  YZ.arayuz.kaydetSekme('gom', { kur: function (el, api) { el.appendChild(api.h('div', { 'class': 'kart', text: 'ONCEDEN-KAYITLI-GOMUCU' })); } });
</script>
</body></html>
`,
  'cekirdek-once.html': `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>Kernel first (imitation of the core's shape)</title></head>
<body data-yz-uygulama="durum">
<script>
  // a small imitation of the outside of core/src/50_baslat.js: placeholder API + YZ.ekle + kernel-shaped durum()
  (function () {
    function bos(ad) { var f = function () { return Promise.reject(new Error('Bu yetenek bu dosyada yok: YZ.' + ad)); }; f._yzBos = true; return f; }
    var moduller = {};
    var YZ = window.YZ = {
      surum: '1.0.0', hazir: Promise.resolve(), moduller: moduller,
      olay: function () { return function () {}; },
      ekle: function (ad, api) { moduller[ad] = Object.keys(api); Object.keys(api).forEach(function (k) { if (YZ[k] && typeof YZ[k] === 'object' && typeof api[k] === 'object') Object.keys(api[k]).forEach(function (a) { YZ[k][a] = api[k][a]; }); else YZ[k] = api[k]; }); return YZ; },
      varlik: { liste: function () { return [{ ad: 'm/qwen/model.gguf', boyut: 1500000000, kaynak: 'depo' }, { ad: 'm/tess/eng.traineddata.gz', boyut: 2900000, kaynak: 'gomulu' }]; } },
      durum: function () {
        return { surum: '1.0.0', hazir: true, mod: 'ince',
          roller: {
            llm: { var: true, yuklu: false, id: 'qwen-deneme', motor: 'llm', durum: 'bos', motorVar: true, eksik: [], dosyalar: ['m/qwen/model.gguf'], sonHata: null, tanim: { id: 'qwen-deneme', dosya: 'm/qwen/model.gguf', mmproj: null, n_ctx: 4096, sablon: 'gguf', lora: null } },
            embed: { var: false, yuklu: false, id: null, motor: 'enc', durum: 'yok', motorVar: false, eksik: [], dosyalar: [], sonHata: null },
            imgEmbed: { var: false, yuklu: false, id: null, motor: 'enc', durum: 'yok', motorVar: false, eksik: [], dosyalar: [], sonHata: null },
            ocr: { var: false, yuklu: false, id: null, motor: 'ocr', durum: 'kapali', motorVar: true, eksik: ['m/tess/tur.traineddata.gz'], dosyalar: ['m/tess/tur.traineddata.gz', 'm/tess/eng.traineddata.gz'], sonHata: null, tanim: { diller: ['tur', 'eng'] } }
          },
          cihaz: { cekirdek: 8, bellekGB: 8, webgpu: false, jspi: true, izole: false, isParcacigi: 1, yerliBase64: true, gzip: true, dosyaProtokolu: true, depo: true },
          bellek: { jsYigin: 52000000, jsYiginSinir: 4000000000, gomuluBayt: 2900000, bellekBayt: 0, depoBayt: 1500000000, kota: null, kullanim: null } };
      },
      arayuz: { sohbetAc: bos('arayuz.sohbetAc'), kapat: bos('arayuz.kapat') },
      sohbet: bos('sohbet'), modeller: bos('modeller')
    };
  })();
</script>
<script src="../../ui.js"></script>
</body></html>
`
};

/* Builds ../ui.js + ../dist/ui-deneme.html and writes the fixture pages. → the directory the pages are in */
function hazirla() {
  execFileSync(process.execPath, [path.join(KOK, 'build.mjs')], { stdio: ['ignore', 'ignore', 'inherit'] });
  fs.mkdirSync(GECICI, { recursive: true });
  for (const ad of Object.keys(SAYFALAR)) fs.writeFileSync(path.join(GECICI, ad), SAYFALAR[ad]);
  return GECICI;
}
module.exports = { hazirla, GECICI, KOK };
if (require.main === module) { hazirla(); console.log('fixtures written to ' + path.relative(process.cwd(), GECICI)); }
