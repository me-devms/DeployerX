// Use the same colors for the native title bar, the first renderer paint and xterm.
const THEME_STORAGE_KEY = 'deployerx.theme';
const THEMES = {
  'deployerx-dark': {
    label: 'DeployerX Dark',
    scheme: 'dark',
    titleBar: { color: '#202020', symbolColor: '#deddd7' },
    terminal: {
      background: '#1a1a1a', foreground: '#deddd7', cursor: '#f5f4f0', cursorAccent: '#1a1a1a',
      selectionBackground: '#4b4b49', selectionForeground: '#fcfcfb',
      black: '#464544', red: '#ff9289', green: '#87cf98', yellow: '#e6bd76',
      blue: '#99b7da', magenta: '#d3a6cb', cyan: '#91c8c4', white: '#deddd7',
      brightBlack: '#9d9c98', brightRed: '#ffa99d', brightGreen: '#a3e3ae', brightYellow: '#f5d296',
      brightBlue: '#b8cfe9', brightMagenta: '#e3c1dc', brightCyan: '#afe1d9', brightWhite: '#fcfcfb'
    }
  },
  'deployerx-light': {
    label: 'DeployerX Light',
    scheme: 'light',
    titleBar: { color: '#f5f8f8', symbolColor: '#283b43' },
    terminal: {
      background: '#ffffff', foreground: '#283b43', cursor: '#087c6d', selectionBackground: '#e9efef',
      black: '#52676f', red: '#c04147', green: '#107562', yellow: '#9a5812',
      blue: '#295eaf', magenta: '#8152a0', cyan: '#087c6d', white: '#1d3035'
    }
  }
};

function isThemeId(value) {
  return typeof value === 'string' && Object.hasOwn(THEMES, value);
}

// Preserve the appearance of saved presets from older releases.
function themePreferenceId(value) {
  if (isThemeId(value)) return value;
  if (['termius-dark', 'gruvbox-dark', 'catppuccin-mocha'].includes(value)) return 'deployerx-dark';
  if (['tokyo-day', 'solarized-light'].includes(value)) return 'deployerx-light';
  return '';
}

function resolveThemeId(preference, dark) {
  return themePreferenceId(preference) || (dark ? 'deployerx-dark' : 'deployerx-light');
}

function storedThemeId() {
  try {
    const saved = window.deployerx?.getTheme?.() || window.localStorage.getItem(THEME_STORAGE_KEY);
    return themePreferenceId(saved);
  } catch {
    return '';
  }
}

let themePreference;
let activeThemeId;
let systemThemeQuery;
if (typeof document === 'undefined') {
  module.exports = { THEMES, isThemeId, themePreferenceId, resolveThemeId };
} else {
  systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
  themePreference = storedThemeId();
  activeThemeId = resolveThemeId(themePreference, systemThemeQuery.matches);
  document.documentElement.dataset.theme = activeThemeId;
}
