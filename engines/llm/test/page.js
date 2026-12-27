// Script of the test page (bundled into an IIFE with esbuild). Defines window.__t for this page only.
import { llmIstemci, llmMotorTanimi, cikarIstemi, semaOzeti } from '../client.js';

const $ = (id) => document.getElementById(id);

function b64Coz(b64) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64);
  const ADIM = 1 << 22;
  const cikti = new Uint8Array(Math.floor((b64.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < b64.length; i += ADIM) {
    const ikili = atob(b64.slice(i, i + ADIM));
    for (let j = 0; j < ikili.length; j++) cikti[o++] = ikili.charCodeAt(j);
  }
  return cikti.subarray(0, o);
}
// embedded payload: <script type="application/octet-stream" data-ad="..." data-tur="...">base64</script>
const gomulu = {};
for (const e of document.querySelectorAll('script[data-ad]')) {
  gomulu[e.dataset.ad] = new Blob([b64Coz(e.textContent.trim())], { type: e.dataset.tur || 'application/octet-stream' });
  e.remove();
}
const WORKER = 'rt/llm/worker.js';
const SEMA = {
  type: 'object',
  properties: {
    kategori: { type: 'string', enum: ['MAAS', 'KIRA', 'FATURA', 'NAKIT_CEKIM', 'NAKIT_YATIRMA', 'HAVALE_GELEN', 'HAVALE_GIDEN', 'ALISVERIS', 'KREDI', 'VERGI'] },
    yon: { type: 'string', enum: ['gelir', 'gider'] },
    tutar: { type: 'integer', minimum: 0 },
  },
  required: ['kategori', 'yon', 'tutar'],
};

/** New client. ayar: like manifest.roller.llm; ek: extra assets {ad: Blob}; haric: asset names to leave out */
function yeni(ayar, ek, haric, kurEk) {
  const v = { ...gomulu, ...(ek || {}) };
  delete v[WORKER];
  for (const h of haric || []) delete v[h];
  return llmIstemci({ workerKod: gomulu[WORKER], varliklar: v, ayar, ...(kurEk || {}) });
}
// engine manager mock: the smallest version that speaks the worker protocol over the kernel's `gonder(op, args, sec)` channel
function sahteYonetici(ayar, ek) {
  const w = new Worker(URL.createObjectURL(gomulu[WORKER]));
  const bek = new Map();
  let n = 0;
  w.onmessage = (o) => {
    const m = o.data, b = bek.get(m.id);
    if (!b) return;
    if (m.ev === 'ilerleme') return void (b.sec.ilerleme && b.sec.ilerleme(m.veri));
    if (m.ev === 'parca') return void (b.sec.parca && b.sec.parca(m.veri));
    bek.delete(m.id);
    if (m.ev === 'bitti') b.coz(m.veri); else b.red(Object.assign(new Error(m.veri.mesaj), { kod: m.veri.kod }));
  };
  const gonder = (op, args, sec = {}) => new Promise((coz, red) => {
    const id = 'i' + (++n);
    bek.set(id, { coz, red, sec });
    if (sec.sinyal) sec.sinyal.addEventListener('abort', () => w.postMessage({ id: 'i' + (++n), op: 'iptal', args: { hedefId: id } }));
    w.postMessage({ id, op, args }, sec.transfer || []);
  });
  const tanim = llmMotorTanimi();
  const manifest = { surum: '1.0.0', roller: { llm: ayar } };
  const adlar = tanim.varliklar(manifest, { varlik: { var: (ad) => !!({ ...gomulu, ...ek })[ad] } });
  const varliklar = {};
  for (const k of Object.keys(adlar)) varliklar[k] = ({ ...gomulu, ...ek })[adlar[k]];
  const hazir = gonder('baslat', { varliklar, ayar: tanim.ayar(manifest) });
  return { hazir, adlar, llm: llmIstemci({ gonder: (op, a, s) => hazir.then(() => gonder(op, a, s)) }), kapat: () => w.terminate() };
}

window.__t = { gomulu, yeni, sahteYonetici, SEMA, cikarIstemi, semaOzeti, llmMotorTanimi, llm: null };

// ------------------------------------------------------------ small UI
let llm = null, durdurucu = null;
const yaz = (el, s) => { $(el).textContent = typeof s === 'string' ? s : JSON.stringify(s, null, 1); };
async function yukle() {
  if (llm) await llm.bosalt();
  const ek = {};
  const ayar = { n_ctx: +$('nctx').value || 2048 };
  const secilen = [...$('dosya').files];
  if (secilen.length) for (const f of secilen) ek['m/secilen/' + f.name] = f; // the worker reads the role (model/mmproj/lora) from the header
  else ayar.dosya = 'm/tiny-tr/model.gguf';
  const haric = secilen.length ? Object.keys(gomulu).filter((a) => a.endsWith('.gguf')) : [];
  llm = window.__t.llm = yeni(ayar, ek, haric);
  yaz('durum', 'loading…');
  try {
    const b = await llm.baslat({ ilerleme: (p) => yaz('durum', p.ileti || p.asama) });
    yaz('durum', b);
  } catch (e) { yaz('durum', 'ERROR: ' + e.message); llm = null; }
}
$('yukle').onclick = yukle;
$('bosalt').onclick = async () => { if (llm) { await llm.bosalt(); llm = null; yaz('durum', 'unloaded'); } };
$('olc').onclick = async () => { if (!llm) await yukle(); try { yaz('durum', await llm.olc()); } catch (e) { yaz('durum', 'ERROR: ' + e.message); } };
$('durdur').onclick = () => durdurucu && durdurucu.abort();
$('gonder').onclick = async () => {
  if (!llm) await yukle();
  if (!llm) return;
  yaz('cikti', '');
  durdurucu = new AbortController();
  const sec = { sinyal: durdurucu.signal, parca: (t) => { $('cikti').textContent += t; } };
  try {
    const g = $('gorsel').files[0];
    const r = g ? await llm.gor(g, $('girdi').value, sec) : await llm.sohbet([{ rol: 'kullanici', icerik: $('girdi').value }], sec);
    yaz('hiz', `${r.tokenSn} tokens/s · ${r.token.uretilen} token · ${r.sure.toplamMs} ms${r.iptal ? ' · stopped' : ''}`);
  } catch (e) { yaz('cikti', 'ERROR: ' + e.message); }
};
$('cikar').onclick = async () => {
  if (!llm) await yukle();
  if (!llm) return;
  try { yaz('cikti', await llm.cikar($('girdi').value, SEMA)); } catch (e) { yaz('cikti', 'ERROR: ' + e.message); }
};
yaz('durum', 'Ready. Embedded assets: ' + Object.keys(gomulu).map((a) => `${a} (${(gomulu[a].size / 1e6).toFixed(2)} MB)`).join(', '));
window.__hazir = true;
