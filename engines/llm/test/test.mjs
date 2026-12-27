#!/usr/bin/env node
// End-to-end tests of the LLM engine: Chromium, file://, network off, zero external requests.
// usage: node test/test.mjs [--buyuk] [--yalniz=name,name]      (first: node build.mjs)
//   --buyuk : speed and vision tests with a random-weight SmolLM2-135M-shaped model + mmproj (not in the repository; generate them into
//             test/models with tools/make_models.sh --buyuk, which needs python3 with gguf + numpy and access to github.com)
import fs from 'node:fs';
import path from 'node:path';
import { sayfaAc, HERE } from './ortak.mjs';

const BUYUK = process.argv.includes('--buyuk');
const yalniz = (process.argv.find((a) => a.startsWith('--yalniz=')) || '').slice(9).split(',').filter(Boolean);
// reference outputs of the trained toy model (computed with the Python implementation it was trained with)
const ref = JSON.parse(fs.readFileSync(path.join(HERE, '../../../models/dev-src/tiny-tr.ref.json'), 'utf8'));
if (!fs.existsSync(path.join(HERE, 'out/test.html'))) {
  console.error('test/out/test.html not found: run "node build.mjs && node test/build-test.mjs" first (or simply "npm test").');
  process.exit(1);
}
if (BUYUK && !fs.existsSync(path.join(HERE, 'models/rand-135m-q4_k.gguf'))) {
  console.error('--buyuk needs test/models/rand-135m-q4_k.gguf and rand-mmproj-q8.gguf (not in the repository): generate them with tools/make_models.sh --buyuk');
  process.exit(1);
}
const { tarayici, sayfa, disIstek, hatalar } = await sayfaAc();
sayfa.setDefaultTimeout(900000);

