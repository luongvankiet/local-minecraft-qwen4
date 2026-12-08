'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SCRIPT_TAG = /<script src="(src\/[^"]+)"><\/script>/g;
const STYLE_TAG = /<link rel="stylesheet" href="(src\/[^"]+)">/g;

function build(rootDir) {
  const indexPath = path.join(rootDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error('missing files: index.html');
  }
  const html = fs.readFileSync(indexPath, 'utf8');

  const refs = [];
  for (const m of html.matchAll(SCRIPT_TAG)) refs.push(m[1]);
  for (const m of html.matchAll(STYLE_TAG)) refs.push(m[1]);

  const missing = refs.filter((ref) => !fs.existsSync(path.join(rootDir, ref)));
  if (missing.length > 0) {
    throw new Error('missing files: ' + missing.join(', '));
  }

  const out = html
    .replace(SCRIPT_TAG, (m, src) => '<script>\n' + fs.readFileSync(path.join(rootDir, src), 'utf8') + '\n</script>')
    .replace(STYLE_TAG, (m, src) => '<style>\n' + fs.readFileSync(path.join(rootDir, src), 'utf8') + '\n</style>');

  const distDir = path.join(rootDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, 'loamlands.html'), out);
  return out;
}

if (require.main === module) {
  try {
    build(path.join(__dirname, '..'));
    console.log('wrote dist/loamlands.html');
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

module.exports = { build };