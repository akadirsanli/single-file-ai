# API names: `LocalAI` (English) ↔ `YZ` (Turkish)

The kernel was developed in Turkish. Its original global is `window.YZ` (*yapay zekâ*, "artificial intelligence"), and every
identifier, option, result field and error code is Turkish. For English-speaking users the kernel installs a second global,
`window.LocalAI`, with English names for the whole public surface.

```js
await LocalAI.ready;
const [r] = await LocalAI.classify('rent payment for March', ['rent', 'salary', 'utilities']);
console.log(r.etiket, r.skor);            // result FIELDS are still Turkish: etiket = label, skor = score
```

## What `LocalAI` is (and is not)

- **It is a view, not a second API.** `LocalAI` is a `Proxy` over the `YZ` object that only translates property names at access
  time. `LocalAI.classify === YZ.siniflandir`: the very same function object. There are no wrappers, so behaviour, errors and
  performance are identical.
- **Always live.** Lookups happen when you read the property, so functions and namespaces that modules attach later (skills, UI,
  embedder, engine clients) are visible immediately. Writes go through too: `LocalAI.embed = fn` sets `YZ.gom`.
- **Namespaces are views as well** where a table exists below (`LocalAI.store`, `LocalAI.ui`, `LocalAI.signature`, …). A view is
  cached per underlying object (`LocalAI.store === LocalAI.store`) but is not the Turkish-named object itself
  (`LocalAI.store !== YZ.depo`; `LocalAI.store.put === YZ.depo.koy`).
- **Names that are not in the table pass through unchanged.** `LocalAI.siniflandir` works, and so does any member added after this
  table was written.
- **Only property names are translated.** These keep their Turkish spelling for now, on both globals:
  - option names: `LocalAI.chat(messages, {parca: onToken, sinyal: abortSignal, azamiToken: 256, sicaklik: 0.3})`
  - message roles and other values: `{rol: 'kullanici', icerik: '…'}` (`sistem` / `kullanici` / `asistan` = system / user / assistant)
  - result fields: `{etiket, skor}`, `{metin, satirlar, kelimeler, guven}`, `status().roller.llm.var`, …
  - event names: `LocalAI.on('ilerleme' | 'durum' | 'motor' | 'hata' | 'gunluk' | 'manifest', fn)`
  - error codes and messages: `e.kod === 'YETENEK_YOK'`, Turkish `e.message`
  - manifest keys, worker-protocol fields, IndexedDB names, build options
  `docs/SPEC.md` and the README of each module describe these fields.
- **One deliberate difference:** `LocalAI.ready` resolves to `LocalAI`, while `YZ.hazir` resolves to `YZ`. Other functions that
  return the kernel for chaining (`register`, `addStatusInfo`) return the `YZ` object.
- **Two globals, nothing else.** A built page defines exactly `window.YZ` and `window.LocalAI` (no other globals, global CSS classes or
  ids). If the page already has a global called `LocalAI` when the kernel loads (possible when the kernel is spliced into an
  existing HTML tool), that global is left untouched and only `YZ` is installed. `LocalAI` is an ordinary writable property, so a host
  page may also overwrite it later without affecting the kernel.
- Settings given before the kernel loads still use the Turkish global: `window.YZ = {ayar: {…}}`.

The table below is generated from `core/src/70_adlar.js` (`YZ._adlar` at run time); `core/test/calistir.mjs` fails if the two disagree.

## Name table

