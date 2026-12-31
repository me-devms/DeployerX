const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LocalCollaboration } = require('./local-collaboration');
const { WorkspaceSessions } = require('./workspace-sessions');
const { LocalIpc } = require('./local-ipc');

// Real SQLite, IPC dispatcher and session registry. Only the OS keyring and
// network transport are replaced. No test can open the user's app data.
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deployerx-tenants-'));
  const db = path.join(dir, 'workspaces.sqlite');
  const vault = { encryptString: value => Buffer.from(value), decryptString: bytes => bytes.toString() };
  const stopped = [];
  const opened = [];
  const drafts = [];
  const client = () => ({ send() {}, isDestroyed: () => false });
  const primary = client();
  let service, registry, router;
  function start() {
    service = new LocalCollaboration(db, vault, input => ({ ...input, commands: input.commands || [] }),
      (sender, affected) => registry.reconcile(sender, affected));
    registry = new WorkspaceSessions(service, link => stopped.push(link.id));
    router = new LocalIpc(service, registry, {
      cleanup() {}, primary: sender => sender === primary,
      composeEmail(url) { drafts.push(new URL(url)); },
      async start(link, project) {
        opened.push(project);
        registry.connected(link);
        return { sessionId: link.id };
      }
    });
  }
  start();
  t.after(() => {
    service.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    primary, client, stopped, opened, drafts,
    get service() { return service; },
    enable: () => service.authenticate(primary, 'enable', {
      email: 'owner@company.test', password: 'first-owner-password', displayName: 'Owner', workspaceName: 'Company A'
    }, async () => ({ projects: [] })),
    call: async (sender, channel, ...args) => router.dispatch(sender, channel, args,
      () => assert.fail('Unsafe fallthrough to ' + channel)),
    restart() { service.db.close(); start(); }
  };
}

const mohit = { displayName: 'Mohit', email: 'Mohit@Gmail.com', password: 'independent-account-password' };
const host = name => ({
  name, ssh: { host: name + '.internal', password: 'secret', users: [{ id: 'u', username: 'real', password: 'secret' }] }
});

