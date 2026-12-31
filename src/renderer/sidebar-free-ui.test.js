// Start the real renderer with the preference from an installation that had
// expanded the old host sidebar. Keep both the profile and host data isolated.
if (process.type === 'renderer') {
  const { contextBridge } = require('electron');
  localStorage.setItem('deployerx.sidebarCollapsed', 'false');
  let terminalEvent;
  contextBridge.exposeInMainWorld('deployerx', {
    getSetup: async () => ({ setupComplete: true, mode: 'offline' }),
    listProjects: async () => ({
      projects: ['alpha', 'beta'].map((id) => ({
        id,
        name: id,
        group: id === 'alpha' ? 'Example' : 'Other',
        pinned: id === 'alpha',
        serverType: 'ubuntu',
        ssh: { host: id + '.example.test', username: 'ops' }
      }))
    }),
    saveProject: async (project) => project,
    localList: async () => ({ path: '/example', items: [] }),
    onTerminalEvent: (callback) => { terminalEvent = callback; },
    startTerminal: async ({ sessionId }) => {
      terminalEvent({ type: 'connected', sessionId });
      return { sessionId };
    },
    getTerminalHomeDirectory: async () => ({ path: '/home/ops' }),
    listTerminalDirectory: async ({ path }) => ({ path, items: [] }),
    resizeTerminal: async () => {},
    sendTerminalInput: () => {}
  });
} else if (process.type === 'browser') {
  const { app, BrowserWindow } = require('electron');
  const path = require('node:path');
  app.disableHardwareAcceleration();
  app.setPath('userData', process.argv[2]);
  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      width: 1920,
      height: 1008,
      show: false,
      frame: false,
      enableLargerThanScreen: true,
      webPreferences: { preload: __filename, partition: 'sidebar-test', backgroundThrottling: false }
    });
    const errors = [];
    win.webContents.session.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_details, done) => done({ cancel: true })
    );
    win.webContents.on('console-message', ({ level, message }) => {
      if (level === 'error') errors.push(message);
    });
    for (const [width, height] of [[1920, 1008], [700, 800]]) {
      win.setContentSize(width, height);
      await win.loadFile(path.join(__dirname, 'index.html'));
      await win.webContents.executeJavaScript('(' + checkLayout.toString() + ')(' + width + ')');
      if (width === 1920) {
        const x = await win.webContents.executeJavaScript('Math.round(document.getElementById("hostDivider").getBoundingClientRect().left + 8)');
        const mouse = (type, offset, modifiers = []) => win.webContents.sendInputEvent({
          type, x: x + offset, y: 400, button: 'left', clickCount: 1, modifiers
        });
        mouse('mouseMove', 0);
        mouse('mouseDown', 0);
        mouse('mouseMove', 40, ['leftButtonDown']);
        mouse('mouseUp', 40);
        await win.webContents.executeJavaScript(`(async () => {
          for (let i = 0; i < 90; i++) {
            if (document.getElementById('hostNavigation').offsetWidth === 232 &&
                localStorage.getItem('deployerx.hostGroupWidth') === '232') return;
            await new Promise(requestAnimationFrame);
          }
          throw new Error('Dragging the divider should resize the group list and save its width');
        })()`);
      }
    }
    if (errors.length) throw new Error(errors.join('\n'));
    app.exit(0);
  }).catch((error) => {
    console.error(error.message, error.stack);
    app.exit(1);
  });
} else {
  const test = require('node:test');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const os = require('node:os');
  const exec = require('node:util').promisify(require('node:child_process').execFile);
  test('An old expanded sidebar preference leaves Hosts, SFTP, Settings and SSH full width', async (t) => {
    const data = await fs.mkdtemp(path.join(os.tmpdir(), 'deployerx-sidebar-test-'));
    t.after(() => fs.rm(data, { recursive: true, force: true, maxRetries: 5 }));
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    await exec(require('electron'), [__filename, data], { windowsHide: true, timeout: 60000, env });
  });
}