### Top level

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.version` | `YZ.surum` | Kernel version string. |
| `LocalAI.ready` | `YZ.hazir` | Promise, resolved when the embedded payload is decoded and the manifest is read. Never rejects. `LocalAI.ready` resolves to `LocalAI`, `YZ.hazir` to `YZ`. |
| `LocalAI.status` | `YZ.durum` | Synchronous status snapshot: roles, engines, capabilities, device, memory, payload. |
| `LocalAI.on` | `YZ.olay` | Subscribe to an event; returns the unsubscribe function. |
| `LocalAI.emit` | `YZ.yay` | Emit an event. |
| `LocalAI.register` | `YZ.ekle` | Module registration hook: merges an API object into the kernel. |
| `LocalAI.addStatusInfo` | `YZ.durumEkle` | Add a provider for `status().ekler[name]`. |
| `LocalAI.manifest` | `YZ.manifest` | The manifest object (roles, assets). |
| `LocalAI.assets` | `YZ.varlik` | Asset resolution (embedded → memory → store → file picker). |
| `LocalAI.store` | `YZ.depo` | IndexedDB model store (`yz_depo`). |
| `LocalAI.engine` | `YZ.motor` | Engine (worker) manager. |
| `LocalAI.payload` | `YZ.yuk` | Payload writer: tags, self-copy, download. |
| `LocalAI.loading` | `YZ.yukleme` | The loading bar. |
| `LocalAI.modules` | `YZ.moduller` | Names registered by each module. |
| `LocalAI.settings` | `YZ.ayar` | Run-time settings object (keys are Turkish). |
| `LocalAI.ui` | `YZ.arayuz` | Chat window and standalone app (ui module). |
| `LocalAI.load` | `YZ.yukle` | Start the engine of a role ahead of time. |
| `LocalAI.unload` | `YZ.bosalt` | Shut down the engine of a role (or all) and free its memory. |
| `LocalAI.clients` | `YZ.istemciler` | Engine client records. |
| `LocalAI.registerClient` | `YZ.istemciKaydet` | Bind an engine client (called by the built HTML). |
| `LocalAI.embed` | `YZ.gom` | Text embedding → `Float32Array[]` (L2-normalised). |
| `LocalAI.similarity` | `YZ.benzerlik` | Similarity of two texts or vectors. |
| `LocalAI.match` | `YZ.esle` | Best candidates for each query. |
| `LocalAI.classify` | `YZ.siniflandir` | Zero-shot or taught classification. |
| `LocalAI.teach` | `YZ.ogret` | Train a small classifier head from labelled examples. |
| `LocalAI.models` | `YZ.modeller` | List taught models. |
| `LocalAI.deleteModel` | `YZ.modelSil` | Delete a taught model. |
| `LocalAI.exportModel` | `YZ.modelDisaAktar` | Export a taught model as JSON. |
| `LocalAI.importModel` | `YZ.modelIceAktar` | Import a taught model. |
| `LocalAI.cluster` | `YZ.kumele` | Cluster texts. |
| `LocalAI.route` | `YZ.yonlendir` | Pick the best route for a text. |
| `LocalAI.chat` | `YZ.sohbet` | LLM chat with streaming. |
| `LocalAI.extract` | `YZ.cikar` | Schema-constrained JSON extraction with the LLM. |
| `LocalAI.read` | `YZ.oku` | OCR an image. |
| `LocalAI.ocr` | `YZ.oku` | Same function as `read`. |
| `LocalAI.see` | `YZ.gor` | Ask a question about an image (vision model, or OCR + chat fallback). |
| `LocalAI.imageEmbed` | `YZ.gorselGom` | Image embedding. |
| `LocalAI.pipeline` | `YZ.hat` | Build a pipeline from a JSON definition. |
| `LocalAI.skills` | `YZ.beceri` | Lower-level skills API and helpers (skills module). |
| `LocalAI.signature` | `YZ.imza` | Signature similarity skill (skills module). |
| `LocalAI.embedder` | `YZ.gomucu` | Splice the kernel into another HTML file, self-copy, model loading (embedder module). |

### Assets — `LocalAI.assets` (`YZ.varlik`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.assets.get` | `YZ.varlik.al` | Resolve an asset → `Promise<Blob>`. |
| `LocalAI.assets.where` | `YZ.varlik.nerede` | Where an asset is: `'gomulu'` (embedded), `'bellek'` (memory), `'depo'` (store) or `null`. |
| `LocalAI.assets.has` | `YZ.varlik.var` | Whether an asset is available. |
| `LocalAI.assets.text` | `YZ.varlik.metin` | Asset as text. |
| `LocalAI.assets.json` | `YZ.varlik.json` | Asset parsed as JSON. |
| `LocalAI.assets.bytes` | `YZ.varlik.bayt` | Asset as `Uint8Array`. |
| `LocalAI.assets.add` | `YZ.varlik.ekle` | Add/replace an asset in memory. |
| `LocalAI.assets.remove` | `YZ.varlik.cikar` | Remove an in-memory asset. |
| `LocalAI.assets.list` | `YZ.varlik.liste` | List known assets. |
| `LocalAI.assets.copyToStore` | `YZ.varlik.depoyaAktar` | Copy embedded/in-memory assets into the model store. |
| `LocalAI.assets.askFile` | `YZ.varlik.dosyaSor` | Replaceable "choose a file" function. |
| `LocalAI.assets.cancelFileDialogs` | `YZ.varlik.dosyaVazgec` | Close open/queued file dialogs. |

