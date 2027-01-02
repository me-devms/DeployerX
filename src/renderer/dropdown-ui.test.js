// Exercise the real renderer with an in-memory session and no server connections.
if (!process.versions.electron) {
  const test = require('node:test');
  const { execFile } = require('node:child_process');
  const { promisify } = require('node:util');
  test('shared dropdowns in the Electron renderer', async () => {
    await promisify(execFile)(require('electron'), [__filename], { windowsHide: true, timeout: 30000 });
  });
} else {
  const { app, BrowserWindow } = require('electron');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  app.disableHardwareAcceleration();
  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      width: 1280, height: 800, show: false,
      webPreferences: {
        partition: 'dropdown-tests',
        preload: path.join(__dirname, 'offline-ui-preload.js'),
        backgroundThrottling: false
      }
    });
    const errors = [];
    win.webContents.on('console-message', ({ level, message }) => {
      if (level === 'error') errors.push(message);
    });
    const run = async fn => {
      win.webContents.invalidate();
      const failure = await win.webContents.executeJavaScript('(' + fn.toString() + ')().catch(error => error.stack)');
      if (failure) throw new Error(fn.name + '\n' + failure);
      if (process.argv[2]) {
        await win.webContents.capturePage();
        win.webContents.invalidate();
        await new Promise(resolve => setTimeout(resolve, 350));
        await fs.writeFile(path.join(process.argv[2], fn.name + '.png'), (await win.webContents.capturePage()).toPNG());
      }
    };
    const resize = async (width, height) => {
      win.setContentSize(width, height);
      // Hidden windows can deliver the resize after the next test has opened a menu.
      for (let attempt = 0; attempt < 100; attempt++) {
        win.webContents.invalidate();
        const [w, h] = await win.webContents.executeJavaScript('[innerWidth, innerHeight]');
        if (Math.abs(w - width) <= 1 && Math.abs(h - height) <= 1) return;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      throw new Error(`Window did not resize to ${width} x ${height}`);
    };
    await win.loadFile(path.join(__dirname, 'index.html'));
    await run(checkSharedDropdowns);
    await resize(1024, 580);
    await run(checkCompactDropdown);
    await run(checkGroup);
    await run(checkSystem);
    await resize(1280, 800);
    await run(checkAuthentication);
    await resize(760, 570);
    await run(checkProxy);
    await run(checkDynamicFields);
    await resize(1280, 800);
    await run(checkTerminalFonts);
    await run(checkTerminalZoom);
    await run(checkSettings);
    await run(checkWorkspace);
    if (errors.length) throw new Error(errors.join('\n'));
    app.exit(0);
  }).catch(error => {
    process.stderr.write(error.stack + '\n');
    app.exit(1);
  });
}

