const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const vncClient = fs.readFileSync(path.join(__dirname, 'vnc-client.js'), 'utf8');
const rdpClient = fs.readFileSync(path.join(__dirname, 'rdp-client.js'), 'utf8');

test('VNC synchronizes the native clipboard before noVNC handles Ctrl+V', () => {
  const handler = vncClient.slice(
    vncClient.indexOf('handleKeyDown(event) {'),
    vncClient.indexOf('syncLocalClipboard() {')
  );

  assert.match(handler, /event\.ctrlKey \|\| \(event\.metaKey && \/Mac\//);
  assert.match(handler, /event\.code === 'KeyV'/);
  assert.match(handler, /this\.syncLocalClipboard\(\)/);
  assert.match(vncClient, /rfb\.clipboardPasteFrom\(text\)/);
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
  assert.match(rdpClient, /listen\('mousedown',[\s\S]*if \(event\.button === 2\) this\.syncLocalClipboard\(\)/);
});
