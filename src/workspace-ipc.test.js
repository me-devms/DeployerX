const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const source = require('node:fs').readFileSync(path.join(__dirname, 'main.js'), 'utf8');

// Exercise the actual main-process handlers without booting Electron or opening a connection.
function harness(overrides = {}) {
  const handlers = {};
  const activeFtpSessions = new Map();
  const activeFileTransfers = new Map();
  const context = vm.createContext({
    activeFtpSessions,
    activeFileTransfers,
    fs,
    path,
    crypto,
    ipcMain: {
      handle: (name, action) => {
        handlers[name] = action;
      }
    },
    ...overrides
  });
  for (const fn of [
    'publicSession',
    'ftpSessionOrThrow',
    'openSftpChannel',
    'isSftpSubsystemUnavailableError',
    'runFileTransfer',
    'disconnectFtp',
    'sftpFastPut',
    'sftpFastGet',
    'uploadFtpFile',
    'uploadLocalPath',
    'saveDownload',
    'downloadRemotePath',
    'downloadFtpEntryToDirectory',
    'remoteBaseName',
    'normalizeLocalPath',
    'normalizeRemotePath',
    'joinRemotePath'
  ]) {
    const body = source.match(new RegExp('^(?:async )?function ' + fn + '\\([^]*?^}', 'm'));
    assert.ok(body, fn);
    vm.runInContext(body[0], context);
  }
  for (const key of ['auth:updateProfile', 'ftp:upload', 'ftp:download-to-directory', 'ftp:cancel-transfer']) {
    const start = source.indexOf("ipcMain.handle('" + key + "'");
    assert.ok(start >= 0);
    vm.runInContext(source.slice(start, source.indexOf('\nipcMain.handle(', start + 1)), context);
  }
  const events = [];
  const sender = { isDestroyed: () => false, send: (name, info) => events.push({ name, ...info }) };
  return {
    sessions: activeFtpSessions,
    jobs: activeFileTransfers,
    events,
    call: (name, payload, from = sender) => handlers[name]({ sender: from }, payload)
  };
}

async function tempDirectory(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'deployerx-jobs-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('SFTP sends progress for the correct upload and closes only its own channel', async (t) => {
  const localPath = path.join(await tempDirectory(t), 'document.txt');
  await fs.writeFile(localPath, 'hello');
  const { call, sessions, jobs, events } = harness();
  let closed = 0;
  const channel = {
    fastPut(local, remote, options, cb) {
      assert.equal(local, localPath);
      assert.equal(remote, '/docs/document.txt');
      options.step(5, 5, 5);
      cb();
    },
    end() {
      closed++;
    }
  };
  sessions.set('target', { connection: { sftp: (cb) => cb(null, channel) }, sftp: {} });
  const result = await call('ftp:upload', {
    sessionId: 'target',
    transferId: 'a',
    localPath,
    remoteDirectory: '/docs'
  });
  assert.equal(closed, 1);
  assert.equal(jobs.size, 0);
  assert.equal(sessions.size, 1);
  assert.equal(result.bytes, 5);
  assert.deepEqual(events, [{ name: 'ftp:progress', transferId: 'a', bytes: 5, total: 5 }]);
});

