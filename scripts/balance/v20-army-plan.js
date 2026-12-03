'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { enumerateSixPointArmies } = require('./six-point-armies');
const { createDesignRegistry } = require('./design-registry');
const { compileGatedProfile, POLICY } = require('./grant-gating');
const { getDesign } = require('../../src/design-catalog');
const ROOT = path.resolve(__dirname, '../..');
const FORMAT = 'levelup-v20-six-point-army-plan-001';
const ID = 'six-point-armies-v20-001';
const SELECTION_FILE = 'experiments/designs/v20-army-selection-001.json';
const SELECTION_SHA256 = 'e374027bc026d947203b6078bc7f81a901ee1c96b72a1624fd6c9d655b32c4b0';
const OPENINGS_FILE = 'experiments/balance/v20-army-openings-001.json';
const OPENINGS_SHA256 = 'a4e651e79477bc021f543de3d48fca443e4e84e8679c694611de1f016bc42378';
const TARGETS = Object.freeze([1, 8, 16, 32, 64]);
const SETTINGS = Object.freeze({ nodes: 40000, skill: 20, threads: 1, hashMb: 32, maxPlies: 400 });
const HOMES = Object.freeze({ pawn: Object.freeze(['c2', 'e2', 'g2']), knight: Object.freeze(['b1', 'g1']),
  bishop: Object.freeze(['c1', 'f1']), rook: Object.freeze(['a1', 'h1']), queen: Object.freeze(['d1']) });
