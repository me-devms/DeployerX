const fs = require('node:fs/promises');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

async function showPrompt(name, theme) {
  while (document.querySelector('.app-shell').classList.contains('hidden')) await new Promise(requestAnimationFrame);
  applyTheme('deployerx-' + theme, { persist: false, announce: false });
  const check = (ok, message) => { if (!ok) throw new Error(name + ': ' + message); };
  const modal = els.confirmModal;
  const byId = id => document.getElementById(id);
  if (name === 'user') {
    promptForTerminalUser({ name: 'Web server', ssh: { host: 'web.example.test', port: 22,
      users: [{ id: 'a', username: 'deploy', authType: 'key' }, { id: 'b', username: 'dev' }] } });
  } else if (name === 'group') openServerGroupModal();
  else if (name === 'workspace') els.openCreateTeamButton.click();
  else if (name === 'file') promptFileName('Rename remote file', 'settings.json');
  else if (name === 'invitation') {
    state.teams.teamInvites = [{ canShare: true, code: 'DEMO-1234', email: 'user@example.test' }];
    collaboration.invitation('DEMO-1234');
  } else if (name === 'lan') {
    byId('lanWorkspace').textContent = 'Team workspace';
    byId('lanDialog').showModal();
    check(byId('lanStart').form === byId('lanStartForm'), 'LAN submit belongs to form');
  } else if (name === 'sharing') {
    byId('sharingTitle').textContent = 'Cross-device sharing';
    byId('sharingHostForm').hidden = false;
    byId('sharingConfig').hidden = false;
    byId('sharedLinkComputer').hidden = true;
    byId('sharingDialog').showModal();
    check(byId('sharingToggle').form === byId('sharingHostForm'), 'settings submit belongs to form');
  } else {
    const cases = {
      delete: ['Delete host "Web server"?', 'This action cannot be undone.', 'Delete'],
      disconnect: ['Disconnect Web server?', 'Running commands in this terminal will stop.', 'Disconnect', { disconnect: 'deploy@web.example.test:22' }],
      stop: ['Emergency stop', 'This immediately closes all terminals and remote sessions and interrupts active file transfers.', 'Stop all sessions', { stop: true }],
      import: ['Import hosts', 'Review these hosts before adding them.', 'Import hosts', { importPreview: {
        file: 'hosts.json', groups: 1, hosts: [{ name: 'Web server', address: 'web.example.test' }, { name: 'Database', address: 'db.example.test' }] } }],
      trust: ['Remote Desktop certificate changed', 'Check this fingerprint with the server administrator before continuing. Trust lasts until DeployerX closes.',
        'Trust certificate', { identity: { address: 'desktop.example.test:3389', fingerprint: '12:34:56:78:'.repeat(8).slice(0, -1) } }],
      signout: ['Sign out of this window?', 'Your connections in this window will close.', 'Sign out'],
      command: ['Run on Web server?', 'echo "<test>"\n  echo ready', 'Run command']
    };
    window.answer = confirmDangerousAction(...cases[name]);
    check(document.activeElement === els.confirmModalCancelButton, 'safe default');
    check(modal.matches(':modal'), 'top layer');
    if (name === 'command') check(els.confirmModalDetail.innerText.includes('<test>'), 'literal command');
    check(!!modal.querySelector('.prompt-fingerprint') === (name === 'trust'), 'no stale fingerprint');
    check(!!modal.querySelector('.disconnect-symbol') === (name === 'disconnect'), 'correct illustration');
  }
  await document.fonts.ready;
  // Geometry reads flush layout without waiting for a hidden window to paint.
  const card = Array.from(document.querySelectorAll('.connection-card')).find(node => node.offsetWidth);
  check(card && card.querySelector('.connection-path').clientWidth === 260, 'shared artwork');
  const rect = card.getBoundingClientRect();
  const [cancel, submit] = [...card.querySelectorAll('footer button:not([hidden])')].map(b => b.getBoundingClientRect());
  check(cancel.height >= 44 && cancel.bottom <= rect.bottom, 'actions in view');
  check(Math.abs(cancel.width - submit.width) < 1 && cancel.y === submit.y, 'equal actions');
  check(card.scrollWidth === card.clientWidth && rect.bottom <= innerHeight && rect.top >= 0, 'fits viewport');
  check(getComputedStyle(card.querySelector('h2')).fontSize === '23px', 'shared typography');
  return { x: Math.floor(rect.x) - 26, y: Math.floor(rect.y) - 26, width: Math.ceil(rect.width) + 52, height: Math.ceil(rect.height) + 52 };
}

async function dismissPrompt() {
  if (els.confirmModal.open) {
    els.confirmModal.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    if (await window.answer || els.confirmModal.open) throw new Error('Escape must cancel');
  } else if (document.querySelector('dialog[open] [data-prompt-close]:not([hidden])')) document.querySelector('dialog[open] [data-prompt-close]:not([hidden])').click();
  else if (document.getElementById('fileNameDialog').open) document.getElementById('fileNameDialog').close();
  else document.querySelector('.modal:not(.hidden) .prompt-close').click();
}

async function checkNestedConfirmation() {
  const parent = document.getElementById('sharingDialog');
  parent.showModal();
  const trigger = parent.querySelector('[data-prompt-close]');
  trigger.focus();
  const first = confirmDangerousAction('Stop sharing?', '', 'Stop sharing');
  const next = confirmDangerousAction('Forget this computer?', '', 'Forget');
  if (await first) throw new Error('Replacement must cancel the previous request');
  els.confirmModalConfirmButton.click();
  if (!await next || !parent.open || document.activeElement !== trigger) throw new Error('Lost parent dialog or focus');
  parent.close();
}

async function run() {
  app.disableHardwareAcceleration();
  await app.whenReady();
  const win = new BrowserWindow({ show: false, frame: false, width: 980, height: 760,
    webPreferences: { partition: 'action-prompt-test', preload: path.join(__dirname, 'offline-ui-preload.js'), backgroundThrottling: false }
  });
  await win.loadFile(path.join(__dirname, 'index.html'));
  const execute = (fn, ...args) => win.webContents.executeJavaScript('(' + fn + ')(...' + JSON.stringify(args) + ')');
  for (const theme of ['dark', 'light']) {
    for (const name of ['disconnect', 'delete', 'trust', 'command', 'import', 'stop', 'signout', 'user', 'group', 'workspace', 'file', 'invitation', 'lan', 'sharing']) {
      const rect = await execute(showPrompt, name, theme);
      if (process.argv[2]) {
        win.webContents.invalidate();
        await win.webContents.capturePage();
        win.webContents.invalidate();
        await new Promise(resolve => setTimeout(resolve, 140));
        const png = (await win.webContents.capturePage(rect)).toPNG();
        await fs.writeFile(path.join(process.argv[2], name + '-' + theme + '.png'), png);
      }
      await execute(dismissPrompt);
    }
    await execute(checkNestedConfirmation);
  }
  app.exit(0);
}

run().catch(error => { console.error(error); app.exit(1); });
