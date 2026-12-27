#!/usr/bin/env node
// node test/bench.mjs [--model=enc-minilm|enc-e5small] [--isci=1,2,3] [--yigin=16] [--n=5000] [--tekrar=1] [--cikti=dir]
// 5,000 short synthetic Turkish bank transaction descriptions on a MiniLM-shaped q8 model: texts/s + RAM (renderer RSS, /proc) for 1 and N workers.
// Every configuration is measured in a FRESH browser (so that RAM does not mix). The page is file:// + network off.
// OPTIONAL, Linux only (/proc), and not runnable from the repository alone: the benchmark models (test/bench-models, tens of MB) are
// not committed. Generate them first with `python3 test/gen_models.py --only-bench` (needs onnx, onnxruntime, numpy, tokenizers).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const KOK = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split('=').slice(1).join('=') : d; };
const MODEL = arg('model', 'enc-minilm');
const ISCI = arg('isci', '1,2,3').split(',').map(Number);
const YIGIN = arg('yigin', '16').split(',').map(Number);
const N = +arg('n', '5000');
const TEKRAR = +arg('tekrar', '1');
const UZUN = +arg('uzun', '0');     // >0: use this many LONG texts instead (cut to the maximum length) -> measures the batch time (cancellation latency)
const CIKTI = path.resolve(arg('cikti', os.tmpdir()));
const mdir = path.join(KOK, 'bench-models', MODEL);
if (!fs.existsSync(path.join(KOK, '../dist/worker.js'))) { console.error('dist/ not found: run "npm ci && node build.mjs" in engines/enc first.'); process.exit(2); }
if (!fs.existsSync(mdir)) { console.error(`Model not found: ${mdir}\nFirst run: python3 test/gen_models.py --only-bench`); process.exit(2); }

// ---- benchmark page: client + worker + wasm + model + texts in one HTML ----
const etiket = (ad, b) => `<script type="application/x-yz-varlik" data-ad="${ad}">${b.toString('base64')}</script>\n`;
const dosyalar = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx'];
const cfg = JSON.parse(fs.readFileSync(path.join(mdir, 'config.json'), 'utf8'));
const html = path.join(CIKTI, `yz-enc-bench-${MODEL}-${process.pid}.html`);
const fd = fs.openSync(html, 'w');
fs.writeSync(fd, '<!doctype html><meta charset="utf-8"><title>enc benchmark</title><body>\n');
fs.writeSync(fd, etiket('rt/enc/worker.js', fs.readFileSync(path.join(KOK, '../dist/worker.js'))));
fs.writeSync(fd, etiket('rt/enc/ort.wasm', fs.readFileSync(path.join(KOK, '../dist/ort-wasm-simd-threaded.wasm'))));
for (const d of dosyalar) fs.writeSync(fd, etiket(`m/${MODEL}/${d}`, fs.readFileSync(path.join(mdir, d))));
fs.writeSync(fd, `<script>${fs.readFileSync(path.join(KOK, '../dist/client.iife.js'), 'utf8')}
var METINLER = ${fs.readFileSync(path.join(KOK, 'veri/aciklamalar.json'), 'utf8').replace(/</g, '\\u003c')};
var varliklar = {};
document.querySelectorAll('script[type="application/x-yz-varlik"]').forEach(function (s) {
  var ad = s.getAttribute('data-ad');
  varliklar[ad] = new Blob([Uint8Array.fromBase64(s.textContent)], { type: ad.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  s.remove();
});
window.olc = async function (isci, yigin, n, uzun) {
  var rol = { id: ${JSON.stringify(MODEL)}, tur: 'onnx', dosyalar: ${JSON.stringify(dosyalar.map((d) => `m/${MODEL}/${d}`))}, boyut: ${cfg.hidden_size}${cfg.model_type === 'xlm-roberta' ? ", onek: { sorgu: 'query: ', belge: 'passage: ' }" : ''} };
  var enc = YZEncIstemci.encIstemci({ workerKod: varliklar['rt/enc/worker.js'], varliklar: { 'rt/enc/ort.wasm': varliklar['rt/enc/ort.wasm'] },
    varlikAl: function (ad) { return Promise.resolve(varliklar[ad]); }, roller: { embed: rol }, ayar: { havuz: isci, yigin: yigin, bosKapatMs: 0, bellekMB: 1e6 } });   // memory limit off while benchmarking
  var metinler = METINLER.slice(0, n), o = {}, t;
  if (uzun) { metinler = []; for (var q = 0; q < uzun; q++) metinler.push(METINLER.slice(q * 60, q * 60 + 60 + q).join(' ')); n = uzun; }
  var anlar = [];
  t = performance.now(); var b = await enc.isit('embed', isci); o.isinmaMs = performance.now() - t; o.isci = b.isci; o.model = b.model;
  await enc.gom(['ısınma cümlesi bir', 'ısınma cümlesi iki'], { tur: 'belge', onbellek: false });
  window.__asama = 'isindi';
  await new Promise(function (c) { window.__devam = c; });
  t = performance.now(); var v = await enc.gom(metinler, { tur: 'belge', ilerleme: function () { anlar.push(performance.now()); } }); o.ms = performance.now() - t;
  o.enUzunYiginMs = anlar.reduce(function (a, x, i) { return Math.max(a, x - (i ? anlar[i - 1] : t)); }, 0); o.yiginSayisi = anlar.length;
  o.metinSn = n / (o.ms / 1000); o.boyut = v[0].length; o.adet = v.length;
  t = performance.now(); await enc.gom(metinler, { tur: 'belge' }); o.onbellekMs = performance.now() - t;
  o.durum = enc.durum();
  var simge = await enc.simgele(metinler.slice(0, 500), { tur: 'belge' }); o.ortSimge = simge.reduce(function (a, x) { return a + Math.min(x.length, o.durum.yuklu.embed.azamiUzunluk); }, 0) / simge.length;
  window.__enc = enc; window.__v = v;
  return o;
};
</script>`);
fs.closeSync(fd);
const url = pathToFileURL(html).href;

