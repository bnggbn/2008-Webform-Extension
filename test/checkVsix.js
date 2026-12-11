const assert = require('node:assert/strict');
const fs = require('node:fs');
const { packages } = require('../package-lock.json');

// Each line from unzip -Z1 (or Windows tar -tf) is an archive path.
const files = fs.readFileSync(0, 'utf8').split(/\r?\n/).filter(Boolean);
const modules = new Set();
for (const file of files) {
  assert.doesNotMatch(file, /^extension\/(?:test|src|\.vscode-test)\/|\/(?:node\.exe|npm\.cmd)$/);
  if (file.startsWith('extension/node_modules/')) {
    const last = file.lastIndexOf('/node_modules/');
    const name = /^(?:@[^/]+\/)?[^/]+/.exec(file.slice(last + '/node_modules/'.length))[0];
    const key = file.slice('extension/'.length, last + '/node_modules/'.length) + name;
    assert.ok(packages[key] && !packages[key].dev, `Unexpected packaged dependency: ${key}`);
    modules.add(key);
  }
}
for (const file of ['extension/dist/extension.js', 'extension/node_modules/typescript/lib/typescript.js',
  'extension/node_modules/typescript/lib/lib.dom.d.ts']) {
  assert.ok(files.includes(file), file);
}
console.log(`${files.length} archive entries; packaged dependencies: ${[...modules].sort().join(', ')}`);