async function checkLayout(width) {
  const find = (selector) => document.querySelector(selector);
  const visible = (selector) => Boolean(find(selector)?.offsetWidth);
  const check = (ok, message) => {
    if (!ok) throw new Error(width + 'px: ' + message);
  };
  const waitFor = async (predicate, message) => {
    for (let i = 0; i < 200; i++) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    check(false, message);
  };
  const click = (selector) => {
    check(visible(selector), 'Missing visible control ' + selector);
    find(selector).click();
  };
  const fullWidth = (view) => {
    const logo = find('.window-brand img');
    check(logo?.naturalWidth > 0 && logo.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
      view + ' should show the DeployerX logo');
    for (const selector of ['.app-shell > .workspace', view]) {
      const rect = find(selector).getBoundingClientRect();
      check(
        rect.left === 0 && rect.right === innerWidth,
        view + ' expected ' + selector + ' to span 0–' + innerWidth + 'px, got ' + rect.left + '–' + rect.right + 'px'
      );
    }
    check(!find('.app-shell > .sidebar, #serverSearch, #projectList, #sidebarToggleButton'), 'Legacy sidebar controls');
  };
  const card = (id) => '#projectGrid [data-host-id="' + id + '"]';
  await waitFor(() => innerWidth === width && visible(card('beta')), 'Hosts did not load');
  fullWidth('#serversView');
  check(!find('#teamButton, #serversFilterButton'), 'Duplicate toolbar controls');
  check(!find('#windowFullscreen, #titleSettings, #hostGroups, #hostViewMode') && visible('#themeToggle') && visible('#topProfileButton'), 'Compact title bar actions');
  const divider = find('#hostDivider');
  const resize = (key) => divider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  const railWidth = () => find('#hostNavigation').offsetWidth;
  const checkHostSpacing = () => {
    const rect = (selector) => find(selector).getBoundingClientRect();
    const inset = rect('#serversButton').left;
    const split = rect('#hostDivider').left;
    const logo = rect('.window-brand img');
    const icon = rect('#serversButton svg');
    check(logo.left + logo.width / 2 === icon.left + icon.width / 2, 'Center the logo over the Hosts icon');
    check(rect('.window-brand span').left === rect('#serversButton span').left, 'Align DeployerX and Hosts text');
    for (const selector of ['.hostShortcuts', '#hostFolderList button']) {
      const row = rect(selector);
      check(row.left === inset && split - row.right === inset,
        selector + ' should align with Hosts and have equal space on both sides');
    }
    check(rect('#hostFolderList .ellipsis').left === rect('#serversButton span').left, 'Align group names with Hosts');
    check(rect('#hostFolderList .hostCount').right === rect('[data-host-scope="favorites"] .hostCount').right,
      'Align group counts with Favorites');
    const cards = rect('.hostResults');
    check(cards.left - split - 1 === inset && innerWidth - cards.right === inset, 'Match both card margins');
  };
  if (width === 700) await waitFor(() => railWidth() === 232, 'Restore the dragged width after reloading');
  resize('Enter');
  check(railWidth() === 192, 'Hosts uses the narrow navigation');
  checkHostSpacing();
  resize('ArrowRight');
  check(railWidth() === 200 && divider.getAttribute('aria-valuenow') === '200', 'Keyboard resize updates the actual width');
  resize('End');
  check(railWidth() <= 344 && find('#hostCards').scrollWidth === find('#hostCards').clientWidth, 'Maximum width keeps cards in bounds');
  resize('Home');
  check(railWidth() === 174, 'Minimum group width');
  find('#hostNavigation').style.overflowY = 'scroll';
  checkHostSpacing();
  find('#hostNavigation').style.overflowY = '';
  divider.dispatchEvent(new MouseEvent('dblclick'));
  check(railWidth() === 192, 'Double click resets the divider');
  const all = '[data-host-scope="all"]';
  const favorites = '[data-host-scope="favorites"]';
  const count = (selector) => find(selector + ' .hostCount').textContent;
  check(count(all) === '2' && count(favorites) === '1' && count('[data-host-group="Example"]') === '1', 'Shortcut and group counts');
  check(find(card('alpha')).closest('.hostPinned') && find(card('beta')).closest('.hostResults'), 'Favorites precede the rest of the grid');
  const theme = document.documentElement.dataset.theme;
  click('#themeToggle');
  check(theme !== document.documentElement.dataset.theme && railWidth() === 192 && visible(card('beta')), 'Theme toggle preserves layout');
  click('#themeToggle');
  click('#workspaceSearchToggle');
  const search = find('#workspaceSearchInput');
  await waitFor(() => search.offsetWidth, 'Search expands');
  check(search.offsetWidth && visible(card('alpha') + ' [data-host-action="favorite"]'), 'Global search and stars');
  search.value = 'beta';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await waitFor(() => visible('#workspaceSearchResults [role="option"]'), 'Find beta');
  click('#workspaceSearchResults [role="option"]');
  check(visible(card('beta')) && visible(card('alpha')) && !visible('#workspaceSearchPanel'), 'Search reveals hosts without changing the library');
  click('[data-host-group="Example"]');
  check(visible(card('alpha')) && !visible(card('beta')) && find('#hostQuantity').textContent === '1 host', 'Filter to a group');
  click('#workspaceSearchToggle');
  search.value = 'beta.example.test';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await waitFor(() => visible('#workspaceSearchResults [role="option"]'), 'Find a host in another group');
  click('#workspaceSearchResults [role="option"]');
  check(document.activeElement === find(card('beta')) && find('#hostCollectionTitle').textContent === 'Other', 'Search reveals the matching group');
  click(favorites);
  check(visible(card('alpha')) && !visible(card('beta')) && !find('.hostPinned'), 'Favorites shows each starred host once');
  click(card('alpha') + ' .fav');
  await waitFor(() => count(favorites) === '0' && visible('.hostNoFavorites'), 'Removing the last star updates the empty state');
  click(all);
  click('#hostSort');
  check(find('#hostCards .card').dataset.hostId === 'beta', 'Sort by descending name');
  click(card('alpha') + ' .fav');
  await waitFor(() => count(favorites) === '1' && find(card('alpha')).closest('.hostPinned'), 'Starring a host promotes it');
  check(document.querySelectorAll('#hostCards .card').length === 2 && find('#hostCards .card').dataset.hostId === 'alpha', 'Favorites lead even when sorting descending');
  click('#hostSort');
  click('#topProfileButton');
  check(!/full screen/i.test(find('#topProfileMenu').innerText), 'No app-wide full screen in the menu');
  check(visible('#topProfileMenu') && !/sidebar/i.test(find('#topProfileMenu').innerText), 'Account menu');
  click('#accountSettings');
  fullWidth('#teamView');
  check(!/sidebar/i.test(find('#teamView').innerText), 'Settings exposes an obsolete toggle');
  check(!visible('#sftpButton') && !visible('#hostPickerButton') && !visible('#serversButton'), 'Settings hides workspace navigation');
  click('#settingsBack');
  click('#sftpButton');
  await waitFor(() => visible('#fileHostResults [data-file-host]'), 'SFTP host picker');
  fullWidth('#projectView');
  click('#serversButton');
  click(card('alpha') + ' [data-host-action="launch"]');
  await waitFor(() => visible('#sshWorkspace .xterm') && state.terminalConnected, 'SSH workspace');
  fullWidth('#projectView');
  click('#directoryRailToggle');
  fullWidth('#projectView');
  click('#serversButton');
  fullWidth('#serversView');
}
