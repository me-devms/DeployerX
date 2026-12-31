// Use the production DOM, xterm instances and renderer, with offline IPC stand-ins.
if (process.type === 'renderer') {
  const { contextBridge } = require('electron');
  let emit, report, complete, delayedList, resolveRead;
  const writes = [];
  const deletes = [];
  const inputs = [],
    uploads = [];
  contextBridge.exposeInMainWorld('deployerx', {
    getSetup: async () => ({ setupComplete: true, mode: 'offline' }),
    listProjects: async () => ({ projects: [] }),
    forgotPassword: async ({ email }) => {
      if (email !== 'test@example.test') throw new Error('Wrong address');
    },
    onTerminalEvent: (callback) => {
      emit = callback;
    },
    startTerminal: async ({ sessionId }) => ({ sessionId }),
    stopTerminal: async (sessionId) => emit({ type: 'closed', sessionId }),
    emitTerminal: (type, sessionId, payload) => emit({ type, sessionId, payload }),
    getTerminalHomeDirectory: async () => ({ path: '/home/ops' }),
    listTerminalDirectory: async () => ({
      path: '/home/ops',
      items: [
        { name: 'Docs', type: 'directory', path: '/home/ops/Docs' },
        { name: 'README.md', type: 'file', path: '/home/ops/README.md', size: 100 }
      ]
    }),
    readTerminalFile: async ({ path }) => {
      if (path === '/slow.txt') await new Promise((resolve) => { resolveRead = resolve; });
      return { path, content: path };
    },
    readStarted: () => Boolean(resolveRead),
    finishRead: () => resolveRead(),
    writeTerminalFile: async ({ path, content }) => {
      writes.push({ path, content });
      if (writes.length === 1) throw new Error('Read-only host');
    },
    writes: () => writes,
    ftpDelete: async ({ entry }) => deletes.push(entry.path),
    deletes: () => deletes,
    startServerMonitoring: async () => {},
    stopServerMonitoring: async () => {},
    resizeTerminal: () => {},
    sendTerminalInput: (info) => inputs.push(info),
    inputs: () => inputs,
    getProjectLocalSettings: async () => ({}),
    localList: async ({ path }) => ({
      path: path || 'D:\\work\\demo',
      items: [{ type: 'file', name: 'app.js', size: 100, path: 'D:\\work\\demo\\app.js' }]
    }),
    ftpConnect: async ({ sessionId }) => ({ sessionId, path: '/www', protocol: 'sftp' }),
    ftpList: async ({ path }) => {
      if (path === '/slow')
        await new Promise((resolve) => {
          delayedList = resolve;
        });
      return { path, items: [] };
    },
    finishList: () => delayedList(),
    ftpUpload: (payload) => {
      uploads.push(payload);
      report({ transferId: payload.transferId, bytes: 40, total: 100 });
      return new Promise((resolve) => {
        complete = resolve;
      });
    },
    uploads: () => uploads,
    onFileTransferProgress: (callback) => {
      report = callback;
    },
    cancelFileTransfer: async (id) => {
      if (id !== uploads.at(-1).transferId) throw new Error('Canceled a different job');
      complete({ canceled: true });
    },
    finishUpload: () => complete({ bytes: 100, remotePath: '/www/app.js' }),
    updateProfile: async ({ uid, firstName, lastName }) => ({
      session: { uid, displayName: firstName + ' ' + lastName }
    })
  });
} else if (process.type === 'browser') {
  const { app, BrowserWindow } = require('electron');
  const path = require('node:path');
  app.disableHardwareAcceleration();
  app.setPath('userData', process.argv[2]);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        width: 1430,
        height: 830,
        show: false,
        useContentSize: true,
        webPreferences: { preload: __filename, partition: 'workspace-test', backgroundThrottling: false }
      });
      const errors = [];
      window.webContents.on('console-message', ({ level, message }) => {
        if (level === 'error') errors.push(message);
      });
      await window.loadFile(path.join(__dirname, 'index.html'));
      for (const fn of [exerciseLibrary, exerciseShell, exerciseFiles, exerciseAccount, exerciseLabels]) {
        await window.webContents.executeJavaScript('(' + fn.toString() + ')()');
      }
      for (const [width, height] of [
        [1024, 690],
        [700, 800]
      ]) {
        window.setContentSize(width, height);
        await window.webContents.executeJavaScript('(' + checkCompactLayout.toString() + ')(' + width + ')');
      }
      if (errors.length) throw new Error(errors.join('\n'));
      app.exit(0);
    })
    .catch((error) => {
      console.error(error.message, error.stack);
      app.exit(1);
    });
} else {
  const test = require('node:test');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const os = require('node:os');
  const exec = require('node:util').promisify(require('node:child_process').execFile);
  test('Electron host library, independent shells, file jobs, settings and compact layout', async (t) => {
    const data = await fs.mkdtemp(path.join(os.tmpdir(), 'deployerx-workspace-test-'));
    t.after(() => fs.rm(data, { recursive: true, force: true, maxRetries: 5 }));
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    await exec(require('electron'), [__filename, data], { windowsHide: true, timeout: 60000, env });
  });
}

