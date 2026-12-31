const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { LocalCollaboration } = require('./local-collaboration');
const { LocalIpc } = require('./local-ipc');
const { WorkspaceSessions } = require('./workspace-sessions');
const { LanHost, LanWindow } = require('./lan-workspace');
const { LanConnection, parseAddress, onSubnet } = require('./lan-transport');

const interfaces = () => [{ name: 'Test', address: '127.0.0.1', netmask: '255.0.0.0' }];
const vault = { encryptString: s => Buffer.from(s), decryptString: b => b.toString() };
const account = displayName => ({ displayName, email: displayName + '@example.test', password: 'password-for-' + displayName });
const client = () => ({ events: [], send(...event) { this.events.push(event); }, isDestroyed: () => false });
const projects = ['assigned', 'hidden'].map(id => ({
  id, name: id, commands: ['uptime'], ssh: { host: 'saved.test', username: 'demo', password: 'secret-value' }
}));
const login = account('mohit');
const permissions = ['server.view', 'server.terminal.open', 'server.monitor', 'server.command.execute',
  'server.update', 'server.manage', 'server.create', 'server.desktop', 'server.files.read'];

async function until(condition) {
  for (let n = 0; n < 100; ++n) {
    if (condition()) return;
    await delay(15);
  }
  assert.fail('LAN events did not settle');
}

async function fixture(t) {
  const owner = client();
  const service = new LocalCollaboration(':memory:', vault, p => p, (from, affected) => {
    host.reconcile();
    registry.reconcile(from, affected);
  });
  const closed = [], actions = [], opened = [], connections = [];
  const registry = new WorkspaceSessions(service, link => closed.push(link.id));
  const ipc = new LocalIpc(service, registry, {
    primary: c => c === owner, cleanup() {},
    start(link, project, input) {
      opened.push(project);
      registry.connected(link);
      return { sessionId: link.id, protocol: input.protocol };
    },
    async command(_link, _project, command) { return { output: command }; }
  });
  const host = new LanHost(ipc, (action, args) => { actions.push([action, ...args]); return true; }, interfaces);
  t.after(() => {
    host.stop();
    for (const connection of connections) connection.close();
    service.db.close();
  });
  const enabled = await service.authenticate(owner, 'enable', account('owner'), () => ({ projects }));
  const teamId = enabled.teams.activeTeamId;
  const opts = { teamId, address: '127.0.0.1', port: 0 };
  const start = async () => (await host.start(owner, opts)).link;
  const invite = async (extra = {}) => (await service.manage(owner, 'invite',
    { teamId, email: login.email, permissions, serverIds: ['assigned'], ...extra })).invitationCode;
  const connect = async link => {
    const endpoint = client();
    const rpc = new LanConnection((...args) => endpoint.send(...args), () => endpoint.send('lost'));
    connections.push(rpc);
    await rpc.connect(link, interfaces());
    return { rpc, call: async (op, ...args) => rpc.call(op, args), events: endpoint.events };
  };
  return { owner, teamId, host, service, registry, ipc, start, invite, opts, connect, actions, opened, closed };
}

test('LAN addresses require private IPv4 on a matching local adapter and a full key pin', () => {
  const adapter = { address: '192.168.50.4', netmask: '255.255.255.0' };
  const link = 'dxlan://192.168.50.1:48372/' + 'a'.repeat(43) + '/' + 'b'.repeat(43);
  assert.equal(parseAddress(link, [adapter]).localAddress, adapter.address);
  assert.equal(onSubnet('192.168.51.10', adapter), false);
  assert.equal(onSubnet('192.168.50.10', { ...adapter, netmask: '0.0.0.0' }), false);
  for (const replacement of ['192.168.51.1', 'example.test', '127.0.0.1', '0.0.0.0', '203.0.113.3', '10.0.0.1']) {
    assert.throws(() => parseAddress(link.replace('192.168.50.1', replacement), [adapter]));
  }
  for (const value of [link.slice(0, -1), link + '/extra', link.replace('48372', '99999'), link.replace('48372', '22')])
    assert.throws(() => parseAddress(value, [adapter]));
});

