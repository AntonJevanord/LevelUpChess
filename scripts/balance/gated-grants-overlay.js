'use strict';

// The gated board adapter needs a private raw WASM instance. Extend only this
// pilot's source snapshot; ordinary balance snapshots keep their old format.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { ensureResearchOverlay, openResearchOverlay } = require('./research-overlay');
const FILES = Object.freeze(['node_modules/ffish-es6/package.json', 'node_modules/ffish-es6/ffish.js',
  'node_modules/ffish-es6/ffish.wasm', 'dist/ffish-LICENSE.txt']);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function ensureGatedOverlay(options = {}) {
  const root = path.resolve(options.root || path.join(__dirname, '../..'));
  const expected = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies['ffish-es6'];
  const installed = JSON.parse(fs.readFileSync(path.join(root, FILES[0]), 'utf8'));
  if (installed.version !== expected || installed.main !== 'ffish.js') throw new Error('Install the exact declared ffish-es6 runtime before creating a gated snapshot.');
  const extras = FILES.map(file => {
    const absolute = path.join(root, file), stat = fs.lstatSync(absolute);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('A private gated rules dependency is missing or linked.');
    const raw = fs.readFileSync(absolute), kind = /ffish\.(?:js|wasm)$/.test(file) ? 'raw' : 'normalized-utf8';
    const bytes = kind === 'raw' ? raw : Buffer.from(raw.toString('utf8').replace(/\r\n/g, '\n'));
    return { file, kind, bytes, entry: { file, kind, bytes: bytes.length, sha256: sha(bytes) } };
  });
  const cache = path.resolve(options.cacheDirectory || path.join(root, 'node_modules/.cache/levelup-research'));
  if (cache === root || ['scripts', 'src', 'variants', 'experiments'].some(name => cache === path.join(root, name) || cache.startsWith(path.join(root, name) + path.sep))) throw new Error('Store gated snapshots outside the source trees.');
  const temporaryCache = fs.mkdtempSync(path.join(os.tmpdir(), 'levelup-gated-overlay-base-'));
  let work;
  try {
    const base = ensureResearchOverlay({ ...options, root, cacheDirectory: temporaryCache });
    const { key: ignored, ...original } = base.manifest;
    const payload = { ...original,
      hashFormat: 'Project text is normalized to LF; the rules bundle and private ffish JS/WASM are hashed as raw bytes.',
      privateRules: { name: 'ffish-es6', version: installed.version, files: extras.map(row => row.entry) },
      baseInventory: [...original.baseInventory, ...extras.map(row => row.entry)].sort((a, b) => a.file.localeCompare(b.file)),
      files: [...original.files, ...extras.map(row => row.entry)].sort((a, b) => a.file.localeCompare(b.file)) };
    const key = sha(JSON.stringify(payload)), manifest = { ...payload, key };
    fs.mkdirSync(cache, { recursive: true });
    const output = path.join(cache, `${manifest.name}-${key}`);
    if (fs.existsSync(output)) return openResearchOverlay({ directory: output });
    work = path.join(cache, `.gated-overlay-${randomUUID()}.tmp`); fs.mkdirSync(work);
    for (const row of original.files) {
      const target = path.join(work, row.file); fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(base.directory, row.file), target, fs.constants.COPYFILE_EXCL);
    }
    for (const row of extras) {
      const target = path.join(work, row.file); fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, row.bytes, { flag: 'wx' });
    }
    fs.writeFileSync(path.join(work, '.research-overlay.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    if (!fs.existsSync(output)) {
      try { fs.renameSync(work, output); work = undefined; }
      catch (error) { if (!fs.existsSync(output)) throw error; }
    }
    return openResearchOverlay({ directory: output });
  } finally {
    fs.rmSync(temporaryCache, { recursive: true, force: true });
    if (work) fs.rmSync(work, { recursive: true, force: true });
  }
}
module.exports = { FILES, ensureGatedOverlay };
