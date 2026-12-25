const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('every icon named in the pages and scripts exists', () => {
  const known = new Set([...read('assets/icons.js').matchAll(/^\s*"?([a-z][a-z0-9-]*)"?\s*:/gm)].map(m => m[1]));
  const files = ['index.html', 'app.js', ...fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f)];
  const missing = new Set();
  for (const file of files) for (const m of read(file).matchAll(/data-icon="([a-z][a-z0-9-]*)"|\bicon\('([a-z][a-z0-9-]*)'\)/g)) if (!known.has(m[1] || m[2])) missing.add(`${file}: ${m[1] || m[2]}`);
  assert.deepEqual([...missing], []);
});
test('every admin button in the page is reachable from a script', () => {
  const html = read('index.html'), admin = html.slice(html.indexOf('<section id="adminView"'), html.indexOf('<!-- Site Footer -->'));
  const code = ['app.js', ...fs.readdirSync(path.join(root, 'js')).map(f => 'js/' + f)].map(read).join('\n');
  const dead = [...admin.matchAll(/<(?:button|input|select)\b[^>]*\bid="([^"]+)"[^>]*>/g)].filter(m => !m[0].includes('data-admin-tab=')).map(m => m[1]).filter(id => !code.includes(id) && !/^setting/.test(id));
  assert.deepEqual(dead, []);
});
