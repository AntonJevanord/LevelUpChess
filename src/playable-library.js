'use strict';

// Catalog entries outlive individual playtest libraries. Keep this selection
// explicit so another design revision cannot silently reassign this library.
const REFERENCE_DESIGN_IDS = Object.freeze([
  'pawn.blue@1',
  'pawn.orange@1',
  'pawn.purple@1',
  'pawn.purple@3',
  'pawn.purple@4',
  'pawn.purple@5',
  'pawn.purple@6',
  'knight.blue@1',
  'knight.orange@1',
  'knight.purple@2',
  'bishop.blue@1',
  'bishop.orange@1',
  'bishop.purple@1',
  'rook.blue@1',
  'rook.orange@1',
  'rook.purple@1',
  'rook.purple@2',
  'queen.blue@1',
  'queen.orange@1',
  'queen.purple@1',
]);

// Each frozen group fits the 20 custom-letter limit. Shared IDs keep the same
// behavior; letters are meaningful only inside the selected group's profile.
const PLAYABLE_DESIGN_IDS = Object.freeze([
  'pawn.blue@1', 'pawn.orange@1', 'pawn.orange@2',
  'pawn.purple@7', 'pawn.purple@8', 'pawn.purple@9', 'pawn.purple@5',
  'knight.blue@1', 'knight.orange@1', 'knight.purple@2', 'knight.purple@3',
  'bishop.blue@1', 'bishop.purple@3', 'bishop.purple@4',
  'rook.purple@2', 'rook.purple@4',
  'queen.blue@1', 'queen.orange@1', 'queen.purple@1', 'queen.purple@4',
]);
// Paired alternatives coexist in one profile, so either side can try a revision
// without switching libraries or changing the other side's selected design.
const ALTERNATIVE_DESIGN_IDS = Object.freeze([
  'pawn.blue@1', 'pawn.orange@1', 'pawn.orange@2',
  'pawn.purple@7', 'pawn.purple@8', 'pawn.purple@9', 'pawn.purple@10', 'pawn.purple@5',
  'knight.purple@2', 'knight.purple@3',
  'bishop.purple@3', 'bishop.purple@4', 'bishop.purple@5', 'bishop.purple@6',
  'rook.purple@2', 'rook.purple@4', 'rook.purple@5',
  'queen.purple@1', 'queen.purple@4', 'queen.purple@5',
]);
const OFFICIAL_REFERENCE_DESIGN_IDS = Object.freeze([
  'rook.purple@10', 'knight.purple@3', 'bishop.purple@13', 'queen.purple@1',
]);
const RESERVE_DESIGN_IDS = Object.freeze([
  'king.reserve-pawn@1', 'king.reserve-bishop@1', 'king.reserve-rook@1',
  'king.reserve-king@1', 'king.reserve-knight@1', 'king.reserve-queen@1',
  'king.reserve-okapi@1', 'king.reserve-princess@1', 'king.reserve-true-queen@1',
]);
const V16_CANDIDATES = Object.freeze({
  pawns: Object.freeze(['pawn.blue@2', 'pawn.orange@3', 'pawn.purple@11', 'pawn.blue@3', 'pawn.orange@4', 'pawn.purple@12']),
  knights: Object.freeze(['knight.blue@2', 'knight.orange@3', 'knight.purple@4', 'knight.blue@3', 'knight.orange@4', 'knight.purple@5', 'knight.purple@6']),
  bishops: Object.freeze(['bishop.blue@2', 'bishop.orange@2', 'bishop.purple@14', 'bishop.blue@3', 'bishop.orange@3', 'bishop.purple@15', 'bishop.purple@16']),
  rooks: Object.freeze(['rook.blue@2', 'rook.orange@2', 'rook.purple@12', 'rook.blue@3', 'rook.orange@3', 'rook.purple@13']),
  queens: Object.freeze(['queen.blue@2', 'queen.orange@2', 'queen.purple@6', 'queen.purple@7', 'queen.purple@8']),
});
const CURRENT_PLAYABLE_GENERATION = 19;
const V17_RESERVE_DESIGN_IDS = Object.freeze([
  'king.reserve-pawn@6', ...RESERVE_DESIGN_IDS.slice(1),
]);
const V17_CANDIDATES = Object.freeze({
  ...V16_CANDIDATES,
  pawns: Object.freeze([
    'pawn.blue@5', 'pawn.blue@7', 'pawn.blue@2', 'pawn.blue@3',
    'pawn.orange@3', 'pawn.purple@11', 'pawn.purple@12',
  ]),
});
// Repricing creates a new playable profile. The first version-17 workshop
// remains available for its saved games and archived experiment definitions.
const V17_REVISED_PAWN_CANDIDATES = Object.freeze([
  'pawn.blue@5', 'pawn.blue@7',
  'pawn.orange@3', 'pawn.bishop-step-current@1',
  'pawn.purple@11', 'pawn.purple@12',
]);
const V17_SELECTED_PAWN_CANDIDATES = Object.freeze([
  'pawn.blue@5', 'pawn.blue@7',
  'pawn.orange@3', 'pawn.rank-current@1',
  'pawn.purple@11', 'pawn.purple@12',
]);
const V17_ROSTER_CANDIDATES = Object.freeze({
  pawns: Object.freeze(['pawn.blue@5', 'pawn.blue@7', 'pawn.orange@3', 'pawn.rank-current@1', 'pawn.purple@13', 'pawn.queen-sideways@1']),
  knights: Object.freeze(['knight.purple@4']),
  bishops: Object.freeze(['bishop.purple@18', 'bishop.vertical-blocked@1']),
  rooks: Object.freeze(['rook.purple@12']),
  queens: Object.freeze(['queen.xray-rook@1']),
});
const V17_ROSTER_RESERVE_DESIGN_IDS = Object.freeze([
  'king.reserve-pawn@6', 'king.reserve-bishop@1',
  'king.grant-king-level3@1', 'king.grant-orthogonal-three-level3@1', 'king.grant-knight-level3@1',
]);
const V17_CONFIRMED_CANDIDATES = Object.freeze({
  pawns: Object.freeze(['pawn.blue@5', 'pawn.blue@7', 'pawn.orange@3', 'pawn.rank-current@1', 'pawn.purple@13', 'pawn.queen-sideways@1']),
  knights: Object.freeze(['knight.purple@4']),
  bishops: Object.freeze(['bishop.vertical-blocked@1']),
  rooks: Object.freeze(['rook.purple@12']),
  queens: Object.freeze(['queen.purple@7']),
});
const V17_CONFIRMED_RESERVE_DESIGN_IDS = Object.freeze([
  'king.reserve-pawn@6', 'king.reserve-bishop@1',
  'king.reserve-rook@1', 'king.grant-wd-level3@1', 'king.reserve-king@1',
]);
const V18_CANDIDATES = Object.freeze({
  ...V17_CONFIRMED_CANDIDATES,
  pawns: Object.freeze(['pawn.blue@5', 'pawn.blue@7', 'pawn.knight-tall-quiet@1', 'pawn.rank-current@1', 'pawn.purple@13', 'pawn.queen-sideways@1']),
  rooks: Object.freeze(['rook.cataphract-no-tall-back@1']),
});
const V18_RESERVE_DESIGN_IDS = V17_CONFIRMED_RESERVE_DESIGN_IDS;
const closeoutLibrary = (group, candidates = []) => Object.freeze({
  id: `v16-${group}`,
  name: group === 'references' ? 'King workshop' : `${group[0].toUpperCase() + group.slice(1, -1)} workshop`,
  generation: 16,
  ...(group === 'references' ? { focusFamily: 'king' } : {}),
  designIds: Object.freeze([...OFFICIAL_REFERENCE_DESIGN_IDS, ...candidates, ...RESERVE_DESIGN_IDS]),
  json: `src/playable-v16-${group}-profile.json`,
  ini: `variants/levelup-playable-v16-${group}.ini`,
});
const currentLibrary = (group, candidates = []) => Object.freeze({
  id: `v17-${group}`,
  name: group === 'references' ? 'King workshop' : group === 'pawns' ? 'Pawn workshop (initial)' : `${group[0].toUpperCase() + group.slice(1, -1)} workshop`,
  generation: 17,
  ...(group === 'pawns' ? { superseded: true } : {}),
  ...(group === 'references' ? { focusFamily: 'king' } : {}),
  designIds: Object.freeze([...OFFICIAL_REFERENCE_DESIGN_IDS, ...candidates, ...V17_RESERVE_DESIGN_IDS]),
  json: `src/playable-v17-${group}-profile.json`,
  ini: `variants/levelup-playable-v17-${group}.ini`,
});
const revisedPawnLibrary = Object.freeze({
  id: 'v17-pawns-revised', name: 'Pawn workshop (bishop trial)',
  generation: 17, edition: 2,
  superseded: true,
  designIds: Object.freeze([...OFFICIAL_REFERENCE_DESIGN_IDS, ...V17_REVISED_PAWN_CANDIDATES, ...V17_RESERVE_DESIGN_IDS]),
  json: 'src/playable-v17-pawns-revised-profile.json',
  ini: 'variants/levelup-playable-v17-pawns-revised.ini',
});
const selectedPawnLibrary = Object.freeze({
  id: 'v17-pawns-selected', name: 'Pawn workshop',
  generation: 17, edition: 3,
  designIds: Object.freeze([...OFFICIAL_REFERENCE_DESIGN_IDS, ...V17_SELECTED_PAWN_CANDIDATES, ...V17_RESERVE_DESIGN_IDS]),
  json: 'src/playable-v17-pawns-selected-profile.json',
  ini: 'variants/levelup-playable-v17-pawns-selected.ini',
});
const rosterLibrary = Object.freeze({
  id: 'v17-roster-trials', name: 'Roster and trials (archive)',
  generation: 17, edition: 4,
  superseded: true,
  designIds: Object.freeze([...OFFICIAL_REFERENCE_DESIGN_IDS, ...Object.values(V17_ROSTER_CANDIDATES).flat(), ...V17_ROSTER_RESERVE_DESIGN_IDS]),
  json: 'src/playable-v17-roster-trials-profile.json',
  ini: 'variants/levelup-playable-v17-roster-trials.ini',
});
const confirmedLibrary = Object.freeze({
  id: 'v17-roster-confirmed', name: 'Roster and king trials',
  generation: 17, edition: 5,
  designIds: Object.freeze([...OFFICIAL_REFERENCE_DESIGN_IDS, ...Object.values(V17_CONFIRMED_CANDIDATES).flat(), ...V17_CONFIRMED_RESERVE_DESIGN_IDS]),
  json: 'src/playable-v17-roster-confirmed-profile.json',
  ini: 'variants/levelup-playable-v17-roster-confirmed.ini',
});
// The accepted roster spans more than twenty custom types. Tier libraries
// keep every selected body playable without changing any historical mapping.
const V19_TIERS = require('./designs-v19-selected').TIERS;
const V19_LIBRARIES = Object.freeze(V19_TIERS.map(tier => Object.freeze({
  id: `v19-level${tier.level}`,
  name: `Level ${tier.level} roster`,
  generation: CURRENT_PLAYABLE_GENERATION,
  edition: tier.level,
  superseded: true,
  designIds: Object.freeze(tier.bodies.map(body => body.id)),
  evaluation: Object.freeze({ pieceValues: Object.freeze(Object.fromEntries(tier.bodies.map(body =>
    [body.id, Object.freeze({ ...body.prior })]))) }),
  json: `src/playable-v19-level${tier.level}-profile.json`,
  ini: `variants/levelup-playable-v19-level${tier.level}.ini`,
})));
const V19_REVISED_LIBRARIES = Object.freeze(require('./designs-v19-revised').TIERS
  .filter(tier => tier.level > 1).map(tier => Object.freeze({
    id: `v19-level${tier.level}-revised`, name: `Level ${tier.level} roster · revised`,
    generation: CURRENT_PLAYABLE_GENERATION, edition: tier.level + 2,
    rosterRevision: 'v19-002',
    superseded: true,
    designIds: Object.freeze(tier.bodies.map(body => body.id)),
    evaluation: Object.freeze({ pieceValues: Object.freeze(Object.fromEntries(tier.bodies.map(body =>
      [body.id, Object.freeze({ ...body.prior })]))) }),
    json: `src/playable-v19-level${tier.level}-revised-profile.json`,
    ini: `variants/levelup-playable-v19-level${tier.level}-revised.ini`,
  })));
