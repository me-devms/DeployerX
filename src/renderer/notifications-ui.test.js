// Run with node --test. The Electron fixture uses a temporary session and no live services.
if (!process.versions.electron) {
  const test = require('node:test');
  const { execFile } = require('node:child_process');
  const { promisify } = require('node:util');
  test('notification delivery, preferences, actions and profile isolation in Electron', async () => {
    await promisify(execFile)(require('electron'), [__filename], { windowsHide: true, timeout: 30000 });
  });
} else if (process.type === 'renderer') {
  const { contextBridge } = require('electron');
  let update;
  let mcpEvent;
  let downloads = 0;
  let installs = 0;
  let finishDownload;
  let inbox;
  let cloudError;
  contextBridge.exposeInMainWorld('deployerx', {
    getSetup: async () => ({ setupComplete: true, mode: 'offline' }),
    listProjects: async () => ({ projects: [], cloudError }),
    resizeTerminal: () => {},
    onMcpTerminalEvent: handler => { mcpEvent = handler; },
    emitMcp: event => mcpEvent(event),
    listIncomingInvites: async () => inbox,
    setInbox: value => { inbox = value; },
    setError: value => { cloudError = value; },
    onAppUpdateEvent: handler => { update = handler; },
    sendUpdate: value => update(value),
    downloadUpdate: () => {
      downloads++;
      update({ status: 'downloading', availableVersion: '1.2', downloadPercent: 0 });
      return new Promise(resolve => { finishDownload = resolve; });
    },
    finishUpdate: () => {
      const ready = { status: 'downloaded', availableVersion: '1.2', downloadedVersion: '1.2', canInstall: true, downloadPercent: 100 };
      update(ready);
      finishDownload(ready);
    },
    installUpdate: () => { installs++; return true; },
    updateCalls: () => ({ downloads, installs }),
    acceptTeamInvite: async ({ teamId, inviteId }) => {
      if (teamId !== 'first' || inviteId !== 'first-invite') throw Error('Incorrect invitation');
      return { activeTeamId: teamId, activeTeam: { id: teamId, name: 'First', role: 'owner' }, teams: [{ id: teamId, name: 'First' }] };
    },
    exportAccount: async () => ({ projectCount: 28 })
  });
} else {
  const { app, BrowserWindow } = require('electron');
  const path = require('node:path');
  const fs = require('node:fs/promises');
  app.disableHardwareAcceleration();
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, width: 1230, height: 800,
      webPreferences: { partition: 'notification-tests', preload: __filename, backgroundThrottling: false }
    });
    const errors = [];
    win.webContents.on('console-message', ({ level, message }) => {
      if (level === 'error') errors.push(message);
    });
    const run = async fn => {
      const timer = setTimeout(() => {
        process.stderr.write('Timed out at ' + fn.name + ' ' + errors.join('\n') + '\n');
        app.exit(1);
      }, 4000);
      try {
        const failure = await win.webContents.executeJavaScript('(' + fn.toString() + ')().catch(error => error.stack || error.message)');
        if (failure) throw new Error(fn.name + '\n' + failure);
      } finally { clearTimeout(timer); }
    };
    const capture = async name => {
      if (!process.argv[2]) return;
      win.webContents.invalidate();
      await win.webContents.capturePage();
      win.webContents.invalidate();
      await new Promise(resolve => setTimeout(resolve, 350));
      const png = (await win.webContents.capturePage()).toPNG();
      await fs.writeFile(path.join(process.argv[2], name + '.png'), png);
    };
    const load = async () => {
      await win.loadFile(path.join(__dirname, 'index.html'));
      await run(prepare);
    };
    await load();
    await run(checkLocal);
    await load();
    await run(checkPersistence);
    await run(checkFirstWorkspace);
    await capture('notification-chooser');
    await run(acceptFirstWorkspace);
    await run(checkCloud);
    await capture('notification-settings');
    await run(checkInvites);
    // The hidden window needs focus for Chromium to apply :focus-visible.
    win.webContents.debugger.attach();
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    const tab = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 };
    for (const type of ['rawKeyDown', 'keyUp']) {
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type, ...tab });
    }
    await run(checkDismissFocus);
    win.webContents.debugger.detach();
    await capture('notification-dropdown');
    win.setContentSize(390, 650);
    await run(checkCompact);
    await capture('notification-compact');
    win.setContentSize(390, 550);
    await run(checkOverflow);
    await run(checkIsolation);
    if (errors.length) throw new Error(errors.join('\n'));
    app.exit(0);
  }).catch(error => {
    process.stderr.write((error.stack || error.message) + '\n');
    app.exit(1);
  });
}

