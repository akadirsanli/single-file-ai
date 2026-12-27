# User guide (v1.0.0)

Local AI that runs as a single HTML file with no internet connection. There is nothing to install: no Python, no Ollama,
no graphics card. It runs on the CPU and RAM of the machine. No data leaves the computer (in the tests the number of
external requests was 0, and the page's Content-Security-Policy forbids all network access).

> **Important.** Everything described here was tested only on Linux, in headless (windowless) Chromium. Nothing was run
> on Windows, in Edge, or on a real laptop. If you are on Windows, start with the
> [first-run checklist](#11-first-run-checklist-for-windows-untested) at the end. Measurements: [`MEASUREMENTS.md`](MEASUREMENTS.md).

> **About the labels and the language.** The interface is available in English and Turkish. A **TR / EN** switch sits in
> the header of the app and of the chat window; the choice is remembered in that browser. Without a choice the page follows
> the browser language (Turkish for a Turkish browser, English otherwise). This guide uses the English labels exactly as the
> interface shows them and gives the Turkish label in parentheses, for example **Chat (Sohbet)**.
> Two parts are drawn by the embedder module and were still labelled in Turkish when this guide was written: the **Embed
> (Göm)** tab and the add-language-model panel. For those the guide describes each control by what it does and quotes the
> Turkish label you see on screen; the English wording used here for them is a description, not a label.
> In the English interface the detail text of some kernel errors and warnings is also still Turkish.
> File names and API names are the original (Turkish) ones.

## 1. Which file do I need?

There are three builds of the same kernel. Sizes are decimal megabytes (the "MB" a file manager shows).

| Build | File | Size | Contents | Use it when |
|---|---|---|---|---|
| Lite (Hafif) | `YZ_Cekirdek_v1.0.0_Hafif.html` | 162 MB | text embedding + image embedding + OCR, **no language model** | you need classification, matching, routing, clustering, pipelines and OCR, or as the starting point for adding the language model |
| Standard (Standart) | `YZ_Cekirdek_v1.0.0_Standart.html` | 862 to 872 MB | Lite + language model (Qwen3.5-0.8B Q4_K_M) | daily use. Images are read with OCR and the text is given to the language model |
| Full (Tam) | `YZ_Cekirdek_v1.0.0_Tam.html` | 1,006 to 1,027 MB | Standard + vision projector (mmproj Q8_0) | you also want to ask about images that contain no text (photos, shapes) |

(The two sizes are for a file saved from the browser and a file produced by the command-line builder; they contain the same assets.)

Without a language model the Lite build still does classification, teaching, matching, routing, clustering, pipelines, OCR and the
signature gallery. Chat, language-model field extraction and image questions answer "the language model is not installed in this file"
and show the steps below.

You can build these files yourself (`node core/build/build.mjs --manifest=models/manifest.<name>.json`, see the repository README), or
start from a Lite file and add the language model inside the browser as described next.

## 2. Adding the language model from a split pack, and saving one file

A file with the language model is 0.8 to 1 GB, which some transfer and hosting channels do not accept as one file. The language model can
therefore travel separately as a **split pack** and be added **inside the browser**. No Python, command line or other program is needed.

Pack files (binary sizes in MiB):

| File | Size | What |
|---|---|---|
| `YZ_Model_Qwen3.5-0.8B.yzpaket.json` | 2 KB | pack descriptor (part names, sizes, SHA-256 digests) |
| `YZ_Model_Qwen3.5-0.8B.p1` | 256.0 | language model, part 1 |
| `YZ_Model_Qwen3.5-0.8B.p2` | 251.8 | language model, part 2 |
| `YZ_Model_Qwen3.5-0.8B.gorsel` | 110.6 | optional: vision add-on (to ask about images without text) |

Pack files are not opened by double-click; they are only selected in the step below. Renaming them is harmless (parts are recognised
by size), but their content must not change. A pack is produced on a build machine with
`node embedder/paket-cli.mjs --manifest models/manifest.tam.json --ad YZ_Model_Qwen3.5-0.8B --cikti <dir>`.

Steps:

1. Put the Lite HTML on a local disk and double-click it (Chrome or Edge).
2. Find the add-language-model section (**Dil modeli ekle**): at the top of the **Status (Durum)** tab (also in the Chat and Embed tabs).
3. Press the button that selects the pack files (**Paket dosyalarını seç…**) and select `.yzpaket.json`, `.p1`, `.p2` (and `.gorsel` if you want it) **together**
   (multi-select with Ctrl), or drag them onto the dashed box. Order does not matter; if you select them one at a time the missing ones are
   listed and the process starts by itself once the set is complete.
4. The parts are verified with SHA-256, joined and written to the browser's model store (about 15 to 21 s in our runs; the whole browser used
   about 0.7 to 1.3 GB of RAM). When the panel reports that the model was added and is active ("… eklendi ve etkin"), chat, field extraction and image questions work in that page at once.
5. In the same section press the save-as-single-file button (**Tek dosya olarak kaydet**). This took 25 to 35 s in our runs, and the browser used
   2.0 to 3.4 GB of RAM in total meanwhile. If Chrome/Edge opens a "Save as" dialog, choose a location and save; if you close the dialog the
   page says the save was cancelled ("Kaydetme iptal edildi.") and you can press the button again.
6. The downloaded file is one HTML that also contains the language model. From now on use only that file; it can be carried to another computer on its own.

| Open file | Added | Downloaded file | Size (MiB) |
|---|---|---|---|
| `YZ_Cekirdek_v1.0.0_Hafif.html` | p1 + p2 | `YZ_Cekirdek_v1.0.0_Standart.html` | 822 |
| `YZ_Cekirdek_v1.0.0_Hafif.html` | p1 + p2 + gorsel | `YZ_Cekirdek_v1.0.0_Tam.html` | 959 |

Both combinations were tested: the downloaded file was opened in a fresh browser with an empty store; chat, field extraction, classification
and OCR worked; the SHA-256 of the language model inside it equalled that of the original model file (Linux, headless Chromium only).

Things to know:

- If you reload the page before saving the single file, the language model is switched off but not deleted: the same section then shows a button
  that activates the language model added earlier in this browser (**Bu tarayıcıda daha önce eklenen dil modelini etkinleştir**), so you do not have to select the files again. The store is shared by every copy
  of the kernel on the same computer and browser profile. Clearing the browser's site data also clears the store.
- Error messages (shown in Turkish; their meaning): "pack descriptor not selected" (the `.yzpaket.json` is missing), "missing part: …" (select that file too), "file missing or
  partially downloaded" (size mismatch; download again), "content corrupt (SHA-256 digest mismatch)" (damaged in transfer; download again),
  "does not belong to this pack" (wrong file, or a second copy of the same part; select the part that is still missing). With a faulty pack the
  model is not activated and nothing is written to the store.
- To check a downloaded part by hand on Windows, compare the output of `certutil -hashfile YZ_Model_Qwen3.5-0.8B.p1 SHA256` with the `sha256`
  value inside the `.yzpaket.json` (it opens in Notepad). This command was not run by us.

## 3. Opening the file

1. Copy the file to a **local disk** (do not open it directly from a network drive, from inside a zip, or from an e-mail attachment).
2. Double-click it; it should open in Chrome or Edge. Large files show a "loading" bar for a few seconds
   (our measurement: files with the language model about 7 s, Lite files about 2.5 s; your machine may be slower).
3. Models are loaded into memory on first use: the first chat answer is delayed by about 12 to 13 s, the first classification by about 1.5 s,
   the first OCR by about 1 s. Later calls are fast.

Memory: with the Standard file open and only classification/OCR in use, the browser used about 2.2 GB in total; with the language model running
about 2.8 to 3.7 GB; with every flow run one after another the peak was 4.4 GB (4.8 GB while saving a single file). On an 8 GB machine close
other heavy programs and extra tabs. **Unload (Bellekten boşalt)** in the Status tab drops the models from RAM.

## 4. The tabs

- **Chat (Sohbet).** Conversation. The answer streams in; **Stop (Durdur)** cuts it. The default answer length is 256 tokens (about 30 s); an
  answer that hits the limit, or is cut because it started repeating itself, gets a note saying so. Earlier messages are not processed again
  (in most turns the first word arrives in about 2 s); in the turn after a long answer they sometimes are, and the first word is delayed by 9 to 16 s.
  **The chat history is lost when the page is reloaded.**
  Paste an image with **Ctrl+V**: it is attached as a thumbnail. "Read text from image" (Görselden metni oku) only runs OCR (fast; compare the
  digits with the source, as the warning under the text says). If you send the image together with a question, it is read first and the language
  model then answers. In the Standard file, a question about an image **without text** (photo, shape) does not call the model; a warning says
  "this file has no vision model, use the Full build".
- **Pipeline (Hat).** Batch work. Paste rows from Excel → choose steps → result table → CSV or clipboard. There is a progress bar and a Cancel
  button; an interrupted job resumes where it stopped. If a step's input column is not in the data the pipeline does not run and tells you which
  step lacks which column.
  - *Classify (Sınıflandır)*: one line per label, `label | description | example1; example2` (descriptions and example phrases raise accuracy markedly).
  - *Route (Yönlendir)*: each route has an "example phrases" column.
  - *Extract fields (Alan çıkar)*: enter text + expected-output pairs in the "Examples" table under the field table (10 to 20 examples recommended).
  - *Match (Eşle)*: choose the match type. **Name (spelling similarity)** (Ad / unvan; default, threshold 0.88), **Find the name inside the
    text** (a name inside a long description; threshold 0.85), **Semantically similar text (embeddings)**. Embedding scores are very close together
    (even unrelated texts score above 0.8); do not use them to match names. Score columns are always written with three decimals.
  - *Rule (Kural)*: a table of Column / Condition / Value / Value to write. Conditions: contains, does not contain, equals, starts with, greater
    than, at least, less than, at most, between (low - high), between / at least "ignoring the sign", is empty, is not empty, regular expression
    (advanced). In the Turkish interface numbers are typed the Turkish way (9.000 · 9.500,50 · range: `9.000 - 10.000`); in the English
    interface both that notation and `9,500.50` are accepted, and amounts are shown as `1,284.35`. One rule row is one condition; for "A and B" chain two rule steps or use the JSON view.
- **Teach (Öğret).** Train your own classifier from labelled examples (takes seconds). Accuracy and a confusion table are shown. The trained model
  is persistent (it survives a reload), can be used as a step in a pipeline, and can be exported/imported as JSON. The example text you typed is
  cleared from the box on reload; **Edit examples (Örnekleri düzenle)** in the model list brings a saved model's examples back into the box.
- **Embed (Göm).** Drawn by the embedder module (Turkish labels, see the note at the top). (0) add the language-model pack (section 2; hidden when the language model and vision add-on are already in the file),
  (a) save this kernel as a single file (can be done several times in a row; if the browser's temporary storage fills up a warning appears and the
  save is retried after a few seconds), (b) embed the kernel into another HTML tool, (c) add or replace a model from disk.
- **Status (Durum).** With no language model, the add-language-model panel is at the top (section 2). Which models are present/loaded, a speed
  test (**Measure speed**, tokens/s), memory, version; **Load** / **Unload** per model. Sizes are decimal MB/GB.

## 5. Which route for which job (according to the measurements)

These small models do not do every job equally well. Prefer the routes in this order:

| Job | Use | Measured (synthetic data) |
|---|---|---|
| Amounts, dates, IBANs, ID numbers, known institution names | Pipeline → **rule** step | exact; 2,000 rows instantly |
| Category / type / class | a classifier trained in the **Teach** tab | 86 to 93% with 12 to 20 examples per class; 2,000 rows in about 16 s |
| Classification or routing with no labelled examples | Pipeline → classify / route (write label + description + 5 example phrases) | 88% / 91%; 76% with bare labels |
| Name matching (word order, abbreviations, company suffixes) | Pipeline → match, kind "Name / title" | correct at rank 1: 99%; score ≥ 0.955 is "certain" (129/132 correct), look at 0.88 to 0.955 by eye |
| Text from a screenshot | Chat → "Read text from image", or Pipeline → read | error-free on a clean screenshot; about 0.7 s. On a small or blurry image digits can be misread and the confidence score does not show it |
| Field extraction from free text | Pipeline → **extract**, always with 10 to 20 examples | all three fields right: 65%; about 8 s per row |
| Questions about an image | Chat (image with text: the OCR route) | 4 to 7 of 8 questions right on images with text (varies from run to run), about 5 to 17 s |
| Chat, summaries, explanations | Chat | weak; see below |

- The classifier shows rows it is "not sure" about separately; look at those yourself. Adding examples is what raises accuracy the most.
- Use the language model **not for every row** but for the minority that rules and the classifier cannot solve: asking it about 2,000 rows one by
  one takes hours (first row about 2 min, later rows about 8 s each).
- The language model **can make things up**. In testing, asked on its own "How many days are there in a week?" it answered "4 days"; inside a
  conversation it said "7 days" and then added a meaningless explanation; in one run it computed 147,250.40 + 2,749.60 as 149,999.99; on a
  receipt question it gave the right amount and then appended unrelated paragraphs. Look up every number and name it produces in the source text;
  do not ask it to calculate; do not pass on sentences it wrote without checking them. This is a limit that comes from the size of the model; settings do not fix it.

## 6. Embedding the kernel into your own HTML tool

1. Open the Standard (or Lite/Full) file → **Embed (Göm)** tab → the button that selects an HTML file (**HTML dosyası seç…**) and pick your tool.
2. Mode: **Full (Tam)**: the models go inside too and the result travels to another computer as one file. Leave the chat-button box ticked if
   you want a floating chat button.
3. Press the embed-and-save button (**Göm ve kaydet**) → a new file is downloaded (`<tool name>_YZ_tam.html`). Your original file is not changed.

In the resulting tool a chat button appears in a corner, and your own code reaches every capability through `window.YZ`
(`YZ.siniflandir`, `YZ.cikar`, `YZ.oku`, `YZ.esle`, `YZ.hat`, `YZ.imza`, …; English aliases on `window.LocalAI`, see [`API-names.md`](API-names.md)).
The remove-embedding button (**Gömmeyi sök**) gives the original file back byte for byte. The same operation is available offline from the command line:

```
node embedder/embed-cli.mjs gom    --ev tool.html --cekirdek kernel.js --manifest manifest.json --cikti tool_YZ.html [--mod ince|tam]
node embedder/embed-cli.mjs cikar  --ev tool_YZ.html --cikti tool.html        # remove
node embedder/embed-cli.mjs incele --ev tool.html                              # inspect
```

For a smaller file, untick the language model under the list of capabilities to embed ("Gömülecek yetenekler:") before embedding. This checkbox in the UI was not tested separately
(lite tool files were produced from the command line). A file produced this way from the UI may not accept the language-model pack later
(the language-model engine is left out; the add-language-model panel says so). From the command line, pass `--motorlar llm` to keep the engine in.

**Thin mode (ince)** embeds only the kernel code and the manifest; the models then come from the shared browser model store (next section).

## 7. Adding or replacing a model, and the shared model store

**Embed → the button that selects a model file (Model dosyası seç…)**: a `.gguf` (language model, vision projector, LoRA adapter), an ONNX folder (embedding model) or a
`.traineddata` file (OCR language). The file is taken into the browser's model store and the capability it belongs to is detected automatically.
Then use the save-as-single-file button (**Tek dosya olarak kaydet**) to download a new HTML that contains that model; the change is permanent only in the copy you save.
For the split language-model pack use section 2 instead (the pack also carries the model's settings).
Tested (on an earlier build): a 253 MB GGUF was added to a file without models (3 s), chat worked, and a new 345 MB single file was produced and opened.

**The shared model store.** Chromium gives every page opened from `file://` the same storage, whatever folder the file is in. The kernel uses an
IndexedDB database there (`yz_depo`) as a content-addressed model store: a model added in one copy of the kernel is available to every other copy
(including thin embeddings in your own tools) in the same browser profile on the same computer. Entries are verified against their digest when
read. Clearing the browser's site data deletes the store. Behaviour under storage pressure (eviction) was not tested.

Models that were tried: Qwen3.5-0.8B (chosen), gemma-3-1b (slightly more fluent Turkish but half the speed and far worse at extraction),
Qwen3-0.6B, gemma-3-270m, SmolVLM-500M (these three were not useful). A bigger model means better chat but lower speed and more RAM.
Details: [`DESIGN.md`](DESIGN.md).

## 8. "Learning" and fine-tuning

There are three levels; the first two work today, the third is only prepared.

1. **The Teach tab (immediate).** Give the rows you corrected as labelled examples; the classifier is retrained in seconds. This is where the
   real gain is in daily work.
2. **Extraction with examples.** Add 10 to 20 correct examples to the "extract" step of a pipeline. Measured: no examples 23% → 8 examples 51% → 17 examples 63%.
3. **Fine-tuning the language model (LoRA).** A recipe exists ([`FINE-TUNING.md`](FINE-TUNING.md)). **Training, conversion and a quality
   measurement with a trained adapter were not run**; only the adapter loading path was tested, with a random adapter. "Ready for fine-tuning"
   therefore means: the slot and the data path exist, the result is not proven.

Realistic expectation: a model of this size can improve noticeably on a narrow, repetitive task with a few hundred corrected examples; general
chat and reasoning quality will not reach the level of large hosted models through fine-tuning.

## 9. Troubleshooting

| Symptom | What to do |
|---|---|
| The page stays blank or scripts do not run | Open the file from a local disk in Chrome or Edge. A managed browser policy that restricts scripts or IndexedDB on local files can prevent the kernel from starting; note the on-screen error. |
| "The language model is not installed in this file" | You have a Lite file. Add the pack (section 2) or use a Standard/Full file. |
| The pack is rejected | See the error list in section 2: missing descriptor, missing part, partial download, digest mismatch, foreign file. |
| The second save as a single file fails | The save is retried automatically after a few seconds; if the browser's temporary storage is full a warning is shown. Three saves in a row succeeded in our runs. |
| The first answer takes very long | The first chat call loads the model (about 12 s here). A new long prompt takes 13 to 17 s before the first word; the first row of an extraction with 17 examples took about 2 minutes. |
| The answer stops mid-sentence with a note | The 256-token limit or the repetition guard cut it. Ask a narrower question. |
| The answer is wrong or wanders off | Expected with a 0.8B model. Use rules/classifier/extraction-with-examples and verify every number against the source. |
| OCR misreads digits | Happens on small or blurry images, sometimes with high confidence. There is only a warning, no automatic correction. Compare amounts and identifiers with the source image. |
| The browser becomes slow | Memory. Close other tabs/programs, use **Unload** in the Status tab, or use the Lite file. |
| A question about a photo gets a warning instead of an answer | The Standard build has no vision projector; use the Full build. |
| After a reload the language model is gone | It is still in the store: press the button that activates the language model added earlier, then save a single file. |
| A model does not answer for minutes | A watchdog closes an engine that stays silent for 180 s while a job is pending and restarts it on the next call. |

## 10. Known limits

- Never tried on Windows / Edge / a real laptop / 8 GB of RAM. The memory and speed figures belong to a 4-core, 16 GB Linux virtual machine.
- All test data is synthetic (invented transaction lines, generated signatures, clean screenshots). On real data, on scanned / skewed /
  phone-photographed images and on real signatures accuracy may be lower; thresholds should be re-tuned on real data.
- Speed: the language model generates about 7 to 8 tokens/s (roughly 1 to 2 words per second); for long new prompts the first word comes after 13 to 17 s.
- Vision model (Full only): about 25 to 30 s per question; it does not read text as accurately as OCR. For images with text the OCR route is chosen automatically.
- On description patterns it has never seen, a trained classifier drops to about 70%; it recovers when a few examples of the new patterns are added.
- The chat history is lost when the page is reloaded or the file is closed (it is not stored). In a very long chat old messages are dropped when
  the context fills up; this case was not tested separately. Chat export does not include images.
- OCR can misread a digit on a small or blurry image and report high confidence; only a warning is shown.
- Signature similarity (`YZ.imza`) is a similarity ranking for pre-screening, **not forgery detection**; give 3 to 5 references per person; it
  was never measured on real signatures. The signature gallery and the memory budget have no UI; they are used through the API only.
- Category confidence is not a calibrated probability.

## 11. First-run checklist for Windows (UNTESTED)

**None of these steps has been executed on Windows by the authors.** The list says what to check first. Go in order, and note the step
where it fails and the error shown on screen.

1. Does `YZ_Cekirdek_v1.0.0_Hafif.html` (162 MB) open by double-click? Paste a screenshot into the Chat tab and choose "Read text from image".
   Then add the language-model pack as in section 2 and produce `YZ_Cekirdek_v1.0.0_Standart.html` with the save-as-single-file button (Tek dosya olarak kaydet)
   (how many seconds did verification + joining and saving take, was there an error?).
2. The Standard file you produced: how many seconds to open? What is the browser's total memory in Task Manager?
3. Status tab → speed test: how many tokens/s? (Ours: about 7 to 8 generation, about 15 to 16 prompt.) Below 3, the language model is not
   practical on that machine; classification, matching, OCR and rules remain usable.
4. Type "What is the capital of Turkey?" into Chat: does the answer stream in?
5. Train a model with the sample data in the Teach tab; run the ready-made pipeline on a few rows in the Pipeline tab and open the CSV in Excel
   (are non-ASCII letters correct?).
6. Embed → save as a single file (Tek dosya olarak kaydet): does the file download and open? Does a second save right after also work? (The real Chrome/Edge "Save as"
   dialog could not be driven in testing; files were saved through the download path, and the "Save as" path was tried only with a mock writer.)
7. If the browser policy on a managed computer restricts scripts or IndexedDB for local files, the kernel may not start; in that case record the error on screen.
