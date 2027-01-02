// Run with Electron. The preload supplies local session events without opening a network connection.
if (process.type === 'renderer') {
  const { contextBridge } = require('electron');
  const stopped = [];
  const uploads = [];
  const deleted = [];
  let terminalEvent;
  let mcpEvent;
  const stoppedMcp = [];
  let rdpEvent, vncEvent;
  let vncStartError;
  let finishFtp;
  contextBridge.exposeInMainWorld('deployerx', {
    getSetup: async () => ({ setupComplete: true, mode: 'offline' }),
    listProjects: async () => ({ projects: [] }),
    onTerminalEvent: (callback) => { terminalEvent = callback; },
    onMcpTerminalEvent: callback => { mcpEvent = callback; },
    emitMcp: (type, sessionId, payload) => mcpEvent({ projectId: 'api', projectName: 'API gateway', type, sessionId, payload }),
    stopMcpSession: async id => { stoppedMcp.push(id); },
    stoppedMcp: () => stoppedMcp,
    startTerminal: async ({ sessionId }) => ({ sessionId }),
    emitTerminal: (type, sessionId, payload) => terminalEvent({ type, sessionId, payload }),
    stopTerminal: async (sessionId) => {
      stopped.push(sessionId);
      await terminalEvent({ type: 'closed', sessionId });
    },
    getTerminalHomeDirectory: async () => ({ path: '/home/deploy' }),
    listTerminalDirectory: async ({ path }) => ({
      path,
      items: ['apps', 'backups', 'logs', 'releases', 'README.md'].map((name) => ({
        name, path: path + '/' + name, type: name.endsWith('.md') ? 'file' : 'directory', size: 1418
      }))
    }),
    resizeTerminal: () => {},
    getProjectLocalSettings: async () => ({}),
    localList: async () => ({ path: '/local', items: [] }),
    ftpConnect: ({ sessionId }) => new Promise((resolve) => {
      finishFtp = () => resolve({ sessionId, path: '/files' });
    }),
    finishFtp: () => finishFtp(),
    ftpList: async ({ path }) => ({ path, items: [] }),
    ftpUpload: async ({ sessionId }) => { uploads.push(sessionId); },
    ftpDownloadToDirectory: async ({ entry }) => {
      if (entry.name === 'missing') throw new Error('Private error detail');
      return { localPath: '/local/' + entry.name };
    },
    uploads: () => uploads,
    ftpDisconnect: async (id) => { stopped.push(id); },
    startServerMonitoring: async () => {},
    deleteProject: async (id) => { deleted.push(id); },
    deleted: () => deleted,
    stopServerMonitoring: async (id) => { stopped.push(id); },
    rdpFiles: {},
    onRdpEvent: callback => { rdpEvent = callback; },
    onVncEvent: callback => { vncEvent = callback; },
    desktopError: (protocol, sessionId, message) =>
      (protocol === 'rdp' ? rdpEvent : vncEvent)({ type: 'proxy-error', sessionId, message }),
    startRdp: async ({ projectId }) => ({ sessionId: 'rdp-' + projectId }),
    failNextVncStart: message => { vncStartError = message; },
    startVnc: async ({ projectId }) => {
      const message = vncStartError;
      vncStartError = '';
      if (message) throw new Error(message);
      return { sessionId: 'vnc-' + projectId };
    },
    stopRdp: async (id) => { stopped.push(id); },
    stopVnc: async (id) => { stopped.push(id); },
    stopped: () => stopped
  });
} else {
  const { app, BrowserWindow } = require('electron');
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');

  app.disableHardwareAcceleration();
  app.whenReady().then(async () => {
    const window = new BrowserWindow({
      show: false, width: 1500, height: 880,
      webPreferences: { preload: __filename, partition: 'server-tabs-test', backgroundThrottling: false }
    });
    const run = (fn) => window.webContents.executeJavaScript('(' + fn.toString() + ')()');
    try {
      await window.loadFile(path.join(__dirname, 'index.html'));
      // Reopen the app with the previous release's expanded navigation preference.
      await run(() => localStorage.setItem('deployerx.sidebarCollapsed', 'false'));
      await window.loadFile(path.join(__dirname, 'index.html'));
      await run(prepareSessions);
      const captureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'deployerx-server-tabs-'));
      const capture = async (name) => {
        window.webContents.invalidate();
        await window.webContents.capturePage();
        window.webContents.invalidate();
        await new Promise((resolve) => setTimeout(resolve, 300));
        const target = path.join(captureRoot, name + '.png');
        await fs.writeFile(target, (await window.webContents.capturePage()).toPNG());
        return target;
      };
      const screenshot = await capture('server-tabs');
      await run(checkNavigation);
      await run(checkMcpOnlyHost);
      window.setSize(1000, 720);
      await run(checkOverflow);
      window.setContentSize(1500, 900);
      await run(prepareSessions);
      await run(checkOverview);
      await capture('overview');
      await run(checkMonitor);
      await capture('monitor');
      await run(checkDisconnected);
      await capture('ssh-disconnected');
      await run(checkConnected);
      await capture('ssh-connected');
      await run(checkMcpTabs);
      await run(checkServerEdit);
      await capture('edit-server');
      await run(checkDelete);
      window.setContentSize(1024, 720);
      await run(checkCompact);
      await run(checkHostPicker);
      await capture('host-picker');
      await run(checkTerminalMenu);
      await run(checkDesktopProgress);
      process.stdout.write(JSON.stringify({ ok: true, screenshot }) + '\n');
      app.exit(0);
    } catch (error) {
      process.stderr.write((error.stack || error.message) + '\n');
      app.exit(1);
    }
  });
}