async function exerciseLibrary() {
  window.check = (value, message) => {
    if (!value) throw new Error(message);
  };
  window.waitFor = async (test, message) => {
    for (let i = 0; i < 200; i++) {
      if (test()) return;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw new Error(message);
  };
  window.byId = (id) => document.getElementById(id);
  window.press = (key, modifiers = {}, target = document.activeElement) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
  window.labelOf = (element) => element.innerText.replace(/\s+/g, ' ').trim();
  window.checkTool = (id, expected) => {
    const tool = byId(id);
    check(tool.title === expected && tool.getAttribute('aria-label') === expected, id + ' should say ' + expected);
  };
  await waitFor(() => state.setup.complete && els.serversButton.offsetWidth, 'Host library failed to start');
  check(
    state.currentView === 'servers' && activeThemeId === (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'deployerx-dark' : 'deployerx-light'),
    'New installations start in Hosts using the system appearance'
  );
  state.projects = ['alpha', 'beta'].map((id) =>
    normalizeProject({
      id,
      name: id === 'alpha' ? 'Web <prod>' : 'Backup',
      group: id,
      serverType: 'ubuntu',
      ssh: { host: id + '.test', username: 'ops' }
    })
  );
  renderProjects();
  check(
    els.projectGrid.querySelectorAll('[data-host-id]').length === 2 && !els.projectGrid.querySelector('prod'),
    'Render host cards safely'
  );
  press('/');
  const search = byId('workspaceSearchInput');
  const matches = byId('workspaceSearchResults');
  const query = async text => {
    search.value = text;
    search.dispatchEvent(new Event('input'));
    await waitFor(() => byId('workspaceSearchStatus').textContent !== 'Searching…', 'Workspace search failed to finish');
  };
  check(document.activeElement === search, 'Search shortcut focuses the title bar input');
  await query('ALPHA.TEST');
  check(matches.childElementCount === 1 && matches.innerText.includes('Web <prod>') && !matches.querySelector('prod'), 'Safe, case-insensitive host search');
  press('Enter');
  check(document.activeElement.dataset.hostId === 'alpha' && !state.activeTerminalSessionId, 'Reveal the selected host without connecting');
  byId('workspaceSearchToggle').click();
  byId('workspaceSearchRegex').click();
  await query('[');
  check(!matches.childElementCount && search.getAttribute('aria-invalid') === 'true', 'Invalid regular expression is handled inline');
  await query('^Web|^Backup$');
  check(matches.childElementCount === 2 && !search.hasAttribute('aria-invalid'), 'Regex searches hosts and recovers from an error');
  press('ArrowDown');
  check(matches.lastElementChild.getAttribute('aria-selected') === 'true', 'Navigate results with the keyboard');
  press('Escape');
  check(!workspaceSearch.isOpen() && !search.value, 'Escape closes and clears search');
  els.topProfileButton.focus();
  press('ArrowDown');
  check(document.activeElement === els.topProfileMenuButton, 'Account menu is keyboard accessible');
  const menu = els.topProfileMenu.getBoundingClientRect();
  check(menu.left >= 0 && menu.right <= els.topProfileButton.getBoundingClientRect().right, 'Account menu opens inward from the button');
  press('End');
  check(document.activeElement === els.topProfileLogoutButton, 'End skips unavailable menu items');
  press('Escape');
  check(document.activeElement === els.topProfileButton && !els.topProfileMenu.offsetWidth, 'Restore account focus');
  check(els.topProfileMenu.firstElementChild === els.topProfileMenuButton &&
    els.accountSettings.nextElementSibling === byId('emergencyStopButton'), 'Profile first, Settings above Emergency stop');
  check(!els.topProfileMenu.querySelector('[data-join-lan], [data-open-notification-settings], #dashboardButton, #topSshButton, #serverMonitoringButton'), 'No LAN or duplicated navigation in the profile menu');
  els.hostPickerButton.focus();
  els.hostPickerButton.click();
  els.hostPickerNew.click();
  check(document.activeElement === els.modalProjectName, 'New host gets immediate focus');
  els.projectModalCloseButton.focus();
  press('Tab', { shiftKey: true });
  check(document.activeElement === els.projectModalNextButton, 'Shift+Tab wraps to Next');
  press('Tab');
  check(document.activeElement === els.projectModalCloseButton, 'Tab stays inside New host');
  byId('modalProjectGroupButton').click();
  press('Escape');
  check(els.projectModal.offsetWidth && !document.querySelector(':popover-open'), 'Dismiss nested dropdown only');
  openServerGroupModal({ selectOnSave: true });
  press('Escape');
  check(els.projectModal.offsetWidth && !els.serverGroupModal.offsetWidth, 'Dismiss nested group only');
  press('Escape');
  check(!els.projectModal.offsetWidth && document.activeElement === els.hostPickerButton, 'Restore host picker focus');
  els.topProfileButton.click();
  els.accountSettings.click();
  check(state.currentView === 'team' && !els.hostPickerButton.offsetWidth, 'Open Settings without the navigation toolbar');
  setSettingsTab('groups');
  els.serverGroupList.querySelector('[data-edit-server-group="alpha"]').click();
  check(els.serverGroupName.value === 'alpha', 'Rename a group in Settings');
  closeServerGroupModal();
  els.serverGroupCreateButton.click();
  check(els.serverGroupModal.offsetWidth && !els.serverGroupName.value, 'Create a new group in Settings');
  closeServerGroupModal();
  byId('workspaceSearchToggle').click();
  await query('export hosts');
  check(matches.firstElementChild?.innerText.includes('Backup & restore'), 'Find host transfers in Settings');
  press('Enter');
  check(state.settingsTab === 'backup' && els.settingsImportHosts.offsetWidth, 'Navigate to host file actions');
  els.settingsExportHosts.click();
  const scope = byId('exportScope');
  check(state.exportPicker.selectedIds.size === 2 && byId('exportGroups').checked, 'Keep all hosts and groups by default');
  scope.value = 'selected';
  scope.dispatchEvent(new Event('change'));
  const alpha = els.exportPickerList.querySelector('[data-export-id="alpha"]');
  check(alpha.offsetWidth && alpha.checked, 'Custom selection starts with all hosts');
  alpha.click();
  check(state.exportPicker.selectedIds.size === 1 && state.exportPicker.selectedIds.has('beta'), 'Export a subset of hosts');
  alpha.click();
  check(state.exportPicker.selectedIds.size === 2, 'Individual host selection remains available');
  closeExportPicker();
  byId('settingsBack').click();
  check(state.currentView === 'servers' && els.hostPickerButton.offsetWidth, 'Return to Hosts from Settings');
  const project = structuredClone(state.projects[0]);
  project.ssh.users = [
    { id: 'one', username: 'alice' },
    { id: 'two', username: 'bob', authType: 'key' }
  ];
  project.ssh.defaultUserId = 'two';
  const selected = promptForTerminalUser(project, null);
  check(byId('terminalUserSelect').value === 'two', 'SSH account picker uses the saved default');
  byId('terminalUserSelect').value = 'one';
  els.terminalUserPromptConnectButton.click();
  check((await selected).username === 'alice', 'Connect uses the selected SSH user');
  check(!byId('hostViewMode') && !byId('hostGroups') && !byId('dashboardCreateButton') && !document.querySelector('.servers-view-header'), 'Grouped hosts use one toolbar');
  els.projectGrid.querySelector('[data-host-id="alpha"] [data-host-action="launch"]').click();
  await waitFor(() => state.activeTerminalSessionId, 'Connect from host library');
  const progress = byId('connectionProgress');
  const pulse = progress.querySelector('.connection-pulse');
  const dots = progress.querySelector('.connection-ellipsis');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  check(!progress.hidden && byId('cancelConnection').offsetWidth, 'Show the pending connection and cancel control');
  check(progress.querySelector('.connection-address').textContent === 'ops@alpha.test:22', 'Show the SSH endpoint');
  if (reducedMotion) {
    check(!progress.getAnimations({ subtree: true }).length && pulse.getBoundingClientRect().width, 'Static connection path');
  } else {
    const [travel] = pulse.getAnimations();
    const [wait] = dots.getAnimations();
    check(travel?.playState === 'running' && wait?.playState === 'running', 'Start the signal and ellipsis together');
    // Sample the actual CSS animations without depending on the frame rate of the test machine.
    const sample = (fraction) => {
      for (const animation of [travel, wait]) {
        animation.pause();
        animation.currentTime = animation.effect.getTiming().duration * fraction;
      }
      return { x: pulse.getBoundingClientRect().x, dots: getComputedStyle(dots).clipPath };
    };
    const start = sample(.15), middle = sample(.5), end = sample(.85);
    check(start.x < middle.x && middle.x < end.x, 'The signal travels from the computer toward the server');
    check(new Set([start.dots, middle.dots, end.dots]).size === 3, 'Reveal the three waiting dots in order');
  }
  for (const detail of ['Connection timed out', 'Authentication failed']) {
    const attempted = state.activeTerminalSessionId;
    await window.deployerx.emitTerminal('failed', attempted, detail);
    check(byId('sshConnectionError').open && byId('sshFailureTitle').textContent === detail, 'Describe ' + detail);
    check(progress.hidden && !pulse.getAnimations().length && byId('sshConnectionError').querySelector('.connection-alert').getBoundingClientRect().width,
      'Failure replaces the moving signal with a warning');
    check(byId('sshFailureHost').textContent === 'ops@alpha.test:22', 'Keep the failed account and port visible');
    byId('sshFailureRetry').click();
    await waitFor(
      () => state.activeTerminalSessionId && state.activeTerminalSessionId !== attempted,
      'Retry failed session'
    );
    check(!progress.hidden && (reducedMotion || pulse.getAnimations()[0]?.playState === 'running'), 'Retry restarts the signal');
  }
  check(els.terminal.offsetWidth === els.sshWorkspace.clientWidth, 'Closed dock does not reserve space');
  await window.deployerx.emitTerminal('connected', state.activeTerminalSessionId);
  check(progress.hidden && !pulse.getAnimations().length, 'Connected shell stops the signal and dismisses progress');
  await new Promise(resolve => terminal.write('search-test-538', resolve));
  byId('workspaceSearchToggle').click();
  await query('search-test-538');
  check(matches.firstElementChild?.innerText.includes('Line '), 'Search the open terminal buffer');
  press('Escape');
  els.topProfileButton.click();
  els.accountSettings.click();
  byId('settingsBack').click();
  check(state.currentView === 'project' && state.terminalConnected, 'Settings back preserves a connected terminal');
  checkTool('terminalNewTabButton', 'New terminal on Web <prod>');
  if (els.directoryRailToggle.getAttribute('aria-expanded') === 'true') els.directoryRailToggle.click();
  checkTool('directoryRailToggle', 'Open Files or Live metrics');
  els.directoryRailToggle.click();
}

async function exerciseShell() {
  const first = getTerminalSession();
  const split = byId('terminalLayout');
  check(split.hidden && !split.offsetWidth, 'One terminal leaves no space for the split button');
  const tab = els.terminalTabs.querySelector('[data-terminal-tab-select]');
  press('F2', {}, tab);
  const rename = els.terminalTabs.querySelector('[data-terminal-tab-rename-input]');
  check(rename, 'F2 enters rename');
  press('Escape', {}, rename);
  check(!state.terminalTabRename, 'Cancel rename');
  const late = openSshEditorFile({ name: 'slow.txt', path: '/slow.txt' });
  await waitFor(() => window.deployerx.readStarted(), 'Start delayed read');
  byId('sshEditorBackButton').click();
  await openSshEditorFile({ name: 'note.txt', path: '/note.txt' });
  window.deployerx.finishRead();
  await late;
  check(sshEditorValue() === '/note.txt' && state.sshEditor.path === '/note.txt', 'Ignore a stale editor read');
  setSshEditorValue('draft');
  markSshEditorDirty();
  els.sshEditorBackButton.click();
  await waitFor(() => els.sshEditorStatus.textContent.includes('Read-only host'), 'Show write failure');
  check(state.currentView === 'ssh-file' && state.sshEditor.dirty && sshEditorValue() === 'draft', 'Keep failed draft');
  press('s', { ctrlKey: true }, els.sshEditorBackButton);
  await waitFor(() => !state.sshEditor.dirty, 'Retry save from the editor toolbar');
  const saved = window.deployerx.writes().at(-1);
  check(saved.path === '/note.txt' && saved.content === 'draft', 'Save to the correct file');
  els.sshEditorBackButton.click();
  check(state.currentView === 'project', 'Return after saving');
  for (let count = 2; count <= 6; count++) {
    await openNewTerminalTab();
    await window.deployerx.emitTerminal('connected', state.activeTerminalSessionId);
    check(split.offsetWidth && !split.disabled, 'Split is available with multiple terminals');
    split.click();
    check(byId('layoutMenu').matches(':popover-open'), 'Split opens the layout menu');
    check(byId('layoutMenu').childElementCount === count, 'Choices respect open shells');
    byId('layoutMenu').querySelector('[data-count="' + count + '"]').click();
    check(byId('terminalLayout').title === 'Split terminal · ' + count + ' panes', 'Announce current layout');
    check(document.querySelectorAll('#terminalGrid .pane .xterm').length === count, 'One visible emulator per pane');
  }
  const tabs = getTerminalTabs();
  check(new Set(tabs.map((tab) => terminalPanes.get(tab).terminal)).size === 6, 'Unique emulators');
  if (activeThemeId === 'deployerx-dark') els.themeToggle.click();
  els.themeToggle.click();
  check(activeThemeId === 'deployerx-dark' && storedThemeId() === 'deployerx-dark', 'Save DeployerX Dark');
  check(!byId('terminalFontButton').hidden, 'Connected terminals show the appearance palette');
  byId('terminalFontButton').click();
  check(byId('terminalFontMenu').matches(':popover-open'), 'Palette opens the font dropdown');
  byId('terminalFontIncrease').click();
  check(byId('terminalFontSizeButton').title === '14 px' && !byId('terminalFontButton').textContent.trim(), 'Font size is visible only in the dropdown');
  check(tabs.every(tab => terminalPanes.get(tab).terminal.options.fontSize === 14), 'Resize all six panes');
  byId('terminalFontDecrease').click();
  byId('terminalFontMenu').hidePopover();
  const palette = getComputedStyle(document.documentElement);
  for (const tab of tabs) {
    const { theme } = terminalPanes.get(tab).terminal.options;
    check(theme.background === palette.getPropertyValue('--terminal').trim(), 'Match each open shell to the workspace');
    check(theme.foreground === palette.getPropertyValue('--terminal-text').trim(), 'Match the terminal preview');
  }
  const divider = document.querySelector('#terminalGrid [aria-orientation="vertical"]');
  const start = divider.getAttribute('aria-valuenow');
  divider.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
  check(divider.getAttribute('aria-valuenow') !== start, 'Keyboard resize');
  divider.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  check(divider.getAttribute('aria-valuenow') === start, 'Divider reset');
  await window.deployerx.emitTerminal('log', first.sessionId, 'alpha-only\r\n');
  await window.deployerx.emitTerminal('log', tabs[5].sessionId, 'last-only\r\n');
  await waitFor(() => tabs.every((tab) => !terminalPanes.get(tab).terminalWriteQueue.length), 'xterm queues drain');
  const output = (tab) => {
    const buffer = terminalPanes.get(tab).terminal.buffer.active;
    return Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i).translateToString(true)).join('\n');
  };
  check(
    output(first).includes('alpha-only') &&
      !output(first).includes('last-only') &&
      output(tabs[5]).includes('last-only'),
    'Shell output is isolated'
  );
  terminalPanes.get(first).pane.dispatchEvent(new PointerEvent('pointerdown'));
  check(first === getTerminalSession(), 'Select pane by pointer');
  terminal.input('whoami');
  await waitFor(
    () => window.deployerx.inputs().some((item) => item.sessionId === first.sessionId && item.input === 'whoami'),
    'Input reaches the selected shell'
  );
  byId('terminalSearch').click();
  byId('findText').value = 'ALPHA-only';
  byId('findText').dispatchEvent(new Event('input'));
  check(terminal.getSelection() === 'alpha-only', 'Search selects matching cells');
  byId('closeSearch').click();
  await waitFor(() => els.sshDirectoryList.textContent.includes('Docs'), 'Active directory loads');
  checkTool('directoryRailToggle', 'Hide right panel');
  checkTool('expandDock', 'Expand across terminal workspace');
  for (const entry of first.directoryEntries) {
    const folder = entry.type === 'directory';
    const menu = getSshDirectoryContextItems(entry);
    check(menu[0].label === (folder ? 'Open folder' : 'Open in editor'), 'Name the file action');
    const pending = deleteSshDirectoryEntry(entry);
    const expected = 'Delete remote ' + (folder ? 'folder' : 'file') + ' "' + entry.name + '"?';
    check(els.confirmModalTitle.textContent === expected, 'Identify the remote deletion target');
    closeConfirmModal(false);
    await pending;
  }
  byId('directorySearch').value = 'read';
  byId('directorySearch').dispatchEvent(new Event('input'));
  check(
    els.sshDirectoryList.textContent.includes('README') && !els.sshDirectoryList.textContent.includes('Docs'),
    'Filter directory entries'
  );
  byId('showMetrics').click();
  const entry = state.serverMonitoring.entries.alpha;
  check(entry?.sessionId, 'Start metrics on the connected host');
  const send = (value) =>
    handleServerMonitoringEvent({
      type: 'sample',
      projectId: 'alpha',
      sessionId: entry.sessionId,
      sample: { sampledAt: new Date().toISOString(), cpu: { usagePercent: value }, storage: [], processes: [] }
    });
  send(12.5);
  byId('pauseMetrics').click();
  checkTool('pauseMetrics', 'Resume updates');
  send(66.5);
  check(byId('metricCards').textContent.includes('12.5%'), 'Pause display keeps previous sample');
  byId('pauseMetrics').click();
  checkTool('pauseMetrics', 'Pause updates');
  check(byId('metricCards').textContent.includes('CPU usage'), 'Live metrics use the approved CPU label');
  check(byId('metricCards').textContent.includes('66.5%'), 'Resume shows latest sample');
  state.setup.mode = 'cloud';
  state.teams.activeTeam = {
    role: 'member',
    serverIds: ['alpha'],
    permissions: ['server.view'],
    visibleModules: ['hosts']
  };
  applyWorkspaceModuleVisibility();
  check(
    byId('showMetrics').hidden && byId('metricsDock').hidden && !byId('metricCards').textContent,
    'Revoking permissions removes the live data'
  );
  state.teams.activeTeam = null;
  state.setup.mode = 'offline';
  applyWorkspaceModuleVisibility();
  byId('showFiles').click();
  check(
    !byId('terminalFocus') && byId('terminalSearch').offsetWidth && byId('terminalLayout').offsetWidth,
    'Terminal toolbar keeps search and split controls without the focus button'
  );
  showView('servers');
  check(els.serversView.offsetWidth && document.querySelector('.app-topbar').offsetWidth, 'Hosts navigation stays visible');
}