const V19_CURRENT_LIBRARIES = Object.freeze(require('./designs-v19-current').TIERS
  .filter(tier => tier.level < 3).map(tier => Object.freeze({
    id: `v19-level${tier.level}-current`, name: `Level ${tier.level} roster · current`,
    generation: CURRENT_PLAYABLE_GENERATION, edition: tier.level + 5,
    rosterRevision: 'v19-003',
    designIds: Object.freeze(tier.bodies.map(body => body.id)),
    evaluation: Object.freeze({ pieceValues: Object.freeze(Object.fromEntries(tier.bodies.map(body =>
      [body.id, Object.freeze({ ...body.prior })]))) }),
    json: `src/playable-v19-level${tier.level}-current-profile.json`,
    ini: `variants/levelup-playable-v19-level${tier.level}-current.ini`,
  })));
const V19_PANEL_READY_LIBRARIES = Object.freeze(require('./designs-v19-panel-ready').TIERS
  .filter(tier => tier.level === 3).map(tier => Object.freeze({
    id: `v19-level${tier.level}-current`, name: `Level ${tier.level} roster · current`,
    generation: CURRENT_PLAYABLE_GENERATION, edition: 8,
    rosterRevision: 'v19-004',
    designIds: Object.freeze(tier.bodies.map(body => body.id)),
    evaluation: Object.freeze({ pieceValues: Object.freeze(Object.fromEntries(tier.bodies.map(body =>
      [body.id, Object.freeze({ ...body.prior })]))) }),
    json: `src/playable-v19-level${tier.level}-current-profile.json`,
    ini: `variants/levelup-playable-v19-level${tier.level}-current.ini`,
  })));
