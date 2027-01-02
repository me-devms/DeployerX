function fileKind(entry) {
  if (entry.type === 'directory') return 'Folder';
  const extension = entry.name.includes('.') ? entry.name.split('.').pop().toLowerCase() : '';
  return (
    { __proto__: null, md: 'Markdown', ts: 'TypeScript', js: 'JavaScript', gz: 'Archive', zip: 'Archive', yml: 'YAML' }[
      extension
    ] ||
    extension.toUpperCase() ||
    'File'
  );
}

function fileGlyph(entry) {
  const type = fileKind(entry);
  const glyph =
    { __proto__: null, Folder: 'folder', JSON: 'json', Markdown: 'md', Archive: 'archive' }[type] ||
    (['JavaScript', 'TypeScript', 'HTML', 'CSS', 'YAML', 'SH'].includes(type) ? 'code' : 'file');
  return `<span class="file-glyph glyph-${glyph}">${icon(glyph)}</span>`;
}

function updateFileSortLabel(button, descending) {
  button.innerHTML = 'Name ' + icon(descending ? 'down' : 'up');
  button.setAttribute('aria-label', 'Sort by name, ' + (descending ? 'descending' : 'ascending'));
}

function fileSummary(entries) {
  const folders = entries.filter((entry) => entry.type === 'directory').length;
  const files = entries.length - folders;
  return `${folders} folder${folders === 1 ? '' : 's'} · ${files} file${files === 1 ? '' : 's'}`;
}

const fileWorkspace = {
  lastHost: '',
  scope: '',
  favorites: false,
  collapsed: new Set(),
  searchCollapsed: new Set(),
  localRequest: 0,
  descending: { Local: false, Remote: false },
  transfers: [],
  filter: 'all'
};
const fileControl = (id) => document.getElementById(id);
const transferLabels = {
  all: { label: 'All', empty: 'No transfers yet' },
  active: { label: 'In progress', empty: 'No transfers in progress' },
  completed: { label: 'Completed', empty: 'No completed transfers' },
  failed: { label: 'Failed', empty: 'No failed transfers' },
  canceled: { label: 'Canceled', empty: 'No canceled transfers' }
};

const fileTimeFormat = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hour12: false });
const fileDayFormat = new Intl.DateTimeFormat([], { month: 'short', day: 'numeric' });

function fileDate(value, today = new Date().toDateString()) {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return '—';
  return (date.toDateString() === today ? fileTimeFormat : fileDayFormat).format(date);
}

function sortedFileEntries(entries, filter, pane) {
  return [...filteredEntries(entries, filter)].sort(
    (a, b) =>
      Number(b.type === 'directory') - Number(a.type === 'directory') ||
      (fileWorkspace.descending[pane] ? -1 : 1) * a.name.localeCompare(b.name, undefined, { numeric: true })
  );
}

function resetFileWorkspace() {
  fileWorkspace.lastHost = fileWorkspace.scope = fileControl('fileHostQuery').value = '';
  fileWorkspace.favorites = false;
  fileWorkspace.collapsed.clear();
  fileWorkspace.searchCollapsed.clear();
  fileWorkspace.transfers = [];
  fileWorkspace.localRequest++;
  fileControl('transferHistory').close();
  fileControl('fileNameDialog').close('cancel');
  fileControl('historyRows').replaceChildren();
  fileControl('fileHostResults').replaceChildren();
  renderTransferHistory();
}