async function exerciseFiles() {
  await openFileLibrary();
  check(!byId('fileHostPicker').hidden && byId('fileHostResults').children.length === 2, 'SFTP lists saved hosts');
  check(
    els.ftpLocalPathInput.previousElementSibling.children[0].title === 'D:\\',
    'Windows root is preserved in breadcrumbs'
  );
  await openFileHost(state.projects[0]);
  const session = getFtpSession();
  check(session.connected && state.ftpLocalCurrentPath === 'D:\\work\\demo', 'File session keeps the local endpoint');
  check(byId('fileProtocol').textContent === 'SFTP' && dashboardStats().counts.SFTP === 1, 'One protocol across views');
  check(els.connectedServerTabs.querySelector('.server-tab-select').title.includes('SFTP'), 'SFTP in the host tab');
  checkTool('disconnectFtpButton', 'Disconnect SFTP');
  check(fileProtocolLabel({ id: 'legacy', ftp: { port: 21 } }) === 'FTP', 'Name plain FTP correctly');
  const selected = els.ftpLocalFileList.querySelector('.ftp-row');
  selected.click();
  check(!byId('ftpUploadButton').disabled, 'Selected file can be uploaded');
  els.ftpLocalFilter.value = 'no matching files';
  els.ftpLocalFilter.dispatchEvent(new Event('input'));
  check(!selectedFtpLocalEntry() && byId('ftpUploadButton').disabled, 'Hidden selections cannot be transferred');
  els.ftpLocalFilter.value = '';
  els.ftpLocalFilter.dispatchEvent(new Event('input'));
  const undo = (target) => press('z', { ctrlKey: true }, target);
  recordFtpTransferUndo(session, { kind: 'upload', sessionId: session.sessionId, entries: [{path: '/www/test'}] });
  showView('servers');
  undo(els.serversButton);
  showView('project');
  byId('RemoteEndpoint').click();
  undo(byId('fileHostScope'));
  press('Escape', {}, byId('fileHostScope'));
  check(byId('fileHostPicker').hidden, 'Escape returns from host selection');
  byId('showTransfers').click();
  undo(byId('closeHistory'));
  byId('closeHistory').click();
  undo(els.ftpLocalFilter);
  check(session.undoStack.length === 1 && !window.deployerx.deletes().length, 'Undo never reaches a hidden file pane');
  const beforeUndo = session.listRequest;
  undo(byId('showTransfers'));
  await waitFor(() => session.listRequest > beforeUndo && !fileActivities.size, 'Undo refreshes the original session');
  check(window.deployerx.deletes()[0] === '/www/test', 'Undo targets the original transfer');
  const delayed = refreshFtpList('/slow');
  await refreshFtpList('/new');
  window.deployerx.finishList();
  await delayed;
  check(state.ftpCurrentPath === '/new', 'A late listing cannot replace a newer one');
  const name = promptFileName('New folder name');
  const dialog = byId('fileNameDialog');
  byId('fileNameInput').value = '../outside';
  dialog.querySelector('form').requestSubmit();
  check(dialog.open, 'Reject paths in a file name');
  byId('fileNameInput').value = 'folder';
  byId('fileNameInput').dispatchEvent(new Event('input'));
  dialog.querySelector('form').requestSubmit();
  check((await name) === 'folder', 'Default dialog submission saves the name');
  const transfer = uploadFtpPaths([state.ftpLocalEntries[0].path]);
  await waitFor(() => fileWorkspace.transfers[0]?.bytes === 40, 'Progress reaches the active transfer');
  byId('showTransfers').click();
  checkTool('closeHistory', 'Close transfer history');
  check(byId('historyRows').querySelector('progress').value === 40, 'Transfer progress is rendered');
  byId('historyRows').querySelector('[data-action="cancel"]').click();
  await transfer;
  check(fileWorkspace.transfers[0].status === 'canceled', 'Cancel one transfer');
  byId('closeHistory').click();
  await openProject('beta');
  byId('transferHistoryButton').click();
  byId('historyRows').querySelector('[data-action="retry"]').click();
  await waitFor(() => window.deployerx.uploads().length === 2, 'Retry starts a new request');
  const [original, retry] = window.deployerx.uploads();
  check(
    retry.sessionId === session.sessionId &&
      original.transferId !== retry.transferId &&
      retry.remoteDirectory === '/new',
    'Retry uses the original host and directory'
  );
  window.deployerx.finishUpload();
  await waitFor(() => fileWorkspace.transfers[0].status === 'completed', 'Retry succeeds');
  byId('clearCompleted').click();
  check(labelOf(byId('historyRows')) === 'No transfers yet', 'Cleared history shows the empty state');
  byId('historyFilters').querySelector('[data-filter="failed"]').click();
  check(labelOf(byId('historyRows')) === 'No failed transfers', 'History names the selected filter');
  byId('closeHistory').click();
  check(!fileWorkspace.transfers.length, 'Clear finished transfers');
  await connectTerminal();
  const canceledId = state.activeTerminalSessionId;
  check(canceledId && !byId('connectionProgress').hidden, 'Second host is connecting');
  byId('cancelConnection').click();
  await window.deployerx.emitTerminal('connected', canceledId);
  check(
    !state.terminalConnected && !state.activeTerminalSessionId && byId('connectionProgress').hidden,
    'Late connection events cannot reopen a canceled shell'
  );
  const split = byId('terminalLayout');
  check(split.hidden, 'A single terminal on a different host hides split');
  await openConnectedServer('alpha', { preferShell: true });
  check(
    state.activeProjectTab === 'ssh' && byId('terminalGrid').dataset.panes === '6' && split.offsetWidth,
    'Host tab restores the SSH layout'
  );
  const closing = closeTerminalTab(getTerminalSession().tabId, 'others');
  closeConfirmModal(true);
  await closing;
  check(getTerminalTabs().length === 1 && split.hidden && !split.offsetWidth, 'Closing the other terminals hides split again');
}

