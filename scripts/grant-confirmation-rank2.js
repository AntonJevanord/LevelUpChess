#!/usr/bin/env node
'use strict';
const command = require('./balance/grant-confirmation-command').createConfirmationStudy(2);
if (require.main === module) command.main().catch(error => { console.error(`Grant confirmation: ${error.message}`); process.exitCode = 1; });
module.exports = command;
