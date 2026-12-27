/* ---- 70_adlar: English names for the public API — the second global, window.LocalAI ----------------------------------
 * The kernel was written with Turkish identifiers (window.YZ). This file adds NO second implementation: LocalAI is a live
 * *view* of YZ that only translates property names.  LocalAI.classify === YZ.siniflandir  (the very same function object).
 *   - A name that is not in the table passes through unchanged, so LocalAI.siniflandir works too, and so does anything a
 *     module attaches later (lookups happen at access time: load order does not matter, nothing has to be "installed").
 *   - Namespaces that have a sub-table (store, assets, engine, ui, signature, embedder, skills, …) are returned as views
 *     as well; a view is cached per underlying object, so LocalAI.store === LocalAI.store.
 *   - Writes go through:  LocalAI.embed = fn  is  YZ.gom = fn.
 *   - ONLY property names are translated. Option names, result fields, event names, error codes and messages keep their
 *     Turkish spelling:  LocalAI.classify(texts, labels, {cokEtiket: true}) → [{etiket, skor, hepsi}].
 *   - One deliberate difference: LocalAI.ready resolves to LocalAI (YZ.hazir resolves to YZ).
 * If the page already owns a global called LocalAI when the kernel loads, it is left untouched (YZ is always there).
 * The table below is the single source of docs/API-names.md (core/test/calistir.mjs checks that the two agree).
 * Format: {englishName: 'turkishName'}; several English names may point at one Turkish name; '>' holds the sub-tables,
 * keyed by the TURKISH name of the namespace. */
