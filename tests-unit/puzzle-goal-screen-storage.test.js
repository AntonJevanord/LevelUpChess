'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const storage = require('../scripts/puzzles/goal-screen-storage');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-screen-storage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'), baseline = path.join(root, 'baseline'), out = path.join(root, 'out');
  for (const dir of [source, baseline, out]) fs.mkdirSync(dir);
  return { root, source, baseline, out };
}
const ownerHash = 'test-owner-hash';

test('atomic output preserves text/bytes, replaces JSON and refuses escaping or lock names', t => {
  const { out } = fixture(t);
  storage.atomic(out, 'route.json', { schema: 1 });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'route.json'))), { schema: 1 });
  storage.atomic(out, 'route.json', { schema: 2 });
  storage.atomic(out, 'report.md', '# Report\n\nSaved.\n');
  assert.equal(fs.readFileSync(path.join(out, 'report.md'), 'utf8'), '# Report\n\nSaved.\n');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'route.json'))), { schema: 2 });
  assert(!fs.readdirSync(out).some(name => name.endsWith('.tmp')));
  for (const name of ['../report.json', '..\\report.json', 'foreign.json', '.goal-screen.lock']) {
    assert.throws(() => storage.atomic(out, name, {}));
  }
  assert.throws(() => storage.atomic(out, 'report.json', undefined));
});

test('append binds exact persisted JSON to owner, checksum, unique keys and semantic checks', t => {
  const { out } = fixture(t);
  const first = storage.append(out, 'screens.jsonl', { id: 'first', optional: undefined, position: 'root-1' }, { ownerHash });
  assert(!Object.hasOwn(first, 'optional'));
  const { hash, ...body } = first; assert.equal(hash, storage.sha(body));
  const read = storage.readJournal(out, 'screens.jsonl', ownerHash, {
    validateRow(row) { assert.equal(row.position, 'root-1'); },
  });
  assert.deepEqual(read, [first]);
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', 'other-owner'), /owner|checksum/);
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', ownerHash, { validateRow: () => false }), /semantic/);
  assert.throws(() => storage.append(out, 'screens.jsonl', { id: 'x', hash: 'pretend' }, { ownerHash }));
  assert.throws(() => storage.append(out, 'screens.jsonl', { id: 'x', ownerHash: 'other-owner' }, { ownerHash }));
  const changed = { ...first, position: 'changed' };
  fs.writeFileSync(path.join(out, 'screens.jsonl'), JSON.stringify(changed) + '\n');
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', ownerHash), /checksum/);
});

test('custom proof keys allow separate goals while rejecting duplicated stages', t => {
  const { out } = fixture(t), keyFn = row => `${row.id}:${row.goal}:${row.stage}`;
  const a = storage.append(out, 'proofs.jsonl', { id: 'candidate', goal: 'mate', stage: 25000 }, { ownerHash });
  const b = storage.append(out, 'proofs.jsonl', { id: 'candidate', goal: 'material', stage: 25000 }, { ownerHash });
  assert.throws(() => storage.readJournal(out, 'proofs.jsonl', ownerHash), /Duplicate/);
  assert.deepEqual(storage.readJournal(out, 'proofs.jsonl', ownerHash, { keyFn }), [a, b]);
  storage.append(out, 'proofs.jsonl', { id: 'candidate', goal: 'mate', stage: 25000 }, { ownerHash });
  assert.throws(() => storage.readJournal(out, 'proofs.jsonl', ownerHash, { keyFn }), /Duplicate/);
});

test('readonly torn journals stay byte-identical; owned repair retains tail before truncation', t => {
  const { out } = fixture(t), file = path.join(out, 'attempts.jsonl');
  const complete = storage.append(out, 'attempts.jsonl', { id: 'complete' }, { ownerHash });
  const tail = Buffer.from('{"id":"interrupted'); fs.appendFileSync(file, tail);
  const before = fs.readFileSync(file), names = fs.readdirSync(out);
  assert.throws(() => storage.readJournal(out, 'attempts.jsonl', ownerHash), /never repair/);
  assert(fs.readFileSync(file).equals(before)); assert.deepEqual(fs.readdirSync(out), names);
  assert.throws(() => storage.append(out, 'attempts.jsonl', { id: 'next' }, { ownerHash }), /Repair/);
  assert.deepEqual(storage.readJournal(out, 'attempts.jsonl', ownerHash, { repair: true }), [complete]);
  const backup = path.join(out, `interrupted-tail.${storage.sha(tail)}.txt`);
  assert(fs.readFileSync(backup).equals(tail));
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(complete) + '\n');
  const next = storage.append(out, 'attempts.jsonl', { id: 'next' }, { ownerHash });
  assert.deepEqual(storage.readJournal(out, 'attempts.jsonl', ownerHash), [complete, next]);
});