async function prepareSessions() {
  window.check = (condition, message) => { if (!condition) throw new Error(message); };
  window.settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  window.checkSingleWorkspace = () => {
    const workspace = document.querySelector('.workspace').getBoundingClientRect();
    check(!document.querySelector('.sidebar, #serverSearch, #projectList, #sidebarToggleButton'), 'No legacy host navigation or toggle');
    check(Math.abs(workspace.left) <= 1 && Math.abs(workspace.width - innerWidth) <= 1, 'Workspace spans the window without an empty left column');
  };
  window.bar = els.connectedServerTabs;
  window.tabs = () => Array.from(bar.children, (tab) => tab.dataset.serverId).join(',');
  window.select = (id) => bar.querySelector('[data-server-id="' + id + '"] .server-tab-select').click();
  window.checkSshToolbar = () => {
    const actions = els.projectView.querySelector(':scope > .view-header .header-actions');
    check(!actions.querySelector('[aria-label*="template" i]') && !/templates/i.test(actions.textContent), 'SSH toolbar omits Templates');
    check(els.editProjectButton.offsetWidth && els.disconnectTerminalButton.offsetWidth, 'SSH toolbar keeps Edit and Disconnect');
  };
  window.confirmDisconnect = async () => {
    const symbol = els.confirmModal.querySelector('.disconnect-symbol');
    const animations = () => symbol.getAnimations({ subtree: true });
    check(!animations().length, 'The plug waits for confirmation');
    els.confirmModalConfirmButton.click();
    const motion = animations();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      check(!motion.length, 'Skip unplug motion when reduced motion is preferred');
    } else {
      check(motion.length === 2 && els.confirmModal.offsetWidth, 'Keep the dialog visible while both plug halves move');
      const positions = fraction => {
        for (const animation of motion) animation.currentTime = animation.effect.getTiming().duration * fraction;
        return Array.from(symbol.children, part => part.getBoundingClientRect().x);
      };
      const start = positions(0);
      const apart = positions(.55);
      check(apart[0] < start[0] && apart[1] > start[1], 'The two ends pull in opposite directions');
      els.confirmModalConfirmButton.click();
      check(animations()[0] === motion[0], 'A repeated click cannot restart the animation');
      await Promise.all(motion.map(animation => animation.finished));
    }
    await settle();
    check(!els.confirmModal.offsetWidth && !els.confirmModal.hasAttribute('aria-busy'), 'Reset the dialog after disconnect');
  };
  window.closeServer = async (id, confirm = true) => {
    bar.querySelector('[data-server-id="' + id + '"] .server-tab-close').click();
    check(!els.confirmModal.classList.contains('hidden'), 'Disconnect asks for confirmation');
    check(document.activeElement === els.confirmModalCancelButton, 'Cancel is the default disconnect action');
    check(els.confirmModal.querySelector('.disconnect-symbol').getBoundingClientRect().width > 0, 'Show the connection path');
    if (id === 'desktop') {
      check(els.confirmModalTitle.textContent === 'Disconnect Windows desktop?' &&
        document.getElementById('confirmModalAddress').textContent === 'RDP · desktop.example.test:3389',
        'A background disconnect identifies the selected desktop, not the foreground files tab');
    }
    if (confirm) return confirmDisconnect();
    els.confirmModalCancelButton.click();
    check(!els.confirmModal.offsetWidth, 'Cancel immediately without unplugging');
    await settle();
  };
  window.connectShell = async (id) => {
    await openProject(id);
    await connectTerminal();
    const sessionId = state.activeTerminalSessionId;
    await window.deployerx.emitTerminal('connected', sessionId);
    await window.deployerx.emitTerminal('log', sessionId, 'deploy@' + id + ':~$ ');
    return sessionId;
  };
  await settle();
  applyTheme('deployerx-dark', { persist: false, announce: false });
  state.projects = [
    { id: 'files', name: 'File archive', group: 'Internal', ftp: { host: 'files.example.test' } },
    { id: 'api', name: 'API gateway', group: 'Production', pinned: true, commands: ['echo {{project_name}}', 'uptime'] },
    { id: 'worker', name: 'Worker east', group: 'Production' },
    { id: 'desktop', name: 'Windows desktop', group: 'Internal', serverType: 'rdp', rdp: { host: 'desktop.example.test' } }
  ].map((item) => normalizeProject({ serverType: 'ubuntu', ssh: { host: item.id + '.example.test', username: 'deploy' }, ...item }));
  renderProjects();
  checkSingleWorkspace();
  check(bar.offsetHeight === 0, 'Empty bar takes no space');
  window.first = await connectShell('api');
  await openNewTerminalTab();
  window.second = state.activeTerminalSessionId;
  check(first !== second && tabs() === 'api', 'Two shells share one server tab');
  await window.deployerx.emitTerminal('connected', second);
  await window.deployerx.emitTerminal('log', second, 'deploy@api:~$ ');
  window.worker = await connectShell('worker');
  await openProject('files');
  setProjectTab('ftp');
  const connecting = connectFtp();
  await settle();
  select('worker');
  window.deployerx.finishFtp();
  await connecting;
  window.files = getFtpSession('files').sessionId;
  check(files && !state.ftpSessionId && !getFtpSession('worker').connected, 'Delayed FTP connection belongs to the original server');
  Object.assign(state, { rdpSessionId: 'remote', rdpProjectId: 'desktop', rdpProtocol: 'rdp' });
  setRdpStatus('connected', 'Connected');
  select('api');
  await settle();
  check(tabs() === 'api,worker,files,desktop', 'Tabs follow connection order across protocols');
  check(state.activeTerminalSessionId === second && els.terminalTabs.childElementCount === 2, 'Restores selected shell');
  const buffer = terminal.buffer.active;
  const output = Array.from({ length: buffer.length }, (_, index) => buffer.getLine(index).translateToString(true)).join('\n');
  check(output.includes('deploy@api') && !output.includes('worker'), 'Rapid switches keep the previous server out of terminal output');
  check(bar.querySelector('[aria-current]')?.textContent.includes('API gateway'), 'Active server is highlighted');
  check(bar.getBoundingClientRect().bottom <= els.projectView.getBoundingClientRect().top, 'Server tabs sit above the project header');
  check(els.projectView.getBoundingClientRect().bottom <= innerHeight + 1, 'Project fits below the tabs');
  checkSingleWorkspace();
}