async function exerciseAccount() {
  state.setup.mode = 'cloud';
  state.auth.session = { uid: 'tester', displayName: 'First Name' };
  state.teams.activeTeam = { role: 'owner', name: 'Example' };
  showView('profile');
  els.topProfileButton.click();
  check(labelOf(els.topProfileLogoutButton) === 'Sign out', 'Signed-in account action');
  closeTopProfileMenu();
  els.profileLastName.value = 'Changed';
  await saveProfileName();
  check(els.profilePageName.textContent === 'First Changed', 'Profile save uses returned display name');
  state.teams.members = [
    { uid: 'tester', displayName: 'First Changed', role: 'owner', email: 'owner@example.test' },
    { uid: 'second', displayName: 'Alex', role: 'admin', email: 'alex@example.test' }
  ];
  renderTeamView();
  setSettingsTab('members');
  showView('team');
  const search = byId('workspaceMemberSearch');
  const edit = els.teamMembersList.querySelector('[data-edit-member="second"]');
  edit.click();
  const editor = byId(edit.getAttribute('aria-controls'));
  const role = editor.querySelector('[data-member-role]');
  role.value = 'member';
  search.value = 'OWNER@';
  search.dispatchEvent(new Event('input'));
  check(editor.hidden && els.workspaceUserCount.textContent === '1 of 2 members', 'Search includes email addresses');
  search.value = '';
  search.dispatchEvent(new Event('input'));
  check(!editor.hidden && editor.offsetWidth && role.value === 'member', 'Preserve access edits while filtering');
  edit.click();
  openAddWorkspaceUserModal();
  const choices = document.querySelectorAll('.workspace-user-method-option');
  check(choices[1].offsetTop > choices[0].offsetTop, 'Stack the two member actions');
  for (const choice of choices) {
    const mark = choice.querySelector('.workspace-user-method-check');
    check(
      (getComputedStyle(mark).visibility === 'visible') === choice.querySelector('input').checked,
      'Mark only the selected method'
    );
  }
  closeAddWorkspaceUserModal();
  state.teams.members = [];
  showView('profile');
  state.setup.mode = 'offline';
  state.auth.session = null;
  state.teams.activeTeam = null;
  await refreshCurrentPage();
  check(state.currentView === 'profile', 'Refresh stays on the profile page');
}

