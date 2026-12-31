const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

test('renders workspace search as one bordered control', async () => {
  const [html, styles] = await Promise.all([
    fs.readFile(path.join(__dirname, 'index.html'), 'utf8'),
    fs.readFile(path.join(__dirname, 'styles.css'), 'utf8')
  ]);

  assert.match(html, /id="workspaceSearch"[\s\S]*?class="app-search"[\s\S]*?id="workspaceSearchInput"/);
  assert.match(styles, /Canonical search input used across every renderer workspace and theme/);
  assert.match(styles, /html\[data-theme\] \.app-search > input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)[\s\S]*?border: 0;[\s\S]*?background: transparent;[\s\S]*?box-shadow: none;/);
});

test('keeps global search in the title bar after an upgrade', async () => {
  const [html, renderer] = await Promise.all([
    fs.readFile(path.join(__dirname, 'index.html'), 'utf8'),
    fs.readFile(path.join(__dirname, 'renderer.js'), 'utf8')
  ]);

  assert.equal(html.match(/id="workspaceSearchInput"/g)?.length, 1);
  assert.doesNotMatch(html, /<aside\b[^>]*class="sidebar"|id="(?:sidebarToggleButton|serverSearch|projectList|sidebarAddServerButton)"/);
  assert.doesNotMatch(renderer, /getItem\(['"]deployerx\.sidebarCollapsed['"]\)/);
});

test('moves host creation to the plus menu and host file actions to Backup', async () => {
  const html = await fs.readFile(path.join(__dirname, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /id="sftpButton"/);
  assert.match(html, /id="serversButton"[\s\S]*?id="hostPickerButton"[\s\S]*?id="hostPickerNew"[\s\S]*?New host/);
  assert.match(html, /id="settingsBackupPanel"[\s\S]*?id="settingsImportHosts"[\s\S]*?id="settingsExportHosts"/);
  assert.doesNotMatch(html, /id="(?:dashboardCreateButton|hostGroups|hostViewMode|serversFilterSearch)"|class="view-header servers-view-header"/);
});

test('places host navigation before global search and profile in the title bar', async () => {
  const html = await fs.readFile(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /class="window-titlebar"\s*>\s*<div class="workspace-toolbar"[\s\S]*?id="workspaceSearchToggle"[\s\S]*?id="topNotificationsButton"[\s\S]*?id="themeToggle"[\s\S]*?id="topProfileButton"/);
  assert.match(html, /class="workspace-toolbar"[\s\S]*?id="serversButton"[\s\S]*?id="connectedServerTabs"[^>]*aria-label="Connected hosts"/);
  assert.match(html, /id="serversView"[^>]*>\s*<div id="projectGrid"/);
});

test('expands search from the right, with an optional regular expression and a cancellable worker', async () => {
  const styles = await fs.readFile(path.join(__dirname, 'workspace.css'), 'utf8');
  const search = await fs.readFile(path.join(__dirname, 'workspace-search.js'), 'utf8');
  assert.match(styles, /#workspaceSearch\s*\{[^}]*margin-left: auto;[^}]*transition: width/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?#workspaceSearch/);
  assert.match(search, /new Worker\('\.\/workspace-search-worker\.js'\)/);
  assert.match(search, /task\.terminate\(\)/);
});

test('keeps the themed server search visually unified', async () => {
  const styles = await fs.readFile(path.join(__dirname, 'styles.css'), 'utf8');

  assert.match(styles, /html\[data-theme\] body \.app-search/);
  assert.match(styles, /\.app-search > input::\-webkit-search-cancel-button,[\s\S]*?display: none;/);
});
