# Embedder (`embedder/`)

Embeds the kernel into another single-file HTML tool, produces a single-file copy of the running kernel, and adds models from disk.
One file: `embedder.js` (classic script + CommonJS; no dependencies; safe to embed inside a script element — a script closing tag or an
HTML comment opener never occurs in it literally). `core/build/build.mjs` picks it up as a module from `embedder/embedder.js`
(**do not put .js files into `embedder/dist/`**, otherwise those are read instead).

Identifiers, option names and error codes are Turkish (the project's original language). The texts shown to the end user (panels,
status lines, warnings, errors) exist in Turkish and English; see [Interface language](#interface-language). A short
glossary: *gömücü* = embedder, *göm* = embed, *çıkar/sök* = extract/remove, *incele* = inspect, *ev (sahibi)* = host, *eklenti* = add-on,
*yama* = patch, *varlık* = asset, *depo* = store (IndexedDB), *rol* = role, *paket* = pack, *ince / tam* = thin (no assets) / full.

| file | what |
|---|---|
| `embedder.js` | `window.YZ.gomucu` (browser) / `require('./embedder.js')` (node) |
| `embed-cli.mjs` | offline CLI that uses the same code (build pipeline) |
| `paket-cli.mjs` | splits a language model into a pack (`.yzpaket.json` + parts) |
| `test/run.mjs` | end-to-end test with a stub kernel (CLI + Chromium, file://, network off; Turkish and English panels) — 129 checks |
| `test/gercek.mjs` | integration with the real kernel build (`dist/YZ_Cekirdek_v<version>.html`: real core + ui, dev models) — 23 checks |
| `test/stub-core.js`, `test/build-stub.mjs` | stub kernel imitating core + trial assets |
| `test/tmp/`, `test/out/` | generated files (git-ignored) |

The tests embed into the synthetic host pages under `test/fixtures/hosts/` of the repository (see `make-fixtures.mjs` there).

## Deviations from the SPEC
1. **Name clash:** in the SPEC `YZ.gom(texts)` is text embedding. The embedder's functions therefore live under `YZ.gomucu.*`:
   `YZ.gomucu.gom(hostFile, …)`, `YZ.gomucu.kendiniKopyala(…)`, `YZ.gomucu.modelYukle(…)`.
2. **Payload attributes:** `data-bp/-i/-len/-sha256/-total/-chunks` + optional `data-gz`. Core's native format is `data-yz/-n/-s`;
   core reads both (the "legacy" path in `20_yuk.js`). The payload index (`data-yz-yuk.varliklar`) is written empty; the totals are on the first chunk.
3. **One script in a copy:** in the produced files kernel + modules sit in one `<script data-yz-cekirdek>` (the build output has a separate
   `data-yz-modul` script per module). Consequence: if a module throws at top level, the following ones do not run either (they would in the build output).
4. **Manifest extension:** for a split GGUF `roller.llm.dosyalar:[…]` (`dosya` = the first part) — the field the llm engine reads.
5. **Style in embedded mode:** if `kaynak().css` is non-empty it travels in an inert `<script type="text/css" data-yz-stil>` so that no global
   CSS leaks into the host (in a standalone copy: `<style data-yz-stil>`). Core currently returns `css:''`.

## Public interface — `YZ.gomucu` (everything returns a Promise)
```
kendiniKopyala({mod:'tam'|'ince', roller?:[…], varliklar?:[name], dosyaAdi?, kaydet?:true, secici?:true, gz?:true, parcaBoyu?, tarih?, eksikleriAtla?, ilerleme?})
    → {yol:'secici'|'indirme'|'iptal'|'yok', dosyaAdi, blob?(absent on the picker path), boyut?, mod, varliklar:[name], roller, eksik}
gom(host: File|Blob|text, {mod:'ince'|'tam', sohbetDugmesi:true, roller?:[…], eklenti?:'oto'|[name…], konum?, kaydet?:false, secici?, dosyaAdi?, gz?, ascii?, tarih?, ilerleme?,
                           kaynak?:{kernelJs, css, manifest, varliklar:Map}})        // without kaynak, YZ._cekirdek is used
    → {yol, blob?, dosyaAdi, rapor:{…incele…, mod, surum, varliklar, roller, eklentiler, yamalar, eklenenBayt}}
cikar(host, {kaydet?})   → {degisti, blob, dosyaAdi, rapor}        removes the embedding; the output is byte-identical to the file before embedding
incele(host)             → {boyut, bom, kodlama, asciiGerek, onceki:{bas,bit,surum,mod,etiket}|null, konum, konumTuru:'body'|'html'|'son'|'onceki',
                            kesBas, kesBit, yzTanimli, csp, uyarilar:[{kod, mesaj}]}
modelYukle(files: FileList|File[]|[{dosya, yol}], {id?, rolAta?:true, ilerleme?}) → {eklenen:[{ad,boyut}], oneriler, uyarilar, manifest, kalici}
modelCozumle(files)      → {kalemler, oneriler, uyarilar}           (analysis only, nothing is written to the store)
rolAyarla(role, definition|null) → {manifest, kalici}    manifest() → manifest    depoListe() → [{ad, boyut, yer}]    depoSil(name)
panel(container) → {el, kok(shadowRoot), yenile(), hazir, kaldir()}        the Embed panel; in its own shadow DOM, no ids / global classes
bagla({cekirdek})        supply the adapter by hand for tests / standalone use      sekmeyeKaydol()   _ic.* (low-level generators for the CLI / build)
dil()  → 'tr'|'en'       dil('tr'|'en') forces the language of the panels and messages, dil('oto') follows the UI / the browser again (synchronous)
```
`ilerleme({asama:'varlik'|'depo', ad, yapilan, toplam})`. Errors are `Error`s with a message in the interface language + a stable `.kod` (`eksik-varlik`, `kodlama`,
`bozuk-gomme`, `bozuk-yama`, `cekirdek-yok`, `depo-yok`, `model-yok`, `girdi`…).
Warning codes: `onceki-gomme`, `yz-cakisma`, `csp`, `csp-var`, `kodlama`, `body-yok`, `html-degil`, `vis-imi`, `cekirdek-yorum`, `yama-atlandi`.

**Saving:** if `showSaveFilePicker` exists and a user gesture is active, the picker opens at the VERY START and the chunks stream straight to
disk (no Blob is built); otherwise Blob + `<a download>`.
**Determinism:** same input + same `tarih` → same bytes. With `gz:false` browser and CLI output are byte-identical; with gzip on, the
compressed chunks may differ between node and Chromium (the decoded content is the same).

## What is expected of core (verified with the real core: `gomucuBag` in `core/src/45_kopya.js`)
```
YZ._cekirdek.kaynak()      → {kernelJs, css, manifest, bas?, son?, kanca?, sonKanca?}    (may be a Promise)
YZ._cekirdek.varliklar()   → Map<name, Blob>   decoded embedded + in-memory assets (may be a Promise) — core removes the payload nodes, so it MUST KEEP the Blobs
YZ._cekirdek.depo          → {koy(name, blob, {ilerleme(done,total)}), al(name) → Blob|null, liste() → [{ad, boyut}], sil(name)}
YZ._cekirdek.manifestYaz(m)  optional; without it role changes are kept inside the embedder for the session (core's is per-session too: persistence = saving the copy)
YZ._c()  payload hook (after every chunk),  YZ._son()  final hook,  script[data-yz-gomme] / [data-yz-manifest] / [data-yz-yuk] are read
```
If `bas`/`son` (the kernel's own shell) are given they are used verbatim in a standalone copy and rewritten as `data-yz-yuk.kabuk` (carried
across generations); otherwise the embedder's default shell (with a CSP meta) is used.
Assets needed for a full copy: the `m/…`/`rt/…` strings in the definitions of the selected roles + the `rt/<engine>/*` files of that role's
engine (llm→llm, embed/imgEmbed→enc, ocr→ocr; no rt for `tur:'statik'`). First `varliklar()`, then `depo.al()`.

## Connection to the UI
* On load `YZ.arayuz.kaydetSekme('gom', {baslik:'Göm' / 'Embed', kur(el)})` is called (retried on DOMContentLoaded if the UI is not there yet). By hand: `YZ.gomucu.panel(el)`.
* The bootstrapper in an embedded copy calls `YZ.arayuz.sohbetDugmesi(settings)` if it exists (the UI's floating button); otherwise it places
  its own button (`div[data-yz-dugme]`, shadow DOM) which calls `YZ.arayuz.sohbetAc({gomulu:true})` on click.
* **Shield:** the bootstrapper stops the propagation of `keydown/keyup/keypress/paste/cut/copy` and `dragenter/dragover/dragleave/drop` at
  the chat host element (`tutamac.el`); otherwise a `1`, `?` or `j` typed into the chat triggers the host's document-level shortcuts (common
  in single-file tools). The host element gets `data-yz-kalkan`. Code that opens the chat without the bootstrapper must do this itself.

## Interface language

Every user-visible string in `embedder.js` is a pair `T('Türkçe', 'English')`; the Turkish text is the original, unchanged. Which one
is shown, first match wins:

1. `YZ.gomucu.dil('tr'|'en')`: an explicit override for this module (not stored); `dil('oto')` clears it.
2. `YZ.arayuz.dil()`: the UI module's current language, when the UI module is loaded. The UI rebuilds its tabs and the chat window on
   a language switch, so the Embed tab and the "add a language model" panels are drawn again in the new language. Text already
   written into a status line is not translated in place; it is gone with the old panel.
3. `localStorage` key `yz_arayuz_dil` (`'tr'` | `'en'`), the choice the UI module stores. This is what applies in a page without the
   UI module.
4. `navigator.language`: starting with `tr` → Turkish, anything else → English.

A panel built by hand with `panel(el)` / `paketPanel(el)` in a page without the UI module keeps the language it was built in; call
`dil(…)` and build it again to switch. The panels carry `lang="tr|en"`. Numbers and sizes follow the language (`1,5 MB` / `1.5 MB`).

Not language-dependent: everything that ends up in a produced file. `gom()` / `kendiniKopyala()` write the same bytes in either
language. The embedded bootstrapper picks the title of its own fallback chat button at run time by rules 3–4 ("Yerel yapay zekâ
sohbeti (çevrimdışı)" / "Local AI chat (offline)"). The `<title>` of the default shell (used only when the kernel supplies no shell of
its own) stays "YZ Çekirdek v…". Values that are data rather than interface text are shown as they are: asset names, file names,
the manifest values `onnx` / `statik`, `yer` values returned by `depoListe()`.

`embed-cli.mjs` prints its warnings and errors in English whatever the system locale; `--dil tr` switches them to Turkish. A pack
definition written by `paket-cli.mjs` carries its texts in both languages (`baslik` / `baslik_en`, `aciklama` / `aciklama_en`, also per
item); the panel shows `baslik_en` in English and falls back to `baslik` for a definition that has none.

The English texts were not reviewed by a second person.

## Embedding format
```
…the host's bytes (untouched)…
\n<!--YZ-CEKIRDEK:BASLA surum=1.0.0 mod=tam gomulu=1 gomucu=1 tarih=…-->
<script type="application/json" data-yz-gomme>{"gomucu":1,"surum":"1.0.0","mod":"tam","gomulu":true,"sohbetDugmesi":true,"roller":[…],"tarih":"…"}</script>
<script type="application/json" data-yz-manifest>{…}</script>
<script data-yz-cekirdek>…kernel JS…</script>
<script data-yz-eklenti="NAME" data-surum="…">…add-on JS (optional)…</script>
<div hidden data-bp="NAME" data-i="K" data-len="STORED" data-sha256="SHA256_OF_RAW_BLOCK" [data-total data-chunks] [data-gz]><!--BASE64--></div><script>window.YZ&&YZ._c&&YZ._c()</script>
<script data-yz-baslat>…final hook + chat button + shield…</script>
<!--YZ-CEKIRDEK:BITIR-->\n
</body>…
```
* Insertion point: the LAST `</body>` that is not inside a script; failing that the last `</html>`; failing that the end of the file. The DOM
  is never re-serialised and the file is never turned into text: `Blob.slice` + a byte scan (4 MiB window).
* Re-embedding: what lies between the markers (+ the two `\n` we add) is cut out and replaced → embeddings never stack; `cikar` returns the original bytes.
* 16 MiB chunks; gzip only for assets where it pays off (the first 1 MiB is tried; below a 5 % gain the asset is not compressed at all; `.gz/.png…` are skipped).
* In the kernel JS a script closing tag becomes `<\/script` and a comment opener `<\!--`; if the host is not UTF-8, kernel and manifest are embedded as pure ASCII with `\uXXXX`.
* Standalone copy = shell `bas` + the same body (`bagimsiz=1`, no `data-yz-gomme`) + `son`.

## CLI
```
node embed-cli.mjs gom      --ev tool.html --cekirdek kernel.js --manifest manifest.json --cikti tool_YZ.html [--mod ince|tam] [--varlik-dizini d] [--varlik name=path]…
                            [--roller llm,embed] [--motorlar llm] [--sohbet-dugmesi 0|1] [--css f] [--parca-mb 16] [--tarih ISO|yok] [--gz 0|1] [--ascii 0|1]
                            [--eklenti-kayit registration.js]… [--eklenti oto|name,…] [--kanca js] [--son-kanca js] [--kati] [--olc] [--eksikleri-atla] [--dil tr|en]
node embed-cli.mjs bagimsiz --cekirdek kernel.js --manifest manifest.json --cikti YZ.html [--mod tam|ince] [--bas head.html --son tail.html] …
node embed-cli.mjs cikar    --ev tool_YZ.html --cikti tool.html
node embed-cli.mjs incele   --ev tool.html
```
A JSON report goes to stdout (`bayt`, `sha256`, `konum`, `onceki`, `eklenenBayt`, `eklentiler`, `yamalar`, `uyarilar`…); exit code 0/1/2, and 3
with `--kati` on a clash/CSP warning. `--cikti` equal to `--ev` is rejected. Input is read with `fs.openAsBlob`, output is written as a stream.
Run `node embed-cli.mjs` without arguments for the full help.

## Host-specific add-ons (`eklenti` option, registry, verified patches)

- `YZ.gomucu.eklentiKaydet({ad, baslik, surum, aciklama, tani:{icerir:[string…]}, js, yamalar?, korunan?, adDonustur?})`,
  `eklentiler()`, `eklentiTani(file)`; `gom(file, {eklenti:'oto' | ['name', …]})`.
- The add-on script is written right after the kernel, before the payload nodes, in its own `<script data-yz-eklenti="name">` node.
- Embed tab: when a file is selected, the add-ons all of whose `tani.icerir` strings occur in the file are suggested, ticked.
- `yamalar: [{ara, yerine, adet, aciklama}]` (search, replacement, expected count): if a count does not match or a match touches a `korunan`
  (protected) range, NONE is applied (warning `yama-atlandi`) and the add-on is still embedded. Applied patches are recorded in
  `data-yz-gomme.yamalar`; `cikar()` and re-embedding revert them, so extraction stays byte-exact.
- Registration scripts can be bundled into a kernel build as an optional `hosts` module (`hosts/dist/*.js`; see `core/build/build.mjs`
  `--moduller=`); those loaded before the embedder are taken from the `YZ._eklentiBekleyen` queue. The repository ships no host module; a
  complete worked example is the test fixture `test/fixtures/hosts/demo-addon.js` (version bump with three patch sites, a protected node,
  output-name transform, a plug-in that calls the kernel through the host, and self re-registration so that an embedded copy can reproduce itself).

## Split language-model pack (`.yzpaket.json` + `.pN` + `.gorsel`)

Where the delivery channel limits the size of a single file, the language model is shipped separately as a split pack; the user joins it in the browser.

* Production (on the build machine only): `node embedder/paket-cli.mjs --manifest models/manifest.tam.json --ad YZ_Model_<name> --cikti <dir> [--parca-mib 256] [--baslik "…"] [--baslik-en "…"]`
  → `<ad>.yzpaket.json` (name, title and description in Turkish and English, role definition = the `llm` role of the manifest, items: asset name, size, SHA-256, yz16 digest, part
  names / sizes / SHA-256 digests), `<ad>.p1…pN` (plain byte slices of the GGUF; their sizes must differ from each other — files are
  recognised by size), `<ad>.gorsel` (the mmproj, an optional item; `rolYama: {mmproj}`).
* Browser API (`YZ.gomucu`): `paketCozumle(files)` (matching + a list of problems in the interface language), `paketEkle(files, {ilerleme})` (SHA-256
  verification of the parts → `new Blob(parts)` → `YZ.depo.koy` → yz16 comparison → writes the role definition into the session manifest;
  error codes `paket-tanim`, `paket-eksik`, `paket-bozuk`, `motor-yok`), `paketEtkinlestir()` (re-activates the pack in the store without
  selecting files), `paketDurum()`, `tekDosyaKaydet({ev})` (standalone kernel: `kendiniKopyala`; inside a tool: `gom(ev, {mod:'tam', eklenti})`,
  where `ev` is the tool's own HTML file — a file:// page cannot read its own bytes), `paketPanel(container, {kisa, kuruluysaGizle, degisti, gizle})`
  (the UI; the Status tab, the Embed tab and the chat window use it), `sha256Akis(blob)` (incremental SHA-256 in 4 MiB slices; the file never enters the JS heap).
* To get the LLM runtime into a tool file that has no language model yet: `embed-cli.mjs … --motorlar llm`; without it `paketEkle` fails with `motor-yok`.
* End-to-end test: `test/e2e-paket.cjs` (real files, opt-in; see `test/README.md`).

## Fix round (tester findings)
- The **output name** carries the mode and does not pile up: the default of `gom()` is `<name>_YZ_<mod>.html` (`tool_YZ.html` + tam →
  `tool_YZ_tam.html`); `cikar()` strips the suffixes `_YZ`, `_YZ_ince`, `_YZ_tam`. A given `dosyaAdi` wins (the CLI is unchanged).
- `gom(…, {konum:'sag-alt'|'sol-alt'|'sag-ust'|'sol-ust'})`: preferred corner of the chat button (written to the `data-yz-gomme` settings
  only when given; otherwise the output is byte-identical to before).
- **Panel**: the default for "embed into another tool" is **Tam** (full); when İnce (thin) is selected a note says that the output only works
  in a browser whose model store is filled. File inputs are localised buttons ("HTML dosyası seç…", "Model dosyası seç…", "ONNX model klasörü
  seç…"; the native inputs are hidden, the `data-is` names are unchanged), numbers are formatted for the interface language, the look uses the UI's CSS variables,
  the role editor sits inside the collapsible "Gelişmiş: yetenek (rol) ayarları", and the roles are labelled "Dil modeli", "Metin gömme",
  "Görüntü gömme", "Metin okuma (OCR)".

## Test results
Everything below was measured only in headless Chromium (Playwright) over file:// with the network blocked (`route.abort`), on a 4-core Linux VM.
**Nothing was run on Windows, Edge or a desktop Chrome.**

```
node embedder/test/run.mjs                                   # 129 / 129  (details: embedder/test/out/sonuc.json)
node core/build/build.mjs && node embedder/test/gercek.mjs   #  23 / 23   (embedder/test/out/sonuc-gercek.json; the current embedder.js is injected into the page)
```
`require('playwright')` must resolve (e.g. through `NODE_PATH`). `gercek.mjs` also accepts the path of the build as its first argument, or
`YZ_DIST=<dir>`, and skips when no build is found.

Synthetic hosts (`plain.html`; `strict.html` = BOM + CRLF + upper-case closing tags + own CSP + digest-checked 192 KiB inline payload + own
IndexedDB + modal dialog at start + `</body>` inside script strings; `demo-tool_v1.0.0.html` + its add-on), with the stub kernel in thin and
full mode, and with the real kernel:
* zero console errors / page errors, zero external requests; the only global added is `YZ` (plus its alias object `LocalAI` in builds that have one).
* Host behaviour compared with the original file and found identical: the host's own snapshot (table sum and sort order, digest of the
  visible text, payload digest check, IndexedDB round trip, dialog state, late script), its document-level shortcuts and image paste.
* The host's bytes are identical as prefix + suffix; `cikar` output has the same SHA-256 as the original file; re-embedding ince→tam,
  tam→tam, tam→ince is byte-identical to a direct embedding.
* In full mode the SHA-256 of every embedded asset equals the source file; payload nodes are removed at start-up.
* `gom()` in the browser is byte-identical to the CLI output (thin + full without gzip); the copies downloaded with "Göm ve kaydet" from
  the panel were opened too and behaved the same.
* Add-ons: detection, three verified patch sites, protected node untouched, both "patch skipped" paths (count mismatch, match inside the
  protected range) leave the host bytes untouched, extraction is byte-exact with and without patches, an edited patch site makes `cikar`
  refuse (`bozuk-yama`), panel suggestion and output-name transform.
* modelYukle: GGUF (type/architecture/context from the metadata), `.traineddata`, an ONNX folder (webkitdirectory) → store + role
  suggestion; role form; thin kernel → full copy → on opening, the assets have the same SHA-256 as the user's files; 2nd and 3rd generation copies are byte-identical.
* Real kernel (dev models): the full copy is 27.8 MB (build output 27.9 MB), its 18 assets equal the source, UI + CSP shell carried over,
  panel in the Embed tab; in the embedded copies the UI's chat window opened and a typed `1?j` did not leak to the host.
* Edge cases: no `</body>` / inside a script string / on the 4 MiB window boundary; BOM/CRLF/CR variants; a windows-1254 host; a host that
  defines `window.YZ`; a strict CSP; UTF-16; an unfinished embedding.
* Scale (once, by hand, with an earlier revision): 300 MB of assets → 420 MB of HTML; CLI 2.0 s, peak RSS 212 MB; re-embedding the 423 MB
  embedded file 0.1 s; opening in Chromium 3.4 s, `kendiniKopyala` in the browser (Blob + download) 3.5 s, payload region byte-identical to the source.

## Not verified / known limits
* The real `showSaveFilePicker` dialog cannot be driven headless: the streaming path was only tried with a mock handle (output equal to the Blob path).
* Windows / Edge / desktop Chrome were not tried. Copies larger than about 1 GB and browser peak memory beyond the figures in
  `docs/MEASUREMENTS.md` were not measured.
* The `YZ` clash check and the CSP check are text scans (heuristics); the kernel bundle is assumed to be an IIFE, a clash of top-level
  `const/let` is not checked statically (the tests measure the difference in globals).
* While the host has a modal `<dialog>` (showModal) open, the chat is inert like the rest of the page.
* Observation: over file://, a `blob:` URL created IN THE PAGE could not be `fetch`ed from inside a Blob worker ("Failed to fetch"); sending
  the Blob/bytes to the worker and creating the URL inside the worker works.
* GGUF metadata is read from the first 8 MiB only. File names with spaces / Turkish letters are converted to `_`/ASCII in the asset name.
* The embedder copy inside a kernel build is the one from that build; after changing `embedder.js`, rebuild.
