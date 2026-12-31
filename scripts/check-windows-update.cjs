const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { load } = require('js-yaml');

const { version } = require('../package.json');
const dir = path.join(__dirname, '..', 'dist');
const file = 'DeployerX-' + version + '-Setup-x64.exe';
const manifest = load(fs.readFileSync(path.join(dir, 'latest.yml'), 'utf8'));
assert.equal(manifest.version, version, 'latest.yml version must match the package');
assert.equal(manifest.path, file, 'Windows updates must target the setup installer');
const entry = manifest.files.find(item => item.url === file);
assert.ok(entry, 'Installer missing from latest.yml');
const installer = path.join(dir, file);
assert.equal(entry.size, fs.statSync(installer).size);
assert.ok(fs.statSync(installer + '.blockmap').size > 0, 'Missing blockmap');
const hash = createHash('sha512');
const input = fs.createReadStream(installer);
input.on('data', data => hash.update(data));
input.on('end', () => {
  assert.equal(hash.digest('base64'), entry.sha512, 'Installer checksum mismatch');
  assert.equal(entry.sha512, manifest.sha512);
  console.log('Validated Windows update for ' + version);
});
