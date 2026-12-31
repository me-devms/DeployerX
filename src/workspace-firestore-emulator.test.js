// Runs only against a private, disposable emulator. No production data or credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const vm = require('node:vm');
const { accessHarness, mainFunction } = require('./workspace-access-test-helpers');
const { googleGrantId } = require('./google-workspace-access');
const { ADMIN_DEFAULT_PERMISSIONS } = require('./workspace-permissions');

test('Firestore access saves and authorization matrix', { timeout: 90000 }, async (t) => {
  const java = [
    process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'),
    'C:/Program Files/Android/Android Studio/jbr/bin/java.exe'
  ].find(candidate => candidate && fs.existsSync(candidate)) || 'java';
  const jar = process.env.FIRESTORE_EMULATOR_JAR || path.join(os.homedir(), '.cache/firebase/emulators/cloud-firestore-emulator-v1.22.0.jar');
  assert.ok(fs.existsSync(jar), 'Install the Firestore emulator or set FIRESTORE_EMULATOR_JAR.');
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const projectId = 'demo-deployerx-access';
  const child = spawn(java, ['-jar', jar, '--host', '127.0.0.1', '--port', String(port),
    '--project_id', projectId, '--rules', path.join(__dirname, '..', 'firestore.rules')],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', data => { output = (output + data).slice(-8000); });
  child.stderr.on('data', data => { output = (output + data).slice(-8000); });
  t.after(async () => {
    if (child.exitCode !== null) return;
    const closed = once(child, 'close');
    child.kill();
    await closed;
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { clearInterval(poll); reject(new Error(`Emulator startup timed out: ${output}`)); }, 30000);
    const finish = error => { clearTimeout(timer); clearInterval(poll); error ? reject(error) : resolve(); };
    const poll = setInterval(() => {
      if (output.includes('Dev App Server is now running')) finish();
      else if (child.exitCode !== null) finish(new Error(`Emulator exited: ${output}`));
    }, 100);
    child.once('error', finish);
  });
  let actor = 'owner';
  const identities = new Map();
  const token = uid => {
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const claims = identities.get(uid) || { email: uid + '@example.test', email_verified: true, firebase: { sign_in_provider: 'password' } };
    return `${encode({alg:'none',typ:'JWT'})}.${encode({sub:uid,user_id:uid,aud:projectId,iss:`https://securetoken.google.com/${projectId}`,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,...claims})}.`;
  };
  const harness = accessHarness({ requireAuthSession: async () => ({ uid: actor }) });
  const base = `http://127.0.0.1:${port}/v1/projects/${projectId}/databases/(default)/documents`;
  async function request(segments, options = {}, uid = actor) {
    const pairs = Object.entries(options.query || {}).flatMap(([key, value]) =>
      (Array.isArray(value) ? value : [value]).map(item => [key, String(item)]));
    const query = new URLSearchParams(pairs).toString();
    const response = await fetch(`${base}/${segments.join('/')}${query ? `?${query}` : ''}`, {
      method: options.method || 'GET', body: options.body,
      headers: { Authorization: `Bearer ${uid === 'seed' ? 'owner' : token(uid)}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
    const body = response.status === 204 ? {} : await response.json();
    if (!response.ok) throw Object.assign(new Error(body.error?.message || `HTTP ${response.status}`), { status: response.status });
    return body;
  }
  harness.context.firestoreFetch = request;
  harness.context.getDoc = async segments => {
    try { return harness.context.fromFirestoreDocument(await request(segments)); }
    catch (error) { if (error.status === 404) return null; throw error; }
  };
  const memberPath = uid => ['teams', 'workspace', 'members', uid];
  const access = (extra = {}) => ({role:'member', permissions:['server.view'], blockedCommands:[], visibleModules:['*'], serverIds:['*'], suspended:false, ...extra});
  async function seed(segments, data) {
    return request(segments, {method:'PATCH', body:JSON.stringify(harness.context.toFirestoreDocument(data))}, 'seed');
  }
  async function writeAs(uid, segments, data) {
    return request(segments, {method:'PATCH', body:JSON.stringify(harness.context.toFirestoreDocument(data))}, uid);
  }
  // Each device has its own settings and IPC handlers. Only the identity provider
  // and local storage are simulated. Reads, queries and commits use real rules.
  function device(uid, email, provider = 'google.com', verified = true) {
    identities.set(uid, { email, email_verified: verified, firebase: { sign_in_provider: provider } });
    const auth = { uid, email, provider, emailVerified: verified, idToken: token(uid) };
    let settings = { mode: 'cloud', auth, activeTeamId: '', activeTeamUid: '' };
    const instance = accessHarness({
      cloudUnlock: {}, requireAuthSession: async () => settings.auth,
      readSettings: async () => settings, writeSettings: async next => (settings = next),
      firestoreBaseUrl: async () => base,
      firestoreFetch: (segments, options) => request(segments.map(encodeURIComponent), options, uid),
      fetchJson: async (url, options) => {
        assert.ok([base + ':commit', base + ':runQuery'].includes(url));
        const res = await fetch(url, options);
        const body = await res.json();
        if (!res.ok) throw Object.assign(new Error(body.error?.message), { status: res.status });
        return body;
      },
      firebaseAuthRequest: async name => {
        assert.equal(name, 'accounts:lookup');
        return { users: [{ email, emailVerified: verified, providerUserInfo: [{ providerId: 'google.com' }] }] };
      },
      cacheTeamSnapshot: async () => {}, deriveWorkspaceKey: () => 'test',
      isRecoverableCloudDataError: error => [400, 403].includes(error.status),
      createId: () => 'manual-invite', prepareCloudProjectForRead: project => project
    });
    for (const name of ['getDoc', 'listCollection', 'runFirestoreQuery', 'queryUserMemberships', 'readUserProfile',
      'writeUserProfile', 'syncInviteInboxDocument', 'teamSnapshot', 'emptyTeamSnapshot', 'publicSession',
      'lookupAuthUser', 'finishCloudAuth', 'ensureActiveTeamUnlocked', 'readCloudStoreForMember']) {
      vm.runInContext(mainFunction(name), instance.context);
    }
    return { ...instance, auth, signIn: () => instance.context.finishCloudAuth(auth) };
  }
  await seed(['teams','workspace'], {ownerUid:'owner', secretSeed:'emulator-only', name:'Test'});
  await seed(memberPath('owner'), {uid:'owner', ...access({role:'owner'})});
  await seed(memberPath('target'), {uid:'target', id:'target', displayName:'Existing user', email:'target@example.test', ...access()});
  await t.test('owner saves access on a legacy member without deleting its stored id or profile fields', async () => {
    await harness.call('teams:updateMember', {uid:'target', ...access({serverIds:['server-a'], permissions:['server.view','server.update']})});
    const saved = await harness.context.getDoc(memberPath('target'));
    assert.equal(saved.id, 'target');
    assert.equal(saved.displayName, 'Existing user');
    assert.deepEqual(Array.from(saved.serverIds), ['server-a']);
  });
  await t.test('owner saves access on a member without an id field', async () => {
    await seed(memberPath('no-id'), {uid:'no-id', displayName:'New format', ...access()});
    await harness.call('teams:updateMember', {uid:'no-id', ...access({serverIds:[]})});
    const raw = await request(memberPath('no-id'));
    assert.equal('id' in raw.fields, false);
    assert.equal(raw.fields.displayName.stringValue, 'New format');
  });
  await seed(memberPath('viewer'), {uid:'viewer', ...access({serverIds:['server-a']})});
  for (const name of ['templates', 'workspaceControlRecords']) {
    await t.test(`only the workspace owner can list and remove legacy ${name} during cleanup`, async () => {
      const collection = ['teams', 'workspace', name];
      const record = [...collection, 'old'];
      await seed(record, { id: 'old' });
      await assert.rejects(() => request(collection, {}, 'viewer'), {status:403});
      await assert.rejects(() => request(record, {method:'DELETE'}, 'viewer'), {status:403});
      await assert.rejects(() => writeAs('owner', record, { id: 'changed' }), {status:403});
      await assert.rejects(() => writeAs('owner', [...collection, 'new'], { id: 'new' }), {status:403});
      assert.equal((await request(collection, {}, 'owner')).documents.length, 1);
      await request(record, {method:'DELETE'}, 'owner');
    });
  }
  await seed(memberPath('editor'), {uid:'editor', ...access({permissions:['server.view','server.update'], serverIds:['server-a']})});
  await seed(memberPath('none'), {uid:'none', ...access({serverIds:[]})});
  await seed(memberPath('suspended'), {uid:'suspended', ...access({role:'admin',permissions:ADMIN_DEFAULT_PERMISSIONS,suspended:true})});
  for (const id of ['server-a','server-b']) await seed(['teams','workspace','projects',id], {id,name:id});
  for (const [label, uid, method, id, allowed] of [
    ['viewer reads assigned server','viewer','GET','server-a',true],
    ['viewer cannot read other server','viewer','GET','server-b',false],
    ['viewer cannot edit','viewer','PATCH','server-a',false],
    ['viewer cannot delete','viewer','DELETE','server-a',false],
    ['editor edits assigned server','editor','PATCH','server-a',true],
    ['editor cannot edit other server','editor','PATCH','server-b',false],
    ['editor cannot delete','editor','DELETE','server-a',false],
    ['no-server member cannot read','none','GET','server-a',false],
    ['suspended admin cannot read','suspended','GET','server-a',false],
    ['stranger cannot read','stranger','GET','server-a',false]
  ]) await t.test(label, async () => {
    const action = () => request(['teams','workspace','projects',id], {method, ...(method==='PATCH' ? {body:JSON.stringify(harness.context.toFirestoreDocument({id,name:'Updated'}))} : {})},uid);
    if (allowed) await action(); else await assert.rejects(action, {status:403});
  });
  await t.test('members cannot edit access, self-promote, or change owner access', async () => {
    await assert.rejects(() => writeAs('viewer', memberPath('target'), {uid:'target', ...access()}), {status:403});
    await assert.rejects(() => writeAs('viewer', memberPath('viewer'), {uid:'viewer', ...access({role:'admin',permissions:ADMIN_DEFAULT_PERMISSIONS})}), {status:403});
    await assert.rejects(() => writeAs('owner', memberPath('owner'), {uid:'owner', ...access()}), {status:403});
  });
  await seed(memberPath('manager'), {uid:'manager', ...access({role:'admin',permissions:['server.view','members.view','members.update'],visibleModules:['hosts'],serverIds:['server-a'],blockedCommands:['reboot']})});
  await seed(memberPath('managed'), {uid:'managed', ...access({visibleModules:['hosts'],serverIds:['server-a'],blockedCommands:['reboot']})});
  for (const [label,extra,allowed] of [
    ['delegated admin saves access within their grants',{},true],
    ['delegated admin cannot expand permissions',{permissions:['server.view','server.delete']},false],
    ['delegated admin cannot expand modules',{visibleModules:['*']},false],
    ['delegated admin cannot expand servers',{serverIds:['*']},false],
    ['delegated admin cannot remove inherited command blocks',{blockedCommands:[]},false],
    ['delegated admin cannot promote without permission',{role:'admin'},false]
  ]) await t.test(label, async () => {
    const data={uid:'managed',...access({visibleModules:['hosts'],serverIds:['server-a'],blockedCommands:['reboot'],...extra})};
    if (allowed) await writeAs('manager',memberPath('managed'),data);
    else await assert.rejects(() => writeAs('manager',memberPath('managed'),data),{status:403});
  });
  await t.test('changing an existing admin requires admin management permission even when demoting', async () => {
    await seed(memberPath('managed'), {uid:'managed', ...access({role:'admin',visibleModules:['hosts'],serverIds:['server-a'],blockedCommands:['reboot']})});
    await assert.rejects(() => writeAs('manager',memberPath('managed'), {uid:'managed', ...access({visibleModules:['hosts'],serverIds:['server-a'],blockedCommands:['reboot']})}),{status:403});
  });
  await t.test('ownerUid protects an owner with a stale member role', async () => {
    await seed(memberPath('owner'), {uid:'owner',...access()});
    await seed(memberPath('full-admin'), {uid:'full-admin',...access({role:'admin',permissions:ADMIN_DEFAULT_PERMISSIONS})});
    await assert.rejects(() => writeAs('full-admin',memberPath('owner'), {uid:'owner',...access({suspended:true})}),{status:403});
    await assert.rejects(() => request(memberPath('owner'),{method:'DELETE'},'full-admin'),{status:403});
  });
  await t.test('legacy admin defaults agree with the app while explicit empty permissions stay denied', async () => {
    await seed(memberPath('legacy-admin'), {uid:'legacy-admin',role:'admin'});
    await seed(memberPath('empty-admin'), {uid:'empty-admin',...access({role:'admin',permissions:[]})});
    await request(['teams','workspace','projects','server-a'],{},'legacy-admin');
    await assert.rejects(() => request(['teams','workspace','projects','server-a'],{},'empty-admin'),{status:403});
  });
  await t.test('suspension and scope changes take effect on the next server request', async () => {
    actor='owner';
    await harness.call('teams:updateMember',{uid:'editor',...access({permissions:['server.view','server.update'],serverIds:['server-a'],suspended:true})});
    await assert.rejects(() => request(['teams','workspace','projects','server-a'],{},'editor'),{status:403});
    await harness.call('teams:updateMember',{uid:'editor',...access({permissions:['server.view','server.update'],serverIds:[],suspended:false})});
    await assert.rejects(() => request(['teams','workspace','projects','server-a'],{},'editor'),{status:403});
    await harness.call('teams:updateMember',{uid:'editor',...access({permissions:['server.view','server.update'],serverIds:['server-a'],suspended:false})});
    await request(['teams','workspace','projects','server-a'],{},'editor');
  });
  await t.test('new users can finish the required password change without changing access or injecting id', async () => {
    await seed(memberPath('new-user'),{uid:'new-user',email:'new-user@example.test',...access({mustChangePassword:true})});
    actor='new-user';
    await assert.rejects(() => request(['teams','workspace','projects','server-a']),{status:403});
    Object.assign(harness.context,{
      firebaseAuthRequest:async () => ({idToken:'test-only'}),
      normalizeAuthSession:auth => auth,
      writeSettings:async () => {}
    });
    await harness.call('auth:changePassword',{currentPassword:'temporary-test',newPassword:'new-password-test'});
    const raw=await request(memberPath('new-user'));
    assert.equal(raw.fields.mustChangePassword.booleanValue,false);
    assert.equal('id' in raw.fields,false);
    assert.equal(raw.fields.role.stringValue,'member');
    await request(['teams','workspace','projects','server-a']);
  });

  const teamId = 'studio';
  const grant = { teamId, role: 'member', permissions: ['server.view'], blockedCommands: ['reboot'],
    serverIds: ['first'], visibleModules: ['hosts'] };
  const owner = device('founder', 'founder@example.test', 'password');
  const mohit = device('mohit', 'Mohit.Test@gmail.com');
  const email = 'mohit.test@gmail.com';
  const grantId = googleGrantId(teamId, email);
  const grantPath = ['teams', teamId, 'invites', grantId];
  const inboxPath = ['inviteInboxes', email, 'items', grantId];
  const membership = uid => ['teams', teamId, 'members', uid];
  const project = id => ['teams', teamId, 'projects', id];
  await seed(['teams', teamId], { name: 'Studio', ownerUid: 'founder', secretSeed: 'emulator-only' });
  await seed(membership('founder'), { uid: 'founder', email: owner.auth.email, ...access({ role: 'owner' }) });
  await seed(['users','founder'], { uid: 'founder', teams: [{ teamId, name: 'Studio', role: 'owner' }] });
  await seed(project('first'), { id: 'first', name: 'First host' });
  await seed(project('second'), { id: 'second', name: 'Restricted' });
  await seed(['teams','personal'], { name: 'Personal', ownerUid: 'mohit' });
  await seed(['teams','personal','members','mohit'], { uid: 'mohit', ...access({ role: 'owner' }) });
  await seed(['users','mohit'], { uid: 'mohit', teams: [{teamId:'personal',name:'Personal',role:'owner'}] });
  await t.test('a Google grant saves both the canonical access and discovery entry, once', async () => {
    const result = await owner.call('teams:invite', { ...grant, email: '  Mohit.Test@Gmail.com  ' });
    assert.equal(result.teamInvites[0].accessMethod, 'google');
    assert.equal(result.teamInvites[0].id, grantId);
    assert.equal((await mohit.context.getDoc(inboxPath)).accessMethod, 'google');
    await assert.rejects(owner.call('teams:invite', { ...grant, email }), /pending/);
    await assert.rejects(owner.call('teams:invite', { ...grant, email, role: 'owner' }), /Member or Admin/);
    await assert.rejects(owner.call('teams:invite', { ...grant, email, serverIds: undefined }), /permissions and hosts/);
  });
  const tryClaim = (client, patch = {}) => client.context.commitCloudInvitations(client.auth, [
    { path: membership(client.auth.uid), data: {
      uid: client.auth.uid, email, emailLower: email, acceptedInviteId: grantId, accessMethod: 'google',
      role: grant.role, permissions: grant.permissions, serverIds: grant.serverIds,
      visibleModules: grant.visibleModules, blockedCommands: grant.blockedCommands, ...patch
    } },
    { path: grantPath, data: { status: 'accepted', acceptedBy: client.auth.uid }, merge: true }
  ]);
  await t.test('wrong email, unverified, and linked Google accounts using a password cannot consume a grant', async () => {
    const wrong = device('wrong', 'mohittest@gmail.com');
    const unverified = device('unverified', email, 'google.com', false);
    const password = device('password', email, 'password');
    const login = await password.signIn();
    assert.equal(login.session.provider, 'password');
    assert.equal(login.teams.teams.length, 0);
    assert.equal(login.teams.invites[0].accessMethod, 'google');
    await assert.rejects(password.call('teams:acceptInvite', {teamId, inviteId: grantId}), /Google account/);
    for (const client of [wrong, unverified, password]) await assert.rejects(tryClaim(client), {status:403});
    await assert.rejects(unverified.context.getDoc(inboxPath), {status:403});
    await assert.rejects(wrong.context.getDoc(grantPath), {status:403});
  });
  await t.test('direct writes cannot bypass atomic consumption or change the owner-assigned scope', async () => {
    const member = { uid: 'mohit', email, emailLower: email, ...grant, acceptedInviteId: grantId, accessMethod: 'google' };
    await assert.rejects(writeAs('mohit', membership('mohit'), member), {status:403});
    await assert.rejects(mohit.context.commitCloudInvitations(mohit.auth, [
      { path: grantPath, data: { status:'accepted', acceptedBy:'mohit' }, merge:true }
    ]), {status:403});
    for (const expansion of [{role:'admin'}, {accessMethod:'manual'}, {serverIds:['*']}, {permissions:['server.view','server.delete']},
      {blockedCommands:[]}, {visibleModules:['*']}]) await assert.rejects(tryClaim(mohit, expansion), {status:403});
    assert.equal((await mohit.context.getDoc(grantPath)).status, 'pending');
  });
  await t.test('two laptops sign in automatically, keep personal workspaces and see only the assigned server', async () => {
    const laptop = device('mohit', mohit.auth.email);
    const logins = await Promise.all([mohit.signIn(), laptop.signIn()]);
    for (const { teams } of logins) {
      assert.equal(teams.cloudError, '', JSON.stringify(teams));
      assert.deepEqual(Array.from(teams.teams, team => team.id).sort(), ['personal', 'studio']);
      assert.equal(teams.invites.length, 0);
      assert.equal(teams.activeTeam.role, 'member');
      assert.deepEqual(Array.from(teams.activeTeam.serverIds), ['first']);
    }
    assert.equal((await mohit.context.getDoc(grantPath)).status, 'accepted');
    assert.equal(await mohit.context.getDoc(inboxPath), null);
    assert.equal((await mohit.context.readUserProfile('mohit')).teams.length, 2);
    const hosts = await mohit.call('projects:list');
    assert.deepEqual(Array.from(hosts.projects, item => item.id), ['first']);
    await assert.rejects(mohit.context.getDoc(project('second')), {status:403});
    await assert.rejects(request(project('first'), {method:'DELETE'}, 'mohit'), {status:403});
    await assert.rejects(owner.call('teams:invite', { ...grant, email }), /already a member/);
    const claims = identities.get('mohit');
    try {
      identities.set('mohit', { ...claims, firebase:{sign_in_provider:'password'} });
      await assert.rejects(mohit.context.getDoc(project('first')), {status:403});
      identities.set('mohit', { ...claims, email:'changed@gmail.com' });
      await assert.rejects(mohit.context.getDoc(project('first')), {status:403});
    } finally {
      identities.set('mohit', claims);
    }
  });
  await t.test('suspension, removal and revocation survive subsequent Google logins and stale inbox copies', async () => {
    await owner.call('teams:updateMember', { ...grant, uid:'mohit', suspended:true });
    assert.equal((await mohit.signIn()).teams.teams.some(team => team.id === teamId), false);
    await assert.rejects(mohit.context.getDoc(project('first')), {status:403});
    await assert.rejects(owner.call('teams:invite', { ...grant, email }), /already a member/);
    await request(membership('mohit'), {method:'DELETE'}, 'founder');
    await assert.rejects(tryClaim(mohit), {status:403});
    await owner.call('teams:invite', { ...grant, email });
    const stale = await mohit.context.getDoc(inboxPath);
    await owner.call('teams:revokeInvite', {teamId, inviteId:grantId});
    await seed(inboxPath, stale);
    assert.equal((await mohit.signIn()).teams.teams.some(team => team.id === teamId), false);
    assert.equal(await mohit.context.getDoc(membership('mohit')), null);
  });
  await t.test('a running client picks up a new scoped admin grant without any acceptance call', async () => {
    const admin = device('admin2', 'admin2@gmail.com');
    assert.equal((await admin.signIn()).teams.teams.length, 0);
    await owner.call('teams:invite', { ...grant, role:'admin', email:admin.auth.email, serverIds:[] });
    const result = await admin.call('teams:incomingInvites');
    assert.equal(result.teams.activeTeam.role, 'admin');
    assert.equal(result.invites.length, 0);
    assert.equal((await admin.call('projects:list')).projects.length, 0);
    await assert.rejects(admin.call('teams:invite', { ...grant, email:'new@gmail.com' }), /permission/);
  });
  await t.test('non-Gmail users keep their manual invitation and get the same atomic role protections', async () => {
    const invited = device('invited', 'invitee@example.test', 'password');
    await owner.call('teams:invite', { ...grant, email:invited.auth.email });
    const login = await invited.signIn();
    assert.equal(login.teams.teams.length, 0);
    assert.equal(login.teams.invites.length, 1);
    const accepted = await invited.call('teams:acceptInvite', { teamId, inviteId:'manual-invite', role:'owner' });
    assert.equal(accepted.activeTeam.role, 'member');
    await assert.rejects(invited.call('teams:acceptInvite', {teamId, inviteId:'manual-invite'}), /no longer/);
  });
  await t.test('a delegated admin can assign Gmail within their own scope and loses pending authority on suspension', async () => {
    const manager = device('inviter', 'inviter@example.test', 'password');
    const guest = device('guest', 'guest@gmail.com');
    const delegation = { ...grant, role:'admin', permissions:['members.view', 'members.invite', 'server.view'] };
    await seed(membership('inviter'), { uid:'inviter', ...delegation, email:manager.auth.email });
    await seed(['users','inviter'], { uid:'inviter', teams:[{teamId, name:'Studio', role:'admin'}] });
    for (const extra of [{serverIds:['second']}, {role:'admin'}, {permissions:['server.delete']}, {blockedCommands:[]}]) {
      await assert.rejects(manager.call('teams:invite', { ...grant, email:guest.auth.email, ...extra }), /cannot grant/);
    }
    await manager.call('teams:invite', { ...grant, email:guest.auth.email });
    await owner.call('teams:updateMember', { ...delegation, uid:'inviter', suspended:true });
    const blocked = await guest.signIn();
    assert.equal(blocked.teams.teams.length, 0);
    assert.equal(await guest.context.getDoc(membership('guest')), null);
    await owner.call('teams:updateMember', { ...delegation, uid:'inviter', suspended:false });
    const allowed = await guest.signIn();
    assert.equal(allowed.teams.activeTeam?.id, teamId, JSON.stringify(allowed.teams));
    assert.deepEqual(Array.from(allowed.teams.activeTeam.serverIds), ['first']);
  });
  await t.test('a simultaneous owner revocation aborts the whole commit, including the profile change', async () => {
    const revoked = device('revoked', 'revoked@gmail.com');
    const inviteId = googleGrantId(teamId, revoked.auth.email);
    await owner.call('teams:invite', { ...grant, email: revoked.auth.email });
    const commit = revoked.context.commitCloudInvitations;
    revoked.context.commitCloudInvitations = async (...args) => {
      await owner.call('teams:revokeInvite', {teamId, inviteId});
      return commit(...args);
    };
    const login = await revoked.signIn();
    assert.equal(login.teams.teams.length, 0);
    assert.equal(await revoked.context.getDoc(membership('revoked')), null);
    assert.equal((await revoked.context.readUserProfile('revoked')).teams?.length || 0, 0);
  });
});
