// ---------------------------------------------------------------------------
// 07-imza-on: signature image preprocessing (pure JS, on pixel arrays; no browser API needed)
//   cropped signature → grey → background correction → binarisation (Otsu) → speck and horizontal line removal → crop to ink
//   → centre on a square canvas → fixed scale (256×256, ink box = 78% of the square) → thicken if needed.
// Measured (SYNTHETIC signatures): clearly improves person separation over the raw crop; the image embedding model's own
// preprocessing (short side 256 + centre crop 224) CUTS OFF both ends of wide signatures — fitting into a square prevents that too.
// ---------------------------------------------------------------------------
var IMZA_ON = { boyut: 256, doluluk: 0.78, zemin: true, ikili: true, lekeSil: true, cizgiSil: true, kalinlastir: 'oto', anaGovde: false, enBoyAzami: 0, azamiKenar: 1400 };

// g: {veri, en, boy, kanal?}  (RGBA / RGB / grey; ImageData works too) → Uint8Array grey (alpha is composited onto a white background)
function imzaGri(g) {
  var veri = g.veri || g.data, W = g.en || g.width, H = g.boy || g.height;
  if (!veri || !(W > 0) || !(H > 0)) throw YZHata('gorsel', 'Görsel piksel verisi okunamadı (veri / en / boy bekleniyordu).');
  var K = g.kanal || Math.round(veri.length / (W * H)), n = W * H, gri = new Uint8Array(n), i, o;
  if (K === 1) { for (i = 0; i < n; i++) gri[i] = veri[i]; }
  else if (K === 3) { for (i = 0, o = 0; i < n; i++, o += 3) gri[i] = (veri[o] * 77 + veri[o + 1] * 150 + veri[o + 2] * 29) >> 8; }
  else if (K === 4) { for (i = 0, o = 0; i < n; i++, o += 4) { var a = veri[o + 3], l = (veri[o] * 77 + veri[o + 1] * 150 + veri[o + 2] * 29) >> 8; gri[i] = a === 255 ? l : ((l * a + 255 * (255 - a)) / 255) | 0; } }
  else throw YZHata('gorsel', 'Desteklenmeyen kanal sayısı: ' + K);
  return { gri: gri, W: W, H: H };
}
function _kucult(gri, W, H, f) {          // box average with an integer factor
  var w = Math.floor(W / f), h = Math.floor(H / f), c = new Uint8Array(w * h);
  for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var t = 0; for (var dy = 0; dy < f; dy++) { var o = (y * f + dy) * W + x * f; for (var dx = 0; dx < f; dx++) t += gri[o + dx]; } c[y * w + x] = (t / (f * f)) | 0; }
  return { gri: c, W: w, H: h };
}
// Background (paper) brightness: 80th percentile per cell, bilinearly interpolated → grey/background·255 (fixes shadows, yellowed paper, slanted lighting)
function _zeminDuzelt(gri, W, H) {
  var hs = Math.max(12, Math.min(48, Math.round(Math.min(W, H) / 4))), gx = Math.max(1, Math.ceil(W / hs)), gy = Math.max(1, Math.ceil(H / hs)), z = new Float32Array(gx * gy), hist = new Uint32Array(256);
  for (var cy = 0; cy < gy; cy++) for (var cx = 0; cx < gx; cx++) {
    hist.fill(0); var x0 = cx * hs, y0 = cy * hs, x1 = Math.min(W, x0 + hs), y1 = Math.min(H, y0 + hs), n = 0;
    for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) { hist[gri[y * W + x]]++; n++; }
    var hedef = n * 0.2, t = 0, v = 255; for (; v > 0; v--) { t += hist[v]; if (t >= hedef) break; }
    z[cy * gx + cx] = Math.max(60, v);
  }
  var c = new Uint8Array(W * H);
  for (y = 0; y < H; y++) {
    var fy = Math.min(gy - 1, Math.max(0, (y + 0.5) / hs - 0.5)), iy = Math.floor(fy), ty = fy - iy, iy2 = Math.min(gy - 1, iy + 1);
    for (x = 0; x < W; x++) {
      var fx = Math.min(gx - 1, Math.max(0, (x + 0.5) / hs - 0.5)), ix = Math.floor(fx), tx = fx - ix, ix2 = Math.min(gx - 1, ix + 1);
      var bg = (z[iy * gx + ix] * (1 - tx) + z[iy * gx + ix2] * tx) * (1 - ty) + (z[iy2 * gx + ix] * (1 - tx) + z[iy2 * gx + ix2] * tx) * ty;
      var d = gri[y * W + x] * 255 / bg; c[y * W + x] = d > 255 ? 255 : d;
    }
  }
  return c;
}
function _otsu(gri) {
  var h = new Float64Array(256), n = gri.length, i, top = 0;
  for (i = 0; i < n; i++) h[gri[i]]++;
  for (i = 0; i < 256; i++) top += i * h[i];
  var wB = 0, sB = 0, en = -1, ilk = 127, son = 127;       // class B = value ≤ i. If the best split is a plateau (the gap between two peaks) its middle is taken
  for (i = 0; i < 256; i++) {
    wB += h[i]; if (!wB) continue; var wF = n - wB; if (!wF) break;
    sB += i * h[i]; var mB = sB / wB, mF = (top - sB) / wF, ar = wB * wF * (mB - mF) * (mB - mF);
    if (ar > en * (1 + 1e-9)) { en = ar; ilk = son = i; } else if (ar >= en * (1 - 1e-9)) son = i;
  }
  return ((ilk + son) >> 1) + 1;                           // ink = grey < threshold
}
// 8-connected components → {etiket: Int32Array (0 = background), bilesenler:[{alan,x0,y0,x1,y1}] (1-based)}
function _bilesenler(m, W, H) {
  var et = new Int32Array(W * H), L = [null], yigin = new Int32Array(W * H), no = 0;
  for (var s = 0; s < W * H; s++) {
    if (!m[s] || et[s]) continue;
    no++; var b = { alan: 0, x0: W, y0: H, x1: 0, y1: 0 }, u = 0; yigin[u++] = s; et[s] = no;
    while (u) {
      var p = yigin[--u], x = p % W, y = (p / W) | 0; b.alan++;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      for (var dy = -1; dy <= 1; dy++) { var yy = y + dy; if (yy < 0 || yy >= H) continue; for (var dx = -1; dx <= 1; dx++) { var xx = x + dx; if (xx < 0 || xx >= W) continue; var q = yy * W + xx; if (m[q] && !et[q]) { et[q] = no; yigin[u++] = q; } } }
    }
    L.push(b);
  }
  return { etiket: et, bilesenler: L };
}
// Printed horizontal line (signature line, table border): long horizontal run + small vertical thickness. Signature strokes crossing the line are kept.
function _cizgiSil(m, W, H) {
  var enAz = Math.max(40, Math.round(W * 0.3)), silinen = 0;
  for (var y = 0; y < H; y++) {
    var x = 0;
    while (x < W) {
      if (!m[y * W + x]) { x++; continue; }
      var b = x; while (x < W && m[y * W + x]) x++;
      if (x - b < enAz) continue;
      for (var k = b; k < x; k++) {
        var yu = y, ya = y; while (yu > 0 && m[(yu - 1) * W + k]) yu--; while (ya < H - 1 && m[(ya + 1) * W + k]) ya++;
        if (ya - yu + 1 <= 5) { for (var t = yu; t <= ya; t++) { if (m[t * W + k] === 1) { m[t * W + k] = 2; silinen++; } } }
      }
    }
  }
  // vertical line stuck to the crop edge (table / box border): within 7% of the edge, unbroken along ≥ 70% of the height, thin
  var kenar = Math.max(3, Math.round(W * 0.07)), enAzD = Math.round(H * 0.7);
  for (var xx = 0; xx < W; xx++) {
    if (xx >= kenar && xx < W - kenar) continue;
    var yy = 0;
    while (yy < H) {
      if (m[yy * W + xx] !== 1) { yy++; continue; }
      var b2 = yy; while (yy < H && m[yy * W + xx] === 1) yy++;
      if (yy - b2 < enAzD) continue;
      for (var k2 = b2; k2 < yy; k2++) {
        var xl = xx, xr = xx; while (xl > 0 && m[k2 * W + xl - 1] === 1) xl--; while (xr < W - 1 && m[k2 * W + xr + 1] === 1) xr++;
        if (xr - xl + 1 <= 5) for (var t2 = xl; t2 <= xr; t2++) { m[k2 * W + t2] = 2; silinen++; }
      }
    }
  }
  if (silinen) for (var i = 0; i < W * H; i++) if (m[i] === 2) m[i] = 0;
  return silinen;
}
function _genislet(m, W, H, r) {           // dilation with a square structuring element (separable: horizontal first, then vertical)
  for (var tur = 0; tur < r; tur++) {
    var c = new Uint8Array(W * H), x, y;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) { var o = y * W + x; if (m[o] || (x > 0 && m[o - 1]) || (x < W - 1 && m[o + 1]) || (y > 0 && m[o - W]) || (y < H - 1 && m[o + W])) c[o] = 1; }
    m = c;
  }
  return m;
}
/**
 * imzaOnIsle(g, secenek) → { veri: Uint8ClampedArray (RGBA, boyut×boyut), en, boy, kanal: 4, kutu: [x, y, w, h] | null (ink box in source pixels),
 *                            bos: boolean (no ink found), murekkep: 0–1 (ink ratio inside the box), esik, olcek }
 * secenek: { boyut=256, doluluk=0.78, zemin=true, ikili=true (false → grey tones are kept), lekeSil=true, cizgiSil=true, kalinlastir='oto'|0|1|2,
 *            anaGovde=false (drop parts much smaller than and far from the largest component), enBoyAzami=0 (>0 → aspect ratio is capped at this, stretched vertically) }
 */