test('one authenticated email can own Freelance, accept Company A and switch without leaking hosts or sessions', async t => {
  const { primary, client, call, enable, opened, stopped, restart } = fixture(t);
  const company = (await enable()).teams.activeTeamId;
  const user = client();
  const outsider = client();
  const { session, teams } = await call(user, 'auth:register', mohit);
  assert.equal(session.email, 'mohit@gmail.com');
  assert.equal(session.provider, 'local');
  assert.deepEqual(teams.teams, []);
  assert.equal(session.passwordHash, undefined);
  await assert.rejects(call(outsider, 'auth:register', { ...mohit, email: ' mohit@GMAIL.com ' }), /exists/i);
  await call(outsider, 'auth:register', { ...mohit, email: 'elsewhere@test.example', uid: session.uid });
  const freelance = (await call(user, 'teams:create', { name: 'Freelance', ownerUid: 'forged' })).activeTeam;
  assert.equal(freelance.ownerUid, session.uid);
  assert.equal(freelance.role, 'owner');
  const personal = await call(user, 'projects:save', host('personal'));
  const companyHost = await call(primary, 'projects:save', host('company'));
  const privateHost = await call(primary, 'projects:save', host('restricted'));
  await call(primary, 'teams:rename', { teamId: company, name: 'Company A', avatar: 'CA' });
  const invite = { teamId: company, email: ' MOHIT@gmail.com ', role: 'member', serverIds: [companyHost.id],
    permissions: ['server.view', 'server.terminal.open', 'server.files.read'] };
  const sent = await call(primary, 'teams:invite', invite);
  await assert.rejects(call(primary, 'teams:invite', invite), /pending/i);
  await call(user, 'auth:logout');
  await assert.rejects(call(user, 'auth:login', { ...mohit, password: 'wrong-credential' }), /invalid/i);
  await assert.rejects(call(user, 'projects:list'));
  const login = await call(user, 'auth:login', { ...mohit, email: 'mohit@gmail.com' });
  assert.deepEqual(login.teams.teams.map(item => item.id), [freelance.id]);
  assert.equal(login.teams.invites.length, 1);
  const pending = login.teams.invites[0];
  assert.equal(pending.teamName, 'Company A');
  assert.equal(pending.avatar, 'CA');
  assert.equal(pending.serverIds, undefined);
  const accept = { teamId: company, inviteId: pending.id, uid: session.uid, role: 'owner' };
  await assert.rejects(call(user, 'teams:switch', company));
  await assert.rejects(call(outsider, 'teams:acceptInvite', accept));
  await assert.rejects(call(outsider, 'teams:switch', freelance.id));
  assert.deepEqual((await call(outsider, 'teams:list')).invites, []);
  await assert.rejects(call(user, 'teams:acceptInvite', accept), /code/i);
  const joined = await call(user, 'teams:acceptInvite', { ...accept, code: sent.invitationCode });
  assert.equal(joined.activeTeam.role, 'member');
  assert.equal(joined.activeTeam.ownerEmail, 'owner@company.test');
  assert.equal(joined.teams.length, 2);
  assert.deepEqual(joined.invites, []);
  await assert.rejects(call(user, 'teams:acceptInvite', accept));
  assert.deepEqual((await call(primary, 'teams:list')).teamInvites, []);
  const listed = (await call(user, 'projects:list')).projects;
  assert.deepEqual(listed.map(p => p.name), ['company']);
  assert.equal(JSON.stringify(listed).includes('secret'), false);
  await assert.rejects(call(user, 'projects:save', personal));
  await assert.rejects(call(user, 'projects:delete', privateHost.id));
  await assert.rejects(call(user, 'teams:rename', { teamId: company, name: 'No' }));
  await assert.rejects(call(user, 'teams:delete', { teamId: company, confirmName: 'Company A' }));
  await assert.rejects(call(user, 'terminal:start', { sessionId: 'forged', project: privateHost }));
  const pref = { teamId: company, name: 'groups', value: JSON.stringify(['Work']) };
  await call(user, 'workspace:preferences:set', pref);
  assert.equal((await call(user, 'teams:list')).preferences.groups, pref.value);
  assert.equal((await call(primary, 'teams:list')).preferences.groups, undefined);
  await call(user, 'project-local-settings:set', companyHost.id, { ftpLocalPath: 'my-files' });
  assert.equal((await call(user, 'project-local-settings:get', companyHost.id)).ftpLocalPath, 'my-files');
  assert.equal((await call(primary, 'project-local-settings:get', companyHost.id)).ftpLocalPath, '');
  await call(user, 'terminal:start', { sessionId: 'company-ssh', project: { ...personal, id: companyHost.id } });
  assert.equal(opened[0].ssh.host, 'company.internal');
  await call(primary, 'terminal:start', { sessionId: 'owner-ssh', project: companyHost });
  assert.equal((await call(user, 'local:presence')).length, 2);
  await call(user, 'teams:switch', freelance.id);
  assert.deepEqual(stopped, ['company-ssh']);
  assert.equal((await call(user, 'local:presence')).length, 0);
  assert.equal((await call(primary, 'local:presence')).length, 1);
  await assert.rejects(call(user, 'terminal:input', { sessionId: 'owner-ssh', input: 'ignored' }));
  assert.deepEqual((await call(user, 'projects:list')).projects.map(p => p.name), ['personal']);
  await assert.rejects(call(user, 'project-local-settings:get', companyHost.id));
  await assert.rejects(call(user, 'workspace:preferences:set', pref));
  assert.equal((await call(user, 'teams:list')).preferences.groups, undefined);
  assert.equal((await call(primary, 'projects:list')).projects.length, 2);
  restart();
  assert.equal((await call(user, 'auth:session')).session, null);
  const restored = (await call(user, 'auth:login', mohit)).teams;
  assert.equal(restored.lastTeamId, freelance.id);
  assert.deepEqual(restored.teams.map(team => team.role), ['owner', 'member']);
  assert.equal(restored.invites.length, 0);
  assert.deepEqual(restored.preferences, {});
  assert.equal((await call(user, 'teams:switch', company)).preferences.groups, pref.value);
});