async function prepare() {
  window.frame = () => new Promise(resolve => setTimeout(resolve, 60));
  window.check = (ok, message) => { if (!ok) throw Error(message); };
  window.find = selector => document.querySelector(selector);
  window.pref = key => find('[data-notification-preference="' + key + '"]');
  window.bell = els.topNotificationsButton;
  window.panel = els.topNotificationsMenu;
  window.openBell = async () => {
    bell.click();
    await frame();
    check(panel.matches(':popover-open') && bell.getAttribute('aria-expanded') === 'true', 'Bell opens popover');
  };
  window.count = () => Number(els.topNotificationsBadge.textContent);
  window.rows = () => [...els.notificationList.querySelectorAll('.top-notification-item')];
  window.cloud = uid => {
    applySetupState({ mode: 'cloud', session: { uid, email: uid + '@example.test', emailVerified: true } });
    applyTeamSnapshot({ activeTeamId: 'team', activeTeam: { id: 'team', role: 'owner', name: 'Atlas' }, teams: [{ id: 'team', name: 'Atlas' }] });
  };
  await frame();
}

async function checkLocal() {
  await openBell();
  check(panel.innerText.includes('caught up') && !count(), 'Empty state starts without fake activity');
  check(!panel.querySelector('[data-open-notification-settings]'), 'No settings button in the inbox');
  await new Promise(requestAnimationFrame);
  check(document.activeElement.matches('[data-notifications-filter="all"]'), 'Empty inbox focuses All, got ' + document.activeElement.outerHTML.slice(0, 140));
  panel.querySelector('[data-notifications-close]').click();
  els.topProfileButton.click();
  check(!els.topProfileMenu.querySelector('[data-open-notification-settings]'), 'Preferences are only in Settings');
  els.accountSettings.click();
  find('[data-settings-tab="notifications"]').click();
  check(state.settingsTab === 'notifications', 'Settings includes notification preferences');
  check(find('#notificationTypeCount').textContent === '4 of 4 enabled', 'The count reflects local preferences');
  find('#viewNotificationInbox').click();
  await frame();
  check(panel.matches(':popover-open'), 'View inbox opens the existing notification menu');
  panel.querySelector('[data-notifications-close]').click();
  check(!pref('invitations').offsetHeight && pref('backups').offsetHeight, 'Local mode hides cloud-only preferences');
  pref('enabled').click();
  check(pref('updates').disabled, 'Master switch disables categories');
  check(find('#notificationTypeCount').textContent === 'Paused until notifications are on', 'Show paused state');
  await exportAccount();
  check(!els.toast.classList.contains('visible') && !notificationItems().length, 'Muted backup suppresses the toast and the inbox entry');
  window.deployerx.sendUpdate({ status: 'available', availableVersion: '1.2' });
  await frame();
  check(count() === 0 && els.topUpdateButton.offsetWidth && !els.toast.classList.contains('visible'), 'Mute alerts without hiding the update');
  await openBell();
  check(panel.innerText.includes('New Update Available') && panel.innerText.includes('Update Now'), 'Pending update stays accessible');
  panel.querySelector('[data-notifications-close]').click();
  pref('enabled').click();
  pref('connections').click();
  window.deployerx.emitMcp({ type: 'connected', projectId: 'api', payload: { protocol: 'SFTP' } });
  check(!notificationProfile.activity.some(item => item.mcp), 'Muted connections do not collect MCP alerts');
  check(count() === 1, 'Current release reappears when enabled');
  await openBell();
  find('.notification-toggle').click();
  check(!count() && rows().length === 1, 'Individual read keeps the row');
  check(!find('.notification-dismiss') && !window.deployerx.updateCalls().downloads, 'Pending update cannot be dismissed or auto-downloaded');
  find('.notification-open').click();
  await frame();
  check(window.deployerx.updateCalls().downloads === 1 && els.topUpdateButton.disabled && els.topUpdateButtonLabel.textContent === 'Updating 0%', 'One download starts from the inbox');
  await openBell();
  window.deployerx.sendUpdate({ status: 'downloading', availableVersion: '1.2', downloadPercent: 72 });
  await frame();
  check(!count() && panel.innerText.includes('Updating 72%') && els.topUpdateButtonLabel.textContent === 'Updating 72%', 'Same progress on both surfaces');
  find('.notification-toggle').click();
  check(count() === 1, 'Mark unread restores badge');
  find('[data-notifications-mark-read]').click();
  check(!count() && find('[data-notifications-mark-read]').disabled, 'Mark all read');
  find('.notification-open').click();
  check(state.settingsTab === 'about', 'Update opens About');
  window.deployerx.finishUpdate();
  await frame();
  const install = find('#updateInstallDialog');
  check(install.open && install.innerText.includes('100%') && document.activeElement.id === 'updateInstallLater', 'Offer Later safely after download');
  check(install.matches('.connection-card') && install.querySelector('.connection-path use').getAttribute('href') === '#connection-path',
    'Use the shared connection dialog and illustration');
  const later = find('#updateInstallLater').getBoundingClientRect();
  const now = find('#updateInstallNow').getBoundingClientRect();
  check(later.height >= 44 && later.top === now.top && Math.abs(later.width - now.width) < 1,
    'Keep both install choices equally sized and on the same row');
  find('#updateInstallLater').click();
  await frame();
  check(!install.open && els.topUpdateButtonLabel.textContent === 'Install Now' && !window.deployerx.updateCalls().installs, 'Later keeps the update without restarting');
  await openBell();
  check(count() === 1, 'Ready to install is a new actionable stage');
  find('.notification-open').click();
  check(install.open, 'Restart requires explicit confirmation');
  find('#updateInstallLater').click();
  await frame();
  await exportAccount();
  await openBell();
  check(state.backupHistory.at(-1).detail === '28 hosts', 'Backup history only counts hosts');
  check(!/template/i.test(find('[data-notification-action="backup"]').innerText), 'Backup notifications omit templates');
  find('[data-notification-action="backup"]').click();
  check(state.settingsTab === 'backup' && find('#settingsBackupHistoryDialog').open, 'Backup opens history');
  check(!/template/i.test(find('#settingsBackupPanel').innerText + find('#settingsBackupHistoryDialog').innerText), 'Backup and Restore only offers server data');
  find('#settingsBackupHistoryDialog').close();
  await frame();
  await openBell();
  find('[data-notifications-clear]').click();
  check(rows().length === 1 && panel.innerText.includes('Install Now') && state.backupHistory.length === 2, 'Clear all leaves a pending install intact');
  closeTopNotificationsMenu();
  els.topUpdateButton.click();
  check(install.open && !window.deployerx.updateCalls().installs, 'Header also confirms before restarting');
  find('#updateInstallNow').click();
  await frame();
  check(window.deployerx.updateCalls().installs === 1, 'Only Install Now starts installation');
}

