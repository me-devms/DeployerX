const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

test('publishes the Windows update files with versioned releases', async () => {
  const workflow = await fs.readFile(path.join(__dirname, '..', '..', '.github', 'workflows', 'build-all.yml'), 'utf8');
  const { on, jobs } = require('js-yaml').load(workflow);
  assert.ok(on.push.tags.length && on.workflow_dispatch);
  assert.ok(jobs.windows.steps.some(step => step.run === 'node scripts/check-windows-update.cjs'));
  assert.match(workflow, /-name 'latest\.yml'/);
  assert.match(workflow, /-name '\*\.exe\.blockmap'/);
});
test('keeps the update action usable without crowding topbar controls', async (context) => {
  const outputDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'deployerx-update-header-'));
  context.after(async () => { await fs.rm(outputDirectory, { recursive: true, force: true }); });
  const fixturePath = path.join(__dirname, 'app-update-notification-ui-fixture.js');
  const { stdout } = await execFileAsync(require('electron'), [fixturePath, outputDirectory], {
    windowsHide: true,
    timeout: 30000
  });
  const results = JSON.parse(stdout.trim().split(/\r?\n/).at(-1));

  assert.deepEqual(results.map((result) => result.viewport.width), [1440, 1100, 880]);
  for (const result of results) {
    assert.equal(result.updateVisible, true, `${result.name} update action hidden`);
    assert.equal(result.besideSearch, true, `${result.name} button outside search and bell`);
    assert.equal(result.label, { desktop: 'Update Now', laptop: 'Updating 64%', wrapped: 'Install Now' }[result.name]);
    assert.equal(result.inbox, result.label);
    assert.equal(result.controlsInsideViewport, true, `${result.name} topbar control clipped`);
    assert.equal(result.controlsOverlap, false, `${result.name} topbar controls overlap`);
    assert.equal(result.documentOverflowX, false, `${result.name} horizontal overflow`);
    assert.ok(result.screenshotBytes > 10000, `${result.name} screenshot should contain rendered UI`);
  }
});
