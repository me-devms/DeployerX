const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const websiteRoot = __dirname;
const projectRoot = path.dirname(websiteRoot);
const packageDocument = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const currentVersion = packageDocument.version;
const currentTag = `v${currentVersion}`;
const html = fs.readFileSync(path.join(websiteRoot, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(websiteRoot, 'js', 'main.js'), 'utf8');

test('website release fallback matches the application version', () => {
  assert.match(html, new RegExp(`data-latest-version>${currentTag.replaceAll('.', '\\.')}<`));
  assert.match(html, new RegExp(`releases/tag/${currentTag.replaceAll('.', '\\.')}`));
  assert.match(script, new RegExp(`tag: '${currentTag.replaceAll('.', '\\.')}'`));
  assert.match(script, new RegExp(`releases/download/${currentTag.replaceAll('.', '\\.')}/DeployerX-${currentVersion.replaceAll('.', '\\.')}`));
});

test('website assets are cache-busted with the current version', () => {
  for (const asset of ['css/tokens.css', 'css/base.css', 'css/components.css', 'css/responsive.css', 'js/main.js']) {
    assert.match(html, new RegExp(`${asset.replaceAll('.', '\\.')}\\?v=${currentVersion.replaceAll('.', '\\.')}`));
  }
});

test('website keeps theme, menu, and complete release notes controls available', () => {
  assert.match(html, /class="icon-button theme-toggle"/);
  assert.match(html, /id="menu-overlay"/);
  assert.match(html, /id="release-notes-dialog"/);
  assert.match(script, /Showing the bundled release notes fallback/);
});

test('offers one default download per platform, with an Intel Mac alternative selected by the browser', () => {
  const links = [...html.matchAll(/href="([^"]+)" data-release-asset="([^"]+)"/g)];
  const prefix = `https://github.com/me-devms/DeployerX/releases/download/${currentTag}/DeployerX-${currentVersion}-`;
  assert.deepEqual(links.map(([, url, key]) => [key, url]), [
    ['windows', prefix + 'Setup-x64.exe'],
    ['mac', prefix + 'arm64.dmg'],
    ['linux', prefix + 'x86_64.AppImage']
  ]);
  assert.match(script, /suffix: 'x64\.dmg'/);
  assert.doesNotMatch(html + script, /Portable-x64|\.deb\b|\.rpm\b/);
});

test('includes both screenshot themes and the published release notes fallback', () => {
  for (const view of ['hosts', 'terminal']) {
    assert.ok(html.includes(`data-app-shot="${view}"`));
    for (const theme of ['dark', 'light']) {
      const image = fs.readFileSync(path.join(websiteRoot, 'assets', `${view}-${theme}.png`));
      assert.equal(image.readUInt32BE(16), 1280);
      assert.equal(image.readUInt32BE(20), 770);
    }
  }
  const notes = fs.readFileSync(path.join(projectRoot, 'docs', 'releases', currentTag + '.md'), 'utf8');
  assert.ok(script.includes(JSON.stringify(notes.replaceAll('\r\n', '\n').trim())));
});
