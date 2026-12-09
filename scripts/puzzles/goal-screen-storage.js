'use strict';

// Private output storage for the separate goal-screening experiment. Reading
// a source or baseline journal must always use repair:false.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { renameWithRetrySync } = require('../balance/files');

const FILES = new Set(['route.json', 'screens.jsonl', 'proofs.jsonl', 'attempts.jsonl',
  'puzzles.json', 'defensive-puzzles.json', 'report.json', 'report.md',
  '.goal-screen.lock', '.goal-screen.lock.reclaim']);
const JOURNALS = new Set(['screens.jsonl', 'proofs.jsonl', 'attempts.jsonl']);
const TAIL = /^interrupted-tail\.[a-f0-9]{64}\.txt$/;
const TEMP = /^\.(?:route\.json|screens\.jsonl|proofs\.jsonl|attempts\.jsonl|puzzles\.json|defensive-puzzles\.json|report\.(?:json|md)|interrupted-tail\.[a-f0-9]{64}\.txt)\.[a-f0-9-]+\.tmp$/;
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function allowedName(name) {
  return typeof name === 'string' && path.basename(name) === name && (FILES.has(name) || TAIL.test(name) || TEMP.test(name));
}
function statOrNull(file) {
  try { return fs.lstatSync(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function ordinaryFile(file, optional = false) {
  const stat = statOrNull(file);
  if (!stat && optional) return null;
  if (!stat || !stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error('Refusing a linked or nonordinary goal-screen output file.');
  return stat;
}
function directory(out) {
  const stat = fs.lstatSync(out);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Use an ordinary goal-screen output directory.');
}
function selectedFile(out, name) {
  directory(out);
  if (!allowedName(name)) throw new Error('Unsupported goal-screen output filename.');
  return path.join(out, name);
}
function syncDirectory(out) {
  let fd;
  try { fd = fs.openSync(out, 'r'); fs.fsyncSync(fd); }
  catch (error) {
    // Windows and some filesystems cannot open/fsync a directory.
    if (!['EINVAL', 'EISDIR', 'EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) throw error;
  } finally { if (fd !== undefined) fs.closeSync(fd); }
}
function atomic(out, name, value) {
  const target = selectedFile(out, name);
  if (name.startsWith('.goal-screen.lock')) throw new Error('Locks are managed by acquireLock, not atomic output.');
  ordinaryFile(target, true);
  const bytes = typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2) + '\n';
  if (value === undefined) throw new Error('Cannot store an undefined goal-screen value.');
  const temporary = path.join(out, `.${name}.${randomUUID()}.tmp`);
  let fd;
  try {
    fd = fs.openSync(temporary, 'wx', 0o600);
    fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    ordinaryFile(target, true);
    renameWithRetrySync(temporary, target); syncDirectory(out);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    if (statOrNull(temporary)) fs.unlinkSync(temporary);
  }
}
function owner(value) {
  if (typeof value !== 'string' || !value.length || value.length > 256 || /[\0\r\n]/.test(value)) throw new Error('A goal-screen journal needs its owner hash.');
  return value;
}
function journalFile(out, name) {
  if (!JOURNALS.has(name)) throw new Error('Choose a supported goal-screen journal.');
  return selectedFile(out, name);
}
function append(out, name, body, { ownerHash } = {}) {
  owner(ownerHash);
  if (!object(body) || Object.hasOwn(body, 'hash') || Object.hasOwn(body, 'ownerHash') && body.ownerHash !== ownerHash) throw new Error('Invalid goal-screen journal body.');
  // Hash the exact JSON representation which is persisted, including omitted
  // optional fields, rather than an in-memory undefined-versus-absent form.
  const payload = JSON.parse(JSON.stringify({ ...body, ownerHash }));
  const row = { ...payload, hash: sha(payload) }, file = journalFile(out, name);
  ordinaryFile(file, true);
  const flags = fs.constants.O_RDWR | fs.constants.O_APPEND | fs.constants.O_CREAT | (fs.constants.O_NOFOLLOW || 0);
  let fd;
  try {
    fd = fs.openSync(file, flags, 0o600);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('Refusing a linked goal-screen journal.');
    if (stat.size) {
      const last = Buffer.alloc(1); fs.readSync(fd, last, 0, 1, stat.size - 1);
      if (last[0] !== 10) throw new Error('Repair the owned interrupted journal before appending.');
    }
    fs.writeFileSync(fd, JSON.stringify(row) + '\n'); fs.fsyncSync(fd);
  } finally { if (fd !== undefined) fs.closeSync(fd); }
  syncDirectory(out);
  return row;
}
function readJournal(out, name, ownerHash, { repair = false, keyFn = row => row.id, validateRow } = {}) {
  owner(ownerHash);
  if (typeof repair !== 'boolean' || typeof keyFn !== 'function' || validateRow !== undefined && typeof validateRow !== 'function') throw new Error('Invalid journal read policy.');
  const file = journalFile(out, name);
  if (!ordinaryFile(file, true)) return [];
  const bytes = fs.readFileSync(file), boundary = bytes.lastIndexOf(10) + 1;
  const prefixBytes = bytes.subarray(0, boundary), rawTail = bytes.subarray(boundary);
  const prefix = prefixBytes.toString('utf8'), tail = rawTail.toString('utf8');
  if (!Buffer.from(prefix, 'utf8').equals(prefixBytes)) throw new Error('Invalid UTF-8 goal-screen journal.');
  const lines = prefix ? prefix.slice(0, -1).split('\n') : [];
  if (rawTail.length && !repair) throw new Error('Interrupted goal-screen journal; source reads never repair it.');
  let completeTail = false;
  if (rawTail.length) {
    try {
      // A power loss can cut a multibyte character. Such an owned tail is
      // preserved byte-for-byte, never decoded into a replacement character.
      if (!Buffer.from(tail, 'utf8').equals(rawTail)) throw new Error('Incomplete UTF-8 tail.');
      JSON.parse(tail); completeTail = true; lines.push(tail);
    }
    catch { /* Preserve the incomplete bytes only after the full prefix validates. */ }
  }
  const seen = new Set(), rows = lines.map((line, index) => {
    let row;
    try { row = JSON.parse(line); }
    catch (cause) { throw new Error(`Invalid completed goal-screen journal row ${index + 1}.`, { cause }); }
    if (!object(row)) throw new Error('Invalid goal-screen journal record.');
    const { hash, ...body } = row;
    if (hash !== sha(body) || row.ownerHash !== ownerHash) throw new Error('Goal-screen journal owner or checksum mismatch.');
    const key = keyFn(row);
    if (typeof key !== 'string' || !key.length || seen.has(key)) throw new Error('Duplicate or invalid goal-screen journal key.');
    seen.add(key);
    if (validateRow?.(row, index) === false) throw new Error('Goal-screen journal semantic validation failed.');
    return row;
  });
  if (rawTail.length && completeTail) {
    // A whole checksummed record may survive without its newline. Confirm all
    // semantics first, then finish only that owned record boundary.
    const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW || 0));
    try { fs.writeFileSync(fd, '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    syncDirectory(out);
  } else if (rawTail.length) {
    const saved = `interrupted-tail.${sha(rawTail)}.txt`, destination = path.join(out, saved);
    if (ordinaryFile(destination, true)) {
      if (!fs.readFileSync(destination).equals(rawTail)) throw new Error('Saved interrupted-tail digest collision.');
    } else atomic(out, saved, rawTail);
    const fd = fs.openSync(file, fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW || 0));
    try { fs.ftruncateSync(fd, boundary); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    syncDirectory(out);
  }
  return rows;
}

function canonicalTarget(selected) {
  const requested = path.resolve(selected); let ancestor = requested;
  while (!statOrNull(ancestor)) ancestor = path.dirname(ancestor);
  const stat = fs.lstatSync(ancestor);
  if (stat.isSymbolicLink() && !fs.existsSync(ancestor)) throw new Error('Dangling output ancestor link.');
  return path.join(fs.realpathSync(ancestor), path.relative(ancestor, requested));
}
function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}
function assertOutput(sourceRoots, selected, resume = false) {
  if (!Array.isArray(sourceRoots) || typeof selected !== 'string' || !selected || typeof resume !== 'boolean') throw new Error('Choose a goal-screen output and source roots.');
  const requested = path.resolve(selected), existing = statOrNull(requested);
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink())) throw new Error('Use an ordinary goal-screen output directory.');
  const out = canonicalTarget(requested);
  for (const source of sourceRoots) {
    const root = fs.realpathSync(source);
    if (!fs.lstatSync(root).isDirectory()) throw new Error('A source root must be a directory.');
    if (inside(root, out) || inside(out, root)) throw new Error('Keep goal-screen output separate from every source and baseline.');
  }
  if (!existing) {
    if (resume) throw new Error('Goal-screen output does not exist.');
    return out;
  }
  const names = fs.readdirSync(out);
  if (!resume && names.length) throw new Error('Choose a new/empty goal-screen output or resume its owner.');
  for (const name of names) {
    if (!allowedName(name)) throw new Error('Foreign file in goal-screen output.');
    ordinaryFile(path.join(out, name));
  }
  return out;
}

module.exports = { FILES, JOURNALS, sha, atomic, append, readJournal, assertOutput };