// ---- RAM: the browser's child processes via /proc ----
function durumOku(pid) {
  try {
    const st = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const al = (k) => +(st.match(new RegExp(`${k}:\\s+(\\d+) kB`))?.[1] ?? 0);
    return { rss: al('VmRSS'), tepe: al('VmHWM') };
  } catch { return { rss: 0, tepe: 0 }; }
}
/** CDP SystemInfo.getProcessInfo -> the browser's processes; RSS/VmHWM from /proc. Workers are threads of the renderer process. */
async function ram(cdp) {
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  const s = processInfo.map((p) => ({ tur: p.type, pid: p.id, ...durumOku(p.id) }));
  const r = s.filter((p) => p.tur === 'renderer').sort((x, y) => y.rss - x.rss)[0];
  const mb = (kb) => Math.round(kb / 1024);
  return { pid: r?.pid ?? 0, rendererMB: mb(r?.rss ?? 0), rendererTepeMB: mb(r?.tepe ?? 0), tumMB: mb(s.reduce((x, p) => x + p.rss, 0)) };
}

// If the machine is shared with other jobs the measurement is distorted: measure the idle ratio with /proc/stat; with --bekle=0.85 wait until that ratio.
const cpuOku = () => { const a = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number); return { bos: a[3] + a[4], toplam: a.reduce((x, y) => x + y, 0) }; };
const uyu = (ms) => new Promise((c) => setTimeout(c, ms));
async function bosOran(ms = 2000) { const a = cpuOku(); await uyu(ms); const b = cpuOku(); return (b.bos - a.bos) / (b.toplam - a.toplam); }
const BEKLE = +arg('bekle', '0'), BEKLE_SN = +arg('bekleSn', '600');
/** CPU seconds spent by the process (utime+stime; all threads, i.e. page + workers). Valid even if the machine is shared. */
const cpuSn = (pid) => { try { const a = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); const f = a.slice(a.lastIndexOf(')') + 2).split(' '); return (+f[11] + +f[12]) / 100; } catch { return 0; } };
const sonuclar = [];
for (const yigin of YIGIN) for (const isci of ISCI) for (let k = 0; k < TEKRAR; k++) {
  let bosOnce = await bosOran();
  for (const bas = Date.now(); BEKLE && bosOnce < BEKLE && Date.now() - bas < BEKLE_SN * 1000;) bosOnce = await bosOran(3000);
  const tarayici = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
  const cdp = await tarayici.newBrowserCDPSession();
  const baglam = await tarayici.newContext({ offline: true });
  let dis = 0;
  await baglam.route('**/*', (r) => (r.request().url() === url ? r.continue() : (dis++, r.abort())));
  const sayfa = await baglam.newPage();
  sayfa.on('pageerror', (e) => console.log('  [pageerror]', e.message));
  const t0 = Date.now();
  await sayfa.goto(url);
  await sayfa.waitForFunction(() => typeof window.olc === 'function');
  const acilisMs = Date.now() - t0;
  await sayfa.waitForTimeout(500);
  const scdp = await baglam.newCDPSession(sayfa);
  const cop = async () => { try { await scdp.send('HeapProfiler.collectGarbage'); } catch {} await sayfa.waitForTimeout(400); };   // only the PAGE heap; the workers are left alone
  await cop();
  const ramBos = await ram(cdp);
  const yuk0 = os.loadavg()[0];
  const soz = sayfa.evaluate(([i, y, n, u]) => window.olc(i, y, n, u), [isci, yigin, N, UZUN]);
  await sayfa.waitForFunction(() => window.__asama === 'isindi', null, { timeout: 300000 });
  await sayfa.waitForTimeout(300);
  await cop();
  const ramYuklu = await ram(cdp);
  let tepe = 0;
  const izle = setInterval(() => { ram(cdp).then((x) => { tepe = Math.max(tepe, x.rendererMB); }, () => {}); }, 250);
  const cpu0 = cpuOku();
  const surec0 = cpuSn(ramYuklu.pid);
  await sayfa.evaluate(() => window.__devam());
  const o = await soz;
  const cpu1 = cpuOku();
  const surecCpu = cpuSn(ramYuklu.pid) - surec0;
  const mesgulCekirdek = (1 - (cpu1.bos - cpu0.bos) / (cpu1.toplam - cpu0.toplam)) * os.cpus().length;
  clearInterval(izle);
  await cop(); await sayfa.waitForTimeout(2000);
  const ramSon = await ram(cdp);
  const satir = { model: MODEL, isci: o.isci, istenenIsci: isci, yigin, n: o.adet, uzun: UZUN || undefined, enUzunYiginMs: Math.round(o.enUzunYiginMs), yiginSayisi: o.yiginSayisi, metinSn: +o.metinSn.toFixed(1), sureSn: +(o.ms / 1000).toFixed(2), isinmaMs: Math.round(o.isinmaMs),
    onbellekMs: +o.onbellekMs.toFixed(1), ortSimge: +o.ortSimge.toFixed(1), boyut: o.boyut, cihaz: o.model.cihaz, dtype: o.model.dtype, acilisMs,
    ramBosMB: ramBos?.rendererMB, ramModelYukluMB: ramYuklu?.rendererMB, ramCalisirkenTepeMB: Math.max(tepe, ramSon?.rendererMB ?? 0), ramSonMB: ramSon?.rendererMB,
    rendererTepeMB: ramSon?.rendererTepeMB, tumSureclerSonMB: ramSon?.tumMB, onbellekMB: +(o.durum.onbellek.bayt / 1048576).toFixed(1),
    makineYuku: +yuk0.toFixed(2), oncesiBosOran: +bosOnce.toFixed(2), olcumdeMesgulCekirdek: +mesgulCekirdek.toFixed(2), rendererCpuSn: +surecCpu.toFixed(2), metinCpuSn: +(N / surecCpu).toFixed(1), kullanilanCekirdek: +(surecCpu / ((o.ms + o.onbellekMs) / 1000)).toFixed(2), disIstek: dis };
  sonuclar.push(satir);
  console.log(JSON.stringify(satir));
  await tarayici.close();
}
try { fs.unlinkSync(html); } catch {}
fs.mkdirSync(path.join(KOK, 'out'), { recursive: true });
const cikis = path.join(KOK, 'out', `bench.${MODEL}${UZUN ? '.uzun' : ''}.json`);
const onceki = fs.existsSync(cikis) ? JSON.parse(fs.readFileSync(cikis, 'utf8')) : [];
fs.writeFileSync(cikis, JSON.stringify([...onceki, { zaman: new Date().toISOString(), cekirdek: os.cpus().length, cpu: os.cpus()[0]?.model, sonuclar }], null, 1) + '\n');