async function checkNavigation() {
  els.serversButton.click();
  checkSingleWorkspace();
  const api = els.projectGrid.querySelector('[data-host-id="api"]');
  check(api.querySelector('[data-host-action="favorite"][aria-pressed="true"]')?.offsetWidth, 'Connected favorite retains its star');
  const production = api.closest('.hostGroup');
  check(production.querySelector('.groupHeading .ellipsis').textContent === 'Production' &&
    production.querySelector('.count').textContent === '2', 'Connected favorite counts toward its original folder');
  const sort = document.getElementById('hostSort');
  sort.click();
  check(els.projectGrid.querySelector('[data-host-id="api"]').closest('.hostGroup').querySelector('.card').dataset.hostId === 'worker',
    'Descending name sort applies within each folder');
  sort.click();
  els.projectGrid.querySelector('[data-host-group="Production"]').click();
  check(els.projectGrid.querySelector('[data-host-id="api"] .sessionPick')?.offsetWidth, 'Original group shows the connected host and its terminals');
  els.projectGrid.querySelector('[data-host-scope="all"]').click();
  check(els.projectGrid.querySelectorAll('[data-host-id="api"]').length === 1, 'Connected favorite has one inventory card');
  document.getElementById('workspaceSearchToggle').click();
  const input = document.getElementById('workspaceSearchInput');
  input.value = 'no matches';
  input.dispatchEvent(new Event('input'));
  check(workspaceSearch.isOpen() && tabs() === 'api,worker,files,desktop', 'Global search leaves connected tabs intact');
  workspaceSearch.close();
  state.projects.reverse();
  renderProjects();
  showView('dashboard');
  check(!bar.querySelector('[aria-current]') && tabs() === 'api,worker,files,desktop', 'Navigation and data refresh preserve tabs');
  select('files');
  await settle();
  check(state.activeProjectTab === 'ftp' && state.ftpSessionId === files, 'Reopens live FTP even with an SSH host');
  await closeServer('desktop', false);
  check(!window.deployerx.stopped().length, 'Cancel preserves every session');
  await closeServer('desktop');
  check(state.activeProject.id === 'files' && window.deployerx.stopped().join() === 'remote', 'Closing a background desktop keeps FTP active');
  select('api');
  await settle();
  await window.deployerx.emitTerminal('closed', second);
  select('worker');
  select('api');
  await settle();
  check(state.activeTerminalSessionId === first, 'Switches to a surviving live shell');
  await openNewTerminalTab();
  const third = state.activeTerminalSessionId;
  await window.deployerx.emitTerminal('connected', third);
  setProjectTab('ftp');
  const connecting = connectFtp();
  await settle();
  window.deployerx.finishFtp();
  await connecting;
  const apiFiles = state.ftpSessionId;
  const uploading = uploadFtpPaths(['/local/one', '/local/two']);
  select('files');
  await uploading;
  check(window.deployerx.uploads().join() === [apiFiles, apiFiles].join(), 'Switching servers mid-transfer preserves the destination');
  check(state.recentActivity[0].projectId === 'api' && state.recentActivity[0].action === 'Upload completed', 'Background transfer stays with the original server');
  check(dashboardStats().connected === 3 && dashboardStats().counts.SFTP === 2 && dashboardStats().counts.FTP === 0, 'Hosts with both SFTP and SSH are counted once');
  els.serversButton.click();
  const favorites = els.projectGrid.querySelectorAll('[data-host-id]:has([data-host-action="favorite"][aria-pressed="true"])');
  check(favorites.length === 1 && favorites[0].dataset.hostId === 'api', 'One favorite remains in the grouped inventory');
  const resume = favorites[0].querySelector('[data-host-action="launch"]');
  check(resume.offsetWidth && resume.textContent.trim() === 'Resume', 'Connected favorite offers Resume');
  resume.click();
  await settle();
  check(tabs() === 'api,worker,files' && state.activeProjectTab === 'ftp' && state.ftpSessionId === apiFiles, 'SSH and FTP share a tab and remember the selected service');
  state.serverMonitoring.entries.api = { sessionId: 'monitor' };
  await closeServer('api');
  check(window.deployerx.stopped().join() === ['remote', 'monitor', first, third, apiFiles].join(), 'Only selected server sessions are stopped');
  check(state.activeTerminalSessionId === worker && tabs() === 'worker,files', 'Closing active server selects its neighbor');
  check(state.projects.length === 4 && state.projects.find((project) => project.id === 'api').pinned, 'Saved projects and favorite survive');
  await window.deployerx.emitTerminal('closed', worker);
  check(tabs() === 'worker,files' && els.connectTerminalButton.offsetWidth && dashboardStats().connected === 1,
    'Network disconnect leaves the host open for a new connection without counting it as live');
  select('files');
  await settle();
  bar.querySelector('[data-server-id="worker"] .server-tab-close').click();
  await settle();
  check(tabs() === 'files' && !els.confirmModal.offsetWidth && state.activeProject.id === 'files',
    'An idle host closes without a disconnect prompt or disturbing another host');
  await closeServer('files');
  check(window.deployerx.stopped().at(-1) === files && !bar.offsetHeight && state.currentView === 'servers', 'Closing last tab disconnects FTP and returns to Hosts');
  check(els.projectGrid.querySelectorAll('[data-host-id]').length === 4, 'Closing sessions leaves all saved hosts in the library');
}

async function checkMcpOnlyHost() {
  const api = window.deployerx;
  api.emitMcp('connecting', 'mcp-first', { username: 'deploy' });
  api.emitMcp('started', 'mcp-first', {});
  api.emitMcp('log', 'mcp-first', 'first result');
  const tab = bar.querySelector('[data-server-id="api"]');
  const badge = tab.querySelector('small');
  const width = tab.offsetWidth;
  check(badge.textContent === '1' && state.currentView === 'servers', 'Background MCP opens a host without taking focus');
  api.emitMcp('completed', 'mcp-first', { exitCode: 0 });
  check(tab.isConnected && badge.textContent === '0' && !dashboardStats().connected,
    'An idle MCP host stays open without counting as connected');
  check(tab.offsetWidth === width, 'The MCP badge keeps the tab width stable (' + width + ' to ' + tab.offsetWidth + ')');
  api.emitMcp('connecting', 'mcp-next', { username: 'deploy' });
  check(bar.firstElementChild === tab && tabs() === 'api' && badge.textContent === '1', 'Next command reuses the same host tab');
  api.emitMcp('failed', 'mcp-next', 'Connection lost');
  check(tab.isConnected && badge.textContent === '0' && !dashboardStats().connected, 'A failed command leaves the host idle');
  select('api');
  await settle();
  const agent = getTerminalSession();
  check(agent?.readOnly && agent.output.includes('first result') && agent.output.includes('Connection lost'),
    'The idle host opens the agent transcript');
  tab.querySelector('.server-tab-close').click();
  await settle();
  check(!bar.childElementCount && !els.confirmModal.offsetWidth && !api.stoppedMcp().length,
    'Closing the idle host requires no disconnect or stop request');
}

