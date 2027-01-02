const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

test('opens and resumes a favorite SSH host, then connects a file-only host through the FTP picker', async () => {
  const fixture = path.join(__dirname, 'electron-selection-fixture.js');
  const { stdout } = await execFileAsync(require('electron'), [fixture], { windowsHide: true, timeout: 30000 });
  const result = JSON.parse(stdout.trim().split(/\r?\n/).at(-1));

  assert.deepEqual(result.favorites, ['api']);
  assert.equal(result.selectedBeforeConnect, 'api');
  assert.equal(result.status, 'connecting-ssh');
  assert.equal(result.openedServer, 'api');
  assert.equal(result.groupAfterConnect, 'Production');
  assert.equal(result.stillFavorite, 'true');
  assert.equal(result.resumedTab, 'ssh');
  assert.equal(result.shellHidden, true);
  assert.equal(result.fileTab, 'ftp');
  assert.deepEqual(result.terminals, ['api']);
  assert.deepEqual(result.monitors, ['api']);
});
