// Shared Playwright setup: file://, network off, external requests counted.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = require('playwright');
export const HERE = path.dirname(fileURLToPath(import.meta.url));

export async function sayfaAc(dosya = 'out/test.html') {
  const tarayici = await pw.chromium.launch();
  const baglam = await tarayici.newContext();
  const disIstek = [];
  // network fully off: every request other than file:/blob:/data: is aborted and counted
  await baglam.route(/^(?!file:|blob:|data:)/, (r) => { disIstek.push(r.request().url()); r.abort(); });
  await baglam.setOffline(true);
  const sayfa = await baglam.newPage();
  const hatalar = [];
  sayfa.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) disIstek.push(r.url()); });
  sayfa.on('pageerror', (e) => hatalar.push('pageerror: ' + e.message));
  sayfa.on('console', (m) => {
    const t = m.text();
    if (process.env.VERBOSE) console.log('   [console]', t.slice(0, 400));
    if (/Content Security Policy|Refused to/i.test(t)) hatalar.push('csp: ' + t.slice(0, 300));
  });
  await sayfa.goto('file://' + path.resolve(HERE, dosya), { timeout: 120000 });
  await sayfa.waitForFunction('window.__hazir', null, { timeout: 120000 });
  return { tarayici, baglam, sayfa, disIstek, hatalar };
}
