const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const vncClient = fs.readFileSync(path.join(__dirname, 'vnc-client.js'), 'utf8');
const rdpClient = fs.readFileSync(path.join(__dirname, 'rdp-client.js'), 'utf8');

test('paste shortcuts preserve the requested modifiers', async () => {
  const { pasteChord, chordEvents } = await import('./desktop-controls.mjs');
  assert.deepEqual(pasteChord({ code: 'KeyV', ctrlKey: true, shiftKey: true }), ['ControlLeft', 'ShiftLeft', 'KeyV']);
  assert.deepEqual(pasteChord({ code: 'Insert', shiftKey: true }), ['ShiftLeft', 'Insert']);
  assert.equal(pasteChord({ code: 'KeyV', ctrlKey: true, altKey: true }), null);
  assert.deepEqual(chordEvents(['ControlLeft', 'KeyV'], ['ControlRight']), [['KeyV', true], ['KeyV', false]]);
});

test('RDP synchronizes Unicode text in both directions and gates paste on synchronization', async t => {
  const { createIronRdpClient, prepareIronRdpClient } = await import('./rdp-client.js');
  const { Backend, RdpFileTransferProvider } = await import('@devolutions/iron-remote-desktop-rdp');
  const { ClipboardData, SessionBuilder } = Backend;
  await prepareIronRdpClient();
  let acceptFormats;
  let channelReady;
  t.mock.method(RdpFileTransferProvider.prototype, 'on', (name, handler) => {
    if (name === 'format-list-response') acceptFormats = handler;
  });
  t.mock.method(SessionBuilder.prototype, 'forceClipboardUpdateCallback', cb => { channelReady = cb; });
  let native = 'नमस्ते 🌍\r\nsecond line';
  let remote;
  let incoming;
  let pasteCount = 0;
  const errors = [];
  let sent = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const frame = { putImageData() {} };
  const canvas = Object.assign(new EventTarget(), {
    width: 800, height: 600, getContext: () => frame,
    focus() {}, style: {}, getBoundingClientRect: () => ({ width: 800, height: 600 })
  });
  global.window = new EventTarget();
  global.document = { activeElement: canvas, hasFocus: () => true };
  global.requestAnimationFrame = fn => setImmediate(fn);
  t.mock.method(SessionBuilder.prototype, 'remoteClipboardChangedCallback', fn => { incoming = fn; });
  t.mock.method(SessionBuilder.prototype, 'connect', async () => ({
    desktopSize: () => ({ width: 800, height: 600 }), run: () => finished.promise,
    shutdown: () => finished.resolve(), releaseAllInputs() {},
    onClipboardPaste: async data => {
      remote = data.items()[0].value();
      sent.resolve();
    },
    applyInputs: () => { pasteCount++; }
  }));
  let connected = false;
  const client = createIronRdpClient({ canvas, readClipboard: () => native,
    writeClipboard: value => { native = value; }, fileIO: { local: async () => ({ files: [] }) },
    onConnected: () => { connected = true; }, onClipboardError: error => errors.push(error.message) });
  t.after(() => {
    client.disconnect();
    delete global.window;
    delete global.document;
    delete global.requestAnimationFrame;
  });
  await client.connect({ username: 'test', password: '', destination: '127.0.0.1:3389', proxyUrl: 'ws://localhost' });
  assert.equal(connected, false);
  frame.putImageData({});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(connected, true);
  const shortcut = () => canvas.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyV', ctrlKey: true }));
  channelReady();
  shortcut();
  await sent.promise;
  assert.equal(remote, native);
  assert.equal(pasteCount, 0);
  acceptFormats(true);
  await client.pastePending;
  assert.equal(pasteCount, 1);

  const data = new ClipboardData();
  data.addText('text/html', '<p>html</p>');
  data.addText('text/plain', 'Remote → स्थानीय');
  incoming(data);
  data.free();
  assert.equal(native, 'Remote → स्थानीय');
  const image = new ClipboardData();
  image.addBinary('image/png', Uint8Array.of(1, 2, 3));
  incoming(image);
  image.free();
  assert.equal(native, 'Remote → स्थानीय');
  native = 'Denied by host policy';
  sent = Promise.withResolvers();
  shortcut();
  await sent.promise;
  acceptFormats(false);
  await client.pastePending;
  assert.equal(pasteCount, 1);
  assert.match(errors[0], /rejected clipboard redirection/);
});