test('pairing is opt-in, owner-only, key pinned and expires on stop or workspace switch', async t => {
  const { owner, host, service, connect, start, opts } = await fixture(t);
  assert.equal(host.sharing, undefined);
  await assert.rejects(host.start(client(), opts));
  await assert.rejects(host.start(owner, { ...opts, address: '0.0.0.0' }));
  await assert.rejects(host.start(owner, { ...opts, teamId: 'another' }));
  const binding = start();
  host.stop();
  await assert.rejects(binding, /canceled/);
  const link = await start();
  await assert.rejects(start());
  const parts = link.split('/');
  const replace = index => parts.map((part, i) => i === index ? 'X'.repeat(43) : part).join('/');
  await assert.rejects(connect(replace(3)), /key does not match/);
  await assert.rejects(connect(replace(4)));
  const { rpc } = await connect(link);
  host.stop();
  await until(() => rpc.closed);
  const next = await start();
  assert.notEqual(link.split('/')[3], next.split('/')[3]);
  const { rpc: second } = await connect(next);
  await service.manage(owner, 'create', { name: 'Another workspace' });
  await until(() => second.closed);
  assert.equal(host.sharing, null);
});

test('network peers cannot self-enroll, modify endpoints, read secrets or invoke device IPC', async t => {
  const { host, registry, owner, teamId, service, connect, start, invite, opened, actions } = await fixture(t);
  const link = await start();
  const { call, events, rpc } = await connect(link);
  await assert.rejects(call('projects:list'));
  await assert.rejects(call('auth:login', account('owner')));
  await assert.rejects(call('auth:register', login));
  const code = await invite();
  await assert.rejects(call('auth:register', { ...account('wrong'), code }));
  const { session, teams } = await call('auth:register', { ...login, code });
  assert.equal(session.deviceOwner, false);
  assert.equal(teams.activeTeam.id, teamId);
  assert.equal(teams.activeTeam.permissions.includes('server.manage'), false);
  assert.equal(host.status(owner).peers.length, 1);
  const listing = await call('projects:list');
  assert.deepEqual(listing.projects.map(p => p.id), ['assigned']);
  assert.equal(JSON.stringify(listing).includes('secret-value'), false);
  const edited = await call('projects:save', { id: 'assigned', name: 'Rename', ssh: { host: 'forged' }, commands: ['other'] });
  assert.equal(edited.ssh.password, '');
  assert.equal(service.list(owner).projects.find(p => p.id === 'assigned').ssh.password, 'secret-value');
  for (const op of ['teams:switch', 'teams:create', 'teams:acceptInvite', 'auth:logout', 'local:enable',
    'lan:status', 'lan:stop', 'projects:export', 'account:export', 'local:window', 'local:list', 'local:delete',
    'terminal:download', 'terminal:upload', 'ftp:open', 'clipboard:read-sync', 'mcp-integration:start', 'rdp:start',
    'app:open-external-url', 'dialog:select-key', 'setup:setMode', 'sharing:toggle', 'projects:save']) {
    await assert.rejects(call(op, { teamId }));
  }
  await assert.rejects(call('terminal:start', { sessionId: 'unknown', project: { id: 'hidden' } }));
  await assert.rejects(call('workspace:commands:run', { projectId: 'assigned', command: 'other' }));
  const own = registry.open(owner, 'terminal', 'owner-session', 'assigned');
  registry.connected(own.link);
  await assert.rejects(call('terminal:input', { sessionId: 'owner-session', input: 'x' }));
  await assert.rejects(call('terminal:stop', 'owner-session'));
  const sessionId = 'member-shell';
  await call('terminal:start', { sessionId, project: { id: 'assigned', ssh: { host: 'forged' } } });
  assert.equal(opened[0].ssh.host, 'saved.test');
  for (const protocol of ['sftp', 'ftp']) {
    const result = await call('ftp:connect', { sessionId: 'files-' + protocol, protocol, project: { id: 'assigned', ftp: { host: 'forged' } } });
    assert.equal(result.protocol, protocol);
    assert.equal(opened.at(-1).ftp?.host, undefined);
  }
  await call('terminal:read-file', { sessionId, path: '/read' });
  await assert.rejects(call('terminal:write-file', { sessionId, path: '/read', content: 'x' }));
  await call('terminal:input:send', { sessionId, input: 'private' });
  await until(() => actions.length === 2);
  assert.equal(registry.presence(owner).find(item => item.uid === session.uid).activity, 'typing');
  assert.equal(JSON.stringify(owner.events).includes('private'), false);
  assert.equal(JSON.stringify(events).includes('secret-value'), false);
  await service.manage(owner, 'updateMember', { teamId, uid: session.uid, suspended: true });
  await until(() => rpc.closed);
  assert.equal(registry.links.has(sessionId), false);
  assert.equal(registry.links.has('owner-session'), true);
  assert.equal(host.status(owner).peers.length, 0);
  const denied = await connect(link);
  await assert.rejects(denied.call('auth:login', login));
});