async function checkSharedDropdowns() {
  window.check = (condition, message) => { if (!condition) throw new Error(message); };
  window.frame = () => new Promise(resolve => setTimeout(resolve, 80));
  window.trigger = select => select.parentElement.querySelector('.dropdown-trigger');
  window.popup = () => document.querySelector('.dropdown-menu:popover-open');
  window.press = (key, target = document.activeElement) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  window.checkSpacing = (select) => {
    const button = trigger(select);
    const box = button.getBoundingClientRect();
    const arrow = button.querySelector('.dropdown-chevron').getBoundingClientRect();
    const label = button.querySelector('.dropdown-label').getBoundingClientRect();
    check(arrow.width >= 14 && box.right - arrow.right >= 12, select.id + ' reserves chevron space');
    check(Math.abs(box.top + box.height / 2 - arrow.top - arrow.height / 2) < 1, select.id + ' centers the chevron');
    check(label.right + 4 <= arrow.left, select.id + ' keeps the label clear of the chevron');
  };
  window.checkModalMenu = () => {
    const bounds = els.projectModal.querySelector('.modal-body').getBoundingClientRect();
    const rect = popup().getBoundingClientRect();
    check(rect.height > 45 && rect.top >= bounds.top && rect.bottom <= bounds.bottom, 'Menu fits in dialog body');
    check(rect.left >= 8 && rect.right <= innerWidth - 8, `Menu fits in window (${rect.left}–${rect.right} of ${innerWidth})`);
  };
  await frame();
  for (const select of document.querySelectorAll('select:not([multiple])')) {
    const button = trigger(select);
    check(select.parentElement.matches('.app-dropdown') && button && select.tabIndex === -1, select.id + ' uses one dropdown');
    check(document.getElementById(button.id) === button, select.id + ' has a unique trigger');
    check(button.getAttribute('aria-label') && document.getElementById(button.getAttribute('aria-controls'))?.role === 'listbox', select.id + ' has a named trigger and listbox');
  }
  check(els.topWorkspaceButton.disabled, 'Offline workspace is read-only');
  state.projects = Array.from({ length: 8 }, (_, i) => normalizeProject({ id: 'id' + i, name: 'Server ' + i, group: 'Group ' + i }));
  showView('servers');
  renderProjects();
  exportProjects();
  const scope = document.getElementById('exportScope');
  await frame();
  checkSpacing(scope);
  press('ArrowDown', trigger(scope));
  press('ArrowDown');
  press('Enter');
  check(scope.value === 'selected' && els.exportPickerSearch.offsetWidth, 'Selecting a subset shows the export list');
  trigger(scope).click();
  press('Escape');
  check(!popup() && els.exportPickerModal.offsetHeight && document.activeElement === trigger(scope), 'Escape only dismisses the list');
}

async function checkCompactDropdown() {
  await frame();
  const button = trigger(document.getElementById('exportScope'));
  button.click();
  await frame();
  const rect = popup().getBoundingClientRect();
  check(rect.top >= 8 && rect.bottom <= innerHeight - 8, 'Export scope stays in view in compact windows');
  document.body.click();
  check(!popup(), 'Outside click dismisses the dropdown');
  closeExportPicker();
}

async function checkGroup() {
  document.body.click();
  check(!popup(), 'Outside click dismisses the dropdown');
  openCreateModal();
  await frame();
  checkSpacing(els.modalProjectGroup);
  checkSpacing(els.modalServerType);
  trigger(els.modalProjectGroup).click();
  checkModalMenu();
  const list = popup().querySelector('[role="listbox"]');
  check(list.clientHeight <= 102 && list.scrollHeight > list.clientHeight, 'Group list scrolls separately');
  press('End');
  check(document.activeElement.matches('.dropdown-action'), 'Create group is keyboard reachable');
  press('Enter');
  check(els.serverGroupModal.offsetHeight && state.serverGroupModal.selectOnSave, 'Group creation opens in the current server');
  closeServerGroupModal();
  await frame();
  trigger(els.modalProjectGroup).click();
}

async function checkSystem() {
  press('ArrowDown');
  press('Enter');
  check(readModalProject().group === 'Group 0', 'Group selection is saved in the draft');
  const button = trigger(els.modalServerType);
  button.click();
  checkModalMenu();
  check(popup().offsetHeight <= 184, 'System menu stays compact');
  press('End');
  press('ArrowUp');
  press(' ');
  await frame();
  check(isRdpModal() && button.querySelector('use').getAttribute('href') === '#icon-os-windows', 'Windows selection updates the icon and connection mode');
  button.click();
  press('Home');
  press('Enter');
  await frame();
  check(!isRdpModal() && document.activeElement === button, 'Keyboard selection restores focus');
  button.click();
}

async function checkAuthentication() {
  press('Escape');
  applyTheme('deployerx-dark', { persist: false, announce: false });
  setProjectModalStep(1, { focus: false });
  await frame();
  checkSpacing(els.modalAuthType);
  trigger(els.modalAuthType).click();
  checkModalMenu();
  press('End');
  press('Enter');
  check(els.modalAuthType.value === 'key' && els.modalKeyFields.offsetHeight, 'Private key fields appear');
}