async function exerciseLabels() {
  showView('servers');
  els.topProfileButton.click();
  check(labelOf(els.topProfileLogoutButton) === 'Sign in', 'Local mode offers sign-in');
  check(labelOf(els.topProfileMenuButton) === 'My profile', 'Profile menu uses sentence case');
  byId('accountSettings').click();
  check(state.currentView === 'team', 'Settings menu navigates to Settings');
  for (const [key, label] of Object.entries({
    workspace: 'Workspace',
    members: 'Users & permissions',
    backup: 'Backup & restore',
    integrations: 'Integrations',
    notifications: 'Notifications',
    about: 'About'
  })) {
    setSettingsTab(key);
    const nav = document.querySelector('[data-settings-tab="' + key + '"]');
    const title = document.querySelector('[data-settings-panel="' + key + '"] h2');
    check(labelOf(nav) === label && labelOf(title) === label, 'Settings title and navigation must agree on ' + label);
  }
  check(labelOf(byId('settingsExportAccountButton')) === 'Export backup', 'Export is labeled as a backup');
  showView('servers');
  openCreateModal();
  check(labelOf(els.projectModalTitle) === 'New host', 'Creation title');
  for (const [step, label] of ['Host details', 'SSH connection', 'Proxy and VPN', 'File transfer'].entries()) {
    setProjectModalStep(step);
    const panel = getProjectModalSteps().panels[step];
    check(labelOf(panel.querySelector('h3')).startsWith(label), 'Host step ' + label);
  }
  check(labelOf(els.projectModalSaveButton) === 'Save host', 'Save action matches the creation title');
  els.modalServerType.value = 'vnc';
  els.modalServerType.dispatchEvent(new Event('change'));
  setProjectModalStep(1);
  for (const protocol of ['vnc', 'rdp']) {
    document.querySelector('[data-windows-protocol="' + protocol + '"]').click();
    check(labelOf(els.modalWindowsConnectionHeading) === 'Windows connection', 'Stable Windows heading');
    check(labelOf(els.modalWindowsHostLabel) === 'Host or IP address', 'Windows address field');
  }
  els.projectModalCancelButton.click();
  state.setup.firebase = { configured: true };
  showWelcomePanel();
  check(byId('welcomeLocal').offsetWidth, 'First launch offers local mode');
  byId('welcomeRegister').click();
  check(labelOf(els.authPanel.querySelector('.cloud-auth-title')) === 'Create an account', 'Registration heading');
  check(labelOf(els.authSubmitButton) === 'Create account', 'Registration action');
  updateAuthMode('login');
  check(labelOf(els.authSubmitButton) === 'Sign in', 'Sign-in action');
  els.forgotPasswordButton.click();
  check(!els.authPassword.required && !els.authPassword.offsetWidth, 'Recovery only needs an email address');
  els.authEmail.value = 'test@example.test';
  els.authSubmitButton.click();
  await waitFor(() => els.firebaseConfigWarning.textContent.includes('Reset email sent'), 'Recovery by email');
  els.authFooterSwitchButton.click();
  check(els.authPassword.required && els.authPassword.offsetWidth, 'Sign in restores the password field');
  showEmailVerificationNotice('test@example.test');
  check(
    !els.authPassword.offsetWidth && byId('resendVerificationButton').offsetWidth,
    'Show verification actions separately'
  );
  byId('verificationSignInButton').click();
  check(
    els.authPassword.offsetWidth && els.authEmail.value === 'test@example.test',
    'Return to sign in without bypassing verification'
  );
  setSetupVisibility(false);
}