async function checkOverflow() {
  applyTheme('deployerx-light', { persist: false, announce: false });
  for (let i = 0; i < 10; i++) {
    const id = 'server-' + i;
    state.projects.push(normalizeProject({ id, name: 'Very long server name <test> #' + i, ssh: { host: 'server.example.test' } }));
    Object.assign(getTerminalSession(id, true), { sessionId: id, connected: true });
  }
  renderProjects();
  select('server-9');
  await settle();
  const active = bar.querySelector('[aria-current]').parentElement;
  check(bar.scrollWidth > bar.clientWidth && bar.scrollLeft > 0, 'Many servers scroll horizontally');
  check(active.getBoundingClientRect().right <= bar.getBoundingClientRect().right + 1, 'Active tab and close icon scroll into view');
  check(!bar.querySelector('test') && document.documentElement.scrollWidth === innerWidth, 'Long names stay inside the strip as plain text');
  els.hostPickerButton.click();
  const trigger = els.hostPickerButton.getBoundingClientRect();
  const popup = els.hostPicker.getBoundingClientRect();
  check(trigger.left >= bar.getBoundingClientRect().right && trigger.right <= innerWidth, 'Host picker stays visible when the tab strip overflows');
  check(popup.top >= trigger.bottom && popup.right <= innerWidth && popup.width > 250, 'Popup fits beneath the trigger at the right edge');
  els.hostPicker.hidePopover();
  active.querySelector('button').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
  check(document.activeElement === bar.querySelector('.server-tab-select'), 'Keyboard navigation can reach the first server');
  els.appShell.classList.add('rdp-fullscreen');
  check(!bar.offsetHeight && els.projectView.clientHeight === innerHeight, 'Full screen reserves no tab space');
  els.appShell.classList.remove('rdp-fullscreen');
  resetWorkspaceData();
  check(!bar.childElementCount && !bar.offsetHeight, 'Workspace reset clears all tabs');
  check(!state.activeProtocols.size && !state.recentActivity.length, 'Workspace reset clears recent activity');
}

async function checkOverview() {
  state.projects.push(...['staging', 'cache'].map((id) => normalizeProject({
    id, name: id === 'staging' ? 'Web staging' : 'Cache west', group: id === 'staging' ? 'Testing' : 'Production',
    serverType: 'debian', ssh: { host: id + '.example.test', username: 'deploy' }
  })));
  check(state.recentActivity.length === 4, 'Extra shells and navigation do not duplicate connections');
  const desktop = state.projects.find((project) => project.id === 'desktop');
  check(dashboardStats().counts.RDP === 1, 'RDP counts as a connection');
  check(dashboardStats([{ ...desktop, serverType: 'vnc' }]).counts.VNC === 1, 'VNC counts as a connection');
  select('files');
  await settle();
  await downloadFtpEntries([{ name: 'missing', path: '/private/missing' }]);
  check(state.recentActivity[0].action === 'Download failed', 'Unsuccessful transfer is recorded');
  await openProject('staging');
  await connectTerminal();
  await window.deployerx.emitTerminal('failed', state.activeTerminalSessionId, 'Private error detail');
  const cacheId = await connectShell('cache');
  await window.deployerx.emitTerminal('closed', cacheId);
  select('files');
  await settle();
  await downloadFtpEntries([{ name: 'example', path: '/private/example' }]);
  await window.deployerx.emitTerminal('upload-complete', second, { fileName: 'example', remotePath: '/private/example' });
  // Give the simulated events distinct times for the visual fixture.
  state.recentActivity.forEach((event, index) => { event.timestamp -= index * 73000; });
  showView('dashboard');
  renderProjects();
  els.toast.classList.remove('visible');
  await settle();
  const values = Array.from(els.dashboardStatsGrid.querySelectorAll('.dashboard-stat-value'), (element) => element.textContent);
  check(values.slice(0, 3).join() === '6,4,2', 'Overview counts all protocols and excludes disconnected servers');
  check(els.dashboardProtocols.querySelector('[data-protocol="SSH"] strong').textContent === '2', 'Summary counts servers, not shells');
  const feed = els.dashboardRecentActivity;
  check(feed.querySelectorAll('time[datetime]').length === 10, 'Timestamped events survive navigation and refresh');
  check(['Disconnected', 'Connection failed', 'Upload completed', 'Download completed'].every((text) => feed.textContent.includes(text)), 'Connections, failures and transfers appear in activity');
  check(!/private|example/.test(feed.textContent.toLowerCase()), 'No file paths or diagnostic messages in activity');
  check(!/Fleet Groups|Launch Controls|Node Readiness/i.test(els.dashboardView.innerText), 'Overview has no duplicate controls or readiness score');
}

async function checkMonitor() {
  showView('server-monitoring');
  for (const [id, cpu, memory, used] of [['api', 18.4, 3, 50], ['worker', 32.8, 5, 72]]) {
    const entry = state.serverMonitoring.entries[id];
    const gb = 1024 ** 3;
    handleServerMonitoringEvent({ type: 'sample', projectId: id, sessionId: entry.sessionId, sample: {
      cpu: { usagePercent: cpu, cores: 4 },
      memory: { usagePercent: memory / 8 * 100, usedBytes: memory * gb, totalBytes: 8 * gb },
      storage: [{ mount: '/', usagePercent: used / 2, usedBytes: used * gb, totalBytes: 200 * gb }],
      system: { uptimeSeconds: 2376840 + used * 4250, hostname: id }
    } });
  }
  renderServerMonitoring();
  await settle();
  const totals = Array.from(els.serverMonitoringReadiness.querySelectorAll('strong'), (element) => element.textContent);
  check(els.serverMonitoringStatus.textContent === '2 of 5 live' && totals.join() === '0,2,1', 'Readiness reflects live samples and SSH requirements for eligible servers');
}

