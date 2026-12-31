const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const os = require('os');

const { THEMES } = require('./themes');
const themes = Object.keys(THEMES);

app.disableHardwareAcceleration();

async function prepare(window) {
  return window.webContents.executeJavaScript(`
    if (state.setup.mode !== 'offline' || !state.setup.complete) throw new Error('Offline workspace did not initialize');
    document.getElementById('startupLoader')?.remove();
    state.projects = [
      { id: 'server-1', name: 'API edge', group: 'Production', serverType: 'ubuntu', ssh: { host: 'api.example.com', username: 'root', port: 22 }, ftp: {}, commands: [] },
      { id: 'server-2', name: 'Worker east', group: 'Production', serverType: 'ubuntu', ssh: { host: 'worker.example.com', username: 'root', port: 22 }, ftp: {}, commands: [] }
    ];
    state.terminalSessions = { 'server-1': { sessionId: 'ssh-1', connected: true } };
    state.terminalSessionProjectIds = { 'ssh-1': 'server-1' };
    true;
  `);
}

async function measure(window) {
  return window.webContents.executeJavaScript(`(() => {
    const cards = [...document.querySelectorAll('.dashboard-stat-card')].map((card) => {
      const rect = card.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
    });
    const grid = document.querySelector('#dashboardStatsGrid');
    const gridStyle = getComputedStyle(grid);
    return {
      viewport: { width: innerWidth, height: innerHeight },
      cards,
      columns: gridStyle.gridTemplateColumns,
      rightGap: grid.getBoundingClientRect().right - parseFloat(gridStyle.borderRightWidth) - cards.at(-1).right,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
    };
  })()`);
}

app.whenReady().then(async () => {
  const captureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'deployerx-dashboard-ui-'));
  const window = new BrowserWindow({
    show: false, width: 1280, height: 900, backgroundColor: '#f6f8fc',
    webPreferences: {
      partition: 'dashboard-tests',
      preload: path.join(__dirname, 'offline-ui-preload.js'),
      backgroundThrottling: false
    }
  });
  try {
    await window.loadFile(path.join(__dirname, 'index.html'));
    await new Promise((resolve) => setTimeout(resolve, 180));
    await prepare(window);
    await window.webContents.executeJavaScript("showView('dashboard'); renderProjects();");
    await new Promise((resolve) => setTimeout(resolve, 80));
    const text = await window.webContents.executeJavaScript(`({
      labels: [...document.querySelectorAll('#dashboardStatsGrid .dashboard-stat-label')].map((label) => label.textContent.trim()),
      values: [...document.querySelectorAll('#dashboardStatsGrid .dashboard-stat-value')].map((value) => value.textContent.trim())
    })`);
    const desktop = await measure(window);
    const desktopPath = path.join(captureRoot, 'dashboard-desktop.png');
    await fs.writeFile(desktopPath, (await window.webContents.capturePage()).toPNG());

    const themeAudit = [];
    const themeScreenshots = {};
    for (const themeId of themes) {
      const result = await window.webContents.executeJavaScript(`(async () => {
        applyTheme(${JSON.stringify(themeId)}, { persist: false, announce: false });
        await new Promise((resolve) => setTimeout(resolve, 80));
        const resolveColor = (variable) => {
          const probe = document.createElement('span');
          probe.style.backgroundColor = 'var(' + variable + ')';
          document.body.appendChild(probe);
          const color = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return color;
        };
        return {
          themeId: ${JSON.stringify(themeId)},
          surface: resolveColor('--surface'),
          surfaceSubtle: resolveColor('--surface-subtle'),
          statsBackground: getComputedStyle(document.querySelector('.dashboard-stats-grid')).backgroundColor,
          panelBackgrounds: [...document.querySelectorAll('.dashboard-session-grid .session-panel')].map((panel) => getComputedStyle(panel).backgroundColor),
          statIconBackgrounds: [...document.querySelectorAll('.dashboard-stat-icon')].map((icon) => getComputedStyle(icon).backgroundColor)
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
    await window.webContents.executeJavaScript(`applyTheme('deployerx-light', { persist: false, announce: false });`);

    window.setSize(390, 844);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const mobile = await measure(window);
    const mobilePath = path.join(captureRoot, 'dashboard-mobile.png');
    await fs.writeFile(mobilePath, (await window.webContents.capturePage()).toPNG());

    const themesValid = themeAudit.every((result) => {
      const controlsMatch = result.statsBackground === result.surface
        && result.panelBackgrounds.length === 2
        && result.panelBackgrounds.every((color) => color === result.surface)
        && result.statIconBackgrounds.length === 3
        && result.statIconBackgrounds.every((color) => color === result.surfaceSubtle);
      const darkSurfacesAreNotWhite = THEMES[result.themeId].scheme !== 'dark'
        || ![result.statsBackground, ...result.panelBackgrounds, ...result.statIconBackgrounds]
          .includes('rgb(255, 255, 255)');
      return controlsMatch && darkSurfacesAreNotWhite;
    });
    const valid = themesValid
      && text.labels.join(',') === 'Hosts,Connected,Disconnected'
      && text.values.join(',') === '2,1,1'
      && desktop.cards.length === 3 && mobile.cards.length === 3
      && desktop.cards.every((card) => Math.abs(card.width - desktop.cards[0].width) <= 1)
      && Math.abs(desktop.rightGap) <= 1
      && [desktop, mobile].every((result) => !result.overflow && result.cards.every((card) => card.left >= 0 && card.right <= result.viewport.width + 1));
    process.stdout.write(`${JSON.stringify({ ok: valid, text, desktop, mobile, themes: themeAudit, screenshots: { desktopPath, mobilePath, themes: themeScreenshots } })}\n`);
    if (!valid) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 1;
  } finally {
    window.destroy();
    app.exit(process.exitCode || 0);
  }
});
