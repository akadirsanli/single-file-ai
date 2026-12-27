/* Test helpers of the core (other modules may use them too):
 *   import { tarayiciAc, sayfaAc, denetci, rssOlc } from '../../core/test/yardimci.mjs'
 * - tarayiciAc(profileDir?) → Chromium context with a persistent profile; network OFF (offline + every non-file:// request aborted) and a request log
 * - sayfaAc(ctx, htmlPath, {hazirBekle:true, onceBetik}) → page (after YZ.hazir)
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

export async function tarayiciAc(profil, sec = {}) {
  const dizin = profil || fs.mkdtempSync(path.join(os.tmpdir(), 'yz-profil-'));
  const ctx = await chromium.launchPersistentContext(dizin, { args: sec.args || [] });
  const gunluk = { istekler: [], disIstek: [], cspKesilen: [], iptal: [], konsolHata: [], sayfaHata: [] };   // disIstek: non-file:// requests that got past the CSP and reached the network layer
  await ctx.setOffline(true);
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith('file:')) return route.continue();
    gunluk.iptal.push(u);
    return route.abort();
  });
  ctx.on('request', (r) => { const u = r.url(); gunluk.istekler.push(u); if (!/^(file|blob|data):/.test(u)) gunluk.disIstek.push(u); });
  ctx.on('requestfailed', (r) => {               // a request cut by the CSP never reaches the network layer (Playwright still emits a 'request' event)
    if (r.failure() && r.failure().errorText === 'csp') { const k = gunluk.disIstek.indexOf(r.url()); if (k >= 0) gunluk.disIstek.splice(k, 1); gunluk.cspKesilen.push(r.url()); }
  });
  ctx.on('page', (p) => dinle(p, gunluk));
  ctx.pages().forEach((p) => dinle(p, gunluk));
  return { ctx, gunluk, profil: dizin, kapat: async (sil) => { await ctx.close(); if (sil) fs.rmSync(dizin, { recursive: true, force: true }); } };
}
function dinle(p, gunluk) {
  p.on('console', (m) => { if (m.type() === 'error') gunluk.konsolHata.push(m.text()); });
  p.on('pageerror', (e) => gunluk.sayfaHata.push(String(e && e.message || e)));
}
export async function sayfaAc(ctx, html, sec = {}) {
  const page = await ctx.newPage();
  if (sec.onceBetik) await page.addInitScript(sec.onceBetik);
  await page.goto(pathToFileURL(html).href + (sec.ek || ''), { waitUntil: 'commit', timeout: 0 });
  if (sec.hazirBekle !== false) await page.waitForFunction(() => window.YZ && window.YZ.durum && window.YZ.durum().hazir, null, { timeout: sec.zamanAsimi || 120000 });
  return page;
}
/** Small assertion collector: d.esit(name, a, b) equal, d.dogru(name, condition, detail) true, d.ozet() summary */
export function denetci() {
  const s = [];
  const ekle = (ad, ok, ayrinti) => { s.push({ ad, ok: !!ok, ayrinti }); console.log((ok ? '  ok    ' : '  FAIL  ') + ad + (ayrinti !== undefined && (!ok || process.env.AYRINTI) ? '  → ' + (typeof ayrinti === 'string' ? ayrinti : JSON.stringify(ayrinti)) : '')); };
  return {
    sonuclar: s,
    dogru: (ad, k, a) => ekle(ad, k, a),
    esit: (ad, a, b) => ekle(ad, JSON.stringify(a) === JSON.stringify(b), { gelen: a, beklenen: b }),
    ozet: () => ({ toplam: s.length, gecen: s.filter((x) => x.ok).length, kalan: s.filter((x) => !x.ok).map((x) => x.ad) }),
  };
}
/** Total RSS (MB) of a process and its descendants — through /proc (Linux only) */
export function rssOlc(kokPid) {
  const cocuk = {};
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try { const st = fs.readFileSync(`/proc/${d}/stat`, 'utf8'); const pp = +st.slice(st.lastIndexOf(')') + 2).split(' ')[1]; (cocuk[pp] || (cocuk[pp] = [])).push(+d); } catch {}
  }
  const hepsi = [], sira = [kokPid];
  while (sira.length) { const p = sira.pop(); hepsi.push(p); (cocuk[p] || []).forEach((c) => sira.push(c)); }
  let toplam = 0, isleyici = 0;
  for (const p of hepsi) {
    try {
      const kb = +(/^Rss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${p}/smaps_rollup`, 'utf8')) || [0, 0])[1];
      toplam += kb;
      if (fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').includes('--type=renderer')) isleyici += kb;
    } catch {}
  }
  return { toplamMB: Math.round(toplam / 1024), isleyiciMB: Math.round(isleyici / 1024) };
}
export function tarayiciPid(profil) {
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try { const c = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8'); if (c.includes('--user-data-dir=' + profil) && !c.includes('--type=')) return +d; } catch {}
  }
  return null;
}
