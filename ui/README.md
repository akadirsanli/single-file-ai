# YZ Kernel — user interface (`ui/`)

One module: `ui.js` (classic script, one IIFE, about 290 KB, the CSS is inside as a string). Everything is drawn inside an open shadow
root; nothing is added to the host document's styles, ids or classes. The only global is `window.YZ` (if it does not exist, a holder
carrying only `{arayuz}` is created).

The interface is available in Turkish and English (see [Interface language](#interface-language)). Identifiers, API names and
storage keys are Turkish, like in the rest of the repository; `docs/API-names.md` has the glossary.

    node build.mjs              # src/*.js + src/stil.css → ui.js and dist/ui-deneme.html
    node test/test.js           # Turkish UI: Playwright, mock engine, file://, network blocked
    node test/en.js             # English UI + language switching; writes the screenshots to shots-en/
    node test/i18n-check.js     # static check of the language table (also run by test/en.js)

    # real kernel (run from ui/; needs the dev test models and the built engines of the root build):
    node build.mjs && node ../core/build/build.mjs --mod=tam --out=test/gecici/tumlesik-tam.html && node test/tumlesik.js

`ui.js` and `dist/` are build output and are not committed. The root build (`node core/build/build.mjs`) reads `ui/ui.js` and runs
`node ui/build.mjs` itself when the file is missing or older than `src/` (the build has no dependencies). The tests build `ui.js` themselves and generate their pages into `test/gecici/`
(ignored by git); they need `playwright` to be resolvable by Node (`npm i playwright`, or `NODE_PATH`).

`dist/ui-deneme.html` is a self-contained demo page (strict CSP, embedded mock engine, every tab works). The mock engine returns
canned text: nothing shown in demo mode is real model output, and the page says so in a visible banner.

## Public interface: `YZ.arayuz`

| Function | Description |
|---|---|
| `uygulamaAc({hedef?, sekme?, tamSayfa?, dil?})` | Opens the tabbed app (Chat / Pipeline / Teach / Embed / Status; tab ids `sohbet`, `hat`, `ogret`, `gom`, `durum`). Full page when `hedef` is missing, is the body, has no height, or covers the whole viewport. Returns `{el, kok, sekmeSec(id), aktifSekme(), sekmeEkle(id, tanim), kapat()}`. |
| `sohbetAc(sec)` | Embedded chat window (floating button + panel). Single instance: a new call with options replaces the previous one, a call without options or with `{gomulu:true}` opens the existing one. |
| `sohbetDugmesi(sec)` | Places only the floating button (panel closed); meant for the embedder's bootstrap loader. |
| `kapat({kaldir?, uygulama?})` | Minimises the window; `kaldir:true` removes it from the DOM; `uygulama:true` also closes the app. |
| `kaydetSekme(id, {baslik?, kur(el, api)})` | Tab hook (below). |
| `dil()`, `dil('tr'\|'en'\|'oto')` | Reads / sets the interface language (below). |
| `sekmeSec(id)`, `tema('acik'\|'koyu'\|'oto')`, `onayarlar`, `sahteKur()` | Helpers: select a tab, set the theme, the chat presets, install the mock engine. |

Auto-open: if the document has an element with the `data-yz-uygulama` attribute (its value = the start tab, optional), the app is
mounted into that element on DOMContentLoaded (this is how the slot placed by the kernel build works). `data-yz-dil="tr|en"` on the
same element sets the default language.

### `sohbetAc` options

`baglam` (a function — synchronous or returning a Promise — or a value; `string` | `{baslik, metin}` | an object (serialised as
JSON); it is called again on every send and appended to the system message as "Tool context" / "Araç bağlamı"; the user can turn
it off with a checkbox), `baslik`, `konum` (`'sag-alt'` default | `'sol-alt'` | `'sag-ust'` | `'sol-ust'`), `acik` (default true),
`sistem`, `onayar` (`'genel'|'inceleme'|'belge'`), `oneriler` (string[]), `dugmeMetni`, `hedef`, `tema`, `dil`, `baglamAzami`
(12000 characters), `yerTutucu`, `yanitGeldi(sonuc)`, `azamiToken`, `sicaklik`, `kacin`.

Handle: `{el, kok, ac(), kapat(), acikMi(), gonder(metin), yaz(metin), gorselEkle(blob), temizle(), durdur(), mesajlar(),
baglamDegistir(b), konum(), yerlestir(), kaldir()}`

Texts the host passes in (`baslik`, `oneriler`, `dugmeMetni`, `yerTutucu`, `sistem`, the context) are shown as given; the host is
responsible for their language (`YZ.arayuz.dil()` tells which one is active).

### Embed tab / extra-tab hook

    YZ.arayuz.kaydetSekme('gom', { baslik: 'Göm', kur: function (el, api) { /* draw into el */ return { goster(){}, gizle(){} }; } });

- `id === 'gom'` fills the slot of the built-in Embed tab (`[data-yz-yuva="gom"]`); any other id adds a new tab before Status.
- It can be called before or after the app opens; `kur` is called once, the first time the tab is shown (and again after a language
  switch, because the app is rebuilt).
- `el` is inside the UI's shadow root (host CSS does not reach it; the UI's classes `dugme`, `girdi`, `kart`… can be used).
- `api`: `{YZ, kok, panel, h, dugme, alan, ikon, secim, onayKutusu, bildir, kopyala, indir, dosyaSec, bayt, sayi, tema, sekmeSec, dil}`
  (`api.dil` is `'tr'` or `'en'`).
- Without a registration the Embed tab shows "The Embedder module is not loaded on this page".

## Interface language

Two languages, no dependencies. Which one is used, in order:

1. **The user's explicit choice**: the TR / EN switch in the app header and in the chat-window header, or `YZ.arayuz.dil('tr'|'en')`.
   It is stored in `localStorage` under `yz_arayuz_dil` and survives reloads. `YZ.arayuz.dil('oto')` forgets it.
2. **The host's default**: the `dil` option of `uygulamaAc` / `sohbetAc` / `sohbetDugmesi`, or `data-yz-dil` on the auto-open
   element. Not stored; it never overrides an explicit choice.
3. **The browser**: `navigator.language` starting with `tr` → Turkish, anything else → English.

`YZ.arayuz.dil()` returns the active language. To force a language in a test, set the stored choice before the script loads
(`localStorage.setItem('yz_arayuz_dil', 'tr')`, this is what `test/test.js` does) or call `YZ.arayuz.dil('tr')`.

Switching at runtime rebuilds the UI inside the same host element and shadow root; handles returned earlier stay valid. Carried
across the switch: the conversation (a reply that is still streaming is stopped and dropped), the system prompt / preset, the
draft and attachments, the pipeline definition and its data, the labelled examples and the model name on the Teach tab. Not
carried: the pipeline result table and the speed measurements on the Status tab.

What follows the language, besides the labels:

- **System prompts.** The three chat presets have an English variant; the English general assistant is told to "reply in the language
  the user writes in". The Turkish presets are unchanged. A system prompt the user has edited ("Custom") is kept as is.
- **Examples.** The example pipelines, the sample table and the labelled sample on the Teach tab have English counterparts
  (English column names such as `description`, `category`; `1,284.35`-style amounts). New step output columns default to English
  names (`label`, `fields`, `match`…) instead of `etiket`, `alanlar`, `eslesme`….
- **Number formats.** `1,284.35` and `95.0%` in English, `1.284,35` and `%95,0` in Turkish. Numeric sorting, filtering and number
  rules accept both notations in English; Turkish behaviour is unchanged.
- **Kernel errors.** Kernel errors carry Turkish messages and a stable code (`hata.kod`). In English the UI maps known codes to
  English text (`HATA_EN` in `src/15-dil.js`); for generic codes (`GIRDI`, `TANIM`, `GECERSIZ`…) it shows an English heading followed
  by the original detail; unknown codes show the original message.

Still Turkish when the UI is English: the detail text of generic and unknown kernel errors, the kernel's own warnings and
per-row error texts, and the Embed tab, which is drawn by the embedder module (it can read `api.dil`).

### Adding or changing a string

Turkish is the source text, gettext style: `L('Gönder')` returns the string itself in Turkish and its entry from the `EN` table in
`src/15-dil.js` in English. `{0}`, `{1}` are placeholders; `{0|row|rows}` picks the singular or plural in English. `Lb('ctx', '…')`
is for a Turkish string that needs different English texts in different places. `N('…')` / `NB('ctx', '…')` only mark a string in a
module-level table, which is translated where it is used. Turkish output therefore never goes through the table and stays exactly
as written in the code. `node test/i18n-check.js` fails on a marked string without an English entry, an unused entry or
mismatching placeholders.

## Load order

- Kernel loaded first: the module registers with `YZ.ekle('arayuz', {arayuz})` (it overwrites the kernel's `_yzBos` placeholders).
- `ui.js` loaded first: `window.YZ` is an accessor trap; a later `window.YZ = {...}` assignment keeps `arayuz`.
- The mock engine is installed only when the UI opens and `YZ.durum` / `YZ.sohbet` are not functions (`YZ.sahte === true`, visible
  "Demo mode" banner).

## CSP / environment

No inline `style=` is used (constructable stylesheet; works under `style-src 'none'`). Needed: the script itself and
`img-src blob: data:`. No network request is made. The mock engine's `js` step needs `unsafe-eval` (the real kernel does not need it
for `ifade`). Storage: IndexedDB `yz_arayuz` (`hatlar`, `ayarlar`; in memory if unavailable), localStorage
`yz_arayuz_tema|sekme|onayar|dil`.

## Behaviour worth knowing

- **The floating chat button does not cover clickable elements of the host page.** `sohbetAc` probes what is under the button
  (`elementsFromPoint`, 3×3 points); if there is a button, link, form element or `cursor:pointer` underneath, it first slides along
  the same corner in 56 px steps, then tries the other corners. It looks again when the page changes (MutationObserver, resize) and
  does not move if its place is free. `sec.kacin:false` turns this off. The handle has `konum()` → `{konum, kayma}` and `yerlestir()`.
- **Drag and drop does not leak**: the chat root stops `dragenter/dragover/dragleave/drop` (the embedder's shield covers the same events).
- **Theme**: the embedded window (when the standalone app is not open) follows the host's theme: `data-theme` / `data-bs-theme` /
  a class (`dark`, `koyu`…) → else the brightness of the body background → else `color-scheme`. `sec.tema:'acik'|'koyu'` pins it.
- **No model** (thin file + empty store, or a broken payload): a warning banner at the top (`[data-yz-eksik]`: which capabilities do
  not work + what to do + "Choose model files…"), the empty chat state says why, Send is disabled, the floating button reads
  "no model". "Choose model files…" matches the chosen files against the missing assets of the manifest by name + size + digest and
  puts them into `YZ.depo`. On the Status tab (full copy): **"Save models to browser storage"** (`YZ.varlik.depoyaAktar`).
- **Pipeline**: empty step forms are reported with their UI names and marked before anything runs; placeholders start with "e.g.".
  A paste of ≥ 200,000 characters is not kept in the text box (the first lines are shown, the box becomes read-only), parsing runs
  in 40 ms slices, the progress text is updated at most 4 times a second. In CSV / clipboard output, **text** cells that start with
  `= + @`, a tab, a carriage return, or `-` followed by a non-digit get a leading `'` (number cells are left alone).
- **Teach**: method names "kNN (nearest neighbour)" / "Logistic regression", the kernel's `uyarilar` (warnings) are shown, and a
  note appears once when there is no persistent store.
- **Chat with images**: on a model that cannot read images, a message with an image is answered through the OCR fallback (see the
  notes of `engines/llm`).
- **Tab bar**: `‹ ›` arrows and edge fading when it overflows; below 640 px the brand text is hidden. The root element's `lang`
  follows the interface language (so uppercase headings get the Turkish İ only in Turkish).

## Deviations from `docs/SPEC.md` and assumptions

1. Outside the spec but used (degrades gracefully when missing): `YZ.yukle(rol)`, `YZ.bosalt(rol)` (without them Load makes a warm-up
   call and Unload is disabled), `YZ.ekle`, `YZ.varlik.liste()` (for model sizes), `YZ.olay` (status / progress).
2. Additional entry points: `uygulamaAc`, `kaydetSekme`, `sohbetDugmesi`, `sekmeSec`, `tema`, `dil`, `onayarlar`, `sahteKur`;
   `sohbetAc` returns a handle.
3. Pipeline steps follow the format of `skills/src/07-hat.js`: `kural` → `kurallar:[{eger:{alan,op:'regex',deger}, ise}]`, `degilse`;
   `js` → `ifade`; `sohbet` → `istem` (`{column}` template, no `girdi`); `siniflandir`/`esle`/`yonlendir` output a scalar +
   `<cikti>_skor`. A row error `_hata` may be an object (`{mesaj, ad}`) or a string; on cancel the resolved result (`ozet.iptal`,
   `_adim`) is shown as "Cancelled". `ilerleme` is accepted both as `(biten, toplam)` and as `{biten, toplam, oran}`.
4. If the `YZ.ogret` result has `karisiklik` (+`etiketler`), that confusion matrix is shown; otherwise the UI computes a ≤5-fold
   cross-validation itself with temporary `__cg_*` models and deletes them. Models whose name starts with `__` are hidden in lists.
5. Speed is measured only through the public API (sohbet/gom/oku/gorselGom); no separate benchmark endpoint is assumed.
6. Downloaded file names are converted to ASCII (Chromium turns a `download` name with Turkish letters into "download").

## Known limits

- .xlsx files are not read (paste from Excel / CSV / TSV); the Teach tab takes text examples only (no image examples).
- The chat export does not contain images. The UI does not trim the conversation to the context window itself; the llm engine trims
  what does not fit and the UI shows its note (or its error) on the message.
- Ctrl+V and drag-and-drop were tested with synthetic events. Everything was measured only in headless Chromium on a 4-core Linux
  VM; nothing was run on Windows, Edge or a desktop Chrome.
- The English texts were not reviewed by a second person, and no language other than Turkish and English exists.

## Tests

| Command | What it covers | Result (headless Chromium, 4-core Linux VM) |
|---|---|---|
| `node test/test.js` | Turkish UI on the mock engine: all tabs, chat window inside a hostile host page, load order, CSP, keyboard, narrow screens | 121 / 121 |
| `node test/en.js` | English UI: no Turkish left on any tab (text nodes, placeholders, aria-labels, titles), runtime switch, persistence, `navigator.language` fallback, overrides, error-code mapping, English presets, header layout at 340 / 480 / 760 px in both languages | 90 / 90 |
| `node test/i18n-check.js` | every marked string has an English entry, no unused entry, placeholders match | ok, 608 entries |
| `node test/tumlesik.js` | the real kernel + skills + engines with the dev test models, Turkish then English | 21 / 21 |

## Directory

`src/` (10-arac helpers, 15-dil language, 20-sahte mock engine, 30-sohbet chat, 40-hat pipeline, 50-ogret teach, 60-durum status,
70-kabuk shell, stil.css) · `build.mjs` · `test/` (test.js, en.js, tumlesik.js, i18n-check.js, fixtures.js) · generated and ignored:
`ui.js`, `dist/`, `test/gecici/`, `test/sonuc.json`, `shots/`, `shots-en/`.
