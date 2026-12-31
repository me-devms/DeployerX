const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const tls = require('node:tls');
const nodemailer = require('nodemailer');
const { setTimeout: delay } = require('node:timers/promises');
const { LocalCollaboration } = require('./local-collaboration');
const { WorkspaceSessions } = require('./workspace-sessions');
const { LocalIpc } = require('./local-ipc');
const { SharedDesktop } = require('./shared-workspace-client');
const { WorkspaceHost, transportInput } = require('./workspace-sharing');
const { fileConnectionFor } = require('./local-access');
const { sharingOrigin, smtpSender } = require('./workspace-mail');

const owner = { displayName: 'Owner', email: 'owner@company.test', password: 'owner-password', workspaceName: 'Company A' };
const mohit = { displayName: 'Mohit', email: ' Mohit@GMAIL.com ', password: 'mohit-password', workspaceName: 'Freelance' };
const member = { email: 'mohit@gmail.com', role: 'member', permissions: ['server.view', 'server.terminal.open'] };

test('shared file sessions select the saved account for the requested protocol', () => {
  const saved = {
    id: 'example',
    ssh: { host: 'shell.test', users: [{ id: 'shell', username: 'ops' }] },
    ftp: { host: 'files.test', users: [{ id: 'files', username: 'publisher' }] }
  };
  for (const protocol of ['ftp', 'sftp']) {
    const input = transportInput('ftp:connect', {
      protocol, sshUserId: 'shell', ftpUserId: 'files', project: { id: saved.id, ftp: { host: 'ignored.test' } }
    });
    assert.deepEqual(input.project, { id: saved.id });
    assert.equal(input.protocol, protocol);
    const project = fileConnectionFor(saved, input);
    assert.equal(project.ssh.username, protocol === 'sftp' ? 'ops' : undefined);
    assert.equal(project.ftp.username, protocol === 'ftp' ? 'publisher' : undefined);
  }
  assert.throws(() => fileConnectionFor(saved, { protocol: 'ftp', ftpUserId: 'shell' }));
});
const codeOf = text => text.match(/One-time code: ([\w-]+)/)[1];

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await delay(10);
  }
  assert.fail('Timed out waiting for a workspace update.');
}

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}