### Model store — `LocalAI.store` (`YZ.depo`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.store.name` | `YZ.depo.ad` | Database name. |
| `LocalAI.store.put` | `YZ.depo.koy` | Store content under a name (content addressed). |
| `LocalAI.store.get` | `YZ.depo.al` | Read content (verified against its digest). |
| `LocalAI.store.info` | `YZ.depo.bilgi` | Record metadata. |
| `LocalAI.store.list` | `YZ.depo.liste` | List records. |
| `LocalAI.store.delete` | `YZ.depo.sil` | Delete the records of a name. |
| `LocalAI.store.clear` | `YZ.depo.temizle` | Empty the store. |
| `LocalAI.store.quota` | `YZ.depo.kota` | Usage/quota estimate. |
| `LocalAI.store.persist` | `YZ.depo.kaliciYap` | Ask the browser for persistent storage. |
| `LocalAI.store.digest` | `YZ.depo.ozet` | Compute the "yz16" digest of a Blob. |

### Engine manager — `LocalAI.engine` (`YZ.motor`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.engine.define` | `YZ.motor.tanimla` | Define/update an engine. |
| `LocalAI.engine.assignRole` | `YZ.motor.rolAta` | Map a role to an engine. |
| `LocalAI.engine.roleEngine` | `YZ.motor.rolMotoru` | Engine of a role. |
| `LocalAI.engine.call` | `YZ.motor.cagir` | Call an engine operation (starts the worker if needed). |
| `LocalAI.engine.inputs` | `YZ.motor.girdiler` | Resolve the start arguments of an engine. |
| `LocalAI.engine.start` | `YZ.motor.baslat` | Start an engine ahead of time. |
| `LocalAI.engine.unload` | `YZ.motor.bosalt` | Terminate the worker(s). |
| `LocalAI.engine.has` | `YZ.motor.var` | Whether the engine runtime is available. |
| `LocalAI.engine.status` | `YZ.motor.durum` | Engine status. |
| `LocalAI.engine.configure` | `YZ.motor.ayar` | Change manager settings. |

### Payload — `LocalAI.payload` (`YZ.yuk`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.payload.mode` | `YZ.yuk.mod` | Build mode of this page: `'tam'` (full) or `'ince'` (thin). |
| `LocalAI.payload.BLOCK` | `YZ.yuk.BLOK` | Chunk size (16 MiB). |
| `LocalAI.payload.writeTags` | `YZ.yuk.etiketYaz` | Produce the payload tags of one asset. |
| `LocalAI.payload.copyHtml` | `YZ.yuk.kopyaHtml` | Build a new single-file HTML from this page. |
| `LocalAI.payload.download` | `YZ.yuk.indir` | Trigger a download of a Blob. |
| `LocalAI.payload.index` | `YZ.yuk.dizin` | The payload index. |

### Loading bar — `LocalAI.loading` (`YZ.yukleme`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.loading.hide` | `YZ.yukleme.gizle` | Remove the loading bar. |
| `LocalAI.loading.draw` | `YZ.yukleme.ciz` | Draw a ratio/text on the loading bar. |

### UI — `LocalAI.ui` (`YZ.arayuz`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.ui.openChat` | `YZ.arayuz.sohbetAc` | Open the embeddable chat window; returns a handle. |
| `LocalAI.ui.close` | `YZ.arayuz.kapat` | Close the chat window. |
| `LocalAI.ui.openApp` | `YZ.arayuz.uygulamaAc` | Open the tabbed standalone app. |
| `LocalAI.ui.chatButton` | `YZ.arayuz.sohbetDugmesi` | Place only the floating chat button. |
| `LocalAI.ui.registerTab` | `YZ.arayuz.kaydetSekme` | Register a custom tab. |
| `LocalAI.ui.selectTab` | `YZ.arayuz.sekmeSec` | Switch tab. |
| `LocalAI.ui.theme` | `YZ.arayuz.tema` | Set the theme (`'acik'` light, `'koyu'` dark, `'oto'` auto). |
| `LocalAI.ui.presets` | `YZ.arayuz.onayarlar` | Built-in presets. |
| `LocalAI.ui.installMock` | `YZ.arayuz.sahteKur` | Install the mock back end used by UI tests/demos. |

