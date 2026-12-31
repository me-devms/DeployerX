const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const stylesPath = path.join(__dirname, 'styles.css');
const htmlPath = path.join(__dirname, 'index.html');
const { THEMES, isThemeId, resolveThemeId } = require('./themes');

test('only Light and Dark are selectable, with system defaults and matching legacy choices', () => {
  assert.deepEqual(Object.keys(THEMES).sort(), ['deployerx-dark', 'deployerx-light']);
  for (const id of ['', null, 'constructor', 'toString', ['system'], 'system']) {
    assert.equal(isThemeId(id), false);
    assert.equal(resolveThemeId(id, true), 'deployerx-dark');
    assert.equal(resolveThemeId(id, false), 'deployerx-light');
  }
  for (const id of ['deployerx-dark', 'termius-dark', 'catppuccin-mocha', 'gruvbox-dark']) {
    assert.equal(resolveThemeId(id, false), 'deployerx-dark');
  }
  for (const id of ['deployerx-light', 'tokyo-day', 'solarized-light']) {
    assert.equal(resolveThemeId(id, true), 'deployerx-light');
  }
});

test('defines a form-control surface and native color scheme for every theme', async () => {
  const styles = await fs.readFile(stylesPath, 'utf8');

  for (const [themeId, theme] of Object.entries(THEMES)) {
    const block = styles.match(new RegExp(`:root\\[data-theme="${themeId}"\\] \\{([\\s\\S]*?)\\n\\}`))?.[1] || '';
    assert.match(block, /--control-bg:\s*#[0-9a-f]{6};/i, `${themeId} control surface`);
    assert.equal(block.match(/color-scheme:\s*(light|dark);/)?.[1], theme.scheme, `${themeId} native control scheme`);
    assert.equal(block.match(/--surface:\s*(#[\da-f]{6});/i)?.[1], theme.titleBar.color, `${themeId} title bar`);
    assert.equal(block.match(/--bg:\s*(#[\da-f]{6});/i)?.[1], theme.terminal.background, `${themeId} window background`);
  }
});

function contrast(foreground, background) {
  function luminance(hex) {
    const channels = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255);
    const [r, g, b] = channels.map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const [dark, light] = [foreground, background].map(luminance).sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

async function darkColors() {
  const files = [stylesPath, path.join(__dirname, 'workspace.css')];
  const styles = await Promise.all(files.map(file => fs.readFile(file, 'utf8')));
  const blocks = styles.map(css => css.match(/:root\[data-theme="deployerx-dark"\] \{([\s\S]*?)\n\}/)[1]);
  return Object.fromEntries([...blocks.join('\n').matchAll(/--([\w-]+):\s*(#[\da-f]{6});/gi)].map(([, name, hex]) => [name, hex]));
}

test('DeployerX Dark has neutral or warm grays for surfaces, text and selection', async () => {
  const colors = await darkColors();
  for (const token of ['bg', 'surface', 'surface-subtle', 'control-bg', 'line', 'stroke', 'rail', 'sub',
    'ink', 'muted', 'faint', 'text', 'primary', 'primary-hover', 'primary-soft', 'primary-contrast',
    'hover', 'terminal', 'terminal-text', 'selection', 'blue', 'purple']) {
    const [red, green, blue] = colors[token].slice(1).match(/../g).map(pair => parseInt(pair, 16));
    assert.ok(red >= green && green >= blue && red - blue <= 8, `${token} ${colors[token]}`);
  }
});

test('DeployerX Dark keeps text, status colors, buttons and terminal selections readable', async () => {
  const colors = await darkColors();
  for (const surface of ['bg', 'surface', 'surface-subtle', 'control-bg']) {
    for (const text of ['ink', 'muted', 'faint', 'primary', 'success', 'blue', 'gold', 'purple', 'status-red']) {
      assert.ok(contrast(colors[text], colors[surface]) >= 4.5, `${text} on ${surface}`);
    }
  }
  assert.ok(contrast(colors['primary-contrast'], colors.primary) >= 7);
  assert.ok(contrast(colors.primary, colors['primary-soft']) >= 4.5);
  assert.ok(contrast('#ffffff', colors['danger-fill']) >= 4.5);
  const { terminal } = THEMES['deployerx-dark'];
  assert.equal(terminal.background, colors.terminal);
  assert.equal(terminal.foreground, colors['terminal-text']);
  assert.equal(terminal.selectionBackground, colors.selection);
  assert.ok(contrast(terminal.selectionForeground, terminal.selectionBackground) >= 4.5);
  assert.ok(contrast(terminal.cursor, terminal.cursorAccent) >= 4.5);
});

test('shared inputs and surfaces do not hardcode light-theme white', async () => {
  const styles = await fs.readFile(stylesPath, 'utf8');

  assert.match(styles, /input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\),[\s\S]*?background-color: var\(--control-bg\);/);
  assert.match(styles, /input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):focus,[\s\S]*?color-mix\(in srgb, var\(--primary\) 22%, transparent\)/);
  assert.match(styles, /html\[data-theme\] input:-webkit-autofill,[\s\S]*?1000px var\(--control-bg\) inset;/);
  assert.deepEqual(
    [...styles.matchAll(/background:\s*#(?:fff|ffffff)\b/gi)].map((match) => match[0]),
    ['background: #ffffff'],
    'only the switch thumb keeps an intentional white background'
  );
});

test('dashboard statistics follow the active theme', async () => {
  const styles = await fs.readFile(stylesPath, 'utf8');

  assert.match(styles, /html\[data-theme\] \.dashboard-stat-card\s*\{\s*border-color: var\(--line\);/);
  assert.match(styles, /html\[data-theme\] \.dashboard-stat-card:hover\s*\{[^}]*background: color-mix\(in srgb, var\(--primary\) 8%, var\(--surface-subtle\)\);/);
  assert.match(styles, /html\[data-theme\] \.dashboard-stat-card \.dashboard-stat-icon,[\s\S]*?background: var\(--surface-subtle\) !important;/);
});

test('primary controls use the palette contrast color', async () => {
  const styles = await fs.readFile(stylesPath, 'utf8');
  assert.match(styles, /\.button\.solid\s*\{[^}]*color:\s*var\(--primary-contrast\);[^}]*background:\s*var\(--primary\);/s);
  assert.match(styles, /\.project-tab\.active\s*\{[^}]*background:\s*var\(--primary\);[^}]*color:\s*var\(--primary-contrast\);/s);
  assert.match(styles, /\.button\.solid\.danger\s*\{[^}]*color:\s*#ffffff;/s);
});

test('appearance lives in the title bar and font controls live in the terminal palette', async () => {
  const [html, styles] = await Promise.all([
    fs.readFile(htmlPath, 'utf8'),
    fs.readFile(stylesPath, 'utf8')
  ]);

  assert.doesNotMatch(html, /data-settings-(?:tab|panel)="theme"|data-theme-option|id="settingsThemePanel"/);
  assert.match(html, /class="app-topbar"[\s\S]*?id="themeToggle"[\s\S]*?<\/header>/);
  assert.match(html, /class="terminal-tab-bar"[\s\S]*?id="terminalFontButton"[\s\S]*?href="#icon-palette"[\s\S]*?id="terminalFontMenu"[\s\S]*?id="terminalFontFamily"[\s\S]*?id="terminalFontSize"/);
  assert.match(html, /data-settings-tab="about"/);
  assert.match(styles, /\.settings-nav\s*\{[^}]*max-height:\s*calc\(100dvh - var\(--app-header-height\) - 40px\);[^}]*overflow-y:\s*auto;/s);
  assert.match(styles, /\.settings-view \.settings-nav\s*\{[^}]*max-height:\s*none;[^}]*overflow-y:\s*hidden;/s);
});