async function desktop(t, credentials, sender) {
  const probe = net.createServer();
  const port = await listen(probe);
  await new Promise(resolve => probe.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  const events = [], starts = [], stops = [], inbox = [];
  const client = { isDestroyed: () => false, send: (...args) => events.push(args) };
  const vault = { encryptString: s => Buffer.from(s), decryptString: data => data.toString() };
  const service = new LocalCollaboration(':memory:', vault, project => ({ ...project, commands: project.commands || [] }),
    (from, affected) => { desktop.reconcile(); registry.reconcile(from, affected); });
  const registry = new WorkspaceSessions(service, link => stops.push(link.id));
  const ipc = new LocalIpc(service, registry, {
    primary: window => window === client, cleanup() {},
    async start(link, project) {
      starts.push(project);
      registry.connected(link);
      link.client.send('terminal:event', { sessionId: link.id, type: 'connected' });
      return { sessionId: link.id };
    }
  });
  const host = new WorkspaceHost(ipc, action => {
    assert.equal(action, 'terminal:input');
    return true;
  }, { port, origin }, sender || (async mail => { inbox.push(mail); }));
  const desktop = new SharedDesktop(ipc, host);
  const call = async (channel, ...args) => desktop.dispatch(client, channel, args, () => assert.fail('Unexpected native action'));
  const enabled = await service.authenticate(client, 'enable', credentials, async () => ({ projects: [] }));
  const id = enabled.teams.activeTeamId;
  const share = (teamId = id, enabled = true) => call('sharing:toggle', { teamId, enabled });
  const invite = (overrides = {}) => call('teams:invite', { teamId: id, ...member, ...overrides });
  t.after(async () => {
    desktop.release(client);
    host.close();
    await delay(10);
    service.db.close();
  });
  return { client, events, starts, stops, inbox, origin, id, share, invite, call, desktop, host, service, registry };
}

test('two independent computers receive mail, verify the mailbox, switch and revoke a running SSH session', async t => {
  const company = await desktop(t, owner);
  const laptop = await desktop(t, mohit);
  const other = await desktop(t, { ...mohit, email: 'elsewhere@example.test' });
  const { call } = laptop;
  const personal = await call('projects:save', { name: 'Personal' });
  const first = await company.call('projects:save', { name: 'Company SSH', ssh: { host: 'real.test', password: 'host-secret' } });
  const second = await company.call('projects:save', { name: 'Unassigned' });
  await company.share();
  const { origin } = company;
  const queued = await company.invite({ serverIds: [first.id] });
  assert.equal(queued.teamInvites[0].code, undefined);
  assert.equal(queued.invitationCode, undefined);
  await until(() => company.inbox.length === 1);
  const mail = company.inbox[0];
  assert.equal(mail.to.address, member.email);
  assert.match(mail.text, /Company A/);
  assert.ok(mail.text.includes(origin));
  const code = codeOf(mail.text);
  await assert.rejects(other.call('sharing:link', { origin, code, email: member.email }), /code/);
  const linked = await call('sharing:link', { origin, code });
  assert.deepEqual(linked.teams.map(t => t.name), ['Freelance']);
  const pending = linked.invites[0];
  assert.equal(pending.teamName, 'Company A');
  assert.equal(pending.requiresCode, false);
  await assert.rejects(call('teams:switch', pending.teamId));
  const joined = await call('teams:acceptInvite', { teamId: pending.teamId, inviteId: pending.id, role: 'owner' });
  assert.equal(joined.activeTeam.role, 'member');
  assert.equal(joined.activeTeam.remote, true);
  assert.equal(joined.invites.length, 0);
  assert.equal(joined.activeTeam.uid, linked.activeTeam.uid);
  const hosts = await call('projects:list');
  assert.deepEqual(hosts.projects.map(p => p.name), ['Company SSH']);
  assert.ok(!JSON.stringify(hosts).includes('host-secret'));
  await assert.rejects(call('terminal:start', { sessionId: 'bad', project: second }));
  await assert.rejects(call('projects:delete', first.id));
  await assert.rejects(call('teams:rename', { teamId: pending.teamId, name: 'No permission' }));
  await assert.rejects(call('teams:invite', { teamId: pending.teamId, email: 'other@example.test' }));
  const socket = laptop.desktop.state(laptop.client).active.socket;
  for (const action of ['local:list', 'auth:session', 'teams:delete', 'teams:createUser', 'terminal:download', 'projects:export'])
    await assert.rejects(socket.call(action, {}, company.id));
  await assert.rejects(socket.call('projects:list', {}, laptop.id));
  await call('terminal:start', { sessionId: 'remote', project: { id: first.id, ssh: { host: 'forged.test' } } });
  assert.equal(company.starts[0].ssh.host, 'real.test');
  assert.equal(company.starts[0].ssh.password, 'host-secret');
  assert.ok(laptop.events.some(([channel]) => channel === 'terminal:event'));
  assert.equal((await company.call('local:presence'))[0].displayName, 'Mohit');
  await call('workspace:preferences:set', { teamId: pending.teamId, name: 'groups', value: '["work"]' });
  await call('teams:switch', laptop.id);
  await until(() => company.stops.includes('remote'));
  assert.deepEqual((await call('projects:list')).projects.map(p => p.id), [personal.id]);
  await call('teams:switch', pending.teamId);
  await call('auth:logout');
  const unlinked = await call('auth:register', { ...mohit, email: 'someone-else@test.example' });
  assert.deepEqual(unlinked.teams.teams, []);
  assert.deepEqual(unlinked.teams.linkedHosts, []);
  await call('auth:logout');
  const login = await call('auth:login', mohit);
  assert.deepEqual(login.teams.teams.map(t => t.name), ['Company A', 'Freelance']);
  assert.equal(login.teams.lastTeamId, pending.teamId);
  assert.equal(login.teams.activeTeamId, '');
  const restored = await call('teams:switch', pending.teamId);
  assert.equal(restored.preferences.groups, '["work"]');
  await call('terminal:start', { sessionId: 'second', project: { id: first.id } });
  const actor = (await company.call('teams:list')).members.find(m => m.email === member.email);
  await company.call('teams:removeMember', { teamId: company.id, uid: actor.uid });
  await until(async () => !(await call('teams:list')).activeTeam);
  assert.ok(company.stops.includes('second'));
  assert.deepEqual((await call('teams:list')).teams.map(t => t.name), ['Freelance']);
  await assert.rejects(call('projects:list'));
  await assert.rejects(call('teams:switch', pending.teamId));
});

test('one address discovers only published invitations, with fresh email verification for a second computer', async t => {
  const company = await desktop(t, owner);
  const { origin } = company;
  const one = await desktop(t, mohit);
  const two = await desktop(t, mohit);
  await company.share();
  await company.invite({ role: 'admin', permissions: ['server.view', 'server.manage', 'members.view', 'members.invite', 'workspace.settings.update'] });
  const code = codeOf(company.inbox[0].text);
  const linked = await one.call('sharing:link', { origin, code });
  await assert.rejects(two.call('sharing:link', { origin, code }), /code/);
  const [invite] = linked.invites;
  await one.call('teams:acceptInvite', { teamId: invite.teamId, inviteId: invite.id });
  await one.call('teams:rename', { teamId: invite.teamId, name: 'Company A', avatar: 'CA' });
  assert.equal((await company.call('teams:list')).activeTeam.avatar, 'CA');
  await one.call('teams:invite', { teamId: invite.teamId, ...member, permissions: ['server.view'], email: 'colleague@test.example' });
  assert.equal(company.inbox[1].to.address, 'colleague@test.example');
  await two.call('sharing:code', { origin });
  await two.call('sharing:code', { origin });
  assert.equal(company.inbox.length, 3);
  const connected = await two.call('sharing:link', { origin, code: codeOf(company.inbox[2].text) });
  assert.equal(connected.teams[1].role, 'admin');
  assert.ok(!connected.teams[1].permissions.includes('server.manage'));
  const internal = (await company.call('teams:create', { name: 'Private' })).activeTeamId;
  await company.invite({ teamId: internal });
  const next = (await company.call('teams:create', { name: 'Company B' })).activeTeamId;
  await company.share(next);
  const sent = await company.invite({ teamId: next });
  await until(async () => (await two.call('teams:list')).invites.length);
  assert.deepEqual((await two.call('teams:list')).invites.map(i => i.teamName), ['Company B']);
  await company.call('teams:revokeInvite', { teamId: next, inviteId: sent.teamInvites[0].id });
  await until(async () => !(await two.call('teams:list')).invites.length);
  await company.call('teams:switch', company.id);
  await company.share(company.id, false);
  await until(async () => !(await one.call('teams:list')).activeTeam);
  assert.equal((await two.call('teams:list')).teams.length, 1);
});

test('a same-email local password account cannot prevent or inherit verified remote access', async t => {
  const company = await desktop(t, owner);
  const laptop = await desktop(t, mohit);
  const impostor = { isDestroyed: () => false, send() {} };
  const local = (action, input) => company.desktop.dispatch(impostor, action, [input]);
  const claimed = await local('auth:register', { ...mohit, displayName: 'Other local account' });
  const original = await company.invite();
  const pending = original.teamInvites[0];
  assert.ok(original.invitationCode);
  await company.share();
  await company.call('sharing:resend', { teamId: company.id, inviteId: pending.id });
  assert.deepEqual(local('teams:list').invites, []);
  await assert.rejects(local('teams:acceptInvite', { teamId: company.id, inviteId: pending.id, code: original.invitationCode }));
  const remote = await laptop.call('sharing:link', { origin: company.origin, code: codeOf(company.inbox[0].text) });
  assert.equal(remote.invites.length, 1);
  await laptop.call('teams:acceptInvite', { teamId: remote.invites[0].teamId, inviteId: remote.invites[0].id });
  const member = (await company.call('teams:list')).members.find(m => m.email === 'mohit@gmail.com');
  assert.notEqual(member.uid, claimed.session.uid);
  assert.equal(member.displayName, 'Mohit');
  assert.deepEqual(local('teams:list').teams, []);
  await assert.rejects(local('teams:switch', company.id));
});

test('a host outage clears remote data, then retry restores only current memberships and forget revokes the device', async t => {
  const company = await desktop(t, owner);
  const laptop = await desktop(t, mohit);
  await company.share();
  await company.invite();
  const { origin } = company;
  const { call } = laptop;
  const remote = await call('sharing:link', { origin, code: codeOf(company.inbox[0].text) });
  const pending = remote.invites[0];
  await call('teams:acceptInvite', { teamId: pending.teamId, inviteId: pending.id });
  company.host.close();
  await until(async () => !(await call('teams:list')).activeTeam);
  await assert.rejects(call('projects:list'));
  await call('auth:logout');
  const login = await call('auth:login', mohit);
  assert.deepEqual(login.teams.teams.map(t => t.name), ['Freelance']);
  assert.equal(login.teams.linkedHosts[0].online, false);
  await company.host.resume();
  assert.equal((await call('sharing:retry')).teams.length, 2);
  await call('sharing:forget', { origin });
  assert.equal(company.service.db.prepare('SELECT COUNT(*) AS n FROM shared_devices').get().n, 0);
  assert.deepEqual((await call('teams:list')).linkedHosts, []);
});

test('an existing member gets only the explicitly enabled workspace and keeps their original preferences', async t => {
  const company = await desktop(t, owner);
  const laptop = await desktop(t, mohit);
  const user = { isDestroyed: () => false, send() {} };
  const local = async (action, input) => company.desktop.dispatch(user, action, [input]);
  const uid = (await local('auth:register', mohit)).session.uid;
  const teamId = company.id;
  const personal = (await local('teams:create', { name: 'Private local' })).activeTeamId;
  const invite = await company.invite();
  await local('teams:acceptInvite', { teamId, inviteId: invite.teamInvites[0].id, code: invite.invitationCode });
  await local('workspace:preferences:set', { teamId, name: 'groups', value: '["Before"]' });
  await company.share();
  await local('teams:switch', personal);
  await local('sharing:toggle', { teamId: personal, enabled: true });
  const { origin } = company;
  await laptop.call('sharing:code', { origin });
  assert.equal(company.inbox.length, 0);
  await assert.rejects(local('sharing:member', { teamId, uid, enabled: true }));
  await company.call('sharing:member', { teamId, uid, enabled: true });
  const linked = await laptop.call('sharing:link', { origin, code: codeOf(company.inbox[0].text) });
  assert.deepEqual(linked.teams.map(team => team.name), ['Freelance', 'Company A']);
  const selected = await laptop.call('teams:switch', linked.teams[1].id);
  assert.equal(selected.preferences.groups, '["Before"]');
  const socket = laptop.desktop.state(laptop.client).active.socket;
  await assert.rejects(socket.call('select', {}, personal));
  assert.ok(!JSON.stringify(await socket.call('directory')).includes('Private local'));
  await company.share(teamId, false);
  await until(async () => (await laptop.call('teams:list')).teams.length === 1);
  assert.equal((await laptop.call('teams:list')).linkedHosts[0].online, true);
  await company.share(teamId);
  await until(async () => (await laptop.call('teams:list')).teams.length === 2);
  await laptop.call('teams:switch', linked.teams[1].id);
  await company.call('sharing:member', { teamId, uid, enabled: false });
  await until(async () => !(await laptop.call('teams:list')).activeTeam);
  await assert.rejects(socket.call('select', {}, teamId));
  assert.equal((await local('teams:switch', teamId)).preferences.groups, '["Before"]');
});

test('delivery failure is visible, resend replaces the code, expired or revoked invitations cannot link a computer', async t => {
  const inbox = [];
  const company = await desktop(t, owner, async mail => {
    inbox.push(mail);
    if (inbox.length === 1) throw new Error('SMTP unavailable');
  });
  const laptop = await desktop(t, mohit);
  await company.share();
  const invitation = (await company.invite()).teamInvites[0];
  await until(async () => (await company.call('teams:list')).teamInvites[0].delivery === 'failed');
  const payload = { teamId: company.id, inviteId: invitation.id };
  await company.call('sharing:resend', payload);
  await until(async () => (await company.call('teams:list')).teamInvites[0].delivery === 'sent');
  const link = mail => laptop.call('sharing:link', { origin: company.origin, code: codeOf(mail.text) });
  await assert.rejects(link(inbox[0]), /code/);
  company.service.db.exec('UPDATE mailbox_codes SET expires=0');
  await assert.rejects(link(inbox[1]), /code/);
  await laptop.call('sharing:code', { origin: company.origin });
  await company.call('teams:revokeInvite', payload);
  await assert.rejects(link(inbox[2]), /code/);
  assert.throws(() => sharingOrigin('http://company.test'));
  assert.throws(() => sharingOrigin('https://user:secret@company.test'));
  assert.throws(() => sharingOrigin('https://company.test/other'));
  assert.throws(() => smtpSender({ from: 'user@local.test,other@local.test', host: 'smtp.test', smtpPort: 587 }));
});

test('automatic invitation goes through Nodemailer to a loopback SMTP inbox', async t => {
  const received = [];
  const sink = net.createServer(socket => {
    socket.write('220 test SMTP\r\n');
    let buffer = '', data = false;
    socket.on('data', chunk => {
      buffer += chunk.toString();
      while (buffer.includes('\r\n')) {
        const line = buffer.slice(0, buffer.indexOf('\r\n'));
        buffer = buffer.slice(line.length + 2);
        if (data && line !== '.') { received.push(line); continue; }
        data = line === 'DATA';
        if (line === 'QUIT') return socket.end('221 Bye\r\n');
        socket.write(data ? '354 Continue\r\n' : '250 OK\r\n');
      }
    });
  });
  const port = await listen(sink);
  t.after(() => sink.close());
  const transport = nodemailer.createTransport({ host: '127.0.0.1', port, ignoreTLS: true, socketTimeout: 3000 });
  const company = await desktop(t, owner, mail => transport.sendMail({ ...mail, from: 'owner@company.test' }));
  await company.share();
  await company.invite();
  await until(async () => (await company.call('teams:list')).teamInvites[0].delivery === 'sent');
  const raw = received.join('\n');
  assert.match(raw, /To: mohit@gmail.com/);
  assert.match(raw, /Company A/);
  assert.match(raw, /One-time code/);
});

test('the production SMTP sender negotiates STARTTLS and a TLS proxy carries the device handshake', async t => {
  const { execFileSync } = require('node:child_process');
  const gitSSL = require('node:path').join(process.env.LOCALAPPDATA || '', 'Programs/Git/usr/bin/openssl.exe');
  const binary = process.platform === 'win32' && require('node:fs').existsSync(gitSSL) ? gitSSL : 'openssl';
  let pem;
  try {
    pem = execFileSync(binary, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-keyout', '-', '-out', '-', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'],
    { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (error.code === 'ENOENT') return t.skip('OpenSSL CLI is required for the ephemeral TLS certificate.');
    throw error;
  }
  if (!tls.setDefaultCACertificates) return t.skip('Requires a Node version with process-local CA configuration.');
  const cert = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)[0];
  const original = tls.getCACertificates();
  tls.setDefaultCACertificates([cert]);
  t.after(() => tls.setDefaultCACertificates(original));
  const secureContext = tls.createSecureContext({ key: pem, cert });
  const received = [];
  function greet(socket) {
    let buffer = '', data = false;
    function read(chunk) {
      buffer += chunk.toString();
      while (buffer.includes('\r\n')) {
        const line = buffer.slice(0, buffer.indexOf('\r\n'));
        buffer = buffer.slice(line.length + 2);
        if (line.startsWith('EHLO ')) { socket.write('250-localhost\r\n250 ' + (socket.encrypted ? 'OK' : 'STARTTLS') + '\r\n'); continue; }
        if (line === 'STARTTLS') {
          socket.off('data', read);
          socket.write('220 Ready\r\n');
          return greet(new tls.TLSSocket(socket, { isServer: true, secureContext }));
        }
        if (line === 'QUIT') return socket.end('221 Bye\r\n');
        assert.ok(socket.encrypted);
        if (data && line !== '.') { received.push(line); continue; }
        data = line === 'DATA';
        socket.write(data ? '354 Continue\r\n' : '250 OK\r\n');
      }
    }
    socket.on('data', read);
  }
  const smtp = net.createServer(socket => { socket.write('220 Test inbox\r\n'); greet(socket); });
  const smtpPort = await listen(smtp);
  const company = await desktop(t, owner);
  const laptop = await desktop(t, mohit);
  const proxy = tls.createServer({ key: pem, cert }, socket => {
    const upstream = net.connect(company.host.config.port, '127.0.0.1');
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.pipe(upstream).pipe(socket);
  });
  const origin = 'https://127.0.0.1:' + await listen(proxy);
  t.after(() => { smtp.close(); proxy.close(); });
  company.host.sender = undefined;
  Object.assign(company.host.config, { origin, smtpPort, host: '127.0.0.1', from: 'owner@company.test' });
  await company.share();
  await company.invite();
  await until(async () => (await company.call('teams:list')).teamInvites[0].delivery === 'sent');
  const linked = await laptop.call('sharing:link', { origin, code: codeOf(received.join('\n')) });
  assert.equal(linked.invites[0].teamName, 'Company A');
  const invite = linked.invites[0];
  const joined = await laptop.call('teams:acceptInvite', { teamId: invite.teamId, inviteId: invite.id });
  assert.equal(joined.activeTeam.origin, origin);
});
