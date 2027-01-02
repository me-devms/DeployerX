// Exercise the actual preload, IPC dispatcher, SQLite store and renderer in a
// disposable Electron profile. Never run the desktop startup/installer hooks.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');

if (!process.versions.electron) {
  const test = require('node:test');
  async function scenario(t, mode) {
    const data = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'deployerx-accounts-test-'));
    t.after(() => fs.rmSync(data, { recursive: true, force: true, maxRetries: 8 }));
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const exec = require('node:util').promisify(require('node:child_process').execFile);
    await exec(require('electron'), [__filename, data, mode], { windowsHide: true, timeout: 90000, env });
  }
  test('local collaboration in isolated Electron windows with real SSH transport', t => scenario(t, 'local'));
  test('LAN sharing across two Electron installations with independent SSH shells', t => scenario(t, 'lan-host'));
  test('email sharing across two Electron installations, chooser, SSH and revocation', t => scenario(t, 'shared-host'));
} else {
  const { app, BrowserWindow } = require('electron');
  app.disableHardwareAcceleration();
  const data = process.argv[2];
  assert.ok(path.basename(data).startsWith('deployerx-accounts-test-'));
  fs.mkdirSync(path.join(data, 'deployerx', 'session'), { recursive: true });
  app.setPath('appData', data);
  const errors = [];
  app.on('web-contents-created', (_, client) => client.on('console-message', ({ level, message, lineNumber }) => {
    if (level === 'error') errors.push(lineNumber + ' ' + message);
  }));
  BrowserWindow.prototype.show = function () {}; // collaborator windows also stay hidden
  const filename = path.join(__dirname, 'main.js');
  const source = fs.readFileSync(filename, 'utf8');
  const start = source.indexOf('app.whenReady().then(async () => {');
  const end = source.indexOf("app.on('window-all-closed'", start);
  assert.ok(start > 0 && end > start);
  const Module = require('node:module');
  const fixture = new Module(filename, module);
  fixture.filename = filename;
  fixture.paths = module.paths;
  const network = process.argv[3]?.startsWith('lan-') ? require('./lan-electron-fixture')
    : process.argv[3]?.startsWith('shared-') && require('./shared-electron-fixture');
  if (network) network.isolate(fixture);
  fixture._compile(source.slice(0, start) + source.slice(end) + '\n' +
    'module.exports = async () => { await ensureStore(); await writeSettings({ setupComplete:true, mode:"offline" });' +
    'initializeLocalWorkspaces(await readSettings()); createWindow({show:false}); await mainWindowLoadPromise; return mainWindow; };', filename);
  app.whenReady().then(async () => {
    if (network) {
      await network.exercise({ main: await fixture.exports(), data, run, until, testServer, BrowserWindow });
      assert.deepEqual(errors, []);
      app.exit(0);
      return;
    }
    const server = await testServer();
    const owner = await fixture.exports();
    await exercise(owner, server, () => BrowserWindow.getAllWindows().find(w => w !== owner));
    assert.deepEqual(errors, []);
    server.close();
    app.exit(0);
  }).catch(error => {
    console.error(error.stack, errors);
    app.exit(1);
  });
}

async function testServer() {
  const { Server } = require('ssh2');
  const { privateKey } = require('node:crypto').generateKeyPairSync('rsa', {
    modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }
  });
  let nextLogin = 0;
  const server = new Server({ hostKeys: [privateKey] }, client => {
    const login = ++nextLogin;
    let shells = 0;
    client.on('error', () => {});
    client.on('authentication', ctx => {
      if (ctx.method === 'password' && ctx.username === 'demo' && ctx.password === 'fixture-secret') ctx.accept();
      else ctx.reject(['password']);
    });
    client.on('session', accept => {
      const session = accept();
      session.on('pty', accept => accept());
      session.on('shell', (accept, reject) => {
        if (shells === 2) return reject();
        const stream = accept();
        server.shellLogins.push(login);
        shells++;
        stream.once('close', () => shells--);
        stream.on('data', data => {
          if (data.toString().includes('DeployerXReady')) stream.write('\x1b]1337;DeployerXReady\x07ready');
          else stream.write(data);
        });
      });
      session.on('exec', (accept, reject, info) => {
        if (info.command !== 'uptime') return reject();
        const stream = accept();
        stream.write('fixture uptime');
        stream.exit(0);
        stream.end();
      });
    });
  });
  server.shellLogins = [];
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return server;
}

