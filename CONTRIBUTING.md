# Contributing

Bug reports and measurements from real machines are the most useful contributions right now, especially from
Windows, Edge and low-memory laptops, which have not been tested at all.

## Reporting a problem

Please include the browser and version, operating system, RAM, which build you opened (runtime / Lite / Standard / Full),
whether it was opened from `file://` or over HTTP, and the contents of the **Status** tab (it has a copy button).
Do not attach private documents; the synthetic samples in the UI are enough to reproduce most issues.

## Working on the code

```bash
npm run build:engines
npm run build
npm test
```

- The kernel must keep working from `file://` with the network blocked. Never add a runtime network request.
- Turkish UI strings and the Turkish API are a compatibility surface: existing embedded tools match on them. Add English
  through the i18n tables (`ui/src/15-dil.js`, the embedder's table) and the alias table (`core/src/70_adlar.js`).
- Comments, docs, commit messages and test descriptions are English.
- Every claim in the docs that contains a number must say where and how it was measured.
- Do not commit generated files, model weights, or test data derived from real people or real documents.

## Licence

By contributing you agree that your contribution is licensed under Apache-2.0.
