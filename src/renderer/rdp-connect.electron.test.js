const assert = require('node:assert/strict');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { app, BrowserWindow } = require('electron');
const { RdpSessionManager } = require('../rdp-session');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  let window;
  let request;
  const errors = [];
  const manager = new RdpSessionManager({ onEvent(event) {
    if (event.type === 'proxy-error') errors.push(event.message);
  } });
  const server = net.createServer(socket => socket.once('data', data => {
    request = Buffer.from(data);
    // X.224 Connection Confirm with RDP_NEG_FAILURE / HYBRID_REQUIRED_BY_SERVER.
    socket.end(Buffer.from('030000130ed000000000000300080005000000', 'hex'));
  }));
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const session = await manager.start({ rdp: { host: '127.0.0.1', port: server.address().port } });
    window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
    await window.loadFile(path.join(__dirname, 'index.html'));
    const status = await window.webContents.executeJavaScript(`(async () => {
      const { createIronRdpClient, prepareIronRdpClient } = await import('./rdp-client.js');
      await prepareIronRdpClient();
      const status = { ready: false, connected: false };
      const client = createIronRdpClient({
        canvas: document.getElementById('rdpCanvas'), fileIO: {},
        onSessionReady: () => { status.ready = true; }, onConnected: () => { status.connected = true; }
      });
      try { await client.connect({ ...${JSON.stringify(session)}, username: 'fixture', password: '' }); }
      catch (error) { status.error = error.message; }
      return status;
    })()`);
    assert.ok(request?.length >= 11);
    assert.equal(request.readUInt16BE(2), request.length);
    assert.match(errors[0], /negotiation \(code 5\)/);
    assert.equal(status.ready, false);
    assert.equal(status.connected, false);
    assert.ok(status.error);
    console.log('Electron loaded the packaged RDP runtime under the app CSP and handled a refused negotiation.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    window?.destroy();
    await manager.closeAll();
    await new Promise(resolve => server.close(resolve));
    app.exit(process.exitCode || 0);
  }
});
