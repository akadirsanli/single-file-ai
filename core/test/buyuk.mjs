#!/usr/bin/env node
/* Large-asset measurement: a fake model of hundreds of MB + the echo engine.   node core/test/buyuk.mjs [MB=300] [--sakla]   (--sakla keeps the work dir)
 * Measures: build time, file:// open time (YZ.hazir), peak RSS (all processes / renderer), frame gaps while parsing and a screenshot
 * of the progress bar, how long the worker takes to read the Blob end to end, copying into the store, and opening the thin page from
 * the store in ANOTHER folder (same session + after a browser restart). Result: test/buyuk-sonuc.jsonl (a line is appended; Linux only: uses /proc). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { derle } from '../build/build.mjs';
import { tarayiciAc, sayfaAc, rssOlc, tarayiciPid } from './yardimci.mjs';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const MB = +(process.argv[2] || 300);
const IS = fs.mkdtempSync(path.join(os.tmpdir(), 'yz-buyuk-'));
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
const S = { mb: MB, makine: `${os.cpus().length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB RAM, ${os.platform()}` };

/* fake model (incompressible random bytes) */
const kaynak = path.join(IS, 'model.bin');
{ const fd = fs.openSync(kaynak, 'w'); const h = crypto.createHash('sha256'); let ilk = null;
  for (let i = 0; i < MB; i += 16) { const b = crypto.randomBytes(Math.min(16, MB - i) << 20); if (!ilk) ilk = crypto.createHash('sha256').update(b.subarray(0, 1 << 20)).digest('hex'); fs.writeSync(fd, b); h.update(b); }
  fs.closeSync(fd); S.ilkMiBSha = ilk; }
const manifest = { surum: '1.0.0', roller: { eko: { id: 'sahte-' + MB, dosyalar: ['m/buyuk/model.bin'] } }, kaynaklar: { 'm/buyuk/model.bin': kaynak } };
const ortak = { manifest, manifestDizin: IS, motorlar: ['eko'], motorDizinleri: { eko: path.join(BURASI, 'motorlar', 'eko') }, moduller: [], sessiz: true, cekirdekYazma: true, rapor: false };
fs.mkdirSync(path.join(IS, 'klasorA')); fs.mkdirSync(path.join(IS, 'klasorB', 'alt'), { recursive: true });
let t = Date.now();
const tam = derle({ ...ortak, mod: 'tam', out: path.join(IS, 'klasorA') });
S.derlemeSn = +((Date.now() - t) / 1000).toFixed(1); S.htmlMB = +(tam.bayt / 2 ** 20).toFixed(1);
const ince = derle({ ...ortak, mod: 'ince', out: path.join(IS, 'klasorB', 'alt') });
S.inceHtmlKB = +(ince.bayt / 1024).toFixed(0);

async function olcerek(profil, is) {                 // sample the RSS every 150 ms while the job runs
  const pid = tarayiciPid(profil); let tepe = { toplamMB: 0, isleyiciMB: 0 }, dur = false;
  const dongu = (async () => { while (!dur) { const m = rssOlc(pid); if (m.toplamMB > tepe.toplamMB) tepe.toplamMB = m.toplamMB; if (m.isleyiciMB > tepe.isleyiciMB) tepe.isleyiciMB = m.isleyiciMB; await bekle(150); } })();
  const t0 = Date.now(); let sonuc;
  try { sonuc = await is(); } finally { dur = true; await dongu; }
  return { sonuc, ms: Date.now() - t0, tepe };
}
async function gcSonrasi(T, page) { const c = await T.ctx.newCDPSession(page); await c.send('HeapProfiler.collectGarbage'); await c.send('HeapProfiler.collectGarbage'); await bekle(1500); return rssOlc(tarayiciPid(T.profil)); }

