const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const os = require('os');

const themes = [
  'deployerx-light',
  'termius-dark',
  'tokyo-day',
  'catppuccin-mocha',
  'gruvbox-dark',
  'solarized-light'
];
const darkThemes = new Set(['termius-dark', 'catppuccin-mocha', 'gruvbox-dark']);

app.disableHardwareAcceleration();

async function prepare(window) {
  return window.webContents.executeJavaScript(`
    document.querySelectorAll('.modal').forEach((modal) => modal.classList.add('hidden'));
    document.getElementById('startupLoader')?.remove();
    document.querySelector('.app-shell')?.classList.remove('hidden');
    document.querySelector('.app-shell')?.style.setProperty('display', 'grid', 'important');
    state.setup.mode = 'offline';
    state.setup.complete = true;
    state.projects = [
      { id: 'server-1', name: 'API edge', group: 'Production', serverType: 'ubuntu', ssh: { host: 'api.example.com', username: 'root', port: 22 }, ftp: {}, commands: [] },
      { id: 'server-2', name: 'Worker east', group: 'Production', serverType: 'ubuntu', ssh: { host: 'worker.example.com', username: 'root', port: 22 }, ftp: {}, commands: [] }
    ];
    state.featureFlags.databaseManager = true;
    syncDatabaseManagerFeatureVisibility();
    state.terminalSessions = { 'server-1': { sessionId: 'ssh-1', connected: true } };
    state.terminalSessionProjectIds = { 'ssh-1': 'server-1' };
    window.__dashboardCalls = { listDatabaseProfiles: 0, listDatabaseConnectionStatuses: 0 };
    Object.defineProperty(window, 'deployerx', { configurable: true, value: {
      listDatabaseProfiles: async () => {
        window.__dashboardCalls.listDatabaseProfiles += 1;
        return [{ id: 'db-prod', name: 'Production PostgreSQL', driverId: 'postgresql' }, { id: 'db-reporting', name: 'Reporting replica', driverId: 'mysql' }];
      },
      listDatabaseConnectionStatuses: async () => {
        window.__dashboardCalls.listDatabaseConnectionStatuses += 1;
        return [{ profileId: 'db-prod', state: 'ready' }, { profileId: 'db-reporting', state: 'failed' }];
      }
    }});
    true;
  `);
}

async function measure(window) {
  return window.webContents.executeJavaScript(`(() => {
    const cards = [...document.querySelectorAll('.dashboard-operations-panel')].map((card) => {
      const rect = card.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
    });
    const grid = document.querySelector('.dashboard-operations-grid');
    const gridStyle = getComputedStyle(grid);
    return {
      viewport: { width: innerWidth, height: innerHeight },
      cards,
      columns: gridStyle.gridTemplateColumns,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
    };
  })()`);
}