function initializeFileWorkspace() {
  const on = (id, action) =>
    fileControl(id).addEventListener('click', async (event) => {
      try {
        await action(event);
      } catch (error) {
        showAlert(error.message);
      }
    });
  for (const input of [els.sshDirectoryPath, els.ftpLocalPathInput, els.ftpPathInput]) {
    input.addEventListener('blur', () => updateFilePath(input, input.dataset.path || '', true));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') input.blur();
      if (event.key === 'Enter') queueMicrotask(() => input.blur());
    });
  }
  on('connectSftpOption', () => openTerminalFiles(getTerminalSession(), 'SFTP'));
  on('connectFtpOption', () => openTerminalFiles(getTerminalSession(), 'FTP'));
  on('terminalFilesButton', (event) => {
    const terminal = getTerminalSession();
    if (!state.activeProject || !activeWorkspaceCanUseServer('server.files.read', state.activeProject.id)) return;
    openToolMenu(event, ['SFTP', 'FTP'].map(protocol => {
      const session = terminalFileSession(terminal, protocol);
      return {
        label: session?.connected ? 'Resume ' + protocol : protocol,
        icon: protocol === 'SFTP' ? 'lock' : 'folder',
        action: () => openTerminalFiles(terminal, protocol)
      };
    }));
  });
  on('openDirectorySftp', () => openTerminalFiles(getTerminalSession(), 'SFTP', getTerminalSession()?.currentDirectory));
  on('RemoteEndpoint', () => showFileHostPicker(true));
  on('LocalEndpoint', () => chooseLocalFtpPath());
  on('cancelHostChoice', () => showFileHostPicker(false));
  on('ftpUploadButton', () => uploadFtpFile());
  on('ftpDownloadButton', () => downloadFtpFile());
  on('ftpLocalParent', () => openLocalFtpPath(state.ftpLocalParentPath, { pushHistory: true }));
  on('ftpRemoteParent', () => openFtpPath(state.ftpParentPath, { pushHistory: true }));
  on('ftpLocalRefresh', () => refreshLocalFtpList());
  on('ftpRemoteRefresh', () => refreshFtpList());
  for (const pane of ['Local', 'Remote']) {
    on('ftp' + pane + 'Options', (event) => {
      const entry = pane === 'Local' ? selectedFtpLocalEntry() : selectedFtpEntry();
      openToolMenu(event, getFtpContextItems(pane.toLowerCase(), entry));
    });
    const sort = document.querySelector('[data-sort-files="' + pane + '"]');
    sort.onclick = () => {
      fileWorkspace.descending[pane] = !fileWorkspace.descending[pane];
      updateFileSortLabel(sort, fileWorkspace.descending[pane]);
      renderFtpBrowser();
    };
  }
  bindHostSearch('fileHostPicker', 'fileHostQuery', 'fileHostResults', '[data-file-host]', fileWorkspace, renderFileHosts);
  on('fileHostScope', (event) => {
    const pick = (label, glyph, scope = '', favorites = false) => ({
      label,
      icon: glyph,
      checked: fileWorkspace.scope === scope && fileWorkspace.favorites === favorites,
      action() {
        Object.assign(fileWorkspace, { scope, favorites });
        fileWorkspace.collapsed.clear();
        fileWorkspace.searchCollapsed.clear();
        renderFileHosts();
      }
    });
    openToolMenu(event, [
      pick('All hosts', 'server'),
      pick('Favorites', 'star', '', true),
      ...groupProjects(availableFileHosts()).map((group) => pick(group.name, 'folder', group.name))
    ]);
  });
  on('fileHostResults', (event) => {
    const id = event.target.closest('[data-file-host]')?.dataset.fileHost;
    if (id) return openFileHost(availableFileHosts().find((project) => String(project.id) === id));
  });
  for (const id of ['transferHistoryButton', 'showTransfers'])
    on(id, () => {
      fileWorkspace.filter = 'all';
      fileControl('transferHistory').showModal();
      renderTransferHistory();
    });
  on('closeHistory', () => fileControl('transferHistory').close());
  fileControl('transferHistory').addEventListener('close', () => {
    fileControl('transferHistoryButton').setAttribute('aria-expanded', 'false');
  });
  for (const status of ['completed', 'canceled']) {
    on(status === 'completed' ? 'clearCompleted' : 'clearCanceled', () => {
      fileWorkspace.transfers = fileWorkspace.transfers.filter((job) => job.status !== status);
      renderTransferHistory();
    });
  }
  on('cancelAllTransfers', async () => {
    await Promise.all(
      fileWorkspace.transfers.filter((job) => job.status === 'active').map((job) => manageTransfer(job, 'cancel'))
    );
  });
  on('retryAllTransfers', async () => {
    for (const job of fileWorkspace.transfers.filter((job) => job.status === 'failed')) {
      if (fileWorkspace.transfers.includes(job)) await manageTransfer(job, 'retry');
    }
  });
  on('historyFilters', (event) => {
    const filter = event.target.closest('[data-filter]')?.dataset.filter;
    if (filter) {
      fileWorkspace.filter = filter;
      renderTransferHistory();
    }
  });
  on('historyRows', handleTransferAction);
  window.deployerx?.onFileTransferProgress?.(({ transferId, bytes, total }) => {
    const job = fileWorkspace.transfers.find((item) => item.id === transferId);
    if (!job || job.status !== 'active') return;
    job.bytes = bytes;
    if (total) job.total = total;
    renderTransferHistory();
  });
}

