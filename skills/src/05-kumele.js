// ---------------------------------------------------------------------------
// 05-kumele: average-linkage agglomerative clustering (NN-chain); for large data, "leader"
//            micro-clusters first. A representative example and distinguishing terms per cluster.
// ---------------------------------------------------------------------------
// S: M×M similarity (Float32Array), agirlik: item weights → merge list [[a, b, similarity]]
function nnZinciri(S, M, agirlik) {
  var etkin = new Uint8Array(M).fill(1), boyut = Float64Array.from(agirlik), zincir = [], birlesme = [], kalan = M, ilk = 0, k;
  while (kalan > 1) {
    if (!zincir.length) { while (!etkin[ilk]) ilk++; zincir.push(ilk); }
    for (;;) {
      var a = zincir[zincir.length - 1], onceki = zincir.length > 1 ? zincir[zincir.length - 2] : -1;
      var enIyi = -1, enS = -Infinity, ao = a * M;
      if (onceki >= 0) { enIyi = onceki; enS = S[ao + onceki]; }
      for (k = 0; k < M; k++) {
        if (!etkin[k] || k === a) continue;
        if (S[ao + k] > enS) { enS = S[ao + k]; enIyi = k; }
      }
      if (enIyi === onceki) {
        zincir.pop(); zincir.pop();
        var bb = onceki, wa = boyut[a], wb = boyut[bb], bo = bb * M;
        birlesme.push([a, bb, enS]);
        for (k = 0; k < M; k++) {
          if (!etkin[k] || k === a || k === bb) continue;
          var v = (wa * S[ao + k] + wb * S[bo + k]) / (wa + wb);
          S[ao + k] = v; S[k * M + a] = v;
        }
        etkin[bb] = 0; boyut[a] = wa + wb; kalan--;
        break;
      }
      zincir.push(enIyi);
    }
  }
  return birlesme;
}
function birlesimBul(ebeveyn, x) {
  while (ebeveyn[x] !== x) { ebeveyn[x] = ebeveyn[ebeveyn[x]]; x = ebeveyn[x]; }
  return x;
}
// cut the merge list by k or by threshold → cluster number per item
function agacKes(birlesme, M, k, esik) {
  var sirali = birlesme.map(function (b, i) { return [b[0], b[1], b[2], i]; }).sort(function (x, y) { return y[2] - x[2] || x[3] - y[3]; });
  var eb = new Int32Array(M), i, adet = M;
  for (i = 0; i < M; i++) eb[i] = i;
  for (i = 0; i < sirali.length; i++) {
    if (k != null && adet <= k) break;
    if (k == null && sirali[i][2] < esik) break;
    var ra = birlesimBul(eb, sirali[i][0]), rb = birlesimBul(eb, sirali[i][1]);
    if (ra !== rb) { eb[rb] = ra; adet--; }
  }
  var no = new Int32Array(M), harita = new Map();
  for (i = 0; i < M; i++) { var r = birlesimBul(eb, i); if (!harita.has(r)) harita.set(r, harita.size); no[i] = harita.get(r); }
  return { no: no, adet: harita.size };
}
function otoEsik(U, rnd) {
  var n = U.n, d = U.d, adet = Math.min(4000, n * (n - 1) / 2), top = 0, kare = 0, say = 0;
  if (n < 2) return 0.5;
  for (var t = 0; t < adet; t++) {
    var i = Math.floor(rnd() * n), j = Math.floor(rnd() * n);
    if (i === j) continue;
    var s = 0, io = i * d, jo = j * d;
    for (var x = 0; x < d; x++) s += U.veri[io + x] * U.veri[jo + x];
    top += s; kare += s * s; say++;
  }
  if (!say) return 0.5;
  var ort = top / say, ss = Math.sqrt(Math.max(0, kare / say - ort * ort));
  return Math.max(0.2, Math.min(0.95, ort + 1.5 * ss));
}
function merkezler(U, no, adet, agirlik) {
  var d = U.d, C = { veri: new Float32Array(adet * d), n: adet, d: d }, i, j;
  for (i = 0; i < U.n; i++) {
    var w = agirlik ? agirlik[i] : 1, co = no[i] * d, uo = i * d;
    for (j = 0; j < d; j++) C.veri[co + j] += w * U.veri[uo + j];
  }
  for (i = 0; i < adet; i++) birimle(C.veri.subarray(i * d, (i + 1) * d));
  return C;
}