async function checkProxy() {
  setProjectModalStep(2);
  await frame();
  checkSpacing(els.modalProxyMode);
  trigger(els.modalProxyMode).click();
  checkModalMenu();
  press('ArrowDown');
  press('Enter');
  const name = 'Engineering VPN '.repeat(10).trim();
  state.windowsVpnProfiles = [{ name }];
  renderWindowsVpnOptions(name);
  await frame();
  checkSpacing(els.modalProxyVpnProfile);
  const label = trigger(els.modalProxyVpnProfile).querySelector('.dropdown-label');
  check(label.scrollWidth > label.clientWidth && label.parentElement.title === name, 'Long labels truncate with full text available');
  trigger(els.modalProxyVpnProfile).click();
  await frame();
  checkModalMenu();
}

async function checkDynamicFields() {
  press('Escape');
  els.projectModalCancelButton.click();
  const form = document.createElement('form');
  form.innerHTML = '<label><span>Role</span><select data-project-dropdown-search="true"><option>Member</option><option disabled>Admin</option><option>Viewer</option></select></label>';
  document.body.prepend(form);
  const select = form.querySelector('select');
  select.hidden = true;
  await frame();
  check(!trigger(select).offsetWidth, 'Hidden selects take no space');
  select.hidden = false;
  await frame();
  checkSpacing(select);
  const button = trigger(select);
  select.setCustomValidity('Choose a role');
  check(!select.reportValidity() && button.getAttribute('aria-invalid') === 'true' && document.activeElement === button, 'Validation focuses the visible control');
  select.addEventListener('change', () => select.setCustomValidity(''));
  button.click();
  const search = popup().querySelector('input');
  search.value = '[';
  search.dispatchEvent(new Event('input'));
  check(search.getAttribute('aria-invalid') === 'true', 'Invalid searches are identified');
  search.value = 'Admin|View';
  search.dispatchEvent(new Event('input'));
  press('Enter');
  await Promise.resolve();
  check(!button.hasAttribute('aria-invalid'), 'A valid choice clears the error');
  check(select.value === 'Viewer', 'Search skips disabled and hidden choices');
  form.reset();
  await frame();
  check(button.title === 'Member', 'Form reset restores the default selection');
  button.click();
  press('Tab');
  check(!popup() && button.getAttribute('aria-expanded') === 'false', 'Tab dismisses the dropdown');
  select.disabled = true;
  await frame();
  check(button.disabled, 'Programmatic disabling is reflected');
  form.remove();
}