test('canceled SFTP downloads preserve the destination and ignore other windows', async (t) => {
  const localDirectory = await tempDirectory(t);
  const destination = path.join(localDirectory, 'keep.txt');
  await fs.writeFile(destination, 'keep');
  const { call, sessions, jobs } = harness();
  const { promise, resolve } = Promise.withResolvers();
  let finish;
  const channel = {
    fastGet(remote, target, options, cb) {
      finish = cb;
      fs.writeFile(target, 'partial').then(resolve, cb);
    },
    end() {
      finish(new Error('aborted'));
    }
  };
  sessions.set('host', { connection: { sftp: (cb) => cb(null, channel) }, sftp: {} });
  const payload = { sessionId: 'host', transferId: 'one', localDirectory, entry: { path: '/tmp/keep.txt' } };
  const download = call('ftp:download-to-directory', payload);
  await promise;
  assert.equal(call('ftp:cancel-transfer', 'one', {}), false);
  await assert.rejects(call('ftp:download-to-directory', payload), /already started/);
  assert.equal(call('ftp:cancel-transfer', 'one'), true);
  const result = await download;
  assert.ok(result.canceled && !result.disconnected);
  assert.equal(jobs.size, 0);
  assert.deepEqual(await fs.readdir(localDirectory), ['keep.txt']);
  assert.equal(await fs.readFile(destination, 'utf8'), 'keep');
  channel.fastGet = (remote, target, options, cb) => {
    fs.writeFile(target, 'replaced').then(() => cb(), cb);
  };
  channel.end = () => {};
  await call('ftp:download-to-directory', payload);
  assert.equal(await fs.readFile(destination, 'utf8'), 'replaced');
});

test('FTP abort releases the session and reports that a reconnect is needed', async (t) => {
  const localDirectory = await tempDirectory(t);
  const { call, sessions } = harness();
  let rejectPending;
  sessions.set('archive', {
    ftp: {
      trackProgress() {},
      downloadTo: () =>
        new Promise((resolve, reject) => {
          rejectPending = reject;
        }),
      close: () => rejectPending(new Error('closed'))
    }
  });
  const payload = { sessionId: 'archive', transferId: 'job', localDirectory, entry: { path: '/test' } };
  const pending = call('ftp:download-to-directory', payload);
  assert.equal(call('ftp:cancel-transfer', 'job'), true);
  const result = await pending;
  assert.ok(result.canceled && result.disconnected);
  assert.equal(sessions.size, 0);
});

test('a one-channel server can transfer without closing the browsing channel', async (t) => {
  const { sessions, call } = harness();
  const localPath = path.join(await tempDirectory(t), 'one');
  await fs.writeFile(localPath, 'one');
  const connection = { sftp: (cb) => cb(new Error('Channel open failure: Open failed')) };
  const sftp = { end: () => assert.fail('closed primary channel'), fastPut: (src, dest, options, done) => done() };
  sessions.set('host', { connection, sftp });
  const result = await call('ftp:upload', { sessionId: 'host', transferId: 'one', localPath, remoteDirectory: '/dir' });
  assert.equal(result.remotePath, '/dir/one');
});

test('profile changes only touch the signed-in account and never expose tokens', async () => {
  const auth = { uid: 'test', idToken: 'token', email: 'user@example.test', displayName: 'Old' };
  const writes = [];
  const { call } = harness({
    requireAuthSession: async () => auth,
    firebaseAuthRequest: async (action, body) => {
      assert.equal(action, 'accounts:update');
      assert.equal(body.idToken, auth.idToken);
      assert.equal(body.displayName, 'First Last');
      return { displayName: body.displayName };
    },
    readSettings: async () => ({ mode: 'cloud', auth }),
    writeSettings: async (settings) => writes.push(settings),
    patchDoc: async (segments, patch, options) => {
      writes.push({ id: segments.join('/'), fields: options.updateMask.join(','), name: patch.displayName });
    },
    nowIso: () => new Date().toISOString()
  });
  const update = (payload) => call('auth:updateProfile', payload);
  await assert.rejects(update({ firstName: ' ', uid: 'test' }), /valid name/);
  await assert.rejects(update({ firstName: 'Valid', uid: 'other' }), /account has changed/);
  const { session, warning } = await update({ firstName: ' First ', lastName: ' Last ', uid: 'test' });
  assert.equal(warning, undefined);
  assert.equal(session.displayName, 'First Last');
  assert.equal(session.idToken, undefined);
  assert.equal(writes[0].auth.idToken, auth.idToken);
  assert.deepEqual(writes[1], {
    id: 'users/test',
    fields: 'firstName,lastName,displayName,updatedAt',
    name: 'First Last'
  });
});