function kurKumele(b) {
  // YZ.kumele(texts|vectors, {k?|esik?, enAz, terimSayisi, ilerleme, sinyal}) → [{kume, uyeler, ornek, ornekI, boyut, terimler, ic}]
  b.kumele = function (girdiler, secenek) {
    secenek = secenek || {};
    var il = secenek.ilerleme || function () { }, sinyal = secenek.sinyal;
    if (secenek.k != null && (!(secenek.k >= 1) || Math.floor(secenek.k) !== secenek.k)) return Promise.reject(YZHata('girdi', '"k" pozitif tam sayı olmalıdır.'));
    var metinli = diziMi(girdiler) && girdiler.length > 0 && metinMi(girdiler[0]);
    var N = girdiler && girdiler.veri ? girdiler.n : (girdiler ? girdiler.length : 0);
    if (!N) return Promise.resolve([]);
    // 1) deduplicate identical texts
    var tekil = [], tekilNo = new Int32Array(N), agirlik = [], i;
    if (metinli) {
      var gor = new Map();
      for (i = 0; i < N; i++) {
        if (!metinMi(girdiler[i])) return Promise.reject(YZHata('girdi', 'Kümeleme girdisi metin listesi olmalıdır (sıra ' + i + ').'));
        var an = girdiler[i].replace(/\s+/g, ' ').trim();
        if (!gor.has(an)) { gor.set(an, tekil.length); tekil.push(girdiler[i]); agirlik.push(0); }
        tekilNo[i] = gor.get(an); agirlik[tekilNo[i]]++;
      }
    } else { for (i = 0; i < N; i++) { tekilNo[i] = i; agirlik.push(1); } }
    // Text features (measured: bare e5 embeddings sit in a narrow cone, so at k=17 one giant cluster came out, purity 15%):
    //   preprocessing (gommeNormal) → embedding → subtract the mean (merkezle) → side by side with the character n-gram vector (karma). With no embedding model, n-gram only.
    //   secenek.ozellik: 'oto' | 'karma' | 'gomme' | 'ngram' ; secenek.onIsle ; secenek.merkezle:false
    var kumeOzellik = function () {
      var tur = secenek.ozellik || 'oto';
      if (['oto', 'karma', 'gomme', 'ngram'].indexOf(tur) < 0) throw YZHata('girdi', 'Bilinmeyen özellik türü: "' + tur + '". Geçerli: oto, karma, gomme, ngram.');
      if (tur === 'oto') tur = b.gomVarMi() ? 'karma' : (b.ayar.yedekGomme === false ? 'gomme' : 'ngram');
      var norm = b.normalci(secenek), nm = tekil.map(norm), nb = secenek.ngramBoyut || (tekil.length > 5000 ? 256 : NGRAM_BOYUT);
      if (tur === 'ngram') { il(0.5); return Promise.resolve(paketle(ngramGom(nm, { normal: false, boyut: nb }))); }
      return b.gomMatris(nm, { tur: 'sorgu', sinyal: sinyal, yedek: false, ilerleme: function (o) { il(0.5 * o); } }).then(function (G) {
        if (secenek.merkezle !== false && G.n >= 8) G = b.merkez.cikar(G, b.merkez.ort(G));
        if (tur === 'gomme') return G;
        var d = G.d + nb, M = { veri: new Float32Array(G.n * d), n: G.n, d: d }, r2 = Math.SQRT1_2;
        for (var q = 0; q < G.n; q++) {
          var v = ngramVektor(nm[q], { normal: false, boyut: nb }), o = q * d, j;
          for (j = 0; j < G.d; j++) M.veri[o + j] = G.veri[q * G.d + j] * r2;
          for (j = 0; j < nb; j++) M.veri[o + G.d + j] = v[j] * r2;
        }
        return M;
      });
    };
    var mp;
    try { mp = metinli ? kumeOzellik() : b.matriseCevir(girdiler).then(function (r) { return r.M; }); } catch (e0) { return Promise.reject(e0); }
    return mp.then(function (U) {
      var m = U.n, rnd = mulberry32(secenek.tohum == null ? 11 : secenek.tohum);
      var esik = secenek.esik != null ? secenek.esik : otoEsik(U, rnd);
      var tamSinir = secenek.tamSinir || 2500, mikroSinir = secenek.mikroSinir || 2000;
      var ogeNo, ogeAdet, ogeAgirlik, ogeM, p = Promise.resolve();
      if (m <= tamSinir) {
        ogeNo = new Int32Array(m); for (i = 0; i < m; i++) ogeNo[i] = i;
        ogeAdet = m; ogeAgirlik = agirlik; ogeM = U;
      } else {
        // 2) leader pass: open a new leader when no leader is similar enough (up to the limit)
        var tau = esik + (1 - esik) * 0.5, d = U.d;
        var L = { veri: new Float32Array(mikroSinir * d), n: 0, d: d };
        ogeNo = new Int32Array(m);
        var tampon = new Float32Array(QB * CB), enS = new Float32Array(QB), enI = new Int32Array(QB), q0 = 0, bekle = nefesci(40);
        var liderGecis = function () {
          while (q0 < m) {
            if (iptalMi(sinyal)) throw iptalHatasi();
            var q1 = Math.min(m, q0 + QB), eskiL = L.n, q, c;
            enS.fill(-Infinity); enI.fill(-1);
            for (var c0 = 0; c0 < eskiL; c0 += CB) {
              var c1 = Math.min(eskiL, c0 + CB), bc = c1 - c0;
              blokCarp(U, q0, q1, L, c0, c1, tampon);
              for (q = 0; q < q1 - q0; q++) for (c = 0; c < bc; c++) { var s = tampon[q * bc + c]; if (s > enS[q]) { enS[q] = s; enI[q] = c0 + c; } }
            }
            for (q = q0; q < q1; q++) {
              var bs = enS[q - q0], bi = enI[q - q0], uo = q * d;
              for (c = eskiL; c < L.n; c++) {               // leaders opened in this block
                var s2 = 0, lo = c * d;
                for (var x = 0; x < d; x++) s2 += U.veri[uo + x] * L.veri[lo + x];
                if (s2 > bs) { bs = s2; bi = c; }
              }
              if ((bs < tau && L.n < mikroSinir) || bi < 0) { L.veri.set(U.veri.subarray(uo, uo + d), L.n * d); bi = L.n++; }
              ogeNo[q] = bi;
            }
            q0 = q1; il(0.5 + 0.2 * q0 / m);
            var w = bekle(); if (w) return w.then(liderGecis);
          }
          return null;
        };
        p = p.then(liderGecis).then(function () {
          // one reassignment round (nearest centre)
          var Cm = merkezler(U, ogeNo, L.n, agirlik);
          return enIyiK(U, Cm, { k: 1, sinyal: sinyal, ilerleme: function (o) { il(0.7 + 0.15 * o); } }).then(function (ham) {
            var kullan = new Map();
            for (var u = 0; u < m; u++) { var c2 = ham.idx[u]; if (!kullan.has(c2)) kullan.set(c2, kullan.size); ogeNo[u] = kullan.get(c2); }
            ogeAdet = kullan.size;
            ogeM = merkezler(U, ogeNo, ogeAdet, agirlik);
            ogeAgirlik = new Array(ogeAdet).fill(0);
            for (u = 0; u < m; u++) ogeAgirlik[ogeNo[u]] += agirlik[u];
          });
        });
      }
      return p.then(function () {
        if (iptalMi(sinyal)) throw iptalHatasi();
        // 3) average-linkage merging over the items
        var M = ogeAdet, kes;
        if (M === 1) kes = { no: new Int32Array(1), adet: 1 };
        else {
          var S = carp(ogeM, ogeM).veri;
          var birlesme = nnZinciri(S, M, ogeAgirlik);
          kes = agacKes(birlesme, M, secenek.k != null ? Math.min(secenek.k, M) : null, esik);
        }
        il(0.92);
        // 4) propagate back to the original items
        var tekilKume = new Int32Array(m);
        for (i = 0; i < m; i++) tekilKume[i] = kes.no[ogeNo[i]];
        var Ck = merkezler(U, tekilKume, kes.adet, agirlik);
        var kumeler = [];
        for (i = 0; i < kes.adet; i++) kumeler.push({ kume: i, uyeler: [], ornekI: -1, enS: -Infinity, top: 0, tekiller: [] });
        for (i = 0; i < m; i++) {
          var kk = tekilKume[i], s3 = nokta(satir(U, i), satir(Ck, kk)), ku = kumeler[kk];
          ku.tekiller.push(i); ku.top += s3 * agirlik[i];
          if (s3 > ku.enS) { ku.enS = s3; ku.ornekT = i; }
        }
        for (i = 0; i < N; i++) {
          var k2 = kumeler[tekilKume[tekilNo[i]]];
          k2.uyeler.push(i);
          if (k2.ornekI < 0 && tekilNo[i] === k2.ornekT) k2.ornekI = i;
        }
        // 5) noise: clusters below enAz are collected under -1
        var enAz = secenek.enAz || 1, gurultu = null, sonuc = [];
        kumeler.forEach(function (k3) {
          if (k3.uyeler.length < enAz) {
            if (!gurultu) gurultu = { kume: -1, uyeler: [], tekiller: [], ornekI: -1, top: 0, gurultu: true };
            gurultu.uyeler = gurultu.uyeler.concat(k3.uyeler); gurultu.tekiller = gurultu.tekiller.concat(k3.tekiller);
          } else sonuc.push(k3);
        });
        sonuc.sort(function (x, y) { return y.uyeler.length - x.uyeler.length || x.uyeler[0] - y.uyeler[0]; });
        sonuc.forEach(function (k4, ix) { k4.kume = ix; });
        if (gurultu) { gurultu.uyeler.sort(function (x, y) { return x - y; }); sonuc.push(gurultu); }
        // 6) terms (within-cluster frequency × rarity across clusters)
        var terimListe = null;
        if (metinli && secenek.terimSayisi !== 0) terimListe = kumeTerimleri(sonuc, tekil, agirlik, secenek.terimSayisi || 5);
        il(1);
        return sonuc.map(function (k5, ix) {
          var c = { kume: k5.kume, uyeler: k5.uyeler, ornek: k5.ornekI >= 0 ? (metinli ? girdiler[k5.ornekI] : k5.ornekI) : null, ornekI: k5.ornekI, boyut: k5.uyeler.length };
          if (!k5.gurultu) c.ic = k5.uyeler.length ? k5.top / k5.uyeler.length : null; else c.gurultu = true;
          if (terimListe) c.terimler = terimListe[ix];
          return c;
        });
      });
    });
  };

  function kumeTerimleri(kumeler, tekil, agirlik, adet) {
    var genel = new Map(), yerel = [], uz = [], topUz = 0;
    var re = /[a-zçğıöşüâîû0-9]+/g;
    kumeler.forEach(function (k) {
      var m = new Map(), u = 0;
      k.tekiller.forEach(function (t) {
        var bel = trKucuk(tekil[t]).match(re) || [], w = agirlik[t];
        for (var i = 0; i < bel.length; i++) {
          var x = bel[i];
          if (x.length < 2 || /^\d+$/.test(x) || STOP[sade(x)]) continue;
          m.set(x, (m.get(x) || 0) + w); genel.set(x, (genel.get(x) || 0) + w); u += w;
        }
      });
      yerel.push(m); uz.push(u); topUz += u;
    });
    var ortUz = topUz / Math.max(1, kumeler.length);
    return yerel.map(function (m, ix) {
      var l = [];
      m.forEach(function (tf, x) { l.push([x, (tf / Math.max(1, uz[ix])) * Math.log(1 + ortUz / genel.get(x))]); });
      l.sort(function (a, c) { return c[1] - a[1] || (a[0] < c[0] ? -1 : 1); });
      return l.slice(0, adet).map(function (x) { return x[0]; });
    });
  }
}