### Signature skill — `LocalAI.signature` (`YZ.imza`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.signature.settings` | `YZ.imza.ayar` | Settings of the signature skill. |
| `LocalAI.signature.preprocess` | `YZ.imza.onIsle` | Preprocess a signature image. |
| `LocalAI.signature.enroll` | `YZ.imza.kaydet` | Save a reference signature for a person. |
| `LocalAI.signature.recognize` | `YZ.imza.tani` | Find the closest enrolled person for a signature. |
| `LocalAI.signature.compare` | `YZ.imza.karsilastir` | Compare two signatures. |
| `LocalAI.signature.learn` | `YZ.imza.ogren` | Train a classifier head on the enrolled gallery (used when ranking). |
| `LocalAI.signature.people` | `YZ.imza.kisiler` | List enrolled people. |
| `LocalAI.signature.samples` | `YZ.imza.ornekler` | List samples. |
| `LocalAI.signature.delete` | `YZ.imza.sil` | Delete a person/sample. |
| `LocalAI.signature.clear` | `YZ.imza.temizle` | Delete everything. |
| `LocalAI.signature.export` | `YZ.imza.disaAktar` | Export the enrolled data. |
| `LocalAI.signature.import` | `YZ.imza.iceAktar` | Import enrolled data. |

### Embedder — `LocalAI.embedder` (`YZ.gomucu`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.embedder.version` | `YZ.gomucu.surum` | Embedder format version. |
| `LocalAI.embedder.copySelf` | `YZ.gomucu.kendiniKopyala` | Save this kernel as a new single-file HTML. |
| `LocalAI.embedder.embed` | `YZ.gomucu.gom` | Splice the kernel into a host HTML file. |
| `LocalAI.embedder.extract` | `YZ.gomucu.cikar` | Remove the kernel from a host file. |
| `LocalAI.embedder.inspect` | `YZ.gomucu.incele` | Report what a host file contains. |
| `LocalAI.embedder.loadModel` | `YZ.gomucu.modelYukle` | Load model files from disk and assign roles. |
| `LocalAI.embedder.parseModel` | `YZ.gomucu.modelCozumle` | Analyse model files without storing them. |
| `LocalAI.embedder.setRole` | `YZ.gomucu.rolAyarla` | Set/clear a role definition. |
| `LocalAI.embedder.manifest` | `YZ.gomucu.manifest` | Current manifest. |
| `LocalAI.embedder.storeList` | `YZ.gomucu.depoListe` | List store contents. |
| `LocalAI.embedder.storeDelete` | `YZ.gomucu.depoSil` | Delete from the store. |
| `LocalAI.embedder.panel` | `YZ.gomucu.panel` | Render the embedder panel into an element. |
| `LocalAI.embedder.attach` | `YZ.gomucu.bagla` | Supply the kernel adapter by hand (tests/standalone use). |
| `LocalAI.embedder.registerTab` | `YZ.gomucu.sekmeyeKaydol` | Register the embedder tab with the UI. |
| `LocalAI.embedder.parsePack` | `YZ.gomucu.paketCozumle` | Analyse the files of a model pack. |
| `LocalAI.embedder.addPack` | `YZ.gomucu.paketEkle` | Verify and add a model pack. |
| `LocalAI.embedder.activatePack` | `YZ.gomucu.paketEtkinlestir` | Re-activate a stored pack. |
| `LocalAI.embedder.packStatus` | `YZ.gomucu.paketDurum` | Status of the model pack. |
| `LocalAI.embedder.packPanel` | `YZ.gomucu.paketPanel` | Render the model-pack panel. |
| `LocalAI.embedder.saveSingleFile` | `YZ.gomucu.tekDosyaKaydet` | Save everything as one HTML file. |
| `LocalAI.embedder.sha256Stream` | `YZ.gomucu.sha256Akis` | Incremental SHA-256 of a Blob. |
| `LocalAI.embedder.registerPlugin` | `YZ.gomucu.eklentiKaydet` | Register a host-specific add-on. |
| `LocalAI.embedder.plugins` | `YZ.gomucu.eklentiler` | List registered add-ons. |
| `LocalAI.embedder.detectPlugins` | `YZ.gomucu.eklentiTani` | Find the add-ons that match a host file. |