const run = (win, js) => win.webContents.executeJavaScript(js);
async function until(win, js) {
  for (let i = 0; i < 160; i++) {
    if (await run(win, 'Boolean(' + js + ')')) return;
    await delay(50);
  }
  throw new Error('Timed out waiting for ' + js + ' ' + await run(win,
    "JSON.stringify([state.setup.mode, state.currentView, state.teams.teams.length,state.teams.activeTeam?.role, state.activeProject?.name, state.projects.map(p=>p.name),getTerminalSession()?.status,document.querySelector('#localAccountError').innerText,document.querySelector('#setupModal').innerText.slice(0,400)])"));
}

async function exercise(owner, server, otherWindow) {
  const port = server.address().port;
  await until(owner, "state.setup.mode === 'offline'");
  const profile = require('electron').app.getPath('userData');
  const store = path.join(profile, 'projects.json');
  fs.writeFileSync(store, JSON.stringify({
    projects: [{ id: 'legacy', name: 'Before', ssh: { host: 'stored.test', username: 'demo', password: 'before-secret' } }],
    untouched: true
  }));
  await run(owner, "setSettingsTab('members'); showView('team'); document.querySelector('.local-setup').click()");
  await until(owner, "document.querySelector('#localAccountForm').offsetWidth");
  await run(owner, "localName.value='Owner'; localEmail.value='owner@example.test'; localPassword.value=localConfirm.value='owner-password'; localAccountForm.requestSubmit()");
  await until(owner, "state.teams.activeTeam?.role === 'owner' && state.projects[0]?.id === 'legacy' && els.setupModal.classList.contains('hidden')");
  assert.deepEqual(JSON.parse(fs.readFileSync(store)), { projects: [], localWorkspaces: true, untouched: true });
  assert.equal(fs.readFileSync(path.join(profile, 'workspaces.sqlite')).includes('before-secret'), false);
  assert.equal(await run(owner, 'state.projects[0].ssh.password'), 'before-secret');
  await run(owner, "deployerx.deleteProject('legacy').then(() => refreshProjects())");
  const member = await run(owner, "(async () => { const snap=await deployerx.createTeamUser({teamId: state.teams.activeTeamId, email:'mohit@example.test', displayName:'Mohit',password:'temporary-password',permissions:['server.view','server.terminal.open','server.command.execute']}); applyTeamSnapshot(snap);return snap.members.find(m=>m.role==='member').uid; })()");
  await run(owner, 'openCreateModal()');
  assert.equal(await run(owner, 'hostAssignmentList.querySelectorAll("input:enabled").length'), 1);
  await run(owner, "els.modalProjectName.value='Loopback SSH';hostAssignmentList.querySelector('input:enabled').click();" +
    "hostCommands.value='uptime';els.projectModalNextButton.click();els.modalSshHost.value='127.0.0.1';" +
    "els.modalSshPort.value=" + port + ";els.modalSshUsername.value='demo';els.modalSshPassword.value='fixture-secret';" +
    "els.projectModalSaveButton.click()");
  await until(owner, "state.projects[0]?.name === 'Loopback SSH' && els.projectModal.classList.contains('hidden')");
  const id = await run(owner, 'state.projects[0].id');
  assert.ok(id);
  await run(owner, "openProject(state.projects[0].id).then(()=>openEditModal())");
  assert.equal(await run(owner, "hostAssignmentList.querySelector('input:enabled').checked"), true);
  await run(owner, 'els.projectModalCancelButton.click()');
  await run(owner, 'deployerx.openLocalWindow()');
  const guest = otherWindow();
  await until(guest, "state.setup.mode === 'local' && localAccountForm.offsetWidth");
  await run(guest, "localEmail.value='mohit@example.test'; localPassword.value='temporary-password'; localAccountForm.requestSubmit()");
  await until(guest, "localAccountForm.dataset.mode === 'temporary'");
  await run(guest, "localTemporary.value='temporary-password';localPassword.value=localConfirm.value='member-password';localAccountForm.requestSubmit()");
  await until(guest, "state.teams.teams.length === 1 && !state.auth.session.mustChangePassword");
  if (!await run(guest, '!!state.teams.activeTeamId')) await run(guest, "document.querySelector('#workspaceChoices button').click()");
  await until(guest, "state.projects.length === 1 && document.querySelector('.host-access')");
  assert.equal(await run(guest, "JSON.stringify(state.projects).includes('fixture-secret')"), false);
  assert.equal(await run(guest, "activeWorkspaceCanUseServer('server.files.read',state.projects[0].id)"), false);
  for (const assigned of [false, true]) {
    await run(owner, "openEditModal();hostAssignmentList.querySelector('input:enabled').click();" +
      "els.projectModalNextButton.click();els.projectModalSaveButton.click()");
    await until(owner, "els.projectModal.classList.contains('hidden')");
    await until(guest, 'state.projects.length === ' + Number(assigned));
  }
  assert.equal(await run(guest, 'state.projects[0].id'), id);
  const command = await run(guest, "deployerx.runSavedCommand({projectId:state.projects[0].id,command:'uptime'})");
  assert.equal(command.output, 'fixture uptime');
  for (const win of [owner, guest]) {
    await run(win, "showView('servers'); renderProjects()");
    await until(win, "els.projectGrid.querySelector('[data-host-action=launch]:enabled')?.offsetWidth");
    await run(win, "els.projectGrid.querySelector('[data-host-action=launch]:enabled').click()");
    await until(win, "els.connectTerminalButton.offsetWidth && !state.terminalUserPrompt");
    await run(win, "els.connectTerminalButton.click(); els.terminalUserPromptConnectButton.click()");
    await until(win, "state.currentView === 'project' && getTerminalSession()?.connected");
  }
  await until(owner, "document.querySelectorAll('#sshPresence .collab-avatar.is-live').length===2");
  await until(guest, "document.querySelectorAll('#sshPresence .collab-avatar.is-live').length===2");
  const [ownerLogin, guestLogin] = server.shellLogins;
  assert.notEqual(ownerLogin, guestLogin, 'Collaborators have separate SSH connections');
  for (const count of [2, 3, 4]) {
    await run(owner, 'els.terminalNewTabButton.click()');
    await until(owner, `getTerminalTabs().length === ${count} && getTerminalSession()?.connected && getTerminalSession().output.includes('ready')`);
  }
  assert.equal(server.shellLogins[2], ownerLogin, 'Plus opens a second PTY without a new login');
  assert.notEqual(server.shellLogins[3], ownerLogin, 'A server shell limit falls back to a separate login');
  assert.equal(server.shellLogins[4], server.shellLogins[3], 'Further tabs reuse the new connection');
  await run(owner, 'deployerx.stopTerminal(getTerminalSession().sessionId)');
  await run(owner, 'deployerx.stopTerminal(getTerminalTabs()[2].sessionId)');
  await run(owner, 'deployerx.stopTerminal(getTerminalTabs()[0].sessionId)');
  await run(owner, "activateTerminalTab(getTerminalTabs()[1].tabId); terminal.input('still-running')");
  await until(owner, "getTerminalSession().connected && getTerminalSession().output.includes('still-running')");
  assert.equal(await run(guest, "getTerminalSession().output.includes('still-running')"), false);
  await run(guest, "deployerx.sendTerminalInput({sessionId:getTerminalSession().sessionId,input:'test-only'})");
  await until(owner, "sshPresence.title.includes('Mohit · Typing')");
  await run(guest, "deployerx.sendTerminalInput({sessionId:getTerminalSession().sessionId,input:'\\r'})");
  await until(owner, "sshPresence.title.includes('Mohit · Running command')");
  assert.equal(await run(owner, "sshPresence.title.includes('test-only')"), false);
  await run(owner, "deployerx.updateTeamMember({teamId:state.teams.activeTeamId,uid:'"+member+"',suspended:true})");
  await until(guest, "state.projects.length === 0 && !state.teams.activeTeamId");
  await until(owner, "document.querySelectorAll('#sshPresence .collab-avatar.is-live').length===1");
  await run(owner, "deployerx.stopTerminal(getTerminalSession().sessionId)");
  await until(owner, "sshPresence.hidden");
  await exerciseSwitching(owner, guest);
}