async function checkDisconnected() {
  await openProject('staging');
  els.terminalTabs.querySelector('[data-terminal-tab-close]').click();
  await settle();
  check(state.currentView === 'servers' && els.serversView.offsetWidth && !els.projectView.offsetWidth,
    'Closing the last disconnected terminal returns to Hosts');
  await openProject('staging');
  await settle();
  window.directoryVisible = () => Boolean(document.getElementById('directoryRail').offsetWidth);
  check(!directoryVisible() && !els.directoryRailToggle.offsetWidth, 'Before SSH the terminal gets the full width');
  check(!els.projectView.contains(els.deleteProjectButton), 'Project toolbar has no delete action');
  checkSshToolbar();
  const previousSettingsTab = state.settingsTab;
  els.topProfileButton.click();
  els.accountSettings.click();
  check(els.teamView.offsetWidth && !els.projectView.offsetWidth, 'Settings opens from SSH');
  check(els.settingsNav.querySelector('.active')?.dataset.settingsTab === previousSettingsTab, 'Settings keeps its previous section');
  check(!els.teamView.querySelector('[data-settings-tab="templates"], [data-settings-panel="templates"]'), 'Settings omits command templates');
  check(!els.settingsNav.querySelector('[id*="profile" i], [class*="profile" i]'), 'The settings navigation has no duplicate profile');
  els.topProfileButton.click();
  check(els.topProfileMenuButton.offsetWidth, 'The top-left profile menu stays available in Settings');
  els.topProfileMenuButton.click();
  check(els.profileView.offsetWidth, 'The account menu opens the profile');
  await openProject('staging');
  els.toast.classList.remove('visible');
  await settle();
}

async function checkConnected() {
  select('api');
  await settle();
  check(directoryVisible() && els.directoryRailToggle.offsetWidth, 'Connected SSH displays Directory');
  checkSshToolbar();
  els.directoryRailToggle.click();
  await openProject('staging');
  select('api');
  await settle();
  check(!directoryVisible() && els.directoryRailToggle.offsetWidth, 'Respects manual collapse when switching servers');
  els.directoryRailToggle.click();
  await window.deployerx.emitTerminal('log', second, 'ls\r\napps  backups  logs  releases  README.md\r\ndeploy@api:~$ ');
  await settle();
}

async function checkMcpTabs() {
  const api = window.deployerx;
  const shell = getTerminalSession();
  const other = getTerminalSessionById(first);
  const originalOutput = shell.output;
  const otherOutput = other.output;
  const originalTerminal = terminal;
  const stopped = api.stopped().length;
  const originalInput = shell.commandBuffer;
  shell.commandBuffer = 'my unfinished input';
  terminal.focus();
  const focus = document.activeElement;
  const open = id => {
    api.emitMcp('connecting', id, { username: 'deploy' });
    api.emitMcp('started', id, {});
  };
  open('mcp-a');
  open('mcp-b');
  api.emitMcp('log', 'mcp-a', 'first agent output');
  api.emitMcp('error', 'mcp-b', 'second agent error');
  await settle();
  const [a, b] = getTerminalTabs().filter(tab => tab.readOnly);
  check(a.label === 'MCP Agent' && b.label === 'MCP Agent 2', 'Concurrent MCP commands have distinct tabs');
  check(getTerminalSession() === shell && originalTerminal === terminal && document.activeElement === focus,
    'Background MCP activity preserves the interactive shell and keyboard focus');
  check(shell.output === originalOutput && other.output === otherOutput && state.activeTerminalSessionId === second &&
    shell.commandBuffer === 'my unfinished input' && dashboardStats().counts.MCP === 1,
    'Neither interactive terminal receives agent data');
  check(a.output.includes('first agent output') && !a.output.includes('second agent error') &&
    b.output.includes('second agent error') && !b.output.includes('first agent output'), 'Agent output is isolated');
  els.terminalTabs.querySelector('[data-terminal-tab-select="' + a.tabId + '"]').click();
  await settle();
  check(getTerminalSession() === a && terminal !== originalTerminal && terminal.options.disableStdin &&
    !state.activeTerminalSessionId && !state.terminalConnected && !directoryVisible(), 'Agent has a dedicated read-only pane');
  check(!els.projectView.classList.contains('terminal-needs-connect') && els.connectTerminalButton.disabled,
    'Agent output stays accessible without an interactive SSH connect overlay');
  api.emitMcp('completed', 'mcp-a', { exitCode: 0 });
  check(!a.mcpSessionId && b.mcpSessionId === 'mcp-b' && !els.projectView.classList.contains('terminal-needs-connect'),
    'Finished output remains visible while other commands run');
  open('mcp-c');
  api.emitMcp('log', 'mcp-a', 'late data');
  check(a.mcpSessionId === 'mcp-c' && !a.output.includes('late data') && a.output.includes('first agent output'),
    'Sequential commands reuse the transcript and ignore stale output');
  const staleClose = closeTerminalTab(a.tabId);
  api.emitMcp('completed', 'mcp-c', { exitCode: 0 });
  open('mcp-d');
  els.confirmModalConfirmButton.click();
  await staleClose;
  check(getTerminalTabs().includes(a) && a.mcpSessionId === 'mcp-d' && !api.stoppedMcp().length,
    'A stale confirmation cannot close a newer agent command');
  activateTerminalTab(shell.tabId);
  const closing = closeTerminalTab(b.tabId);
  els.confirmModalConfirmButton.click();
  await closing;
  api.emitMcp('failed', 'mcp-b', 'Stopped');
  api.emitMcp('completed', 'mcp-d', { exitCode: 0 });
  await closeTerminalTab(a.tabId);
  await settle();
  check(api.stoppedMcp().join() === 'mcp-b' && api.stopped().length === stopped && getTerminalTabs().length === 2,
    'Only the running MCP command is stopped and late events do not recreate its tab');
  check(getTerminalSession() === shell && shell.connected && other.connected && terminal === originalTerminal &&
    shell.commandBuffer === 'my unfinished input',
    'Both interactive shells survive closing agent tabs');
  shell.commandBuffer = originalInput;
}

