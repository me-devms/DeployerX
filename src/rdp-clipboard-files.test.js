const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const { registerRdpClipboard, checkDescriptors } = require('./rdp-clipboard-files');

async function clipboardFixture(t) {
  const cache = await fs.mkdtemp(path.join(os.tmpdir(), 'rdp-clipboard-test-'));
  const handlers = {};
  const session = { id: 'test', controller: new AbortController() };
  const sender = {};
  let paths = [];
  let generation = 0;
  const published = [];
  const clipboard = registerRdpClipboard({
    ipcMain: { handle: (name, fn) => { handlers[name.slice('rdp:files-'.length)] = fn; } },
    clipboard: { availableFormats: () => [], readText: () => '' },
    getWindow: () => ({ webContents: sender }), getSession: () => session,
    getCacheDirectory: () => cache, version: () => generation,
    fileList: async (_clipboard, next, signal, version) => {
      signal.throwIfAborted();
      if (next) {
        if (version !== generation) throw new Error('Clipboard changed');
        paths = next;
        published.push(...paths);
      }
      return paths;
    }
  });
  t.after(async () => {
    await clipboard.closeSession(session.id);
    for (const p of published) {
      await fs.unlink(p).catch(() => {});
      await fs.rmdir(path.dirname(p)).catch(() => {});
    }
    await fs.rmdir(cache);
  });
  return {
    io: Object.fromEntries(Object.entries(handlers).map(([key, fn]) => [key, (...args) => fn({ sender }, session.id, ...args)])),
    change: next => { paths = next; generation++; }, published, handlers
  };
}

test('streams locked local files and publishes a complete remote file selection to the local clipboard', async t => {
  const { RdpFileClipboard } = await import('./renderer/rdp-file-clipboard.mjs');
  const { io, change, published } = await clipboardFixture(t);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rdp-roundtrip-'));
  const name = 'résumé.txt';
  const local = path.join(dir, name);
  const contents = randomBytes(170009);
  await fs.writeFile(local, contents);
  t.after(async () => { await fs.unlink(local); await fs.rmdir(dir); });
  const callbacks = {};
  const responses = [];
  let offered;
  const client = new RdpFileClipboard(io, (name, data) => {
    if (name === 'initiate_file_copy') offered = data;
    else if (name === 'submit_file_contents') responses.push(data);
    else if (name === 'request_file_contents') {
      assert.equal(data.clip_data_id, 19);
      const size = Buffer.alloc(8);
      size.writeBigUInt64LE(data.file_index === 0 ? BigInt(contents.length) : 0n);
      const bytes = data.flags === 1 ? size : contents.subarray(data.position, data.position + Math.min(19000, data.size));
      queueMicrotask(() => callbacks.file_contents_response_callback({ streamId: data.stream_id, data: bytes }));
    }
  }, error => assert.fail(error));
  client.register((name, callback) => { callbacks[name] = callback; });
  change([local]);
  assert.equal(await client.offer(), true);
  assert.equal(offered[0].name, name);
  callbacks.lock_callback(77);
  change([]);
  assert.equal(await client.offer(), false);
  await callbacks.file_contents_request_callback({ dataId: 77, index: 0, streamId: 1, flags: 1 });
  assert.equal(Buffer.from(responses.pop().data).readBigUInt64LE(), BigInt(contents.length));
  const chunks = [];
  for (let position = 0; position < contents.length;) {
    await callbacks.file_contents_request_callback({ dataId: 77, index: 0, streamId: 2, flags: 2, position, size: 131072 });
    const response = responses.pop();
    assert.equal(response.is_error, false);
    assert.ok(response.data.length);
    chunks.push(response.data);
    position += response.data.length;
  }
  assert.deepEqual(Buffer.concat(chunks), contents);
  callbacks.unlock_callback(77);
  await callbacks.file_contents_request_callback({ dataId: 77, index: 0, streamId: 3, flags: 1 });
  assert.equal(responses.pop().is_error, true);

  await client.receive([{ name }, { name: 'empty.bin' }], 19, client.revision);
  assert.deepEqual(await fs.readFile(published[0]), contents);
  assert.equal((await fs.stat(published[1])).size, 0);
  assert.deepEqual(await io.local(), { remote: true });
  client.close();
});

test('requires session ownership and complete bytes and preserves a newer local clipboard', async t => {
  const { io, handlers, change, published } = await clipboardFixture(t);
  await assert.rejects(handlers.begin({ sender: {} }, 'other', []), /session changed/);
  const batch = await io.begin([{ name: 'new.txt', size: 3 }], await io.version());
  await assert.rejects(io.publish(batch), /Incomplete/);
  await assert.rejects(io.append(batch, 0, 1, Buffer.alloc(2)), /Invalid/);
  await io.append(batch, 0, 0, Buffer.alloc(3));
  change([]);
  await assert.rejects(io.publish(batch), /Clipboard changed/);
  await io.cancel(batch);
  assert.deepEqual(published, []);
  await assert.rejects(io.append(batch, 0, 0, Buffer.alloc(3)), /ended/);
});

test('rejects ambiguous, reserved and out-of-directory clipboard names before opening files', () => {
  for (const name of ['../x', '..\\x', 'x:y', 'CON.txt', 'nul', '.', 'x.']) {
    assert.throws(() => checkDescriptors([{ name, size: 0 }]));
  }
  assert.throws(() => checkDescriptors([{ name: 'A', size: 1 }, { name: 'a', size: 1 }]), /duplicate/);
});

test('transfers folders and empty directories, publishes only roots, rejects traversal', async t => {
  const { io, published, change } = await clipboardFixture(t);
  const descriptors = [
    { name: 'root', size: 0, isDirectory: true },
    { name: 'empty', path: 'root', size: 0, isDirectory: true },
    { name: 'nested', path: 'root', size: 0, isDirectory: true },
    { name: 'content', path: 'root\\nested', size: 2 }
  ];
  for (const bad of ['..', 'root\\..', 'C:', '/absolute', 'missing']) {
    assert.throws(() => checkDescriptors([...descriptors, { name: 'bad', path: bad, size: 1 }]));
  }
  const batch = await io.begin(descriptors, await io.version());
  await io.append(batch, 3, 0, Buffer.from('ok'));
  await io.publish(batch);
  const root = published[0];
  try {
    assert.equal(published.length, 1);
    assert.equal(await fs.readFile(path.join(root, 'nested', 'content'), 'utf8'), 'ok');
    assert.deepEqual(await fs.readdir(path.join(root, 'empty')), []);
    change([path.join(root, 'nested')]);
    const { files } = await io.local();
    assert.equal(files[0].isDirectory, true);
    assert.equal(files[1].path, 'nested');
    await io.release([files[1].id]);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