async function checkPersistence() {
  applyAppUpdateState({ status: 'downloaded', downloadedVersion: '1.2' });
  check(!count() && notificationItems().length === 1 && !pref('connections').checked, 'Read state and pending update survive reload');
  applyAppUpdateState({ status: 'up-to-date', currentVersion: '1.2' });
  check(!notificationItems().length && !els.topUpdateButton.offsetWidth, 'Installed release removes both surfaces');
}

async function checkFirstWorkspace() {
  const session = { uid: 'new-user', email: 'new@example.test', emailVerified: true };
  const invite = { id: 'first-invite', teamId: 'first', teamName: 'Atlas Engineering', emailLower: session.email, role: 'member' };
  window.deployerx.setInbox({ uid: session.uid, invites: [invite] });
  await finishCloudAuth({ session, teams: {} });
  await frame();
  check(find('#workspaceSetupInvites [data-accept-invite]')?.offsetHeight, 'A first-time user can see and accept an invitation before joining a workspace');
}

async function acceptFirstWorkspace() {
  find('#workspaceSetupInvites [data-accept-invite]').click();
  await frame();
  check(state.teams.activeTeamId === 'first' && !count() && !find('#workspaceSetupInvites').offsetHeight, 'Acceptance resolves the invitation');
}

async function checkCloud() {
  cloud('alex');
  window.deployerx.setError('Private cloud diagnostic');
  await refreshProjects();
  check(count() === 1, 'Cloud project failures reach the bell');
  await openBell();
  check(!panel.innerText.includes('Private cloud diagnostic'), 'Bell does not contain raw diagnostics');
  find('.notification-open').click();
  check(state.settingsTab === 'workspace' && els.teamCloudWarning.offsetHeight, 'Cloud alert points to workspace warning');
  window.deployerx.setError('');
  await refreshProjects();
  check(!notificationItems().length && !els.teamCloudWarning.offsetHeight, 'Successful retry resolves alert');
  applyTheme('deployerx-dark', { persist: false, announce: false });
  els.topProfileButton.click();
  check(!els.topProfileMenu.querySelector('[data-open-notification-settings]'), 'Preferences are only in Settings');
  els.accountSettings.click();
  find('[data-settings-tab="notifications"]').click();
  check(state.settingsTab === 'notifications' && pref('connections').checked && pref('invitations').offsetHeight, 'Profile menu and account-specific controls');
  els.toast.classList.remove('visible');
  await frame();
}

