/*
 * Demo add-on for test/fixtures/hosts/demo-tool_v1.0.0.html — an embedder registration script.
 *
 * It shows the whole add-on contract of YZ.gomucu.eklentiKaydet (see embedder/README.md):
 *   tani.icerir  detection strings; when ALL of them occur in a host file the add-on is suggested for that file
 *   js           the script that is embedded next to the kernel (its own <script data-yz-eklenti="demo">)
 *   yamalar      verified text patches (here: the visible version strings 1.0.0 → 1.1.0); all-or-nothing
 *   korunan      protected byte ranges no patch may touch (here: the node whose digest the host checks)
 *   adDonustur   output file-name transform, applied only when the patches were applied
 *
 * Load it in the browser (any page that has the kernel) or pass it to the CLI:  embed-cli.mjs gom … --eklenti-kayit demo-addon.js --eklenti oto
 * If it runs before the embedder is present, the record is queued on YZ._eklentiBekleyen and picked up later.
 */
(function (w) {
  var LT = '\x3c';   // tags are written in pieces so that this file can be inlined into a script element as-is
  var veri = {
    ad: 'demo', baslik: 'Demo Tool add-on', surum: '1.1.0',
    aciklama: 'Synthetic add-on used by the tests: registers an "ai" plug-in in the host and bumps the visible version to 1.1.0.',
    tani: { icerir: ['data-demo-tool="notes"', 'id="protected-data"', 'DemoHost'] },
    korunan: [{ bas: LT + 'script type="application/json" id="protected-data"', bit: LT + '/script>' }],
    yamalar: [
      { ara: 'Demo Tool v1.0.0', yerine: 'Demo Tool v1.1.0', adet: 2, aciklama: 'title and footer' },
      { ara: 'id="versionTag">v1.0.0' + LT, yerine: 'id="versionTag">v1.1.0' + LT, adet: 1, aciklama: 'version tag in the heading' }
    ]
  };
  /* The embedded script. It also re-registers itself (with its own source), so that a tool file carrying this add-on can
     reproduce itself later with YZ.gomucu.tekDosyaKaydet({ev}) without any registration script being loaded again. */
  function eklenti(veri) {
    var w = window, Y = w.YZ, H = w.DemoHost, ben = document.currentScript;
    if (!Y) return;
    (Y.eklentiler = Y.eklentiler || {}).demo = { surum: veri.surum };
    if (Y.gomucu && Y.gomucu.eklentiKaydet && ben) {
      var kayit = {}; for (var k in veri) kayit[k] = veri[k];
      kayit.js = ben.textContent;
      kayit.adDonustur = function (ad) { return String(ad).replace(/v1\.0\.0/, 'v1.1.0'); };
      try { Y.gomucu.eklentiKaydet(kayit); } catch (e) { /* the host still works without re-registration */ }
    }
    if (H && typeof H.register === 'function') H.register('ai', { version: veri.surum,
      classify: function (text, labels) { return Y.siniflandir(text, labels); } });
  }
  var kayit = {}; for (var k in veri) kayit[k] = veri[k];
  kayit.js = '(' + eklenti.toString() + ')(' + JSON.stringify(veri) + ');';
  kayit.adDonustur = function (ad) { return String(ad).replace(/v1\.0\.0/, 'v1.1.0'); };
  var Y = w.YZ = w.YZ || {};
  if (Y.gomucu && typeof Y.gomucu.eklentiKaydet === 'function') Y.gomucu.eklentiKaydet(kayit);
  else (Y._eklentiBekleyen = Y._eklentiBekleyen || []).push(kayit);
})(typeof window !== 'undefined' ? window : globalThis);
