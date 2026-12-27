/* Client of the echo ("eko") test engine (ES module form; build.mjs turns it into an IIFE and calls YZ.istemciKaydet('eko', …)). */
export function ekoMotorTanimi() {
  return {
    roller: ['eko'],
    varliklar: function (manifest) { var r = (manifest.roller && manifest.roller.eko) || {}, h = {}; (r.dosyalar || []).forEach(function (ad) { h[ad] = ad; }); return h; },
    ayar: function (manifest) { return (manifest.roller && manifest.roller.eko) || {}; },
    iptalBekle: 1500
  };
}
export function ekoIstemci(kur) {
  return {
    eko: function (x) { return kur.gonder('eko', x); },
    /* example only: the core does not fill a SPEC placeholder such as YZ.sohbet from this client (role 'llm' → engine 'llm') */
    say: function (n, sec) { return kur.gonder('say', { n: n, ms: 2 }, sec); }
  };
}