function imzaOnIsle(g, secenek) {
  var s = Object.assign({}, IMZA_ON, secenek || {}), N = s.boyut | 0;
  var G = imzaGri(g), f0 = 1;
  var buyuk = Math.max(G.W, G.H);
  if (buyuk > s.azamiKenar) { f0 = Math.ceil(buyuk / s.azamiKenar); G = _kucult(G.gri, G.W, G.H, f0); }
  var W = G.W, H = G.H, gri = s.zemin === false ? G.gri : _zeminDuzelt(G.gri, W, H);
  var esik = Math.min(_otsu(gri), 215), m = new Uint8Array(W * H), i, say = 0;
  // Otsu splits the background in two on a unimodal (blank paper) image: ink must be at least 40 grey levels darker than the background
  if (esik > 215) esik = 215;
  for (i = 0; i < W * H; i++) if (gri[i] < esik) { m[i] = 1; say++; }
  if (say > W * H * 0.6) { esik = Math.min(esik, 128); say = 0; for (i = 0; i < W * H; i++) { m[i] = gri[i] < esik ? 1 : 0; say += m[i]; } }
  if (s.cizgiSil) _cizgiSil(m, W, H);
  var x0 = W, y0 = H, x1 = -1, y1 = -1, x, y;
  if (s.lekeSil || s.anaGovde) {
    var B = _bilesenler(m, W, H), L = B.bilesenler, enB = null, enAzAlan = Math.max(3, Math.round(W * H * 0.00012)), k;
    for (k = 1; k < L.length; k++) if (!enB || L[k].alan > enB.alan) enB = L[k];
    var sil = new Uint8Array(L.length);
    for (k = 1; k < L.length; k++) {
      var b = L[k];
      if (s.lekeSil && b.alan < enAzAlan) sil[k] = 1;
      else if (s.anaGovde && enB && b !== enB && b.alan < enB.alan * 0.04 && (b.y1 - b.y0) < (enB.y1 - enB.y0) * 0.3 && (b.y0 > enB.y1 || b.y1 < enB.y0 || b.x0 > enB.x1 || b.x1 < enB.x0)) sil[k] = 1;
    }
    for (i = 0; i < W * H; i++) if (m[i] && sil[B.etiket[i]]) m[i] = 0;
  }
  for (y = 0; y < H; y++) for (x = 0; x < W; x++) if (m[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  var cikti = new Uint8ClampedArray(N * N * 4); cikti.fill(255);
  if (x1 < 0) return { veri: cikti, en: N, boy: N, kanal: 4, kutu: null, bos: true, murekkep: 0, esik: esik, olcek: 0 };
  var bw = x1 - x0 + 1, bh = y1 - y0 + 1, mur = 0;
  for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) mur += m[y * W + x];
  var hedef = N * s.doluluk, ox = hedef / bw, oy = hedef / bh, olcek = Math.min(ox, oy), olx = olcek, oly = olcek;
  if (s.enBoyAzami > 0 && bw / bh > s.enBoyAzami) oly = Math.min(oy, olcek * (bw / bh) / s.enBoyAzami);
  var r = s.kalinlastir === 'oto' ? (olcek < 0.3 ? 2 : olcek < 0.62 ? 1 : 0) : (s.kalinlastir | 0);
  if (r > 0) m = _genislet(m, W, H, Math.min(3, r));
  // ink density (0–1): binary → mask; otherwise background-corrected darkness
  var yog = function (px, py) { if (px < 0 || py < 0 || px >= W || py >= H) return 0; var o = py * W + px; return m[o] ? (s.ikili ? 1 : Math.min(1, (255 - gri[o]) / 160)) : 0; };
  var cw = Math.round(bw * olx), ch = Math.round(bh * oly), bx = Math.round((N - cw) / 2), by = Math.round((N - ch) / 2), pay = r;
  for (var Y = -pay; Y < ch + pay; Y++) {
    var ty = by + Y; if (ty < 0 || ty >= N) continue;
    for (var X = -pay; X < cw + pay; X++) {
      var tx = bx + X; if (tx < 0 || tx >= N) continue;
      var sx0 = x0 + X / olx, sx1 = x0 + (X + 1) / olx, sy0 = y0 + Y / oly, sy1 = y0 + (Y + 1) / oly, v;
      if (olx >= 1 && oly >= 1) {            // upscaling: bilinear
        var cx = (sx0 + sx1) / 2 - 0.5, cy = (sy0 + sy1) / 2 - 0.5, ix = Math.floor(cx), iy = Math.floor(cy), ax = cx - ix, ay = cy - iy;
        v = (yog(ix, iy) * (1 - ax) + yog(ix + 1, iy) * ax) * (1 - ay) + (yog(ix, iy + 1) * (1 - ax) + yog(ix + 1, iy + 1) * ax) * ay;
      } else {                               // downscaling: area average
        var t = 0, a = 0, px0 = Math.floor(sx0), px1 = Math.ceil(sx1), py0 = Math.floor(sy0), py1 = Math.ceil(sy1);
        for (var py = py0; py < py1; py++) { var hy = Math.min(py + 1, sy1) - Math.max(py, sy0); if (hy <= 0) continue; for (var px = px0; px < px1; px++) { var hx = Math.min(px + 1, sx1) - Math.max(px, sx0); if (hx <= 0) continue; t += yog(px, py) * hx * hy; a += hx * hy; } }
        v = a ? t / a : 0;
      }
      if (v > 0) { var c = 255 - Math.min(255, v * 255 * 1.15), o2 = (ty * N + tx) * 4; cikti[o2] = cikti[o2 + 1] = cikti[o2 + 2] = c; }
    }
  }
  return { veri: cikti, en: N, boy: N, kanal: 4, kutu: [x0 * f0, y0 * f0, bw * f0, bh * f0], bos: mur < 12, murekkep: mur / (bw * bh), esik: esik, olcek: olcek / f0 };
}
// fit into the square only (no binarisation): for comparison and the "preprocessing off" mode
function imzaKareyeOturt(g, boyut, doluluk) {
  var G = imzaGri(g), N = boyut || 256, W = G.W, H = G.H, ol = N * (doluluk || 0.875) / Math.max(W, H), cw = Math.round(W * ol), ch = Math.round(H * ol), bx = (N - cw) >> 1, by = (N - ch) >> 1;
  var c = new Uint8ClampedArray(N * N * 4); c.fill(255);
  var veri = g.veri || g.data, K = g.kanal || Math.round(veri.length / (W * H));
  for (var Y = 0; Y < ch; Y++) for (var X = 0; X < cw; X++) {
    var sx0 = X / ol, sx1 = (X + 1) / ol, sy0 = Y / ol, sy1 = (Y + 1) / ol, o2 = ((by + Y) * N + bx + X) * 4;
    for (var k = 0; k < 3; k++) {
      var t = 0, a = 0;
      for (var py = Math.floor(sy0); py < Math.min(H, Math.max(Math.floor(sy0) + 1, Math.ceil(sy1))); py++) for (var px = Math.floor(sx0); px < Math.min(W, Math.max(Math.floor(sx0) + 1, Math.ceil(sx1))); px++) { t += K >= 3 ? veri[(py * W + px) * K + k] : G.gri[py * W + px]; a++; }
      c[o2 + k] = a ? t / a : 255;
    }
  }
  return { veri: c, en: N, boy: N, kanal: 4 };
}

// ---- hand-crafted shape feature (model-free): orientation histogram pyramid (HOG-like) + regional ink density ----
// Input: output of imzaOnIsle (square, dark ink). Output: Float32Array(728), L2 = 1.  Identity: 'yz-imza-hog-1'.
// Measured (synthetic signatures): on thin-line signatures it is more discriminative on its own than the image embedding; the two side by side (karma) is best.
var IMZA_OZL = { kimlik: 'yz-imza-hog-1', yon: 8, izgaralar: [1, 4, 8], boyut: 8 * (1 + 16 + 64) + 16 + 64 };
function imzaOzellik(on) {
  var N = on.en, n = N >> 1, I = new Float32Array(n * n), x, y, i;
  for (y = 0; y < n; y++) for (x = 0; x < n; x++) { var o = ((y * 2) * N + x * 2) * 4; I[y * n + x] = (1020 - on.veri[o] - on.veri[o + 4] - on.veri[o + N * 4] - on.veri[o + N * 4 + 4]) / 1020; }
  var Bz = new Float32Array(n * n);                       // 3×3 box blur
  for (y = 1; y < n - 1; y++) for (x = 1; x < n - 1; x++) { var p = y * n + x; Bz[p] = (I[p - n - 1] + I[p - n] + I[p - n + 1] + I[p - 1] + I[p] + I[p + 1] + I[p + n - 1] + I[p + n] + I[p + n + 1]) / 9; }
  var Y = IMZA_OZL.yon, izg = IMZA_OZL.izgaralar, v = new Float32Array(IMZA_OZL.boyut), bas = [], t = 0;
  izg.forEach(function (g) { bas.push(t); t += g * g * Y; });
  var yBas = t, d4 = yBas, d8 = yBas + 16;
  function ekle(g, b0, px, py, kutu, w, carpan) {         // bilinear soft cell assignment
    if (g === 1) { v[b0 + kutu] += w; return; }
    var fx = px / n * g - 0.5, fy = py / n * g - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
    for (var dy = 0; dy < 2; dy++) { var cy = iy + dy; if (cy < 0 || cy >= g) continue; for (var dx = 0; dx < 2; dx++) { var cx = ix + dx; if (cx < 0 || cx >= g) continue; v[b0 + (cy * g + cx) * carpan + kutu] += w * (dx ? ax : 1 - ax) * (dy ? ay : 1 - ay); } }
  }
  for (y = 1; y < n - 1; y++) for (x = 1; x < n - 1; x++) {
    var q = y * n + x, gx = Bz[q + 1] - Bz[q - 1], gy = Bz[q + n] - Bz[q - n], m = Math.sqrt(gx * gx + gy * gy);
    if (m > 0.01) {
      var a = Math.atan2(gy, gx); if (a < 0) a += Math.PI; var fb = a / Math.PI * Y - 0.5, b1 = Math.floor(fb), w2 = fb - b1, k1 = ((b1 % Y) + Y) % Y, k2 = (k1 + 1) % Y;
      for (var l = 0; l < izg.length; l++) { ekle(izg[l], bas[l], x, y, k1, m * (1 - w2), Y); ekle(izg[l], bas[l], x, y, k2, m * w2, Y); }
    }
    if (I[q] > 0.05) { ekle(4, d4, x, y, 0, I[q], 1); ekle(8, d8, x, y, 0, I[q], 1); }
  }
  function normal(b0, uz, agirlik) {                       // L2 → square root (power) → L2 → weight
    var s = 0, k; for (k = b0; k < b0 + uz; k++) s += v[k] * v[k]; s = s > 0 ? 1 / Math.sqrt(s) : 0; var s2 = 0;
    for (k = b0; k < b0 + uz; k++) { v[k] = Math.sqrt(v[k] * s); s2 += v[k] * v[k]; } s2 = s2 > 0 ? agirlik / Math.sqrt(s2) : 0;
    for (k = b0; k < b0 + uz; k++) v[k] *= s2;
  }
  izg.forEach(function (g, l) { normal(bas[l], g * g * Y, l === 0 ? 0.5 : 1); });
  normal(d4, 16, 0.5); normal(d8, 64, 0.5);
  var top = 0; for (i = 0; i < v.length; i++) top += v[i] * v[i]; top = top > 0 ? 1 / Math.sqrt(top) : 0; for (i = 0; i < v.length; i++) v[i] *= top;
  return v;
}