async function checkInvites() {
  const invitation = { id: 'a', teamId: 'other', teamName: 'Northstar Labs', role: 'admin', createdAt: new Date(Date.now() - 300000).toISOString() };
  window.deployerx.setInbox({ uid: 'alex', invites: [invitation, { ...invitation, teamId: 'team' }] });
  await refreshIncomingInvites();
  check(count() === 1, 'Already joined workspace is excluded');
  await openBell();
  find('.notification-open').click();
  check(!els.workspaceInvitesModal.classList.contains('hidden') && els.workspaceInvitesReceivedTab.getAttribute('aria-selected') === 'true', 'Invitation opens Received');
  closeWorkspaceInvitesModal();
  await frame();
  await refreshIncomingInvites();
  check(!count(), 'Refresh preserves read state');
  window.deployerx.setInbox({ uid: 'alex', invites: [{ ...invitation, id: 'b', teamName: '<em>Northstar Labs</em>' }] });
  await refreshIncomingInvites();
  await openBell();
  check(count() === 1 && !panel.querySelector('em') && panel.innerText.includes('<em>'), 'Same-count replacement is new and escaped');
  find('.notification-dismiss').click();
  check(!count() && !rows().length && state.teams.invites.length === 1, 'Dismissing an invitation does not revoke it');
  closeTopNotificationsMenu();
  window.deployerx.setInbox({ uid: 'alex', invites: [{ ...invitation, id: 'c' }] });
  await refreshIncomingInvites();
  applyAppUpdateState({ status: 'available', availableVersion: '0.2.14', lastCheckedAt: new Date(Date.now() - 3600000).toISOString() });
  await exportAccount();
  state.projects = [normalizeProject({ id: 'api', name: 'API gateway', serverType: 'ubuntu', ssh: { host: 'api.example.test' } })];
  Object.assign(getTerminalSession('api', true), { sessionId: 'ssh-api', connected: true });
  renderProjects();
  renderProjects();
  check(count() === 3 && !notificationItems().some(item => item.category === 'connections'),
    'Manual SSH connections leave the bell unchanged');
  check(state.recentActivity.some(item => item.projectId === 'api' && item.action === 'Connected'),
    'Manual connections still appear in session history');
  const emit = (type, sessionId, payload) => window.deployerx.emitMcp({ type, projectId: 'api', sessionId, payload });
  emit('connecting', 'failed');
  emit('failed', 'failed', 'Connection lost');
  emit('connecting', 'first');
  check(count() === 3, 'Pending and failed handshakes never announce a successful connection');
  emit('started', 'first', { reusedConnection: false });
  emit('completed', 'first', { exitCode: 0 });
  const alert = notificationItems().find(item => item.mcp);
  check(count() === 4 && alert?.summary === 'MCP connected to API gateway', 'MCP identifies the host alongside a manual shell');
  notificationProfile.setStatus([alert], 'read');
  alert.time -= 61000;
  emit('connecting', 'second');
  emit('started', 'second', { reusedConnection: true });
  emit('completed', 'second', { exitCode: 0 });
  check(count() === 3, 'Reusing an SSH connection does not re-alert');
  emit('connected', null, { protocol: 'SFTP' });
  check(count() === 4 && alert.protocol === 'SFTP', 'New access after inactivity reuses the existing row');
  notificationProfile.setStatus([alert], 'cleared');
  emit('connected', null, { protocol: 'SSH' });
  check(count() === 3, 'Rapid tool calls respect dismissal');
  alert.time -= 61000;
  emit('connected', null, { protocol: 'SSH' });
  emit('connected', null, { protocol: 'SSH' });
  check(notificationProfile.activity.filter(item => item.mcp).length === 1, 'One MCP row per host');
  els.toast.classList.remove('visible');
  showView('servers');
  await openBell();
  check(count() === 4 && rows().length === 4, 'All sources appear');
  const bounds = panel.getBoundingClientRect();
  check(bounds.top >= bell.getBoundingClientRect().bottom && bounds.right <= innerWidth && bounds.left >= 0, 'Dropdown anchored below the bell');
  find('[data-notification-action="updates"]').closest('.top-notification-item').querySelector('.notification-toggle').click();
  check(count() === 3 && rows().length === 4, 'Read and unread styles coexist');
  const unreadRow = find('.top-notification-item.unread');
  const toggle = unreadRow.querySelector('.notification-toggle');
  const dot = getComputedStyle(toggle, '::after');
  const rgb = dot.backgroundColor.match(/\d+/g).map(Number);
  check(dot.content !== 'none' && rgb[1] > rgb[0] && rgb[1] > rgb[2], 'Unread dot is green');
  check(toggle.getBoundingClientRect().right <= unreadRow.querySelector('.top-notification-icon').getBoundingClientRect().left, 'Unread dot precedes the icon');
  check(getComputedStyle(find('.top-notification-item:not(.unread) .notification-toggle'), '::after').content === 'none', 'Read notifications have no circle');
  const dismiss = unreadRow.querySelector('.notification-dismiss');
  const time = unreadRow.querySelector('time');
  check(getComputedStyle(dismiss).opacity === '0' && getComputedStyle(time).visibility === 'visible', 'Idle rows show only the timestamp at the end');
  check(time.offsetLeft === dismiss.offsetLeft && time.offsetWidth === dismiss.offsetWidth, 'Timestamp and dismiss button share one column');
  unreadRow.querySelector('.notification-open').focus();
  check(bounds.width <= 360 && rows().every(row => row.offsetHeight <= 40), 'Compact one-line notification rows');
  check(find('[data-notification-action="members"]').title.includes('Northstar Labs invited'), 'Full invitation details available on hover');
  await frame();
}

