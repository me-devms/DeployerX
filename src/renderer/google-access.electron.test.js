// Run with Electron using a disposable profile. No sign-in, network or system credentials.
if (process.type === 'renderer') {
  const { contextBridge } = require('electron');
  const session = { uid: 'mohit', email: 'mohit.test@gmail.com', provider: 'google.com', emailVerified: true };
  const workspace = {
    id: 'studio', name: 'Studio', role: 'member', serverIds: ['first'], visibleModules: ['*'],
    permissions: ['server.view'], blockedCommands: []
  };
  const teams = { teams: [workspace], activeTeamId: workspace.id, activeTeam: workspace, invites: [] };
  let sent;
  let incoming;
  contextBridge.exposeInMainWorld('deployerx', {
    getSetup: async () => ({ mode: 'cloud', setupComplete: true, firebase: { configured: false } }),
    selectFirebaseConfig: async () => ({ firebase: { configured: true, googleConfigured: true } }),
    loginWithGoogle: async () => ({ session, teams }),
    listProjects: async () => ({ projects: [{ id: 'first', name: 'First host', ssh: { host: 'first.test' } }] }),
    listIncomingInvites: async () => incoming,
    resizeTerminal: () => {},
    newGrant: () => { incoming = { uid: session.uid, invites: [], teams }; },
    inviteTeamMember: async payload => {
      sent = payload;
      const owner = { ...workspace, role: 'owner' };
      return { teams: [owner], activeTeam: owner, activeTeamId: owner.id,
        teamInvites: [{ ...payload, id: 'google_studio_mohit.test@gmail.com', accessMethod: 'google', status: 'pending' }] };
    },
    sent: () => sent
  });
} else {
  const { app, BrowserWindow } = require('electron');
  const path = require('node:path');
  app.disableHardwareAcceleration();
  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      show: false, width: 1300, height: 840,
      webPreferences: { partition: 'google-access-ui', preload: __filename, backgroundThrottling: false }
    });
    win.webContents.on('console-message', ({ level, message }) => {
      if (level === 'error') console.error(message);
    });
    await win.loadFile(path.join(__dirname, 'index.html'));
    await win.webContents.executeJavaScript('(' + checkAccess.toString() + ')()');
    console.log('Google access and assignment UI passed');
    app.exit(0);
  }).catch(error => {
    console.error(error.stack);
    app.exit(1);
  });
}

async function checkAccess() {
  const check = (value, description) => { if (!value) throw new Error(description); };
  const waitFor = async (test, description) => {
    for (let i = 0; i < 120; i++) {
      if (test()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error(description + ' ' + els.firebaseConfigWarning.textContent + ' ' + els.addWorkspaceUserError.textContent);
  };
  await waitFor(() => els.chooseFirebaseConfig.offsetWidth, 'Missing cloud configuration action');
  els.chooseFirebaseConfig.click();
  await waitFor(() => !els.googleLoginButton.disabled, 'Cloud configuration did not enable Google sign-in');
  els.googleLoginButton.click();
  const visibleHost = () => document.querySelector('#projectGrid [data-host-id="first"]')?.offsetWidth;
  await waitFor(visibleHost, 'Google sign-in did not open assigned hosts');
  check(state.teams.activeTeamId === 'studio' && state.currentView === 'servers', 'Wrong workspace on sign-in');
  check(!document.querySelector('[data-accept-invite]') && !els.setupModal.offsetWidth, 'Unexpected invitation step');
  const session = state.auth.session;
  await finishCloudAuth({ session, teams: { teams: [], invites: [] } });
  check(els.workspaceSetupPanel.offsetWidth, 'A user with no workspace should see setup');
  window.deployerx.newGrant();
  await refreshIncomingInvites();
  await waitFor(visibleHost, 'A live Google assignment did not open the first workspace');
  check(!els.setupModal.offsetWidth && !state.teams.invites.length, 'Live assignment required acceptance');

  const owner = { id: 'studio', name: 'Studio', role: 'owner', serverIds: ['*'], visibleModules: ['*'] };
  applySetupState({ mode: 'cloud', session: { uid: 'founder', email: 'owner@example.test', emailVerified: true } });
  applyTeamSnapshot({
    activeTeamId: owner.id, activeTeam: owner, teams: [owner],
    permissionCatalog: [{key:'server.view', group:'Hosts', label:'View hosts'}],
    moduleCatalog: [{key:'hosts', label:'Hosts'}]
  });
  openAddWorkspaceUserModal();
  check(document.querySelector('.workspace-user-method-copy small').textContent.includes('Google'), 'Missing Google guidance');
  els.addWorkspaceUserNextButton.click();
  els.addWorkspaceUserEmail.value = 'Mohit.Test@Gmail.com';
  els.addWorkspaceUserNextButton.click();
  check(!els.addWorkspaceUserAllServers.checked, 'All hosts selected by default');
  const host = els.addWorkspaceUserServers.querySelector('[data-workspace-server="first"]');
  check(host && !host.disabled && !host.checked, 'Host selection missing');
  host.click();
  els.addWorkspaceUserNextButton.click();
  check(els.addWorkspaceUserReview.textContent.includes('Automatic access on Google sign-in'), 'Missing method summary');
  check(els.addWorkspaceUserSubmitButton.textContent === 'Grant Google access', 'Wrong submit action');
  els.addWorkspaceUserSubmitButton.click();
  await waitFor(() => els.pendingInvitesList.textContent.includes('Waiting for Google sign-in'), 'Pending assignment not visible');
  const saved = window.deployerx.sent();
  check(saved.serverIds.join() === 'first' && saved.permissions.join() === 'server.view', 'Access selection was lost');
  check(!saved.password && !document.querySelector('[data-invitation-code]'), 'Unexpected password or code');
  check(els.pendingInvitesList.querySelector('[data-revoke-invite]'), 'No option to revoke a grant');
}