async function openFileLibrary() {
  if (!activeWorkspaceCanModule('hosts')) return;
  if (state.currentView === 'project' && state.activeProject && !isRdpProject()) {
    if (state.activeProjectTab === 'ftp') return showFileHostPicker(false);
    if (activeWorkspaceCanUseServer('server.files.read', state.activeProject.id))
      return openTerminalFiles(getTerminalSession(), 'SFTP');
  }
  const last = availableFileHosts().find((project) => project.id === fileWorkspace.lastHost);
  if (last && getFtpSession(last.id)?.connected && activeWorkspaceCanUseServer('server.files.read', last.id))
    return openFileHost(last, false);
  if ((state.sshEditor.dirty || state.sshEditor.saving) && !await finishSshEditorChanges()) return;
  state.activeProject = null;
  state.activeProjectTab = 'ftp';
  applyTerminalSessionToState();
  applyFtpSessionToState();
  showView('sftp');
  if (state.currentView !== 'sftp') return;
  els.projectView.classList.remove('windows-project');
  els.rdpWorkspace.classList.add('hidden');
  els.sshWorkspace.classList.add('hidden');
  els.ftpWorkspace.classList.remove('hidden');
  showFileHostPicker(true);
  renderFtpBrowser();
  try {
    await refreshLocalFtpList('', { persist: false });
  } catch (error) {
    els.ftpLocalFileList.textContent = error.message;
    showToast('Choose a local folder to browse files.');
  }
}

function availableFileHosts() {
  return state.projects.filter((p) => !isRdpProject(p) && activeWorkspaceCanUseServer('server.view', p.id));
}

function terminalFileSession(terminal, protocol) {
  return getFtpSessions(terminal?.projectId).find(session =>
    session.terminalTabId === (terminal?.tabId || '') && session.protocol === protocol);
}

function fileTabElement(session, terminalLabel, active) {
  const tab = document.createElement('div');
  const label = escapeHtml(session.protocol);
  const title = escapeHtml([session.protocol, session.sshUsername, terminalLabel].filter(Boolean).join(' · '));
  tab.className = 'terminal-tab file-tab' + (active ? ' active' : '');
  tab.dataset.fileTabId = session.tabId;
  tab.innerHTML = `
    <button type="button" class="terminal-tab-select" role="tab" aria-controls="ftpWorkspace"
      aria-selected="${active}" tabindex="${active ? '0' : '-1'}" title="${title}" aria-label="${title}">
      <span class="terminal-tab-status" aria-hidden="true">${icon('folder')}</span>
      <span class="terminal-tab-label">${label}</span>
    </button>
    <button type="button" class="terminal-tab-close" aria-label="Close ${title}" title="Close ${label}">${icon('x')}</button>`;
  return tab;
}

function activateFileTab(session) {
  if (!session || session.projectId !== state.activeProject?.id || !hasFtpSession(session) ||
      !activeWorkspaceCanUseServer('server.files.read', session.projectId)) return;
  if (session.terminalTabId) activateTerminalTab(session.terminalTabId, { focus: false });
  selectFtpSession(session);
  setProjectTab('ftp');
}

