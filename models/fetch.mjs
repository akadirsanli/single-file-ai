#!/usr/bin/env node
/* Downloads the real model files the manifests in this directory refer to, from huggingface.co into models/real/.
 * No dependencies (Node >= 18, built-in fetch). Every file is pinned to a repository commit and verified against a
 * pinned size and SHA-256; a file that is already present and correct is not downloaded again.
 *
 *   node models/fetch.mjs                 # everything (set "tam": language model + vision projector + both encoders), ~808 MB
 *   node models/fetch.mjs --set=standart  # without the vision projector, ~692 MB
 *   node models/fetch.mjs --set=hafif     # encoders only, ~160 MB
 *   node models/fetch.mjs --set=llm       # language model + vision projector only (for model packs), ~648 MB
 *   node models/fetch.mjs --check         # verify the files already in models/real/ (no network)
 *   node models/fetch.mjs --remote        # compare the pinned sizes/hashes with what the hub reports (HEAD requests only)
 *   node models/fetch.mjs --list          # print the table
 *
 * Layout:  models/real/<owner>_<repo>/<path inside the repo>   (the directory is gitignored)
 * The Tesseract language data is NOT fetched here: it comes from npm when engines/ocr is built (engines/ocr/dist).
 * Behind an HTTPS proxy, Node's fetch needs NODE_USE_ENV_PROXY=1 (Node >= 22.21).
 * The models have their own licences; read the model cards before redistributing an HTML file that embeds them. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL = path.join(HERE, 'real');
const HUB = 'https://huggingface.co';

/* sets: which manifest editions need the file (hafif ⊂ standart ⊂ tam) */
export const FILES = [
  { repo: 'unsloth/Qwen3.5-0.8B-GGUF', rev: '6ab461498e2023f6e3c1baea90a8f0fe38ab64d0', file: 'Qwen3.5-0.8B-Q4_K_M.gguf', size: 532517120,
    sha256: 'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517', sets: ['llm', 'standart', 'tam'] },
  { repo: 'ggml-org/Qwen3.5-0.8B-GGUF', rev: '1c0b5292de5ccd62235595d1557c0d70d46c3d9d', file: 'mmproj-Qwen3.5-0.8B-Q8_0.gguf', size: 115923616,
    sha256: '6c956be1be0cedf25f0c0452c0ec3d084608a5207ffca064f28ced88ace4d84d', sets: ['llm', 'tam'] },
  { repo: 'Xenova/multilingual-e5-small', rev: '761b726dd34fb83930e26aab4e9ac3899aa1fa78', file: 'config.json', size: 658,
    sha256: 'cb99455288675345e1a4f411438d5d0adbba5fbd3a67ea4fb03c015433b996c1', sets: ['hafif', 'standart', 'tam'] },
  { repo: 'Xenova/multilingual-e5-small', rev: '761b726dd34fb83930e26aab4e9ac3899aa1fa78', file: 'tokenizer.json', size: 17082730,
    sha256: '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39', sets: ['hafif', 'standart', 'tam'] },
  { repo: 'Xenova/multilingual-e5-small', rev: '761b726dd34fb83930e26aab4e9ac3899aa1fa78', file: 'tokenizer_config.json', size: 443,
    sha256: 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b', sets: ['hafif', 'standart', 'tam'] },
  { repo: 'Xenova/multilingual-e5-small', rev: '761b726dd34fb83930e26aab4e9ac3899aa1fa78', file: 'onnx/model_quantized.onnx', size: 118308185,
    sha256: 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193', sets: ['hafif', 'standart', 'tam'] },
  { repo: 'Xenova/dinov2-small', rev: 'c2bb04a51fab207c420665f1946016107bffc701', file: 'config.json', size: 899,
    sha256: '471007e1c59df520030a2690998f4e0ba5d810bc4f959d1984f630d198faa07e', sets: ['hafif', 'standart', 'tam'] },
  { repo: 'Xenova/dinov2-small', rev: 'c2bb04a51fab207c420665f1946016107bffc701', file: 'preprocessor_config.json', size: 436,
    sha256: '14e780d86fa1861f8751f868d7f45425b5feb55c38ca26f152ca5097ab30f828', sets: ['hafif', 'standart', 'tam'] },
  { repo: 'Xenova/dinov2-small', rev: 'c2bb04a51fab207c420665f1946016107bffc701', file: 'onnx/model_quantized.onnx', size: 24451943,
    sha256: '3afdc8bc63b50558d6e5770f5b799bb82455c2311183a2de43803f343a29d917', sets: ['hafif', 'standart', 'tam'] },
];

export const localPath = (f, root = REAL) => path.join(root, f.repo.replace('/', '_'), ...f.file.split('/'));
export const remoteUrl = (f) => `${HUB}/${f.repo}/resolve/${f.rev}/${f.file}`;
const mb = (n) => (n / 1e6).toFixed(n < 1e6 ? 3 : 1) + ' MB';

export function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

/** 'ok' | 'missing' | 'size' | 'hash' */
export async function verify(f, root = REAL) {
  const p = localPath(f, root);
  let st;
  try { st = fs.statSync(p); } catch { return 'missing'; }
  if (st.size !== f.size) return 'size';
  return (await sha256File(p)) === f.sha256 ? 'ok' : 'hash';
}

/** HEAD only: the hub reports size and, for LFS files, the SHA-256 (x-linked-etag) on the first response. */
export async function remoteInfo(f) {
  const r = await fetch(remoteUrl(f), { method: 'HEAD', redirect: 'manual' });
  if (r.status >= 400) throw new Error(`HTTP ${r.status} for ${remoteUrl(f)}`);
  const etag = (r.headers.get('x-linked-etag') || r.headers.get('etag') || '').replace(/^W\//, '').replace(/"/g, '');
  const size = +(r.headers.get('x-linked-size') || r.headers.get('content-length') || NaN);
  return { size, sha256: /^[0-9a-f]{64}$/.test(etag) ? etag : null, commit: r.headers.get('x-repo-commit') };
}

export async function download(f, root = REAL, log = () => {}) {
  const dest = localPath(f, root), part = dest + '.part';
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const r = await fetch(remoteUrl(f));
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status} for ${remoteUrl(f)}`);
  const h = crypto.createHash('sha256'), out = fs.createWriteStream(part);
  let n = 0, last = 0;
  try {
    for await (const chunk of r.body) {
      h.update(chunk); n += chunk.length;
      if (!out.write(chunk)) await new Promise((res) => out.once('drain', res));
      if (n - last >= 32e6) { last = n; log(`    ${mb(n)} / ${mb(f.size)}`); }
    }
  } finally { await new Promise((res) => out.end(res)); }
  const sum = h.digest('hex');
  if (n !== f.size || sum !== f.sha256) {
    fs.rmSync(part, { force: true });
    throw new Error(`${f.repo}/${f.file}: downloaded content does not match the pinned file (size ${n}, expected ${f.size}; sha256 ${sum}, expected ${f.sha256})`);
  }
  fs.renameSync(part, dest);
  return dest;
}

async function main(argv) {
  const opt = {};
  for (const a of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(a);
    if (!m) { console.error('unknown argument: ' + a); return 2; }
    opt[m[1]] = m[2] === undefined ? true : m[2];
  }
  const set = opt.set || 'tam', root = opt.out ? path.resolve(opt.out) : REAL;
  if (!['hafif', 'standart', 'tam', 'llm'].includes(set)) { console.error('--set must be hafif, standart, tam or llm'); return 2; }
  const files = FILES.filter((f) => f.sets.includes(set));
  const rel = (f) => path.relative(process.cwd(), localPath(f, root));
  if (opt.list) {
    for (const f of files) console.log(`${f.sha256}  ${String(f.size).padStart(10)}  ${remoteUrl(f)}  ->  ${rel(f)}`);
    return 0;
  }
  let bad = 0;
  if (opt.remote) {
    for (const f of files) {
      const i = await remoteInfo(f);
      const ok = i.size === f.size && (!i.sha256 || i.sha256 === f.sha256);
      if (!ok) bad++;
      console.log(`${ok ? 'ok      ' : 'MISMATCH'}  ${f.repo}/${f.file}  size ${i.size}${i.sha256 ? '  sha256 ' + i.sha256.slice(0, 16) + '…' : '  (not an LFS file: the hub reports no SHA-256, size compared only)'}`);
    }
    return bad ? 1 : 0;
  }
  for (const f of files) {
    const state = await verify(f, root);
    if (state === 'ok') { console.log(`ok        ${rel(f)}`); continue; }
    if (opt.check) { bad++; console.log(`${state.padEnd(8)}  ${rel(f)}`); continue; }
    console.log(`fetching  ${f.repo}/${f.file}  (${mb(f.size)})${state === 'missing' ? '' : '  [local copy is wrong: ' + state + ']'}`);
    try { await download(f, root, console.log); console.log(`ok        ${rel(f)}`); }
    catch (e) { bad++; console.error('FAILED    ' + e.message + (e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '')); }
  }
  if (bad) console.error(`${bad} file(s) missing or wrong`);
  return bad ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error('fetch failed: ' + e.message + (e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '')); process.exit(1); });
}
