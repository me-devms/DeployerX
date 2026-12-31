const assert = require('node:assert/strict');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();

async function exercise() {
  const { createIronRdpClient, prepareIronRdpClient } = await import('./rdp-client.js');
  const { Backend } = await import('../../node_modules/@devolutions/iron-remote-desktop-rdp/iron-remote-desktop-rdp.js');
  await prepareIronRdpClient();
  document.hasFocus = () => true;
  document.body.classList.add('project-view-active');
  for (const node of document.querySelectorAll('#startupLoader, #setupModal, #toast, #dashboardView, #serversView, #sshWorkspace, #vncCanvas, .project-tabs')) {
    node.classList.add('hidden');
  }
  for (const node of document.querySelectorAll('.app-shell, #projectView, #rdpWorkspace, #rdpCanvas')) {
    node.classList.remove('hidden');
  }
  document.querySelector('#projectView').classList.add('windows-project', 'terminal-connected');
  document.querySelector('#rdpWorkspace').classList.add('rdp-connected');
  const canvas = document.querySelector('#rdpCanvas');
  const sent = [], errors = [], clipboard = [], native = [];
  let exit = 0;
  window.deployerx = {
    setRdpKeyboardFocus: enabled => native.push(enabled),
    onVncKey: fn => { window.sendNative = fn; }
  };
  for (const name of ['keyPressed', 'keyReleased']) {
    const original = Backend.DeviceEvent[name];
    Backend.DeviceEvent[name] = value => {
      sent.push(name === 'keyPressed' ? value : -value);
      return original(value);
    };
  }
  const client = createIronRdpClient({
    canvas, fileIO: { local: async () => ({ files: [] }), content: async () => ({
      text: 'text', html: '<b>text</b>', png: new Uint8Array([1, 2, 3])
    }) }, onEscape: () => { exit++; }, onClipboardError: error => errors.push(error.message)
  });
  client.session = {
    applyInputs: transaction => transaction.free(), releaseAllInputs() {}, shutdown() {},
    onClipboardPaste(data) {
      clipboard.push(data.items().map(item => item.mimeType()));
      client.clipAck(null);
    }
  };
  client.attachInput();
  client.focus();
  const panel = document.querySelector('.vnc-files-panel');
  for (const fullscreen of [false, true]) {
    document.querySelector('.app-shell').classList.toggle('rdp-fullscreen', fullscreen);
    const toolbar = fullscreen ? '.rdp-toolbar-actions' : '.header-actions';
    const toggle = document.querySelector(toolbar + ' .desktop-files-action');
    const rect = toggle.getBoundingClientRect();
    if (toggle.textContent || !toggle.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) {
      throw new Error('Expected a reachable keyboard icon in ' + toolbar);
    }
    const remote = canvas.getBoundingClientRect();
    if (document.elementFromPoint(remote.right - 48, remote.top + 24) !== canvas) {
      throw new Error('A button covers the remote window controls');
    }
    toggle.focus();
    toggle.click();
    if (!panel.getClientRects().length) throw new Error('Files & keys did not open');
    panel.querySelector('[data-close]').click();
    if (panel.getClientRects().length || document.activeElement !== canvas) {
      throw new Error('Closing Files & keys should restore desktop focus');
    }
  }
  document.querySelector('.app-shell').classList.remove('rdp-fullscreen');
  const press = (code, keys = {}) => {
    for (const type of ['keydown', 'keyup']) canvas.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, code, ...keys }));
  };
  press('Escape');
  press('F12', { ctrlKey: true, shiftKey: true, altKey: true });
  press('End', { ctrlKey: true, altKey: true });
  window.sendNative({ code: 'MetaLeft', down: true });
  press('KeyR');
  window.sendNative({ code: 'MetaLeft', down: false });
  const shortcuts = sent.splice(0);
  client.clipboardReady = true;
  press('KeyV', { ctrlKey: true });
  await client.pastePending;
  press('KeyV', { shiftKey: true, ctrlKey: true });
  await client.pastePending;
  press('Insert', { shiftKey: true });
  await client.pastePending;
  const pastes = sent.splice(0);
  let offered, served;
  client.files.invoke = (name, value) => {
    if (name === 'initiate_file_copy') offered = value;
    if (name === 'submit_file_contents') served = new TextDecoder().decode(value.data);
  };
  const transfer = new DataTransfer();
  transfer.items.add(new File(['file bytes'], 'example.txt'));
  canvas.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  await client.pastePending;
  const dropPaste = sent.splice(0);
  await client.files.serve({ streamId: 1, index: 0, flags: 2, position: 0, size: 10 });
  client.io.local = async () => {
    canvas.blur();
    return { files: [] };
  };
  press('KeyV', { ctrlKey: true });
  await client.pastePending;
  const late = sent.splice(0);
  client.disconnect();
  return { shortcuts, pastes, dropPaste, clipboard, served, offered, exit, errors, late, native,
    removed: !document.querySelector('.desktop-files-action, .vnc-files-panel') };
}

app.whenReady().then(async () => {
  let window;
  try {
    window = new BrowserWindow({ show: false, width: 1024, height: 720, webPreferences: { offscreen: true, backgroundThrottling: false } });
    await window.loadFile(path.join(__dirname, 'index.html'));
    const result = await window.webContents.executeJavaScript('(' + exercise.toString() + ')()');
    assert.deepEqual(result.errors, []);
    assert.equal(result.removed, true);
    assert.equal(result.exit, 1);
    assert.deepEqual(result.shortcuts, [1,-1,29,56,0xe053,-0xe053,-56,-29,0xe05b,19,-19,-0xe05b]);
    assert.deepEqual(result.pastes, [29,47,-47,-29,29,42,47,-47,-42,-29,42,0xe052,-0xe052,-42]);
    assert.deepEqual(result.clipboard[0].sort(), ['image/png', 'text/html', 'text/plain']);
    assert.deepEqual(result.dropPaste, [29,47,-47,-29]);
    assert.equal(result.offered[0].name, 'example.txt');
    assert.equal(result.served, 'file bytes');
    assert.deepEqual(result.late, []);
    assert.ok(result.native.includes(true));
    assert.equal(result.native.at(-1), false);
    console.log('RDP input, shortcut sequences, clipboard formats, focus and drop checks passed.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    window?.destroy();
    app.exit(process.exitCode || 0);
  }
});