async function closeFileTab(session) {
  if (!session || session.closing) return;
  const { projectId, sessionId, connectingId } = session;
  if (sessionId && fileWorkspace.transfers.some(job => job.status === 'active' && job.payload.sessionId === sessionId)) {
    const confirmed = await confirmDangerousAction('Close ' + session.protocol + '?',
      'Transfers using this connection will stop.', 'Close tab');
    if (!confirmed || !hasFtpSession(session) || session.sessionId !== sessionId) return;
  }
  session.closing = true;
  try {
    if (sessionId || connectingId) await window.deployerx.ftpDisconnect(sessionId || connectingId);
  } finally {
    session.closing = false;
  }
  if (!hasFtpSession(session)) return;
  const selected = session === getFtpSession(projectId);
  state.ftpSessions[projectId] = getFtpSessions(projectId).filter(item => item !== session);
  if (selected && getFtpSession(projectId)) getFtpSession(projectId).tabSelected = false;
  if (state.activeProject?.id === projectId) {
    if (selected) {
      fileWorkspace.localRequest++;
      applyFtpSessionToState(projectId);
    }
    const current = getTerminalSession(projectId);
    const shell = current?.sessionId || current?.mcpSessionId ? current
      : getConnectedTerminalSession(projectId) || getTerminalTabs(projectId)?.find(tab => tab.sessionId || tab.mcpSessionId);
    const remaining = getFtpSessions(projectId).find(file => file.protocol);
    if (state.currentView === 'project' && !shell && !remaining) {
      state.openServerIds.delete(projectId);
      renderTerminalTabs();
      showView('servers');
    } else if (state.currentView === 'project' && selected && state.activeProjectTab === 'ftp') {
      if (shell) {
        activateTerminalTab(shell.tabId, { focus: false });
        setProjectTab('ssh');
      } else activateFileTab(remaining);
    } else renderTerminalTabs();
  }
  renderProjects();
}

async function openTerminalFiles(terminal, protocol, path = '') {
  const project = state.activeProject;
  if (!project || terminal !== getTerminalSession() || state.currentView !== 'project' ||
      !activeWorkspaceCanModule('hosts') || !activeWorkspaceCanUseServer('server.files.read', project.id)) return;
  let session = terminalFileSession(terminal, protocol);
  if (protocol === 'FTP' && !session?.connected && !project.ftp?.users?.some(user => user.username && user.authType !== 'key')) {
    if (!activeWorkspaceCanUseServer('server.update', project.id) ||
        (state.setup.mode === 'local' && !activeWorkspaceCanUseServer('server.manage', project.id))) {
      return showAlert('Ask the host owner to configure FTP.');
    }
    openEditModal();
    setProjectModalStep(3);
    return;
  }
  if (!session) {
    const current = getFtpSession(project.id, true);
    session = current.protocol ? blankFtpSession(project.id) : current;
    session.terminalTabId = terminal?.tabId || '';
    session.protocol = protocol;
  }
  selectFtpSession(session);
  setProjectTab('ftp');
  if (!session.connected) await connectFtp();
  if (path && session.connected && session === getFtpSession()) await refreshFtpList(path, { pushHistory: true }, session);
}

async function openFileHost(project, connect = true, target = null) {
  if (
    !project ||
    !activeWorkspaceCanModule('hosts') ||
    !activeWorkspaceCanUseServer('server.files.read', project.id)
  )
    return;
  const keepLocal =
    state.currentView === 'sftp' || (state.currentView === 'project' && state.activeProjectTab === 'ftp');
  const localPath = keepLocal ? state.ftpLocalCurrentPath : '';
  if (target && (!hasFtpSession(target) || target.projectId !== project.id)) return;
  if (localPath && state.ftpLocalLoaded && state.activeProject?.id !== project.id && !getFtpSession(project.id)?.localLoaded) {
    Object.assign(getFtpSession(project.id, true), {
      localCurrentPath: localPath,
      localParentPath: state.ftpLocalParentPath,
      localEntries: [...state.ftpLocalEntries],
      localSelectedPath: state.ftpLocalSelectedPath,
      localFilter: state.ftpLocalFilter,
      localLoaded: true,
      localBackStack: [...state.ftpLocalBackStack],
      localForwardStack: [...state.ftpLocalForwardStack]
    });
  }
  await openProject(project.id);
  if (state.activeProject?.id !== project.id || state.currentView !== 'project') return;
  const session = target || getFtpSession();
  if (!hasFtpSession(session)) return;
  activateFileTab(session);
  if (localPath && !session.localLoaded && localPath !== session.localCurrentPath) await refreshLocalFtpList(localPath);
  if (session !== getFtpSession()) return;
  if (connect && !session.connected) await connectFtp();
}

