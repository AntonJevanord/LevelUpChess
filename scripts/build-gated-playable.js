'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ensureResearchOverlay } = require('./balance/research-overlay');

function compileProfiles() {
  const { LIBRARIES } = require('../src/gated-roster-v19');
  const { createDesignRegistry } = require('./balance/design-registry');
  const { compileGatedProfile } = require('./balance/grant-gating');
  const { getDesign } = require('../src/design-catalog');
  const homes = { pawn: 'c2', knight: 'b1', bishop: 'c1', rook: 'a1', queen: 'd1', king: 'e1' };
  return LIBRARIES.map(library => {
    const comparisons = library.designIds.map(id => ({ armyA: { upgrades: { [homes[getDesign(id).family]]: id } }, armyB: { upgrades: {} } }));
    const base = compileGatedProfile(createDesignRegistry({ schemaVersion: 2, comparisons }), library.evaluation);
    if (base.registry.definitions.length > 20) throw new Error('A gated playable library exceeds twenty custom types.');
    return { library, profile: { ...base, roles: { ...base.roles, seirawanGating: true,
      gateHomeFamilies: { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
        ...Object.fromEntries(Object.entries(base.definitionsByLetter).map(([letter, row]) => [letter, row.family])) } },
      presentation: library.presentation, libraryId: library.id } };
  });
}
function buildGatedPlayable(root = path.resolve(__dirname, '..')) {
  const overlay = ensureResearchOverlay({ root, name: 'playable-gated-v19-001',
    entryFile: 'scripts/build-gated-playable.js', definitionFile: 'src/gated-roster-v19.js' });
  const compiled = require(path.join(overlay.directory, 'scripts/build-gated-playable.js')).compileProfiles();
  const written = [];
  for (const { library, profile } of compiled) for (const [file, bytes] of [[library.json, JSON.stringify(profile, null, 2) + '\n'], [library.ini, profile.config]]) {
    const target = path.join(root, file); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, bytes); written.push(file);
  }
  return written;
}
if (require.main === module) console.log(`Wrote ${buildGatedPlayable().length} gated playable profile artifacts.`);
module.exports = { compileProfiles, buildGatedPlayable };
