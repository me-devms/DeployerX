// This fixture runs in two separate Electron processes. Neither has access
// to a real network adapter, clipboard, application profile or SSH server.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const interfaces = () => [{ name: 'Test adapter', address: '127.0.0.1', netmask: '255.0.0.0' }];
let clipboardText;

function isolate(fixture) {
  const original = fixture.require.bind(fixture);
  fixture.require = name => {
    const real = original(name);
    if (name === 'electron') return new Proxy(real, {
      get(target, key) {
        if (key === 'clipboard') return { readText: () => clipboardText, writeText: value => { clipboardText = value; } };
        return target[key];
      }
    });
    if (name !== './lan-workspace') return real;
    return {
      ...real,
      LanHost: class extends real.LanHost {
        constructor(ipc, action) { super(ipc, action, interfaces); }
        start(client, options) { return super.start(client, { ...options, port: 0 }); }
      },
      LanWindow: class extends real.LanWindow {
        constructor(client) { super(client, interfaces); }
      }
    };
  };
}

async function exercise({ main, run, until, data, testServer, BrowserWindow }) {
  const guest = process.argv[3] === 'lan-guest';
  const root = guest ? path.dirname(data) : data;
  const write = (name, value = true) => fs.writeFileSync(path.join(root, name), JSON.stringify(value));
  const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
  const waitFor = async name => {
    for (let i = 0; i < 400; i++) {
      if (fs.existsSync(path.join(root, name))) return;
      await delay(50);
    }
    throw new Error('Other installation did not reach ' + name);
  };
  const launch = async win => {
    await run(win, "showView('servers'); renderProjects()");
    await until(win, "els.projectGrid.querySelector('[data-host-action=launch]:enabled')?.offsetWidth");
    await run(win, "els.projectGrid.querySelector('[data-host-action=launch]:enabled').click()");
    await until(win, "els.connectTerminalButton.offsetWidth && !state.terminalUserPrompt");
    await run(win, "els.connectTerminalButton.click(); els.terminalUserPromptConnectButton.click()");
    await until(win, "getTerminalSession()?.connected");
  };
  await until(main, "state.setup.mode === 'offline'");
  if (guest) {
    const { link, code } = read('pairing');
    await run(main, "showView('team'); setSettingsTab('workspace')");
    await until(main, "document.querySelector('#settingsWorkspacePanel [data-join-lan]')?.offsetWidth");
    await run(main, "document.querySelector('#settingsWorkspacePanel [data-join-lan]').click()");
    await until(main, "els.topProfileMenu.classList.contains('hidden')");
    for (let i = 0; i < 150 && BrowserWindow.getAllWindows().length < 2; i++) await delay(30);
    const win = BrowserWindow.getAllWindows().find(w => w !== main);
    assert.ok(win);
    if (win.webContents.isLoading()) await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
    await until(win, "lanConnectForm.offsetWidth");
    await run(win, 'lanLink.value=' + JSON.stringify(link) + ';lanConnectForm.requestSubmit()');
    await until(win, 'localAccountForm.offsetWidth && state.setup.lan.online');
    await run(win, "localAccountSwitch.click(); localName.value='Mohit';localEmail.value='mohit@example.test';" +
      'localJoinCode.value=' + JSON.stringify(code) + ";localPassword.value=localConfirm.value='guest-private';localAccountForm.requestSubmit()");
    await until(win, "state.teams.activeTeam?.role==='member' && state.projects.length===1 && lanIndicator.offsetWidth");
    assert.equal(await run(win, 'JSON.stringify(state.projects).includes("fixture-secret")'), false);
    assert.equal(await run(win, 'state.projects[0].name'), 'LAN SSH');
    assert.equal(await run(main, "state.setup.mode==='offline' && !state.projects.length"), true);
    const saved = await run(win, "deployerx.runSavedCommand({projectId:state.projects[0].id,command:'uptime'})");
    assert.equal(saved.output, 'fixture uptime');
    await launch(win);
    await until(win, "document.querySelectorAll('#sshPresence .collab-avatar.is-live').length===2");
    await run(win, "deployerx.sendTerminalInput({sessionId:getTerminalSession().sessionId,input:'private-input'})");
    await waitFor('saw-typing');
    await run(win, "deployerx.sendTerminalInput({sessionId:getTerminalSession().sessionId,input:'\\r'})");
    await until(win, "!state.projects.length && !getTerminalSession()?.connected");
    write('revoked');
    await until(win, "state.projects.length===1");
    write('restored');
    // Loss of the host must discard the guest DOM and return to pairing.
    for (let i = 0; i < 180; i++) {
      if (await run(win, "Boolean(document.getElementById('lanRetry')?.offsetWidth && !state.projects.length && !state.auth.session)").catch(() => false)) return;
      await delay(50);
    }
    throw new Error('Guest did not return to the LAN connection prompt.');
  }

  const ssh = await testServer();
  await run(main, "setSettingsTab('members'); showView('team'); document.querySelector('.local-setup').click()");
  await until(main, "localAccountForm.offsetWidth");
  await run(main, "localName.value='Owner';localEmail.value='owner@example.test';localPassword.value=localConfirm.value='owner-pass';localAccountForm.requestSubmit()");
  await until(main, "state.teams.activeTeam?.role==='owner' && lanShare.offsetWidth");
  const record = await run(main, "deployerx.saveProject({name:'LAN SSH',commands:['uptime'],ssh:{host:'127.0.0.1',port:" +
    ssh.address().port + ",username:'demo',password:'fixture-secret'}})");
  await run(main, "deployerx.saveProject({name:'Unassigned',ssh:{host:'unused.invalid',username:'demo',password:'none'}}).then(()=>refreshProjects())");
  const invite = await run(main, "deployerx.inviteTeamMember({teamId:state.teams.activeTeamId,email:'mohit@example.test',permissions:['server.view','server.command.execute','server.terminal.open'],serverIds:[" + JSON.stringify(record.id) + "]})");
  assert.ok(invite.invitationCode);
  await run(main, 'lanShare.click()');
  await until(main, 'lanStartForm.offsetWidth && !lanStart.disabled');
  await run(main, 'lanStartForm.requestSubmit()');
  await until(main, 'lanCopy.offsetWidth && lanIndicator.offsetWidth');
  await run(main, 'lanCopy.click();lanDialog.close()');
  assert.ok(clipboardText?.startsWith('dxlan://127.0.0.1:'));
  write('pairing', { link: clipboardText, code: invite.invitationCode });
  await run(main, "showView('servers');renderProjects()");
  const target = "els.projectGrid.querySelector('[data-host-id=\"" + record.id + "\"] [data-host-action=launch]')";
  await until(main, target + '?.offsetWidth');
  await run(main, target + '.click()');
  await until(main, 'els.connectTerminalButton.offsetWidth && !state.terminalUserPrompt');
  await run(main, 'els.connectTerminalButton.click(); els.terminalUserPromptConnectButton.click()');
  await until(main, 'getTerminalSession()?.connected');
  const child = execFile(process.execPath, [process.argv[1], path.join(data, 'deployerx-accounts-test-guest'), 'lan-guest'],
    { windowsHide: true, timeout: 45000 });
  const verify = async () => {
    await until(main, "sshPresence.title.includes('Mohit · Typing')");
    assert.equal(await run(main, "sshPresence.title.includes('private-input')"), false);
    write('saw-typing');
    await until(main, "sshPresence.title.includes('Mohit · Running command')");
    const member = await run(main, "state.teams.members.find(m=>m.displayName==='Mohit').uid");
    const update = ids => run(main, 'deployerx.updateTeamMember({teamId:state.teams.activeTeamId,uid:' + JSON.stringify(member) +
      ',serverIds:' + JSON.stringify(ids) + '})');
    await update([]);
    await waitFor('revoked');
    await until(main, "document.querySelectorAll('#sshPresence .collab-avatar.is-live').length===1");
    await update([record.id]);
    await waitFor('restored');
    await run(main, 'lanIndicator.click()');
    await until(main, "lanStop.offsetWidth && lanPeers.textContent.includes('Mohit')");
    await run(main, 'lanStop.click()');
    await until(main, "lanIndicator.hidden && lanStart.offsetWidth && getTerminalSession()?.connected");
  };
  try { await Promise.all([child, verify()]); }
  finally {
    if (child.child.exitCode === null) child.child.kill();
    ssh.close();
  }
}

module.exports = { isolate, exercise };