function showFileHostPicker(show) {
  fileControl('fileHostPicker').hidden = !show;
  els.ftpWorkspace.querySelector('.ftp-remote-pane').hidden = show;
  if (!show) return;
  fileControl('cancelHostChoice').hidden = !state.activeProject;
  fileControl('fileHostQuery').value = '';
  renderFileHosts();
  fileControl('fileHostQuery').focus();
}

function renderFileHosts() {
  const projects = availableFileHosts();
  const query = fileControl('fileHostQuery').value.trim().toLowerCase();
  const { scope, favorites } = fileWorkspace;
  const shown = projects.filter(
    (project) =>
      (!favorites || project.pinned) &&
      (!scope || scope === serverGroupName(project)) &&
      matchesHostQuery(project, query)
  );
  const list = fileControl('fileHostResults');
  const groupButton = fileControl('fileHostScope');
  const filter = scope || (favorites ? 'Favorites' : 'All hosts');
  groupButton.innerHTML = icon('layers');
  groupButton.title = 'Host groups · ' + filter;
  groupButton.setAttribute('aria-label', groupButton.title);
  groupButton.classList.toggle('active', Boolean(scope || favorites));
  const active = document.activeElement?.dataset.fileHost;
  list.replaceChildren();
  for (const [index, group] of groupProjects(shown).entries()) {
    const items = group.items.map((project) => {
      const button = document.createElement('button');
      button.type = 'button';
      const connected = projectConnectionState(project.id).ftp;
      const login = project.ssh?.host ? project.ssh.username : project.ftp?.username;
      button.className = 'file-host' + (connected ? ' joined' : '');
      button.title = project.name + (connected ? ' · Connected' : '');
      button.dataset.fileHost = project.id;
      button.disabled = !serverHost(project) || !activeWorkspaceCanUseServer('server.files.read', project.id);
      button.innerHTML = `<span class="systemTile ${escapeHtml(project.serverType)}">${serverTypeIcon(project.serverType)}</span>
        <span class="ellipsis"><strong class="ellipsis">${escapeHtml(project.name)}</strong><small>${login ? '<span class="login">' + escapeHtml(login) + '@</span>' : ''}${escapeHtml(serverHost(project))}</small></span>
        ${project.pinned ? icon('star') : ''}`;
      return button;
    });
    list.append(hostGroupSection(group.name, index, items, query ? fileWorkspace.searchCollapsed : fileWorkspace.collapsed));
  }
  if (!shown.length) list.textContent = projects.length ? 'No matching hosts' : 'No file hosts available';
  if (active)
    [...list.querySelectorAll('[data-file-host]')]
      .find((button) => button.dataset.fileHost === active)
      ?.focus({ preventScroll: true });
  fileControl('fileHostCount').textContent = shown.length + (shown.length === 1 ? ' host' : ' hosts');
}