var ADLAR = {
  version: 'surum', ready: 'hazir', status: 'durum', on: 'olay', emit: 'yay', register: 'ekle', addStatusInfo: 'durumEkle',
  manifest: 'manifest', assets: 'varlik', store: 'depo', engine: 'motor', payload: 'yuk', loading: 'yukleme', modules: 'moduller',
  settings: 'ayar', ui: 'arayuz', load: 'yukle', unload: 'bosalt', clients: 'istemciler', registerClient: 'istemciKaydet',
  embed: 'gom', similarity: 'benzerlik', match: 'esle', classify: 'siniflandir', teach: 'ogret',
  models: 'modeller', deleteModel: 'modelSil', exportModel: 'modelDisaAktar', importModel: 'modelIceAktar',
  cluster: 'kumele', route: 'yonlendir', chat: 'sohbet', extract: 'cikar', read: 'oku', ocr: 'oku', see: 'gor',
  imageEmbed: 'gorselGom', pipeline: 'hat', skills: 'beceri', signature: 'imza', embedder: 'gomucu',
  '>': {
    varlik: { get: 'al', where: 'nerede', has: 'var', text: 'metin', json: 'json', bytes: 'bayt', add: 'ekle', remove: 'cikar', list: 'liste',
      copyToStore: 'depoyaAktar', askFile: 'dosyaSor', cancelFileDialogs: 'dosyaVazgec' },
    depo: { name: 'ad', put: 'koy', get: 'al', info: 'bilgi', list: 'liste', delete: 'sil', clear: 'temizle', quota: 'kota', persist: 'kaliciYap', digest: 'ozet' },
    motor: { define: 'tanimla', assignRole: 'rolAta', roleEngine: 'rolMotoru', call: 'cagir', inputs: 'girdiler', start: 'baslat', unload: 'bosalt',
      has: 'var', status: 'durum', configure: 'ayar' },
    yuk: { mode: 'mod', BLOCK: 'BLOK', writeTags: 'etiketYaz', copyHtml: 'kopyaHtml', download: 'indir', index: 'dizin' },
    yukleme: { hide: 'gizle', draw: 'ciz' },
    arayuz: { openChat: 'sohbetAc', close: 'kapat', openApp: 'uygulamaAc', chatButton: 'sohbetDugmesi', registerTab: 'kaydetSekme', selectTab: 'sekmeSec',
      theme: 'tema', presets: 'onayarlar', installMock: 'sahteKur' },
    imza: { settings: 'ayar', preprocess: 'onIsle', enroll: 'kaydet', recognize: 'tani', compare: 'karsilastir', learn: 'ogren', people: 'kisiler',
      samples: 'ornekler', delete: 'sil', clear: 'temizle', export: 'disaAktar', import: 'iceAktar' },
    gomucu: { version: 'surum', copySelf: 'kendiniKopyala', embed: 'gom', extract: 'cikar', inspect: 'incele', loadModel: 'modelYukle', parseModel: 'modelCozumle',
      setRole: 'rolAyarla', manifest: 'manifest', storeList: 'depoListe', storeDelete: 'depoSil', panel: 'panel', attach: 'bagla', registerTab: 'sekmeyeKaydol',
      parsePack: 'paketCozumle', addPack: 'paketEkle', activatePack: 'paketEtkinlestir', packStatus: 'paketDurum', packPanel: 'paketPanel',
      saveSingleFile: 'tekDosyaKaydet', sha256Stream: 'sha256Akis', registerPlugin: 'eklentiKaydet', plugins: 'eklentiler', detectPlugins: 'eklentiTani' },
    beceri: { version: 'surum', create: 'olustur', attach: 'bagla', embed: 'gom', imageEmbed: 'gorselGom', embedMatrix: 'gomMatris', embeddingKind: 'gommeTuru',
      zeroShot: 'sifirAtis', zeroShotDefaults: 'sifirVarsayilan', predict: 'tahmin', addExample: 'ornekEkle', matchNames: 'adEsle', nameDecision: 'adKarar',
      nameThresholds: 'adEsikleri', searchWithin: 'icindeAra', validatePipeline: 'hatDogrula', examplePipelines: 'ornekHatlar', storeStatus: 'depoDurum',
      UNSURE: 'EMIN_DEGIL', cache: 'onbellek', tools: 'arac',
      '>': {
        onbellek: { status: 'durum', clear: 'temizle' },
        arac: { trLower: 'trKucuk', trUpper: 'trBuyuk', trTitle: 'trBaslik', trEqual: 'trEsit', plain: 'sade', words: 'kelimeler', normalizeName: 'adNormal',
          normalizeForEmbedding: 'gommeNormal', smartLower: 'akilliKucuk', ngramVector: 'ngramVektor', ngramEmbed: 'ngramGom', ngramId: 'ngramKimlik',
          jaro: 'jaro', jaroWinkler: 'jaroWinkler', levenshtein: 'levenshtein', levRatio: 'levOran', tokenSetScore: 'belirtecKumeSkoru', nameSimilarity: 'adBenzerligi',
          parseNumber: 'sayiCoz', number: 'sayi', numbers: 'sayilar', amount: 'tutar', amounts: 'tutarlar', date: 'tarih', dates: 'tarihler',
          iban: 'iban', ibans: 'ibanlar', ibanValid: 'ibanGecerli', tckns: 'tcknler', tcknValid: 'tcknGecerli', vkns: 'vknler', vknValid: 'vknGecerli',
          phones: 'telefonlar', emails: 'epostalar', cardNumbers: 'kartNolar', luhn: 'luhn', mask: 'maskele', cosine: 'kosinus', pack: 'paketle', topK: 'enIyiK',
          listFromRaw: 'hamdanListe', softmax: 'softmax', multiply: 'carp', evalCondition: 'kosulDegerlendir', compileExpression: 'ifadeDerle',
          fillTemplate: 'sablonDoldur', readField: 'alanOku', signaturePreprocess: 'imzaOnIsle', signatureFitSquare: 'imzaKareyeOturt', signatureGray: 'imzaGri',
          signatureFeatures: 'imzaOzellik', functions: 'islevler', hasWasm: 'wasmVar', disableWasm: 'wasmKapat' }
      } }
  }
};
var gorunumler = typeof WeakMap === 'function' ? new WeakMap() : null, hazirEN = null;
function adGorunumu(hedef, tablo, kok) {
  var p = gorunumler.get(hedef);
  if (p) return p;
  if (!Object.isExtensible(hedef)) return hedef;   // a frozen/sealed object cannot be shown under other names (Proxy invariants): return it as it is
  var alt = tablo['>'] || {}, sahip = Object.prototype.hasOwnProperty;
  function tr(k) { return typeof k === 'string' && k !== '>' && sahip.call(tablo, k) ? tablo[k] : k; }
  p = new Proxy(hedef, {
    get: function (t, k) {
      var ad = tr(k), v = t[ad];
      if (kok && ad === 'hazir' && v && typeof v.then === 'function') return hazirEN || (hazirEN = v.then(function () { return p; }));
      if (!sahip.call(alt, ad) || !duzNesne(v)) return v;
      var d = Object.getOwnPropertyDescriptor(t, ad);
      return d && !d.configurable && !d.writable ? v : adGorunumu(v, alt[ad]);   // a read-only, non-configurable property must be returned unchanged
    },
    set: function (t, k, v) { t[tr(k)] = v; return true; },
    has: function (t, k) { return tr(k) in t; },
    deleteProperty: function (t, k) { return delete t[tr(k)]; },
    defineProperty: function (t, k, d) { Object.defineProperty(t, tr(k), d); return true; },
    /* enumeration lists the English names (a Turkish name without an English one is listed as it is) */
    ownKeys: function (t) {
      var c = [], gorulen = {};
      Reflect.ownKeys(t).forEach(function (k) {
        var buldu = false;
        if (typeof k === 'string') Object.keys(tablo).forEach(function (en) { if (en !== '>' && tablo[en] === k) { buldu = true; if (!gorulen[en]) { gorulen[en] = 1; c.push(en); } } });
        if (buldu && !Object.getOwnPropertyDescriptor(t, k).configurable) buldu = false;   // a non-configurable key must be reported under its own name
        if (!buldu && !(typeof k === 'string' && gorulen[k])) { if (typeof k === 'string') gorulen[k] = 1; c.push(k); }
      });
      return c;
    },
    getOwnPropertyDescriptor: function (t, k) {
      var d = Reflect.getOwnPropertyDescriptor(t, tr(k));
      if (d && tr(k) !== k) d.configurable = true;   // a translated key does not exist on the target under that name
      return d;
    }
  });
  gorunumler.set(hedef, p);
  return p;
}
YZ._adlar = ADLAR;
KORUMALI._adlar = 1;
if (typeof Proxy === 'function' && gorunumler && W.LocalAI == null) {
  try { Object.defineProperty(W, 'LocalAI', { configurable: true, enumerable: true, writable: true, value: adGorunumu(YZ, ADLAR, true) }); } catch (e) { /* ignore: YZ stays the only global */ }
}
