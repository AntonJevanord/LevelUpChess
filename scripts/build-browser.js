'use strict';

// Browser release only. Never rewrite fingerprinted node rules bundles while
// a collector/miner experiment is running.
const fs = require('node:fs'), path = require('node:path');
const { build } = require('esbuild');
const { rulesBuildOptions } = require('./rules-build');
async function buildBrowser(root = path.resolve(__dirname, '..')) {
  await build({ ...rulesBuildOptions(), absWorkingDir: root, entryPoints: ['src/app.js'],
    bundle: true, format: 'iife', outfile: 'dist/app.js', legalComments: 'eof' });
  const template = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
  const css = ['styles.css', 'src/board-appearance.css', 'src/puzzle-menu.css']
    .map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
  const js = fs.readFileSync(path.join(root, 'dist/app.js'), 'utf8');
  fs.writeFileSync(path.join(root, 'index.html'), template
    .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${css}\n</style>`)
    .replace('  <script defer src="dist/app.js"></script>\n', '')
    .replace('</body>', () => `<script>\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>\n</body>`));
}
if (require.main === module) buildBrowser().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { buildBrowser };
