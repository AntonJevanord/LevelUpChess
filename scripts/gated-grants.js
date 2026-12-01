#!/usr/bin/env node
'use strict';

// Pilot declarations and reports remain unchanged. Owned resumes load their
// original saved entry and runtime, including snapshots predating this wrapper.
const command = require('./balance/gated-study-runner').createGatedStudy();
if (require.main === module) command.main().catch(error => { console.error(`Seirawan grant pilot: ${error.message}`); process.exitCode = 1; });
module.exports = command;