function syncFileActions() {
  const project = state.activeProject;
  const local = selectedFtpLocalEntry();
  const remote = selectedFtpEntry();
  const connected = Boolean(state.ftpSessionId && state.ftpConnected);
  const protocol = fileProtocolLabel(project);
  const hostName = project?.name || 'the remote host';
  els.ftpRemoteFilter.setAttribute('aria-label', 'Find files on ' + hostName);
  fileControl('ftpRemoteOptions').setAttribute('aria-label', 'Folder options for ' + hostName);
  fileControl('RemoteEndpoint').querySelector('.endpoint-os').innerHTML = serverTypeIcon(project?.serverType);
  fileControl('RemoteEndpoint').querySelector('strong').textContent = project?.name || 'Host';
  fileControl('fileProtocol').textContent = connected ? protocol : els.ftpStatus.textContent;
  fileControl('ftpLocalParent').disabled =
    !state.ftpLocalParentPath || state.ftpLocalParentPath === state.ftpLocalCurrentPath;
  fileControl('ftpRemoteParent').disabled =
    !connected || !state.ftpParentPath || state.ftpParentPath === state.ftpCurrentPath;
  fileControl('ftpRemoteRefresh').disabled = !connected;
  fileControl('ftpUploadButton').disabled = !connected || !local || !activeWorkspaceCanUseServer('server.files.write', project?.id) || pendingActions.has('ftp:upload:' + state.ftpSessionId);
  fileControl('ftpDownloadButton').disabled =
    !connected || !remote || !state.ftpLocalCurrentPath || pendingActions.has('ftp:download:' + state.ftpSessionId);
  els.connectFtpButton.hidden = connected;
  els.disconnectFtpButton.hidden = !connected;
  els.connectFtpButton.title = 'Connect ' + protocol;
  els.disconnectFtpButton.title = 'Disconnect ' + protocol;
  els.connectFtpButton.setAttribute('aria-label', els.connectFtpButton.title);
  els.disconnectFtpButton.setAttribute('aria-label', els.disconnectFtpButton.title);
  const summary = (id, entries, query, item) => {
    fileControl(id).innerHTML =
      `<span>${fileSummary(filteredEntries(entries, query))}</span><strong class="ellipsis">${escapeHtml(item?.name || '')}</strong>`;
  };
  summary('LocalSummary', state.ftpLocalEntries, state.ftpLocalFilter, local);
  summary('RemoteSummary', state.ftpEntries, state.ftpRemoteFilter, remote);
}

async function trackFileTransfer(session, direction, payload, entry) {
  const project = state.projects.find((p) => p.id === session.projectId);
  if (
    !project ||
    !hasFtpSession(session) ||
    session.sessionId !== payload.sessionId ||
    !activeWorkspaceCanUseServer('server.files.read', project.id)
  )
    throw new Error('The original connection is no longer available.');
  const job = {
    id: crypto.randomUUID(),
    projectId: project.id,
    host: project.name,
    direction,
    name: entry?.name || fileNameFromPath(payload.localPath),
    payload,
    entry,
    bytes: 0,
    total: entry?.type === 'directory' ? 0 : Number(entry?.size) || 0,
    status: 'active',
    started: Date.now()
  };
  const history = fileWorkspace.transfers;
  history.unshift(job);
  if (history.length > 100) {
    const last = history.findLastIndex((item) => item.status !== 'active');
    if (last >= 0) history.splice(last, 1);
  }
  renderTransferHistory();
  syncFileActions();
  try {
    const transfer = direction === 'Upload' ? window.deployerx.ftpUpload : window.deployerx.ftpDownloadToDirectory;
    const result = await transfer({ ...payload, transferId: job.id });
    if (result?.disconnected && hasFtpSession(session) && session.sessionId === payload.sessionId) {
      clearRemoteSession(session);
      showToast('Transfer canceled. Reconnect to browse this host.');
    }
    if (result?.canceled) throw Object.assign(new Error('Transfer canceled'), { canceled: true });
    job.status = 'completed';
    job.bytes = result?.bytes ?? (job.total || job.bytes);
    job.total = job.bytes;
    return result;
  } catch (error) {
    job.status = error.canceled ? 'canceled' : 'failed';
    job.error = error.message;
    throw error;
  } finally {
    job.finished = Date.now();
    renderTransferHistory();
  }
}