### Skills internals — `LocalAI.skills` (`YZ.beceri`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.skills.version` | `YZ.beceri.surum` | Skills module version. |
| `LocalAI.skills.create` | `YZ.beceri.olustur` | Create an independent skills instance on top of given engines. |
| `LocalAI.skills.attach` | `YZ.beceri.bagla` |  |
| `LocalAI.skills.embed` | `YZ.beceri.gom` |  |
| `LocalAI.skills.imageEmbed` | `YZ.beceri.gorselGom` |  |
| `LocalAI.skills.embedMatrix` | `YZ.beceri.gomMatris` |  |
| `LocalAI.skills.embeddingKind` | `YZ.beceri.gommeTuru` |  |
| `LocalAI.skills.zeroShot` | `YZ.beceri.sifirAtis` |  |
| `LocalAI.skills.zeroShotDefaults` | `YZ.beceri.sifirVarsayilan` |  |
| `LocalAI.skills.predict` | `YZ.beceri.tahmin` |  |
| `LocalAI.skills.addExample` | `YZ.beceri.ornekEkle` |  |
| `LocalAI.skills.matchNames` | `YZ.beceri.adEsle` |  |
| `LocalAI.skills.nameDecision` | `YZ.beceri.adKarar` |  |
| `LocalAI.skills.nameThresholds` | `YZ.beceri.adEsikleri` |  |
| `LocalAI.skills.searchWithin` | `YZ.beceri.icindeAra` |  |
| `LocalAI.skills.validatePipeline` | `YZ.beceri.hatDogrula` |  |
| `LocalAI.skills.examplePipelines` | `YZ.beceri.ornekHatlar` |  |
| `LocalAI.skills.storeStatus` | `YZ.beceri.depoDurum` |  |
| `LocalAI.skills.UNSURE` | `YZ.beceri.EMIN_DEGIL` | Label returned when the classifier is not confident. |
| `LocalAI.skills.cache` | `YZ.beceri.onbellek` | Embedding cache. |
| `LocalAI.skills.tools` | `YZ.beceri.arac` | Text/number/date helpers (pure JS). |

### Embedding cache — `LocalAI.skills.cache` (`YZ.beceri.onbellek`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.skills.cache.status` | `YZ.beceri.onbellek.durum` |  |
| `LocalAI.skills.cache.clear` | `YZ.beceri.onbellek.temizle` |  |

### Helpers — `LocalAI.skills.tools` (`YZ.beceri.arac`)

