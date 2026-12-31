const test = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const {
  RdpSessionManager,
  endpointAddress,
  normalizeEndpoint,
  parseDestination,
  parseRdcCleanPathRequest
} = require('./rdp-session');

function derLength(length) {
  if (length < 0x80) return Buffer.from([length]);
  return Buffer.from([0x81, length]);
}

function der(tag, value) {
  return Buffer.concat([Buffer.from([tag]), derLength(value.length), value]);
}

function request(destination, x224Request = Buffer.from([3, 0, 0, 11])) {
  const version = der(0xa0, der(0x02, Buffer.from([0x0d, 0x3e])));
  const target = der(0xa2, der(0x0c, Buffer.from(destination)));
  const x224 = der(0xa6, der(0x04, x224Request));
  return der(0x30, Buffer.concat([version, target, x224]));
}

test('normalizes RDP endpoints and validates ports', () => {
  assert.deepEqual(normalizeEndpoint({ host: ' SERVER.Example.com ', port: '3391' }), { host: 'server.example.com', port: 3391 });
  assert.deepEqual(normalizeEndpoint({ host: '[2001:DB8::1]' }), { host: '2001:db8::1', port: 3389 });
  assert.throws(() => normalizeEndpoint({ host: '', port: 3389 }), /computer or IP is required/);
  assert.throws(() => normalizeEndpoint({ host: 'server', port: 70000 }), /between 1 and 65535/);
});

test('parses IPv4, host name, and bracketed IPv6 destinations', () => {
  assert.deepEqual(parseDestination('192.168.1.10:3390'), { host: '192.168.1.10', port: 3390 });
  assert.deepEqual(parseDestination('Server.Example.com'), { host: 'server.example.com', port: 3389 });
  assert.deepEqual(parseDestination('[2001:db8::42]:3392'), { host: '2001:db8::42', port: 3392 });
  assert.equal(endpointAddress({ host: '2001:db8::42', port: 3392 }), '[2001:db8::42]:3392');
});

test('parses an RDCleanPath request', () => {
  const x224 = Buffer.from([3, 0, 0, 11]);
  assert.deepEqual(parseRdcCleanPathRequest(request('server.example.com:3389', x224)), {
    destination: 'server.example.com:3389',
    x224Request: x224
  });
});

test('starts and stops a loopback-only proxy', async () => {
  const events = [];
  const manager = new RdpSessionManager({ onEvent: (event) => events.push(event) });
  const session = await manager.start({ projectId: 'project-1', rdp: { host: '127.0.0.1', port: 3389 } });
  assert.match(session.proxyUrl, /^ws:\/\/127\.0\.0\.1:\d+\/rdp\/[a-f0-9]{48}$/);
  assert.equal(session.destination, '127.0.0.1:3389');
  assert.equal(events[0].type, 'proxy-ready');
  assert.equal(await manager.stop(session.sessionId), true);
  assert.equal(events.at(-1).type, 'proxy-stopped');
});

test('rejects a WebSocket request for a different RDP destination', async () => {
  const events = [];
  const manager = new RdpSessionManager({ onEvent: (event) => events.push(event) });
  const session = await manager.start({ projectId: 'project-2', rdp: { host: '127.0.0.1', port: 3389 } });
  const socket = new WebSocket(session.proxyUrl);
  await new Promise((resolve, reject) => {
    socket.once('open', () => socket.send(request('127.0.0.1:3390')));
    socket.once('message', resolve);
    socket.once('error', reject);
  });
  assert.match(events.find((event) => event.type === 'proxy-error')?.message || '', /unexpected destination/);
  await manager.stop(session.sessionId);
});

const net = require('node:net');
const tls = require('node:tls');
const fs = require('node:fs');
const { once } = require('node:events');

