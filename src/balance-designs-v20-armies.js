'use strict';

// Research-only extension. The owned runtime registers just the six selected
// grants; older public drop grants and every historical identity stay intact.
const selection = require('../experiments/designs/v20-army-selection-001.json');
const NEW_DEFINITIONS = Object.freeze(selection.grants.map(row => Object.freeze(row.definition)));
module.exports = { NEW_DEFINITIONS };
