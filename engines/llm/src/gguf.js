// GGUF header reader (key/value section only): reads from a Blob chunk by chunk and skips large arrays.
// Used to: tell the model kind (generation / embedding / mmproj / LoRA), read the training context, check for a chat template,
// and patch the preprocessing limits inside an mmproj (tile count) in place.

const TIP_BOY = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
const DILIM = 1 << 20; // 1 MiB window

class Okuyucu {
  constructor(blob) {
    this.blob = blob;
    this.taban = 0; // offset of the buffer within the file
    this.tampon = new Uint8Array(0);
    this.gorunum = new DataView(this.tampon.buffer);
    this.i = 0; // position inside the buffer
  }
  get konum() { return this.taban + this.i; }
  get kalan() { return this.tampon.length - this.i; }
  async doldur(n) {
    if (this.kalan >= n) return;
    const bas = this.konum;
    if (bas + n > this.blob.size) throw new Error('GGUF başlığı beklenmedik biçimde bitti');
    const son = Math.min(this.blob.size, bas + Math.max(n, DILIM));
    this.tampon = new Uint8Array(await this.blob.slice(bas, son).arrayBuffer());
    this.gorunum = new DataView(this.tampon.buffer);
    this.taban = bas;
    this.i = 0;
  }
  async atla(n) {
    if (this.kalan >= n) { this.i += n; return; }
    // jump outside the window
    this.taban = this.konum + n;
    this.tampon = new Uint8Array(0);
    this.gorunum = new DataView(this.tampon.buffer);
    this.i = 0;
    if (this.taban > this.blob.size) throw new Error('GGUF başlığı beklenmedik biçimde bitti');
  }
  u32() { const v = this.gorunum.getUint32(this.i, true); this.i += 4; return v; }
  u64() { const v = this.gorunum.getBigUint64(this.i, true); this.i += 8; return Number(v); }
  sayi(tip) {
    const g = this.gorunum, i = this.i;
    this.i += TIP_BOY[tip];
    switch (tip) {
      case 0: return g.getUint8(i);
      case 1: return g.getInt8(i);
      case 2: return g.getUint16(i, true);
      case 3: return g.getInt16(i, true);
      case 4: return g.getUint32(i, true);
      case 5: return g.getInt32(i, true);
      case 6: return g.getFloat32(i, true);
      case 7: return g.getUint8(i) !== 0;
      case 10: return Number(g.getBigUint64(i, true));
      case 11: return Number(g.getBigInt64(i, true));
      case 12: return g.getFloat64(i, true);
    }
    throw new Error('GGUF: bilinmeyen değer türü ' + tip);
  }
  async metin(azami = 1 << 22) {
    if (this.kalan < 8) await this.doldur(8);
    const n = this.u64();
    if (n > azami) { await this.atla(n); return null; }
    if (this.kalan < n) await this.doldur(n);
    const s = new TextDecoder().decode(this.tampon.subarray(this.i, this.i + n));
    this.i += n;
    return s;
  }
}

/**
 * @param {Blob} blob
 * @returns {Promise<{surum:number, tensorSayisi:number, kv:Object<string,{tip:number, deger:any, konum:number, adet?:number}>}>}
 *   `konum` = byte offset of the value in the file (only meaningful for numeric types). Arrays carry `adet`;
 *   numeric/string arrays shorter than 64 items have `deger` filled in, longer ones have `deger` null.
 */
export async function ggufOku(blob) {
  const o = new Okuyucu(blob);
  await o.doldur(24);
  if (o.u32() !== 0x46554747) throw new Error('GGUF dosyası değil (imza uyuşmuyor)');
  const surum = o.u32();
  if (surum < 2 || surum > 3) throw new Error('Desteklenmeyen GGUF sürümü: ' + surum);
  const tensorSayisi = o.u64();
  const kvSayisi = o.u64();
  if (kvSayisi > 100000) throw new Error('GGUF başlığı bozuk');
  const kv = Object.create(null);
  for (let k = 0; k < kvSayisi; k++) {
    const anahtar = await o.metin(4096);
    if (o.kalan < 4) await o.doldur(4);
    const tip = o.u32();
    if (tip === 8) {
      const konum = o.konum;
      kv[anahtar] = { tip, deger: await o.metin(), konum };
    } else if (tip === 9) {
      if (o.kalan < 12) await o.doldur(12);
      const altTip = o.u32();
      const adet = o.u64();
      const tut = adet <= 64;
      const deger = tut ? [] : null;
      if (altTip === 8) {
        for (let j = 0; j < adet; j++) {
          if (o.kalan < 8) await o.doldur(8);
          const n = o.u64();
          if (tut) {
            if (o.kalan < n) await o.doldur(n);
            deger.push(new TextDecoder().decode(o.tampon.subarray(o.i, o.i + n)));
            o.i += n;
          } else if (o.kalan >= n) o.i += n;
          else await o.atla(n);
        }
      } else if (TIP_BOY[altTip]) {
        const boy = TIP_BOY[altTip];
        if (tut) {
          await o.doldur(adet * boy);
          for (let j = 0; j < adet; j++) deger.push(o.sayi(altTip));
        } else await o.atla(adet * boy);
      } else throw new Error('GGUF: iç içe dizi desteklenmiyor (' + anahtar + ')');
      kv[anahtar] = { tip, altTip, adet, deger, konum: -1 };
    } else if (TIP_BOY[tip]) {
      if (o.kalan < 8) await o.doldur(TIP_BOY[tip]);
      const konum = o.konum;
      kv[anahtar] = { tip, deger: o.sayi(tip), konum };
    } else throw new Error('GGUF: bilinmeyen değer türü ' + tip + ' (' + anahtar + ')');
  }
  return { surum, tensorSayisi, kv };
}