async function checkServerEdit() {
  const checkServerDetails = () => {
    check(!/template/i.test(els.projectModal.innerText), 'Server details omit the command template and its instructions');
    check(els.modalProjectName.offsetWidth && els.modalProjectGroupButton.offsetWidth && els.modalServerTypeButton.offsetWidth, 'Name, group and system type are available');
  };
  openCreateModal();
  checkServerDetails();
  check(readModalProject().commands.length === 0, 'New servers start without commands');
  check(!els.deleteProjectButton.offsetWidth, 'Add Server has no delete action');
  els.projectModalCancelButton.click();
  els.editProjectButton.click();
  await settle();
  checkServerDetails();
  check(readModalProject().commands.join() === 'echo {{project_name}},uptime', 'Editing preserves saved commands and placeholders');
  check(els.projectModal.contains(els.deleteProjectButton) && els.deleteProjectButton.offsetWidth, 'Delete lives inside Edit Server');
  els.deleteProjectButton.click();
  check(els.confirmModal.offsetWidth && els.confirmModalTitle.textContent.includes('API gateway'), 'Delete requires explicit confirmation for the selected server');
  check(!document.getElementById('confirmModalAddress').textContent &&
    !els.confirmModal.querySelector('.disconnect-symbol') &&
    els.confirmModal.querySelector('.prompt-symbol').getAttribute('href') === '#icon-trash', 'Delete replaces the disconnect details and icon');
  els.confirmModalCancelButton.click();
  await settle();
  check(els.projectModal.offsetWidth && !window.deployerx.deleted().length, 'Cancel keeps the edit dialog and the server');
  els.modalProjectName.focus();
  els.toast.classList.remove('visible');
}

async function checkDelete() {
  els.projectModalCancelButton.click();
  await openProject('cache');
  state.setup.mode = 'cloud';
  state.teams.activeTeam = { role: 'member', serverIds: ['cache'], permissions: ['server.view', 'server.update'] };
  applyWorkspaceProjectPermissionControls();
  openEditModal();
  check(!els.deleteProjectButton.offsetWidth, 'Editors need a separate delete permission');
  els.projectModalCancelButton.click();
  state.teams.activeTeam.permissions = ['server.view', 'server.delete'];
  applyWorkspaceProjectPermissionControls();
  els.editProjectButton.click();
  check(els.deleteProjectButton.offsetWidth && !els.projectModalNextButton.offsetWidth && els.projectModal.querySelector('.project-modal-body').inert, 'Delete-only access cannot modify settings');
  els.projectModalCancelButton.click();
  state.setup.mode = 'offline';
  state.teams.activeTeam = null;
  applyWorkspaceProjectPermissionControls();
  openEditModal();
  els.deleteProjectButton.click();
  els.confirmModalConfirmButton.click();
  await settle();
  check(window.deployerx.deleted().join() === 'cache' && !els.projectModal.offsetWidth, 'Confirm deletes only the selected mock and closes its dialog');
}

async function checkCompact() {
  await settle();
  select('api');
  await settle();
  check(!directoryVisible() && els.directoryRailToggle.offsetWidth, 'Compact window leaves room for the terminal');
  checkSingleWorkspace();
  checkSshToolbar();
  els.directoryRailToggle.click();
  check(directoryVisible(), 'Can open directory in compact mode');
  checkSingleWorkspace();
  await window.deployerx.emitTerminal('closed', second);
  await settle();
  check(!directoryVisible() && !els.directoryRailToggle.offsetWidth, 'Directory closes on disconnect of the active shell');
  applyTheme('deployerx-light', { persist: false, announce: false });
  showView('dashboard');
  await settle();
  check(els.dashboardView.scrollWidth <= els.dashboardView.clientWidth + 1, 'Compact overview fits the window');
  for (let i = 0; i < 60; i++) recordActivity('worker', 'SSH', 'Upload completed');
  renderProjects();
  check(els.dashboardRecentActivity.querySelectorAll('time').length === 50, 'Recent history is bounded');
  resetWorkspaceData();
  check(!els.dashboardRecentActivity.querySelector('time') && els.dashboardRecentActivity.textContent.includes('No activity yet'), 'A fresh workspace starts empty');
}

async function checkTerminalMenu() {
  els.hostPicker.hidePopover();
  await openProject('api');
  const original = getTerminalSession();
  const openMenu = (session) => {
    const tab = els.terminalTabs.querySelector('[data-terminal-tab-select="' + session.tabId + '"]');
    tab.querySelector('.terminal-tab-label').dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, clientX: innerWidth - 5, clientY: 100
    }));
    const menu = els.ftpContextMenu;
    check(menu.offsetWidth && menu.getBoundingClientRect().right <= innerWidth, 'Terminal menu fits the window');
    return Array.from(menu.querySelectorAll('button'));
  };
  await openNewTerminalTab();
  const second = getTerminalSession();
  const items = openMenu(original);
  check(items.map((item) => item.innerText.trim()).join('|') === 'Duplicate|Pin|Rename|Close|Close other tabs|Close tabs to the right', 'All terminal actions are visible');
  check(getTerminalSession() === second, 'Opening the menu leaves the active shell alone');
  items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  check(document.activeElement === items[1], 'Arrow keys move through actions');
  items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check(!els.ftpContextMenu.offsetWidth && document.activeElement.dataset.terminalTabSelect === original.tabId, 'Escape returns to the clicked tab');
  original.currentDirectory = '/srv/app';
  openMenu(original)[0].click();
  await settle();
  const copy = getTerminalSession();
  check(copy.sessionId && copy.sessionId !== original.sessionId && copy.sshUserId === original.sshUserId && copy.startupDirectory === '/srv/app', 'Duplicate starts an independent shell for the selected user and directory');
  openMenu(second)[1].click();
  check(second.pinned && getTerminalTabs()[0] === second && openMenu(second)[1].innerText.trim() === 'Unpin', 'Pin moves the tab to the left');
  openMenu(second)[2].click();
  await settle();
  const name = els.terminalTabs.querySelector('[data-terminal-tab-rename-input]');
  name.textContent = 'Build logs';
  name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  check(second.label === 'Build logs', 'Rename edits the chosen tab');
  await openNewTerminalTab();
  const stopped = window.deployerx.stopped().length;
  const closing = [copy.sessionId, getTerminalSession().sessionId];
  openMenu(original)[5].click();
  els.confirmModalCancelButton.click();
  await settle();
  check(getTerminalTabs().length === 4 && window.deployerx.stopped().length === stopped, 'Cancel keeps all shells running');
  openMenu(original)[5].click();
  els.confirmModalConfirmButton.click();
  await settle();
  check(window.deployerx.stopped().slice(stopped).join() === closing.join() && getTerminalSession() === original, 'One confirmation closes only shells on the right');
  check(openMenu(original).slice(4).every((button) => button.disabled), 'Bulk close skips pinned tabs and stays visible');
  openMenu(second)[1].click();
  openMenu(original)[4].click();
  els.confirmModalConfirmButton.click();
  await settle();
  check(getTerminalTabs().length === 1 && getTerminalSession() === original, 'Close others keeps the clicked shell');
  openMenu(original)[3].click();
  els.confirmModalConfirmButton.click();
  await settle();
  check(!getTerminalSession() && state.currentView === 'servers' && els.serversView.offsetWidth,
    'Closing the last tab without any file connections returns to Hosts without creating a terminal');
}