| English | Turkish | What it is |
|---|---|---|
| `LocalAI.skills.tools.trLower` | `YZ.beceri.arac.trKucuk` |  |
| `LocalAI.skills.tools.trUpper` | `YZ.beceri.arac.trBuyuk` |  |
| `LocalAI.skills.tools.trTitle` | `YZ.beceri.arac.trBaslik` |  |
| `LocalAI.skills.tools.trEqual` | `YZ.beceri.arac.trEsit` |  |
| `LocalAI.skills.tools.plain` | `YZ.beceri.arac.sade` |  |
| `LocalAI.skills.tools.words` | `YZ.beceri.arac.kelimeler` |  |
| `LocalAI.skills.tools.normalizeName` | `YZ.beceri.arac.adNormal` |  |
| `LocalAI.skills.tools.normalizeForEmbedding` | `YZ.beceri.arac.gommeNormal` |  |
| `LocalAI.skills.tools.smartLower` | `YZ.beceri.arac.akilliKucuk` |  |
| `LocalAI.skills.tools.ngramVector` | `YZ.beceri.arac.ngramVektor` |  |
| `LocalAI.skills.tools.ngramEmbed` | `YZ.beceri.arac.ngramGom` |  |
| `LocalAI.skills.tools.ngramId` | `YZ.beceri.arac.ngramKimlik` |  |
| `LocalAI.skills.tools.jaro` | `YZ.beceri.arac.jaro` |  |
| `LocalAI.skills.tools.jaroWinkler` | `YZ.beceri.arac.jaroWinkler` |  |
| `LocalAI.skills.tools.levenshtein` | `YZ.beceri.arac.levenshtein` |  |
| `LocalAI.skills.tools.levRatio` | `YZ.beceri.arac.levOran` |  |
| `LocalAI.skills.tools.tokenSetScore` | `YZ.beceri.arac.belirtecKumeSkoru` |  |
| `LocalAI.skills.tools.nameSimilarity` | `YZ.beceri.arac.adBenzerligi` |  |
| `LocalAI.skills.tools.parseNumber` | `YZ.beceri.arac.sayiCoz` |  |
| `LocalAI.skills.tools.number` | `YZ.beceri.arac.sayi` |  |
| `LocalAI.skills.tools.numbers` | `YZ.beceri.arac.sayilar` |  |
| `LocalAI.skills.tools.amount` | `YZ.beceri.arac.tutar` |  |
| `LocalAI.skills.tools.amounts` | `YZ.beceri.arac.tutarlar` |  |
| `LocalAI.skills.tools.date` | `YZ.beceri.arac.tarih` |  |
| `LocalAI.skills.tools.dates` | `YZ.beceri.arac.tarihler` |  |
| `LocalAI.skills.tools.iban` | `YZ.beceri.arac.iban` |  |
| `LocalAI.skills.tools.ibans` | `YZ.beceri.arac.ibanlar` |  |
| `LocalAI.skills.tools.ibanValid` | `YZ.beceri.arac.ibanGecerli` |  |
| `LocalAI.skills.tools.tckns` | `YZ.beceri.arac.tcknler` |  |
| `LocalAI.skills.tools.tcknValid` | `YZ.beceri.arac.tcknGecerli` |  |
| `LocalAI.skills.tools.vkns` | `YZ.beceri.arac.vknler` |  |
| `LocalAI.skills.tools.vknValid` | `YZ.beceri.arac.vknGecerli` |  |
| `LocalAI.skills.tools.phones` | `YZ.beceri.arac.telefonlar` |  |
| `LocalAI.skills.tools.emails` | `YZ.beceri.arac.epostalar` |  |
| `LocalAI.skills.tools.cardNumbers` | `YZ.beceri.arac.kartNolar` |  |
| `LocalAI.skills.tools.luhn` | `YZ.beceri.arac.luhn` |  |
| `LocalAI.skills.tools.mask` | `YZ.beceri.arac.maskele` |  |
| `LocalAI.skills.tools.cosine` | `YZ.beceri.arac.kosinus` |  |
| `LocalAI.skills.tools.pack` | `YZ.beceri.arac.paketle` |  |
| `LocalAI.skills.tools.topK` | `YZ.beceri.arac.enIyiK` |  |
| `LocalAI.skills.tools.listFromRaw` | `YZ.beceri.arac.hamdanListe` |  |
| `LocalAI.skills.tools.softmax` | `YZ.beceri.arac.softmax` |  |
| `LocalAI.skills.tools.multiply` | `YZ.beceri.arac.carp` |  |
| `LocalAI.skills.tools.evalCondition` | `YZ.beceri.arac.kosulDegerlendir` |  |
| `LocalAI.skills.tools.compileExpression` | `YZ.beceri.arac.ifadeDerle` |  |
| `LocalAI.skills.tools.fillTemplate` | `YZ.beceri.arac.sablonDoldur` |  |
| `LocalAI.skills.tools.readField` | `YZ.beceri.arac.alanOku` |  |
| `LocalAI.skills.tools.signaturePreprocess` | `YZ.beceri.arac.imzaOnIsle` |  |
| `LocalAI.skills.tools.signatureFitSquare` | `YZ.beceri.arac.imzaKareyeOturt` |  |
| `LocalAI.skills.tools.signatureGray` | `YZ.beceri.arac.imzaGri` |  |
| `LocalAI.skills.tools.signatureFeatures` | `YZ.beceri.arac.imzaOzellik` |  |
| `LocalAI.skills.tools.functions` | `YZ.beceri.arac.islevler` |  |
| `LocalAI.skills.tools.hasWasm` | `YZ.beceri.arac.wasmVar` |  |
| `LocalAI.skills.tools.disableWasm` | `YZ.beceri.arac.wasmKapat` |  |

## Small glossary of field names you will meet

| Turkish | English | | Turkish | English |
|---|---|---|---|---|
| `metin` | text | | `etiket` | label |
| `skor` | score | | `hepsi` | all (scores) |
| `rol` / `roller` | role / roles | | `icerik` | content |
| `sinyal` | (abort) signal | | `ilerleme` | progress |
| `parca` | chunk / token callback | | `iptal` | cancelled |
| `gorsel` / `gorseller` | image / images | | `sema` | schema |
| `ornekler` | examples | | `aciklama` | description |
| `esik` | threshold | | `kume` / `uyeler` | cluster / members |
| `satirlar` / `kelimeler` | lines / words | | `kutu` / `guven` | box / confidence |
| `dil` | language | | `tablo` | table |
| `adimlar` / `tur` | (pipeline) steps / type | | `girdi` / `cikti` | input / output |
| `ad` | name | | `boyut` | size / dimension |
| `ozet` | digest | | `surum` | version |
| `var` | available | | `yuklu` | loaded |
| `eksik` | missing | | `durum` | status |
| `hata` / `kod` | error / code | | `ayar` | settings |
| `azamiToken` | max tokens | | `sicaklik` | temperature |