async function exerciseSwitching(owner, guest) {
  // An independent account signs up with no code and creates a private workspace.
  const login = "localEmail.value='freelance@example.test'; localPassword.value='personal-pass';";
  const signOut = async () => {
    const loaded = require('node:events').once(guest.webContents, 'did-finish-load');
    await run(guest, 'void logout(false)');
    await loaded;
    await until(guest, 'localAccountForm.offsetWidth && localAccountForm.dataset.mode === "login"');
  };
  await signOut();
  await run(guest, "localAccountSwitch.click(); localName.value='Freelancer';" + login +
    'localConfirm.value=localPassword.value; localAccountForm.requestSubmit()');
  await until(guest, 'workspaceNewChoice.offsetWidth');
  await run(guest, "workspaceNewChoice.click(); els.workspaceCreateName.value='Freelance'; els.workspaceCreateForm.requestSubmit()");
  await until(guest, "state.teams.activeTeam?.name==='Freelance'");
  await run(guest, "saveProject({name:'Private',ssh:{host:'example.test',username:'demo',password:'dummy'}}).then(()=>refreshProjects())");
  await signOut();

  await run(owner, "setSettingsTab('workspace'); showView('team'); editWorkspaceIdentity.click();" +
    "workspaceDisplayName.value='Company A'; workspaceAvatar.value='CA'; workspaceIdentityForm.requestSubmit()");
  await until(owner, "state.teams.activeTeam?.avatar === 'CA'");
  await run(owner, "openAddWorkspaceUserModal(); els.addWorkspaceUserNextButton.click();" +
    "els.addWorkspaceUserEmail.value='freelance@example.test'; els.addWorkspaceUserNextButton.click();" +
    "els.addWorkspaceUserAllServers.click(); els.addWorkspaceUserNextButton.click(); els.addWorkspaceUserSubmitButton.click()");
  await until(owner, 'document.querySelector("#draftLocalInvite")?.offsetWidth');
  const code = await run(owner, 'document.querySelector("#collaborationDetail code").textContent');
  await run(owner, 'collaborationDialog.close()');

  await run(guest, login + 'localAccountForm.requestSubmit()');
  await until(guest, 'document.querySelector("#workspaceSetupInvites [data-join-code]")?.offsetHeight');
  assert.equal(await run(guest, "document.querySelectorAll('.workspace-choice').length"), 1);
  assert.equal(await run(guest, 'state.projects.length'), 0);
  await run(guest, 'document.querySelector("#workspaceSetupInvites [data-join-code]").value=' + JSON.stringify(code) +
    ';document.querySelector("#workspaceSetupInvites [data-accept-invite]").click()');
  await until(guest, "state.teams.activeTeam?.role==='member' && state.projects[0]?.name==='Loopback SSH'");
  assert.equal(await run(guest, 'state.projects.length'), 1);
  assert.equal(await run(guest, 'activeWorkspaceCanCreateServer()'), false);
  await run(guest, "els.topWorkspaceSelect.value=state.teams.teams.find(t=>t.name==='Freelance').id;" +
    "els.topWorkspaceSelect.dispatchEvent(new Event('change', {bubbles:true}))");
  await until(guest, "state.teams.activeTeam?.role==='owner' && state.projects[0]?.name==='Private'");
  assert.equal(await run(guest, 'state.projects.length'), 1);

  await signOut();
  await run(guest, login + 'localAccountForm.requestSubmit()');
  await until(guest, 'workspaceChoices.children.length === 2');
  assert.match(await run(guest, 'workspaceChoices.firstElementChild.innerText'), /Freelance[\s\S]*Owner[\s\S]*Last used/);
  assert.match(await run(guest, 'workspaceChoices.lastElementChild.innerText'), /Company A[\s\S]*Member/);
  assert.equal(await run(guest, 'state.teams.invites.length'), 0);
}
