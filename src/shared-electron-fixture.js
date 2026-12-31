const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { setTimeout: delay } = require('node:timers/promises');

const inbox = [];
function isolate(fixture) {
  const original = fixture.require.bind(fixture);
  fixture.require = name => {
    const real = original(name);
    if (name !== './workspace-sharing') return real;
    return { ...real, WorkspaceHost: class extends real.WorkspaceHost {
      constructor(ipc, handler) {
        super(ipc, handler, {}, async mail => { inbox.push(mail); });
      }
    } };
  };
}

async function exercise({ main, data, run, until, testServer }) {
  const guest = process.argv[3] === 'shared-guest';
  const js = code => run(main, code);
  const wait = code => until(main, code);
  await wait("state.setup.mode==='offline'");
  await js("setSettingsTab('members');showView('team');document.querySelector('.local-setup').click()");
  await wait("localAccountForm.offsetWidth");
  await js((guest
    ? "localName.value='Mohit'; localEmail.value='mohit@example.test'; localTeamName.value='Freelance';"
    : "localName.value='Owner'; localEmail.value='owner@example.test'; localTeamName.value='Company A';") +
    "localPassword.value=localConfirm.value='local-password';localAccountForm.requestSubmit()");
  await wait("state.teams.activeTeam?.role==='owner'");
  await js("showView('team');setSettingsTab('workspace')");
  await wait('sharedJoinSettings.offsetWidth');
  if (guest) {
    const email = fs.readFileSync(path.join(path.dirname(data), 'inbox.txt'), 'utf8');
    const code = email.match(/One-time code: ([\w-]+)/)[1];
    const address = email.match(/Workspace address: (\S+)/)[1];
    await js('sharedJoinSettings.click()');
    await wait('sharedJoinForm.offsetWidth');
    await js('sharedJoinForm.elements.origin.value=' + JSON.stringify(address) + ';sharedJoinForm.elements.code.value=' +
      JSON.stringify(code) + ';sharedJoinForm.requestSubmit()');
    await wait("els.workspaceInvitesModal.querySelector('[data-accept-invite]')?.offsetWidth");
    await js("els.workspaceInvitesModal.querySelector('[data-accept-invite]').click()");
    await wait("state.teams.activeTeam?.name==='Company A' && state.projects.length===1");
    assert.equal(await js('state.projects[0].name'), 'Assigned SSH');
    assert.equal(await js("JSON.stringify(state.projects).includes('fixture-secret')"), false);
    assert.equal(await js("state.teams.teams.length"), 2);
    await js("switchWorkspace(state.teams.teams.find(t=>t.name==='Freelance').id,els.topWorkspaceButton)");
    await wait("state.teams.activeTeam?.name==='Freelance' && !state.projects.length");
    await js("deployerx.logout().then(()=>location.reload())").catch(() => {});
    await delay(750);
    await wait("document.getElementById('localAccountForm')?.offsetWidth");
    await js("localEmail.value='mohit@example.test';localPassword.value='local-password';localAccountForm.requestSubmit()");
    await wait("document.querySelectorAll('#workspaceChoices button').length===2 && sharedJoinChoice.offsetWidth");
    await js("Array.from(document.querySelectorAll('#workspaceChoices button')).find(b=>b.innerText.includes('Company A')).click()");
    await wait("els.projectGrid.querySelector('[data-host-action=launch]:enabled')?.offsetWidth");
    await js("els.projectGrid.querySelector('[data-host-action=launch]:enabled').click()");
    await wait("els.connectTerminalButton.offsetWidth && !state.terminalUserPrompt");
    await js("els.connectTerminalButton.click(); els.terminalUserPromptConnectButton.click()");
    await wait("getTerminalSession()?.connected");
    await js("deployerx.sendTerminalInput({sessionId:getTerminalSession().sessionId,input:'hello'})");
    await wait("!state.projects.length && !getTerminalSession()?.connected && !state.teams.activeTeamId");
    await wait("document.querySelectorAll('#workspaceChoices button').length===1");
    assert.equal(await js("workspaceChoices.innerText.includes('Company A')"), false);
    return;
  }
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  await js("sharedHostSettings.click()");
  await wait("sharingConfig.offsetWidth");
  await js("sharingHostForm.elements.origin.value='http://127.0.0.1:" + port + "';sharingHostForm.elements.port.value=" + port +
    ";sharingHostForm.elements.host.value='smtp.example.test';sharingHostForm.elements.from.value='owner@example.test';" +
    "sharingHostForm.elements.password.value='private-smtp-setting';sharingHostForm.elements.user.value='owner@example.test';sharingToggle.click()");
  await wait('state.teams.activeTeam.published && !sharingDialog.open');
  assert.equal(await js("JSON.stringify(state.teams).includes('private-smtp-setting')"), false);
  const ssh = await testServer();
  const project = await js("deployerx.saveProject({name:'Assigned SSH',ssh:{host:'127.0.0.1',port:" +
    ssh.address().port + ",username:'demo',password:'fixture-secret'}})");
  await js("deployerx.saveProject({name:'Unassigned',ssh:{host:'not-used.invalid',username:'demo',password:'none'}}).then(()=>refreshProjects())");
  await js("deployerx.inviteTeamMember({teamId:state.teams.activeTeamId,email:'mohit@example.test',permissions:['server.view','server.terminal.open'],serverIds:[" +
    JSON.stringify(project.id) + "]}).then(applyTeamSnapshot)");
  await wait("state.teams.teamInvites[0]?.delivery==='sent'");
  assert.equal(inbox[0].to.address, 'mohit@example.test');
  fs.writeFileSync(path.join(data, 'inbox.txt'), inbox[0].text);
  const child = execFile(process.execPath, [process.argv[1], path.join(data, 'deployerx-accounts-test-guest'), 'shared-guest'],
    { windowsHide: true, timeout: 50000 });
  async function revoke() {
    for (let i = 0; i < 400; i++) {
      if (await js("deployerx.localPresence().then(users=>users.some(p=>p.displayName==='Mohit' && p.activity==='typing'))")) {
        await js("deployerx.removeTeamMember({teamId:state.teams.activeTeamId,uid:state.teams.members.find(m=>m.displayName==='Mohit').uid})");
        return;
      }
      await delay(60);
    }
    throw new Error('No remote typing activity.');
  }
  try { await Promise.all([child, revoke()]); }
  finally {
    if (child.child.exitCode === null) child.child.kill();
    ssh.close();
  }
}

module.exports = { isolate, exercise };