async function openTestProxy(t, accept, timeout = 1500) {
  const peers = new Set();
  const server = net.createServer(socket => {
    peers.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => peers.delete(socket));
    socket.once('data', () => accept(socket));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const errors = [];
  const manager = new RdpSessionManager({ connectTimeoutMs: timeout,
    onEvent: event => { if (event.type === 'proxy-error') errors.push(event.message); } });
  const session = await manager.start({ rdp: { host: '127.0.0.1', port: server.address().port } });
  const socket = new WebSocket(session.proxyUrl);
  t.after(async () => {
    socket.terminate();
    await manager.closeAll();
    for (const peer of peers) peer.destroy();
    await new Promise(resolve => server.close(resolve));
  });
  await once(socket, 'open');
  return { session, socket, errors, manager, start: () => socket.send(request(session.destination)) };
}

const confirm = Buffer.from('030000130ed000000000000200080002000000', 'hex');

test('assembles split X.224 headers, negotiates TLS and relays a multi-frame desktop stream', { timeout: 5000 }, async t => {
  const fixture = name => fs.readFileSync(require.resolve('ssh2/test/fixtures/https_' + name + '.pem'));
  const context = tls.createSecureContext({ cert: fixture('cert'), key: fixture('key') });
  const proxy = await openTestProxy(t, socket => {
    socket.write(confirm.subarray(0, 2));
    setTimeout(() => {
      socket.write(confirm.subarray(2));
      const secure = new tls.TLSSocket(socket, { isServer: true, secureContext: context });
      secure.on('error', () => {});
      secure.pipe(secure);
    }, 10);
  });
  const reply = once(proxy.socket, 'message');
  proxy.start();
  assert.ok((await reply)[0].includes(confirm));
  const sibling = new WebSocket(proxy.session.proxyUrl);
  await once(sibling, 'open');
  const secondReply = once(sibling, 'message');
  sibling.send(request(proxy.session.destination));
  assert.ok((await secondReply)[0].includes(confirm));
  const siblingClosed = once(sibling, 'close');
  sibling.close();
  await siblingClosed;
  const payload = require('node:crypto').randomBytes(1024 * 1024);
  const result = new Promise(resolve => {
    const chunks = [];
    let received = 0;
    proxy.socket.on('message', chunk => {
      chunks.push(chunk);
      received += chunk.length;
      if (received === payload.length) resolve(Buffer.concat(chunks));
    });
  });
  proxy.socket.send(payload);
  assert.deepEqual(await result, payload);
  assert.match(proxy.manager.trusted.get(proxy.session.destination), /^[A-F0-9:]{95}$/);
  assert.deepEqual(proxy.errors, []);
});

test('times out stalled TLS and reports an early EOF during negotiation', { timeout: 5000 }, async t => {
  for (const [accept, message] of [[s => s.write(confirm), /timed out/], [s => s.end(), /closed during X.224/]]) {
    const proxy = await openTestProxy(t, accept, 120);
    const closed = once(proxy.socket, 'close');
    proxy.start();
    await closed;
    assert.match(proxy.errors[0], message);
  }
});

test('stopping a proxy while TLS is pending closes its upstream socket', { timeout: 5000 }, async t => {
  let closed;
  // Keep the close promise separate from the handshake notification.
  const hello = Promise.withResolvers();
  const proxy = await openTestProxy(t, socket => {
    socket.write(confirm);
    socket.once('data', () => {
      closed = once(socket, 'close');
      hello.resolve();
    });
  });
  proxy.start();
  await hello.promise;
  await proxy.manager.closeAll();
  await closed;
  assert.deepEqual(proxy.errors, []);
});

test('auto-trusts RDP by host and port and asks only when a fingerprint changes', async () => {
  const destination = '192.168.1.201:3389';
  const decisions = [];
  const manager = new RdpSessionManager({ confirmCertificateChange: request => {
    decisions.push(request);
    return request.fingerprint === 'replacement';
  } });
  const verify = (fingerprint256, address = destination) => manager.verifyPeer({
    authorized: false, authorizationError: 'self signed certificate',
    getPeerCertificate: () => ({ subject: { CN: 'server' }, fingerprint256 })
  }, address, new AbortController().signal);
  await verify('original');
  await verify('original');
  await verify('other', '192.168.1.201:3390');
  assert.deepEqual(decisions, []);
  await assert.rejects(verify('unexpected'), /not trusted/);
  await verify('original');
  await verify('replacement');
  await verify('replacement');
  assert.deepEqual(decisions, [
    { destination, fingerprint: 'unexpected' },
    { destination, fingerprint: 'replacement' }
  ]);
});

test('missing certificates and interrupted handshakes cannot establish RDP trust', async () => {
  const manager = new RdpSessionManager();
  const destination = 'server:3389';
  const socket = { getPeerCertificate: () => ({ fingerprint256: 'original' }) };
  const { signal } = new AbortController();
  await assert.rejects(manager.verifyPeer({ getPeerCertificate: () => null }, destination, signal), /fingerprint/);
  await assert.rejects(manager.verifyPeer(socket, destination, AbortSignal.abort()), { name: 'AbortError' });
  await assert.rejects(manager.verifyPeer({ ...socket, destroyed: true }, destination, signal), /disconnected/);
  assert.equal(manager.trusted.has(destination), false);
});
