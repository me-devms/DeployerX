const fs = require('node:fs/promises');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 800 },
  { name: 'laptop', width: 1100, height: 760 },
  { name: 'wrapped', width: 880, height: 760 }
];

async function prepareHeader(name) {
  while (document.querySelector('.app-shell').classList.contains('hidden')) await new Promise(requestAnimationFrame);
  applyTheme(name === 'laptop' ? 'deployerx-light' : 'deployerx-dark', { persist: false, announce: false });
  const status = { desktop: 'available', laptop: 'downloading', wrapped: 'downloaded' }[name];
  applyAppUpdateState({ status, availableVersion: '1.2.3', downloadPercent: 64, canInstall: status === 'downloaded' });
  if (name === 'wrapped') {
    setSettingsTab('about');
    showView('team');
  }
  document.getElementById('topNotificationsButton').click();
  await document.fonts.ready;
  await new Promise(requestAnimationFrame);
}
function measurementScript(name) {
  return `(() => {
    const ids = ['workspaceSearch', 'themeToggle', 'topUpdateButton', 'topWorkspaceSwitcher', 'topNotificationsButton', 'topProfileButton', 'serversButton', 'sftpButton'];
    const controls = ids.map((id) => document.getElementById(id)).filter(Boolean);
    const rects = controls.map((element) => element.getBoundingClientRect());
    const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    return {
      name: '${name}',
      viewport: { width: innerWidth, height: innerHeight },
      updateVisible: document.getElementById('topUpdateButtonLabel').offsetWidth > 30,
      label: document.getElementById('topUpdateButtonLabel').innerText,
      inbox: document.querySelector('.notification-update-action')?.innerText,
      besideSearch: rects[0].right <= rects[2].left && rects[2].right <= rects[4].left,
      controlsInsideViewport: rects.every((rect) => rect.left >= -1 && rect.right <= innerWidth + 1),
      controlsOverlap: rects.some((rect, index) => rects.slice(index + 1).some((other) => overlaps(rect, other))),
      documentOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    };
  })()`;
}

async function main() {
  const outputDirectory = process.argv[2];
  if (!outputDirectory) throw new Error('Update header fixture requires an output directory.');
  app.disableHardwareAcceleration();
  app.setPath('userData', outputDirectory);
  await fs.mkdir(outputDirectory, { recursive: true });
  await app.whenReady();
  const window = new BrowserWindow({
    show: false, frame: false, enableLargerThanScreen: true, width: 1440, height: 800,
    webPreferences: { preload: path.join(__dirname, 'offline-ui-preload.js'), partition: 'update-test', backgroundThrottling: false }
  });
  try {
    const results = [];
    for (const viewport of VIEWPORTS) {
      window.setContentSize(viewport.width, viewport.height);
      await window.loadFile(path.join(__dirname, 'index.html'));
      await window.webContents.executeJavaScript('(' + prepareHeader.toString() + ')(' + JSON.stringify(viewport.name) + ')');
      await new Promise((resolve) => setTimeout(resolve, 60));
      const measurement = await window.webContents.executeJavaScript(measurementScript(viewport.name));
      const image = await window.webContents.capturePage().catch(async (error) => {
        // A hidden window can lose its first compositor frame immediately after a resize.
        if (!error.message.includes('UnknownVizError')) throw error;
        window.webContents.invalidate();
        await new Promise((resolve) => setTimeout(resolve, 150));
        return window.webContents.capturePage();
      });
      const outputPath = path.join(outputDirectory, `app-update-header-${viewport.name}.png`);
      const bytes = image.toPNG();
      await fs.writeFile(outputPath, bytes);
      results.push({ ...measurement, outputPath, screenshotBytes: bytes.length });
    }
    process.stdout.write(`${JSON.stringify(results)}\n`);
  } finally {
    window.destroy();
    app.quit();
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message || error}\n`);
  app.exit(1);
});
