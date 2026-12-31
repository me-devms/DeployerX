const { app, BrowserWindow, nativeTheme } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { THEMES } = require('./themes');
const themes = Object.keys(THEMES);

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const captureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'deployerx-theme-controls-'));
  const window = new BrowserWindow({
    show: false,
    width: 1100,
    height: 840,
    backgroundColor: '#111111',
    ...(process.platform === 'win32' && { titleBarStyle: 'hidden', titleBarOverlay: { height: 42 } }),
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, partition: 'theme-controls', backgroundThrottling: false,
      preload: path.join(__dirname, 'offline-ui-preload.js')
    }
  });
  let exitCode = 0;

  try {
    await window.loadFile(path.join(__dirname, 'index.html'));
    await new Promise((resolve) => setTimeout(resolve, 800));
    await window.webContents.executeJavaScript(`(() => {
      document.getElementById('startupLoader')?.remove();
      document.head.insertAdjacentHTML('beforeend', '<style id="theme-audit-motion">*, *::before, *::after { transition: none !important; animation: none !important; }</style>');
      document.querySelector('.app-shell')?.classList.remove('hidden');
      document.querySelector('.app-shell')?.style.setProperty('display', 'grid', 'important');
      state.setup.mode = 'offline';
      state.setup.complete = true;
      state.activeProject = normalizeProject({
        id: 'theme-server',
        name: 'Theme Server',
        group: 'Production',
        serverType: 'almalinux',
        ssh: {
          host: '192.0.2.10',
          port: 22,
          users: [
            { id: 'root-user', username: 'root', authType: 'password', password: 'secret' },
            { id: 'deploy-user', username: 'deploy', authType: 'password', password: 'secret' }
          ],
          defaultUserId: 'root-user'
        },
        ftp: {},
        commands: []
      });
      state.projects = [structuredClone(state.activeProject)];
      openEditModal();
      setProjectModalStep(1, { focus: false });
      true;
    })()`);

    const results = [];
    for (const themeId of themes) {
      const result = await window.webContents.executeJavaScript(`(async () => {
        applyTheme(${JSON.stringify(themeId)}, { persist: false, announce: false });
        document.getElementById('startupLoader')?.classList.add('hidden');
        document.getElementById('setupModal')?.classList.add('hidden');
        document.querySelector('.app-shell')?.classList.remove('hidden');
        setModalVisible(true, els.projectModal);
        document.querySelectorAll('.toast').forEach((toast) => toast.classList.add('hidden'));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const resolveColor = (variable) => {
          const probe = document.createElement('span');
          probe.style.backgroundColor = 'var(' + variable + ')';
          document.body.appendChild(probe);
          const color = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return color;
        };
        const background = (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor;
        const foreground = (selector) => getComputedStyle(document.querySelector(selector)).color;
        const inputSelectors = ['#modalProjectName', '#modalSshHost', '#modalSshPort', '#modalSshUsername', '#modalSshPassword', '#sshDirectoryPath'];
        await document.fonts.ready;
        return {
          themeId: activeThemeId,
          figtreeLoaded: [...document.fonts].some(face => face.family === 'Figtree' && face.status === 'loaded'),
          figtreeUsed: [document.body, els.projectModal, document.querySelector('#modalSshHost'), els.themeToggle, document.getElementById('terminalFontButton')]
            .every(element => getComputedStyle(element).fontFamily.startsWith('Figtree')),
          switchLabel: els.themeToggle.getAttribute('aria-label'),
          switchIcon: els.themeToggle.querySelector('use').getAttribute('href'),
          colorScheme: getComputedStyle(document.documentElement).colorScheme,
          controlBg: resolveColor('--control-bg'),
          surface: resolveColor('--surface'),
          surfaceSubtle: resolveColor('--surface-subtle'),
          ink: resolveColor('--ink'),
          inputBackgrounds: inputSelectors.map(background),
          inputForegrounds: inputSelectors.map(foreground),
          selectBackground: background('select'),
          textareaBackground: background('textarea'),
          authDropdownBackground: background('#modalAuthTypeButton'),
          authDropdownForeground: foreground('#modalAuthTypeButton'),
          modalBackground: background('#projectModal .modal-card')
        };
      })()`);
      const screenshotPath = path.join(captureRoot, `${themeId}.png`);
      window.webContents.invalidate();
      await new Promise((resolve) => setTimeout(resolve, 50));
      await fs.writeFile(screenshotPath, (await window.webContents.capturePage()).toPNG());
      results.push({ ...result, screenshotPath });
    }

    const valid = results.every((result, index) => {
      const expectedScheme = THEMES[themes[index]].scheme;
      const controlsMatch = result.inputBackgrounds.every((color) => color === result.controlBg)
        && result.inputForegrounds.every((color) => color === result.ink)
        && [result.controlBg, result.surfaceSubtle].includes(result.selectBackground)
        && [result.controlBg, result.surfaceSubtle].includes(result.textareaBackground)
        && [result.controlBg, result.surface, result.surfaceSubtle].includes(result.authDropdownBackground)
        && result.authDropdownForeground === result.ink;
      const darkControlsAreNotWhite = expectedScheme !== 'dark'
        || ![...result.inputBackgrounds, result.selectBackground, result.textareaBackground, result.authDropdownBackground, result.modalBackground]
          .includes('rgb(255, 255, 255)');
      return result.themeId === themes[index]
        && result.figtreeLoaded && result.figtreeUsed
        && result.switchIcon === (expectedScheme === 'dark' ? '#icon-theme' : '#icon-moon')
        && result.switchLabel === (expectedScheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode')
        && result.colorScheme === expectedScheme
        && result.modalBackground === result.surface
        && controlsMatch
        && darkControlsAreNotWhite;
    });

    const run = source => window.webContents.executeJavaScript(source);
    await run("setModalVisible(false, els.projectModal); showView('servers'); els.themeToggle.click()");
    assert.deepEqual(await run('[activeThemeId, storedThemeId()]'), ['deployerx-dark', 'deployerx-dark']);
    if (process.platform === 'win32') {
      const layout = await run(`(() => {
        const caption = navigator.windowControlsOverlay.getTitlebarAreaRect();
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        return {
          themeGap: rect('#topProfileButton').left - rect('#themeToggle').right,
          captionGap: caption.right - rect('#topProfileButton').right,
          captionHeight: caption.height,
          navBottom: rect('#serversButton').bottom,
          hostsHit: document.elementFromPoint(rect('#serversButton').x + 8, caption.height / 2)?.closest('button')?.id,
          plusHit: document.elementFromPoint(rect('#hostPickerButton').x + 8, caption.height / 2)?.closest('button')?.id,
          hostsDrag: getComputedStyle(els.serversButton).appRegion,
          plusDrag: getComputedStyle(els.hostPickerButton).appRegion,
          switchHit: document.elementFromPoint(rect('#themeToggle').x + 8, caption.height / 2)?.closest('button')?.id,
          profileHit: document.elementFromPoint(rect('#topProfileButton').x + 8, caption.height / 2)?.closest('button')?.id,
          drag: getComputedStyle(document.querySelector('.window-titlebar')).appRegion,
          switchDrag: getComputedStyle(els.themeToggle).appRegion,
          profileDrag: getComputedStyle(els.topProfileButton).appRegion
        };
      })()`);
      assert.ok(layout.themeGap >= 0 && layout.themeGap <= 16, 'Account button sits just after the theme switch');
      assert.ok(layout.captionGap >= 0 && layout.captionGap <= 16, 'Account button sits just before the native minimize button');
      assert.ok(layout.navBottom <= layout.captionHeight);
      assert.equal(layout.hostsHit, 'serversButton');
      assert.equal(layout.plusHit, 'hostPickerButton');
      assert.equal(layout.hostsDrag, 'no-drag');
      assert.equal(layout.plusDrag, 'no-drag');
      assert.equal(layout.switchHit, 'themeToggle');
      assert.equal(layout.profileHit, 'topProfileButton');
      assert.equal(layout.drag, 'drag');
      assert.equal(layout.switchDrag, 'no-drag');
      assert.equal(layout.profileDrag, 'no-drag');
    }
    nativeTheme.themeSource = 'light';
    await window.loadFile(path.join(__dirname, 'index.html'));
    assert.deepEqual(await run('[activeThemeId, themePreference]'), ['deployerx-dark', 'deployerx-dark']);
    await run('els.themeToggle.click()');
    assert.equal(await run('storedThemeId()'), 'deployerx-light');
    process.stdout.write(`${JSON.stringify({ ok: valid, results })}\n`);
    if (!valid) exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.stack || error.message}\n`);
    exitCode = 1;
  } finally {
    window.destroy();
    app.exit(exitCode);
  }
});