async function checkDismissFocus() {
  await frame();
  const button = document.activeElement;
  check(button.matches('.notification-dismiss') && getComputedStyle(button).opacity === '1', 'Tab reveals the focused dismiss button ' + [document.hasFocus(), button.className, button.matches(':focus-visible')]);
  const row = button.closest('.top-notification-item');
  check(getComputedStyle(row.querySelector('time')).visibility === 'hidden', 'Dismiss replaces the timestamp on keyboard focus');
  row.querySelector('.notification-open').focus();
}

async function checkCompact() {
  applyTheme('deployerx-light', { persist: false, announce: false });
  await frame();
  const rect = panel.getBoundingClientRect();
  check(bell.getBoundingClientRect().right <= innerWidth && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight, 'Narrow header keeps bell and controls in the viewport');
}

async function checkOverflow() {
  for (let n = 0; n < 22; n++) recordActivity('api', 'SSH', 'Upload completed');
  await frame();
  const bounds = panel.getBoundingClientRect();
  check(bounds.top >= bell.getBoundingClientRect().bottom && bounds.bottom <= innerHeight && bounds.left >= 0 && bounds.right <= innerWidth, 'Compact layout contains popover');
  check(els.notificationList.scrollHeight > els.notificationList.clientHeight && panel.scrollWidth === panel.clientWidth, 'Only list scrolls vertically');
  find('[data-notifications-filter="unread"]').click();
  check(rows().length === count(), 'Unread filter matches the bell');
  find('.notification-open').focus();
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  check(rows().at(-1).contains(document.activeElement), 'End reaches last notification');
  find('[data-notifications-clear]').click();
  check(!count() && !rows().length && notificationItems().length === 1, 'Clear unread does not clear a read notification');
  recordActivity('api', 'SSH', 'Connection failed');
  check(count() === 1 && panel.innerText.includes('Connection failed'), 'Manual connection failures still notify');
  recordActivity('api', 'SSH', 'Upload completed');
  find('.notification-open').focus();
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(document.activeElement === bell && !panel.matches(':popover-open'), 'Escape restores the trigger');
  await openBell();
  find('[data-notification-action="host"]').click();
  await frame();
  check(state.activeProject?.id === 'api' && state.activeProjectTab === 'ssh', 'Host action opens the right server and tab');
  state.projects = [];
  renderProjects();
  check(notificationItems().every(item => item.category !== 'transfers'), 'Removing access to a host hides its transfers');
}

async function checkIsolation() {
  await openBell();
  find('[data-notifications-mark-read]').click();
  const stored = localStorage.getItem(notificationProfile.key);
  check(!/Northstar|diagnostic|gateway|example.test/.test(stored), 'Persisted state excludes sensitive details');
  applyTeamSnapshot({ activeTeamId: 'second', activeTeam: { id: 'second', role: 'owner' }, teams: [] });
  check(!panel.matches(':popover-open') && notificationItems().every(item => item.category === 'updates'), 'Workspace change removes session activity');
  cloud('blake');
  await refreshIncomingInvites();
  check(count() === 1 && state.teams.invites.length === 0 && state.backupHistory.length === 0, 'Other user has independent state and ignores stale invite response');
  cloud('alex');
  await refreshIncomingInvites();
  check(!count() && notificationItems().length === 1, 'Account-scoped read and clear state survive empty snapshots');
}