test('a returning user can redeem only the shared workspace invitation and sees no private workspace', async t => {
  const { owner, teamId, service, start, invite, connect } = await fixture(t);
  const privateWindow = client();
  await service.authenticate(privateWindow, 'register', login);
  const privateWorkspace = await service.manage(privateWindow, 'create', { name: 'Other company' });
  const otherId = privateWorkspace.activeTeamId;
  await service.manage(owner, 'create', { name: 'Unshared' });
  const otherCode = await invite({ teamId: service.snapshot(owner).activeTeamId, serverIds: [] });
  await service.manage(owner, 'switch', teamId);
  const code = await invite();
  const link = await start();
  const { call, rpc } = await connect(link);
  await assert.rejects(call('auth:login', { ...login, code: otherCode }));
  const result = await call('auth:login', { ...login, code });
  assert.equal(JSON.stringify(result).includes(otherId), false);
  assert.equal(result.teams.invites.length, 0);
  await assert.rejects(call('teams:switch', otherId));
  rpc.close();
  const again = await connect(link);
  assert.equal((await again.call('auth:login', login)).teams.activeTeamId, teamId);
  assert.equal(service.snapshot(privateWindow).activeTeamId, otherId);
});

test('guest password rotation, network loss and reconnect leave no stale sessions or fallback to local IPC', async t => {
  const { owner, service, teamId, start, host, registry, closed } = await fixture(t);
  await service.manage(owner, 'createUser', { ...login, teamId, serverIds: ['assigned'], permissions });
  const guest = client();
  const window = new LanWindow(guest, interfaces);
  const call = async (op, ...args) => window.dispatch(op, args, () => assert.fail('unintended local call'));
  await assert.rejects(call('projects:list'));
  await call('lan:connect', await start());
  const { session } = await call('auth:login', login);
  assert.equal(session.mustChangePassword, true);
  await assert.rejects(call('projects:list'));
  const newPassword = 'permanent-password';
  await call('auth:changePassword', { currentPassword: login.password, newPassword });
  await call('terminal:start', { project: { id: 'assigned' }, sessionId: 'test-shell' });
  await call('server-monitoring:start', { project: { id: 'assigned' }, sessionId: 'monitor' });
  window.connection.socket.destroy();
  await until(() => guest.events.some(([name]) => name === 'local:signed-out') && !host.peers.size);
  assert.equal(registry.links.size, 0);
  assert.deepEqual(closed.sort(), ['monitor', 'test-shell']);
  assert.equal((await call('setup:get')).lan.retry, true);
  await assert.rejects(call('projects:list'));
  await call('lan:connect', '');
  const second = await call('auth:login', { ...login, password: newPassword });
  assert.equal(second.session.uid, session.uid);
  await call('auth:logout');
  assert.equal((await call('setup:get')).lan.retry, false);
  await assert.rejects(call('lan:connect', ''));
});