async function checkDesktopProgress() {
  await disconnectRdp({ confirm: false });
  const byId = id => document.getElementById(id);
  const progress = byId('connectionProgress');
  const pulse = progress.querySelector('.connection-pulse');
  const dots = progress.querySelector('.connection-ellipsis');
  const dialog = byId('sshConnectionError');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let callbacks;
  const create = events => {
    callbacks = events;
    return { connect: async () => {}, disconnect() { events.onEnded('Not connected'); }, resize() {}, focus() {} };
  };
  remoteClientReadyPromises.rdp = Promise.resolve({ createIronRdpClient: create });
  remoteClientReadyPromises.vnc = Promise.resolve({ createVncClient: create });
  for (const [id, protocol, endpoint] of [
    ['desktop', 'rdp', 'RDP · office.example.test:3389'],
    ['lab', 'vnc', 'VNC · lab.example.test:5900']
  ]) {
    await openProject(id);
    const starting = connectRdp();
    check(!progress.hidden && !state.rdpSessionId, 'Desktop progress starts before the proxy is ready');
    byId('cancelConnection').click();
    await starting;
    check(progress.hidden && !state.rdpSessionId && !dialog.open, 'Cancel during client initialization');
    await connectRdp();
    check(progress.querySelector('.connection-address').textContent === endpoint, 'Show the desktop endpoint');
    const travel = pulse.getAnimations()[0];
    const wait = dots.getAnimations()[0];
    if (reduced) check(!travel && !wait, 'Respect reduced motion');
    else {
      check(travel?.animationName === 'connection-travel' && wait?.animationName === 'connection-wait', 'Reuse SSH motion');
      check([travel, wait].every(a => a.effect.getTiming().duration === 1800 && a.playState === 'running'), 'Match SSH timing');
    }
    if (protocol === 'rdp') {
      callbacks.onSessionReady();
      check(!progress.hidden && pulse.getAnimations()[0] === travel, 'Keep the pulse during desktop setup');
    }
    const stale = callbacks;
    window.deployerx.desktopError(protocol, state.rdpSessionId, protocol === 'rdp'
      ? 'The RDP handshake timed out.' : 'VNC server at lab.example.test:5900 did not respond within 6 seconds.');
    check(progress.hidden && !pulse.getAnimations().length && dialog.open, 'Replace progress with timeout');
    check(byId('sshFailureTitle').textContent === 'Connection timed out' && byId('sshFailureHost').textContent === endpoint,
      'Keep the desktop endpoint on timeout');
    check(!byId('sshFailureChange').hidden && byId('sshFailureChange').textContent === 'Edit host', 'Offer host editing');
    byId('sshFailureRetry').click();
    for (let i = 0; i < 20 && callbacks === stale; i++) await settle();
    check(callbacks !== stale && !progress.hidden && (reduced || pulse.getAnimations()[0] !== travel), 'Retry restarts progress');
    stale.onConnected();
    stale.onEnded('Connection timed out');
    check(!progress.hidden && !dialog.open, 'Ignore late callbacks from a previous attempt');
    callbacks.onEnded(protocol === 'rdp' ? 'The RDP server did not finish authentication and session setup within 60 seconds.'
      : 'The TCP connection opened but the VNC handshake timed out.');
    check(dialog.open && progress.hidden, 'Client timeout also opens the timeout dialog');
    byId('sshFailureChange').click();
    await settle();
    check(els.projectModal.offsetWidth && state.modalDraft.id === id, 'Edit the timed-out desktop host');
    els.projectModalCancelButton.click();
    await settle();
    if (protocol === 'vnc') {
      window.deployerx.failNextVncStart('VNC server at lab.example.test:5900 did not respond within 6 seconds.');
      await connectRdp();
      check(dialog.open && progress.hidden && !state.rdpSessionId, 'VNC socket timeout before a session ID exists');
      byId('sshFailureClose').click();
      await settle();
    }
    await connectRdp();
    byId('cancelConnection').click();
    callbacks.onEnded('Connection timed out');
    check(progress.hidden && !state.rdpSessionId && !dialog.open, 'Cancel during handshake suppresses late timeouts');
    await connectRdp();
    callbacks.onConnected();
    check(progress.hidden && !pulse.getAnimations().length && state.rdpStatus === 'connected', 'Show the connected desktop');
    await disconnectRdp({ confirm: false });
  }
}