test('remote context-menu paste refreshes the clipboard for both protocols', () => {
  assert.match(vncClient, /handleMouseDown\(event\) \{\s*if \(event\.button === 2\) this\.syncLocalClipboard\(\)/);
  assert.match(rdpClient, /listen\('pointerdown',[\s\S]*if \(event\.button === 2\) this\.syncLocalClipboard\(\)/);
});

test('maps letterboxed and captured pointer positions to desktop bounds', async () => {
  const { remotePoint } = await import('./rdp-client.js');
  const canvas = { width: 1600, height: 900, getBoundingClientRect: () => ({ left: 10, top: 20, width: 800, height: 800 }) };
  assert.deepEqual(remotePoint(canvas, { clientX: 410, clientY: 195 }), { x: 800, y: 0 });
  assert.deepEqual(remotePoint(canvas, { clientX: -1, clientY: 1200 }), { x: 0, y: 899 });
});

test('RDP ignores an expired reply for paste and safely resumes after late acknowledgement', async t => {
  const { createIronRdpClient, prepareIronRdpClient } = await import('./rdp-client.js');
  await prepareIronRdpClient();
  const client = createIronRdpClient({ canvas: { style: {} }, fileIO: {} });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = client.advertiseClipboard(() => {});
  t.mock.timers.tick(10001);
  await assert.rejects(first, /Reconnect/);
  await assert.rejects(client.advertiseClipboard(() => assert.fail('stale response could acknowledge a new paste')), /Reconnect/);
  client.clipAck(null);
  await client.advertiseClipboard(() => client.clipAck(null));
  assert.equal(client.clipAck, null);
  client.disconnect();
});

test('drop traversal keeps empty folders and drains multiple directory reader batches', async () => {
  const { readDrop } = await import('./desktop-drop.mjs');
  const file = new File(['payload'], 'data.bin');
  const directory = (name, groups) => ({ name, isDirectory: true,
    createReader: () => ({ readEntries: callback => callback(groups.shift() || []) }) });
  const root = directory('root', [[directory('empty', [])], [{ name: file.name, isFile: true, file: callback => callback(file) }]]);
  const items = await readDrop({ items: [{ kind: 'file', webkitGetAsEntry: () => root }] });
  assert.deepEqual(items.map(item => [item.name, item.path]), [['root', ''], ['empty', 'root'], ['data.bin', 'root']]);
  assert.equal(await items[2].file.text(), 'payload');
});

test('clipboard directions and fullscreen routing are independent and saved per host', async t => {
  const { desktopPreferences } = await import('./desktop-controls.mjs');
  const store = new Map();
  global.localStorage = { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) };
  let fullscreen = false;
  global.document = { querySelector: () => fullscreen };
  t.after(() => { delete global.localStorage; delete global.document; });
  const prefs = desktopPreferences('rdp:first');
  prefs.clipboard = 'receive';
  prefs.keyboard = 'fullscreen';
  prefs.save();
  const reloaded = desktopPreferences('rdp:first');
  assert.ok(!reloaded.send && reloaded.receive && !reloaded.capture);
  fullscreen = true;
  assert.equal(reloaded.capture, true);
  assert.equal(desktopPreferences('vnc:second').clipboard, 'both');
  reloaded.clipboard = 'send';
  assert.ok(reloaded.send && !reloaded.receive);
  reloaded.clipboard = 'off';
  assert.ok(!reloaded.send && !reloaded.receive);
});

test('RDP cancels an outstanding file offer on blur without exposing its handles', async () => {
  const { RdpFileClipboard } = await import('./rdp-file-clipboard.mjs');
  const released = [];
  const io = { local: async () => ({ files: [{ id: 'first' }] }), release: async ids => released.push(...ids) };
  const files = new RdpFileClipboard(io, () => assert.fail('Unexpected offer'));
  await assert.rejects(files.offer(undefined, () => false), /Clipboard changed/);
  assert.deepEqual(released, ['first']);
  const drop = [{ name: 'drop.txt', file: new File(['what'], 'drop.txt'), size: 4 }];
  files.invoke = async () => { throw new Error('Rejected'); };
  await assert.rejects(files.offer(drop), /Rejected/);
  assert.deepEqual(files.local, []);
});

test('RDP maps each monitor from the virtual desktop and restores the combined canvas', async () => {
  const { createIronRdpClient, prepareIronRdpClient } = await import('./rdp-client.js');
  await prepareIronRdpClient();
  const canvas = { width: 3200, height: 900, style: {}, parentElement: { getBoundingClientRect: () => ({ width: 800, height: 450 }) } };
  const client = createIronRdpClient({ canvas, fileIO: {} });
  client.displays = [{ id: '1', left: -1600, top: 0, right: -1, bottom: 899 }, { id: '2', left: 0, top: 0, right: 1599, bottom: 899 }];
  client.focus = () => {};
  assert.equal(client.selectDisplay('2'), true);
  assert.match(canvas.style.transform, /translate\(-400px,0px\) scale\(2\)/);
  assert.equal(client.selectDisplay('3'), false);
  assert.equal(client.selectDisplay('all'), true);
  assert.equal(canvas.style.transform, '');
  client.disconnect();
});