const profil = path.join(IS, 'profil');
let T = await tarayiciAc(profil);
S.bosTarayici = rssOlc(tarayiciPid(profil));
/* 1. opening the full page */
let page;
const ac = await olcerek(profil, async () => {
  page = await sayfaAc(T.ctx, tam.dosya, { hazirBekle: false, onceBetik: () => { window.__kare = []; const f = (t) => { window.__kare.push([t, document.readyState === 'loading' ? 1 : 0]); if (window.__kare.length < 200000) requestAnimationFrame(f); }; requestAnimationFrame(f); } });
  let goruntu = null;
  for (let k = 0; k < 400 && !goruntu; k++) {           // one screenshot while parsing, with the bar at ~30-70%
    const o = await page.evaluate(() => window.YZ && YZ.durum ? [YZ.durum().yuk.biten / (YZ.durum().yuk.toplam || 1), document.readyState] : [0, '']).catch(() => [0, '']);
    if (o[0] > 0.3 && o[0] < 0.8) { const dosya = path.join(BURASI, `buyuk-${MB}mb-yukleme.png`); await page.screenshot({ path: dosya }).catch(() => {}); goruntu = { oran: +o[0].toFixed(2), readyState: o[1], dosya: path.basename(dosya) }; }
    else if (o[0] >= 0.8) break; else await bekle(25);
  }
  await page.waitForFunction(() => window.YZ && YZ.durum().hazir, null, { timeout: 0 });
  return goruntu;
});
S.acilis = { hazirMs: ac.ms, tepe: ac.tepe, ekranGoruntusu: ac.sonuc };
Object.assign(S.acilis, await page.evaluate(() => {
  const d = YZ.durum(), k = window.__kare.filter((x) => x[1] === 1); let enUzun = 0; for (let i = 1; i < k.length; i++) enUzun = Math.max(enUzun, k[i][0] - k[i - 1][0]);
  return { yukSureMs: Math.round(d.yuk.sureMs), base64CozMs: Math.round(d.yuk.cozMs), hatalar: d.yuk.hatalar.length, ayristirmaSirasindaKare: k.length, enUzunKareAraligiMs: Math.round(enUzun), jsYiginMB: Math.round(d.bellek.jsYigin / 2 ** 20), kalanYukDugumu: document.querySelectorAll('[data-yz]').length };
}));
S.acilis.gcSonrasi = await gcSonrasi(T, page);
/* 2. the worker reads the embedded Blob */
const tara = await olcerek(profil, () => page.evaluate(async () => { const r = await YZ.motor.cagir('eko', 'tara', { ad: 'm/buyuk/model.bin' }); const v = await YZ.motor.cagir('eko', 'varlik', { ad: 'm/buyuk/model.bin', bas: 0, son: 1 << 20 }); return { ms: Math.round(r.ms), boyut: r.boyut, sha: v.sha256 }; }));
S.workerOkuma = { ms: tara.sonuc.ms, mbSn: Math.round(MB / (tara.sonuc.ms / 1000)), dogru: tara.sonuc.sha === S.ilkMiBSha && tara.sonuc.boyut === MB << 20, tepe: tara.tepe };
/* 3. copy into the store */
const aktar = await olcerek(profil, () => page.evaluate(async () => { await YZ.depo.temizle(); const k = await YZ.varlik.depoyaAktar(); return { n: k.length, bicim: k.map((x) => x.bicim).join(','), kota: await YZ.depo.kota() }; }));
S.depoyaAktar = { ms: aktar.ms, mbSn: Math.round(MB / (aktar.ms / 1000)), tepe: aktar.tepe, bicim: aktar.sonuc.bicim, kotaGB: +(aktar.sonuc.kota.kota / 2 ** 30).toFixed(1), kullanimMB: Math.round(aktar.sonuc.kota.kullanim / 2 ** 20) };
await page.close(); await bekle(1500);
/* 4. thin page, another folder, same session */
const inceOlc = async (etiket) => {
  let p2;
  const a = await olcerek(profil, async () => { p2 = await sayfaAc(T.ctx, ince.dosya); return p2.evaluate(() => ({ rol: YZ.durum().roller.eko.var, nerede: YZ.varlik.nerede('m/buyuk/model.bin') })); });
  const o = await olcerek(profil, () => p2.evaluate(async () => { const t0 = performance.now(); const b = await YZ.varlik.al('m/buyuk/model.bin'); const alMs = performance.now() - t0; const r = await YZ.motor.cagir('eko', 'tara', { ad: 'm/buyuk/model.bin' }); const v = await YZ.motor.cagir('eko', 'varlik', { ad: 'm/buyuk/model.bin', bas: 0, son: 1 << 20 }); return { alMs: Math.round(alMs), taraMs: Math.round(r.ms), boyut: b.size, sha: v.sha256 }; }));
  S[etiket] = { hazirMs: a.ms, rolVar: a.sonuc.rol, nerede: a.sonuc.nerede, depodanBlobMs: o.sonuc.alMs, workerOkumaMs: o.sonuc.taraMs, mbSn: Math.round(MB / (o.sonuc.taraMs / 1000)), dogru: o.sonuc.sha === S.ilkMiBSha && o.sonuc.boyut === MB << 20, tepe: { toplamMB: Math.max(a.tepe.toplamMB, o.tepe.toplamMB), isleyiciMB: Math.max(a.tepe.isleyiciMB, o.tepe.isleyiciMB) }, gcSonrasi: await gcSonrasi(T, p2) };
  await p2.close();
};
await inceOlc('inceAyniOturum');
S.disIstek = [...T.gunluk.disIstek, ...T.gunluk.iptal]; S.sayfaHata = T.gunluk.sayfaHata;
await T.kapat(false);
S.profilMB = +execSync(`du -sm ${profil}`).toString().split('\t')[0];
/* 5. after a browser restart */
T = await tarayiciAc(profil);
await inceOlc('inceYenidenBaslatma');
S.disIstek.push(...T.gunluk.disIstek, ...T.gunluk.iptal);
await T.kapat(false);
console.log(JSON.stringify(S, null, 1));
fs.appendFileSync(path.join(BURASI, 'buyuk-sonuc.jsonl'), JSON.stringify(S) + '\n');
if (!process.argv.includes('--sakla')) fs.rmSync(IS, { recursive: true, force: true }); else console.log('kept: ' + IS);