const sha = value => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
function normalized(file) { return fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n'); }
function readInputs() {
  const selected = normalized(SELECTION_FILE), book = normalized(OPENINGS_FILE);
  if (sha(selected) !== SELECTION_SHA256 || sha(book) !== OPENINGS_SHA256) throw new Error('The frozen six-point roster or casebook changed.');
  const selection = JSON.parse(selected), openings = JSON.parse(book);
  if (selection.schemaVersion !== 1 || selection.board.length !== 15 || selection.grants.length !== 6
    || openings.schemaVersion !== 1 || openings.openings.length !== 64 || openings.openings[0].moves.length !== 0) throw new Error('Invalid six-point roster or casebook.');
  for (const receipt of selection.sources) if (sha(normalized(receipt.file)) !== receipt.sha256) throw new Error('A six-point roster source receipt changed.');
  for (const body of [...selection.board, ...selection.grants]) {
    const definition = getDesign(body.id);
    if (!definition || !isDeepStrictEqual(definition, body.definition)
      || definition.family !== body.family || definition.level !== body.level || definition.movement !== body.movement
      || !Number.isSafeInteger(body.prior?.mg) || !Number.isSafeInteger(body.prior?.eg)) throw new Error(`A six-point design or fixed prior changed: ${body.id}.`);
  }
  const { Chess } = require('chess.js'), seen = new Set();
  for (const opening of openings.openings) {
    const board = new Chess();
    if (typeof opening.id !== 'string' || !Array.isArray(opening.moves) || opening.moves.length % 2 || opening.moves.length > 6) throw new Error('Invalid shared six-point opening.');
    for (const move of opening.moves) {
      if (!/^[abdfh][27][abdfh][3-6]$/.test(move) || move[0] !== move[2]
        || board.get(move.slice(0, 2))?.type !== 'p' || board.get(move.slice(2))) throw new Error('Six-point cases move ordinary safe-file pawns only.');
      board.move({ from: move.slice(0, 2), to: move.slice(2) });
      if (board.isCheck() || board.isGameOver()) throw new Error('A shared six-point opening gives check or ends the game.');
    }
    const key = board.fen().split(' ').slice(0, 4).join(' ');
    if (seen.has(key)) throw new Error('Shared six-point cases repeat an actual position.');
    seen.add(key);
    for (let i = 0; i < opening.moves.length; i += 2) {
      const white = opening.moves[i], black = opening.moves[i + 1];
      if (black !== white[0] + '7' + white[2] + (9 - Number(white[3]))) throw new Error('Shared pawn cases must mirror both sides.');
    }
  }
  return { selection, openings };
}
function armyFor(purchases) {
  const used = {}, upgrades = {}, reserve = [];
  for (const body of [...purchases].sort((a, b) => b.level - a.level || a.id.localeCompare(b.id))) {
    if (body.family === 'king') { reserve.push({ id: body.id, count: 1 }); continue; }
    const index = used[body.family] || 0, square = HOMES[body.family]?.[index];
    if (!square) throw new Error('A six-point recipe exceeds standard starting capacity.');
    used[body.family] = index + 1; upgrades[square] = body.id;
  }
  if (reserve.length > 1) throw new Error('A six-point army may buy at most one king grant.');
  return { upgrades, remove: [], reserve };
}
function groupKey(grants, grantById) {
  const levels = [...new Set(grants)].map(id => grantById.get(id)?.level).sort((a, b) => a - b);
  if (levels.some(level => !level) || levels.length > 2) throw new Error('A matchup has an invalid grant union.');
  return levels.length ? 'g-' + levels.join('-') : 'g-none';
}
let cached;
function buildPlan() {
  if (cached) return cached;
  const { selection, openings: book } = readInputs(), bodies = [...selection.board, ...selection.grants];
  const byFamilyLevel = new Map(bodies.map(body => [body.family + ':' + body.level, body]));
  const grantById = new Map(selection.grants.map(body => [body.id, body]));
  const enumeration = enumerateSixPointArmies();
  const armies = enumeration.armies.map((recipe, index) => {
    const purchases = recipe.purchases.map(row => {
      const body = byFamilyLevel.get(row.family + ':' + row.level);
      if (!body) throw new Error('A six-point purchase has no selected working design.');
      return { id: body.id, label: body.label, family: body.family, level: body.level };
    });
    return { index, key: recipe.key, recipe: recipe.recipe, label: purchases.map(row => row.label).join(' + '),
      points: recipe.points, purchases, army: armyFor(purchases) };
  });
  if (armies.length !== 192 || armies.some(row => row.points !== 6)) throw new Error('The six-point recipe count changed.');
  const grantSets = [[]];
  for (const body of selection.grants) grantSets.push([body.id]);
  for (let a = 0; a < selection.grants.length; a++) for (let b = a + 1; b < selection.grants.length; b++) grantSets.push([selection.grants[a].id, selection.grants[b].id]);
  const groups = grantSets.map(grantIds => {
    // The no-grant group carries an unused Vizier type solely to use the same
    // finite-gating compiler. Both actual pockets remain empty in those games.
    const profileGrantIds = grantIds.length ? grantIds : [selection.grants[0].id];
    const reserved = profileGrantIds.map(id => ({ id, count: 1 }));
    const registry = createDesignRegistry({ schemaVersion: 3, comparisons: selection.board.map((body, index) => ({ id: 'catalog-' + index,
      armyA: { upgrades: { [HOMES[body.family][0]]: body.id }, reserve: reserved.slice(0, 1) },
      armyB: { upgrades: {}, reserve: reserved.slice(1) },
    })) });
    const evaluation = { pieceValues: Object.fromEntries([...selection.board, ...profileGrantIds.map(id => grantById.get(id))].map(body => [body.id, body.prior])) };
    const profile = compileGatedProfile(registry, evaluation);
    if (registry.definitions.length > 17) throw new Error('An army profile exceeds its seventeen active custom types.');
    return { id: groupKey(grantIds, grantById), grantIds, profileGrantIds, registry, profile };
  });
  const pairs = [];
  for (let a = 0; a < armies.length; a++) for (let b = a + 1; b < armies.length; b++) {
    const grants = [...armies[a].army.reserve, ...armies[b].army.reserve].map(row => row.id);
    pairs.push({ index: pairs.length, a, b, groupId: groupKey(grants, grantById) });
  }
  if (pairs.length !== 18336 || groups.length !== 22 || groups.some(group => !pairs.some(pair => pair.groupId === group.id))) throw new Error('Six-point pairing or profile-group counts changed.');
  const declaration = { schemaVersion: 1, format: FORMAT, id: ID, settings: SETTINGS, openingTargets: TARGETS,
    maxCases: 64, initialCases: 1, compositionCounts: enumeration.counts,
    sources: [{ file: SELECTION_FILE, sha256: SELECTION_SHA256 }, { file: OPENINGS_FILE, sha256: OPENINGS_SHA256 }],
    policy: POLICY, armies, groups, pairs, openings: book.openings,
    placementPolicy: 'Higher-cost purchases take the first relative home within each family. Pawn homes are c2/e2/g2; other doubled pieces use their two ordinary homes. One royal king remains and a king purchase supplies one finite nonroyal reserve.',
    profilePolicy: 'Group by the union of purchased grant identities: fifteen board types plus at most two grants. The no-grant group declares an unused Vizier type while both actual pockets remain empty. Group mappings are immutable and are not material strengths.',
    openingPolicy: book.policy,
    gamePolicy: 'One pair per unordered distinct-army matchup and global case, with both physical colors. Reciprocal matrix cells reuse that pair. Case zero remains untouched when extending to total case targets 8/16/32/64. No self-play control games or other six-point partitions are added implicitly.',
    competitivePairings: pairs.length, gamesPerCase: pairs.length * 2,
  };
  cached = freeze({ ...declaration, hash: sha(declaration) }); return cached;
}
function describeGame(plan, pairIndex, caseIndex, aColor) {
  if (!Number.isInteger(pairIndex) || !plan.pairs[pairIndex] || !Number.isInteger(caseIndex) || caseIndex < 0
    || caseIndex >= plan.openings.length || !['w', 'b'].includes(aColor)) throw new Error('Invalid six-point game identity.');
  const pair = plan.pairs[pairIndex], opening = plan.openings[caseIndex];
  const comparisonId = 'p' + String(pairIndex).padStart(5, '0'), pairId = comparisonId + '-o' + String(caseIndex).padStart(2, '0');
  return { id: pairId + '-' + aColor, pairId, comparisonId, pairIndex, caseIndex,
    groupId: pair.groupId, aColor, armyAindex: pair.a, armyBindex: pair.b,
    openingId: opening.id, openingMoves: opening.moves };
}
function getGame(plan, id) {
  const match = typeof id === 'string' && id.match(/^p(\d{5})-o(\d{2})-([wb])$/);
  if (!match) throw new Error('Invalid six-point game ID.');
  const game = describeGame(plan, Number(match[1]), Number(match[2]), match[3]);
  if (game.id !== id) throw new Error('Noncanonical six-point game ID.');
  return game;
}
module.exports = { ROOT, FORMAT, ID, SELECTION_FILE, SELECTION_SHA256, OPENINGS_FILE, OPENINGS_SHA256, TARGETS, SETTINGS, HOMES,
  readInputs, armyFor, buildPlan, describeGame, getGame };
