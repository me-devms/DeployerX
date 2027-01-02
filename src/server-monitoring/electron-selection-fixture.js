// Exercise the production renderer with offline SSH and monitoring events.
if (process.type === 'renderer') {
  const { contextBridge } = require('electron');
  const terminals = [], monitors = [];
  let emit;
  contextBridge.exposeInMainWorld('deployerx', {
    getSetup: async () => ({ setupComplete: true, mode: 'offline' }),
    listProjects: async () => ({
      projects: [
        { id: 'other', name: 'Other host', group: 'A', serverType: 'ubuntu', ssh: { host: 'other.test', username: 'ops' } },
        { id: 'api', name: 'API', group: 'Production', pinned: true, serverType: 'ubuntu', ssh: { host: 'api.test', username: 'ops' } },
        { id: 'files', name: 'Archive', group: 'Storage', ftp: { host: 'files.test', username: 'ops' } }
      ]
    }),
    onTerminalEvent: (listener) => { emit = listener; },
    startTerminal: async ({ sessionId, project }) => {
      terminals.push({ sessionId, id: project.id });
      return { sessionId };
    },
    connected: () => emit({ type: 'connected', sessionId: terminals[0].sessionId }),
    startServerMonitoring: async ({ project }) => { monitors.push(project.id); },
    stopServerMonitoring: async () => {},
    resizeTerminal: () => {},
    getTerminalHomeDirectory: async () => ({}),
    getProjectLocalSettings: async () => ({}),
    ftpConnect: async ({ sessionId, protocol }) => ({ sessionId, protocol, path: '/' }),
    ftpList: async ({ path }) => ({ path, items: [] }),
    localList: async () => ({ path: '/home/ops', items: [] }),
    connections: () => ({ terminals: terminals.map(t => t.id), monitors })
  });
} else {
  const { app, BrowserWindow } = require('electron');
  const path = require('node:path');
  app.disableHardwareAcceleration();
  app.whenReady().then(async () => {
    const window = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      webPreferences: { preload: __filename, partition: 'monitor-selection-test', backgroundThrottling: false }
    });
    await window.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
    const result = await window.webContents.executeJavaScript('(' + exerciseMonitoring.toString() + ')()');
    process.stdout.write(JSON.stringify(result) + '\n');
    window.destroy();
    app.exit(0);
  }).catch((error) => {
    console.error(error.message, error.stack);
    app.exit(1);
  });
}

async function exerciseMonitoring() {
  const find = (selector) => document.querySelector(selector);
  const click = (selector, label) => {
    const button = [...document.querySelectorAll(selector)].find(el => !label || el.innerText.trim() === label);
    if (!button?.offsetWidth || !button.offsetHeight || button.disabled || getComputedStyle(button).visibility === 'hidden') {
      throw new Error('Expected an available button ' + selector + ' ' + (label || ''));
    }
    button.click();
  };
  const menu = (label) => click('#ftpContextMenu button', label);
  const waitFor = async (predicate, label) => {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error('Timed out waiting for ' + label);
  };
  const grid = '#projectGrid [data-host-id]';
  await waitFor(() => find(grid)?.offsetWidth, 'host library');
  const favorites = [...document.querySelectorAll(grid)].filter(row =>
    row.querySelector('[data-host-action="favorite"][aria-pressed="true"]')).map(row => row.dataset.hostId);
  showView('server-monitoring');
  const selectedBeforeConnect = state.serverMonitoring.selectedProjectId;
  click('#serverMonitoringBoard [data-monitor-connect="' + selectedBeforeConnect + '"]');
  await waitFor(() => window.deployerx.connections().terminals.length, 'SSH request');
  const status = state.serverMonitoring.entries[selectedBeforeConnect].status;
  await window.deployerx.connected();
  await waitFor(() => window.deployerx.connections().monitors.length, 'monitoring request');
  click('#connectedServerTabs .server-tab-select');
  await waitFor(() => state.currentView === 'project', 'connected tab');
  const active = find('#connectedServerTabs .server-tab-select[aria-current="page"]');
  const openedServer = active?.closest('[data-server-id]')?.dataset.serverId;
  click('#serversButton');
  const favorite = find('#projectGrid [data-host-id="api"]');
  const stillFavorite = favorite?.querySelector('[data-host-action="favorite"]')?.getAttribute('aria-pressed');
  click('#projectGrid [data-host-group="Production"]');
  const groupAfterConnect = find('#projectGrid [data-host-id="api"]') && find('#hostCollectionTitle').textContent;
  click('#projectGrid [data-host-scope="all"]');
  click('#projectGrid [data-host-id="api"] [data-host-action="options"]');
  menu('Resume');
  await waitFor(() => state.currentView === 'project', 'resume option');
  const resumedTab = state.activeProjectTab;
  click('#serversButton');
  click('#projectGrid [data-host-id="files"] [data-host-action="options"]');
  menu('Open host');
  await waitFor(() => state.activeProject?.id === 'files', 'file-only host');
  await waitFor(() => find('#connectFtpOption')?.offsetWidth, 'file connection picker');
  const shellHidden = find('#connectTerminalButton').hidden;
  click('#connectFtpOption');
  await waitFor(() => state.ftpConnected, 'FTP connection');
  return {
    favorites, selectedBeforeConnect, status, openedServer, groupAfterConnect, stillFavorite,
    resumedTab, shellHidden, fileTab: state.activeProjectTab, ...window.deployerx.connections()
  };
}