const sonuclar = [];
let gecen = 0, kalan = 0;
function kontrol(ad, kosul, ayrinti) {
  if (kosul) gecen++; else kalan++;
  sonuclar.push({ ad, gecti: !!kosul, ayrinti });
  console.log(`${kosul ? 'PASS  ' : 'FAIL  '} ${ad}${ayrinti !== undefined ? '  ' + (typeof ayrinti === 'string' ? ayrinti : JSON.stringify(ayrinti)) : ''}`);
}
async function bolum(ad, fn) {
  if (yalniz.length && !yalniz.includes(ad)) return;
  console.log(`\n== ${ad}`);
  const t0 = Date.now();
  try { await fn(); } catch (e) { kontrol(ad + ' (unexpected error)', false, String(e.message || e).slice(0, 600)); }
  console.log(`   (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
const TINY = { dosya: 'm/tiny-tr/model.gguf', n_ctx: 128 };

await bolum('yukleme', async () => {
  const r = await sayfa.evaluate(async (ayar) => {
    const llm = (window.L = __t.yeni(ayar));
    const asamalar = [];
    const b = await llm.baslat({ ilerleme: (p) => asamalar.push(p.asama) });
    return { b, asamalar };
  }, TINY);
  kontrol('tiny-tr loaded (JSPI path)', r.b.yuklu && r.b.mod === 'uretim' && !r.b.uyumlu && r.b.ortam.jspi, { yuklemeMs: r.b.yuklemeMs, n_ctx: r.b.n_ctx, libllama: r.b.libllama, sablonYuku: r.b.sablonYuku });
  kontrol('single thread, no cross-origin isolation', r.b.isParcacigi === 1 && r.b.ortam.capraz === false);
  kontrol('progress stages arrived', r.asamalar.includes('model') && r.asamalar.at(-1) === 'hazir', r.asamalar.join('>'));
});

await bolum('sohbet', async () => {
  const r = await sayfa.evaluate(async (ornekler) => {
    const satirlar = [];
    for (const s of ornekler) {
      const kullanici = s.prompt.replace(/^İşlem: /, '').replace(/\nSonuç:$/, '');
      const parcalar = [];
      const o = await L.sohbet([{ rol: 'kullanici', icerik: kullanici }], { sicaklik: 0, azamiToken: 60, onbellek: false, parca: (t) => parcalar.push(t) });
      satirlar.push({ ayni: o.metin === s.python_greedy, parca: parcalar.length, birlesik: parcalar.join('') === o.metin, tokenSn: o.tokenSn, bitis: o.bitis });
    }
    return satirlar;
  }, ref.samples);
  kontrol(`GGUF template + temperature 0: same output as the Python reference`, r.every((x) => x.ayni), `${r.filter((x) => x.ayni).length}/${r.length}`);
  kontrol('streaming: chunks arrived and their concatenation equals the result text', r.every((x) => x.parca > 5 && x.birlesik), `average ${Math.round(r.reduce((s, x) => s + x.parca, 0) / r.length)} chunks`);
  kontrol('tokenSn reported', r.every((x) => x.tokenSn > 0), `${Math.round(Math.min(...r.map((x) => x.tokenSn)))}-${Math.round(Math.max(...r.map((x) => x.tokenSn)))} token/sn`);
  const s = await sayfa.evaluate(async () => {
    const a = await L.sohbet([{ rol: 'kullanici', icerik: 'kira ödemesi 1500 tl' }], { sicaklik: 0, azamiToken: 5 });
    const b = await L.sohbet([{ rol: 'kullanici', icerik: 'xq zzz' }], { sicaklik: 4, tohum: 1, azamiToken: 40, onbellek: false });
    const c = await L.sohbet([{ rol: 'kullanici', icerik: 'xq zzz' }], { sicaklik: 4, tohum: 2, azamiToken: 40, onbellek: false });
    return { a, b: b.metin, c: c.metin };
  });
  kontrol('azamiToken is applied (bitis = uzunluk)', s.a.bitis === 'uzunluk' && s.a.token.uretilen === 5, { uretilen: s.a.token.uretilen, bitis: s.a.bitis });
  kontrol('temperature > 0 and a different seed → different output', s.b !== s.c, { b: s.b.slice(0, 30), c: s.c.slice(0, 30) });
});

await bolum('iptal', async () => {
  const r = await sayfa.evaluate(async () => {
    // long generation without a grammar: ignore eos
    const ctrl = new AbortController();
    let n = 0, tIptal = 0;
    const t0 = performance.now();
    const p = L.sohbet([{ rol: 'kullanici', icerik: 'maaş' }], { sicaklik: 1, azamiToken: 60, ham: { ignore_eos: true }, sinyal: ctrl.signal, parca: () => { if (++n === 8) { tIptal = performance.now(); ctrl.abort(); } } });
    const o = await p;
    const gecikme = performance.now() - tIptal;
    const sonra = await L.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { sicaklik: 0, azamiToken: 60 });
    // cancel while queued: the second job must fail without ever starting
    const c2 = new AbortController();
    const uzun = L.sohbet([{ rol: 'kullanici', icerik: 'fatura' }], { sicaklik: 1, azamiToken: 40, ham: { ignore_eos: true } });
    const siradaki = L.sohbet([{ rol: 'kullanici', icerik: 'kira' }], { azamiToken: 40, sinyal: c2.signal }).then((x) => ({ x }), (e) => ({ kod: e.kod, ad: e.name }));
    c2.abort();
    const [u, sr] = [await uzun, await siradaki];
    // cancel during extraction → error (no half object is returned)
    const c3 = new AbortController();
    let m = 0;
    const ck = await L.cikar('Giden EFT Ayşe Kaya 3.250 TL', __t.SEMA, { mesajlar: [{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], sinyal: c3.signal, parca: () => { if (++m === 4) c3.abort(); } }).then((x) => ({ x }), (e) => ({ kod: e.kod, ad: e.name }));
    return { iptal: o.iptal, bitis: o.bitis, uretilen: o.token.uretilen, metinUz: o.metin.length, gecikme, toplam: performance.now() - t0, sonra: sonra.metin, u: u.token.uretilen, sr, ck };
  });
  kontrol('cancel mid-stream: resolves with the partial text (iptal:true)', r.iptal === true && r.bitis === 'iptal' && r.metinUz > 0 && r.metinUz < 60, { karakter: r.metinUz, iptalGecikmesiMs: Math.round(r.gecikme) });
  kontrol('the engine is usable after a cancel', r.sonra === '{"kategori":"HAVALE_GIDEN","yon":"gider","tutar":3250}', r.sonra);
  kontrol('a queued job fails with IPTAL/AbortError when cancelled, the running job is unaffected', r.sr.kod === 'IPTAL' && r.sr.ad === 'AbortError' && r.u === 40, r.sr);
  kontrol('cancelling cikar raises an error (IPTAL)', r.ck.kod === 'IPTAL', r.ck);
});

await bolum('cikar', async () => {
  const r = await sayfa.evaluate(async (ornekler) => {
    // the context of tiny-tr is 128 character-tokens: a long system prompt does not fit (and its template ignores the system message) → short instruction, no summary
    const km = (t, ek) => ({ mesajlar: [{ rol: 'kullanici', icerik: t }], ...ek });
    const satirlar = [];
    for (const s of ornekler) {
      const kullanici = s.prompt.replace(/^İşlem: /, '').replace(/\nSonuç:$/, '');
      const o = await L.cikar(kullanici, __t.SEMA, km(kullanici));
      satirlar.push({ o, beklenen: JSON.parse(s.expected) });
    }
    // even at a high temperature every output must be parseable and conform to the schema
    const E = __t.SEMA.properties;
    let gecerli = 0, uygun = 0;
    const N = 25;
    const farkli = new Set();
    for (let i = 0; i < N; i++) {
      const a = await L.cikarAyrinti('', __t.SEMA, km('xq zzz ' + i + ' ??? 12', { sicaklik: 2, tohum: i + 1, azamiToken: 60 }));
      if (a.nesne && typeof a.nesne === 'object') gecerli++;
      if (E.kategori.enum.includes(a.nesne.kategori) && E.yon.enum.includes(a.nesne.yon) && Number.isInteger(a.nesne.tutar) && a.nesne.tutar >= 0) uygun++;
      farkli.add(a.ham);
    }
    // nested schema + array + optional field
    const sema2 = { type: 'object', properties: { islemler: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'object', properties: { ad: { type: 'string', maxLength: 6 }, onay: { type: 'boolean' } }, required: ['ad', 'onay'] } }, not: { type: 'string', maxLength: 4 } }, required: ['islemler'] };
    const ic = await L.cikarAyrinti('', sema2, km('abc', { sicaklik: 1.5, tohum: 3, azamiToken: 60 }));
    // cut at the token limit → repair path
    const kesik = await L.cikarAyrinti('', __t.SEMA, km('Giden EFT Ayşe Kaya 3.250 TL', { azamiToken: 12 }));
    // the default prompt (instruction + field summary) does not fit a 128-token context: the system message is shortened / dropped, the input is kept, the result still conforms to the schema
    const dar = await L.cikarAyrinti('kira hasan kılıç ekim 169811 tl', __t.SEMA, { ornekler: [{ metin: 'kira 100 tl', cikti: { kategori: 'KIRA', yon: 'gider', tutar: 100 } }] });
    const ozet = __t.semaOzeti(sema2);
    const istem = __t.cikarIstemi('METİN', __t.SEMA, { talimat: 'Banka işlemini sınıflandır.', ornekler: [{ metin: 'kira 100 tl', cikti: { kategori: 'KIRA', yon: 'gider', tutar: 100 } }] });
    return { dar: { nesne: dar.nesne, baglam: dar.baglam }, satirlar, gecerli, uygun, N, farkli: farkli.size, ic: { nesne: ic.nesne, ham: ic.ham, bitis: ic.bitis }, kesik: { nesne: kesik.nesne, ham: kesik.ham, onarildi: kesik.onarildi, yeniden: kesik.yenidenDenendi, eksik: kesik.eksik, bitis: kesik.bitis }, ozet, istem };
  }, ref.samples);
  const dogru = r.satirlar.filter((x) => JSON.stringify(x.o) === JSON.stringify(x.beklenen)).length;
  // Note: the tiny-tr template ignores the system message, so the prompt prefix never reaches the model and the result depends on the user text only.
  kontrol('cikar: expected object on the trained toy model', dogru === r.satirlar.length, `${dogru}/${r.satirlar.length}`);
  kontrol('cikar: temperature 2.0, nonsense input → always valid JSON that conforms to the schema', r.gecerli === r.N && r.uygun === r.N, `${r.gecerli}/${r.N} valid, ${r.uygun}/${r.N} conform to the schema, ${r.farkli} distinct outputs`);
  const ic = r.ic.nesne;
  kontrol('cikar: nested array/object schema', Array.isArray(ic.islemler) && ic.islemler.length >= 1 && ic.islemler.length <= 2 && ic.islemler.every((x) => typeof x.ad === 'string' && typeof x.onay === 'boolean'), r.ic.ham.slice(0, 120));
  kontrol('cikar: output cut at the token limit still returns an object', r.kesik.nesne && typeof r.kesik.nesne === 'object' && 'kategori' in r.kesik.nesne && 'tutar' in r.kesik.nesne, r.kesik);
  kontrol('cikar: when the default prompt does not fit a narrow context the system message/examples are shortened and the input is kept', r.dar.nesne.kategori === 'KIRA' && r.dar.nesne.tutar === 169811 && r.dar.baglam.sistemKirpildi === true, r.dar);
  kontrol('semaOzeti / cikarIstemi format', r.ozet.includes('- islemler: liste<nesne>') && r.ozet.includes('  - ad: metin') && r.ozet.includes('(isteğe bağlı)') && r.istem.length === 4 && r.istem[0].rol === 'sistem' && r.istem[0].icerik.includes('- kategori: MAAS | KIRA | ') && r.istem[0].icerik.includes('- tutar: tam sayı (>= 0)') && r.istem[2].rol === 'asistan' && r.istem[3].icerik === 'METİN', r.istem[0].icerik.replace(/\n/g, ' ⏎ ').slice(0, 230));
});

await bolum('onbellek', async () => {
  const r = await sayfa.evaluate(async () => {
    const m1 = [{ rol: 'kullanici', icerik: 'kira 5 tl' }];
    const a = await L.sohbet(m1, { sicaklik: 0, azamiToken: 12, onbellekAnahtar: 'deneme' });
    // continuation of the same conversation: the previous prompt + reply stay as the prefix
    const b = await L.sohbet([...m1, { rol: 'asistan', icerik: a.metin }, { rol: 'kullanici', icerik: 'kira 100 tl' }], { sicaklik: 0, azamiToken: 12, onbellekAnahtar: 'deneme' });
    const kapali = await L.sohbet([...m1, { rol: 'asistan', icerik: a.metin }, { rol: 'kullanici', icerik: 'kira 100 tl' }], { sicaklik: 0, azamiToken: 12, onbellek: false });
    // two different prefixes alternating: slot snapshots
    const A = [{ rol: 'kullanici', icerik: 'Turkcell Telefon Faturası 105.567 Try' }, { rol: 'asistan', icerik: 'x' }];
    const B = [{ rol: 'kullanici', icerik: 'kredi kartı borcu ödeme 94600 try' }, { rol: 'asistan', icerik: 'y' }];
    const tur = [];
    for (let i = 0; i < 3; i++) {
      const ra = await L.sohbet([...A, { rol: 'kullanici', icerik: 'kira ' + i }], { sicaklik: 0, azamiToken: 8, onbellekAnahtar: 'A' });
      const rb = await L.sohbet([...B, { rol: 'kullanici', icerik: 'maaş ' + i }], { sicaklik: 0, azamiToken: 8, onbellekAnahtar: 'B' });
      tur.push({ a: ra.token, b: rb.token });
    }
    // completion without a template + GBNF grammar
    const gb = [];
    for (let i = 0; i < 5; i++) gb.push((await L.tamamla('karar', { dilbilgisi: 'root ::= "KARAR: " ("ONAY" | "RED" | "INCELE") " SKOR: " [0-9] [0-9]', sicaklik: 1.5, tohum: i + 1, azamiToken: 30, onbellek: false })).metin);
    const d = await L.durum();
    return { gb, a: a.token, b: b.token, kapali: kapali.token, tur, onbellek: d.onbellek };
  });
  kontrol('prompt cache across turns: the previous prompt was not re-evaluated on the second turn', r.b.onbellekten >= r.a.istem && r.b.islenen < r.b.istem, { ilk: r.a, ikinci: r.b });
  kontrol('onbellek:false → the prefix is re-evaluated', r.kapali.onbellekten === 0 && r.kapali.islenen === r.kapali.istem, r.kapali);
  kontrol('tamamla + GBNF grammar: every output matches the pattern', r.gb.every((x) => /^KARAR: (ONAY|RED|INCELE) SKOR: \d\d$/.test(x)), r.gb);
  const son = r.tur.at(-1);
  kontrol('two alternating prefixes: the slot snapshot is restored, the prefix comes from the cache', son.a.geriYuklenen > 0 && son.b.geriYuklenen > 0 && son.a.onbellekten >= 40 && son.b.onbellekten >= 36, { sonTur: son, onbellek: r.onbellek });
});

await bolum('baglam', async () => {
  const r = await sayfa.evaluate(async () => {
    // n_ctx = 128 character-tokens. Each turn is ~25-30 tokens; 10 turns do not fit.
    const mesajlar = [];
    const gecmis = [];
    for (let i = 0; i < 10; i++) {
      mesajlar.push({ rol: 'kullanici', icerik: 'kira ' + (100 + i) + ' tl' });
      const o = await L.sohbet(mesajlar, { sicaklik: 0, azamiToken: 20, onbellekAnahtar: 'uzun' });
      mesajlar.push({ rol: 'asistan', icerik: o.metin });
      gecmis.push({ atilan: o.baglam.atilanIleti, istem: o.token.istem, onbellekten: o.token.onbellekten, bitis: o.bitis });
    }
    const uzunMetin = 'kira ödemesi '.repeat(40) + ' 500 tl';
    const tek = await L.sohbet([{ rol: 'kullanici', icerik: uzunMetin }], { sicaklik: 0, azamiToken: 30 });
    const n = await L.tokenSay(uzunMetin);
    return { gecmis, tek: { baglam: tek.baglam, token: tek.token, bitis: tek.bitis }, n };
  });
  kontrol('long conversation: old turns are dropped, the prompt fits the context, no error', r.gecmis.at(-1).atilan > 0 && r.gecmis.every((g) => g.istem + 20 <= 128), r.gecmis.map((g) => `${g.atilan}/${g.istem}/${g.onbellekten}`).join(' '));
  // (remembering the cut position is tested at a realistic context size in the 'buyuk-hiz' section; a single turn fits the 128-token context)
  kontrol(`single message longer than the context (${r.n} tokens) is trimmed`, r.tek.baglam.kirpildi === true && r.tek.token.istem + 30 <= 128, r.tek);
});

await bolum('olcum', async () => {
  const r = await sayfa.evaluate(async () => ({ o: await L.olc({ istemToken: 64, uretimToken: 32 }), d: await L.durum() }));
  kontrol('olc: prompt and generation tokens/s', r.o.istemTokSn > 0 && r.o.uretimTokSn > 0 && r.o.uretimToken === 32 && r.o.istemToken >= 60, r.o);
  kontrol('durum().sonHiz is filled in', r.d.sonHiz && r.d.sonHiz.uretimTokSn > 0, r.d.sonHiz);
});

await bolum('bosalt', async () => {
  const r = await sayfa.evaluate(async () => {
    const once = await L.durum();
    await L.bosalt();
    const sonra = await L.durum();
    // reuse: the client reopens the engine by itself
    const o = await L.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { sicaklik: 0, azamiToken: 60 });
    return { once: once.yuklu, sonra: sonra.yuklu, metin: o.metin };
  });
  kontrol('bosalt → yuklu:false; reopened on the next call', r.once === true && r.sonra === false && r.metin.includes('HAVALE_GIDEN'), r);
});

await bolum('yonetici', async () => {
  // Mock of the kernel's engine manager: llmMotorTanimi() + a gonder channel; the settings may also arrive shaped like the kernel default
  const r = await sayfa.evaluate(async (ayar) => {
    const y = __t.sahteYonetici(ayar, {});
    const b = await y.hazir;
    const parca = [];
    const s = await y.llm.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { sicaklik: 0, azamiToken: 60, parca: (t) => parca.push(t) });
    const c = await y.llm.cikar('', __t.SEMA, { mesajlar: [{ rol: 'kullanici', icerik: 'kira hasan kılıç ekim 169811 tl' }] });
    // bosalt over the manager channel: the model is evicted from memory, the worker reloads it by itself on the next job
    await y.llm.bosalt();
    const d1 = await y.llm.durum();
    const s2 = await y.llm.sohbet([{ rol: 'kullanici', icerik: 'Su Faturası Şubat 80 Tl' }], { sicaklik: 0, azamiToken: 60 });
    const d2 = await y.llm.durum();
    y.kapat();
    // raw protocol + the kernel's default settings {roller, surum}
    const w = new Worker(URL.createObjectURL(__t.gomulu['rt/llm/worker.js']));
    const olaylar = [];
    const bekle = (id) => new Promise((coz) => w.addEventListener('message', function f(o) { olaylar.push(o.data.ev); if (o.data.id === id && (o.data.ev === 'bitti' || o.data.ev === 'hata')) { w.removeEventListener('message', f); coz(o.data); } }));
    w.postMessage({ id: 1, op: 'baslat', args: { varliklar: { 'rt/llm/wllama.wasm': __t.gomulu['rt/llm/wllama.wasm'], 'm/tiny-tr/model.gguf': __t.gomulu['m/tiny-tr/model.gguf'] }, ayar: { surum: '1.0.0', roller: { llm: ayar, embed: {} } } } });
    const b2 = await bekle(1);
    w.postMessage({ id: 2, op: 'yok-boyle-op', args: {} });
    const h = await bekle(2);
    w.postMessage({ id: 3, op: 'sohbet', args: { mesajlar: [{ rol: 'kullanici', icerik: 'kira 5 tl' }], secenek: { sicaklik: 0, azamiToken: 8 } } });
    const s3 = await bekle(3);
    w.terminate();
    return { bos: { d1: [d1.yuklu, d1.bosaltildi], s2: s2.metin, d2: d2.yuklu }, adlar: Object.keys(y.adlar), b: b.yuklu, s: s.metin, parca: parca.length, c, b2: { ev: b2.ev, n_ctx: b2.veri.n_ctx }, h: h.veri, s3: s3.ev, olaylar: [...new Set(olaylar)] };
  }, TINY);
  kontrol('llmMotorTanimi: wasm + (if present) compat wasm + model names', r.adlar.includes('rt/llm/wllama.wasm') && r.adlar.includes('rt/llm/wllama-compat.wasm') && r.adlar.includes('m/tiny-tr/model.gguf'), r.adlar);
  kontrol('sohbet + cikar over the gonder channel (engine manager)', r.b && r.s.includes('HAVALE_GIDEN') && r.parca > 5 && r.c.kategori === 'KIRA' && r.c.tutar === 169811, { c: r.c });
  kontrol('bosalt over the manager channel → automatic reload on the next job', r.bos.d1[0] === false && r.bos.d1[1] === true && r.bos.s2.includes('FATURA') && r.bos.d2 === true, r.bos);
  kontrol('raw protocol: {id, ev, veri}; settings are also accepted as {roller:{llm}}', r.b2.ev === 'bitti' && r.b2.n_ctx === 128 && r.s3 === 'bitti' && r.olaylar.includes('ilerleme') && r.olaylar.includes('parca'), r.olaylar);
  kontrol('unknown op → Turkish error', r.h.kod === 'LLM_OP' && /tanımıyor/.test(r.h.mesaj), r.h);
});

await bolum('gomme', async () => {
  const r = await sayfa.evaluate(async (ayar) => {
    const g = __t.yeni({ ...ayar, mod: 'gomme' });
    const b = await g.baslat();
    const v = await g.gom(['kira ödemesi 100 tl', 'kira ödemesi 120 tl', 'Turkcell fatura', 'x'.repeat(400)]);
    const tek = await g.gom('kira ödemesi 100 tl');
    const ay = await g.gom(['kira'], { ayrinti: true });
    const norm = v.map((x) => Math.hypot(...x));
    const cos = (a, c) => a.reduce((s, x, i) => s + x * c[i], 0);
    const sohbetHata = await g.sohbet([{ rol: 'kullanici', icerik: 'a' }]).then(() => null, (e) => ({ kod: e.kod, mesaj: e.message }));
    const o = await g.olc({ istemToken: 64 });
    await g.bosalt();
    const uretimde = await L.gom(['a']).then(() => null, (e) => ({ kod: e.kod, mesaj: e.message }));
    return { mod: b.mod, tur: v.map((x) => x.constructor.name), boyut: v.map((x) => x.length), norm, ayniMi: cos(v[0], tek[0]), yakin: cos(v[0], v[1]), uzak: cos(v[0], v[2]), sonlu: v.every((x) => x.every(Number.isFinite)), ay: { boyut: ay.boyut, token: ay.token, tokenSn: ay.tokenSn }, sohbetHata, o, uretimde };
  }, TINY);
  kontrol('embedding mode: Float32Array[], L2-normalised, finite', r.mod === 'gomme' && r.tur.every((t) => t === 'Float32Array') && r.boyut.every((b) => b === 96) && r.sonlu && r.norm.every((n) => Math.abs(n - 1) < 1e-3), { boyut: r.boyut[0], norm: r.norm.map((n) => +n.toFixed(4)) });
  kontrol('embedding: same text gives the same vector; text longer than the context is trimmed and embedded', r.ayniMi > 0.9999 && r.boyut.length === 4, { ayni: r.ayniMi, benzer: +r.yakin.toFixed(3), farkli: +r.uzak.toFixed(3) });
  kontrol('sohbet in embedding mode → Turkish LLM_MOD error; gom in generation mode → LLM_MOD', r.sohbetHata && r.sohbetHata.kod === 'LLM_MOD' && r.uretimde && r.uretimde.kod === 'LLM_MOD', r.sohbetHata);
  kontrol('olc in embedding mode', r.o.mod === 'gomme' && r.o.istemTokSn > 0, r.o);
});

await bolum('lora', async () => {
  const r = await sayfa.evaluate(async (ayar) => {
    const soru = [{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }];
    const sec = { sicaklik: 0, azamiToken: 40, onbellek: false };
    const taban = (await L.sohbet(soru, sec)).metin;
    const l = __t.yeni({ ...ayar, lora: { dosya: 'm/tiny-tr/lora.gguf', olcek: 1 } });
    const b = await l.baslat();
    const acik = (await l.sohbet(soru, sec)).metin;
    const kapali = (await l.sohbet(soru, { ...sec, loraOlcek: [0] })).metin;
    const yeniden = (await l.sohbet(soru, sec)).metin;
    await l.bosalt();
    const yok = await __t.yeni({ ...ayar, lora: 'm/yok/lora.gguf' }).baslat().then(() => null, (e) => ({ kod: e.kod, mesaj: e.message }));
    return { lora: b.lora, taban, acik, kapali, yeniden, yok };
  }, TINY);
  kontrol('LoRA adapter loaded and changed the output', r.lora.length === 1 && r.acik !== r.taban, { taban: r.taban.slice(0, 40), lorali: r.acik.slice(0, 40) });
  kontrol('per-request loraOlcek:[0] → base model output; active again afterwards', r.kapali === r.taban && r.yeniden === r.acik, { kapali: r.kapali.slice(0, 40) });
  kontrol('missing LoRA file → Turkish error', r.yok && r.yok.kod === 'LLM_VARLIK_YOK', r.yok);
});

await bolum('uyumlu', async () => {
  const r = await sayfa.evaluate(async (ayar) => {
    const soru = [{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }];
    // (1) JSPI hidden + compat wasm present → asyncify build
    const u = __t.yeni({ ...ayar, jspiGizle: true });
    const b1 = await u.baslat();
    const s1 = await u.sohbet(soru, { sicaklik: 0, azamiToken: 60 });
    const c1 = await u.cikar('', __t.SEMA, { mesajlar: [{ rol: 'kullanici', icerik: 'kira hasan kılıç ekim 169811 tl' }] });
    const o1 = await u.olc({ istemToken: 64, uretimToken: 32 });
    await u.bosalt();
    // (2) JSPI hidden + NO compat wasm → main wasm, synchronous file reads
    const a = __t.yeni({ ...ayar, jspiGizle: true }, {}, ['rt/llm/wllama-compat.wasm']);
    const b2 = await a.baslat();
    const s2 = await a.sohbet(soru, { sicaklik: 0, azamiToken: 60 });
    await a.bosalt();
    return { b1: { uyumlu: b1.uyumlu, jspi: b1.ortam.jspi, yuklemeMs: b1.yuklemeMs }, s1: s1.metin, hiz1: s1.tokenSn, c1, o1: { istem: o1.istemTokSn, uretim: o1.uretimTokSn }, b2: { uyumlu: b2.uyumlu, jspi: b2.ortam.jspi, asenkron: b2.asenkronDosya }, s2: s2.metin, hiz2: s2.tokenSn };
  }, TINY);
  const beklenen = '{"kategori":"HAVALE_GIDEN","yon":"gider","tutar":3250}';
  kontrol('JSPI hidden + compat wasm → the compat (asyncify) build runs, same output', r.b1.uyumlu === true && r.b1.jspi === false && r.s1 === beklenen && r.c1.kategori === 'KIRA', { ...r.b1, tokenSn: r.hiz1, olc: r.o1 });
  kontrol('JSPI hidden + no compat wasm → the main wasm runs with synchronous reads', r.b2.uyumlu === false && r.b2.jspi === false && r.b2.asenkron === false && r.s2 === beklenen, { ...r.b2, tokenSn: r.hiz2 });
});

await bolum('hatalar', async () => {
  const r = await sayfa.evaluate(async () => {
    const yakala = (p) => p.then(() => null, (e) => ({ kod: e.kod, mesaj: e.message }));
    const modelYok = await yakala(__t.yeni({ dosya: 'm/yok/model.gguf' }).baslat());
    const hicYok = await yakala(__t.yeni({}, {}, ['m/tiny-tr/model.gguf', 'm/tiny-tr/lora.gguf']).baslat());
    const wasmYok = await yakala(__t.yeni({ dosya: 'm/tiny-tr/model.gguf' }, {}, ['rt/llm/wllama.wasm', 'rt/llm/wllama-compat.wasm']).baslat());
    const bozuk = await yakala(__t.yeni({ dosya: 'm/bozuk.gguf' }, { 'm/bozuk.gguf': new Blob([new Uint8Array(5000)]) }).baslat());
    const gorselYok = await yakala(L.gor(new Blob([new Uint8Array(10)], { type: 'image/png' }), 'ne var?'));
    // no mmproj + oku given → OCR + sohbet fallback path (oku is mocked here)
    const yedekli = __t.yeni({ dosya: 'm/tiny-tr/model.gguf', n_ctx: 128 }, {}, [], { oku: async () => ({ metin: 'kira 100 tl' }) });
    const yedek = await yedekli.gor(new Blob([new Uint8Array(10)], { type: 'image/png' }), 'x', { sicaklik: 0, azamiToken: 50, sistem: 'a' });
    // image path selection (added during the real-model round): oto / ocr / unknown path; OCR cache; is the repeat penalty really applied
    let okuSay = 0;
    const uzun = 'HESAP EKSTRESİ Müşteri KEMAL AKSOY Son bakiye 12.843,75 TL';
    const yollu = __t.yeni({ dosya: 'm/tiny-tr/model.gguf', n_ctx: 128 }, {}, [], { oku: async () => { okuSay++; return { metin: uzun }; } });
    const gBlob = new Blob([new Uint8Array(10)], { type: 'image/png' });
    const yOto = await yollu.gor(gBlob, 'x', { sicaklik: 0, azamiToken: 8 });
    const yOcr = await yollu.gor(gBlob, 'y', { sicaklik: 0, azamiToken: 8, yol: 'ocr' });
    const yIkisi = await yollu.gor(gBlob, 'y', { sicaklik: 0, azamiToken: 8, yol: 'ikisi' });       // no mmproj → answers from the OCR text
    const yKotu = await yakala(yollu.gor(gBlob, 'x', { yol: 'sihir' }));
    const ySohbet = await yollu.sohbet([{ rol: 'kullanici', icerik: 'bu ne', gorseller: [gBlob] }], { sicaklik: 0, azamiToken: 8 });
    const yollar = { oto: yOto.yol, ocr: yOcr.yol, ikisi: yIkisi.yol, kotu: yKotu, sohbet: ySohbet.yol, sohbetOkunan: ySohbet.okunan, okuSay };
    await yollu.bosalt();
    const cezasiz = await L.sohbet([{ rol: 'kullanici', icerik: 'kira kira kira kira' }], { sicaklik: 0, azamiToken: 24, onbellek: false });
    const cezali = await L.sohbet([{ rol: 'kullanici', icerik: 'kira kira kira kira' }], { sicaklik: 0, azamiToken: 24, onbellek: false, tekrarCezasi: 3, tekrarPencere: 64 });
    yollar.ceza = { cezasiz: cezasiz.metin, cezali: cezali.metin };
    await yedekli.bosalt();
    const rolYok = await yakala(L.sohbet([{ rol: 'patron', icerik: 'a' }]));
    const semaKotu = await yakala(L.cikar('a', { type: 'object', properties: { a: { type: 'string', pattern: '(((' } }, required: ['a'] }, { mesajlar: [{ rol: 'kullanici', icerik: 'a' }] }));
    const sonra = await L.sohbet([{ rol: 'kullanici', icerik: 'kira 5 tl' }], { sicaklik: 0, azamiToken: 8 });
    // model without a name: assets with a .gguf extension are classified from the header (model + lora)
    const oto = __t.yeni({ n_ctx: 128 });
    const ob = await oto.baslat();
    await oto.bosalt();
    return { yollar, yedek: { yol: yedek.yol, okunan: yedek.okunan, metin: yedek.metin, okumaMs: yedek.sure.okumaMs }, modelYok, hicYok, wasmYok, bozuk, gorselYok, rolYok, semaKotu, sonra: sonra.metin.length, oto: { lora: ob.lora.map((l) => l.ad), mod: ob.mod } };
  });
  kontrol('no model file → LLM_VARLIK_YOK', r.modelYok && r.modelYok.kod === 'LLM_VARLIK_YOK', r.modelYok);
  kontrol('no GGUF at all → LLM_MODEL_YOK (clear Turkish message)', r.hicYok && r.hicYok.kod === 'LLM_MODEL_YOK', r.hicYok);
  kontrol('no wasm → LLM_CALISMA_ZAMANI_YOK', r.wasmYok && r.wasmYok.kod === 'LLM_CALISMA_ZAMANI_YOK', r.wasmYok);
  kontrol('corrupt GGUF → LLM_MODEL_BOZUK', r.bozuk && r.bozuk.kod === 'LLM_MODEL_BOZUK', r.bozuk);
  kontrol('gor without an mmproj → LLM_GORSEL_YOK', r.gorselYok && r.gorselYok.kod === 'LLM_GORSEL_YOK', r.gorselYok);
  kontrol('gor fallback path: no mmproj + oku() present → OCR text + sohbet (yol: ocr)', r.yedek.yol === 'ocr' && r.yedek.okunan === 'kira 100 tl' && r.yedek.metin.length > 0, r.yedek);
  kontrol('gor path: oto (enough OCR text) → ocr; yol:ocr → ocr; yol:ikisi without an mmproj → ocr; unknown path → LLM_GIRDI', r.yollar.oto === 'ocr' && r.yollar.ocr === 'ocr' && r.yollar.ikisi === 'ocr' && r.yollar.kotu && r.yollar.kotu.kod === 'LLM_GIRDI', r.yollar);
  kontrol('chat with images: the OCR text is appended to the messages (yol: ocr); OCR runs once for the same Blob (cache)', r.yollar.sohbet === 'ocr' && /KEMAL AKSOY/.test(r.yollar.sohbetOkunan) && r.yollar.okuSay === 1, { okuSay: r.yollar.okuSay });
  kontrol('tekrarCezasi reaches the server (repeat_penalty): output with the penalty differs from output without it', r.yollar.ceza.cezasiz !== r.yollar.ceza.cezali, r.yollar.ceza);
  kontrol('unknown role → LLM_GIRDI', r.rolYok && r.rolYok.kod === 'LLM_GIRDI', r.rolYok);
  kontrol('problematic schema (invalid pattern): either an object or an LLM_ error; the engine keeps working', (r.semaKotu === null || /LLM_/.test(r.semaKotu.kod)) && r.sonra > 0, r.semaKotu || 'an object was returned (llama.cpp interpreted the pattern loosely)');
  kontrol('unnamed load: GGUF roles from the header (model + LoRA)', r.oto.mod === 'uretim' && r.oto.lora.length === 1, r.oto);
});

if (BUYUK) {
  const M = path.join(HERE, 'models');
  await bolum('buyuk-hiz', async () => {
    await sayfa.setInputFiles('#dosya', [path.join(M, 'rand-135m-q4_k.gguf')]);
    const r = await sayfa.evaluate(async () => {
      const f = document.getElementById('dosya').files[0];
      const B = (window.B = __t.yeni({ dosya: 'm/x/model.gguf', n_ctx: 2048 }, { 'm/x/model.gguf': f }));
      const b = await B.baslat();
      const olcumler = [];
      for (let i = 0; i < 2; i++) olcumler.push(await B.olc({ istemToken: 200, uretimToken: 48 }));
      // chat template (chatml) + context trimming + cache, at a realistic size
      const uzun = 'Hesap hareketi: 12.03.2024 EFT 3.250,00 TL Ayşe Kaya kira ödemesi. '.repeat(12);
      const m = [{ rol: 'sistem', icerik: 'Sen yardımcı bir asistansın.' }];
      const turlar = [];
      for (let i = 0; i < 14; i++) {
        m.push({ rol: 'kullanici', icerik: 'Soru ' + i * 7919 + ': ' + uzun });
        const o = await B.sohbet(m, { azamiToken: 6, sicaklik: 0, ham: { ignore_eos: true } });
        m.push({ rol: 'asistan', icerik: o.metin });
        turlar.push({ istem: o.token.istem, onbellekten: o.token.onbellekten, islenen: o.token.islenen, atilan: o.baglam.atilanIleti, ms: o.sure.toplamMs });
      }
      // schema-constrained output must be valid even with random weights
      let gecerli = 0;
      const sureler = [];
      for (let i = 0; i < 5; i++) {
        const c = await B.cikarAyrinti('Giden EFT Ayşe Kaya 3.250 TL ' + i, __t.SEMA, { talimat: 'Banka işlemini sınıflandır.', ornekler: [{ metin: 'kira 100 tl', cikti: { kategori: 'KIRA', yon: 'gider', tutar: 100 } }], azamiToken: 48, sicaklik: 1, tohum: i });
        if (__t.SEMA.properties.kategori.enum.includes(c.nesne.kategori) && Number.isInteger(c.nesne.tutar)) gecerli++;
        sureler.push({ ms: c.sure.toplamMs, onbellekten: c.token.onbellekten, islenen: c.token.islenen, onarildi: c.onarildi });
      }
      // prompt-evaluation progress + cancelling while the prompt is being evaluated
      const il = [];
      const ilk = await B.sohbet([{ rol: 'kullanici', icerik: 'İlerleme: ' + uzun }], { azamiToken: 2, onbellek: false, ilerleme: (p) => il.push(p.islenen + '/' + p.toplam) });
      const ctrl = new AbortController();
      const ti = performance.now();
      setTimeout(() => ctrl.abort(), 800);
      const ip = await B.sohbet([{ rol: 'kullanici', icerik: 'İptal: ' + uzun + uzun }], { azamiToken: 2, onbellek: false, sinyal: ctrl.signal });
      const iptalMs = Math.round(performance.now() - ti - 800);
      const d = await B.durum();
      return { il, ilkIstem: ilk.token.istem, ip: { iptal: ip.iptal, uretilen: ip.token.uretilen, gecikmeMs: iptalMs }, b: { yuklemeMs: b.yuklemeMs, n_ctx: b.n_ctx, sablonYuku: b.sablonYuku, modelMB: +(b.modelBayt / 1e6).toFixed(1) }, olcumler, turlar, gecerli, sureler, onbellek: d.onbellek };
    });
    kontrol('SmolLM2-135M-shaped (Q4_K, random) model loaded', r.b.n_ctx === 2048, r.b);
    kontrol('olc: single-thread speed', r.olcumler.every((o) => o.uretimTokSn > 1 && o.istemTokSn > 1), r.olcumler.map((o) => ({ istemTokSn: o.istemTokSn, uretimTokSn: o.uretimTokSn, istemToken: o.istemToken })));
    kontrol('multi-turn chat with the chatml template: cache across turns', r.turlar[1].onbellekten >= r.turlar[0].istem && r.turlar[1].islenen < r.turlar[1].istem / 2 + 20, r.turlar.slice(0, 3));
    const kesimler = r.turlar.filter((t, i) => i && t.atilan !== r.turlar[i - 1].atilan).length;
    // in the turns where a cut happens, the KV of the remaining turns must be shifted and reused too (n_cache_reuse)
    const kesimTurlari = r.turlar.filter((t, i) => i && t.atilan !== r.turlar[i - 1].atilan);
    const sabitOnbellek = r.turlar.filter((t, i) => i && t.atilan > 0 && t.atilan === r.turlar[i - 1].atilan && t.onbellekten > t.islenen).length;
    kontrol('when the context overflows old turns are dropped; the cut is remembered and the cache survives on the turns in between', r.turlar.every((t) => t.istem + 6 <= 2048) && r.turlar.at(-1).atilan > 0 && kesimler < r.turlar.filter((t) => t.atilan > 0).length && sabitOnbellek >= 1 && kesimTurlari.every((t) => t.onbellekten > t.islenen), { kesimSayisi: kesimler, onbellekliTur: sabitOnbellek, turlar: r.turlar.map((t) => `${t.atilan}/${t.istem}/${t.onbellekten}/${t.ms}ms`).join(' ') });
    kontrol('progress events while the prompt is evaluated (asama: istem)', r.il.length >= 3 && r.il.at(-1) === r.ilkIstem + '/' + r.ilkIstem, r.il.join(' '));
    kontrol('cancel while the prompt is evaluated: stops at a batch boundary (n_batch 64)', r.ip.iptal === true && r.ip.uretilen === 0 && r.ip.gecikmeMs < 5000, r.ip);
    kontrol('cikar: conforms to the schema with random weights too; the prefix with examples comes from the cache', r.gecerli === 5 && r.sureler.slice(1).every((s) => s.onbellekten > s.islenen), r.sureler);
  });
  await bolum('buyuk-gorsel', async () => {
    await sayfa.setInputFiles('#dosya', [path.join(M, 'rand-135m-q4_k.gguf'), path.join(M, 'rand-mmproj-q8.gguf')]);
    const r = await sayfa.evaluate(async () => {
      await window.B.bosalt();
      const [model, mmproj] = [...document.getElementById('dosya').files];
      const V = __t.yeni({ dosya: 'm/v/model.gguf', mmproj: 'm/v/mmproj.gguf', n_ctx: 2048 }, { 'm/v/model.gguf': model, 'm/v/mmproj.gguf': mmproj });
      const b = await V.baslat();
      const tuval = document.createElement('canvas');
      tuval.width = 1600; tuval.height = 1200;
      const c = tuval.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, 1600, 1200); c.fillStyle = '#000'; c.font = '44px sans-serif';
      for (let i = 0; i < 12; i++) c.fillText('Dekont ' + i + ': 12.500,00 TL kira ödemesi', 40, 80 + i * 90);
      const metinOnly = await V.sohbet([{ rol: 'kullanici', icerik: 'Bu belgede ne yazıyor?' }], { azamiToken: 1, onbellek: false });
      const t0 = performance.now();
      const g = await V.gor(tuval, 'Bu belgede ne yazıyor?', { azamiToken: 8, sicaklik: 0.8, onbellek: false });
      const duvar = performance.now() - t0;
      const blob = await new Promise((coz) => tuval.toBlob(coz, 'image/jpeg', 0.9));
      // cancel while the image is being encoded: tile encoding cannot be interrupted, the cancel is noticed when the tile finishes (measurement)
      const ci = new AbortController();
      const tg = performance.now();
      setTimeout(() => ci.abort(), 1500);
      const gi = await V.gor(blob, 'Kısaca?', { azamiToken: 4, onbellek: false, sinyal: ci.signal });
      const gorselIptalMs = Math.round(performance.now() - tg - 1500);
      const g2 = await V.sohbet([{ rol: 'kullanici', icerik: 'Tutar nedir?', gorseller: [blob] }], { azamiToken: 4, onbellek: false, gorsel: { azamiKenar: 256 } });
      await V.bosalt();
      return { b: { gorsel: b.gorsel, sinir: b.gorselSinir, yuklemeMs: b.yuklemeMs }, metinIstem: metinOnly.token.istem, g: { sure: g.sure, token: g.token, gorseller: g.gorseller, metinUz: g.metin.length, tokenSn: g.tokenSn }, duvar: Math.round(duvar), gi: { iptal: gi.iptal, gecikmeMs: gorselIptalMs }, g2: { sure: g2.sure, token: g2.token, gorseller: g2.gorseller } };
    });
    kontrol('mmproj loaded; the preprocessing limit was written into the mmproj header (2048 → 512)', r.b.gorsel === true && r.b.sinir.mmprojDegisen['clip.vision.preproc_image_size'] && r.b.sinir.mmprojDegisen['clip.vision.preproc_image_size'].yeni === 512, r.b);
    kontrol('gor(Canvas 1600x1200): image shrunk to a 512 edge, image tokens added, duration reported', r.g.gorseller[0].genislik === 512 && r.g.token.istem > r.metinIstem + 32 && r.g.sure.istemMs > 0, { gorselToken: r.g.token.istem - r.metinIstem, sure: r.g.sure, gorsel: r.g.gorseller[0], duvarMs: r.duvar });
    kontrol('cancel during image encoding completes (delay = time of the remaining tile)', r.gi.iptal === true, r.gi);
    kontrol('sohbet + gorseller:[JPEG Blob], per-request azamiKenar 256', r.g2.gorseller[0].genislik === 256 && r.g2.token.istem > 20, { sure: r.g2.sure, token: r.g2.token });
  });
}

await bolum('arayuz', async () => {
  // the test page's own buttons
  await sayfa.setInputFiles('#dosya', []);
  await sayfa.fill('#nctx', '128');
  await sayfa.click('#yukle');
  await sayfa.waitForFunction(() => /"yuklu": true/.test(document.getElementById('durum').textContent), null, { timeout: 60000 });
  await sayfa.fill('#girdi', 'Su Faturası Şubat 80 Tl');
  await sayfa.click('#gonder');
  await sayfa.waitForFunction(() => /tokens\/s/.test(document.getElementById('hiz').textContent), null, { timeout: 60000 });
  const cikti = await sayfa.textContent('#cikti');
  const hiz = await sayfa.textContent('#hiz');
  kontrol('test page: Load + Send buttons', cikti === '{"kategori":"FATURA","yon":"gider","tutar":80}', { cikti, hiz });
  await sayfa.click('#olc');
  await sayfa.waitForFunction(() => /uretimTokSn/.test(document.getElementById('durum').textContent), null, { timeout: 60000 });
  kontrol('test page: Measure speed button', true, (await sayfa.textContent('#durum')).replace(/\s+/g, ' ').slice(0, 160));
});

await bolum('ag', async () => {
  kontrol('zero external requests (file://, network off)', disIstek.length === 0, disIstek.slice(0, 5));
  kontrol('no page/CSP errors (connect-src blob: data: · worker-src blob: · wasm-unsafe-eval)', hatalar.length === 0, hatalar.slice(0, 5));
});

console.log(`\nRESULT: ${gecen} passed, ${kalan} failed`);
fs.writeFileSync(path.join(HERE, 'out', BUYUK ? 'sonuc-buyuk.json' : 'sonuc.json'), JSON.stringify({ tarih: new Date().toISOString(), tarayici: tarayici.version(), gecen, kalan, sonuclar }, null, 1));
await tarayici.close();
process.exit(kalan ? 1 : 0);
