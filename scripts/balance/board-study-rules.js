'use strict';

// The frozen ordinary balance adapter owns validation, placement and outcomes.
// Its public board API predates inspection, so add a check query from the same
// captured ffish/config rather than changing the historical rules bundle.
const fs = require('node:fs');
const path = require('node:path');
const modules = new Map();
async function checkModule(profile) {
  const key = JSON.stringify(profile);
  let pending = modules.get(key);
  if (!pending) {
    pending = (async () => {
      const file = require.resolve('ffish-es6');
      const { default: Module } = await import('data:text/javascript;base64,' + fs.readFileSync(file).toString('base64'));
      const raw = await Module({ wasmBinary: fs.readFileSync(path.join(path.dirname(file), 'ffish.wasm')) });
      raw.loadVariantConfig(profile.config);
      if (!raw.variants().split(' ').includes(profile.variant)) throw new Error('The ordinary study inspection rules did not load.');
      return raw;
    })();
    modules.set(key, pending);
    while (modules.size > 2) modules.delete(modules.keys().next().value);
    pending.catch(() => { if (modules.get(key) === pending) modules.delete(key); });
  }
  return pending;
}

async function createBoardStudyRules({ profile } = {}) {
  if (!profile || profile.roles?.reserveTypes?.length) throw new Error('Select an ordinary board-only study profile.');
  const rules = await require('../../dist/balance-rules.cjs').createMatchRules({ profile });
  const raw = await checkModule(profile);
  return { ...rules,
    createBoard(fen) {
      const board = rules.createBoard(fen);
      return { ...board,
        isCheck() {
          const probe = new raw.Board(profile.variant, board.fen(), false);
          try { return probe.isCheck(); } finally { probe.delete(); }
        },
      };
    },
  };
}
module.exports = { createBoardStudyRules };