async function checkTerminalFonts() {
  const font = document.getElementById('terminalFontFamily');
  const size = document.getElementById('terminalFontSize');
  const original = window.queryLocalFonts;
  let requestedFonts = false;
  window.queryLocalFonts = async () => {
    requestedFonts = true;
    throw new DOMException('Denied', 'NotAllowedError');
  };
  state.activeProject = normalizeProject({ id: 'font-test', name: 'Example', serverType: 'ubuntu', ssh: { host: 'example.test' } });
  showView('project');
  setProjectTab('ssh');
  const fontButton = document.getElementById('terminalFontButton');
  const menu = document.getElementById('terminalFontMenu');
  check(fontButton.hidden, 'Appearance stays hidden until the terminal is connected');
  const session = getTerminalSession(state.activeProject.id, true);
  state.activeTerminalSessionId = 'font-session';
  updateTerminalStatus('Connected', true);
  fontButton.click();
  await frame();
  check(!fontButton.textContent.trim() && fontButton.querySelector('use').getAttribute('href') === '#icon-palette',
    'The terminal toolbar shows only the palette icon');
  check(menu.matches(':popover-open') && document.activeElement === trigger(font), 'Focus the font selector on open');
  check(!requestedFonts, 'Opening the palette does not request installed fonts');
  check(!menu.querySelector('input[type="radio"]') && !menu.innerText.includes('App theme'), 'Theme selection stays in the title bar');
  for (const mode of ['dark', 'light']) {
    const id = 'deployerx-' + mode;
    applyTheme(id, { persist: false, announce: false });
    check(getComputedStyle(menu).color === getComputedStyle(menu.querySelector('label')).color, 'Use the current text color in ' + mode);
    const box = menu.getBoundingClientRect();
    check(box.width > 0 && box.width <= 260 && box.height <= 165 && menu.scrollWidth === menu.clientWidth, 'Compact font dropdown in ' + mode);
    check(box.top > fontButton.getBoundingClientRect().bottom && box.right <= innerWidth && box.bottom <= innerHeight,
      'Font dropdown fits below the palette in ' + mode);
  }
  checkSpacing(font);
  checkSpacing(size);
  const sizeBox = trigger(size).getBoundingClientRect();
  for (const button of menu.querySelectorAll('.terminal-size-row button.tool-button')) {
    const box = button.getBoundingClientRect();
    check(box.top === sizeBox.top && box.bottom === sizeBox.bottom, 'Size controls align');
  }
  trigger(font).click();
  await frame();
  check(requestedFonts && font.selectedOptions.length && size.value === '13', 'Font access denial keeps usable defaults');
  press('Escape', popup().querySelector('input'));

  const installed = [...font.options].filter(option => option.value).map(option => ({ family: option.value }));
  const family = 'Sample Mono';
  window.queryLocalFonts = async () => [...installed, { family, style: 'Regular' }, { family, style: 'Bold' }];
  trigger(font).click();
  await frame();
  window.queryLocalFonts = original;
  const search = popup().querySelector('input');
  search.value = 'sample mono';
  search.dispatchEvent(new Event('input'));
  check(popup().querySelectorAll('[role="option"]:not([hidden])').length === 1, 'Font search lists one option per family');
  press('Enter', search);
  trigger(size).click();
  check(popup().offsetWidth === trigger(size).offsetWidth, 'Font sizes align with their trigger');
  popup().querySelector('[title="16 px"]').click();
  applyTheme('deployerx-dark', { persist: false, announce: false });
  check(font.value === family && trigger(size).title === '16 px', 'Both font triggers show the selection');
  check(!fontButton.textContent.trim(), 'The font stays inside the dropdown after changing themes');
  check(terminal.options.fontFamily.includes(family) && terminal.options.fontSize === 16, 'The terminal matches the font picker');
  fontButton.click();
  check(!menu.matches(':popover-open'), 'Clicking the palette again closes the dropdown');
  fontButton.click();
  trigger(size).click();
  check(popup(), 'Font sizes open inside the palette');
  session.connected = false;
  renderTerminalTabs();
  check(!popup() && !menu.matches(':popover-open') && fontButton.hidden, 'Disconnect dismisses the palette and nested choices');
  session.connected = true;
  renderTerminalTabs();
}

async function checkTerminalZoom() {
  const wheel = (target, deltaY, ctrlKey = true) =>
    target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey, deltaY }));
  const size = document.getElementById('terminalFontSize');
  check(wheel(size, -120) && terminal.options.fontSize === 16, 'Ctrl+wheel outside the terminal is untouched');
  state.activeProject = normalizeProject({ id: 'font-test', name: 'Example', serverType: 'ubuntu' });
  showView('project');
  setProjectTab('ssh');
  const painted = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await painted();
  const screen = els.terminal.querySelector('.xterm-screen');
  check(screen.offsetWidth && screen.offsetHeight, 'The terminal grid is visible');
  const { cols, rows } = terminal;
  wheel(screen, 120, false);
  check(terminal.options.fontSize === 16, 'Ordinary scroll does not zoom');
  check(!wheel(screen, -120) && size.value === '17' && document.getElementById('terminalFontValue').textContent === '17 px', 'Ctrl+wheel up zooms instead of scrolling the page');
  await painted();
  check(terminal.cols < cols || terminal.rows < rows,
    `Zoom refits the terminal grid (${cols}×${rows} to ${terminal.cols}×${terminal.rows})`);
  check(!wheel(screen, 120) && terminal.options.fontSize === 16, 'Ctrl+wheel down shrinks terminal text');
  for (const [delta, limit] of [[-120, '32'], [120, '8']]) {
    for (let i = 0; i < 26; i++) wheel(screen, delta);
    check(size.value === limit && trigger(size).title === limit + ' px', 'Zoom respects the size menu limits');
  }
  const saved = JSON.parse(localStorage.getItem('deployerx.terminal-font.v1'));
  check(saved.size === 8 && saved.family === 'Sample Mono', 'Zoom saves the new size with the selected family');
}

