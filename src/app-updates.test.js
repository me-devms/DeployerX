const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { NsisUpdater } = require('electron-updater');
const { createAppUpdates } = require('./app-updates');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deployerx-update-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const pendingFile = path.join(root, 'pending.json');
  const appUpdateConfigPath = path.join(root, 'app-update.yml');
  fs.writeFileSync(appUpdateConfigPath, 'updaterCacheDirName: updates\n');
  const bytes = Buffer.from('Inert updater test data');
  const sha512 = createHash('sha512').update(bytes).digest('base64');
  const feed = { version: '1.0.10', checks: 0, manifests: 0, downloads: 0, quitHandlers: 0 };
  function start(version = '1.0.9') {
    // Exercise the real updater and disk cache with only the transport replaced.
    const updater = new NsisUpdater(null, {
      version, appUpdateConfigPath, isPackaged: true, userDataPath: root, baseCachePath: root,
      whenReady: async () => {}, onQuit: () => { feed.quitHandlers++; }
    });
    updater.logger = null;
    updater.disableDifferentialDownload = true;
    updater.httpExecutor = {
      async request() {
        feed.manifests++;
        if (feed.manifestError) throw feed.manifestError;
        return JSON.stringify({ version: feed.version, files: [{ url: 'test-setup.exe', size: bytes.length, sha512 }] });
      },
      async download(url, file, options) {
        feed.downloads++;
        assert.equal(options.sha512, sha512);
        options.onProgress({ percent: 43.8 });
        if (feed.failDownload) throw new Error('Connection interrupted');
        options.onProgress({ percent: 100 });
        fs.writeFileSync(file, bytes);
      }
    };
    updater.setFeedURL({ provider: 'generic', url: 'https://example.invalid/' });
    const events = [];
    const actions = createAppUpdates({
      updater, version, releasesUrl: 'https://example.invalid/releases', pendingFile,
      fetchRelease: async () => {
        feed.checks++;
        if (feed.offline) throw new Error('Offline');
        return { ok: true, json: async () => ({ tag_name: 'v' + feed.version }) };
      },
      publish: state => events.push(state)
    });
    return { ...actions, updater, events, state: () => events.at(-1) };
  }
  return { feed, start, pendingFile };
}

test('check once, wait for Update Now, then verify the download before offering installation', async t => {
  const { feed, start } = fixture(t);
  const app = start();
  assert.equal(app.updater.autoDownload, false);
  assert.equal(app.updater.autoInstallOnAppQuit, false);
  await Promise.all([app.check(), app.check(true)]);
  assert.equal(feed.checks, 1);
  assert.equal(app.state().status, 'available');
  assert.equal(feed.downloads, 0);
  await Promise.all([app.download(), app.download(), app.check(true)]);
  assert.equal(feed.downloads, 1);
  assert.deepEqual(app.events.filter(e => e.status === 'downloading').map(e => e.downloadPercent), [0, 43, 100]);
  assert.equal(app.state().status, 'downloaded');
  assert.equal(app.state().downloadPercent, 100);
  await app.check();
  await app.check(true);
  assert.equal(feed.checks, 1);
  assert.equal(app.state().status, 'downloaded');
  assert.equal(feed.quitHandlers, 0);
});

test('keep the pending update through outages and notice newer releases before download', async t => {
  const { feed, start } = fixture(t);
  const app = start();
  await app.check();
  await app.check();
  assert.equal(feed.manifests, 1);
  feed.offline = true;
  await app.check();
  assert.equal(app.state().status, 'available');
  assert.equal(app.state().error, '');
  feed.offline = false;
  feed.version = '1.0.11';
  await app.check();
  assert.equal(app.state().availableVersion, feed.version);
  assert.equal(feed.manifests, 2);
  assert.equal(feed.downloads, 0);
});

test('Later survives restart and offline checks, reuses the cache and clears on upgrade', async t => {
  const { feed, start, pendingFile } = fixture(t);
  const app = start();
  await app.check();
  await app.download();
  const reopened = start();
  assert.equal(reopened.state().availableVersion, feed.version);
  feed.offline = true;
  await reopened.check();
  assert.equal(reopened.state().status, 'available');
  feed.offline = false;
  await reopened.check();
  assert.equal(reopened.state().status, 'downloaded');
  assert.equal(reopened.state().restoring, true);
  assert.equal(feed.downloads, 1);
  assert.equal(feed.quitHandlers, 0);
  const installed = start(feed.version);
  await installed.check();
  assert.equal(installed.state().status, 'up-to-date');
  assert.equal(fs.existsSync(pendingFile), false);
});

test('failed downloads keep the release actionable and require an explicit retry', async t => {
  const { feed, start } = fixture(t);
  const app = start();
  await app.check();
  feed.failDownload = true;
  await app.download();
  assert.match(app.state().error, /retry/);
  assert.equal(app.state().status, 'available');
  await app.check();
  assert.equal(feed.downloads, 1);
  feed.failDownload = false;
  await app.download();
  assert.equal(app.state().status, 'downloaded');
});

test('ignore older and preview tags, then recover when a missing manifest is published', async t => {
  const { feed, start } = fixture(t);
  const app = start();
  for (feed.version of ['1.0.8', '1.0.9', '1.0.10-beta.1']) {
    await app.check();
    assert.equal(app.state().status, 'up-to-date');
  }
  assert.equal(feed.manifests, 0);
  feed.version = '1.0.10';
  feed.manifestError = new Error('Cannot find latest.yml');
  await app.check();
  assert.equal(app.state().status, 'manual-update');
  feed.manifestError = null;
  await app.check();
  assert.equal(app.state().status, 'available');
  assert.equal(feed.downloads, 0);
});
