#!/usr/bin/env node
/*
 * Model pack builder — splits a large model file into plain byte slices that fit under the per-file size limit of the delivery
 * channel and writes a small definition file (….yzpaket.json). Browser counterpart: YZ.gomucu.paketEkle / the "Dil modeli ekle"
 * (add language model) panel.
 *
 *   node embedder/paket-cli.mjs --manifest models/manifest.tam.json --ad YZ_Model_Qwen3.5-0.8B --cikti out [--parca-mib 256] [--baslik "…"] [--baslik-en "…"]
 *
 * (--ad = pack name, --cikti = output directory, --parca-mib = slice size in MiB, --baslik = title, --baslik-en = English title;
 *  the definition file carries its texts in Turkish and English: baslik / baslik_en, aciklama / aciklama_en)
 *
 * The manifest's llm role becomes the pack's role definition (per-model defaults included); the role's "dosya" (file) is the
 * mandatory item and is split into <ad>.p1, <ad>.p2 …; "mmproj", if present, is an optional second item copied as one file (<ad>.gorsel).
 * Parts are plain byte slices (no header): concatenating p1 + p2 + … yields the original file.
 * Model files are read as DATA only.
 */
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const arg = (ad, v) => { const i = process.argv.indexOf('--' + ad); return i > 0 ? process.argv[i + 1] : v; };
const manifestYol = path.resolve(arg('manifest')), ad = arg('ad'), cikti = path.resolve(arg('cikti', '.'));
const PARCA = Math.round(parseFloat(arg('parca-mib', '256')) * 1048576), BLOK = 16 << 20;
if (!ad || !/^[\w.\-]+$/.test(ad)) throw new Error('--ad is required (letters, digits, dot, hyphen, underscore)');
const m = JSON.parse(fs.readFileSync(manifestYol, 'utf8')), rol = m.roller && m.roller.llm;
if (!rol || !rol.dosya) throw new Error('the manifest has no llm role / file');
const kaynak = (v) => { const y = m.kaynaklar && m.kaynaklar[v]; if (!y) throw new Error('not listed under "kaynaklar" (sources): ' + v); return path.resolve(path.dirname(manifestYol), y); };
fs.mkdirSync(cikti, { recursive: true });

/** Writes the source as [start, end) slices into the target files; returns the SHA-256 of the whole, the yz16 digest and the slice SHA-256s. */
function bol(yol, adlar, parcaBoyu) {
  const boyut = fs.statSync(yol).size, fd = fs.openSync(yol, 'r'), tam = crypto.createHash('sha256'), bloklar = [], parcalar = [];
  const tampon = Buffer.alloc(BLOK);
  let p = 0, blokHash = crypto.createHash('sha256'), blokDolu = 0;
  for (let i = 0; p < boyut; i++) {
    const hedefAd = adlar(i), bit = Math.min(boyut, p + parcaBoyu), ph = crypto.createHash('sha256'), out = fs.openSync(path.join(cikti, hedefAd), 'w'), bas = p;
    while (p < bit) {
      const n = fs.readSync(fd, tampon, 0, Math.min(BLOK - blokDolu, bit - p, BLOK), p), d = tampon.subarray(0, n);
      tam.update(d); ph.update(d); blokHash.update(d); fs.writeSync(out, d); p += n; blokDolu += n;
      if (blokDolu === BLOK) { bloklar.push(blokHash.digest()); blokHash = crypto.createHash('sha256'); blokDolu = 0; }
    }
    fs.closeSync(out);
    parcalar.push({ ad: hedefAd, boyut: bit - bas, sha256: ph.digest('hex') });
  }
  if (blokDolu || !bloklar.length) bloklar.push(blokHash.digest());
  fs.closeSync(fd);
  return { boyut, sha256: tam.digest('hex'), ozet: crypto.createHash('sha256').update(Buffer.concat(bloklar)).digest('hex'), parcalar };
}

const kalemler = [];
const ana = bol(kaynak(rol.dosya), (i) => ad + '.p' + (i + 1), PARCA);
kalemler.push({ tur: 'model', aciklama: 'Dil modeli (GGUF)', aciklama_en: 'Language model (GGUF)', varlik: rol.dosya, zorunlu: true, kaynakAd: path.basename(kaynak(rol.dosya)), boyut: ana.boyut, sha256: ana.sha256, ozet: ana.ozet, parcalar: ana.parcalar });
if (rol.mmproj) {
  const g = bol(kaynak(rol.mmproj), () => ad + '.gorsel', Infinity);
  kalemler.push({ tur: 'mmproj', aciklama: 'Görsel eki (mmproj; yazısız görsellere soru sormak için, isteğe bağlı)', aciklama_en: 'Vision add-on (mmproj; for questions about images without text, optional)', varlik: rol.mmproj, zorunlu: false, kaynakAd: path.basename(kaynak(rol.mmproj)), boyut: g.boyut, sha256: g.sha256, ozet: g.ozet, parcalar: g.parcalar, rolYama: { mmproj: rol.mmproj } });
}
const boyutlar = kalemler.flatMap((k) => k.parcalar.map((p) => p.boyut));
if (new Set(boyutlar).size !== boyutlar.length) throw new Error('part sizes must all differ (a renamed file is recognised by its size); change --parca-mib');
const tanim = JSON.parse(JSON.stringify(rol)); tanim.mmproj = null;
// Human-readable texts are written in both interface languages: baslik / aciklama (Turkish) and baslik_en / aciklama_en (English).
// The panel shows baslik_en when the interface is English; the *_en keys are optional and unknown to older readers, which ignore them.
const parcaAdlari = kalemler[0].parcalar.map((p) => p.ad).join(', ');
const paket = {
  yzpaket: 1, ad, baslik: arg('baslik', rol.id + ' (dil modeli)'), baslik_en: arg('baslik-en', arg('baslik', rol.id + ' (language model)')), surum: m.surum || '', rol: 'llm', tanim, kalemler,
  aciklama: 'YZ Çekirdek model paketi. Bu dosyayı ve parçaları (' + kalemler[0].parcalar.map((p) => p.ad).join(', ') + (kalemler[1] ? '; isteğe bağlı: ' + kalemler[1].parcalar[0].ad : '') +
    ') aynı klasöre indirin; dil modelsiz (Hafif) dosyada "Dil modeli ekle" ile hepsini birlikte seçin. Parçalar düz bayt dilimleridir; özetler SHA-256\'dır (Windows: certutil -hashfile DOSYA SHA256).',
  aciklama_en: 'YZ Kernel model package. Download this file and the parts (' + parcaAdlari + (kalemler[1] ? '; optional: ' + kalemler[1].parcalar[0].ad : '') +
    ') into the same folder; in a file without a language model (Hafif / Light) choose all of them together under "Add a language model". The parts are plain byte slices; the digests are SHA-256 (Windows: certutil -hashfile FILE SHA256).'
};
const tanimAd = ad + '.yzpaket.json';
fs.writeFileSync(path.join(cikti, tanimAd), JSON.stringify(paket, null, 1) + '\n');
console.log(JSON.stringify({ tanim: tanimAd, kalemler: kalemler.map((k) => ({ varlik: k.varlik, boyut: k.boyut, sha256: k.sha256, ozet: k.ozet, parcalar: k.parcalar })) }, null, 1));
