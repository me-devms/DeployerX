const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

test('keeps SSH under Hosts and connected sessions instead of the account menu', async () => {
  const html = await fs.readFile(path.join(__dirname, 'index.html'), 'utf8');
  const hosts = await fs.readFile(path.join(__dirname, 'hosts.js'), 'utf8');
  assert.doesNotMatch(html, /id="(?:topSshButton|dashboardButton|serverMonitoringButton|titleSettings)"/);
  assert.match(html, /id="topProfileMenuButton"[\s\S]*?id="accountSettings"[\s\S]*?id="emergencyStopButton"/);
  assert.match(hosts, /async function openHostShell[\s\S]*?setProjectTab\('ssh'\)/);
});

test('keeps the file connection menu in the terminal toolbar beside the palette', async () => {
  const html = await fs.readFile(path.join(__dirname, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /id="sftpButton"/);
  assert.match(html, /class="terminal-tab-bar"[\s\S]*?id="terminalFilesButton"[^>]*aria-haspopup="menu"[\s\S]*?id="terminalFontButton"/);
});