async function checkHostPicker() {
  await disconnectRdp({ confirm: false });
  const { hostPickerButton: plus, hostPicker: picker, hostPickerSearch: search, hostPickerResults: results } = els;
  const type = (value) => {
    search.value = value;
    search.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const key = (key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const open = (query = '') => {
    plus.click();
    check(document.activeElement === search && !search.value, 'Picker opens ready to type with a fresh query');
    type(query);
  };
  const row = (id) => results.querySelector('[data-host-id="' + id + '"]');
  state.projects = [
    { id: 'api', name: 'api-prod-01', pinned: true, ssh: { host: '203.0.113.21', username: 'deploy' } },
    { id: 'db', name: 'db-primary', serverType: 'debian', ssh: { host: '203.0.113.2', users: [{ username: 'admin' }, { username: 'reader' }] } },
    { id: 'files', name: 'Archive <test>', ftp: { host: 'files.example.test', username: 'archive' } },
    { id: 'desktop', name: 'Office', serverType: 'rdp', rdp: { host: 'office.example.test' } },
    { id: 'lab', name: 'Lab', serverType: 'vnc', vnc: { host: 'lab.example.test' } }
  ].map(normalizeProject);
  renderProjects();
  check(!document.getElementById('sftpButton') && plus.previousElementSibling === els.serversButton && plus.offsetWidth, 'First connection is available beside Hosts');
  open();
  check(row('api') && !row('db') && els.hostPickerNew.offsetWidth, 'Initial menu shows favorites and New host');
  type('unknown');
  key('Enter');
  check(els.hostPickerStatus.offsetWidth && picker.matches(':popover-open'), 'Empty results cannot start a connection');
  els.hostPickerNew.click();
  check(els.projectModal.offsetWidth && state.modalMode === 'create' && !picker.matches(':popover-open'), 'New host opens Add Server');
  els.projectModalCancelButton.click();
  await settle();
  open();
  type('203.0.113.2');
  check(results.firstElementChild === row('db') && row('api'), 'Exact address comes before partial matches');
  key('ArrowDown');
  renderProjects();
  check(document.activeElement === row('db'), 'Refreshing servers preserves keyboard selection');
  key('Escape');
  check(!picker.matches(':popover-open') && document.activeElement === plus, 'Escape returns to the trigger');
  open(' API-Prod ');
  row('api').querySelector('.host-picker-action').click();
  await settle();
  check(!state.activeTerminalSessionId && !state.terminalUserPrompt && els.connectTerminalButton.offsetWidth &&
    tabs() === 'api' && bar.querySelector('[aria-current]') && !bar.querySelector('small').offsetWidth,
    'Host picker opens a selected tab without a session count or connection');
  els.connectTerminalButton.click();
  els.terminalUserPromptConnectButton.click();
  await settle();
  const sessionId = state.activeTerminalSessionId;
  check(sessionId && state.activeProject.id === 'api' && !picker.matches(':popover-open'), 'Confirming the account starts SSH');
  open('api');
  check(row('api').disabled, 'A pending shell cannot be started twice');
  await window.deployerx.emitTerminal('connected', sessionId);
  await settle();
  check(document.activeElement === search && row('api').textContent.includes('Resume'), 'Background connection updates preserve search focus');
  check(plus.previousElementSibling === bar && tabs() === 'api', 'The picker follows connected servers');
  type('reader');
  key('Enter');
  await settle();
  check(!state.terminalUserPrompt && state.activeProject.id === 'db', 'No account prompt until the user clicks Connect');
  els.connectTerminalButton.click();
  check(state.terminalUserPrompt?.projectId === 'db' && els.terminalUserPromptList.querySelectorAll('input[type="radio"]').length > 1, 'Multiple saved users use radio buttons');
  els.terminalUserPromptCancelButton.click();
  open('files.example.test');
  check(row('files') && !results.querySelector('test'), 'Server names are plain text');
  key('Enter');
  await settle();
  check(!state.ftpConnected && !getFtpSession().connectingId && !els.connectTerminalButton.offsetWidth,
    'A file-only host waits for a protocol selection and omits SSH');
  document.getElementById('connectFtpOption').click();
  await settle();
  window.deployerx.finishFtp();
  await settle();
  check(state.activeProjectTab === 'ftp' && state.ftpConnected && getFtpSession().protocol === 'FTP',
    'The FTP option opens a file transfer session');
  open('api');
  key('Enter');
  await settle();
  check(state.activeTerminalSessionId === sessionId && getTerminalTabs('api').length === 1, 'Resume keeps the original shell');
  check(!workspaceSearch.isOpen(), 'Host picker does not open global search');
  const desktopClient = ({ onConnected }) => ({ connect: async () => onConnected(), disconnect() {}, resize() {}, focus() {} });
  remoteClientReadyPromises.rdp = Promise.resolve({ createIronRdpClient: desktopClient });
  remoteClientReadyPromises.vnc = Promise.resolve({ createVncClient: desktopClient });
  open('office');
  key('Enter');
  await settle();
  check(state.rdpSessionId === 'rdp-desktop', 'Saved RDP endpoint connects');
  open('lab');
  key('Enter');
  els.confirmModalCancelButton.click();
  await settle();
  check(state.rdpSessionId === 'rdp-desktop' && state.activeProject.id === 'desktop', 'Cancel keeps the active desktop');
  open('lab');
  key('Enter');
  await confirmDisconnect();
  check(state.rdpSessionId === 'vnc-lab', 'Confirmed switch uses VNC');
  const disconnect = disconnectRdp();
  check(document.getElementById('confirmModalAddress').textContent === 'VNC · lab.example.test:5900', 'Show the active VNC endpoint');
  key('Escape');
  await disconnect;
  check(state.rdpSessionId === 'vnc-lab', 'Escape keeps the desktop session open');
  state.setup.mode = 'cloud';
  state.teams.activeTeam = { role: 'member', serverIds: ['db'], permissions: ['server.view'], visibleModules: ['hosts'] };
  open();
  check(!els.hostPickerNew.offsetWidth && !row('api'), 'Workspace restrictions hide New host and unassigned favorites');
  type('203.0.113');
  check(row('db').disabled && !row('api'), 'View-only access cannot open a remote session');
  state.teams.activeTeam.visibleModules = ['overview'];
  applyWorkspaceModuleVisibility();
  check(!picker.matches(':popover-open') && !plus.offsetWidth, 'Revoking Hosts access dismisses the picker');
  state.setup.mode = 'offline';
  state.teams.activeTeam = null;
  applyWorkspaceModuleVisibility();
  applyTheme('deployerx-dark', { persist: false, announce: false });
  showView('servers');
  renderProjects();
  open('203.0.113');
  await settle();
}
