'use strict';

// A separate deployment context for research. Existing drop profiles and
// semantic movement IDs remain unchanged; no games are collected here.
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { compileDesignProfile } = require('./design-profile');
const { getDesign } = require('../../src/design-catalog');
const { pieceMap, pocketLetters, checkedBoard } = require('../../src/profile-fen');
const { canonicalGatedFen } = require('../../src/gated-fen');

const POLICY = Object.freeze({
  id: 'levelup-seirawan-grants-001',
  originalBackRankOnly: true,
  optionalOnDeparture: true,
  standaloneDrops: false,
  capturesToHand: false,
  checkingGates: true,
  oneGrantPerArmy: true,
  ordinaryRoyalKing: true,
  forcedOpeningMoves: 0,
});
const GRANTS = Object.freeze([
  ['king.reserve-pawn@6', 1, 'Pawn grant', 'fWmfF', { mg: 152, eg: 183 }],
  ['king.reserve-bishop@1', 2, 'Diagonal grant', 'F', { mg: 373, eg: 416 }],
  ['king.grant-wd-level3@1', 3, 'Warden', 'WD', { mg: 563, eg: 635 }],
  ['king.reserve-king@1', 4, 'King grant', 'K', null],
  ['king.reserve-knight@1', 5, 'Quiet-knight king grant', 'KmN', null],
  ['king.reserve-queen@1', 6, 'Two-step king grant', 'K2', null],
].map(([id, cost, label, movement, prior]) => Object.freeze({ id, cost, label, movement,
  knownSearchPrior: prior && Object.freeze(prior) })));
for (const grant of GRANTS) {
  const body = getDesign(grant.id);
  if (!body || body.level !== grant.cost || body.movement !== grant.movement
    || body.family !== 'king' || body.placement !== 'reserve') throw new Error('The declared gated grant body changed.');
}
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const modules = new Map();
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
};

function grantProbes(registry) {
  const selected = registry.allocations.filter(({ id }) => getDesign(id).placement === 'reserve');
  return selected.flatMap(({ id, letter }) => [
    { name: `${id}: White development gate`,
      fen: `4k3/8/8/8/8/8/8/1N2K3[${letter.toUpperCase()}] w B - 0 1` },
    { name: `${id}: Black development gate`,
      fen: `1n2k3/8/8/8/8/8/8/4K3[${letter}] b b - 0 1` },
    { name: `${id}: ordinary and gated castling`,
      fen: `r3k2r/8/8/8/8/8/8/R3K2R[${letter.toUpperCase()}${letter}] w KQkq - 0 1` },
  ]);
}

function compileGatedProfile(registry, evaluation) {
  const base = compileDesignProfile(registry, evaluation);
  if (!base.roles.reserveTypes?.length) throw new Error('A gated grant profile needs at least one reserve definition.');
  const variant = `levelup-gated-${sha({ base: base.hash, policy: POLICY }).slice(0, 20)}`;
  const config = base.config
    .replace(`[${base.variant}:chess]`, `[${variant}:chess]`)
    .replace('# Finite nonroyal king grants: deployment spends a turn; captures disappear.',
      '# Finite nonroyal Seirawan grants: optional same-turn gates; captures disappear.')
    .replace(/^pieceDrops = true$/m, 'pieceDrops = false')
    .replace(/^dropRegionWhite = .*$/m, 'dropRegionWhite = *1')
    .replace(/^dropRegionBlack = .*$/m, 'dropRegionBlack = *8')
    + '\n# Checking gates are legal; dropChecks=false affects standalone drops only.\n'
    + 'gating = true\nseirawanGating = true\n';
  const capabilityProbes = [
    ...base.capabilityProbes.filter(probe => !/: finite [wb] reserve deployment$/.test(probe.name)),
    ...grantProbes(registry),
  ];
  return freeze({ ...base, variant, config, deployment: POLICY,
    hash: sha({ config, registry, deployment: POLICY }), capabilityProbes });
}

function assertSingleGrant(army = {}) {
  const upgrades = army.upgrades || army;
  const reserve = army.reserve || [];
  const count = reserve.reduce((total, entry) => total + entry.count, 0) + Number(Boolean(upgrades.e1));
  if (!Number.isSafeInteger(count) || count > 1) throw new Error('A release army can buy at most one king grant.');
  if (army.remove?.length) throw new Error('The first gated benchmarks retain ordinary starting material.');
}

async function moduleFor(profile) {
  const key = JSON.stringify(profile);
  let pending = modules.get(key);
  if (!pending) {
    pending = (async () => {
      const file = require.resolve('ffish-es6');
      const { default: Module } = await import('data:text/javascript;base64,' + fs.readFileSync(file).toString('base64'));
      const module = await Module({ wasmBinary: fs.readFileSync(path.join(path.dirname(file), 'ffish.wasm')) });
      module.loadVariantConfig(profile.config);
      if (!module.variants().split(' ').includes(profile.variant)) throw new Error('The gated grant rules did not load.');
      return module;
    })();
    modules.set(key, pending);
    while (modules.size > 2) modules.delete(modules.keys().next().value);
    pending.catch(() => { if (modules.get(key) === pending) modules.delete(key); });
  }
  return pending;
}