function renderTransferHistory() {
  const jobs = fileWorkspace.transfers;
  const active = jobs.filter((job) => job.status === 'active').length;
  const failed = jobs.filter((job) => job.status === 'failed').length;
  const button = fileControl('transferHistoryButton');
  button.hidden = !jobs.length;
  button.classList.toggle('active', Boolean(active));
  button.title = ['Transfer history', active && active + ' in progress', failed && failed + ' failed']
    .filter(Boolean)
    .join(' · ');
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-expanded', String(fileControl('transferHistory').open));
  const badge = fileControl('transferBadge');
  badge.hidden = !(active || failed);
  badge.textContent = String(active || failed);
  button.classList.toggle('failed', !active && Boolean(failed));
  fileControl('showTransfers').querySelector('b').textContent = jobs.length;
  if (!fileControl('transferHistory').open) return;
  const selected = fileWorkspace.filter;
  const filterBar = fileControl('historyFilters');
  const focus = document.activeElement?.dataset;
  filterBar.innerHTML = Object.entries(transferLabels)
    .map(([key, { label }]) => {
      const count = key === 'all' ? jobs.length : jobs.filter((job) => job.status === key).length;
      return `<button type="button" data-filter="${key}" aria-pressed="${selected === key}">${label} <b>${count}</b></button>`;
    })
    .join('');
  fileControl('clearCompleted').hidden = !jobs.some((job) => job.status === 'completed');
  fileControl('clearCanceled').hidden = !jobs.some((job) => job.status === 'canceled');
  fileControl('cancelAllTransfers').hidden = !active;
  fileControl('retryAllTransfers').hidden = !failed;
  fileControl('retryAllTransfers').disabled = Boolean(active);
  const rows = fileControl('historyRows');
  rows.innerHTML =
    jobs
      .filter((job) => selected === 'all' || job.status === selected)
      .map((job) => {
        const upload = job.direction === 'Upload';
        const seconds = Math.max(0.01, ((job.finished || Date.now()) - job.started) / 1000);
        const rate = job.bytes / seconds;
        const pct =
          job.status === 'completed' ? 100 : job.total ? Math.min(99, Math.round((100 * job.bytes) / job.total)) : null;
        const progress = pct == null ? '' : 'value="' + pct + '"';
        const note =
          job.status === 'failed'
            ? job.error
            : job.status === 'completed'
              ? 'Took ' + Math.ceil(seconds) + 's'
              : job.status === 'active' && rate && job.total
                ? Math.max(0, Math.ceil((job.total - job.bytes) / rate)) + 's left'
                : '';
        const action = (id, label) =>
          `<button type="button" data-job="${job.id}" data-action="${id}" aria-label="${id === 'remove' ? 'Remove from history' : label} · ${escapeHtml(job.name)}">${label}</button>`;
        return `<article class="transfer-row ${job.status}">
      ${icon(upload ? 'upload' : 'download')}
      <div><strong class="ellipsis">${escapeHtml(job.name)}</strong><small class="ellipsis">${upload ? 'Local → ' + escapeHtml(job.host) : escapeHtml(job.host) + ' → Local'}</small></div>
      <div><span>${formatByteCount(job.bytes)}${job.total && job.bytes !== job.total ? ' of ' + formatByteCount(job.total) : ''}
        <b>${pct == null ? '' : pct + '%'}</b></span><progress aria-label="${job.direction} · ${escapeHtml(job.name)}" ${progress} max="100"></progress></div>
      <div><span>${job.status === 'active' && rate ? formatByteCount(rate) + '/s' : transferLabels[job.status].label}</span>
        <small class="ellipsis" title="${escapeHtml(note)}">${escapeHtml(note)}</small></div>
      <div class="job-actions">${
        job.status === 'active'
          ? action('cancel', job.canceling ? 'Canceling…' : 'Cancel')
          : (job.status !== 'completed' ? action('retry', 'Retry') : '') + action('remove', icon('x'))
      }</div>
    </article>`;
      })
      .join('') || `<div class="host-empty">${transferLabels[selected].empty}</div>`;
  if (focus?.filter) filterBar.querySelector('[data-filter="' + focus.filter + '"]')?.focus({ preventScroll: true });
  if (focus?.job)
    rows
      .querySelector('[data-job="' + focus.job + '"][data-action="' + focus.action + '"]')
      ?.focus({ preventScroll: true });
}

async function handleTransferAction(event) {
  const button = event.target.closest('[data-job]');
  if (!button) return;
  const job = fileWorkspace.transfers.find((item) => item.id === button.dataset.job);
  if (job) await manageTransfer(job, button.dataset.action);
}