async function checkCompactLayout(width) {
  await waitFor(() => innerWidth === width, 'Wait for resize');
  for (const view of ['servers', 'team']) {
    if (view === 'team') setSettingsTab('notifications');
    showView(view);
    const panel = view === 'team' ? els.teamView : els.serversView;
    const toolbar = document.querySelector('.app-topbar').getBoundingClientRect();
    const title = document.querySelector('.window-titlebar').getBoundingClientRect();
    const rect = id => byId(id).getBoundingClientRect();
    check(document.querySelector('.window-brand img').naturalWidth > 0, 'Use the DeployerX logo');
    check(title.height === 42 && toolbar.height === (view === 'team' ? 42 : 88) && panel.getBoundingClientRect().top === toolbar.bottom,
      'No blank space below the title bar or navigation');
    check(rect('themeToggle').right <= rect('topProfileButton').left && rect('topProfileButton').right <= title.right &&
      rect('topProfileButton').bottom <= title.bottom && !byId('titleSettings'), 'Account button follows the theme switch in the title bar');
    check(rect('workspaceSearchToggle').right <= rect('topNotificationsButton').left, 'Search before the bell');
    if (view === 'team') {
      check(!els.serversButton.offsetWidth && !byId('sftpButton').offsetWidth && !els.hostPickerButton.offsetWidth && byId('settingsBack').offsetWidth, 'Only the title bar remains in Settings');
    } else {
      check(rect('serversButton').top >= title.bottom && rect('sftpButton').top >= title.bottom, 'Hosts and SFTP below the title');
    }
    check(rect('topNotificationsButton').right <= rect('themeToggle').left && rect('themeToggle').bottom <= title.bottom,
      'Notifications and theme share the right side of the title bar');
    check(document.documentElement.scrollHeight === innerHeight, 'Only the active view scrolls');
    check(panel.scrollWidth <= panel.clientWidth + 1, 'No overflow in ' + view);
  }
  check(!byId('settingsThemePanel') && !byId('settingsDestination').querySelector('option[value="theme"]'), 'No theme picker remains in Settings');
  check(els.themeToggle.offsetWidth && els.themeToggle.getBoundingClientRect().right <= innerWidth, 'Appearance switch fits the top bar');
  const navigation = document.querySelector('.compact-settings-nav');
  check(!!navigation.offsetWidth === width <= 900, 'Compact settings navigation follows viewport width');
  if (navigation.offsetWidth) {
    const page = byId('settingsDestination');
    page.value = 'about';
    page.dispatchEvent(new Event('change'));
    check(byId('settingsAboutPanel').offsetWidth, 'Compact settings navigation opens the selected page');
  }
}
