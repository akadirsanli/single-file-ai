// Builds ui.js: src/*.js + src/stil.css → one IIFE (ui.js) and a single-file demo page (dist/ui-deneme.html).
// Both outputs are generated (not committed); the root build bundles ui.js, so run this first:  node ui/build.mjs
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const kok = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(kok, 'src/stil.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '\n').trim();
const parcalar = readdirSync(join(kok, 'src')).filter(f => /^\d+.*\.js$/.test(f)).sort().map(f => readFileSync(join(kok, 'src', f), 'utf8'));
const js = `/* YZ Kernel — UI module (ui/). Generated file: edit the files under src/ and run "node build.mjs".
   Single global: window.YZ (only YZ.arayuz is added). The whole UI lives inside shadow DOM. */
(function () {
'use strict';
var STIL = ${JSON.stringify(css)};
${parcalar.join('\n')}
})();
`;
if (/<\/script|<!--/i.test(js)) throw new Error('ui.js cannot be inlined safely (it contains a closing script tag or an HTML comment opener)');
writeFileSync(join(kok, 'ui.js'), js);
mkdirSync(join(kok, 'dist'), { recursive: true });
const csp = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; img-src blob: data:; style-src 'none'; connect-src 'none'";
// Demo page: no kernel, so the UI installs its mock engine. The interface language follows the stored choice, then the browser language.
const sayfa = (govde) => `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>YZ Kernel — UI demo</title></head>
${govde}
<script>
${js}
</script>
</html>
`;
writeFileSync(join(kok, 'dist/ui-deneme.html'), sayfa('<body data-yz-uygulama></body>'));
console.log('ui.js', (js.length / 1024).toFixed(1) + ' KB');
