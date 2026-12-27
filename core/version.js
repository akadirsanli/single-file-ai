/* The SINGLE source of the version. Creates no global in the browser; build.mjs reads this file and embeds the version into the core.
 * node (CJS):  const { SURUM } = require('./version.js')      ESM:  import v from './version.js'  → v.SURUM */
var YZ_SURUM = '1.0.0';
if (typeof module !== 'undefined' && module.exports) module.exports = { SURUM: YZ_SURUM, surum: YZ_SURUM, DOSYA_ADI: 'YZ_Cekirdek_v' + YZ_SURUM + '.html' };