test('a whole checksummed final record gains only its newline after owned validation', t => {
  const { out } = fixture(t), file = path.join(out, 'screens.jsonl');
  const row = storage.append(out, 'screens.jsonl', { id: 'whole-tail' }, { ownerHash });
  fs.writeFileSync(file, JSON.stringify(row));
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', ownerHash));
  assert.deepEqual(storage.readJournal(out, 'screens.jsonl', ownerHash, { repair: true }), [row]);
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(row) + '\n');
});

test('an interrupted UTF-8 character in the owned tail is retained verbatim before repair', t => {
  const { out } = fixture(t), file = path.join(out, 'screens.jsonl');
  const row = storage.append(out, 'screens.jsonl', { id: 'valid-prefix' }, { ownerHash });
  const tail = Buffer.concat([Buffer.from('{"title":"'), Buffer.from([0xe2, 0x99])]);
  fs.appendFileSync(file, tail);
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', ownerHash), /never repair/);
  assert.deepEqual(storage.readJournal(out, 'screens.jsonl', ownerHash, { repair: true }), [row]);
  const saved = path.join(out, `interrupted-tail.${storage.sha(tail)}.txt`);
  assert(fs.readFileSync(saved).equals(tail));
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(row) + '\n');
});

test('checksum or semantic errors in complete prefix prevent any torn-tail repair', t => {
  const { out } = fixture(t), file = path.join(out, 'screens.jsonl');
  const row = storage.append(out, 'screens.jsonl', { id: 'complete', position: 'owned' }, { ownerHash });
  fs.writeFileSync(file, JSON.stringify({ ...row, position: 'changed' }) + '\n{"unfinished');
  let before = fs.readFileSync(file);
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', ownerHash, { repair: true }), /checksum/);
  assert(fs.readFileSync(file).equals(before));
  fs.writeFileSync(file, JSON.stringify(row) + '\n{"unfinished'); before = fs.readFileSync(file);
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', ownerHash, { repair: true, validateRow: () => false }), /semantic/);
  assert(fs.readFileSync(file).equals(before));
  assert.deepEqual(fs.readdirSync(out), ['screens.jsonl']);
});

test('output guards reject source/baseline overlap, foreign files, absent resume and populated new output', t => {
  const { root, source, baseline, out } = fixture(t);
  for (const selected of [source, path.join(source, 'nested'), root, path.join(baseline, 'nested')]) {
    assert.throws(() => storage.assertOutput([source, baseline], selected, true));
  }
  assert.equal(storage.assertOutput([source, baseline], out, false), fs.realpathSync(out));
  assert.throws(() => storage.assertOutput([source], path.join(root, 'absent'), true), /does not exist/);
  storage.atomic(out, 'route.json', { owner: true });
  assert.throws(() => storage.assertOutput([source], out, false), /new\/empty/);
  assert.equal(storage.assertOutput([source], out, true), fs.realpathSync(out));
  fs.writeFileSync(path.join(out, 'foreign.txt'), 'unexpected');
  assert.throws(() => storage.assertOutput([source], out, true), /Foreign/);
});

test('linked outputs cannot alias input files or bypass canonical source overlap', t => {
  const { root, source, out } = fixture(t), original = path.join(source, 'source.json');
  fs.writeFileSync(original, '{"preserve":true}\n');
  const linked = path.join(out, 'route.json');
  fs.linkSync(original, linked);
  assert.throws(() => storage.assertOutput([source], out, true), /linked/);
  assert.throws(() => storage.atomic(out, 'route.json', { changed: true }), /linked/);
  fs.unlinkSync(linked);
  let symlinkSupported = true;
  try { fs.symlinkSync(source, path.join(root, 'alias'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM','EACCES','ENOTSUP'].includes(error.code)) symlinkSupported = false; else throw error; }
  if (symlinkSupported) {
    assert.throws(() => storage.assertOutput([source], path.join(root, 'alias', 'nested'), false), /separate/);
    assert.throws(() => storage.assertOutput([], path.join(root, 'alias'), true), /ordinary/);
    try { fs.symlinkSync(original, linked, 'file'); }
    catch (error) { if (!['EPERM','EACCES','ENOTSUP'].includes(error.code)) throw error; return; }
    assert.throws(() => storage.atomic(out, 'route.json', { changed: true }), /linked/);
  }
  assert.equal(fs.readFileSync(original, 'utf8'), '{"preserve":true}\n');
});

test('read helpers reject unsupported names, invalid UTF-8 and malformed complete rows without writes', t => {
  const { out } = fixture(t), file = path.join(out, 'screens.jsonl');
  assert.deepEqual(storage.readJournal(out, 'screens.jsonl', ownerHash), []);
  assert.throws(() => storage.readJournal(out, '../screens.jsonl', ownerHash));
  fs.writeFileSync(file, Buffer.from([0xff, 0x0a]));
  const before = fs.readFileSync(file);
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', ownerHash, { repair: true }), /UTF-8/);
  assert(fs.readFileSync(file).equals(before));
  fs.writeFileSync(file, '{}\n');
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', ownerHash), /checksum/);
  fs.writeFileSync(file, '\n');
  assert.throws(() => storage.readJournal(out, 'screens.jsonl', ownerHash), /completed/);
});