function checkedGatedBoard(module, profile, input) {
  if (typeof input !== 'string') throw new Error('Invalid gated starting FEN.');
  const fields = input.trim().split(/\s+/), rights = fields[2];
  if (fields.length !== 6 || !/^(?:-|[KQABCDEFGHkqabcdefgh]+)$/.test(rights)
    || rights !== '-' && new Set(rights).size !== rights.length) throw new Error('Invalid gated starting FEN rights.');
  const pieces = pieceMap(fields.join(' '));
  const standard = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const homeFamily = { a: 'rook', b: 'knight', c: 'bishop', d: 'queen', e: 'king', f: 'bishop', g: 'knight', h: 'rook' };
  for (const right of rights.replace(/[KQkq-]/g, '')) {
    const file = right.toLowerCase(), white = right === right.toUpperCase(), piece = pieces.get(file + (white ? '1' : '8'));
    if (!piece || (piece === piece.toUpperCase()) !== white
      || file === 'e' && piece !== (white ? 'K' : 'k')
      || (standard[piece.toLowerCase()] || profile.definitionsByLetter[piece.toLowerCase()]?.family) !== homeFamily[file]) {
      throw new Error('A gate right must identify its original home-family piece.');
    }
  }
  // Upstream validateFen treats file gate letters as ordinary castling rights
  // and wrongly rejects a moved king while another original gate survives.
  // Validate board/royals/EP/actual castles with only KQkq, then retain the
  // separately checked gate letters in the actual native position.
  const staticFields = [...fields]; staticFields[2] = rights.replace(/[A-Ha-h]/g, '') || '-';
  const staticBoard = checkedBoard(module, profile.variant, staticFields.join(' '), 0, 0, profile.roles);
  staticBoard.delete();
  return new module.Board(profile.variant, fields.join(' '), false);
}

function positionKey(board) {
  const fields = canonicalGatedFen(board.fen()).split(' ').slice(0, 4);
  if (fields[3] !== '-') {
    const pieces = pieceMap(board.fen()), targets = new Set(fields[3].match(/[a-h][1-8]/g));
    fields[3] = [...new Set(board.legalMoves().split(' ').filter(Boolean)
      .filter(move => targets.has(move.slice(2, 4)) && !pieces.has(move.slice(2, 4)) && board.isCapture(move))
      .map(move => move.slice(2, 4)))].sort().join('') || '-';
  }
  return fields.join(' ');
}

function wrapBoard(raw) {
  const repetitions = new Map();
  const remember = () => { const key = positionKey(raw); repetitions.set(key, (repetitions.get(key) || 0) + 1); };
  const alive = () => { if (!raw) throw new Error('This gated board has been disposed.'); return raw; };
  remember();
  return {
    fen() { return canonicalGatedFen(alive().fen()); },
    turn() { return alive().turn() ? 'w' : 'b'; },
    moves() { return alive().legalMoves().split(' ').filter(Boolean); },
    isCheck() { return alive().isCheck(); },
    push(move) {
      if (typeof move !== 'string' || !this.moves().includes(move) || !alive().push(move)) return false;
      remember(); return true;
    },
    san(move) {
      if (!this.moves().includes(move)) throw new Error('Illegal gated move.');
      const board = alive(), san = board.sanMove(move).replace(/[+#]$/, '');
      if (!board.push(move)) throw new Error('Illegal gated move.');
      try { return san + (board.isCheck() ? board.numberLegalMoves() === 0 ? '#' : '+' : ''); }
      finally { board.pop(); }
    },
    outcome() {
      const board = alive();
      if (board.numberLegalMoves() === 0) return board.isCheck()
        ? { result: board.turn() ? '0-1' : '1-0', reason: 'checkmate' }
        : { result: '1/2-1/2', reason: 'stalemate' };
      if (pieceMap(board.fen()).size === 2 && !pocketLetters(board.fen())) return { result: '1/2-1/2', reason: 'insufficient-material' };
      if ((repetitions.get(positionKey(board)) || 0) >= 3) return { result: '1/2-1/2', reason: 'threefold-repetition' };
      if (board.halfmoveClock() >= 100) return { result: '1/2-1/2', reason: 'fifty-move-rule' };
      return null;
    },
    dispose() { if (raw) raw.delete(); raw = null; },
  };
}

async function createGatedRules({ profile } = {}) {
  if (profile?.deployment?.id !== POLICY.id || profile.deployment.oneGrantPerArmy !== true
    || !/^gating = true$/m.test(profile.config) || !/^seirawanGating = true$/m.test(profile.config)
    || !/^pieceDrops = false$/m.test(profile.config)) throw new Error('Select a compiled Seirawan grant profile.');
  const rules = await require('../../dist/balance-rules.cjs').createMatchRules({ profile });
  const module = await moduleFor(profile);
  return {
    ...rules,
    deployment: POLICY,
    createBoard(fen) { return wrapBoard(checkedGatedBoard(module, profile, fen)); },
    startingFen(whiteArmy = {}, blackArmy = {}) {
      assertSingleGrant(whiteArmy); assertSingleGrant(blackArmy);
      const fen = rules.startingFen(whiteArmy, blackArmy), fields = fen.split(' ');
      const pieces = pieceMap(fen), pocket = pocketLetters(fen);
      for (const [color, rank] of [['w', '1'], ['b', '8']]) {
        for (const file of 'abcdefgh') if (!pieces.has(file + rank)) throw new Error('Gating benchmarks need the original complete back ranks.');
        if ([...pocket].some(type => (type === type.toUpperCase()) === (color === 'w'))) {
          // KQ/kq already encode the original king and rook vacancies; the
          // remaining file letters preserve the five other initial gates.
          const gates = color === 'w' ? 'BCDFG' : 'bcdfg';
          fields[2] = fields[2] === '-' ? gates : fields[2] + gates;
        }
      }
      const board = checkedGatedBoard(module, profile, fields.join(' '));
      try { return canonicalGatedFen(board.fen()); } finally { board.delete(); }
    },
  };
}

module.exports = { POLICY, GRANTS, compileGatedProfile, createGatedRules, assertSingleGrant };
