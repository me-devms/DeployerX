// Search the current workspace in memory. Only explicit display fields go to the worker.
const workspaceSearch = (() => {
  const root = document.getElementById('workspaceSearch');
  const toggle = document.getElementById('workspaceSearchToggle');
  const field = root.querySelector('.app-search');
  const input = document.getElementById('workspaceSearchInput');
  const regex = document.getElementById('workspaceSearchRegex');
  const panel = document.getElementById('workspaceSearchPanel');
  const status = document.getElementById('workspaceSearchStatus');
  const list = document.getElementById('workspaceSearchResults');
  const isOpen = () => root.classList.contains('open');
  let timer, worker, previousFocus;
  let results = [];
  let selected = -1;
  let enterPending = false;

  function locateHost(group, id) {
    showView('servers');
    if (state.currentView !== 'servers') return;
    const query = document.getElementById('hostQuery');
    if (query.value) {
      query.value = '';
      query.dispatchEvent(new Event('input'));
    }
    const selector = id == null ? '[data-host-group="' + CSS.escape(group) + '"]'
      : '[data-host-id="' + CSS.escape(String(id)) + '"]';
    if (id == null || !els.projectGrid.querySelector(selector)) selectHostScope('group', group);
    const target = els.projectGrid.querySelector(selector);
    if (!target) return;
    target.closest('.hostGroup')?.querySelector('.groupHeading button[aria-expanded="false"]')?.click();
    if (id != null) target.tabIndex = -1;
    target.scrollIntoView({ block: 'center' });
    target.focus({ preventScroll: true });
  }

  function goToSettings(tab) {
    setSettingsTab(tab);
    showView('team');
    const active = els.settingsNavItems.find(item => item.dataset.settingsTab === tab);
    if (active?.offsetWidth) active.focus();
  }

  function filterByName(input, name) {
    input.value = name;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  }

  function collect() {
    const items = [];
    function add(title, detail, glyph, open, extra = [], lines) {
      const fields = [detail, ...extra].filter(Boolean).map(String);
      items.push({ record: { title: String(title), fields, lines }, glyph, detail, open });
    }
    const groups = new Set();
    if (activeWorkspaceCanModule('hosts')) {
      add('Hosts', 'Workspace', 'server', () => showView('servers'), ['servers']);
      if (state.projects.some(host => !isRdpProject(host) && activeWorkspaceCanUseServer('server.files.read', host.id))) {
        add('SFTP', 'File browser', 'folder', openFileLibrary, ['files', 'transfer']);
      }
      if (activeWorkspaceCanCreateServer()) add('New host', 'Hosts', 'plus', openCreateModal, ['add server']);
      for (const host of state.projects) {
        const id = host.id;
        if (!activeWorkspaceCanUseServer('server.view', id)) continue;
        const name = host.name || 'Untitled host';
        const group = serverGroupName(host);
        if (!groups.has(group)) {
          groups.add(group);
          add(group, 'Host group', 'folder', () => locateHost(group));
        }
        const fields = [serverHost(host), group, serverTypeLabel(host.serverType), host.pinned && 'favorites',
          serverPrimaryConnectionActive(host) ? 'connected' : 'offline'];
        for (const key of ['ssh', 'ftp', 'rdp', 'vnc']) {
          const connection = host[key];
          if (!connection?.host) continue;
          fields.push(key, connection.protocol, connection.host, connection.port, connection.username);
          for (const user of connection.users || []) fields.push(user.username);
        }
        if (activeWorkspaceCanUseServer('server.command.execute', id)) fields.push(...(host.commands || []));
        add(name, [serverHost(host), group].filter(Boolean).join(' · '), 'server', () => locateHost(group, id), fields);

        const canRead = activeWorkspaceCanUseServer('server.files.read', id);
        if (activeWorkspaceCanModule('ssh') && activeWorkspaceCanUseServer('server.terminal.open', id)) {
          for (const session of getTerminalTabs(id) || []) {
            if (!session.connected) continue;
            const title = terminalTabDisplayLabel(session, host);
            const openTab = async () => {
              if (!getTerminalTabs(id)?.includes(session)) return false;
              await openHostShell(host, session);
              return state.currentView === 'project' && getTerminalSession() === session;
            };
            const buffer = terminalPanes.get(session)?.terminal.buffer.active;
            const lines = buffer && Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i).translateToString(true));
            add(title, 'Terminal · ' + name, 'terminal', async row => {
              if (!await openTab() || row == null) return;
              const term = terminalPanes.get(session)?.terminal;
              if (!term) return;
              term.scrollToLine(Math.max(0, row - Math.floor(term.rows / 2)));
              term.selectLines(row, row);
            }, [session.sshUsername, session.currentDirectory, name], lines);
            if (!canRead || session.directoryPath !== (session.currentDirectory || session.homeDirectory)) continue;
            for (const entry of session.directoryEntries || []) {
              add(entry.name, name + ' · ' + session.directoryPath, entry.type === 'directory' ? 'folder' : 'file', async () => {
                if (!await openTab()) return;
                if (els.sshWorkspace.classList.contains('directory-rail-collapsed')) els.directoryRailToggle.click();
                document.getElementById('showFiles').click();
                filterByName(document.getElementById('directorySearch'), entry.name);
              }, [entry.path]);
            }
          }
        }
        for (const files of getFtpSessions(id)) {
          if (!canRead || !files.connected) continue;
          for (const entry of files.entries || []) {
            add(entry.name, files.protocol + ' · ' + name, entry.type === 'directory' ? 'folder' : 'file', async () => {
              await openFileHost(host, false, files);
              if (getFtpSession() === files) filterByName(els.ftpRemoteFilter, entry.name);
            }, [entry.path]);
          }
        }
      }
    }
    if (state.currentView === 'sftp' || (state.currentView === 'project' && state.activeProjectTab === 'ftp')) {
      for (const entry of state.ftpLocalEntries) {
        add(entry.name, 'Local · ' + state.ftpLocalCurrentPath, entry.type === 'directory' ? 'folder' : 'file',
          () => filterByName(els.ftpLocalFilter, entry.name), [entry.path]);
      }
    }
    add('My profile', 'Account', 'user', () => showView('profile'));
    for (const tab of els.settingsNavItems) {
      if (tab.hidden || tab.classList.contains('hidden')) continue;
      const key = tab.dataset.settingsTab;
      const section = els.settingsPanels.find(item => item.dataset.settingsPanel === key);
      const labels = Array.from(section.querySelectorAll('h2, h3, .notification-preference strong, .backup-operation-copy strong, .backup-operation-row button'))
        .filter(label => !label.closest('.settings-panel [hidden], .settings-panel .hidden')).map(label => label.textContent.trim());
      add(tab.textContent.trim(), 'Settings', 'settings', () => goToSettings(key), labels);
    }
    for (const member of state.teams.members) {
      const name = member.displayName || member.email;
      if (!name) continue;
      add(name, 'Users & permissions', 'user', () => {
        goToSettings('members');
        els.workspaceRoleFilter.value = '';
        filterByName(document.getElementById('workspaceMemberSearch'), member.email || name);
      }, [member.email, member.role]);
    }
    for (const item of notificationItems()) {
      add(item.summary || item.title, 'Notification', 'bell', () => {
        els.topNotificationsMenu.showPopover();
        const target = els.notificationList.querySelector('[data-notification-id="' + CSS.escape(item.id) + '"] .notification-open');
        target?.focus();
      }, [item.title, item.detail]);
    }
    return items;
  }

  function select(index) {
    if (!results.length) return;
    list.children[selected]?.setAttribute('aria-selected', 'false');
    selected = (index + results.length) % results.length;
    const option = list.children[selected];
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  }

  async function choose(index) {
    const match = results[index];
    if (!match) return;
    close();
    try {
      await match.open(match.row);
    } catch (error) {
      showAlert(error.message || 'Could not open this result.');
    }
  }

  function display(items, response) {
    if (response.error) {
      input.setAttribute('aria-invalid', 'true');
      status.textContent = response.error;
      return;
    }
    results = response.results.slice(0, 100).map(({ index, row }) => ({ ...items[index], row }));
    const count = results.length;
    status.textContent = count ? count + (count === 1 ? ' result' : ' results') : 'No results in this workspace';
    if (response.results.length > count) status.textContent = 'First ' + count + ' of ' + response.results.length + ' results';
    const fragment = document.createDocumentFragment();
    results.forEach(({ record, glyph, detail, row }, i) => {
      const option = document.createElement('div');
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.id = 'workspaceMatch-' + i;
      option.dataset.index = i;
      option.innerHTML = icon(glyph) + '<span><strong></strong><small></small></span>';
      option.querySelector('strong').textContent = record.title;
      option.querySelector('small').textContent = detail + (row == null ? '' : ' · Line ' + (row + 1));
      fragment.append(option);
    });
    list.replaceChildren(fragment);
    list.scrollTop = 0;
    select(0);
    if (enterPending) choose(0);
  }

  function cancel() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    enterPending = false;
    results = [];
    selected = -1;
    input.removeAttribute('aria-activedescendant');
    input.removeAttribute('aria-invalid');
    list.replaceChildren();
  }

  function search() {
    cancel();
    const query = input.value.trim();
    panel.hidden = !query;
    input.setAttribute('aria-expanded', String(Boolean(query)));
    if (!query) return;
    status.textContent = 'Searching…';
    timer = setTimeout(() => {
      const items = collect();
      const task = worker = new Worker('./workspace-search-worker.js');
      const finish = response => {
        if (task !== worker) return;
        clearTimeout(timer);
        task.terminate();
        worker = null;
        display(items, response);
      };
      task.onmessage = event => finish(event.data);
      task.onerror = () => finish({ error: 'Search unavailable. Try again.' });
      task.postMessage({ query, regex: regex.getAttribute('aria-pressed') === 'true', records: items.map(item => item.record) });
      timer = setTimeout(() => finish({ error: 'Search took too long. Try a simpler pattern.' }), 1200);
    }, 75);
  }

  function close(restore = false) {
    if (!isOpen()) return;
    cancel();
    input.value = '';
    panel.hidden = true;
    field.inert = true;
    root.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-expanded', 'false');
    regex.setAttribute('aria-pressed', 'false');
    if (restore) (previousFocus?.isConnected ? previousFocus : toggle).focus({ preventScroll: true });
    previousFocus = null;
  }

  function open() {
    if (!isOpen()) {
      previousFocus = document.activeElement;
      closeTopProfileMenu();
      closeTopNotificationsMenu();
      dropdowns.close();
      field.inert = false;
      root.classList.add('open');
      toggle.setAttribute('aria-expanded', 'true');
    }
    input.select();
  }

  function initialize() {
    toggle.addEventListener('click', () => isOpen() ? close(true) : open());
    document.getElementById('workspaceSearchClose').addEventListener('click', () => close(true));
    input.addEventListener('input', search);
    regex.addEventListener('click', () => {
      regex.setAttribute('aria-pressed', String(regex.getAttribute('aria-pressed') !== 'true'));
      input.focus();
      search();
    });
    list.addEventListener('mousedown', event => event.preventDefault());
    list.addEventListener('click', event => {
      const option = event.target.closest('[role="option"]');
      if (option) choose(Number(option.dataset.index));
    });
    root.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Escape') close(true);
      else if (event.target !== input) return;
      else if (event.key === 'ArrowDown') select(selected + 1);
      else if (event.key === 'ArrowUp') select(selected - 1);
      else if (event.key === 'Enter') {
        if (results.length) choose(selected);
        else enterPending = true;
      } else return;
      event.preventDefault();
      event.stopPropagation();
    });
    document.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
          isEditableShortcutTarget(event.target) || isWorkspaceOverlayOpen() || !toggle.offsetWidth ||
          els.vncCanvas.contains(event.target)) return;
      const primary = event.ctrlKey || event.metaKey;
      if (primary ? event.key.toLowerCase() !== 'k' : event.key !== '/') return;
      event.preventDefault();
      open();
    });
    document.addEventListener('pointerdown', event => {
      if (!root.contains(event.target)) close();
    }, true);
    document.addEventListener('focusin', event => {
      if (!root.contains(event.target)) close();
    });
  }

  return { initialize, close, isOpen };
})();