app.whenReady().then(async () => {
  const captureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'deployerx-dashboard-ui-'));
  const window = new BrowserWindow({ show: false, width: 1280, height: 900, backgroundColor: '#f6f8fc', webPreferences: { contextIsolation: true, nodeIntegration: false } });
  try {
    await window.loadFile(path.join(__dirname, 'index.html'));
    await new Promise((resolve) => setTimeout(resolve, 180));
    await prepare(window);
    await window.webContents.executeJavaScript(`(async () => { showView('dashboard'); await refreshDashboardOperations(); renderProjects(); })()`);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const text = await window.webContents.executeJavaScript(`({
      stats: document.getElementById('dashboardStatsGrid').innerText,
      database: document.getElementById('dashboardDatabaseStatus').innerText,
      cards: document.querySelectorAll('.dashboard-operations-panel').length,
      databaseSurfacesAvailable: !document.getElementById('topDatabasesButton').hidden
        && !document.querySelector('[data-settings-tab="database"]:not([hidden])')
        && !document.querySelector('[data-settings-panel="database"]').hidden
    })`);
    const desktop = await measure(window);
    const desktopPath = path.join(captureRoot, 'dashboard-desktop.png');
    await fs.writeFile(desktopPath, (await window.webContents.capturePage()).toPNG());

    const themeAudit = [];
    const themeScreenshots = {};
    for (const themeId of themes) {
      const result = await window.webContents.executeJavaScript(`(async () => {
        document.documentElement.dataset.theme = ${JSON.stringify(themeId)};
        activeThemeId = ${JSON.stringify(themeId)};
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const resolveColor = (variable) => {
          const probe = document.createElement('span');
          probe.style.backgroundColor = 'var(' + variable + ')';
          document.body.appendChild(probe);
          const color = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return color;
        };
        const rows = [...document.querySelectorAll('.dashboard-operation-row')];
        const metrics = [...document.querySelectorAll('.dashboard-operation-metrics span')];
        return {
          themeId: ${JSON.stringify(themeId)},
          surface: resolveColor('--surface'),
          surfaceSubtle: resolveColor('--surface-subtle'),
          line: resolveColor('--line'),
          ink: resolveColor('--ink'),
          muted: resolveColor('--muted'),
          statsBackground: getComputedStyle(document.querySelector('.dashboard-stats-grid')).backgroundColor,
          panelBackgrounds: [...document.querySelectorAll('.dashboard-operations-panel')].map((panel) => getComputedStyle(panel).backgroundColor),
          statIconBackgrounds: [...document.querySelectorAll('.dashboard-stat-icon')].map((icon) => getComputedStyle(icon).backgroundColor),
          rowBackgrounds: rows.map((row) => getComputedStyle(row).backgroundColor),
          rowBorders: rows.map((row) => getComputedStyle(row).borderTopColor),
          rowForegrounds: rows.map((row) => getComputedStyle(row.querySelector('strong')).color),
          rowMutedForegrounds: rows.map((row) => getComputedStyle(row.querySelector('small')).color),
          metricBackgrounds: metrics.map((metric) => getComputedStyle(metric).backgroundColor),
          metricBorders: metrics.map((metric) => getComputedStyle(metric).borderTopColor)
        };
      })()`);
      window.webContents.invalidate();
      await new Promise((resolve) => setTimeout(resolve, 220));
      await window.webContents.capturePage();
      window.webContents.invalidate();
      await new Promise((resolve) => setTimeout(resolve, 50));
      const screenshotPath = path.join(captureRoot, `dashboard-${themeId}.png`);
      await fs.writeFile(screenshotPath, (await window.webContents.capturePage()).toPNG());
      themeScreenshots[themeId] = screenshotPath;
      themeAudit.push(result);
    }
    await window.webContents.executeJavaScript(`document.documentElement.dataset.theme = 'deployerx-light'; activeThemeId = 'deployerx-light';`);

    const navigation = await window.webContents.executeJavaScript(`(() => {
      document.querySelector('[data-dashboard-database-profile]')?.click();
      return { databaseView: state.currentView };
    })()`);

    const hiddenDatabase = await window.webContents.executeJavaScript(`(async () => {
      const before = { ...window.__dashboardCalls };
      state.featureFlags.databaseManager = false;
      syncDatabaseManagerFeatureVisibility();
      showView('database');
      const blockedDatabaseView = state.currentView;
      setSettingsTab('database');
      const blockedDatabaseSettings = state.settingsTab;
      showView('dashboard');
      await refreshDashboardOperations();
      renderProjects();
      return {
        before,
        after: { ...window.__dashboardCalls },
        stats: document.getElementById('dashboardStatsGrid').innerText,
        database: document.getElementById('dashboardDatabaseStatus').innerText,
        cards: document.querySelectorAll('.dashboard-operations-panel:not(.hidden)').length,
        databasePanelHidden: document.querySelector('.dashboard-database-panel')?.classList.contains('hidden'),
        topNavigationHidden: document.getElementById('topDatabasesButton').hidden,
        settingsNavigationHidden: !document.querySelector('[data-settings-tab="database"]:not([hidden])'),
        settingsPanelHidden: document.querySelector('[data-settings-panel="database"]').hidden,
        blockedDatabaseView,
        blockedDatabaseSettings,
        layout: (() => {
          const grid = document.querySelector('.dashboard-operations-grid');
          const statsGrid = document.getElementById('dashboardStatsGrid');
          const statsRect = statsGrid.getBoundingClientRect();
          const statCards = [...statsGrid.querySelectorAll('.dashboard-stat-card')].map((card) => card.getBoundingClientRect());
          return {
            databaseHiddenClass: grid.classList.contains('database-hidden'),
            statsDatabaseHiddenClass: statsGrid.classList.contains('database-hidden'),
            statWidths: statCards.map((card) => card.width),
            statsRightGap: statsRect.right - parseFloat(getComputedStyle(statsGrid).borderRightWidth) - statCards.at(-1).right
          };
        })()
      };
    })()`);

    await window.webContents.executeJavaScript(`showView('dashboard')`);
    window.setSize(390, 844);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const mobile = await measure(window);
    const mobilePath = path.join(captureRoot, 'dashboard-mobile.png');
    await fs.writeFile(mobilePath, (await window.webContents.capturePage()).toPNG());

    const normalizedText = {
      stats: text.stats.toLowerCase(),
      database: text.database.toLowerCase(),
      hiddenStats: hiddenDatabase.stats.toLowerCase()
    };
    const themesValid = themeAudit.every((result) => {
      const controlsMatch = result.statsBackground === result.surface
        && result.panelBackgrounds.length === 1
        && result.panelBackgrounds.every((color) => color === result.surface)
        && result.statIconBackgrounds.length === 4
        && result.statIconBackgrounds.every((color) => color === result.surfaceSubtle)
        && result.rowBackgrounds.length === 1
        && result.metricBackgrounds.length === 2
        && result.rowBackgrounds.every((color) => color === result.surfaceSubtle)
        && result.rowBorders.every((color) => color === result.line)
        && result.rowForegrounds.every((color) => color === result.ink)
        && result.rowMutedForegrounds.every((color) => color === result.muted)
        && result.metricBackgrounds.every((color) => color === result.surfaceSubtle)
        && result.metricBorders.every((color) => color === result.line);
      const darkSurfacesAreNotWhite = !darkThemes.has(result.themeId)
        || ![result.statsBackground, ...result.panelBackgrounds, ...result.statIconBackgrounds, ...result.rowBackgrounds, ...result.metricBackgrounds]
          .includes('rgb(255, 255, 255)');
      return controlsMatch && darkSurfacesAreNotWhite;
    });
    const valid = text.cards === 1 && text.databaseSurfacesAvailable
      && themesValid
      && normalizedText.stats.includes('fleet nodes') && normalizedText.stats.includes('databases')
      && normalizedText.database.includes('1 of 2 profiles connected') && normalizedText.database.includes('connection failed')
      && navigation.databaseView === 'database'
      && hiddenDatabase.cards === 0
      && hiddenDatabase.databasePanelHidden === true
      && hiddenDatabase.topNavigationHidden === true
      && hiddenDatabase.settingsNavigationHidden === true
      && hiddenDatabase.settingsPanelHidden === true
      && hiddenDatabase.blockedDatabaseView === 'dashboard'
      && hiddenDatabase.blockedDatabaseSettings === 'workspace'
      && hiddenDatabase.layout.databaseHiddenClass === true
      && hiddenDatabase.layout.statsDatabaseHiddenClass === true
      && hiddenDatabase.layout.statWidths.length === 3
      && hiddenDatabase.layout.statWidths.every((width) => Math.abs(width - hiddenDatabase.layout.statWidths[0]) <= 1)
      && hiddenDatabase.layout.statsRightGap <= 1
      && !normalizedText.hiddenStats.includes('databases')
      && hiddenDatabase.database === ''
      && hiddenDatabase.after.listDatabaseProfiles === hiddenDatabase.before.listDatabaseProfiles
      && hiddenDatabase.after.listDatabaseConnectionStatuses === hiddenDatabase.before.listDatabaseConnectionStatuses
      && [desktop, mobile].every((result) => !result.overflow && result.cards.every((card) => card.left >= 0 && card.right <= result.viewport.width + 1));
    process.stdout.write(`${JSON.stringify({ ok: valid, text, navigation, hiddenDatabase, desktop, mobile, themes: themeAudit, screenshots: { desktopPath, mobilePath, themes: themeScreenshots } })}\n`);
    if (!valid) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 1;
  } finally {
    window.destroy();
    app.quit();
  }
});