async function checkSettings() {
  state.setup.mode = 'cloud';
  state.auth.session = { uid: 'owner', email: 'owner@example.test' };
  state.teams.teams = [{ id: 'one', name: 'Design', role: 'owner' }, { id: 'two', name: 'Support' }];
  state.teams.activeTeamId = 'one';
  state.teams.activeTeam = state.teams.teams[0];
  state.teams.members = [
    { uid: 'owner', email: 'owner@example.test', role: 'owner' },
    { uid: 'user', email: 'user@example.test', role: 'member' }
  ];
  renderTeamView();
  showView('team');
  setSettingsTab('workspace');
  await frame();
  checkSpacing(els.teamSelect);
  trigger(els.teamSelect).click();
  press('End');
  press('Enter');
  check(els.teamSelect.value === 'two' && !els.switchTeamButton.disabled && state.teams.activeTeamId === 'one', 'Settings keeps switching workspaces explicit');
  setSettingsTab('members');
  const filter = els.workspaceRoleFilter;
  const filterRole = name => {
    trigger(filter).click();
    check(popup().offsetWidth === trigger(filter).offsetWidth, 'All roles menu aligns with its trigger');
    popup().querySelector('[title="' + name + '"]').click();
  };
  checkSpacing(filter);
  filterRole('Admin');
  check(els.workspaceRoleEmpty.offsetHeight && !els.teamMembersList.offsetHeight, 'Empty role filter shows an explanation');
  filterRole('Member');
  check(els.workspaceUserCount.textContent === '1 of 2 members', 'Filter announces the number of matches');
  check(!els.workspaceRoleEmpty.offsetHeight && !els.teamMembersList.querySelector('[data-workspace-role="owner"]').offsetHeight,
    'Only the selected role is shown');
  openAddWorkspaceUserModal();
  await frame();
  setAddWorkspaceUserStep(3);
  checkSpacing(els.addWorkspaceUserRole);
  trigger(els.addWorkspaceUserRole).click();
  press('End');
  press('Enter');
  check(els.addWorkspaceUserRole.value === 'admin', 'Add user accepts a permitted role');
  closeAddWorkspaceUserModal();
  const edit = els.teamMembersList.querySelector('[data-edit-member]');
  edit.click();
  await frame();
  const role = els.teamMembersList.querySelector('[data-member-role]');
  checkSpacing(role);
  trigger(role).click();
  check(popup().offsetWidth === trigger(role).offsetWidth, 'Role options align with their trigger');
  press('End');
  press('Enter');
  check(role.value === 'admin', 'Dynamic member editor accepts a permitted role');
  filterRole('Owner');
  check(!edit.offsetHeight && !trigger(role).offsetHeight, 'Filtering hides the member and the open editor together');
  filterRole('All roles');
  check(trigger(role).offsetHeight && role.value === 'admin', 'Restoring the member preserves draft edits');
  edit.click();
  edit.click();
  await frame();
  check(trigger(role).title === 'Member', 'Cancelling the editor restores the member role');
  trigger(role).click();
}

async function checkWorkspace() {
  press('Escape');
  els.topProfileButton.click();
  document.getElementById('accountSwitchWorkspace').click();
  check(state.settingsTab === 'workspace' && trigger(els.teamSelect).getAttribute('aria-expanded') === 'true', 'Profile opens the visible workspace selector in Settings');
  press('Escape');
  showView('servers');
  els.topWorkspaceButton.click();
  check(els.topWorkspaceButton.title === 'Design Workspace' && document.activeElement.textContent.trim() === 'Design', 'Active workspace is selected');
  press('Escape');
  showWorkspaceSetupPanel();
  await frame();
  checkSpacing(els.workspaceSetupSelect);
  els.workspaceSetupButton.click();
  check(popup().querySelectorAll('[role="option"]').length === 3, 'Setup omits the disabled placeholder');
  press('End');
  press('Enter');
  check(els.workspaceCreatePanel.offsetHeight, 'Create workspace opens the form');
}
