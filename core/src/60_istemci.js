/* ---- 60_istemci: binding the engine clients (engines/<engine>/client.js) to the kernel -------------------------------
 * build.mjs turns a client.js written as an ES module into an IIFE and hands its exports over through
 * YZ.istemciKaydet(engine, exports). Nothing is tied to a name; there are only two naming conventions:
 *   - a function whose name ends in "MotorTanimi"  → YZ.motor.tanimla(engine, fn())
 *   - a function whose name ends in "Istemci"      → instance = fn({gonder: (op,args,sec) => YZ.motor.cagir(engine, op, args, sec), varliklar, ayar, varlikAl, roller, manifest, YZ})
 * Just before YZ.hazir resolves, the SPEC functions that are still placeholders (sohbet, cikar, gor, oku, gom, gorselGom)
 * are filled with the method of the same name on the client of the role's engine. If the skills/ui module registers the
 * same name itself, that one wins. */
var istemciler = {};
var API_ROL = { sohbet: 'llm', cikar: 'llm', gor: 'llm', oku: 'ocr', gom: 'embed', gorselGom: 'imgEmbed' };
function istemciKaydet(motorAd, disa) {
  var kayit = istemciler[motorAd] = { disa: disa || {}, ornek: null, hata: null };
  try {
    Object.keys(kayit.disa).forEach(function (ad) {
      var f = kayit.disa[ad];
      if (typeof f !== 'function') return;
      if (/MotorTanimi$/.test(ad)) motor.tanimla(motorAd, f());
      else if (/Istemci$/.test(ad) && !kayit.ornek) kayit.ornek = f({ gonder: function (op, args, sec) { return motor.cagir(motorAd, op, args, sec); },
        varliklar: function () { var m = motorAl(motorAd); return calismaZamani(m).then(function () { return motorGirdileri(m); }).then(function (g) { return g.varliklar; }); }, ayar: varsayilanAyar(motorAl(motorAd)),
        dosyaVazgec: dosyaPencereleriKapat,
        varlikAl: function (v, sec) { return varlikAl(v, sec); },
        workerKod: function () { return varlikAl('rt/' + motorAd + '/worker.js').catch(function () { return null; }); }, roller: manifestAl().roller, manifest: manifestAl(), YZ: YZ });
    });
  } catch (e) { kayit.hata = e.message; if (W.console) console.warn('YZ: “' + motorAd + '” istemcisi bağlanamadı: ' + e.message); }
  return kayit;
}
function istemciBagla() {
  Object.keys(API_ROL).forEach(function (api) {
    if (typeof YZ[api] === 'function' && !YZ[api]._yzBos) return;
    var mAd = ROL_MOTOR[API_ROL[api]], k = mAd && istemciler[mAd], o = k && k.ornek;
    if (o && typeof o[api] === 'function') { YZ[api] = o[api].bind(o); (moduller['motor:' + mAd] || (moduller['motor:' + mAd] = [])).push(api); }
  });
}
/* When an engine is unloaded / shut down for idleness, also release the extra workers its client opened itself (the enc pool). */
olay('motor', function (o) {
  var k = o && istemciler[o.motor], f = k && k.ornek && k.ornek.kucult;
  if (typeof f === 'function' && (o.olay === 'bosaltildi' || o.olay === 'bosta')) { try { f.call(k.ornek, 0); } catch (e) { /* ignore */ } }
});
/* The manifest changed at run time (YZ.gomucu.rolAyarla / modelYukle): an engine whose role definition changed must not keep using the old model.
 * If the client has rolTanimla(role, definition|null) (enc), it is notified (the model is reloaded for that role and its cache is invalidated);
 * otherwise the engine's worker is shut down and the next call starts it with the new definition. Then the 'manifest' event is emitted (skill caches are cleared). */
function manifestDegisti(eski, yeni) {
  var degisen = [], kapat = {};
  Object.keys(eski.roller || {}).concat(Object.keys(yeni.roller || {})).forEach(function (rol) {
    if (degisen.indexOf(rol) >= 0) return;
    if (JSON.stringify(eski.roller[rol] || null) !== JSON.stringify(yeni.roller[rol] || null)) degisen.push(rol);
  });
  degisen.forEach(function (rol) {
    var mAd = ROL_MOTOR[rol] === undefined ? rol : ROL_MOTOR[rol], k = mAd && istemciler[mAd], o = k && k.ornek;
    if (!mAd) return;
    if (o && typeof o.rolTanimla === 'function') { try { o.rolTanimla(rol, yeni.roller[rol] || null); } catch (e) { kapat[mAd] = 1; } }
    else kapat[mAd] = 1;
  });
  Object.keys(kapat).forEach(function (mAd) { var m = motorlar[mAd]; if (!m) return; m.elle = null; if (m.w || m.baslama) motorKapat(m, 'rol-degisti'); });
  if (degisen.length) yay('manifest', { roller: degisen });
}
YZ.istemciler = istemciler;
YZ.istemciKaydet = istemciKaydet;
KORUMALI.istemciler = KORUMALI.istemciKaydet = 1;