test('new email invitations require a matching account and code, support revocation, and never grant on registration alone', async t => {
  const { primary, client, call, enable } = fixture(t);
  const teamId = (await enable()).teams.activeTeamId;
  const sent = await call(primary, 'teams:invite', { teamId, email: mohit.email, role: 'admin' });
  const inviteId = sent.teamInvites[0].id;
  const code = sent.invitationCode;
  assert.ok(code);
  const user = client();
  await assert.rejects(call(user, 'auth:register', { ...mohit, code: 'bad' }));
  const registered = await call(user, 'auth:register', mohit);
  assert.equal(registered.teams.teams.length, 0);
  assert.equal(registered.teams.invites[0].code, undefined);
  assert.ok(registered.teams.invites[0].requiresCode);
  await assert.rejects(call(user, 'teams:acceptInvite', { teamId, inviteId }));
  await assert.rejects(call(user, 'teams:acceptInvite', { teamId, inviteId, code: 'wrong' }));
  const admin = await call(user, 'teams:acceptInvite', { teamId, inviteId, code });
  assert.equal(admin.activeTeam.role, 'admin');
  await call(user, 'teams:rename', { teamId, name: 'Company A Plus', avatar: 'A+' });
  await assert.rejects(call(user, 'teams:delete', { teamId, confirmName: 'Company A Plus' }));
  await assert.rejects(call(user, 'teams:removeMember', { teamId, uid: admin.activeTeam.ownerUid }));
  const revoked = await call(primary, 'teams:invite', { teamId, email: 'future@example.test' });
  await call(primary, 'teams:revokeInvite', { teamId, inviteId: revoked.teamInvites[0].id });
  await assert.rejects(call(client(), 'auth:register', { ...mohit, email: 'future@example.test', code: revoked.invitationCode }));
  await assert.rejects(call(primary, 'teams:delete', { teamId, confirmName: 'Company A' }));
  await call(primary, 'teams:delete', { teamId, confirmName: 'Company A Plus' });
  await assert.rejects(call(user, 'projects:list'));
  assert.deepEqual((await call(user, 'teams:list')).teams, []);
});

test('invitation drafts and one-time codes are tied to a single company and authenticated recipient', async t => {
  const { primary, client, call, enable, drafts } = fixture(t);
  const teamId = (await enable()).teams.activeTeamId;
  const user = client();
  await call(user, 'auth:register', mohit);
  const invite = await call(primary, 'teams:invite', { email: mohit.email, teamId });
  const first = { teamId, inviteId: invite.teamInvites[0].id };
  await assert.rejects(call(user, 'teams:composeInvite', first));
  await call(primary, 'teams:composeInvite', first);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].protocol, 'mailto:');
  assert.equal(drafts[0].pathname, mohit.email.toLowerCase());
  assert.ok(drafts[0].searchParams.get('body').includes(invite.invitationCode));
  await call(user, 'teams:acceptInvite', { ...first, code: invite.invitationCode });
  await assert.rejects(call(primary, 'teams:composeInvite', first));
  const second = (await call(primary, 'teams:create', { name: 'Other company' })).activeTeamId;
  const next = await call(primary, 'teams:invite', { email: mohit.email, teamId: second });
  const pending = { teamId: second, inviteId: next.teamInvites[0].id };
  await assert.rejects(call(user, 'teams:acceptInvite', { ...pending, code: invite.invitationCode }));
  assert.notEqual(next.invitationCode, invite.invitationCode);
  assert.equal((await call(user, 'teams:list')).activeTeamId, teamId);
  assert.equal(drafts.length, 1);
});