async function manageTransfer(job, action) {
  if (action === 'cancel') {
    if (job.canceling || job.status !== 'active') return;
    job.canceling = true;
    renderTransferHistory();
    try {
      await window.deployerx.cancelFileTransfer(job.id);
    } finally {
      job.canceling = false;
      renderTransferHistory();
    }
    return;
  }
  if (job.status === 'active') return;
  if (action === 'remove') {
    fileWorkspace.transfers.splice(fileWorkspace.transfers.indexOf(job), 1);
    return renderTransferHistory();
  }
  const session = getFtpSessions(job.projectId).find(item => item.sessionId === job.payload.sessionId);
  if (!session?.connected || session.sessionId !== job.payload.sessionId) {
    job.error = 'The original session ended. Reconnect and select the file again.';
    job.status = 'failed';
    return renderTransferHistory();
  }
  const key = 'ftp:' + job.direction.toLowerCase() + ':' + session.sessionId;
  if (pendingActions.has(key)) {
    showToast('Wait for the current transfer to finish.');
    return;
  }
  if (!activeWorkspaceCanUseServer(job.direction === 'Upload' ? 'server.files.write' : 'server.files.read', job.projectId) || !activeWorkspaceCanModule('hosts')) {
    job.error = 'Your access to this host has changed.';
    job.status = 'failed';
    return renderTransferHistory();
  }
  fileWorkspace.transfers.splice(fileWorkspace.transfers.indexOf(job), 1);
  fileWorkspace.filter = 'all';
  try {
    await withButtonLoading(key, null, () =>
      withTransferActivity(session, session.protocol, job.direction, 'Retrying ' + job.name, () =>
        trackFileTransfer(session, job.direction, job.payload, job.entry)
      )
    );
    if (job.direction === 'Upload') await refreshFtpList(session.currentPath, {}, session);
    else if (getFtpSession() === session) await refreshLocalFtpList();
    else session.localLoaded = false;
  } catch (error) {
    if (!error.canceled && !fileControl('transferHistory').open) showToast(error.message);
  } finally {
    syncFileActions();
  }
}

// Keep the original input for keyboard editing. Each ancestor uses the same
// navigation path as the address field, including its back and forward history.
function updateFilePath(input, value, finishEditing = false) {
  const nav = input.previousElementSibling;
  if (!finishEditing && input.dataset.path === value && nav.dataset.disabled === String(input.disabled)) return;
  input.dataset.path = value;
  input.value = value;
  nav.dataset.disabled = String(input.disabled);
  nav.replaceChildren();
  input.hidden = Boolean(value && !input.disabled);
  nav.hidden = !input.hidden;
  if (nav.hidden) return;
  const local = input === els.ftpLocalPathInput;
  const windows = local && value.includes('\\');
  const root = windows ? value.match(/^(?:[A-Za-z]:\\|\\\\[^\\]+\\[^\\]+\\?)/)?.[0] : value.startsWith('/') ? '/' : '';
  const parts = root ? [{ label: root.replace(/\\$/, '') || '/', path: root }] : [];
  const rest = value.substring(root?.length || 0);
  for (const match of rest.matchAll(windows ? /[^\\]+/g : /[^/]+/g)) {
    parts.push({ label: match[0], path: value.substring(0, (root?.length || 0) + match.index + match[0].length) });
  }
  const edit = () => {
    nav.hidden = true;
    input.hidden = false;
    input.select();
    input.focus();
  };
  nav.onclick = (event) => {
    if (event.target === nav) edit();
  };
  parts.forEach(({ label, path }, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    const last = index === parts.length - 1;
    button.title = last ? 'Edit path · ' + value : path;
    if (last) button.setAttribute('aria-label', 'Edit path ' + value);
    button.onclick = async () => {
      if (last) return edit();
      try {
        if (local) await openLocalFtpPath(path, { pushHistory: true });
        else if (input === els.ftpPathInput) await openFtpPath(path, { pushHistory: true });
        else await openSshDirectoryPath(path);
      } catch (error) {
        showAlert(error.message);
      }
    };
    if (index) nav.insertAdjacentHTML('beforeend', icon('chevron-right'));
    nav.append(button);
  });
  nav.scrollLeft = nav.scrollWidth;
}