const V19_EXPANDED_LIBRARIES = Object.freeze(require('./designs-v19-expanded').TIERS
  .map(tier => Object.freeze({
    id: `v19-level${tier.level}-expanded`, name: `Level ${tier.level} roster · expanded`,
    generation: CURRENT_PLAYABLE_GENERATION, edition: tier.level + 8,
    rosterRevision: 'v19-005',
    designIds: Object.freeze(tier.bodies.map(body => body.id)),
    evaluation: Object.freeze({ pieceValues: Object.freeze(Object.fromEntries(tier.bodies.map(body =>
      [body.id, Object.freeze({ ...body.prior })]))) }),
    json: `src/playable-v19-level${tier.level}-expanded-profile.json`,
    ini: `variants/levelup-playable-v19-level${tier.level}-expanded.ini`,
  })));
const PLAYABLE_LIBRARIES = Object.freeze([
  Object.freeze({ id: 'workshop', name: 'Rebalance workshop', designIds: PLAYABLE_DESIGN_IDS,
    json: 'src/playable-profile.json', ini: 'variants/levelup-playable.ini' }),
  Object.freeze({ id: 'reference', name: 'First prototypes (archive)', designIds: REFERENCE_DESIGN_IDS,
    json: 'src/playable-reference-profile.json', ini: 'variants/levelup-playable-reference.ini' }),
  Object.freeze({ id: 'alternatives', name: 'Design alternatives', designIds: ALTERNATIVE_DESIGN_IDS,
    json: 'src/playable-alternatives-profile.json', ini: 'variants/levelup-playable-alternatives.ini' }),
  closeoutLibrary('references'),
  ...Object.entries(V16_CANDIDATES).map(([group, candidates]) => closeoutLibrary(group, candidates)),
  currentLibrary('references'),
  ...Object.entries(V17_CANDIDATES).map(([group, candidates]) => currentLibrary(group, candidates)),
  revisedPawnLibrary,
  selectedPawnLibrary,
  rosterLibrary,
  confirmedLibrary,
  Object.freeze({
    id: 'v18-roster-confirmed', name: 'Roster and king trials',
    generation: 18,
    designIds: Object.freeze([...OFFICIAL_REFERENCE_DESIGN_IDS, ...Object.values(V18_CANDIDATES).flat(), ...V18_RESERVE_DESIGN_IDS]),
    // Match the selected bodies' controlled confirmation priors. Existing
    // libraries keep their original automatic evaluation and profile identity.
    evaluation: Object.freeze({ pieceValues: Object.freeze({
      'pawn.knight-tall-quiet@1': Object.freeze({ mg: 536, eg: 592 }),
      'rook.cataphract-no-tall-back@1': Object.freeze({ mg: 2240, eg: 2413 }),
    }) }),
    json: 'src/playable-v18-roster-confirmed-profile.json',
    ini: 'variants/levelup-playable-v18-roster-confirmed.ini',
  }),
  ...V19_LIBRARIES,
  ...V19_REVISED_LIBRARIES,
  ...V19_CURRENT_LIBRARIES,
  ...V19_PANEL_READY_LIBRARIES,
  ...V19_EXPANDED_LIBRARIES,
  ...require('./gated-roster-v19').LIBRARIES,
]);

module.exports = { PLAYABLE_DESIGN_IDS, REFERENCE_DESIGN_IDS, ALTERNATIVE_DESIGN_IDS, OFFICIAL_REFERENCE_DESIGN_IDS, RESERVE_DESIGN_IDS, V16_CANDIDATES, V17_CANDIDATES, V17_REVISED_PAWN_CANDIDATES, V17_SELECTED_PAWN_CANDIDATES, V17_ROSTER_CANDIDATES, V17_ROSTER_RESERVE_DESIGN_IDS, V17_CONFIRMED_CANDIDATES, V17_CONFIRMED_RESERVE_DESIGN_IDS, V17_RESERVE_DESIGN_IDS, V18_CANDIDATES, V18_RESERVE_DESIGN_IDS, V19_LIBRARIES, V19_REVISED_LIBRARIES, V19_CURRENT_LIBRARIES, V19_PANEL_READY_LIBRARIES, V19_EXPANDED_LIBRARIES, CURRENT_PLAYABLE_GENERATION, PLAYABLE_LIBRARIES };
