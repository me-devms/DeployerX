const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LocalCollaboration } = require('./local-collaboration');
const { WorkspaceSessions } = require('./workspace-sessions');
const { LocalIpc } = require('./local-ipc');

// The Electron integration test covers safeStorage. This deterministic double
// lets the persistence and policy tests run in plain Node without a keyring.
const vault = { encryptString: value => Buffer.from(value), decryptString: value => value.toString() };
const normalize = item => ({ ...item, commands: item.commands || [], ssh: item.ssh || {} });
const saved = {
  id: 'existing', name: 'Existing server', variables: { secret: 'do-not-return' },
  commands: ['uptime', 'restart-service'], ssh: { host: 'stored.test', password: 'do-not-return',
    users: [{ id: 'login', username: 'ops', privateKey: 'do-not-return' }] },
  proxy: { password: 'do-not-return' }, ftp: { users: [{ id: 'user', password: 'do-not-return' }] }
};
const client = () => ({
  events: [], send(...args) { this.events.push(args); }, isDestroyed() { return false; }
});
const identity = name => ({ displayName: name, email: name + '@example.test', password: name + '-private-password' });
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-local-test-'));
  const owner = client();
  const closed = [], started = [];
  const file = path.join(root, 'test.sqlite');
  const service = new LocalCollaboration(file, vault, normalize, (...args) => registry.reconcile(...args));
  const registry = new WorkspaceSessions(service, link => closed.push(link.id));
  const platform = {
    primary: c => c === owner, folder: () => root, cleanup() {},
    start(link, project) { started.push(project); registry.connected(link); return { sessionId: link.id }; },
    command: async (link, project, command) => { registry.connected(link); return { command, host: project.ssh.host }; }
  };
  const ipc = new LocalIpc(service, registry, platform);
  const invoke = async (c, channel, ...args) => ipc.dispatch(c, channel, args, async () => args[0] || true);
  t.after(() => {
    for (const c of service.sessions.keys()) ipc.logout(c);
    if (service.db.isOpen) service.db.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const result = await service.authenticate(owner, 'enable', identity('owner'), async () => ({ projects: [saved] }));
  const teamId = result.teams.activeTeamId;
  const join = async (name, grant = {}) => {
    const peer = client();
    const invite = await invoke(owner, 'teams:invite', { teamId, email: identity(name).email, ...grant });
    const auth = await invoke(peer, 'auth:register', { ...identity(name), code: invite.invitationCode });
    return { peer, uid: auth.session.uid };
  };
  const update = (uid, patch) => invoke(owner, 'teams:updateMember', { teamId, uid, ...patch });
  return { service, registry, closed, started, invoke, update, owner, teamId, join, file, root };
}

test('invitation is email-bound, single use and revocable, including after self-registration', async t => {
  const { owner, teamId, invoke, service } = await fixture(t);
  const guest = client();
  const invite = await invoke(owner, 'teams:invite', { teamId, email: identity('mohit').email, serverIds: ['existing'] });
  assert.ok(invite.invitationCode);
  await assert.rejects(invoke(guest, 'auth:register', { ...identity('wrong'), code: invite.invitationCode }));
  await assert.rejects(invoke(guest, 'auth:register', { ...identity('mohit'), code: 'invalid' }));
  const { teams } = await invoke(guest, 'auth:register', identity('mohit'));
  assert.equal(teams.teams.length, 0);
  assert.equal(teams.invites.length, 1);
  assert.equal(teams.invites[0].code, undefined);
  assert.equal(teams.invites[0].serverIds, undefined);
  const payload = { teamId, inviteId: teams.invites[0].id };
  await assert.rejects(invoke(guest, 'teams:acceptInvite', payload));
  await invoke(owner, 'teams:revokeInvite', payload);
  await assert.rejects(invoke(guest, 'teams:acceptInvite', { ...payload, code: invite.invitationCode }));
  const next = await invoke(owner, 'teams:invite', { teamId, email: identity('mohit').email });
  assert.ok(next.invitationCode);
  const confirmation = { teamId, inviteId: next.teamInvites[0].id, code: next.invitationCode };
  await invoke(guest, 'teams:acceptInvite', confirmation);
  await assert.rejects(invoke(guest, 'teams:acceptInvite', confirmation));
  assert.deepEqual(service.list(guest).projects, []);
  const other = (await invoke(owner, 'teams:create', { name: 'Other' })).activeTeamId;
  await assert.rejects(invoke(guest, 'teams:switch', other));
  const known = await invoke(owner, 'teams:invite', { teamId: other, email: identity('mohit').email });
  assert.ok(known.invitationCode);
  const second = { teamId: other, inviteId: known.teamInvites[0].id };
  await assert.rejects(invoke(guest, 'teams:acceptInvite', { ...second, code: confirmation.code }));
  await invoke(guest, 'teams:acceptInvite', { ...second, code: known.invitationCode });
  assert.equal(service.snapshot(guest).teams.length, 2);
});

test('password rotation gates resources, persists and signs out sibling sessions', async t => {
  const { owner, teamId, invoke, service, file } = await fixture(t);
  const guest = client(), sibling = client();
  await invoke(owner, 'teams:createUser', { teamId, ...identity('account'), serverIds: ['*'] });
  const login = await invoke(guest, 'auth:login', identity('account'));
  assert.equal(login.session.mustChangePassword, true);
  assert.equal(login.teams.teams.length, 0);
  await assert.rejects(invoke(guest, 'teams:switch', teamId));
  await assert.rejects(invoke(guest, 'projects:list'));
  await invoke(sibling, 'auth:login', identity('account'));
  await invoke(guest, 'auth:changePassword', { currentPassword: identity('account').password, newPassword: 'replacement-123' });
  assert.equal(service.auth(sibling).session, null);
  await invoke(guest, 'teams:switch', teamId);
  await assert.rejects(invoke(guest, 'auth:updateProfile', { uid: service.auth(owner).session.uid, displayName: 'Wrong' }));
  await invoke(guest, 'auth:updateProfile', { uid: login.session.uid, firstName: 'New', lastName: 'Name' });
  await invoke(guest, 'auth:logout');
  const reopened = new LocalCollaboration(file, vault, normalize, () => {});
  try {
    assert.equal(reopened.auth(guest).session, null);
    await assert.rejects(reopened.authenticate(guest, 'login', identity('account')));
    const auth = await reopened.authenticate(guest, 'login', { ...identity('account'), password: 'replacement-123' });
    assert.equal(auth.session.displayName, 'New Name');
    await reopened.manage(guest, 'switch', teamId);
    assert.equal(reopened.list(guest).projects.length, 1);
  } finally { reopened.db.close(); }
});

test('admin delegation is bounded by role, capabilities, modules and host scope', async t => {
  const { owner, teamId, service, join, invoke } = await fixture(t);
  const { peer: admin, uid } = await join('admin', { role: 'admin', serverIds: ['existing'], visibleModules: ['hosts'],
    permissions: ['members.invite', 'members.create', 'members.update', 'members.remove', 'server.view'] });
  const { peer: member, uid: target } = await join('member', { visibleModules: ['hosts'] });
  const ownerId = service.auth(owner).session.uid;
  await assert.rejects(invoke(admin, 'teams:removeMember', { teamId, uid: ownerId }));
  await assert.rejects(invoke(owner, 'teams:updateMember', { teamId, uid: ownerId, suspended: true }));
  await assert.rejects(invoke(member, 'teams:invite', { teamId, email: 'any@example.test' }));
  for (const changes of [{ uid }, { uid: ownerId }, { role: 'admin' }, { serverIds: ['*'] },
    { visibleModules: ['ssh'] }, { permissions: ['server.delete'] }, { permissions: ['members.update'] }]) {
    await assert.rejects(invoke(admin, 'teams:updateMember', { teamId, uid: target, ...changes }));
  }
  const changed = await invoke(admin, 'teams:updateMember', { teamId, uid: target, serverIds: ['existing'] });
  assert.equal(changed.activeTeam.role, 'admin');
  assert.equal(service.list(member).projects.length, 1);
  await invoke(admin, 'teams:removeMember', { teamId, uid: target });
  assert.equal(service.snapshot(member).teams.length, 0);
  await assert.rejects(invoke(admin, 'teams:delete', { teamId, confirmName: 'Local workspace' }));
});

test('assignments are transactional and metadata changes preserve hidden credentials', async t => {
  const { owner, service, join, invoke, update } = await fixture(t);
  const { peer, uid } = await join('editor', { permissions: ['server.update', 'server.create'] });
  assert.deepEqual(service.list(peer).projects, []);
  const assignmentChanges = [{ uid, assigned: true }];
  const project = await invoke(owner, 'projects:save', { ...saved, id: '', name: 'Private', assignmentChanges });
  const listed = service.list(peer).projects;
  assert.deepEqual(listed.map(p => p.id), [project.id]);
  assert.equal(JSON.stringify(listed).includes('do-not-return'), false);
  assert.equal(listed[0].commands, undefined);
  await invoke(peer, 'projects:save', { id: project.id, name: 'Renamed', ssh: { host: 'untrusted' }, commands: ['unapproved'] });
  const original = service.list(owner).projects.find(p => p.id === project.id);
  assert.deepEqual(original.ssh, saved.ssh);
  assert.deepEqual(original.commands, saved.commands);
  await assert.rejects(invoke(peer, 'projects:save', { ...saved, name: 'Forbidden' }));
  await assert.rejects(invoke(peer, 'projects:save', { name: 'Rollback', assignmentChanges }));
  assert.equal(service.list(owner).projects.length, 2);
  const created = await invoke(peer, 'projects:save', { name: 'Scoped' });
  assert.ok(service.list(peer).projects.some(p => p.id === created.id));
  await update(uid, { serverIds: ['*'] });
  await invoke(owner, 'projects:save', { ...project, assignmentChanges: [{ uid, assigned: false }] });
  assert.deepEqual(service.list(peer).projects.map(p => p.id).sort(), [saved.id, created.id].sort());
  await invoke(owner, 'projects:delete', created.id);
  assert.deepEqual(service.snapshot(peer).activeTeam.serverIds, [saved.id]);
});

test('direct and alternate IPC paths fail closed and use only stored connections', async t => {
  const { owner, invoke, join, started, update, registry, closed, root } = await fixture(t);
  const { peer, uid } = await join('operator', { serverIds: ['existing'], permissions: ['server.command.execute'] });
  const session = { sessionId: 'remote-1', project: { ...saved, ssh: { host: 'untrusted' } } };
  const command = { projectId: 'existing', command: 'uptime' };
  for (const key of ['terminal:start', 'server-monitoring:start', 'ftp:connect', 'projects:delete',
    'account:export', 'projects:import', 'mcp-integration:get', 'dialog:select-local-folder', 'local:list',
    'setup:setMode', 'unknown:operation', 'auth:google']) {
    await assert.rejects(invoke(peer, key, key === 'setup:setMode' ? 'cloud' : session));
  }
  await assert.rejects(invoke(peer, 'workspace:commands:run', { ...command, command: 'unapproved' }));
  assert.deepEqual(await invoke(peer, 'workspace:commands:run', command), { command: 'uptime', host: 'stored.test' });
  await update(uid, { permissions: ['server.command.execute', 'server.terminal.open', 'server.files.write', 'server.manage'], blockedCommands: ['uptime'] });
  await assert.rejects(invoke(peer, 'terminal:start', session));
  await assert.rejects(invoke(peer, 'workspace:commands:run', command));
  await update(uid, { permissions: ['server.terminal.open', 'server.files.read'], blockedCommands: [] });
  await assert.rejects(invoke(peer, 'terminal:start', { ...session, sshUserId: 'unknown' }));
  await invoke(peer, 'terminal:start', session);
  assert.equal(started[0].ssh.host, 'stored.test');
  await assert.rejects(invoke(owner, 'terminal:input:send', { sessionId: 'remote-1', input: 'x' }));
  await assert.rejects(invoke(owner, 'terminal:start', session));
  await assert.rejects(invoke(peer, 'terminal:write-file', session));
  await assert.rejects(invoke(peer, 'terminal:delete', session));
  await assert.rejects(invoke(peer, 'local:delete', { directory: root, entry: { path: path.dirname(root) } }));
  await assert.rejects(invoke(peer, 'local:mkdir', { name: 'unscoped' }));
  await assert.rejects(invoke(peer, 'terminal:download', { ...session, localDirectory: root, localPath: path.dirname(root) }));
  await invoke(peer, 'terminal:input:send', { sessionId: 'remote-1', input: 'private text' });
  assert.equal(registry.presence(owner)[0].activity, 'typing');
  assert.equal(JSON.stringify(owner.events).includes('private text'), false);
  await update(uid, { serverIds: [] });
  assert.deepEqual(closed, ['remote-1']);
  assert.equal(registry.presence(owner).length, 0);
  await assert.rejects(invoke(peer, 'terminal:input:send', { sessionId: 'remote-1', input: 'x' }));
});

test('multiple SSH tabs aggregate by account and never leak across workspace or server boundaries', async t => {
  const { owner, invoke, join, registry, closed, update } = await fixture(t);
  const { peer, uid } = await join('observer');
  const request = { sessionId: 'first', project: saved };
  await invoke(owner, 'terminal:start', request);
  await invoke(owner, 'terminal:start', { ...request, sessionId: 'second' });
  assert.deepEqual(registry.presence(peer), []);
  await update(uid, { serverIds: ['existing'] });
  assert.equal(registry.presence(peer)[0].connections, 2);
  const first = registry.links.get('first');
  registry.input(first, '\r');
  assert.equal(registry.presence(peer)[0].activity, 'executing');
  registry.idle(first);
  assert.equal(registry.presence(peer)[0].activity, '');
  await invoke(owner, 'teams:create', { name: 'Another workspace' });
  assert.deepEqual(registry.presence(peer), []);
  assert.deepEqual(closed.sort(), ['first', 'second']);
});

test('file access, monitoring and terminal grants are independent and revocation closes affected sessions', async t => {
  const { owner, invoke, join, update, closed, root, registry } = await fixture(t);
  const { peer, uid } = await join('files', { serverIds: ['existing'], permissions: ['server.files.write', 'server.monitor'] });
  const request = { project: saved, sessionId: 'transfer' };
  const file = { ...request, localPath: path.join(root, 'item.txt') };
  await assert.rejects(invoke(peer, 'terminal:start', request));
  await invoke(peer, 'ftp:connect', request);
  await invoke(peer, 'server-monitoring:start', { ...request, sessionId: 'metrics' });
  await invoke(peer, 'ftp:upload', file);
  await assert.rejects(invoke(peer, 'ftp:delete', file));
  await assert.rejects(invoke(peer, 'ftp:open', file));
  await assert.rejects(invoke(peer, 'ftp:upload', { ...file, localDirectory: root, localPath: path.dirname(root) }));
  await assert.rejects(invoke(owner, 'ftp:list', request));
  assert.deepEqual(registry.presence(owner), []);
  await update(uid, { permissions: ['server.files.read', 'server.monitor'] });
  assert.deepEqual(closed, ['transfer']);
  assert.ok(registry.links.has('metrics'));
  await update(uid, { visibleModules: ['hosts'] });
  assert.deepEqual(closed, ['transfer', 'metrics']);
  await assert.rejects(invoke(peer, 'server-monitoring:start', request));
  await update(uid, { visibleModules: [] });
  assert.deepEqual((await invoke(peer, 'projects:list')).projects, []);
  await assert.rejects(invoke(peer, 'ftp:connect', request));
});

test('failed migration and canceled authentication cannot leave a usable partial session', async t => {
  const service = new LocalCollaboration(':memory:', vault, normalize, () => {});
  t.after(() => service.db.close());
  const owner = client();
  await assert.rejects(service.authenticate(owner, 'enable', identity('owner'),
    async () => ({ projects: [saved, saved] })), /Duplicate host/);
  assert.equal(service.enabled, false);
  assert.equal(service.db.prepare('SELECT COUNT(*) AS count FROM projects').get().count, 0);
  await service.authenticate(owner, 'enable', identity('owner'), async () => ({ projects: [saved] }));
  const peer = client();
  const pending = service.authenticate(peer, 'login', identity('owner'));
  const ipc = new LocalIpc(service, new WorkspaceSessions(service, () => {}), { cleanup() {} });
  ipc.logout(peer);
  await assert.rejects(pending, /Window closed/);
  assert.equal(service.auth(peer).session, null);
});

test('revoking the inviting admin invalidates pending codes and cross-workspace direct requests', async t => {
  const { join, teamId, invoke, owner, update } = await fixture(t);
  const { peer, uid } = await join('manager', { role: 'admin' });
  const pending = await invoke(peer, 'teams:invite', { teamId, email: identity('unjoined').email });
  await update(uid, { suspended: true });
  await assert.rejects(invoke(client(), 'auth:register', { ...identity('unjoined'), code: pending.invitationCode }));
  await assert.rejects(invoke(peer, 'teams:switch', teamId));
  await update(uid, { suspended: false });
  await invoke(peer, 'teams:switch', teamId);
  const other = await invoke(owner, 'teams:create', { name: 'Private' });
  await assert.rejects(invoke(peer, 'teams:rename', { teamId: other.activeTeamId, name: 'Unrelated' }));
  await assert.rejects(invoke(peer, 'teams:invite', { teamId: other.activeTeamId, email: identity('other').email }));
  assert.equal((await invoke(owner, 'teams:list')).activeTeam.name, 'Private');
});