test('the device MCP token cannot follow its owner or a pending read to another workspace', async t => {
  const { mainFunction } = require('./workspace-access-test-helpers');
  const vm = require('node:vm');
  const env = fixture(t);
  const { primary, enable, call, service } = env;
  const owner = await enable();
  const settings = { mode: 'offline' };
  const context = vm.createContext({
    localMode: true, mainWindow: { webContents: primary }, localService: service,
    mcpWorkspaceGeneration: 0, mcpProjectScopes: new WeakMap(),
    requireAccess: require('./local-access').requireAccess,
    readSettings: async () => settings
  });
  for (const name of ['readCurrentStore', 'normalizeMcpIntegration', 'mcpWorkspaceScope', 'currentMcpProjects', 'dispatchMcpIntegration']) {
    vm.runInContext(mainFunction(name), context);
  }
  await call(primary, 'projects:save', host('company'));
  await assert.rejects(context.currentMcpProjects(), /not connected/);
  settings.mcpIntegration = { workspaceScope: context.mcpWorkspaceScope(settings) };
  assert.equal((await context.currentMcpProjects())[0].name, 'company');
  let resume;
  const originalRead = context.readCurrentStore;
  context.readCurrentStore = async () => new Promise(resolve => { resume = resolve; });
  const pending = context.currentMcpProjects();
  await new Promise(resolve => setImmediate(resolve));
  await call(primary, 'teams:create', { name: 'Second company' });
  await call(primary, 'projects:save', host('second'));
  resume(await originalRead());
  await assert.rejects(pending, /changed/);
  context.readCurrentStore = originalRead;
  await assert.rejects(context.currentMcpProjects(), /not connected/);
  const response = await context.dispatchMcpIntegration('mcp-integration:get', () => assert.fail('Exposed another token'));
  assert.equal(response.needsBinding, true);
  assert.equal(response.token, undefined);
  await call(primary, 'teams:switch', owner.teams.activeTeamId);
  assert.equal((await context.currentMcpProjects())[0].name, 'company');
  await call(primary, 'auth:logout');
  await assert.rejects(context.currentMcpProjects(), /sign in/i);
});

test('live suspension and removal revoke session access and leave other memberships intact', async t => {
  const { primary, client, call, enable, stopped } = fixture(t);
  const teamId = (await enable()).teams.activeTeamId;
  const user = client();
  const uid = (await call(user, 'auth:register', mohit)).session.uid;
  const own = (await call(user, 'teams:create', { name: 'Own' })).activeTeamId;
  const chooser = client();
  await call(chooser, 'auth:login', mohit);
  let changed = 0;
  chooser.send = channel => { if (channel === 'local:changed') changed++; };
  const project = await call(primary, 'projects:save', host('shared'));
  const grant = { teamId, uid, role: 'member', serverIds: [project.id], permissions: ['server.terminal.open'] };
  const snapshot = await call(primary, 'teams:invite', { ...grant, email: mohit.email });
  await call(user, 'teams:acceptInvite', { teamId, inviteId: snapshot.teamInvites[0].id, code: snapshot.invitationCode });
  await call(user, 'terminal:start', { sessionId: 'suspended-ssh', project });
  await call(primary, 'teams:updateMember', { ...grant, suspended: true });
  assert.deepEqual(stopped, ['suspended-ssh']);
  await assert.rejects(call(user, 'teams:switch', teamId));
  await assert.rejects(call(user, 'projects:list'));
  await call(primary, 'teams:updateMember', { ...grant, suspended: false });
  await call(user, 'teams:switch', teamId);
  changed = 0;
  await call(primary, 'teams:removeMember', { uid, teamId });
  assert.ok(changed, 'A chooser without an active team must refresh after removal');
  assert.deepEqual((await call(user, 'teams:list')).teams.map(t => t.id), [own]);
  await assert.rejects(call(user, 'teams:switch', teamId));
  assert.equal((await call(user, 'teams:switch', own)).activeTeam.role, 'owner');
});
