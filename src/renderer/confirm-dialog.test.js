const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const rendererDirectory = __dirname;

test('uses one shared confirmation dialog across renderer actions', async () => {
  const [html, source] = await Promise.all([
    fs.readFile(path.join(rendererDirectory, 'index.html'), 'utf8'),
    fs.readFile(path.join(rendererDirectory, 'renderer.js'), 'utf8')
  ]);

  assert.equal((html.match(/id="confirmModal"/g) || []).length, 1, 'one confirmation dialog instance');
  assert.match(html, /id="confirmModal"[^>]+data-component="confirm-dialog"/, 'shared component marker');
  assert.ok((source.match(/confirmDangerousAction\(/g) || []).length > 20, 'feature confirmations use the shared dialog');
  assert.doesNotMatch(source, /\b(?:window\.)?confirm\s*\(/, 'native browser confirmations are not used');
});

test('keeps the shared prompt layout, cancellation and focus behavior in both themes', async () => {
  const { execFile } = require('node:child_process');
  const { promisify } = require('node:util');
  await promisify(execFile)(require('electron'), [path.join(rendererDirectory, 'action-prompt-ui-fixture.js')], {
    windowsHide: true, timeout: 60000
  });
});