/** Role of the file: 'model' | 'mmproj' | 'lora' */
export function ggufRol(bilgi) {
  const d = (a) => bilgi.kv[a] && bilgi.kv[a].deger;
  if (d('general.architecture') === 'clip') return 'mmproj';
  if (d('general.type') === 'adapter') return 'lora';
  return 'model';
}

const KODLAYICI_MIMARI = /^(bert|nomic-bert|nomic-bert-moe|jina-bert-v2|jina-bert-v3|modern-bert|neo-bert|eurobert|t5encoder|gemma-embedding)$/;

/** Model summary: architecture, training context, whether it is an embedding model, whether it has a template. */
export function ggufOzet(bilgi) {
  const d = (a) => (bilgi.kv[a] ? bilgi.kv[a].deger : undefined);
  const mimari = d('general.architecture') || '';
  const havuz = d(mimari + '.pooling_type');
  return {
    mimari,
    ad: d('general.name') || '',
    egitimBaglami: d(mimari + '.context_length') || 0,
    gommeBoyutu: d(mimari + '.embedding_length') || 0,
    katman: d(mimari + '.block_count') || 0,
    sablonVar: typeof d('tokenizer.chat_template') === 'string' && d('tokenizer.chat_template').length > 0,
    havuz: havuz === undefined ? null : havuz,
    // embedding model: encoder architecture, or a pooling type is defined in the file (0 counts as none)
    gommeModeli: KODLAYICI_MIMARI.test(mimari) || (typeof havuz === 'number' && havuz > 0),
  };
}

/**
 * Returns a new Blob with 32-bit integer values patched in place (no data is copied, slices are shared).
 * @param {Blob} blob
 * @param {{konum:number, deger:number}[]} yamalar
 */
export function ggufYamala(blob, yamalar) {
  if (!yamalar.length) return blob;
  const sirali = [...yamalar].sort((a, b) => a.konum - b.konum);
  const parcalar = [];
  let son = 0;
  for (const y of sirali) {
    parcalar.push(blob.slice(son, y.konum));
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, y.deger >>> 0, true);
    parcalar.push(b);
    son = y.konum + 4;
  }
  parcalar.push(blob.slice(son));
  return new Blob(parcalar, { type: blob.type || 'application/octet-stream' });
}

/**
 * Lowers the mmproj preprocessing limits: on a single thread every 512-pixel tile takes ~13-18 s
 * (see the README), so the model's own setting (e.g. longest edge 2048 → 17 tiles) is unusable.
 * Only uint32/int32 keys that already exist in the file and exceed the limit are changed.
 * @returns {{blob:Blob, degisen:Object<string,{eski:number,yeni:number}>}}
 */
export function mmprojSinirla(blob, bilgi, { azamiKenar, azamiKaro }) {
  const yamalar = [];
  const degisen = {};
  const kis = (anahtar, sinir) => {
    const e = bilgi.kv[anahtar];
    if (!e || (e.tip !== 4 && e.tip !== 5) || !(sinir > 0) || !(e.deger > sinir)) return;
    yamalar.push({ konum: e.konum, deger: sinir });
    degisen[anahtar] = { eski: e.deger, yeni: sinir };
  };
  if (azamiKenar > 0) {
    kis('clip.vision.preproc_image_size', azamiKenar);
    kis('clip.vision.image_max_pixels', azamiKenar * azamiKenar);
    kis('clip.vision.image_input_max_pixels', azamiKenar * azamiKenar);
  }
  if (azamiKaro > 0) {
    kis('clip.vision.preproc_max_tiles', azamiKaro);
    kis('clip.vision.preproc_min_tiles', azamiKaro); // keep the min <= max invariant
    kis('clip.vision.max_slice_nums', azamiKaro);
  }
  return { blob: ggufYamala(blob, yamalar), degisen };
}
