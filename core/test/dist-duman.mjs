#!/usr/bin/env node
/* Smoke test for a built HTML: file://, network off.   node core/test/dist-duman.mjs [file.html]   (default: dist/YZ_Cekirdek_v<version>.html)
 * Informational part: one call per real engine that is present (results are printed, not judged: the dev models are toys).
 * Checked part (exit code 1 on failure): both globals work and agree, every name in the English name table exists at run
 * time, no request reaches the network, no page error. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tarayiciAc, sayfaAc, denetci } from './yardimci.mjs';
import { surumOku } from '../build/build.mjs';
const BURASI = path.dirname(fileURLToPath(import.meta.url));
const dosya = path.resolve(process.argv[2] || path.join(BURASI, '..', '..', 'dist', `YZ_Cekirdek_v${surumOku(path.join(BURASI, '..', '..'))}.html`));
const T = await tarayiciAc();
const t0 = Date.now();
const page = await sayfaAc(T.ctx, dosya);
const hazirMs = Date.now() - t0;
const dene = (ad, fn, ms = 90000) => Promise.race([page.evaluate(fn).then((v) => ({ ad, ok: true, v }), (e) => ({ ad, ok: false, v: String(e.message || e).split('\n')[0].slice(0, 300) })), new Promise((r) => setTimeout(() => r({ ad, ok: false, v: 'timed out' }), ms))]);
const sonuc = { dosya: path.basename(dosya), hazirMs };
sonuc.durum = await page.evaluate(() => { const d = YZ.durum(); return { mod: d.mod, yuk: d.yuk, moduller: d.moduller, yetenekler: Object.keys(d.yetenekler).filter((k) => d.yetenekler[k]), roller: Object.fromEntries(Object.entries(d.roller).map(([k, r]) => [k, { var: r.var, motor: r.motor, eksik: r.eksik }])) }; });
const denemeler = [];
denemeler.push(await dene('llm: YZ.sohbet (tiny-tr)', async () => { let n = 0; const r = await YZ.sohbet([{ rol: 'kullanici', icerik: 'Giden EFT Ayşe Kaya 3.250 TL' }], { azamiToken: 64, sicaklik: 0, parca: () => n++ }); return { metin: r.metin, tokenSn: r.tokenSn, parca: n }; }));
denemeler.push(await dene('llm: YZ.cikar (schema)', async () => YZ.cikar('Giden EFT Ayşe Kaya 3.250 TL', { type: 'object', properties: { kategori: { type: 'string' }, yon: { type: 'string', enum: ['gelir', 'gider'] }, tutar: { type: 'number' } }, required: ['kategori', 'yon', 'tutar'] })));
denemeler.push(await dene('enc: YZ.gom', async () => { const v = await YZ.gom(['merhaba dünya', 'hesap özeti'], { tur: 'sorgu' }); return { n: v.length, boyut: v[0].length, norm: Math.hypot(...v[0]).toFixed(3) }; }));
denemeler.push(await dene('ocr: YZ.oku', async () => { const c = document.createElement('canvas'); c.width = 640; c.height = 120; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 640, 120); x.fillStyle = '#000'; x.font = '40px Arial'; x.fillText('Müşteri hesap özeti 2024', 20, 75); const b = await new Promise((r) => c.toBlob(r)); const r = await YZ.oku(b, { dil: 'tur' }); return { metin: r.metin, satir: r.satirlar && r.satirlar.length }; }));
sonuc.denemeler = denemeler;
sonuc.motorlar = await page.evaluate(() => Object.fromEntries(Object.entries(YZ.motor.durum()).map(([k, m]) => [k, { durum: m.durum, cokme: m.cokme, sonHata: m.sonHata }])));
sonuc.ag = { agaUlasan: [...T.gunluk.disIstek, ...T.gunluk.iptal], cspKesilen: T.gunluk.cspKesilen, sayfaHata: T.gunluk.sayfaHata, konsolHata: T.gunluk.konsolHata.slice(0, 8) };
/* ---- checked part: the two globals ---- */
const d = denetci();
const en = await page.evaluate(async () => {
  const s = { globals: typeof window.YZ === 'object' && typeof window.LocalAI === 'object', hazir: (await LocalAI.ready) === LocalAI, eksik: [], farkli: [] };
  // every (english → turkish) pair of the table must exist at run time and be the same object under both names
  (function gez(t, en, tr, yol) {
    for (const e of Object.keys(t)) {
      if (e === '>') continue;
      const alt = (t['>'] || {})[t[e]];
      if (!(t[e] in tr)) { s.eksik.push(yol + t[e]); continue; }
      if (alt && tr[t[e]] && typeof tr[t[e]] === 'object') gez(alt, en[e], tr[t[e]], yol + t[e] + '.');
      else if (yol + t[e] !== 'hazir' && en[e] !== tr[t[e]]) s.farkli.push(yol + t[e]);
    }
  })(YZ._adlar, LocalAI, YZ, '');
  const d = YZ.durum();
  s.yetenek = { siniflandir: d.yetenekler.siniflandir && d.roller.embed.var, benzerlik: d.yetenekler.benzerlik && d.roller.embed.var };
  if (s.yetenek.siniflandir) {
    const metinler = ['kira ödemesi mart', 'maaş yatan'], etiketler = ['kira', 'maaş', 'fatura'];
    const a = await YZ.siniflandir(metinler, etiketler), b = await LocalAI.classify(metinler, etiketler);
    s.siniflandir = { ayni: JSON.stringify(a) === JSON.stringify(b), n: b.length, alanlar: Object.keys(b[0]).slice(0, 3), etiket: b.map((x) => x.etiket) };
  }
  if (s.yetenek.benzerlik) {
    const a = await YZ.benzerlik('kira ödemesi', 'kira ödemesi mart'), b = await LocalAI.similarity('kira ödemesi', 'kira ödemesi mart'), c = await LocalAI.similarity('kira ödemesi', 'kira ödemesi');
    s.benzerlik = { a, b, c };
    const v = await LocalAI.embed(['kira ödemesi'], { tur: 'sorgu' }); s.gom = { n: v.length, boyut: v[0].length };
  }
  return s;
});
d.dogru('both globals are present and LocalAI.ready resolves to LocalAI', en.globals && en.hazir);
d.esit('every Turkish name of the English name table exists in this build', en.eksik, []);
d.esit('every English name returns the same object as its Turkish name', en.farkli, []);
if (en.siniflandir) d.dogru('classify: LocalAI.classify and YZ.siniflandir give identical results (fields stay Turkish)', en.siniflandir.ayni && en.siniflandir.n === 2 && en.siniflandir.alanlar.includes('etiket'), en.siniflandir);
else console.log('  skip  classify (no embed role or no skills module in this build)');
if (en.benzerlik) d.dogru('similarity: same number from both globals; identical texts ≈ 1', en.benzerlik.a === en.benzerlik.b && typeof en.benzerlik.b === 'number' && en.benzerlik.c > 0.999 && en.gom.n === 1 && en.gom.boyut > 0, en);
else console.log('  skip  similarity (no embed role or no skills module in this build)');
sonuc.ingilizce = en;
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(BURASI, 'dist-duman.png') });
/* if the thin sibling file exists: copy the assets into the store, open the thin page, run the real engines FROM THE STORE */
const inceDosya = dosya.replace(/\.html$/, '_ince.html');
if (sonuc.durum.mod === 'tam' && (await import('node:fs')).existsSync(inceDosya)) {
  const t1 = Date.now();
  const n = await page.evaluate(async () => (await YZ.varlik.depoyaAktar()).length);
  const aktarMs = Date.now() - t1;
  await page.close();
  const t2 = Date.now();
  const p2 = await sayfaAc(T.ctx, inceDosya);
  const hazir2 = Date.now() - t2;
  const r = await p2.evaluate(async () => {
    const d = YZ.durum(), c = { mod: d.mod, gomuluBayt: d.bellek.gomuluBayt, roller: Object.fromEntries(Object.entries(d.roller).map(([k, r]) => [k, r.var])) };
    try { c.sohbet = (await YZ.sohbet([{ rol: 'kullanici', icerik: 'Gelen havale Mehmet Demir 1.500 TL' }], { azamiToken: 64, sicaklik: 0 })).metin; } catch (e) { c.sohbet = 'ERROR: ' + e.message; }
    try { c.gom = (await YZ.gom(['deneme']))[0].length; } catch (e) { c.gom = 'ERROR: ' + e.message; }
    return c;
  });
  sonuc.ince = { depoyaAktarilan: n, aktarMs, hazirMs: hazir2, ...r };
  sonuc.ag.agaUlasan = [...T.gunluk.disIstek, ...T.gunluk.iptal]; sonuc.ag.sayfaHata = T.gunluk.sayfaHata;
}
d.esit('no request reached the network layer', sonuc.ag.agaUlasan, []);
d.esit('no page error', sonuc.ag.sayfaHata, []);
console.log(JSON.stringify(sonuc, null, 1));
await T.kapat(true);
const oz = d.ozet();
console.log(`\n${oz.gecen}/${oz.toplam} checks passed` + (oz.kalan.length ? '\nfailed:\n - ' + oz.kalan.join('\n - ') : ''));
process.exit(oz.kalan.length ? 1 : 0);
