const SERVER_GROUPS_STORAGE_KEY = 'deployerx.server-groups.v1';
// Keep existing per-workspace host ordering when upgrading to the full-width library.
const HOST_ORDER_STORAGE_KEY = 'deployerx.server-sidebar-order.v1';
const SERVER_MONITORING_ORDER_STORAGE_KEY = 'deployerx.server-monitoring-order.v1';
const TERMINAL_TAB_NAMES_STORAGE_KEY = 'deployerx.terminal-tab-names.v1';

const blankProject = () => ({
  id: '',
  name: '',
  group: '',
  pinned: false,
  serverType: 'ubuntu',
  proxy: {
    mode: 'none',
    windowsVpnProfile: '',
    host: '',
    port: '',
    username: '',
    password: ''
  },
  ssh: {
    host: '',
    port: 22,
    username: 'root',
    authType: 'password',
    password: '',
    privateKey: '',
    passphrase: '',
    timeout: 20000,
    users: [],
    defaultUserId: ''
  },
  vnc: {
    host: '',
    port: 5900,
    username: '',
    password: ''
  },
  rdp: {
    host: '',
    port: 3389,
    username: '',
    domain: '',
    password: ''
  },
  ftp: {
    host: '',
    port: '',
    username: '',
    authType: '',
    password: '',
    privateKey: '',
    passphrase: '',
    users: [],
    defaultUserId: ''
  },
  commands: [],
  variables: {},
});

function defaultAppUpdateState() {
  return {
    enabled: false,
    status: 'idle',
    currentVersion: '0.1.0',
    availableVersion: '',
    downloadedVersion: '',
    releaseName: '',
    releaseDate: '',
    downloadPercent: 0,
    lastCheckedAt: '',
    releasePageUrl: '',
    message: '',
    error: '',
    canCheck: false,
    canInstall: false
  };
}

function normalizeAppUpdateState(update = {}) {
  return {
    ...defaultAppUpdateState(),
    ...(update && typeof update === 'object' ? update : {}),
    downloadPercent: Number(update?.downloadPercent || 0)
  };
}

const state = {
  app: {
    version: '0.1.0',
    updates: defaultAppUpdateState()
  },
  setup: {
    complete: false,
    mode: '',
    firebase: null
  },
  auth: {
    session: null,
    authMode: 'login',
    googleLoginPending: false,
    googleLoginLostFocus: false
  },
  currentView: 'servers',
  settingsTab: 'workspace',
  serverGroups: [],
  hostOrder: {
    groups: [],
    projects: []
  },
  serverGroupModal: {
    mode: 'create',
    originalName: '',
    selectOnSave: false
  },
  backupHistory: [],
  recentActivity: [],
  activeProtocols: new Map(),
  openServerIds: new Set(),
  mcpIntegration: null,
  teams: {
    teams: [],
    activeTeamId: '',
    activeTeam: null,
    members: [],
    teamInvites: [],
    invites: [],
    permissionCatalog: [],
    moduleCatalog: [],
    unlocked: false,
    cloudError: ''
  },
  projects: [],
  activeProject: null,
  activeProjectTab: 'ssh',
  serverMonitoring: {
    selectedProjectId: '',
    entries: {},
    order: [],
    viewMode: 'all',
    fullscreenGroupIndex: 0,
    connectingAll: false,
    bulkAction: '',
    draggedProjectId: ''
  },
  terminalSessions: {},
  terminalSessionProjectIds: {},
  activeTerminalTabIds: {},
  terminalTabCounters: {},
  terminalTabNames: {},
  ftpSessions: {},
  activeTerminalSessionId: null,
  terminalConnected: false,
  sshEditor: {
    sessionId: '',
    path: '',
    dirty: false,
    saving: false
  },
  rdpSessionId: null,
  rdpProjectId: '',
  rdpProtocol: '',
  rdpStatus: 'disconnected',
  rdpFullscreen: false,
  ftpSessionId: null,
  ftpConnected: false,
  ftpLocalCurrentPath: '',
  ftpLocalParentPath: '',
  ftpLocalLoaded: false,
  ftpLocalEntries: [],
  ftpLocalSelectedPath: '',
  ftpLocalFilter: '',
  ftpLocalBackStack: [],
  ftpLocalForwardStack: [],
  ftpRemoteFilter: '',
  ftpCurrentPath: '/',
  ftpParentPath: '/',
  ftpEntries: [],
  ftpSelectedPath: '',
  ftpBackStack: [],
  ftpForwardStack: [],
  pendingTerminalInput: '',
  terminalOutputBuffer: '',
  modalMode: 'create',
  modalDraft: blankProject(),
  modalStep: 0,
  modalSshUsers: [],
  modalSelectedSshUserId: '',
  modalFtpUsers: [],
  modalSelectedFtpUserId: '',
  windowsVpnProfiles: [],
  windowsVpnProfilesLoaded: false,
  terminalUserPrompt: null,
  exportPicker: {
    selectedIds: new Set()
  }
};

let activeRdpClient = null;
let vncDisplays = [];
let selectedVncDisplayId = 'all';
const remoteClientModulePromises = { rdp: null, vnc: null };
const remoteClientReadyPromises = { rdp: null, vnc: null };
let desktopProgressMessage = '';
let remoteConnectAttempt = 0;

const terminalFonts = createTerminalFonts({
  storageKey: 'deployerx.terminal-font.v1',
  preferredFamily: 'Consolas',
  onChange(options) {
    for (const pane of terminalPanes.values()) pane.terminal.options = options;
    requestAnimationFrame(fitTerminal);
  }
});

// One emulator and write queue per tab. Input and asynchronous device replies stay with their PTY.
let terminal;
const terminalReplayLimit = 160000;
const terminalPanes = new Map();

function writeTerminalOutput(data, session = null) {
  const pane = terminalPanes.get(session);
  if (!pane) return;
  const { terminal, terminalWriteQueue } = pane;
  const entry = { session, id: session?.sessionId };
  terminalWriteQueue.push(entry);
  terminal.write(data, () => {
    const index = terminalWriteQueue.indexOf(entry);
    if (index >= 0) terminalWriteQueue.splice(index, 1);
  });
}

function isTerminalProtocolResponse(data) {
  return /^(?:\x1b(?:\[[?>]?[0-9;]*[cRn]|\[[?>]?[0-9;]*\$y|\[(?:4|6|8);[0-9;]*t|\][^\x07]*(?:\x07|\x1b\\)|P[\s\S]*?\x1b\\))+$/.test(String(data || ''));
}

function blankTerminalUploadState() {
  return {
    active: false,
    fileName: '',
    remotePath: '',
    transferredBytes: 0,
    totalBytes: 0,
    percent: 0,
    cancelRequested: false
  };
}

function blankTerminalSession(projectId = '', { tabId = '', label = '', startupDirectory = '' } = {}) {
  return {
    projectId,
    tabId: tabId || `terminal-tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    label: label || 'Terminal 1',
    customLabel: false,
    pinned: false,
    startupDirectory,
    sshUserId: '',
    sshUsername: '',
    sessionId: null,
    connectInline: false,
    connected: false,
    connectionFailed: false,
    status: 'Not connected',
    output: 'Ready.\r\n',
    pendingInput: '',
    outputBuffer: '',
    commandBuffer: '',
    pendingDirectoryCandidate: '',
    currentDirectory: '',
    homeDirectory: '',
    previousDirectory: '',
    awaitingPwd: false,
    directoryPath: '',
    directoryParentPath: '',
    directoryEntries: [],
    directorySelectedPath: '',
    directoryLoading: false,
    directoryError: '',
    directoryUnavailable: false,
    directoryRequestId: 0,
    directoryMarkerBuffer: '',
    directoryPromptMarkerSeen: false,
    upload: blankTerminalUploadState()
  };
}

let nextFileTabId = 0;
function blankFtpSession(projectId = '') {
  return {
    projectId,
    tabId: ++nextFileTabId,
    terminalTabId: '',
    sshUserId: '',
    sshUsername: '',
    protocol: '',
    sessionId: null,
    connected: false,
    tabSelected: false,
    localCurrentPath: '',
    localParentPath: '',
    localLoaded: false,
    localEntries: [],
    localSelectedPath: '',
    localBackStack: [],
    localForwardStack: [],
    localFilter: '',
    currentPath: '/',
    parentPath: '/',
    entries: [],
    selectedPath: '',
    backStack: [],
    forwardStack: [],
    remoteFilter: '',
    undoStack: []
  };
}

function createTerminalTabSession(projectId, { startupDirectory = '' } = {}) {
  const nextNumber = Number(state.terminalTabCounters[projectId] || 0) + 1;
  const inheritedDirectory = String(startupDirectory || '').trim();
  const savedLabel = terminalTabNamesForProject(projectId)[nextNumber - 1];
  state.terminalTabCounters[projectId] = nextNumber;
  const session = blankTerminalSession(projectId, {
    label: savedLabel || `Terminal ${nextNumber}`,
    startupDirectory: inheritedDirectory ? normalizeRemoteShellPath(inheritedDirectory) : ''
  });
  session.customLabel = Boolean(savedLabel);
  return session;
}

function renumberTerminalTabs(projectId, tabs = state.terminalSessions[projectId]) {
  if (!projectId || !Array.isArray(tabs)) return;
  tabs = tabs.filter(session => !session.readOnly);
  tabs.forEach((session, index) => {
    if (!session.customLabel || !String(session.label || '').trim()) {
      session.label = `Terminal ${index + 1}`;
      session.customLabel = false;
    }
  });
  state.terminalTabCounters[projectId] = tabs.length;
  saveTerminalTabNames(projectId, tabs);
}

function terminalTabNamesKey() {
  return state.setup.mode === 'offline' ? TERMINAL_TAB_NAMES_STORAGE_KEY
    : TERMINAL_TAB_NAMES_STORAGE_KEY + ':' + workspaceStorageScope();
}

function terminalTabNamesForProject(projectId) {
  if (!projectId) return [];
  if (!Array.isArray(state.terminalTabNames[projectId])) {
    try {
      const stored = JSON.parse((state.setup.mode === 'local' ? state.teams.preferences?.terminalNames : window.localStorage.getItem(terminalTabNamesKey())) || '{}');
      state.terminalTabNames = stored && typeof stored === 'object' ? stored : {};
    } catch {
      state.terminalTabNames = {};
    }
  }
  return Array.isArray(state.terminalTabNames[projectId]) ? state.terminalTabNames[projectId] : [];
}

function saveTerminalTabNames(projectId, tabs = state.terminalSessions[projectId]) {
  if (!projectId || !Array.isArray(tabs)) return;
  const names = tabs.filter(session => !session.readOnly)
    .map((session) => session.customLabel ? String(session.label || '').trim() : '');
  while (names.length && !names[names.length - 1]) names.pop();
  terminalTabNamesForProject(projectId);
  if (names.length) state.terminalTabNames[projectId] = names;
  else delete state.terminalTabNames[projectId];
  try {
    if (state.setup.mode === 'local') saveLocalWorkspacePreference('terminalNames', JSON.stringify(state.terminalTabNames));
    else window.localStorage.setItem(terminalTabNamesKey(), JSON.stringify(state.terminalTabNames));
  } catch {}
}

function startTerminalTabRename(tabId) {
  const projectId = state.activeProject?.id;
  const session = getTerminalTabs(projectId)?.find((item) => item.tabId === tabId);
  if (!session || session.readOnly) return;
  state.terminalTabRename = { projectId, tabId };
  renderTerminalTabs(projectId);
}

function finishTerminalTabRename(tabId, nextLabel, { save = true } = {}) {
  const projectId = state.activeProject?.id;
  const renameState = state.terminalTabRename;
  if (!renameState || renameState.projectId !== projectId || renameState.tabId !== tabId) return;
  state.terminalTabRename = null;

  const session = getTerminalTabs(projectId)?.find((item) => item.tabId === tabId);
  if (!session || session.readOnly || !save) {
    renderTerminalTabs(projectId);
    return;
  }

  const trimmed = String(nextLabel || '').trim();
  session.customLabel = Boolean(trimmed);
  const shells = getTerminalTabs(projectId).filter(tab => !tab.readOnly);
  session.label = trimmed || `Terminal ${shells.indexOf(session) + 1}`;
  saveTerminalTabNames(projectId);
  renderTerminalTabs(projectId);
  renderProjects();
}

function terminalTabDisplayLabel(session, project = state.activeProject) {
  const baseLabel = session?.label || 'Terminal';
  const savedUsers = Array.isArray(project?.ssh?.users)
    ? project.ssh.users.filter((user) => user?.id)
    : [];
  const username = String(session?.sshUsername || '').trim();
  return savedUsers.length > 1 && username ? `${baseLabel} - ${username}` : baseLabel;
}

function getTerminalTabs(projectId = state.activeProject?.id, create = false) {
  if (!projectId) return null;
  const stored = state.terminalSessions[projectId];
  if (stored && !Array.isArray(stored)) {
    stored.tabId ||= `terminal-tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    stored.label ||= 'Terminal 1';
    stored.customLabel = Boolean(stored.customLabel);
    stored.startupDirectory = String(stored.startupDirectory || '').trim() === '/' ? '' : (stored.startupDirectory || '');
    state.terminalSessions[projectId] = [stored];
    state.terminalTabCounters[projectId] = Math.max(1, Number(state.terminalTabCounters[projectId] || 0));
  } else if (Array.isArray(stored)) {
    // Older sessions used '/' as the implicit startup path. Let the SSH
    // server choose the authenticated user's home directory instead.
    stored.forEach((session) => {
      if (session && String(session.startupDirectory || '').trim() === '/') session.startupDirectory = '';
    });
  }
  if (!state.terminalSessions[projectId]?.length && create) {
    const session = createTerminalTabSession(projectId);
    state.terminalSessions[projectId] = [session];
    state.activeTerminalTabIds[projectId] = session.tabId;
  }
  return state.terminalSessions[projectId] || null;
}

function getTerminalSession(projectId = state.activeProject?.id, create = false) {
  const tabs = getTerminalTabs(projectId, create);
  if (!tabs?.length) return null;
  const activeTabId = state.activeTerminalTabIds[projectId];
  const activeSession = tabs.find((session) => session.tabId === activeTabId) || tabs[0];
  state.activeTerminalTabIds[projectId] = activeSession.tabId;
  return activeSession;
}

function getTerminalSessionById(sessionId) {
  const projectId = state.terminalSessionProjectIds[sessionId];
  return projectId ? getTerminalTabs(projectId)?.find((session) => session.sessionId === sessionId) || null : null;
}

// Each host keeps its selected file browser first. Background operations keep
// their original session object even when another terminal or protocol is shown.
function getFtpSessions(projectId = state.activeProject?.id) {
  return state.ftpSessions[projectId] || [];
}

function hasFtpSession(session) {
  return getFtpSessions(session.projectId).includes(session);
}

function getFtpSession(projectId = state.activeProject?.id, create = false) {
  if (!projectId) return null;
  if (!getFtpSessions(projectId).length && create) state.ftpSessions[projectId] = [blankFtpSession(projectId)];
  return getFtpSessions(projectId)[0] || null;
}

function selectFtpSession(session) {
  const sessions = getFtpSessions(session.projectId);
  if (sessions[0] && sessions[0] !== session) sessions[0].tabSelected = false;
  state.ftpSessions[session.projectId] = [session, ...sessions.filter(item => item !== session)];
  if (state.activeProject?.id === session.projectId) {
    fileWorkspace.localRequest++;
    applyFtpSessionToState(session.projectId);
  }
}

function projectConnectionState(projectId) {
  const terminalSessions = getTerminalTabs(projectId);
  return {
    ssh: Boolean(terminalSessions?.some((session) => session.sessionId && session.connected)),
    mcp: Boolean(terminalSessions?.some(session => session.mcpSessionId)),
    ftp: getFtpSessions(projectId).some(session => session.sessionId && session.connected),
    vnc: Boolean(state.rdpProjectId === projectId && state.rdpSessionId && state.rdpStatus === 'connected')
  };
}

function fileProtocolLabel(project) {
  const session = project && getFtpSession(project.id);
  if (session?.protocol) return session.protocol;
  return !project?.ssh?.host && Number(project?.ftp?.port) === 21 ? 'FTP' : 'SFTP';
}

function connectedServicesForProject(project) {
  const connection = projectConnectionState(project.id);
  if (isVncServerType(project.serverType)) {
    return connection.vnc ? [windowsConnectionProtocol(project).toUpperCase()] : [];
  }
  const protocols = getFtpSessions(project.id).filter(session => session.connected && session.sessionId).map(session => session.protocol);
  return [...(connection.ssh ? ['SSH'] : []), ...(connection.mcp ? ['MCP'] : []), ...new Set(protocols)];
}

function getConnectedTerminalSession(projectId) {
  return getTerminalTabs(projectId)?.find((session) => session.sessionId && session.connected) || null;
}

function isVisibleTerminalSession(session) {
  return Boolean(
    session?.projectId &&
    state.activeProject?.id === session.projectId &&
    state.activeTerminalTabIds[session.projectId] === session.tabId
  );
}

function normalizeRemoteShellPath(remotePath = '.') {
  const source = String(remotePath || '.').trim().replace(/\\/g, '/');
  if (!source) return '.';
  const absolute = source.startsWith('/');
  const stack = [];
  for (const segment of source.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (stack.length) stack.pop();
      continue;
    }
    stack.push(segment);
  }

  if (absolute) return stack.length ? `/${stack.join('/')}` : '/';
  return stack.length ? stack.join('/') : '.';
}

function joinRemoteShellPath(parentPath = '.', childPath = '') {
  const child = String(childPath || '').trim().replace(/\\/g, '/');
  if (!child) return normalizeRemoteShellPath(parentPath);
  if (child.startsWith('/')) return normalizeRemoteShellPath(child);

  const base = normalizeRemoteShellPath(parentPath);
  if (base === '.' || !base) return normalizeRemoteShellPath(child);
  if (base === '/') return normalizeRemoteShellPath(`/${child}`);
  return normalizeRemoteShellPath(`${base}/${child}`);
}

function remoteShellBaseName(remotePath = '') {
  const normalized = normalizeRemoteShellPath(remotePath);
  if (!normalized || normalized === '.' || normalized === '/') return '';
  return normalized.split('/').filter(Boolean).pop() || '';
}

function stripShellQuotes(value = '') {
  const text = String(value || '').trim();
  if (!text) return '';
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return text.slice(1, -1);
  }
  return text;
}

function formatByteCount(bytes = 0) {
  const value = Number(bytes || 0);
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function setTerminalUploadState(
  session,
  patch = { active: false, fileName: '', remotePath: '', transferredBytes: 0, totalBytes: 0, percent: 0 }
) {
  if (!session) return;
  const current = session.upload || blankTerminalUploadState();
  session.upload = {
    ...current,
    ...patch
  };
  if (!isVisibleTerminalSession(session)) return;
  if (current.active && session.upload.active) renderSshUploadProgress(session.upload);
  else renderSshUploadPanel(session);
}

function setTerminalSessionDirectory(session, directory, { setHome = false } = {}) {
  if (!session) return;
  const normalized = normalizeRemoteShellPath(directory);
  if (!normalized) return;
  const previous = String(session.currentDirectory || '');
  if (previous && previous !== normalized) session.previousDirectory = previous;
  if (previous !== normalized) session.fileSearch = '';
  session.currentDirectory = normalized;
  if (setHome || !session.homeDirectory) session.homeDirectory = normalized;
  if (isVisibleTerminalSession(session)) {
    renderSshUploadPanel(session);
    const needsDirectoryLoad = previous !== normalized
      || (!session.directoryLoading && !session.directoryUnavailable && session.directoryPath !== normalized);
    if (needsDirectoryLoad) refreshSshDirectory(session, normalized).catch(() => {});
  }
}

function renderSshUploadPanel(session = getTerminalSession()) {
  if (!els.sshUploadButton) return;
  const remoteAccessAllowed = activeWorkspaceCanUseServer('server.files.read', session?.projectId || state.activeProject?.id);
  const connected = Boolean(remoteAccessAllowed && session?.sessionId && session?.connected);
  const waitingForPathUpdate = Boolean(session?.pendingDirectoryCandidate);
  const currentPath = String(session?.currentDirectory || session?.homeDirectory || '').trim();
  els.sshDirectoryPath.disabled = !connected || waitingForPathUpdate;
  updateFilePath(els.sshDirectoryPath, waitingForPathUpdate
    ? String(session?.pendingDirectoryCandidate || currentPath)
    : currentPath);
  els.sshDirectoryUpButton.disabled = !connected || waitingForPathUpdate || !currentPath || currentPath === '/';
  els.sshDirectoryRefreshButton.disabled = !connected || waitingForPathUpdate || !currentPath || Boolean(session?.directoryUnavailable);
  const selectedDirectoryEntry = session?.directorySelectedPath && selectedSshDirectoryEntry(session);
  els.sshDirectoryDownloadButton.disabled = !connected || (state.setup.mode === 'local' && !collaboration.isDeviceOwner()) || waitingForPathUpdate || !selectedDirectoryEntry || Boolean(session?.directoryUnavailable);

  const upload = session?.upload || blankTerminalUploadState();
  const uploadInFlight = Boolean(upload.active || pendingActions.has('terminal:upload'));
  const canUpload = Boolean(connected && activeWorkspaceCanUseServer('server.files.write', session.projectId) &&
    (state.setup.mode !== 'local' || collaboration.isDeviceOwner()) && currentPath && !waitingForPathUpdate && !session?.directoryUnavailable && !uploadInFlight);
  els.sshUploadButton.disabled = !canUpload;

  renderSshUploadProgress(upload);
  renderSshDirectory(session);
}

function renderSshUploadProgress(upload) {
  els.sshUploadProgress.classList.toggle('hidden', !upload.active);
  els.sshUploadCancelButton.classList.toggle('hidden', !upload.active);
  els.sshUploadCancelButton.disabled = Boolean(!upload.active || upload.cancelRequested);
  els.sshUploadCancelButton.textContent = upload.cancelRequested ? 'Cancelling...' : 'Cancel upload';
  if (!upload.active) return;

  const percent = Math.max(0, Math.min(100, Number(upload.percent || 0)));
  const transferred = Number(upload.transferredBytes || 0);
  const total = Number(upload.totalBytes || 0);
  els.sshUploadProgressFile.textContent = upload.fileName ? `Uploading ${upload.fileName}` : 'Uploading file';
  els.sshUploadProgressPercent.textContent = `${percent}%`;
  els.sshUploadProgressBar.style.width = `${percent}%`;
  els.sshUploadProgressDetail.textContent = `${formatByteCount(transferred)} of ${formatByteCount(total)}${
    upload.remotePath ? ` to ${upload.remotePath}` : ''
  }`;
}

const sshNameOrder = new Intl.Collator(undefined, { numeric: true });
let sshDirectoryView = null;

function renderSshDirectory(session = getTerminalSession()) {
  if (!els.sshDirectoryList) return;
  const connected = Boolean(session?.sessionId && session?.connected);
  const currentPath = String(session?.currentDirectory || session?.homeDirectory || '').trim();
  updateTerminalFooter(session);
  const search = document.getElementById('directorySearch');
  const query = session?.fileSearch || '';
  if (search.value !== query) search.value = query;

  let message = '';
  if (!connected) message = 'Connect SSH to browse files.';
  else if (session.pendingDirectoryCandidate) message = 'Opening directory...';
  else if (session.directoryLoading) message = 'Loading directory...';
  else if (session.directoryError) message = session.directoryError;
  if (message) {
    sshDirectoryView = null;
    els.sshDirectoryList.replaceChildren();
    els.sshDirectoryStatus.textContent = message;
    return;
  }

  // Refresh replaces the entries array. Keep rows only for the current listing.
  const source = session.directoryPath === currentPath ? session.directoryEntries : null;
  const today = new Date().toDateString();
  const descending = Boolean(session.sortDescending);
  let view = sshDirectoryView;
  if (!view || view.session !== session || view.source !== source || view.today !== today) {
    view = sshDirectoryView = { session, source, today, sorted: [...(source || [])], rows: new Map() };
  }
  if (view.descending !== descending) {
    view.sorted.sort((a, b) => Number(b.type === 'directory') - Number(a.type === 'directory') ||
      (descending ? -1 : 1) * sshNameOrder.compare(a.name, b.name));
    view.descending = descending;
    updateFileSortLabel(document.getElementById('directorySort'), descending);
  } else if (view.query === query) {
    return;
  }
  const entries = filteredEntries(view.sorted, query);
  if (session.directorySelectedPath && !entries.some((entry) => entry.path === session.directorySelectedPath)) {
    session.directorySelectedPath = '';
    els.sshDirectoryDownloadButton.disabled = true;
  }
  els.sshDirectoryStatus.textContent = entries.length
    ? fileSummary(entries)
    : session.fileSearch ? 'No matching files.' : 'This folder is empty.';
  const rows = document.createDocumentFragment();
  for (const entry of entries) {
    let row = view.rows.get(entry);
    if (!row) {
      row = createSshDirectoryRow(session, entry, today);
      view.rows.set(entry, row);
    }
    row.classList.toggle('selected', entry.path === session.directorySelectedPath);
    rows.append(row);
  }
  els.sshDirectoryList.replaceChildren(rows);
  view.query = query;
}

function createSshDirectoryRow(session, entry, today) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'ssh-directory-row';
  row.dataset.entryPath = entry.path;
  row.dataset.entryType = entry.type;
  row.dataset.entryName = entry.name;
  row.title = (entry.type === 'directory' ? 'Open folder ' : 'Open in editor · ') + entry.name;
  row.innerHTML = `
    <span class="ssh-directory-name">${fileGlyph(entry)}<strong>${escapeHtml(entry.name)}</strong></span>
    <span class="ssh-directory-type">${escapeHtml(fileKind(entry))}</span>
    <span class="ssh-directory-meta">${entry.type === 'directory' ? '—' : formatByteCount(entry.size)}</span>
    <span class="ssh-directory-date">${fileDate(entry.modifiedAt, today)}</span>
  `;
  const select = () => {
    session.directorySelectedPath = entry.path;
    els.sshDirectoryList.querySelector('.selected')?.classList.remove('selected');
    row.classList.add('selected');
    renderSshUploadPanel(session);
  };
  row.addEventListener('click', select);
  const open = () => openSshDirectoryEntry(entry).catch(error => showAlert(error.message));
  row.addEventListener('dblclick', open);
  row.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); open(); }
  });
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    select();
    showSshDirectoryContextMenu(event, entry);
  });
  return row;
}

async function refreshSshDirectory(session = getTerminalSession(), pathOverride = '') {
  if (state.setup.mode === 'local' && !activeWorkspaceCanUseServer('server.files.read', session?.projectId)) return;
  if (!session?.sessionId || !session.connected) {
    renderSshDirectory(session);
    return;
  }
  const remotePath = normalizeRemoteShellPath(pathOverride || session.currentDirectory || session.homeDirectory || '.');
  if (session.directoryUnavailable) {
    session.directoryError = 'SFTP file browsing is unavailable on this host. Enable the SSH SFTP subsystem, then reconnect.';
    if (isVisibleTerminalSession(session)) renderSshUploadPanel(session);
    return;
  }
  const requestId = Number(session.directoryRequestId || 0) + 1;
  session.directoryRequestId = requestId;
  session.directoryLoading = true;
  session.directoryError = '';
  if (isVisibleTerminalSession(session)) renderSshDirectory(session);
  try {
    const result = await window.deployerx.listTerminalDirectory({ sessionId: session.sessionId, path: remotePath });
    if (session.directoryRequestId !== requestId) return;
    if (result.closed) return;
    if (result.unavailable) {
      session.directoryUnavailable = true;
      session.directoryPath = normalizeRemoteShellPath(result.path || remotePath);
      session.directoryParentPath = normalizeRemoteShellPath(result.parentPath || parentFtpPath(session.directoryPath));
      session.directoryEntries = [];
      session.directorySelectedPath = '';
      session.directoryError = result.message || 'SFTP file browsing is unavailable on this host.';
      return;
    }
    session.directoryPath = normalizeRemoteShellPath(result.path || remotePath);
    session.directoryParentPath = normalizeRemoteShellPath(result.parentPath || parentFtpPath(session.directoryPath));
    session.directoryEntries = Array.isArray(result.items) ? result.items : [];
    if (!session.directoryEntries.some((entry) => entry.path === session.directorySelectedPath)) session.directorySelectedPath = '';
  } catch (error) {
    if (session.directoryRequestId !== requestId) return;
    if (!session.connected || /no response from server|channel.*(?:closed|close)|ssh session is not connected/i.test(String(error?.message || error))) {
      session.directoryError = '';
      return;
    }
    session.directoryError = error.message || 'Could not load this directory.';
  } finally {
    if (session.directoryRequestId === requestId) session.directoryLoading = false;
    if (isVisibleTerminalSession(session)) renderSshDirectory(session);
  }
}

function quoteShellPath(remotePath) {
  return `'${String(remotePath || '').replace(/'/g, `'\\''`)}'`;
}

async function openSshDirectoryPath(remotePath) {
  const session = getTerminalSession();
  if (!session?.sessionId || !session.connected) return;
  const normalizedPath = normalizeRemoteShellPath(remotePath);
  session.pendingDirectoryCandidate = normalizedPath;
  renderSshUploadPanel(session);
  await sendTerminalInput(`cd -- ${quoteShellPath(normalizedPath)}\r`, session.sessionId);
}

function sshEditorLanguage(filePath = '') {
  const extension = String(filePath).split('.').pop()?.toLowerCase() || '';
  return {
    js: 'javascript', cjs: 'javascript', mjs: 'javascript', jsx: 'javascript',
    ts: 'typescript', tsx: 'typescript', json: 'json', css: 'css', scss: 'scss',
    html: 'html', htm: 'html', xml: 'xml', yml: 'yaml', yaml: 'yaml',
    md: 'markdown', sh: 'shell', bash: 'shell', py: 'python', php: 'php',
    sql: 'sql', dockerfile: 'dockerfile'
  }[extension] || 'plaintext';
}

let sshEditorMonacoEditor = null;
let sshEditorMonacoModel = null;
let sshEditorAutosaveTimer = null;
let sshEditorSuppressChange = false;
let sshEditorSavePromise = null;

function sshEditorMonacoTheme() {
  const theme = 'deployerx-' + activeThemeId;
  const style = getComputedStyle(document.documentElement);
  const color = (name) => style.getPropertyValue(name).trim();
  const deployerDark = activeThemeId === 'deployerx-dark';
  window.monaco.editor.defineTheme(theme, {
    base: style.colorScheme === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    rules: deployerDark ? [
      { token: 'comment', foreground: color('--faint') },
      { token: 'keyword', foreground: color('--purple') },
      { token: 'string', foreground: color('--success') },
      { token: 'number', foreground: color('--gold') },
      { token: 'type', foreground: color('--blue') }
    ] : [],
    colors: {
      'editor.background': color('--bg'),
      'editor.foreground': color('--ink'),
      'editorGutter.background': color('--surface'),
      'editorLineNumber.foreground': color('--muted'),
      'editorLineNumber.activeForeground': color('--ink'),
      'editorCursor.foreground': color('--primary'),
      'editor.lineHighlightBorder': color('--line'),
      ...(deployerDark && {
        'editor.selectionBackground': color('--selection'),
        'editor.inactiveSelectionBackground': color('--primary-soft'),
        'editorBracketHighlight.foreground1': color('--primary'),
        'editorBracketHighlight.foreground2': color('--gold'),
        'editorBracketHighlight.foreground3': color('--purple')
      })
    }
  });
  return theme;
}

function sshEditorValue() {
  return sshEditorMonacoModel?.getValue() ?? els.sshEditorTextarea.value;
}

function setSshEditorValue(value, filePath = '') {
  const text = String(value ?? '');
  els.sshEditorTextarea.value = text;
  const suffix = filePath.match(/.([a-z0-9]{1,12})$/i);
  document.getElementById('sshEditorFileType').textContent = suffix ? suffix[1].toUpperCase() : '';
  document.getElementById('sshEditorLineEnd').textContent = text.includes('\r\n') ? 'CRLF' : 'LF';
  if (sshEditorMonacoModel) {
    sshEditorSuppressChange = true;
    sshEditorMonacoModel.setValue(text);
    if (window.monaco?.editor) window.monaco.editor.setModelLanguage(sshEditorMonacoModel, sshEditorLanguage(filePath));
    sshEditorSuppressChange = false;
  }
}

function initializeSshEditorMonaco() {
  const amdRequire = window.require;
  if (typeof amdRequire !== 'function' || typeof amdRequire.config !== 'function') return;
  const vsPath = new URL('../../node_modules/monaco-editor/min/vs', window.location.href).href.replace(/\/$/, '');
  amdRequire.config({ paths: { vs: vsPath } });
  amdRequire(['vs/editor/editor.main'], () => {
    if (!window.monaco?.editor || sshEditorMonacoEditor) return;
    sshEditorMonacoModel = window.monaco.editor.createModel(els.sshEditorTextarea.value, sshEditorLanguage(state.sshEditor.path || ''));
    sshEditorMonacoEditor = window.monaco.editor.create(els.sshEditorMonaco, {
      model: sshEditorMonacoModel,
      theme: sshEditorMonacoTheme(),
      ariaLabel: 'Remote file editor',
      readOnly: Boolean(state.sshEditor.loading || state.sshEditor.readOnly),
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: "Consolas, 'Courier New', monospace",
      fontSize: 13,
      lineHeight: 21,
      lineNumbersMinChars: 3,
      padding: { top: 10, bottom: 10 },
      scrollBeyondLastLine: false,
      tabSize: 2,
      insertSpaces: true
    });
    const updateLineEnd = () => {
      document.getElementById('sshEditorLineEnd').textContent = sshEditorMonacoModel.getEOL() === '\r\n' ? 'CRLF' : 'LF';
    };
    updateLineEnd();
    sshEditorMonacoModel.onDidChangeContent(() => {
      updateLineEnd();
      els.sshEditorTextarea.value = sshEditorMonacoModel.getValue();
      if (!sshEditorSuppressChange) markSshEditorDirty();
    });
    sshEditorMonacoEditor.addCommand(window.monaco.KeyMod.CtrlCmd | window.monaco.KeyCode.KeyS, () => {
      saveSshEditorFile().catch(() => {});
    });
    els.sshEditorMonaco.classList.remove('hidden');
    els.sshEditorMonaco.setAttribute('aria-hidden', 'false');
    els.sshEditorHost.classList.add('monaco-ready');
  });
}

function markSshEditorDirty() {
  if (!state.sshEditor.path) return;
  state.sshEditor.dirty = true;
  els.sshEditorStatus.textContent = 'Unsaved changes';
  clearTimeout(sshEditorAutosaveTimer);
  sshEditorAutosaveTimer = setTimeout(() => saveSshEditorFile().catch(() => {}), 900);
}

function resetSshEditor() {
  clearTimeout(sshEditorAutosaveTimer);
  state.sshEditor = { sessionId: '', path: '', dirty: false, saving: false };
  setSshEditorValue('');
}

async function finishSshEditorChanges() {
  const editor = state.sshEditor;
  if (!editor.dirty && !editor.saving) return true;
  if (!getTerminalSessionById(editor.sessionId)?.connected) {
    const discard = await confirmDangerousAction(
      'Discard unsaved changes?',
      'SSH disconnected before the file was saved. Cancel to keep the text available to copy.',
      'Discard'
    );
    if (!discard || state.sshEditor !== editor) return false;
    resetSshEditor();
    return true;
  }
  try {
    // An autosave may still be writing an earlier version of this document.
    await saveSshEditorFile();
    if (state.sshEditor === editor && editor.dirty) await saveSshEditorFile();
    if (state.sshEditor === editor && !editor.dirty) return true;
  } catch {
    // The editor status contains the write error. Keep the draft available.
  }
  if (state.sshEditor === editor && state.currentView !== 'ssh-file') showView('ssh-file');
  return false;
}

async function openSshEditorFile(entry) {
  const session = getTerminalSession();
  if (!entry?.path || !session?.sessionId || !session.connected) return;
  if ((state.sshEditor.dirty || state.sshEditor.saving) && !await finishSshEditorChanges()) return;
  if (!session.connected || session !== getTerminalSession()) return;
  resetSshEditor();
  const request = state.sshEditor;
  request.sessionId = session.sessionId;
  request.readOnly = !activeWorkspaceCanUseServer('server.files.write', session.projectId);
  request.loading = true;
  els.sshEditorTextarea.readOnly = true;
  sshEditorMonacoEditor?.updateOptions({ readOnly: true });
  showView('ssh-file');
  els.sshEditorFileName.textContent = entry.name || remoteShellBaseName(entry.path) || 'File';
  els.sshEditorFileName.title = entry.path;
  els.sshEditorPath.textContent = [state.activeProject?.name, entry.path].filter(Boolean).join('  ·  ');
  els.sshEditorPath.title = entry.path;
  els.sshEditorStatus.textContent = 'Loading...';
  els.sshEditorSaveButton.disabled = true;
  els.sshEditorDownloadButton.disabled = true;
  try {
    const result = await window.deployerx.readTerminalFile({ sessionId: session.sessionId, path: entry.path });
    if (state.sshEditor !== request || !session.connected || session.sessionId !== request.sessionId) return;
    request.path = result.path || entry.path;
    setSshEditorValue(result.content || '', request.path);
    els.sshEditorStatus.textContent = request.readOnly ? 'Read only' : 'Saved';
    els.sshEditorSaveButton.disabled = request.readOnly;
    els.sshEditorDownloadButton.disabled = state.setup.mode === 'local' && !collaboration.isDeviceOwner();
    requestAnimationFrame(() => {
      if (state.sshEditor !== request || state.currentView !== 'ssh-file' || isWorkspaceOverlayOpen()) return;
      sshEditorMonacoEditor?.layout();
      sshEditorMonacoEditor?.focus();
    });
  } catch (error) {
    if (state.sshEditor !== request) return;
    showView('project');
    throw error;
  } finally {
    if (state.sshEditor === request) {
      request.loading = false;
      els.sshEditorTextarea.readOnly = request.readOnly;
      sshEditorMonacoEditor?.updateOptions({ readOnly: request.readOnly });
    }
  }
}

async function downloadSshFile({ sessionId = '', path = '', name = '' } = {}) {
  const terminalSession = sessionId ? getTerminalSessionById(sessionId) : getTerminalSession();
  if (sessionId && !terminalSession) return;
  const remotePath = normalizeRemoteShellPath(path);
  if (!terminalSession?.sessionId || !terminalSession.connected || !remotePath || remotePath === '.') return;
  const localPath = await window.deployerx.selectTerminalDownload(name || remoteShellBaseName(remotePath) || 'download');
  if (!localPath) return;
  await withTransferActivity(terminalSession, 'SSH', 'Download', `Downloading ${name || remoteShellBaseName(remotePath)}...`, () =>
    window.deployerx.downloadTerminalFile({ sessionId: terminalSession.sessionId, path: remotePath, localPath })
  );
  showToast(`Downloaded ${name || remoteShellBaseName(remotePath)}`, { category: 'transfers' });
}

function selectedSshDirectoryEntry(session = getTerminalSession()) {
  return session?.directoryEntries?.find((entry) => entry.path === session.directorySelectedPath) || null;
}

async function openSshDirectoryEntry(entry) {
  if (!entry) return;
  if (entry.type === 'directory') {
    await openSshDirectoryPath(entry.path);
    return;
  }
  await openSshEditorFile(entry);
}

async function openSshDirectoryEntryWith(entry) {
  const session = getTerminalSession();
  if (!entry || entry.type === 'directory' || !session?.sessionId || !session.connected) return;
  await withFileActivity(`Opening ${entry.name}...`, () =>
    window.deployerx.openTerminalEntryWith({ sessionId: session.sessionId, entry })
  );
}

async function downloadSshDirectoryEntry(entry) {
  const session = getTerminalSession();
  if (!entry || !session?.sessionId || !session.connected) return;
  if (entry.type !== 'directory') {
    await downloadSshFile({ sessionId: session.sessionId, path: entry.path, name: entry.name });
    return;
  }

  const localDirectory = await window.deployerx.selectLocalFolder();
  if (!localDirectory) return;
  const result = await withTransferActivity(session, 'SSH', 'Download', `Downloading ${entry.name}...`, () =>
    window.deployerx.downloadTerminalEntryToDirectory({
      sessionId: session.sessionId,
      entry,
      localDirectory
    })
  );
  showToast(`Downloaded ${entry.name} to ${result.localPath}`, { category: 'transfers' });
}

async function renameSshDirectoryEntry(entry) {
  const session = getTerminalSession();
  if (!entry || !session?.sessionId || !session.connected) return;
  const name = await promptFileName(entry.type === 'directory' ? 'Rename remote folder' : 'Rename remote file', entry.name);
  if (!name || name === entry.name) return;
  await window.deployerx.renameTerminalEntry({ sessionId: session.sessionId, entry, name });
  session.directorySelectedPath = '';
  await refreshSshDirectory(session);
  showToast('Remote item renamed');
}

async function deleteSshDirectoryEntry(entry) {
  const session = getTerminalSession();
  if (!entry || !session?.sessionId || !session.connected) return;
  const ok = await confirmDangerousAction(
    `Delete remote ${entry.type === 'directory' ? 'folder' : 'file'} "${entry.name}"?`,
    entry.type === 'directory' ? 'This deletes the remote folder and all of its contents.' : 'This action cannot be undone.',
    'Delete'
  );
  if (!ok) return;
  await withFileActivity(`Deleting ${entry.name}...`, () =>
    window.deployerx.deleteTerminalEntry({ sessionId: session.sessionId, entry })
  );
  session.directorySelectedPath = '';
  await refreshSshDirectory(session);
  showToast('Remote item deleted');
}

async function createSshDirectory() {
  const session = getTerminalSession();
  const remoteDirectory = String(session?.currentDirectory || session?.homeDirectory || '').trim();
  if (!session?.sessionId || !session.connected || !remoteDirectory) return;
  const name = await promptFileName('New folder name');
  if (!name) return;
  await window.deployerx.makeTerminalDirectory({ sessionId: session.sessionId, remoteDirectory, name });
  await refreshSshDirectory(session);
  showToast('Remote folder created');
}

function getSshDirectoryContextItems(entry = null) {
  const session = getTerminalSession();
  const connected = Boolean(session?.sessionId && session.connected);
  const ready = Boolean(connected && !session.pendingDirectoryCandidate && !session.directoryLoading && !session.directoryUnavailable);
  const write = ready && activeWorkspaceCanUseServer('server.files.write', session.projectId);
  const remove = ready && activeWorkspaceCanUseServer('server.files.delete', session.projectId);
  const localPicker = ready && (state.setup.mode !== 'local' || collaboration.isDeviceOwner());
  return [
    { label: entry?.type === 'directory' ? 'Open folder' : entry ? 'Open in editor' : 'Open', disabled: !ready || !entry, action: () => openSshDirectoryEntry(entry) },
    { label: 'Open with…', disabled: !localPicker || !entry || entry.type === 'directory', action: () => openSshDirectoryEntryWith(entry) },
    { label: 'Download', disabled: !localPicker || !entry, action: () => downloadSshDirectoryEntry(entry) },
    { label: entry ? 'Copy path' : 'Copy folder path', disabled: !ready, action: () => navigator.clipboard.writeText(entry?.path || session.currentDirectory) },
    { label: 'Rename', disabled: !write || !entry, action: () => renameSshDirectoryEntry(entry) },
    { label: 'Delete', disabled: !remove || !entry, action: () => deleteSshDirectoryEntry(entry) },
    { label: 'Refresh', disabled: !ready, action: () => refreshSshDirectory(session) },
    { label: 'Upload file', disabled: !write || !localPicker || Boolean(session?.upload?.active), action: () => uploadFileToCurrentSshPath() },
    { label: 'New folder', disabled: !write, action: () => createSshDirectory() }
  ];
}

function showSshDirectoryContextMenu(event, entry = null) {
  showContextMenuItems(event, getSshDirectoryContextItems(entry));
}

function saveSshEditorFile() {
  if (sshEditorSavePromise) return sshEditorSavePromise;
  const editorState = state.sshEditor;
  if (!editorState.path || editorState.readOnly) return Promise.resolve();
  const session = getTerminalSessionById(editorState.sessionId);
  if (!session?.connected) {
    els.sshEditorStatus.textContent = 'SSH disconnected';
    return Promise.resolve();
  }
  clearTimeout(sshEditorAutosaveTimer);
  const content = sshEditorValue();
  editorState.saving = true;
  els.sshEditorSaveButton.disabled = true;
  els.sshEditorStatus.textContent = 'Saving...';
  const operation = (async () => {
    try {
      await window.deployerx.writeTerminalFile({ sessionId: session.sessionId, path: editorState.path, content });
      if (state.sshEditor !== editorState) return;
      const unchanged = content === sshEditorValue();
      editorState.dirty = !unchanged;
      els.sshEditorStatus.textContent = unchanged ? 'Saved to host' : 'Unsaved changes';
      if (!unchanged) sshEditorAutosaveTimer = setTimeout(() => saveSshEditorFile().catch(() => {}), 900);
    } catch (error) {
      editorState.dirty = true;
      if (state.sshEditor === editorState) els.sshEditorStatus.textContent = error.message || 'Save failed';
      throw error;
    } finally {
      editorState.saving = false;
      if (state.sshEditor === editorState) els.sshEditorSaveButton.disabled = !session.connected;
    }
  })();
  sshEditorSavePromise = operation;
  return operation.finally(() => {
    if (sshEditorSavePromise === operation) sshEditorSavePromise = null;
  });
}

function resolveShellCdTarget(rawTarget, session) {
  const source = String(rawTarget || '').trim().replace(/^--\s+/, '');
  const currentPath = String(session?.pendingDirectoryCandidate || session?.currentDirectory || session?.homeDirectory || '').trim();
  const homePath = String(session?.homeDirectory || '').trim();
  const previousPath = String(session?.previousDirectory || '').trim();

  if (!source || source === '~') return homePath || currentPath;
  if (source === '-') return previousPath;
  if (source.startsWith('/')) return normalizeRemoteShellPath(source);
  if (source === '~/') return homePath || currentPath;
  if (source.startsWith('~/')) {
    const relative = source.slice(2);
    return joinRemoteShellPath(homePath || currentPath || '.', relative);
  }
  if (source.startsWith('~')) return '';
  if (!currentPath) return '';
  return joinRemoteShellPath(currentPath, source);
}

function trackShellCommand(command, session) {
  if (!session) return;
  const raw = String(command || '').trim();
  if (!raw) return;

  session.awaitingPwd = /^pwd(?:\s|$)/.test(raw);
  const cdMatch = raw.match(/^cd(?:\s+(.*))?$/);
  if (!cdMatch) {
    renderSshUploadPanel(session);
    return;
  }

  const rawTarget = stripShellQuotes(String(cdMatch[1] || '').replace(/^--\s+/, ''));
  const nextDirectory = resolveShellCdTarget(rawTarget, session);
  if (nextDirectory) session.pendingDirectoryCandidate = normalizeRemoteShellPath(nextDirectory);
  renderSshUploadPanel(session);
}

function trackTerminalInputChunk(input, sessionId = state.activeTerminalSessionId) {
  const terminalSession = getTerminalSessionById(sessionId) || getTerminalSession();
  if (!terminalSession) return;

  const chunk = String(input || '');
  for (const char of chunk) {
    if (char === '\u0003') {
      terminalSession.commandBuffer = '';
      terminalSession.pendingDirectoryCandidate = '';
      terminalSession.awaitingPwd = false;
      continue;
    }
    if (char === '\u0015') {
      terminalSession.commandBuffer = '';
      continue;
    }
    if (char === '\u007f' || char === '\b') {
      terminalSession.commandBuffer = String(terminalSession.commandBuffer || '').slice(0, -1);
      continue;
    }
    if (char === '\r' || char === '\n') {
      const command = String(terminalSession.commandBuffer || '');
      terminalSession.commandBuffer = '';
      trackShellCommand(command, terminalSession);
      continue;
    }
    if (char >= ' ') terminalSession.commandBuffer = `${terminalSession.commandBuffer || ''}${char}`;
  }
}

function promptPathTokenFromLine(line = '') {
  const prompt = String(line || '').trimEnd();
  if (!prompt) return '';
  let match = prompt.match(/^\[[^\]\r\n]+?\s+([^\]\r\n]+)\]\s*[#$]\s*$/);
  if (match?.[1]) return match[1].trim();
  match = prompt.match(/^[A-Za-z0-9_.-]+@[\w.-]+:(~?[^\r\n#$]*)[#$]\s*$/);
  if (match?.[1]) return match[1].trim();
  match = prompt.match(/^[A-Za-z0-9_.-]+@[\w.-]+\s+(~?[^\r\n#$]*)[#$]\s*$/);
  if (match?.[1]) return match[1].trim();
  return '';
}

function reconcilePromptPath(session, promptToken = '') {
  if (!session) return;
  const token = String(promptToken || '').trim();
  if (!token) return;

  if (token.startsWith('/') || token.startsWith('~/') || token === '~') {
    const resolved = token === '~' ? session.homeDirectory : resolveShellCdTarget(token, session);
    if (resolved) setTerminalSessionDirectory(session, resolved);
    session.pendingDirectoryCandidate = '';
    return;
  }

  const pendingDirectory = String(session.pendingDirectoryCandidate || '');
  if (pendingDirectory && remoteShellBaseName(pendingDirectory) === token) {
    setTerminalSessionDirectory(session, pendingDirectory);
    session.pendingDirectoryCandidate = '';
    return;
  }

  const currentDirectory = String(session.currentDirectory || '');
  if (currentDirectory && remoteShellBaseName(currentDirectory) === token) {
    session.pendingDirectoryCandidate = '';
    renderSshUploadPanel(session);
    return;
  }

  if (pendingDirectory) {
    session.pendingDirectoryCandidate = '';
    renderSshUploadPanel(session);
  }
}

function syncTerminalDirectoryFromOutput(visibleText, session) {
  if (!session) return;
  const lines = String(visibleText || '')
    .split('\n')
    .map((line) => line.replace(/\r/g, '').trim())
    .filter(Boolean);

  for (const line of lines.slice(-8)) {
    if (session.awaitingPwd && line.startsWith('/')) {
      setTerminalSessionDirectory(session, line);
      session.awaitingPwd = false;
      session.pendingDirectoryCandidate = '';
      break;
    }
  }

  const promptToken = promptPathTokenFromLine(lines[lines.length - 1] || '');
  if (promptToken && session.directoryPromptMarkerSeen) {
    session.directoryPromptMarkerSeen = false;
    return;
  }
  if (promptToken) reconcilePromptPath(session, promptToken);
}

function consumeTerminalDirectoryMarkers(rawText, session) {
  if (!session) return false;
  let buffer = `${session.directoryMarkerBuffer || ''}${String(rawText || '')}`.slice(-2048);
  const markerPattern = /\x1b\]1337;DeployerXPwd=([^\x07\x1b\r\n]+)(?:\x07|\x1b\\)/g;
  let match;
  let consumedUntil = 0;
  while ((match = markerPattern.exec(buffer))) {
    consumedUntil = markerPattern.lastIndex;
    const directory = normalizeRemoteShellPath(match[1]);
    if (directory) {
      session.pendingDirectoryCandidate = '';
      session.awaitingPwd = false;
      session.directoryPromptMarkerSeen = true;
      setTerminalSessionDirectory(session, directory);
    }
  }
  session.directoryMarkerBuffer = consumedUntil ? buffer.slice(consumedUntil) : buffer.slice(-512);
  return consumedUntil > 0;
}

async function ensureTerminalHomeDirectory(sessionId = state.activeTerminalSessionId) {
  const terminalSession = getTerminalSessionById(sessionId) || getTerminalSession();
  if (state.setup.mode === 'local' && !activeWorkspaceCanUseServer('server.files.read', terminalSession?.projectId)) return '';
  if (!terminalSession?.sessionId || terminalSession.homeDirectory) return terminalSession?.homeDirectory || '';
  let response;
  try {
    response = await window.deployerx.getTerminalHomeDirectory(terminalSession.sessionId);
  } catch (error) {
    if (!terminalSession.connected || /unable to exec|no response from server|channel.*(?:closed|close)/i.test(String(error?.message || error))) return '';
    throw error;
  }
  const homeDirectory = normalizeRemoteShellPath(response?.path || '');
  if (!homeDirectory) return '';
  setTerminalSessionDirectory(terminalSession, homeDirectory, { setHome: true });
  return homeDirectory;
}

function applyTerminalSessionToState(projectId) {
  const terminalSession = getTerminalSession(projectId);
  state.activeTerminalSessionId = terminalSession?.sessionId || null;
  state.terminalConnected = Boolean(terminalSession?.connected);
  state.pendingTerminalInput = terminalSession?.pendingInput || '';
  state.terminalOutputBuffer = terminalSession?.outputBuffer || '';
}

function renderVisibleTerminalSession(session = getTerminalSession()) {
  if (!session) clearTerminalPanes();
  renderTerminalTabs(session?.projectId);
}

function renderTerminalTabs(projectId = state.activeProject?.id) {
  if (!els.terminalTabs || !els.terminalNewTabButton) return;
  if (projectId && state.activeProject?.id !== projectId) return;
  const tabs = getTerminalTabs(projectId);
  const activeTabId = projectId ? state.activeTerminalTabIds[projectId] : '';
  const activeSession = getTerminalSession(projectId);
  terminalFonts.setConnected(Boolean(activeSession?.connected));
  syncTerminalPanes(tabs?.length ? tabs : null, activeSession);
  els.terminalTabs.replaceChildren();
  const files = getFtpSessions(projectId).filter(file => file.protocol).sort((a, b) => a.tabId - b.tabId);
  const fileView = state.activeProjectTab === 'ftp';
  const hasShell = Boolean(state.activeProject?.ssh?.host);

  for (const session of tabs || []) {
    const tab = document.createElement('div');
    const isActive = !fileView && session.tabId === activeTabId;
    const isConnecting = Boolean(session.sessionId && !session.connected);
    const displayLabel = terminalTabDisplayLabel(session);
    tab.className = `terminal-tab${isActive ? ' active' : ''}${session.connected || session.mcpSessionId ? ' connected' : ''}${isConnecting ? ' connecting' : ''}`;
    tab.dataset.terminalTabId = session.tabId;
    const isRenaming = state.terminalTabRename?.projectId === projectId && state.terminalTabRename.tabId === session.tabId;
    tab.innerHTML = `
      <button class="terminal-tab-select" type="button" role="tab" aria-controls="terminal" aria-haspopup="menu" aria-selected="${isActive}" tabindex="${isActive ? '0' : '-1'}" title="${escapeHtml(state.activeProject?.name || 'Host')} · ${escapeHtml(displayLabel)} · ${session.readOnly ? escapeHtml(session.status) + ' · Read only' : 'Double-click to rename'}" data-terminal-tab-select="${escapeHtml(session.tabId)}">
        <span class="terminal-tab-status" aria-hidden="true">${icon(session.readOnly ? 'cpu' : 'terminal')}</span>
        <span class="terminal-tab-label${isRenaming ? ' terminal-tab-rename-label' : ''}"${isRenaming ? ` contenteditable="plaintext-only" role="textbox" aria-label="Terminal name" data-terminal-tab-rename-input="${escapeHtml(session.tabId)}"` : ` data-terminal-tab-rename="${escapeHtml(session.tabId)}"`}>${escapeHtml(isRenaming ? session.label || '' : displayLabel)}</span>
      </button>
      <button class="terminal-tab-close" type="button" aria-label="${session.pinned ? 'Unpin' : 'Close'} ${escapeHtml(displayLabel)}" title="${session.pinned ? 'Unpin' : 'Close'} ${escapeHtml(displayLabel)}" data-terminal-tab-${session.pinned ? 'unpin' : 'close'}="${escapeHtml(session.tabId)}">
        ${icon(session.pinned ? 'pin' : 'x')}
      </button>`;
    if (hasShell) els.terminalTabs.appendChild(tab);
    for (const file of files) {
      if (file.terminalTabId === session.tabId) {
        els.terminalTabs.appendChild(fileTabElement(file, session.label, fileView && file === getFtpSession(projectId)));
      }
    }
  }

  for (const file of files) {
    if (!file.terminalTabId) {
      els.terminalTabs.appendChild(fileTabElement(file, state.activeProject.name, fileView && file === getFtpSession(projectId)));
    }
  }
  const target = state.activeProject?.name;
  els.terminalTabs.setAttribute('aria-label', target ? 'Sessions on ' + target : 'Server sessions');
  els.terminalNewTabButton.hidden = !hasShell;
  const newTerminal = target ? 'New terminal on ' + target : 'New terminal';
  els.terminalNewTabButton.title = newTerminal;
  els.terminalNewTabButton.setAttribute('aria-label', newTerminal);
  els.terminalNewTabButton.disabled = !projectId
    || isRdpProject()
    || !activeWorkspaceCanUseServer('server.terminal.open', projectId);
  els.terminalTabs.querySelector('.terminal-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const renameLabel = els.terminalTabs.querySelector('[data-terminal-tab-rename-input]');
  if (renameLabel) requestAnimationFrame(() => {
    renameLabel.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(renameLabel);
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
}

function activateTerminalTab(tabId, { focus = true } = {}) {
  const projectId = state.activeProject?.id;
  const session = getTerminalTabs(projectId)?.find((item) => item.tabId === tabId);
  if (!session) return;
  if (state.activeTerminalTabIds[projectId] === session.tabId) return;
  state.activeTerminalTabIds[projectId] = session.tabId;
  applyTerminalSessionToState(projectId);
  renderVisibleTerminalSession(session);
  renderDetailsSummary(state.activeProject, session);
  updateTerminalStatus(session.status || (session.connected ? 'Connected' : 'Not connected'), session.connected);
  if (session.connected && session.sessionId) {
    if (!session.homeDirectory) ensureTerminalHomeDirectory(session.sessionId).catch(() => {});
    else refreshSshDirectory(session).catch(() => {});
  }
  restoreTerminalInteraction({ focus });
}

async function openNewTerminalTab(source = null, { confirmSingle = false } = {}) {
  const project = state.activeProject;
  const projectId = project?.id;
  if (!projectId || isRdpProject()) return;
  cancelTerminalTabClick();
  const user = source?.sshUserId && project.ssh?.users?.find((item) => item.id === source.sshUserId);
  const session = createTerminalTabSession(projectId, { startupDirectory: user ? source.currentDirectory : '' });
  const tabs = getTerminalTabs(projectId) || (state.terminalSessions[projectId] = []);
  // The tab and its footer show progress without covering the other open sessions.
  session.connectInline = tabs.length > 0 || state.activeProjectTab === 'ftp';
  tabs.push(session);
  activateTerminalTab(session.tabId);
  if (state.activeProjectTab === 'ftp') setProjectTab('ssh');
  await connectTerminal(user ? terminalConnectionProject(project, user) : project, session, { confirmSingle, newTab: true });
}

function toggleTerminalPin(tabId) {
  const tabs = getTerminalTabs();
  const session = tabs?.find((item) => item.tabId === tabId);
  if (!session) return;
  session.pinned = !session.pinned;
  tabs.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  saveTerminalTabNames(session.projectId, tabs);
  renderTerminalTabs();
  els.terminalTabs.querySelector(`[data-terminal-tab-select="${CSS.escape(tabId)}"]`)?.focus();
}

function terminalCloseTargets(tabs, tabId, mode) {
  const index = tabs?.findIndex((session) => session.tabId === tabId) ?? -1;
  if (index < 0) return [];
  if (mode === 'single') return [tabs[index]];
  return tabs.filter((tab, i) => !tab.pinned && !tab.readOnly && (mode === 'right' ? i > index : i !== index));
}

function showTerminalTabMenu(event, tabId) {
  const tabs = getTerminalTabs();
  const session = tabs?.find((item) => item.tabId === tabId);
  if (!session) return;
  cancelTerminalTabClick();
  const closeItem = (label, mode, icon) => ({
    label, icon, separator: mode === 'single',
    disabled: !terminalCloseTargets(tabs, tabId, mode).length,
    action: () => closeTerminalTab(tabId, mode)
  });
  showContextMenuItems(event, [
    { label: 'Duplicate', icon: 'copy', disabled: session.readOnly || els.terminalNewTabButton.disabled, action: () => openNewTerminalTab(session) },
    { label: session.pinned ? 'Unpin' : 'Pin', icon: 'pin', action: () => toggleTerminalPin(tabId) },
    { label: 'Rename', icon: 'edit', disabled: session.readOnly, action: () => startTerminalTabRename(tabId) },
    closeItem('Close', 'single', 'x'),
    closeItem('Close other tabs', 'others', 'close-others'),
    closeItem('Close tabs to the right', 'right', 'close-right')
  ]);
  event.target.closest('.terminal-tab').querySelector('[role="tab"]').setAttribute('aria-expanded', 'true');
  els.ftpContextMenu.querySelector('button:enabled')?.focus({ preventScroll: true });
}

async function closeTerminalTab(tabId, mode = 'single', { keepHostOpen = false } = {}) {
  const projectId = state.activeProject?.id;
  const tabs = getTerminalTabs(projectId);
  const targets = terminalCloseTargets(tabs, tabId, mode);
  if (!targets.length) return;
  const live = targets.filter(tab => tab.sessionId || tab.mcpSessionId)
    .map(session => ({ session, sessionId: session.sessionId, mcpSessionId: session.mcpSessionId }));
  if (live.length) {
    const ok = await confirmDangerousAction(
      targets.length === 1 ? `Close ${targets[0].label || 'this terminal'}?` : `Close ${targets.length} terminal tabs?`,
      targets.length === 1 ? 'Running commands in this terminal session will be stopped.' : 'Running commands in these terminal sessions will be stopped.',
      targets.length === 1 ? 'Close terminal' : 'Close tabs'
    );
    if (!ok || tabs !== getTerminalTabs(projectId)) return;
    for (const { session, sessionId, mcpSessionId } of live) {
      // A completed agent tab may have been reused while the confirmation was open.
      if (mcpSessionId) {
        if (session.mcpSessionId === mcpSessionId) await window.deployerx.stopMcpSession(mcpSessionId);
        if (session.mcpSessionId && session.mcpSessionId !== mcpSessionId) return;
        continue;
      }
      if (!session.sessionId) continue;
      if (session.sessionId !== sessionId) return;
      await window.deployerx.stopTerminal(session.sessionId);
      removeTerminalSessionRegistration(sessionId);
    }
  }

  if (tabs !== getTerminalTabs(projectId)) return;
  // The terminal only determines the file tab's position. Its transport belongs to the server.
  for (const file of getFtpSessions(projectId)) {
    if (targets.some(tab => tab.tabId === file.terminalTabId)) file.terminalTabId = '';
  }
  const activeIndex = tabs.findIndex((tab) => tab.tabId === state.activeTerminalTabIds[projectId]);
  const wasActive = targets.includes(tabs[activeIndex]);
  for (const session of targets) {
    const index = tabs.indexOf(session);
    if (index >= 0) tabs.splice(index, 1);
    disposeTerminalPane(session);
  }
  if (!tabs.length) {
    const files = getFtpSessions(projectId).find(file => file.connected || file.connectingId);
    if (!files && !keepHostOpen) state.openServerIds.delete(projectId);
    state.terminalTabCounters[projectId] = 0;
    delete state.activeTerminalTabIds[projectId];
    if (state.activeProject?.id === projectId) {
      applyTerminalSessionToState(projectId);
      updateTerminalStatus('Not connected', false);
      if (state.currentView === 'project' && state.activeProjectTab === 'ssh') {
        if (files) activateFileTab(files);
        else if (!keepHostOpen) showView('servers');
      }
    } else renderProjects();
    return;
  }
  renumberTerminalTabs(projectId, tabs);
  if (!wasActive || state.activeProject?.id !== projectId) {
    renderTerminalTabs(projectId);
    renderProjects();
    return;
  }
  activateTerminalTab(mode === 'single' ? tabs[Math.min(activeIndex, tabs.length - 1)].tabId : tabId);
}

function removeTerminalSessionRegistration(sessionId) {
  if (!sessionId) return;
  delete state.terminalSessionProjectIds[sessionId];
}

async function disconnectProjectConnections(projectId, { bestEffort = true } = {}) {
  if (state.rdpProjectId === projectId && (state.rdpSessionId || state.rdpStatus === 'connecting')) {
    await disconnectRdp({ confirm: false });
  }

  const terminalSessions = getTerminalTabs(projectId);
  for (const terminalSession of terminalSessions || []) {
    const { sessionId, mcpSessionId } = terminalSession;
    if (!sessionId && !mcpSessionId) continue;
    try {
      if (mcpSessionId) await window.deployerx.stopMcpSession(mcpSessionId);
      else await window.deployerx.stopTerminal(sessionId);
    } catch (error) {
      if (!bestEffort) throw error;
    }
    removeTerminalSessionRegistration(sessionId);
  }

  for (const ftpSession of getFtpSessions(projectId)) {
    if (!ftpSession.sessionId && !ftpSession.connectingId) continue;
    try {
      await window.deployerx.ftpDisconnect(ftpSession.sessionId || ftpSession.connectingId);
    } catch (error) {
      if (!bestEffort) throw error;
    }
  }

  if (projectId) {
    for (const session of terminalSessions || []) disposeTerminalPane(session);
    state.terminalTabCounters[projectId] = 0;
    delete state.terminalSessions[projectId];
    delete state.activeTerminalTabIds[projectId];
    state.ftpSessions[projectId] = [blankFtpSession(projectId)];
  }

  if (state.activeProject?.id === projectId) {
    applyTerminalSessionToState(projectId);
    applyFtpSessionToState(projectId);
  }
}

async function disconnectAllProjectConnections() {
  const projectIds = [...new Set([...Object.keys(state.terminalSessions), ...Object.keys(state.ftpSessions), state.rdpProjectId].filter(Boolean))];
  await Promise.all(projectIds.map((projectId) => disconnectProjectConnections(projectId)));
  await stopServerMonitoring();
}

const SERVER_TYPE_ICONS = Object.freeze({
  ubuntu: { icon: 'os-ubuntu', label: 'Ubuntu' },
  centos: { icon: 'os-centos', label: 'CentOS' },
  almalinux: { icon: 'os-almalinux', label: 'AlmaLinux' },
  rocky: { icon: 'os-rocky', label: 'Rocky Linux' },
  rhel: { icon: 'os-redhat', label: 'Red Hat Enterprise Linux' },
  debian: { icon: 'os-debian', label: 'Debian' },
  custom: { icon: 'server', label: 'Custom Linux' },
  vnc: { icon: 'os-windows', label: 'Windows' },
  rdp: { icon: 'os-windows', label: 'Windows' },
});

terminalFonts.bind(document.getElementById('terminalFontFamily'), document.getElementById('terminalFontSize'));
const dropdowns = initializeDropdowns(icon, {
  terminalFontFamily: { onOpen: terminalFonts.loadFonts },
  topWorkspaceSelect: { id: 'topWorkspace', icon: 'dashboard', onOpen: closeTopNotificationsMenu },
  workspaceSetupSelect: { id: 'workspaceSetup', icon: 'dashboard' },
  modalProjectGroup: {
    icon: 'users',
    action: { label: 'New group', run: () => openServerGroupModal({ selectOnSave: true }) }
  },
  modalServerType: { icon: value => SERVER_TYPE_ICONS[value]?.icon || 'server' },
  modalAuthType: { icon: 'key' }
});

const els = {
  startupLoader: document.getElementById('startupLoader'),
  startupAppVersion: document.getElementById('startupAppVersion'),
  appShell: document.querySelector('.app-shell'),
  setupModal: document.getElementById('setupModal'),
  authPanel: document.getElementById('authPanel'),
  firebaseConfigWarning: document.getElementById('firebaseConfigWarning'),
  chooseFirebaseConfig: document.getElementById('chooseFirebaseConfig'),
  emailVerificationNotice: document.getElementById('emailVerificationNotice'),
  emailVerificationCopy: document.getElementById('emailVerificationCopy'),
  resendVerificationButton: document.getElementById('resendVerificationButton'),
  verificationLogoutButton: document.getElementById('verificationLogoutButton'),
  loginTabButton: document.getElementById('loginTabButton'),
  registerTabButton: document.getElementById('registerTabButton'),
  authForm: document.getElementById('authForm'),
  signupNameFields: document.getElementById('signupNameFields'),
  authFirstName: document.getElementById('authFirstName'),
  authLastName: document.getElementById('authLastName'),
  authEmail: document.getElementById('authEmail'),
  authPassword: document.getElementById('authPassword'),
  confirmPasswordField: document.getElementById('confirmPasswordField'),
  authConfirmPassword: document.getElementById('authConfirmPassword'),
  authSubmitButton: document.getElementById('authSubmitButton'),
  googleLoginButton: document.getElementById('googleLoginButton'),
  forgotPasswordButton: document.getElementById('forgotPasswordButton'),
  continueWithoutLoginButton: document.getElementById('continueWithoutLoginButton'),
  authFooterText: document.getElementById('authFooterText'),
  authFooterSwitchButton: document.getElementById('authFooterSwitchButton'),
  workspaceSetupPanel: document.getElementById('workspaceSetupPanel'),
  workspaceSetupCopy: document.getElementById('workspaceSetupCopy'),
  workspaceSetupSelect: document.getElementById('workspaceSetupSelect'),
  workspaceSetupButton: document.getElementById('workspaceSetupButton'),
  workspaceCreatePanel: document.getElementById('workspaceCreatePanel'),
  workspaceCreateForm: document.getElementById('workspaceCreateForm'),
  workspaceCreateName: document.getElementById('workspaceCreateName'),
  workspaceCreateButton: document.getElementById('workspaceCreateButton'),
  workspaceCreateBackButton: document.getElementById('workspaceCreateBackButton'),
  workspaceCreateLogoutButton: document.getElementById('workspaceCreateLogoutButton'),
  workspaceContinueButton: document.getElementById('workspaceContinueButton'),
  workspaceLogoutButton: document.getElementById('workspaceLogoutButton'),
  dashboardView: document.getElementById('dashboardView'),
  serverMonitoringView: document.getElementById('serverMonitoringView'),
  serverMonitoringEmpty: document.getElementById('serverMonitoringEmpty'),
  serverMonitoringBoard: document.getElementById('serverMonitoringBoard'),
  serverMonitoringStatus: document.getElementById('serverMonitoringStatus'),
  serverMonitoringReadiness: document.getElementById('serverMonitoringReadiness'),
  monitorConnecting: document.getElementById('monitorConnecting'),
  monitorNeedsSsh: document.getElementById('monitorNeedsSsh'),
  monitorNeedsAttention: document.getElementById('monitorNeedsAttention'),
  serverMonitoringAllButton: document.getElementById('serverMonitoringAllButton'),
  serverMonitoringByGroupButton: document.getElementById('serverMonitoringByGroupButton'),
  serverMonitoringFullscreenButton: document.getElementById('serverMonitoringFullscreenButton'),
  serverMonitoringConnectAllButton: document.getElementById('serverMonitoringConnectAllButton'),
  serversView: document.getElementById('serversView'),
  serverTabStrip: document.getElementById('serverTabStrip'),
  connectedServerTabs: document.getElementById('connectedServerTabs'),
  hostPickerButton: document.getElementById('hostPickerButton'),
  hostPicker: document.getElementById('hostPicker'),
  hostPickerSearch: document.getElementById('hostPickerSearch'),
  hostPickerNew: document.getElementById('hostPickerNew'),
  hostPickerStatus: document.getElementById('hostPickerStatus'),
  hostPickerResults: document.getElementById('hostPickerResults'),
  projectView: document.getElementById('projectView'),
  sshFileView: document.getElementById('sshFileView'),
  profileView: document.getElementById('profileView'),
  teamView: document.getElementById('teamView'),
  projectGrid: document.getElementById('projectGrid'),
  topWorkspaceSelect: document.getElementById('topWorkspaceSelect'),
  topWorkspaceButton: document.getElementById('topWorkspaceButton'),
  topNotificationsButton: document.getElementById('topNotificationsButton'),
  topNotificationsDropdown: document.getElementById('topNotificationsDropdown'),
  topNotificationsMenu: document.getElementById('topNotificationsMenu'),
  topNotificationsBadge: document.getElementById('topNotificationsBadge'),
  notificationList: document.getElementById('notificationList'),
  notificationAnnouncement: document.getElementById('notificationAnnouncement'),
  notificationPreferences: document.getElementById('notificationPreferences'),
  topUpdateButton: document.getElementById('topUpdateButton'),
  topUpdateButtonLabel: document.getElementById('topUpdateButtonLabel'),
  topProfileDropdown: document.getElementById('topProfileDropdown'),
  topProfileButton: document.getElementById('topProfileButton'),
  topProfileInitial: document.getElementById('topProfileInitial'),
  topProfileMenu: document.getElementById('topProfileMenu'),
  topProfileMenuButton: document.getElementById('topProfileMenuButton'),
  topProfileLogoutButton: document.getElementById('topProfileLogoutButton'),
  serversButton: document.getElementById('serversButton'),
  goOnlineButton: document.getElementById('goOnlineButton'),
  profileOfflineContent: document.getElementById('profileOfflineContent'),
  profileAccountContent: document.getElementById('profileAccountContent'),
  accountSettings: document.getElementById('accountSettings'),
  profileBackButton: document.getElementById('profileBackButton'),
  profilePageAvatar: document.getElementById('profilePageAvatar'),
  profilePageName: document.getElementById('profilePageName'),
  profilePageEmail: document.getElementById('profilePageEmail'),
  profilePageVerificationStatus: document.getElementById('profilePageVerificationStatus'),
  profilePageNameInput: document.getElementById('profilePageNameInput'),
  profileLastName: document.getElementById('profileLastName'),
  profilePageEmailInput: document.getElementById('profilePageEmailInput'),
  profilePageSaveButton: document.getElementById('profilePageSaveButton'),
  profilePageLogoutButton: document.getElementById('profilePageLogoutButton'),
  profileCurrentPassword: document.getElementById('profileCurrentPassword'),
  profileNewPassword: document.getElementById('profileNewPassword'),
  profileConfirmPassword: document.getElementById('profileConfirmPassword'),
  profilePageChangePasswordButton: document.getElementById('profilePageChangePasswordButton'),
  settingsImportHosts: document.getElementById('settingsImportHosts'),
  settingsExportHosts: document.getElementById('settingsExportHosts'),
  dashboardStatsGrid: document.getElementById('dashboardStatsGrid'),
  dashboardProtocols: document.getElementById('dashboardProtocols'),
  dashboardRecentActivity: document.getElementById('dashboardRecentActivity'),
  activeProjectName: document.getElementById('activeProjectName'),
  projectSshTab: document.getElementById('projectSshTab'),
  projectFtpTab: document.getElementById('projectFtpTab'),
  projectSshStatus: document.getElementById('projectSshStatus'),
  rdpWorkspace: document.getElementById('rdpWorkspace'),
  rdpViewport: document.getElementById('rdpViewport'),
  rdpCanvas: document.getElementById('rdpCanvas'),
  vncCanvas: document.getElementById('vncCanvas'),
  vncDisplaySelector: document.getElementById('vncDisplaySelector'),
  rdpToolbarLabel: document.getElementById('rdpToolbarLabel'),
  rdpToolbarStatus: document.getElementById('rdpToolbarStatus'),
  rdpConnectPanel: document.getElementById('rdpConnectPanel'),
  rdpConnectTitle: document.getElementById('rdpConnectTitle'),
  rdpConnectHint: document.getElementById('rdpConnectHint'),
  connectRdpButton: document.getElementById('connectRdpButton'),
  connectRdpLabel: document.getElementById('connectRdpLabel'),
  rdpHeaderFullscreenButton: document.getElementById('rdpHeaderFullscreenButton'),
  rdpFullscreenButton: document.getElementById('rdpFullscreenButton'),
  sshWorkspace: document.getElementById('sshWorkspace'),
  ftpWorkspace: document.getElementById('ftpWorkspace'),
  ftpLocalStatus: document.getElementById('ftpLocalStatus'),
  ftpLocalFilter: document.getElementById('ftpLocalFilter'),
  ftpLocalPathInput: document.getElementById('ftpLocalPathInput'),
  ftpLocalPathPickerButton: document.getElementById('ftpLocalPathPickerButton'),
  ftpLocalBackButton: document.getElementById('ftpLocalBackButton'),
  ftpLocalForwardButton: document.getElementById('ftpLocalForwardButton'),
  ftpLocalBrowser: document.getElementById('ftpLocalBrowser'),
  ftpLocalFileList: document.getElementById('ftpLocalFileList'),
  ftpStatus: document.getElementById('ftpStatus'),
  ftpRemoteFilter: document.getElementById('ftpRemoteFilter'),
  connectFtpButton: document.getElementById('connectFtpButton'),
  disconnectFtpButton: document.getElementById('disconnectFtpButton'),
  ftpPathInput: document.getElementById('ftpPathInput'),
  ftpBackButton: document.getElementById('ftpBackButton'),
  ftpForwardButton: document.getElementById('ftpForwardButton'),
  ftpRemoteBrowser: document.getElementById('ftpRemoteBrowser'),
  ftpFileList: document.getElementById('ftpFileList'),
  fileActivity: document.getElementById('fileActivity'),
  ftpContextMenu: document.getElementById('ftpContextMenu'),
  terminalProjectLabel: document.getElementById('terminalProjectLabel'),
  terminalStatus: document.getElementById('terminalStatus'),
  detailsSummary: document.getElementById('detailsSummary'),
  editProjectButton: document.getElementById('editProjectButton'),
  deleteProjectButton: document.getElementById('deleteProjectButton'),
  emergencyStopButton: document.getElementById('emergencyStopButton'),
  connectTerminalButton: document.getElementById('connectTerminalButton'),
  terminalConnectOverlay: document.getElementById('terminalConnectOverlay'),
  terminalTabs: document.getElementById('terminalTabs'),
  terminalNewTabButton: document.getElementById('terminalNewTabButton'),
  disconnectTerminalButton: document.getElementById('disconnectTerminalButton'),
  directoryRailToggle: document.getElementById('directoryRailToggle'),
  terminal: document.getElementById('terminal'),
  projectModal: document.getElementById('projectModal'),
  projectModalForm: document.getElementById('projectModalForm'),
  projectModalTitle: document.getElementById('projectModalTitle'),
  projectModalSubtitle: document.getElementById('projectModalSubtitle'),
  projectModalCloseButton: document.getElementById('projectModalCloseButton'),
  projectModalCancelButton: document.getElementById('projectModalCancelButton'),
  projectModalBackButton: document.getElementById('projectModalBackButton'),
  projectModalNextButton: document.getElementById('projectModalNextButton'),
  projectModalSaveButton: document.getElementById('projectModalSaveButton'),
  projectModalStepButtons: Array.from(document.querySelectorAll('[data-project-step-button]')),
  projectModalStepPanels: Array.from(document.querySelectorAll('[data-project-step-panel]')),
  modalProjectName: document.getElementById('modalProjectName'),
  modalProjectGroup: document.getElementById('modalProjectGroup'),
  modalProjectGroupButton: document.getElementById('modalProjectGroupButton'),
  modalServerType: document.getElementById('modalServerType'),
  modalServerTypeButton: document.getElementById('modalServerTypeButton'),
  modalProxyMode: document.getElementById('modalProxyMode'),
  modalProxyVpnProfileField: document.getElementById('modalProxyVpnProfileField'),
  modalProxyVpnProfile: document.getElementById('modalProxyVpnProfile'),
  modalProxyVpnProfileHelp: document.getElementById('modalProxyVpnProfileHelp'),
  modalRefreshVpnProfilesButton: document.getElementById('modalRefreshVpnProfilesButton'),
  modalProxyVpnActions: document.getElementById('modalProxyVpnActions'),
  modalProxyHostField: document.getElementById('modalProxyHostField'),
  modalProxyHost: document.getElementById('modalProxyHost'),
  modalProxyPortField: document.getElementById('modalProxyPortField'),
  modalProxyPort: document.getElementById('modalProxyPort'),
  modalProxyUsernameField: document.getElementById('modalProxyUsernameField'),
  modalProxyUsername: document.getElementById('modalProxyUsername'),
  modalProxyPasswordField: document.getElementById('modalProxyPasswordField'),
  modalProxyPassword: document.getElementById('modalProxyPassword'),
  modalProxyWindowsOnlyNotice: document.getElementById('modalProxyWindowsOnlyNotice'),
  modalSshHost: document.getElementById('modalSshHost'),
  modalSshPort: document.getElementById('modalSshPort'),
  modalSshUserTabs: document.getElementById('modalSshUserTabs'),
  modalAddSshUserButton: document.getElementById('modalAddSshUserButton'),
  modalRemoveSshUserButton: document.getElementById('modalRemoveSshUserButton'),
  modalDefaultSshUserButton: document.getElementById('modalDefaultSshUserButton'),
  modalSshUserEditorTitle: document.getElementById('modalSshUserEditorTitle'),
  modalSshUserEditorStatus: document.getElementById('modalSshUserEditorStatus'),
  modalSshUsername: document.getElementById('modalSshUsername'),
  modalAuthType: document.getElementById('modalAuthType'),
  modalSshPassword: document.getElementById('modalSshPassword'),
  modalPrivateKey: document.getElementById('modalPrivateKey'),
  modalKeyPassphrase: document.getElementById('modalKeyPassphrase'),
  modalPasswordField: document.getElementById('modalPasswordField'),
  modalKeyFields: document.getElementById('modalKeyFields'),
  modalSelectKeyButton: document.getElementById('modalSelectKeyButton'),
  modalSshFields: document.getElementById('modalSshFields'),
  modalRdpFields: document.getElementById('modalRdpFields'),
  modalWindowsProtocol: document.getElementById('modalWindowsProtocol'),
  modalWindowsProtocolControl: document.getElementById('modalWindowsProtocolControl'),
  modalWindowsConnectionHeading: document.getElementById('modalWindowsConnectionHeading'),
  modalWindowsConnectionDescription: document.getElementById('modalWindowsConnectionDescription'),
  modalWindowsHostLabel: document.getElementById('modalWindowsHostLabel'),
  modalWindowsUsernameLabel: document.getElementById('modalWindowsUsernameLabel'),
  modalWindowsPasswordLabel: document.getElementById('modalWindowsPasswordLabel'),
  modalRdpHost: document.getElementById('modalRdpHost'),
  modalRdpPort: document.getElementById('modalRdpPort'),
  modalRdpUsername: document.getElementById('modalRdpUsername'),
  modalRdpDomainField: document.getElementById('modalRdpDomainField'),
  modalRdpDomain: document.getElementById('modalRdpDomain'),
  modalRdpPassword: document.getElementById('modalRdpPassword'),
  projectConnectionStepLabel: document.getElementById('projectConnectionStepLabel'),
  modalFtpHost: document.getElementById('modalFtpHost'),
  modalFtpPort: document.getElementById('modalFtpPort'),
  modalFtpUsername: document.getElementById('modalFtpUsername'),
  modalFtpPassword: document.getElementById('modalFtpPassword'),
  modalFtpPasswordField: document.getElementById('modalFtpPasswordField'),
  modalFtpUserTabs: document.getElementById('modalFtpUserTabs'),
  modalAddFtpUserButton: document.getElementById('modalAddFtpUserButton'),
  modalRemoveFtpUserButton: document.getElementById('modalRemoveFtpUserButton'),
  modalDefaultFtpUserButton: document.getElementById('modalDefaultFtpUserButton'),
  modalFtpUserEditorTitle: document.getElementById('modalFtpUserEditorTitle'),
  modalFtpUserEditorStatus: document.getElementById('modalFtpUserEditorStatus'),
  toast: document.getElementById('toast'),
  sshDirectoryPath: document.getElementById('sshDirectoryPath'),
  sshDirectoryUpButton: document.getElementById('sshDirectoryUpButton'),
  sshDirectoryRefreshButton: document.getElementById('sshDirectoryRefreshButton'),
  sshDirectoryDownloadButton: document.getElementById('sshDirectoryDownloadButton'),
  sshDirectoryStatus: document.getElementById('sshDirectoryStatus'),
  sshDirectoryList: document.getElementById('sshDirectoryList'),
  sshEditorBackButton: document.getElementById('sshEditorBackButton'),
  sshEditorFileName: document.getElementById('sshEditorFileName'),
  sshEditorDownloadButton: document.getElementById('sshEditorDownloadButton'),
  sshEditorSaveButton: document.getElementById('sshEditorSaveButton'),
  sshEditorPath: document.getElementById('sshEditorPath'),
  sshEditorHost: document.getElementById('sshEditorHost'),
  sshEditorTextarea: document.getElementById('sshEditorTextarea'),
  sshEditorMonaco: document.getElementById('sshEditorMonaco'),
  sshEditorStatus: document.getElementById('sshEditorStatus'),
  sshUploadButton: document.getElementById('sshUploadButton'),
  sshUploadProgress: document.getElementById('sshUploadProgress'),
  sshUploadProgressFile: document.getElementById('sshUploadProgressFile'),
  sshUploadProgressPercent: document.getElementById('sshUploadProgressPercent'),
  sshUploadProgressBar: document.getElementById('sshUploadProgressBar'),
  sshUploadProgressDetail: document.getElementById('sshUploadProgressDetail'),
  sshUploadCancelButton: document.getElementById('sshUploadCancelButton'),
  exportPickerModal: document.getElementById('exportPickerModal'),
  exportPickerForm: document.getElementById('exportPickerForm'),
  exportPickerCloseButton: document.getElementById('exportPickerCloseButton'),
  exportPickerCancelButton: document.getElementById('exportPickerCancelButton'),
  exportPickerExportButton: document.getElementById('exportPickerExportButton'),
  exportPickerSearch: document.getElementById('exportPickerSearch'),
  exportPickerSelectAll: document.getElementById('exportPickerSelectAll'),
  exportPickerList: document.getElementById('exportPickerList'),
  exportPickerCount: document.getElementById('exportPickerCount'),
  terminalUserPromptModal: document.getElementById('terminalUserPromptModal'),
  terminalUserPromptForm: document.getElementById('terminalUserPromptForm'),
  terminalUserPromptTitle: document.getElementById('terminalUserPromptTitle'),
  terminalUserPromptDetail: document.getElementById('terminalUserPromptDetail'),
  terminalUserPromptList: document.getElementById('terminalUserPromptList'),
  terminalUserPromptCloseButton: document.getElementById('terminalUserPromptCloseButton'),
  terminalUserPromptCancelButton: document.getElementById('terminalUserPromptCancelButton'),
  terminalUserPromptConnectButton: document.getElementById('terminalUserPromptConnectButton'),
  confirmModal: document.getElementById('confirmModal'),
  confirmModalTitle: document.getElementById('confirmModalTitle'),
  confirmModalDetail: document.getElementById('confirmModalDetail'),
  confirmModalAddress: document.getElementById('confirmModalAddress'),
  confirmModalCancelButton: document.getElementById('confirmModalCancelButton'),
  confirmModalConfirmButton: document.getElementById('confirmModalConfirmButton'),
  confirmModalConfirmLabel: document.getElementById('confirmModalConfirmLabel'),
  teamHeaderCopy: document.getElementById('teamHeaderCopy'),
  teamOwnershipSummary: document.getElementById('teamOwnershipSummary'),
  logoutButton: document.getElementById('logoutButton'),
  settingsNav: document.querySelector('.settings-nav'),
  settingsNavItems: Array.from(document.querySelectorAll('[data-settings-tab]')),
  settingsPanels: Array.from(document.querySelectorAll('[data-settings-panel]')),
  aboutExternalLinks: Array.from(document.querySelectorAll('[data-about-external]')),
  aboutAppVersion: document.getElementById('aboutAppVersion'),
  themeToggle: document.getElementById('themeToggle'),
  terminalFontMenu: document.getElementById('terminalFontMenu'),
  settingsLoginButtons: Array.from(document.querySelectorAll('[data-settings-login]')),
  settingsWorkspaceName: document.getElementById('settingsWorkspaceName'),
  serverGroupCreateButton: document.getElementById('serverGroupCreateButton'),
  serverGroupList: document.getElementById('serverGroupList'),
  serverGroupsEmpty: document.getElementById('serverGroupsEmpty'),
  serverGroupModal: document.getElementById('serverGroupModal'),
  serverGroupForm: document.getElementById('serverGroupForm'),
  serverGroupModalTitle: document.getElementById('serverGroupModalTitle'),
  serverGroupModalSubtitle: document.getElementById('serverGroupModalSubtitle'),
  serverGroupName: document.getElementById('serverGroupName'),
  serverGroupCloseButton: document.getElementById('serverGroupCloseButton'),
  serverGroupCancelButton: document.getElementById('serverGroupCancelButton'),
  serverGroupSaveButton: document.getElementById('serverGroupSaveButton'),
  serverGroupSaveLabel: document.getElementById('serverGroupSaveLabel'),
  settingsAppVersion: document.getElementById('settingsAppVersion'),
  appUpdateStatus: document.getElementById('appUpdateStatus'),
  appUpdateDetail: document.getElementById('appUpdateDetail'),
  appUpdateMeta: document.getElementById('appUpdateMeta'),
  appUpdateCheckButton: document.getElementById('appUpdateCheckButton'),
  appUpdateRestartButton: document.getElementById('appUpdateRestartButton'),
  appUpdateOpenReleasesButton: document.getElementById('appUpdateOpenReleasesButton'),
  mcpIntegrationStatus: document.getElementById('mcpIntegrationStatus'),
  mcpIntegrationError: document.getElementById('mcpIntegrationError'),
  mcpIntegrationForm: document.getElementById('mcpIntegrationForm'),
  mcpIntegrationPort: document.getElementById('mcpIntegrationPort'),
  mcpIntegrationStartButton: document.getElementById('mcpIntegrationStartButton'),
  mcpIntegrationTestButton: document.getElementById('mcpIntegrationTestButton'),
  mcpIntegrationUrl: document.getElementById('mcpIntegrationUrl'),
  mcpIntegrationToken: document.getElementById('mcpIntegrationToken'),
  mcpIntegrationServerCount: document.getElementById('mcpIntegrationServerCount'),
  mcpToolCount: document.getElementById('mcpToolCount'),
  mcpToolList: document.getElementById('mcpToolList'),
  mcpCopyUrlButton: document.getElementById('mcpCopyUrlButton'),
  mcpCopyTokenButton: document.getElementById('mcpCopyTokenButton'),
  mcpRotateTokenButton: document.getElementById('mcpRotateTokenButton'),
  mcpDisconnectButton: document.getElementById('mcpDisconnectButton'),
  mcpCodexConfig: document.getElementById('mcpCodexConfig'),
  mcpGenericConfig: document.getElementById('mcpGenericConfig'),
  mcpCopyCodexConfigButton: document.getElementById('mcpCopyCodexConfigButton'),
  mcpCopyGenericConfigButton: document.getElementById('mcpCopyGenericConfigButton'),
  mcpClientList: document.getElementById('mcpClientList'),
  settingsImportAccountButton: document.getElementById('settingsImportAccountButton'),
  settingsExportAccountButton: document.getElementById('settingsExportAccountButton'),
  backupHistoryList: document.getElementById('backupHistoryList'),
  deleteWorkspaceButton: document.getElementById('deleteWorkspaceButton'),
  teamSelect: document.getElementById('teamSelect'),
  switchTeamButton: document.getElementById('switchTeamButton'),
  openCreateTeamButton: document.getElementById('openCreateTeamButton'),
  importLocalToCloudButton: document.getElementById('importLocalToCloudButton'),
  workspaceUserPermissionNotice: document.getElementById('workspaceUserPermissionNotice'),
  workspaceInvitesButton: document.getElementById('workspaceInvitesButton'),
  workspaceInviteCount: document.getElementById('workspaceInviteCount'),
  workspaceInvitesModal: document.getElementById('workspaceInvitesModal'),
  workspaceInvitesCloseButton: document.getElementById('workspaceInvitesCloseButton'),
  workspaceInvitesDoneButton: document.getElementById('workspaceInvitesDoneButton'),
  workspaceInvitesReceivedTab: document.getElementById('workspaceInvitesReceivedTab'),
  workspaceInvitesSentTab: document.getElementById('workspaceInvitesSentTab'),
  workspaceInvitesReceivedPanel: document.getElementById('workspaceInvitesReceivedPanel'),
  workspaceInvitesSentPanel: document.getElementById('workspaceInvitesSentPanel'),
  addWorkspaceUserButton: document.getElementById('addWorkspaceUserButton'),
  addWorkspaceUserModal: document.getElementById('addWorkspaceUserModal'),
  addWorkspaceUserForm: document.getElementById('addWorkspaceUserForm'),
  addWorkspaceUserCloseButton: document.getElementById('addWorkspaceUserCloseButton'),
  addWorkspaceUserCancelButton: document.getElementById('addWorkspaceUserCancelButton'),
  addWorkspaceUserBackButton: document.getElementById('addWorkspaceUserBackButton'),
  addWorkspaceUserNextButton: document.getElementById('addWorkspaceUserNextButton'),
  addWorkspaceUserSubmitButton: document.getElementById('addWorkspaceUserSubmitButton'),
  addWorkspaceUserStepCopy: document.getElementById('addWorkspaceUserStepCopy'),
  addWorkspaceUserSteps: document.querySelectorAll('[data-add-user-step]'),
  addWorkspaceUserStepIndicators: document.querySelectorAll('[data-add-user-step-indicator]'),
  addWorkspaceUserError: document.getElementById('addWorkspaceUserError'),
  addWorkspaceUserMethodInvite: document.getElementById('addWorkspaceUserMethodInvite'),
  addWorkspaceUserMethodCreate: document.getElementById('addWorkspaceUserMethodCreate'),
  addWorkspaceUserNameField: document.getElementById('addWorkspaceUserNameField'),
  addWorkspaceUserName: document.getElementById('addWorkspaceUserName'),
  addWorkspaceUserEmail: document.getElementById('addWorkspaceUserEmail'),
  addWorkspaceUserPasswordField: document.getElementById('addWorkspaceUserPasswordField'),
  addWorkspaceUserPassword: document.getElementById('addWorkspaceUserPassword'),
  addWorkspaceUserRole: document.getElementById('addWorkspaceUserRole'),
  addWorkspaceUserPermissions: document.getElementById('addWorkspaceUserPermissions'),
  addWorkspaceUserAllModules: document.getElementById('addWorkspaceUserAllModules'),
  addWorkspaceUserModules: document.getElementById('addWorkspaceUserModules'),
  addWorkspaceUserAllServers: document.getElementById('addWorkspaceUserAllServers'),
  addWorkspaceUserServers: document.getElementById('addWorkspaceUserServers'),
  addWorkspaceUserBlockedCommands: document.getElementById('addWorkspaceUserBlockedCommands'),
  addWorkspaceUserReview: document.getElementById('addWorkspaceUserReview'),
  teamMembersList: document.getElementById('teamMembersList'),
  workspaceUserCount: document.getElementById('workspaceUserCount'),
  workspaceRoleFilter: document.getElementById('workspaceRoleFilter'),
  workspaceRoleEmpty: document.getElementById('workspaceRoleEmpty'),
  incomingInvitesLists: document.querySelectorAll('[data-incoming-invites-list]'),
  pendingInvitesList: document.getElementById('pendingInvitesList'),
  teamCloudWarning: document.getElementById('teamCloudWarning'),
  createTeamModal: document.getElementById('createTeamModal'),
  createTeamForm: document.getElementById('createTeamForm'),
  createTeamCloseButton: document.getElementById('createTeamCloseButton'),
  createTeamCancelButton: document.getElementById('createTeamCancelButton'),
  createTeamName: document.getElementById('createTeamName')
};

const settingsDestination = document.getElementById('settingsDestination');
for (const item of els.settingsNavItems) {
  settingsDestination.add(new Option(item.textContent.trim(), item.dataset.settingsTab));
}
settingsDestination.addEventListener('change', () => setSettingsTab(settingsDestination.value));
els.settingsNav?.addEventListener('click', (event) => {
  const item = event.target.closest('[data-settings-tab]');
  if (!item || !els.settingsNav.contains(item)) return;
  setSettingsTab(item.dataset.settingsTab);
});

const STARTUP_IPC_TIMEOUT_MS = 5000;
const CLOUD_SESSION_TIMEOUT_MS = 15000;
const STARTUP_VERSION_TIMEOUT_MS = 1200;
const FTP_LOCAL_DRAG_TYPE = 'application/x-deployerx-local-paths';
const FTP_REMOTE_DRAG_TYPE = 'application/x-deployerx-remote-entry';
let ftpLocalDragDepth = 0;
let ftpRemoteDragDepth = 0;

function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(message)), ms);
    })
  ]);
}

async function hydrateStartupMetadata() {
  if (!els.startupAppVersion) return;
  els.startupAppVersion.textContent = `Version ${state.app.version}`;
  if (!window.deployerx?.getAppMetadata) return;
  try {
    const metadata = await withTimeout(
      window.deployerx.getAppMetadata(),
      STARTUP_VERSION_TIMEOUT_MS,
      'App metadata took too long to load.'
    );
    applyAppMetadata(metadata);
  } catch {
    els.startupAppVersion.textContent = `Version ${state.app.version}`;
  }
}

function applyAppUpdateState(update = {}, { announce = false } = {}) {
  const previous = state.app.updates;
  const next = normalizeAppUpdateState(update);
  state.app.updates = next;
  if (next.currentVersion) state.app.version = next.currentVersion;
  renderAppUpdateCard();
  renderTopUpdateAction();
  renderTopNotificationsMenu();
  if (next.status !== 'downloaded') document.getElementById('updateInstallDialog').close();
  if (!announce) return;
  if (next.status === 'downloaded' && previous.status !== 'downloaded' && !next.restoring) {
    promptUpdateInstall();
  } else if (next.error && next.error !== previous.error && next.availableVersion) {
    showAlert(next.error);
  } else if (next.status === 'available' && next.availableVersion !== previous.availableVersion && !next.restoring) {
    showToast('New Update Available · DeployerX ' + next.availableVersion, { category: 'updates' });
  }
}

function applyAppMetadata(metadata = {}) {
  state.app.version = String(metadata?.version || state.app.version || '0.1.0');
  if (metadata?.updates) applyAppUpdateState(metadata.updates);
  else renderAppUpdateCard();
  if (els.startupAppVersion) els.startupAppVersion.textContent = `Version ${state.app.version}`;
  if (els.aboutAppVersion) els.aboutAppVersion.textContent = `Version ${state.app.version}`;
}

async function refreshAppUpdateState() {
  if (!window.deployerx?.getUpdateState) return;
  try {
    const update = await window.deployerx.getUpdateState();
    applyAppUpdateState(update);
  } catch {}
}

function formatUpdateTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function appUpdateStatusLabel(status) {
  switch (status) {
    case 'checking':
      return 'Checking';
    case 'available':
      return 'Available';
    case 'manual-update':
      return 'Manual update';
    case 'downloading':
      return 'Downloading';
    case 'downloaded':
      return 'Ready';
    case 'up-to-date':
      return 'Up to date';
    case 'portable':
      return 'Portable build';
    case 'development':
      return 'Dev build';
    case 'unsupported':
      return 'Unsupported';
    case 'unconfigured':
      return 'Not configured';
    case 'error':
      return 'Error';
    default:
      return 'Idle';
  }
}

function appUpdateDetail(update) {
  if (update.error) return update.error;
  if (update.message) return update.message;
  if (update.status === 'manual-update' && update.availableVersion) {
    return `Version ${update.availableVersion} is available. Open Releases to download the latest setup build manually.`;
  }
  if (update.status === 'downloading' && update.availableVersion) return `Downloading version ${update.availableVersion}.`;
  if (update.status === 'downloaded' && (update.downloadedVersion || update.availableVersion)) {
    return `Version ${update.downloadedVersion || update.availableVersion} is downloaded and ready to install.`;
  }
  return 'Automatic GitHub release tracking is standing by.';
}

function renderAppUpdateCard() {
  const update = normalizeAppUpdateState(state.app.updates);
  const installedVersion = state.app.version || update.currentVersion || '0.1.0';
  if (els.settingsAppVersion) els.settingsAppVersion.textContent = `Installed version ${installedVersion}`;
  if (els.appUpdateStatus) {
    els.appUpdateStatus.textContent = appUpdateStatusLabel(update.status);
    els.appUpdateStatus.dataset.status = update.status || 'idle';
  }
  if (els.appUpdateDetail) els.appUpdateDetail.textContent = appUpdateDetail(update);
  if (els.appUpdateMeta) {
    const meta = [];
    if (update.availableVersion) meta.push(`Latest release ${update.availableVersion}`);
    if (update.status === 'downloaded' && update.downloadedVersion) meta.push(`Downloaded ${update.downloadedVersion}`);
    if (update.status === 'downloading') meta.push(`${Math.round(update.downloadPercent)}% downloaded`);
    if (update.lastCheckedAt) meta.push(`Checked ${formatUpdateTimestamp(update.lastCheckedAt)}`);
    els.appUpdateMeta.innerHTML = meta.map((entry) => `<span>${escapeHtml(entry)}</span>`).join('');
  }
  if (els.appUpdateCheckButton) {
    els.appUpdateCheckButton.disabled = !update.canCheck;
    els.appUpdateCheckButton.title = update.enabled ? '' : 'Update checks are not available for this build.';
  }
  if (els.appUpdateRestartButton) {
    const label = updateActionLabel(update);
    els.appUpdateRestartButton.classList.toggle('hidden', !label || update.status === 'manual-update');
    els.appUpdateRestartButton.disabled = update.status === 'downloading';
    els.appUpdateRestartButton.querySelector('span').textContent = label;
  }
  if (els.appUpdateOpenReleasesButton) {
    els.appUpdateOpenReleasesButton.disabled = !update.releasePageUrl;
  }
}

function updateActionLabel(update) {
  switch (update.status) {
    case 'available': return 'Update Now';
    case 'downloading': return 'Updating ' + Math.floor(Math.min(100, Math.max(0, update.downloadPercent || 0))) + '%';
    case 'downloaded': return 'Install Now';
    case 'manual-update': return 'Open Releases';
    default: return '';
  }
}

function renderTopUpdateAction() {
  const { topUpdateButton: button, topUpdateButtonLabel: label } = els;
  const update = state.app.updates;
  const action = updateActionLabel(update);
  const version = update.downloadedVersion || update.availableVersion;
  button.classList.toggle('hidden', !action);
  button.dataset.status = update.status;
  button.disabled = update.status === 'downloading';
  label.textContent = action;
  button.title = [action, version && 'DeployerX ' + version, update.error].filter(Boolean).join(' · ');
  button.setAttribute('aria-label', button.title);
}
let toastTimer = null;
let workspaceRefreshTimer = null;
let workspaceRefreshInFlight = false;
let confirmModalResolve = null;
let confirmationRequest = null;
let confirmModalFocusOrigin = null;
let terminalUserPromptResolve = null;
let terminalUserPromptFocusOrigin = null;
const pendingActions = new Set();
const fileActivities = new Map();
let nextFileActivityId = 0;

function renderFileActivity() {
  if (!els.fileActivity) return;
  const activities = [...fileActivities.values()];
  els.fileActivity.classList.toggle('hidden', !activities.length);
  els.fileActivity.innerHTML = activities
    .map(
      (activity) => `
        <div class="file-activity-row">
          <span class="file-activity-spinner" aria-hidden="true"></span>
          <span>${escapeHtml(activity.message)}</span>
        </div>
      `
    )
    .join('');
}

async function withTransferActivity(session, protocol, direction, message, task) {
  const activity = state.recentActivity;
  try {
    const result = await withFileActivity(message, task);
    if (activity === state.recentActivity) recordActivity(session.projectId, protocol, `${direction} completed`);
    return result;
  } catch (error) {
    if (activity === state.recentActivity && !error.canceled) recordActivity(session.projectId, protocol, `${direction} failed`);
    throw error;
  } finally {
    if (state.currentView === 'dashboard') renderRecentActivity();
  }
}

async function withFileActivity(message, task) {
  const activityId = `${Date.now()}:${++nextFileActivityId}`;
  fileActivities.set(activityId, { message });
  renderFileActivity();
  try {
    return await task();
  } finally {
    fileActivities.delete(activityId);
    renderFileActivity();
  }
}

function normalizeVariableKey(value) {
  return String(value ?? '')
    .trim()
    .replace(/^\{\{\s*/, '')
    .replace(/\s*\}\}$/, '');
}

function normalizeVariables(value) {
  if (!value || typeof value !== 'object') return {};
  const entries = Array.isArray(value)
    ? value.map((item) => [item?.key, item?.value])
    : Object.entries(value);

  return entries.reduce((variables, [key, variableValue]) => {
    const normalizedKey = normalizeVariableKey(key);
    if (normalizedKey) variables[normalizedKey] = String(variableValue ?? '');
    return variables;
  }, {});
}

function normalizeSshUsers(ssh = {}) {
  const sourceUsers = Array.isArray(ssh.users) && ssh.users.length
    ? ssh.users
    : [{
        id: ssh.defaultUserId || 'ssh-user-1',
        username: ssh.username || '',
        authType: ssh.authType,
        password: ssh.password,
        privateKey: ssh.privateKey,
        passphrase: ssh.passphrase
      }];
  const usedIds = new Set();
  const users = sourceUsers.map((user = {}, index) => {
    let id = String(user.id || `ssh-user-${index + 1}`).trim() || `ssh-user-${index + 1}`;
    while (usedIds.has(id)) id = `${id}-${index + 1}`;
    usedIds.add(id);
    return {
      id,
      username: String(user.username || '').trim(),
      authType: user.authType === 'key' ? 'key' : 'password',
      password: String(user.password || ''),
      privateKey: String(user.privateKey || ''),
      passphrase: String(user.passphrase || '')
    };
  });
  const requestedDefaultId = String(ssh.defaultUserId || '').trim();
  const defaultUser = users.find((user) => user.id === requestedDefaultId) || users[0];
  return { users, defaultUserId: defaultUser.id, defaultUser };
}

function normalizeSshConnection(ssh = {}, blankSsh = blankProject().ssh) {
  const { users, defaultUserId, defaultUser } = normalizeSshUsers(ssh);
  return {
    ...blankSsh,
    ...ssh,
    host: String(ssh.host || '').trim(),
    port: Number(ssh.port || blankSsh.port),
    timeout: Number(ssh.timeout || blankSsh.timeout),
    username: defaultUser.username,
    authType: defaultUser.authType,
    password: defaultUser.password,
    privateKey: defaultUser.privateKey,
    passphrase: defaultUser.passphrase,
    users,
    defaultUserId
  };
}

function normalizeFtpConnection(ftp = {}, blankFtp = blankProject().ftp) {
  const sourceUsers = Array.isArray(ftp.users) && ftp.users.length
    ? ftp.users
    : [{
        id: ftp.defaultUserId || 'ftp-user-1',
        username: ftp.username || '',
        authType: ftp.authType || '',
        password: ftp.password || '',
        privateKey: ftp.privateKey || '',
        passphrase: ftp.passphrase || ''
      }];
  const usedIds = new Set();
  const users = sourceUsers.map((user = {}, index) => {
    let id = String(user.id || `ftp-user-${index + 1}`).trim() || `ftp-user-${index + 1}`;
    while (usedIds.has(id)) id = `${id}-${index + 1}`;
    usedIds.add(id);
    return {
      id,
      username: String(user.username || '').trim(),
      authType: user.authType === 'key' ? 'key' : user.authType === 'password' ? 'password' : user.privateKey ? 'key' : user.password ? 'password' : '',
      password: String(user.password || ''),
      privateKey: String(user.privateKey || ''),
      passphrase: String(user.passphrase || '')
    };
  });
  const requestedDefaultId = String(ftp.defaultUserId || '').trim();
  const defaultUser = users.find((user) => user.id === requestedDefaultId) || users[0];
  return {
    ...blankFtp,
    ...ftp,
    host: String(ftp.host || '').trim(),
    port: ftp.port === '' || ftp.port == null ? '' : Number(ftp.port || ''),
    username: defaultUser.username,
    authType: defaultUser.authType,
    password: defaultUser.password,
    privateKey: defaultUser.privateKey,
    passphrase: defaultUser.passphrase,
    users,
    defaultUserId: defaultUser.id
  };
}

function normalizeProjectProxy(proxy = {}, blankProxy = blankProject().proxy) {
  return {
    ...blankProxy,
    ...proxy,
    mode: ['none', 'windows-vpn', 'socks5', 'http-connect'].includes(String(proxy.mode || ''))
      ? String(proxy.mode)
      : blankProxy.mode,
    windowsVpnProfile: String(proxy.windowsVpnProfile || '').trim(),
    host: String(proxy.host || '').trim(),
    port: proxy.port === '' || proxy.port == null ? '' : Number(proxy.port || ''),
    username: String(proxy.username || '').trim(),
    password: String(proxy.password || '')
  };
}

function normalizeProject(project = {}) {
  const blank = blankProject();
  const vnc = project.vnc || {};
  const rdp = project.rdp || {};
  return {
    ...blank,
    ...project,
    group: String(project?.group || '').trim(),
    pinned: Boolean(project?.pinned),
    proxy: normalizeProjectProxy(project.proxy || {}, blank.proxy),
    ssh: normalizeSshConnection(project.ssh || {}, blank.ssh),
    serverType: project.serverType || blank.serverType,
    rdp: {
      ...blank.rdp,
      ...rdp,
      port: Number(rdp.port || blank.rdp.port)
    },
    vnc: {
      ...blank.vnc,
      ...vnc,
      port: Number(vnc.port || blank.vnc.port)
    },
    ftp: normalizeFtpConnection(project.ftp || {}, blank.ftp),
    commands: Array.isArray(project.commands) ? project.commands : [],
    variables: normalizeVariables(project.variables),
  };
}

function hasCustomFtpDetails(project = {}) {
  const ftp = project?.ftp || {};
  return ['host', 'port', 'username', 'authType', 'password', 'privateKey', 'passphrase'].some(
    (field) => String(ftp[field] ?? '').trim() !== ''
  );
}

function serverGroupName(project = {}) {
  return String(project?.group || '').trim() || 'Ungrouped';
}

function normalizeServerGroupName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

function dedupeServerGroups(groups = []) {
  const unique = new Map();
  for (const value of groups) {
    const name = normalizeServerGroupName(value);
    if (!name || name.toLocaleLowerCase() === 'ungrouped') continue;
    const key = name.toLocaleLowerCase();
    if (!unique.has(key)) unique.set(key, name);
  }
  return [...unique.values()].sort((first, second) => first.localeCompare(second));
}

function saveLocalWorkspacePreference(name, value) {
  const teamId = state.teams.activeTeamId;
  const preferences = state.teams.preferences;
  if (!teamId || !preferences || preferences[name] === value) return;
  preferences[name] = value;
  window.deployerx.setWorkspacePreference({ teamId, name, value }).catch(() => {
    if (state.teams.preferences !== preferences || preferences[name] !== value) return;
    delete preferences[name];
    showToast('Could not save this workspace preference.');
  });
}

function workspaceStorageScope() {
  if (state.setup.mode === 'local') return `local:${state.auth.session?.uid}:${state.teams.activeTeamId}`;
  return state.setup.mode === 'cloud' && state.teams.activeTeamId
    ? `team:${state.auth.session?.uid}:${state.teams.activeTeamId}`
    : 'offline';
}

function serverGroupStorageKey() {
  return `${SERVER_GROUPS_STORAGE_KEY}:${workspaceStorageScope()}`;
}

function readStoredServerGroups() {
  try {
    const stored = JSON.parse((state.setup.mode === 'local' ? state.teams.preferences?.groups : window.localStorage.getItem(serverGroupStorageKey())) || '[]');
    return dedupeServerGroups(Array.isArray(stored) ? stored : []);
  } catch {
    return [];
  }
}

function persistServerGroups() {
  state.serverGroups = dedupeServerGroups(state.serverGroups);
  try {
    if (state.setup.mode === 'local') saveLocalWorkspacePreference('groups', JSON.stringify(state.serverGroups));
    else window.localStorage.setItem(serverGroupStorageKey(), JSON.stringify(state.serverGroups));
  } catch {
    // Group assignments still remain persisted with their servers.
  }
}

function rememberServerGroups(...names) {
  state.serverGroups = dedupeServerGroups([...state.serverGroups, ...names]);
  persistServerGroups();
}

function normalizeHostOrder(order = {}) {
  const uniqueStrings = (values, { caseInsensitive = false } = {}) => {
    const seen = new Set();
    return (Array.isArray(values) ? values : []).map((value) => String(value || '').trim()).filter((value) => {
      const key = caseInsensitive ? value.toLocaleLowerCase() : value;
      if (!value || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  return {
    groups: uniqueStrings(order.groups, { caseInsensitive: true }),
    projects: uniqueStrings(order.projects),
    custom: Boolean(order.custom)
  };
}

function hostOrderStorageKey() {
  return `${HOST_ORDER_STORAGE_KEY}:${workspaceStorageScope()}`;
}

function readStoredHostOrder() {
  try {
    return normalizeHostOrder(JSON.parse((state.setup.mode === 'local' ? state.teams.preferences?.order : window.localStorage.getItem(hostOrderStorageKey())) || '{}'));
  } catch {
    return normalizeHostOrder();
  }
}

function persistHostOrder() {
  state.hostOrder = normalizeHostOrder(state.hostOrder);
  try {
    if (state.setup.mode === 'local') saveLocalWorkspacePreference('order', JSON.stringify(state.hostOrder));
    else window.localStorage.setItem(hostOrderStorageKey(), JSON.stringify(state.hostOrder));
  } catch {
    // The visual order falls back to server and group names when storage is unavailable.
  }
}

function reconcileHostOrder() {
  const groupNames = dedupeServerGroups(state.projects.map((project) => serverGroupName(project)));
  if (state.projects.some((project) => !normalizeServerGroupName(project.group))) groupNames.push('Ungrouped');
  const canonicalGroups = new Map(groupNames.map((name) => [name.toLocaleLowerCase(), name]));
  const orderedGroups = state.hostOrder.groups
    .map((name) => canonicalGroups.get(name.toLocaleLowerCase()))
    .filter(Boolean);
  const orderedGroupKeys = new Set(orderedGroups.map((name) => name.toLocaleLowerCase()));
  orderedGroups.push(...groupNames.filter((name) => !orderedGroupKeys.has(name.toLocaleLowerCase())).sort((a, b) => a.localeCompare(b)));

  const projectIds = state.projects.map((project) => String(project.id));
  const projectIdSet = new Set(projectIds);
  const orderedProjects = state.hostOrder.projects.filter((id) => projectIdSet.has(String(id)));
  const orderedProjectIds = new Set(orderedProjects);
  const missingProjects = state.projects.filter((project) => !orderedProjectIds.has(String(project.id)));
  if (!orderedProjects.length) {
    missingProjects.sort((first, second) => {
      const groupComparison = serverGroupName(first).localeCompare(serverGroupName(second));
      return groupComparison || (first.name || '').localeCompare(second.name || '');
    });
  }
  orderedProjects.push(...missingProjects.map((project) => String(project.id)));
  state.hostOrder = { groups: orderedGroups, projects: orderedProjects, custom: state.hostOrder.custom };
  persistHostOrder();
}

function savedProjectGroups(projects = state.projects) {
  const groups = new Map();
  for (const group of state.serverGroups) {
    groups.set(group.toLocaleLowerCase(), group);
  }
  for (const project of projects) {
    const name = normalizeServerGroupName(project?.group);
    if (!name) continue;
    const key = name.toLocaleLowerCase();
    if (!groups.has(key)) groups.set(key, name);
  }
  return [...groups.values()].sort((first, second) => first.localeCompare(second));
}

function renderProjectGroupOptions(selectedValue = els.modalProjectGroup.value) {
  const normalizedSelection = String(selectedValue || '').trim();
  const groups = savedProjectGroups();
  const matchingGroup = groups.find((group) => group.toLocaleLowerCase() === normalizedSelection.toLocaleLowerCase());
  const selectedGroup = matchingGroup || normalizedSelection;
  if (selectedGroup && !matchingGroup) {
    groups.unshift(normalizedSelection);
  }

  els.modalProjectGroup.replaceChildren();
  const choices = ['', ...groups];
  for (const group of choices) {
    const option = document.createElement('option');
    option.value = group;
    option.textContent = group || 'Ungrouped';
    els.modalProjectGroup.appendChild(option);
  }
  els.modalProjectGroup.value = selectedGroup;
}

function openServerGroupModal({ group = '', selectOnSave = false } = {}) {
  const originalName = normalizeServerGroupName(group);
  state.serverGroupModal = {
    mode: originalName ? 'edit' : 'create',
    originalName,
    selectOnSave: Boolean(selectOnSave)
  };
  els.serverGroupModalTitle.textContent = originalName ? 'Rename group' : 'New group';
  els.serverGroupModalSubtitle.textContent = originalName
    ? 'The new name will apply to every host in this group.'
    : 'Use this group when adding or editing a host.';
  els.serverGroupSaveLabel.textContent = originalName ? 'Save changes' : 'Create group';
  els.serverGroupName.value = originalName;
  els.serverGroupName.setCustomValidity('');
  setModalVisible(true, els.serverGroupModal);
  els.serverGroupName.focus();
  if (originalName) els.serverGroupName.select();
}

function closeServerGroupModal() {
  setModalVisible(false, els.serverGroupModal);
  els.serverGroupForm.reset();
  els.serverGroupName.setCustomValidity('');
  state.serverGroupModal = { mode: 'create', originalName: '', selectOnSave: false };
}

function validateServerGroupName(name, originalName = '') {
  if (!name) return 'Enter a group name.';
  if (name.toLocaleLowerCase() === 'ungrouped') return 'Ungrouped is reserved for hosts without a group.';
  const duplicate = savedProjectGroups().some((group) => (
    group.toLocaleLowerCase() === name.toLocaleLowerCase()
    && group.toLocaleLowerCase() !== originalName.toLocaleLowerCase()
  ));
  return duplicate ? 'A group with this name already exists.' : '';
}

async function updateServersInGroup(originalName, nextName) {
  const normalizedOriginal = originalName.toLocaleLowerCase();
  const affectedProjects = state.projects.filter(
    (project) => normalizeServerGroupName(project.group).toLocaleLowerCase() === normalizedOriginal
  );
  if (!affectedProjects.length) return 0;
  try {
    await Promise.all(affectedProjects.map((project) => saveProject({ ...project, group: nextName })));
    return affectedProjects.length;
  } catch (error) {
    await refreshProjects().catch(() => {});
    throw error;
  }
}

function replaceServerGroupInCatalog(originalName, nextName = '') {
  const originalKey = originalName.toLocaleLowerCase();
  if (hostLibrary.scope === 'group' && hostLibrary.group.toLocaleLowerCase() === originalKey) {
    hostLibrary.group = nextName;
    if (!nextName) hostLibrary.scope = 'all';
  }
  state.serverGroups = state.serverGroups.filter((group) => group.toLocaleLowerCase() !== originalKey);
  if (nextName) state.serverGroups.push(nextName);
  persistServerGroups();
  state.hostOrder.groups = state.hostOrder.groups
    .map((group) => group.toLocaleLowerCase() === originalKey ? nextName : group)
    .filter(Boolean);
  persistHostOrder();
}

function renderServerGroupsSettings() {
  if (!els.serverGroupList || !els.serverGroupsEmpty) return;
  const groups = savedProjectGroups();
  els.serverGroupList.classList.toggle('hidden', !groups.length);
  els.serverGroupsEmpty.classList.toggle('hidden', Boolean(groups.length));
  els.serverGroupList.innerHTML = groups.map((group) => {
    const groupKey = group.toLocaleLowerCase();
    const serverCount = state.projects.filter(
      (project) => normalizeServerGroupName(project.group).toLocaleLowerCase() === groupKey
    ).length;
    return `
      <div class="server-group-settings-row">
        <span class="server-group-settings-copy">
          <strong>${escapeHtml(group)}</strong>
          <small>${serverCount} host${serverCount === 1 ? '' : 's'}</small>
        </span>
        <span class="server-group-settings-actions">
          <button class="icon-button compact" type="button" data-edit-server-group="${escapeHtml(group)}" aria-label="Rename ${escapeHtml(group)}" title="Rename">
            ${icon('edit')}
          </button>
          <button class="icon-button compact danger" type="button" data-delete-server-group="${escapeHtml(group)}" aria-label="Delete ${escapeHtml(group)}" title="Delete">
            ${icon('trash')}
          </button>
        </span>
      </div>`;
  }).join('');
}

async function saveServerGroupFromModal(event) {
  event.preventDefault();
  const name = normalizeServerGroupName(els.serverGroupName.value);
  const originalName = state.serverGroupModal.originalName;
  const validationMessage = validateServerGroupName(name, originalName);
  els.serverGroupName.setCustomValidity(validationMessage);
  if (validationMessage) {
    els.serverGroupName.reportValidity();
    return;
  }

  const selectOnSave = state.serverGroupModal.selectOnSave;
  const editing = state.serverGroupModal.mode === 'edit';
  await withButtonLoading('server-group:save', els.serverGroupSaveButton, async () => {
    if (editing && name !== originalName) {
      await updateServersInGroup(originalName, name);
      replaceServerGroupInCatalog(originalName, name);
    } else {
      rememberServerGroups(name);
    }
  });

  if (selectOnSave) renderProjectGroupOptions(name);
  else if (!els.projectModal.classList.contains('hidden')) {
    const selected = normalizeServerGroupName(els.modalProjectGroup.value);
    renderProjectGroupOptions(editing && selected.toLocaleLowerCase() === originalName.toLocaleLowerCase() ? name : selected);
  }
  closeServerGroupModal();
  renderServerGroupsSettings();
  renderProjects();
  showToast(editing ? 'Group renamed' : 'Group created');
}

async function deleteServerGroup(group, button) {
  const normalizedGroup = normalizeServerGroupName(group);
  const serverCount = state.projects.filter(
    (project) => normalizeServerGroupName(project.group).toLocaleLowerCase() === normalizedGroup.toLocaleLowerCase()
  ).length;
  const confirmed = await confirmDangerousAction(
    `Delete ${normalizedGroup}?`,
    serverCount
      ? `${serverCount} host${serverCount === 1 ? '' : 's'} will be moved to Ungrouped. The hosts will be kept.`
      : 'The group will be removed. All hosts will be kept.',
    'Delete group'
  );
  if (!confirmed) return;

  await withButtonLoading(`server-group:delete:${normalizedGroup.toLocaleLowerCase()}`, button, async () => {
    await updateServersInGroup(normalizedGroup, '');
    replaceServerGroupInCatalog(normalizedGroup);
  });
  renderServerGroupsSettings();
  renderProjects();
  showToast('Group deleted');
}

function groupProjects(projects = state.projects) {
  const groups = new Map();
  for (const project of projects) {
    const name = serverGroupName(project);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(project);
  }
  const groupOrder = new Map(state.hostOrder.groups.map((name, index) => [name.toLocaleLowerCase(), index]));
  const projectOrder = new Map(state.hostOrder.projects.map((id, index) => [String(id), index]));
  return [...groups.entries()]
    .sort((first, second) => {
      const firstIndex = groupOrder.get(first[0].toLocaleLowerCase());
      const secondIndex = groupOrder.get(second[0].toLocaleLowerCase());
      if (firstIndex !== undefined || secondIndex !== undefined) return (firstIndex ?? Number.MAX_SAFE_INTEGER) - (secondIndex ?? Number.MAX_SAFE_INTEGER);
      return first[0].localeCompare(second[0]);
    })
    .map(([name, items]) => ({
      name,
      items: [...items].sort((first, second) => {
        const firstIndex = projectOrder.get(String(first.id));
        const secondIndex = projectOrder.get(String(second.id));
        if (firstIndex !== undefined || secondIndex !== undefined) return (firstIndex ?? Number.MAX_SAFE_INTEGER) - (secondIndex ?? Number.MAX_SAFE_INTEGER);
        return (first.name || '').localeCompare(second.name || '');
      })
    }));
}

function dashboardStats(projects = state.projects) {
  const activeProtocols = new Map();
  const counts = { SSH: 0, SFTP: 0, FTP: 0, RDP: 0, VNC: 0 };
  for (const project of projects) {
    const services = connectedServicesForProject(project);
    if (services.length) activeProtocols.set(project.id, services);
    for (const service of services) counts[service] = (counts[service] || 0) + 1;
  }
  return { total: projects.length, connected: activeProtocols.size, counts, activeProtocols };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function icon(name) {
  return `
    <svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <use href="#icon-${name}"></use>
    </svg>
  `;
}

function isVncServerType(serverType) {
  return serverType === 'vnc' || serverType === 'rdp';
}

function windowsConnectionProtocol(project = state.activeProject) {
  return project?.serverType === 'rdp' ? 'rdp' : 'vnc';
}

function windowsConnection(project = state.activeProject) {
  const protocol = windowsConnectionProtocol(project);
  return project?.[protocol] || blankProject()[protocol];
}

function serverTypeIcon(serverType) {
  const normalizedType = String(serverType || '').trim().toLowerCase();
  const os = SERVER_TYPE_ICONS[normalizedType] || {
    icon: 'server',
    label: normalizedType || 'Host',
  };
  return `<span class="project-os-icon" title="${escapeHtml(os.label)}">${icon(os.icon)}</span>`;
}

function serverTypeLabel(serverType) {
  const normalizedType = String(serverType || '').trim().toLowerCase();
  return SERVER_TYPE_ICONS[normalizedType]?.label || normalizedType || 'Host';
}

function serverHost(project) {
  return isVncServerType(project?.serverType)
    ? windowsConnection(project).host || ''
    : project?.ssh?.host || project?.ftp?.host || '';
}

function parseJsonField(rawValue, fallback, label) {
  const value = String(rawValue || '').trim();
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }
}

function isRdpProject(project = state.activeProject) {
  return isVncServerType(project?.serverType);
}

let rdpResizeFrame = 0;
let rdpResizeTimer = 0;
let rdpFullscreenResizeTimers = [];
let rdpFullscreenTransitionPending = false;
function syncRdpSize() {
  if (!activeRdpClient || state.rdpProjectId !== state.activeProject?.id || !isRdpProject()) return;
  if (state.currentView !== 'project' || els.rdpWorkspace.classList.contains('hidden')) return;
  const client = activeRdpClient;
  const projectId = state.rdpProjectId;
  cancelAnimationFrame(rdpResizeFrame);
  clearTimeout(rdpResizeTimer);
  rdpResizeTimer = setTimeout(() => {
    rdpResizeFrame = requestAnimationFrame(() => {
      if (activeRdpClient === client && state.rdpProjectId === projectId) client.resize();
    });
  }, 120);
}

function settleRdpFullscreenSize() {
  rdpFullscreenResizeTimers.forEach(clearTimeout);
  rdpFullscreenResizeTimers = [0, 160, 420].map((delay) => setTimeout(() => {
    if (!state.rdpFullscreen || !activeRdpClient) return;
    const bounds = els.rdpViewport.getBoundingClientRect();
    if (bounds.width < 2 || bounds.height < 2) return;
    activeRdpClient.resize();
  }, delay));
}

function loadRdpClientModule(protocol = windowsConnectionProtocol()) {
  if (!remoteClientModulePromises[protocol]) {
    remoteClientModulePromises[protocol] = import(protocol === 'rdp' ? './rdp-client.js' : './vnc-client.js');
  }
  return remoteClientModulePromises[protocol];
}

function prepareRdpClient(protocol = windowsConnectionProtocol()) {
  if (!remoteClientReadyPromises[protocol]) {
    remoteClientReadyPromises[protocol] = loadRdpClientModule(protocol)
      .then(async (module) => {
        if (protocol === 'rdp') await module.prepareIronRdpClient();
        return module;
      })
      .catch((error) => {
        remoteClientReadyPromises[protocol] = null;
        throw error;
      });
  }
  return remoteClientReadyPromises[protocol];
}

function updateRdpFullscreenButton() {
  const title = state.rdpFullscreen ? 'Exit full view' : 'Open full view';
  [els.rdpHeaderFullscreenButton, els.rdpFullscreenButton].forEach((button) => {
    if (!button) return;
    button.querySelector('use')?.setAttribute('href', state.rdpFullscreen ? '#icon-minimize' : '#icon-maximize');
    const label = button.querySelector('span');
    if (label) label.textContent = state.rdpFullscreen ? 'Exit full view' : 'Full view';
    button.title = title;
    button.setAttribute('aria-label', title);
    if (button.dataset.tooltip !== undefined) button.dataset.tooltip = title;
  });
}

function rdpMessage(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const message = value.replace(/\s+/g, ' ').trim();
  if (!message || message === '[object Object]') return fallback;
  if (/content security policy|wasm-unsafe-eval|webassembly\.instantiate/i.test(message)) {
    return 'Remote Desktop could not initialize. Restart DeployerX and try again.';
  }
  return message.length <= 240 ? message : fallback;
}

function rdpHeaderStatus(status, protocol) {
  if (status === 'connected') return 'Connected';
  if (status === 'connecting') return 'Connecting...';
  if (status === 'error') return `${protocol} connection failed`;
  return 'Not connected';
}

function renderRdpStatus(status, message, { hasSession = Boolean(state.rdpSessionId), resetDisplays = status !== 'connected' } = {}) {
  const protocol = windowsConnectionProtocol().toUpperCase();
  message = rdpMessage(message, status === 'connected' ? 'Connected' : `${protocol} connection failed.`);
  const headerStatus = rdpHeaderStatus(status, protocol);
  const connected = status === 'connected';
  const connecting = status === 'connecting';
  els.rdpToolbarStatus.textContent = headerStatus;
  els.terminalStatus.textContent = headerStatus;
  els.rdpConnectHint.textContent = message;
  els.rdpWorkspace.classList.toggle('rdp-connected', connected);
  els.rdpWorkspace.classList.toggle('rdp-connecting', connecting);
  els.projectView.classList.toggle('terminal-connected', connected);
  els.projectView.classList.remove('terminal-needs-connect');
  els.connectRdpButton.disabled = connected
    || connecting
    || !activeWorkspaceCanUseServer('server.desktop', state.activeProject?.id);
  els.disconnectTerminalButton.disabled = !hasSession;
  els.connectRdpLabel.textContent = connecting ? 'Connecting...' : `Connect ${protocol}`;
  if (!connected && resetDisplays) updateVncDisplaySelector([], 'all');
  else if (!connected) {
    els.vncDisplaySelector?.classList.add('hidden');
  }
}

function setRdpStatus(status, message, projectId = state.rdpProjectId) {
  state.rdpStatus = status;
  if (!projectId || projectId === state.activeProject?.id) renderRdpStatus(status, message);
  syncConnectionProgress();
  renderProjects();
}

function updateVncDisplaySelector(displays = [], selectedDisplayId = 'all') {
  vncDisplays = Array.isArray(displays) ? displays : [];
  selectedVncDisplayId = String(selectedDisplayId || 'all');
  const visible = state.rdpStatus === 'connected'
    && state.rdpProjectId === state.activeProject?.id
    && windowsConnectionProtocol(state.activeProject) === state.rdpProtocol
    && vncDisplays.length > 1;
  els.vncDisplaySelector?.setAttribute('aria-label', state.rdpProtocol === 'rdp' ? 'RDP monitors' : 'VNC monitors');
  els.vncDisplaySelector?.classList.toggle('hidden', !visible);
  if (!visible) {
    if (els.vncDisplaySelector) els.vncDisplaySelector.replaceChildren();
    return;
  }

  const allButton = document.createElement('button');
  allButton.type = 'button';
  allButton.className = `vnc-display-toggle${selectedVncDisplayId === 'all' ? ' active' : ''}`;
  allButton.dataset.vncDisplayId = 'all';
  allButton.setAttribute('aria-pressed', selectedVncDisplayId === 'all' ? 'true' : 'false');
  allButton.setAttribute('aria-label', 'All displays');
  allButton.title = 'All displays';
  allButton.innerHTML = '<span class="vnc-display-toggle-mark vnc-display-all-mark" aria-hidden="true"><svg class="button-icon" viewBox="0 0 24 24" focusable="false"><use href="#icon-monitor"></use></svg><svg class="button-icon" viewBox="0 0 24 24" focusable="false"><use href="#icon-monitor"></use></svg></span>';

  els.vncDisplaySelector.replaceChildren(allButton, ...vncDisplays.map((display, index) => {
    const button = document.createElement('button');
    const monitorNumber = index + 1;
    const monitorLabel = 'Monitor ' + monitorNumber;
    button.type = 'button';
    button.className = `vnc-display-toggle${display.id === selectedVncDisplayId ? ' active' : ''}`;
    button.dataset.vncDisplayId = display.id;
    button.setAttribute('aria-pressed', display.id === selectedVncDisplayId ? 'true' : 'false');
    button.setAttribute('aria-label', monitorLabel);
    button.title = monitorLabel;
    button.innerHTML = '<span class="vnc-display-toggle-mark" aria-hidden="true"><svg class="button-icon" viewBox="0 0 24 24" focusable="false"><use href="#icon-monitor"></use></svg><span class="vnc-display-toggle-number">' + monitorNumber + '</span></span>';
    return button;
  }));
}

function stopRemoteSession(protocol, sessionId) {
  return protocol === 'rdp' ? window.deployerx.stopRdp(sessionId) : window.deployerx.stopVnc(sessionId);
}

async function finishDesktopSession(status, message) {
  // Detach before disconnecting. A client can call onEnded synchronously and also reject connect().
  ++remoteConnectAttempt;
  const { rdpProtocol, rdpSessionId, rdpProjectId } = state;
  const client = activeRdpClient;
  activeRdpClient = null;
  state.rdpSessionId = null;
  state.rdpProjectId = '';
  state.rdpProtocol = '';
  setRdpStatus(status, message, rdpProjectId);
  try {
    client?.disconnect();
  } finally {
    if (rdpSessionId) await stopRemoteSession(rdpProtocol, rdpSessionId);
  }
}

function failDesktopConnection(detail) {
  const project = state.activeProject;
  const { rdpProjectId, rdpProtocol, rdpStatus } = state;
  const protocol = rdpProtocol.toUpperCase();
  const message = rdpMessage(detail, `Could not start ${protocol}.`);
  recordActivity(rdpProjectId, protocol, 'Connection failed');
  finishDesktopSession('error', message).catch(() => {});
  const attempt = remoteConnectAttempt;
  const isCurrent = () => attempt === remoteConnectAttempt && state.currentView === 'project' &&
    state.activeProject?.id === rdpProjectId && state.activeProject.serverType === rdpProtocol;
  if (rdpStatus !== 'connecting' || !isConnectionTimeout(detail) || !isCurrent()) {
    showAlert(message);
    return;
  }
  showConnectionError({
    project, address: desktopConnectionAddress(project), timedOut: true, detail: message,
    onAction(action) {
      if (!isCurrent()) return;
      if (action === 'change') openEditModal();
      if (action === 'retry') connectRdp();
    }
  });
}

async function connectRdp() {
  const project = state.activeProject;
  if (!isRdpProject(project) || state.rdpStatus === 'connecting') return;
  if (!activeWorkspaceCanUseServer('server.desktop', project.id)) {
    showAlert('You do not have permission to open a remote session for this host.');
    return;
  }
  if (state.rdpSessionId && state.rdpProjectId === project.id && activeRdpClient) {
    activeRdpClient.resize();
    if (windowsConnectionProtocol(project) === 'rdp') els.rdpCanvas.focus();
    else activeRdpClient.focus();
    return;
  }

  if (state.rdpSessionId) await disconnectRdp({ confirm: false });
  const attempt = ++remoteConnectAttempt;
  const protocol = windowsConnectionProtocol(project);
  const connection = windowsConnection(project);
  const defaultPort = protocol === 'rdp' ? 3389 : 5900;
  try {
    state.rdpProjectId = project.id;
    state.rdpProtocol = protocol;
    desktopProgressMessage = '';
    setRdpStatus('connecting', `Connecting to ${connection.host}:${connection.port || defaultPort}...`);
    const clientModule = await prepareRdpClient(protocol);
    if (attempt !== remoteConnectAttempt) return;
    const response = protocol === 'rdp'
      ? await window.deployerx.startRdp({ projectId: project.id, rdp: { host: connection.host, port: connection.port || defaultPort } })
      : await window.deployerx.startVnc({ projectId: project.id, vnc: { host: connection.host, port: connection.port || defaultPort } });
    if (!response) throw new Error('Remote connection startup was interrupted.');
    if (attempt !== remoteConnectAttempt) {
      await stopRemoteSession(protocol, response.sessionId);
      return;
    }
    state.rdpSessionId = response.sessionId;
    if (state.activeProject?.id === project.id) els.disconnectTerminalButton.disabled = false;
    const sessionId = response.sessionId;
    const callbacks = {
      allowFiles: response.allowDesktopFiles !== false,
      preferencesKey: protocol + ':' + project.id,
      isActive: () => state.currentView === 'project' && state.rdpProjectId === state.activeProject?.id &&
        state.rdpSessionId === sessionId && state.rdpStatus === 'connected',
      reconnect: async (reason = '') => {
        if (state.rdpSessionId !== sessionId || state.activeProject?.id !== project.id) return;
        if (await confirmDangerousAction('Reconnect Remote Desktop?', [reason, 'This interrupts any transfers in progress.'].filter(Boolean).join(' '), 'Reconnect')) {
          if (state.rdpSessionId !== sessionId || state.activeProject?.id !== project.id) return;
          await disconnectRdp({ confirm: false });
          if (state.activeProject?.id === project.id) await connectRdp();
        }
      },
      readClipboard: () => window.deployerx.readClipboard(),
      writeClipboard: (text) => window.deployerx.writeClipboard(text),
      onEscape: () => {
        if (!state.rdpFullscreen) return false;
        toggleRdpFullscreen().catch((error) => showAlert(error.message || 'Could not exit full view.'));
        return true;
      },
      onConnected: () => {
        if (activeRdpClient !== client || state.rdpSessionId !== sessionId) return;
        setRdpStatus('connected', 'Connected');
        client.syncKeyboardFocus?.();
        updateVncDisplaySelector(client.displays, client.selectedDisplayId);
      },
      onDisplaysChanged: (displays, selectedDisplayId) => {
        if (activeRdpClient === client && state.rdpSessionId === sessionId) {
          updateVncDisplaySelector(displays, selectedDisplayId);
        }
      },
      onSessionReady: (message) => {
        if (activeRdpClient !== client || state.rdpSessionId !== sessionId || state.rdpStatus !== 'connecting') return;
        desktopProgressMessage = message ? 'Waiting for the first desktop image' : 'Waiting for the Windows desktop';
        setRdpStatus('connecting', message || 'Secured. Waiting for the Windows desktop...');
      },
      onEnded: (message) => {
        if (activeRdpClient !== client || state.rdpSessionId !== sessionId) return;
        activeRdpClient = null;
        if (state.rdpStatus === 'connecting') failDesktopConnection(message);
        else finishDesktopSession('disconnected', message || 'Not connected').catch(() => {});
      }
    };
    const client = protocol === 'rdp'
      ? clientModule.createIronRdpClient({
          canvas: els.rdpCanvas, ...callbacks,
          fileIO: Object.fromEntries(Object.entries(window.deployerx.rdpFiles).map(([name, fn]) =>
            [name, (...args) => fn(sessionId, ...args)])),
          onClipboardStatus: message => showToast(message),
          onClipboardError: error => showAlert(error.message || 'RDP clipboard transfer failed.')
        })
      : clientModule.createVncClient({ target: els.vncCanvas, ...callbacks,
          fileIO: Object.fromEntries(Object.entries(window.deployerx.vncClipboard || {}).map(([name, fn]) =>
            [name, (...args) => fn(sessionId, ...args)])),
          verifyServer: fingerprint => confirmDangerousAction(
            'Trust this VNC server?', 'Check the fingerprint with the server administrator. Trust lasts for this session.',
            'Trust server', { identity: { address: response.destination, fingerprint } }) });
    activeRdpClient = client;
    await client.connect(protocol === 'rdp' ? {
      destination: response.destination,
      proxyUrl: response.proxyUrl,
      username: connection.username,
      domain: connection.domain,
      password: response.password ?? connection.password
    } : {
      proxyUrl: response.proxyUrl,
      username: connection.username,
      password: response.password ?? connection.password
    });
  } catch (error) {
    if (attempt !== remoteConnectAttempt) return;
    failDesktopConnection(error.message);
  }
}

async function disconnectRdp({ confirm = true } = {}) {
  if (!state.rdpSessionId && state.rdpStatus !== 'connecting') return;
  const protocol = state.rdpProtocol || windowsConnectionProtocol();
  const sessionId = state.rdpSessionId;
  const projectId = state.rdpProjectId;
  if (confirm && state.rdpStatus !== 'connecting') {
    const project = state.projects.find(item => item.id === projectId);
    const ok = await confirmDesktopDisconnect(project, protocol);
    if (!ok || state.rdpSessionId !== sessionId) return;
  }
  await finishDesktopSession('disconnected', 'Not connected');
}

async function toggleRdpFullscreen() {
  if (!isRdpProject() || rdpFullscreenTransitionPending) return;
  const requested = !state.rdpFullscreen;
  const previous = state.rdpFullscreen;
  rdpFullscreenTransitionPending = true;
  [els.rdpHeaderFullscreenButton, els.rdpFullscreenButton].forEach((button) => { button.disabled = true; });
  try {
    const enabled = await window.deployerx.setVncFullscreen({ enabled: requested, protocol: state.rdpProtocol || windowsConnectionProtocol() });
    applyRdpFullscreen(enabled);
    if (Boolean(enabled) !== requested) throw new Error(requested ? 'Could not enter fullscreen.' : 'Could not exit fullscreen.');
  } catch (error) {
    applyRdpFullscreen(previous);
    throw error;
  } finally {
    rdpFullscreenTransitionPending = false;
    [els.rdpHeaderFullscreenButton, els.rdpFullscreenButton].forEach((button) => { button.disabled = false; });
  }
}

function applyRdpFullscreen(enabled) {
  state.rdpFullscreen = Boolean(enabled);
  els.appShell.classList.toggle('rdp-fullscreen', state.rdpFullscreen);
  updateRdpFullscreenButton();
  if (state.rdpFullscreen) {
    els.rdpHeaderFullscreenButton.blur();
    els.rdpFullscreenButton.blur();
    settleRdpFullscreenSize();
  } else {
    rdpFullscreenResizeTimers.forEach(clearTimeout);
    rdpFullscreenResizeTimers = [];
  }
  activeRdpClient?.syncKeyboardFocus?.();
  const client = activeRdpClient;
  requestAnimationFrame(() => {
    if (client === activeRdpClient && state.rdpStatus === 'connected' && state.rdpProjectId === state.activeProject?.id &&
        state.currentView === 'project') client?.focus();
    syncRdpSize();
  });
}

function monitoringBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let scaled = bytes / 1024;
  let index = 0;
  while (scaled >= 1024 && index < units.length - 1) { scaled /= 1024; index += 1; }
  return `${scaled >= 10 ? Math.round(scaled) : scaled.toFixed(1)} ${units[index]}`;
}

function monitoringRate(value) {
  if (value == null || !Number.isFinite(Number(value))) return '--';
  return `${monitoringBytes(Number(value))}/s`;
}

function monitoringDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return days ? `${days}d ${hours}h` : `${hours}h ${minutes}m`;
}

function serverMonitoringOrderStorageKey() {
  return `${SERVER_MONITORING_ORDER_STORAGE_KEY}:${workspaceStorageScope()}`;
}

function persistServerMonitoringOrder() {
  try {
    if (state.setup.mode === 'local') saveLocalWorkspacePreference('monitoring', JSON.stringify(state.serverMonitoring.order));
    else window.localStorage.setItem(serverMonitoringOrderStorageKey(), JSON.stringify(state.serverMonitoring.order));
  } catch {}
}

function serverMonitoringProjects() {
  return state.projects.filter((project) => !isVncServerType(project.serverType) && (state.setup.mode !== 'local' || activeWorkspaceCanUseServer('server.monitor', project.id)));
}

function reconcileServerMonitoringEntries() {
  const projects = serverMonitoringProjects();
  const projectIds = new Set(projects.map((project) => String(project.id)));
  if (!state.serverMonitoring.order.length) {
    try { state.serverMonitoring.order = JSON.parse((state.setup.mode === 'local' ? state.teams.preferences?.monitoring : window.localStorage.getItem(serverMonitoringOrderStorageKey())) || '[]'); } catch { state.serverMonitoring.order = []; }
  }
  const orderedIds = new Set(state.serverMonitoring.order.map(String).filter((id) => projectIds.has(id)));
  for (const id of projectIds) orderedIds.add(id);
  state.serverMonitoring.order = [...orderedIds];
  for (const project of projects) {
    const projectId = String(project.id);
    state.serverMonitoring.entries[projectId] ||= { projectId, sessionId: '', terminalSessionId: '', status: 'ssh-required', sample: null, history: [], error: '' };
  }
  for (const projectId of Object.keys(state.serverMonitoring.entries)) {
    if (projectIds.has(projectId)) continue;
    const { sessionId } = state.serverMonitoring.entries[projectId];
    if (sessionId) window.deployerx.stopServerMonitoring(sessionId).catch(() => {});
    delete state.serverMonitoring.entries[projectId];
  }
}

function monitoringStatusLabel(status) {
  return ({ live: 'Live', connecting: 'Starting monitor', 'connecting-ssh': 'Connecting SSH', 'ssh-required': 'SSH required', reconnecting: 'Reconnecting', paused: 'Paused', error: 'Connection error', unsupported: 'SSH unavailable' })[status] || 'Ready';
}

function serverMonitoringConnectionRank(project, entry) {
  if (entry?.status === 'live' || entry?.sessionId || getConnectedTerminalSession(project?.id)) return 0;
  if (['connecting', 'connecting-ssh', 'reconnecting'].includes(entry?.status)
    || getTerminalTabs(project?.id)?.some((session) => session.sessionId)) return 1;
  return 2;
}

function monitoringMetric(label, value, meta, className, iconName, percent) {
  return `<div class="server-monitoring-card-metric ${className}"><div><span>${escapeHtml(label)}</span><svg class="button-icon" viewBox="0 0 24 24"><use href="#icon-${iconName}"></use></svg></div><strong>${escapeHtml(value)}</strong><small>${escapeHtml(meta)}</small>${percent == null ? '' : `<i><b style="width:${Math.min(100, Math.max(0, percent))}%"></b></i>`}</div>`;
}

function renderServerMonitoringCard(project, entry) {
  const terminalSession = getConnectedTerminalSession(project.id);
  const tabs = getTerminalTabs(project.id) || [];
  const sshConnecting = !terminalSession && tabs.some((session) => session.sessionId);
  if (!entry.sessionId && !terminalSession) {
    if (sshConnecting) entry.status = 'connecting-ssh';
    else entry.status = tabs.some((session) => session.connectionFailed) ? 'error' : 'ssh-required';
  } else if (!entry.sessionId && entry.status !== 'error') {
    entry.status = 'connecting';
  }
  const sample = entry.sample;
  const cpu = Number(sample?.cpu?.usagePercent);
  const memory = Number(sample?.memory?.usagePercent);
  const volumes = Array.isArray(sample?.storage) ? sample.storage : [];
  const rootVolume = volumes.find((item) => item.mount === '/') || volumes[0];
  const locked = entry.status !== 'live';
  const connectLabel = sshConnecting || ['connecting', 'reconnecting'].includes(entry.status)
    ? 'Connecting...'
    : terminalSession
      ? 'Retry monitor'
      : 'Connect SSH';
  const card = document.createElement('article');
  card.className = `server-monitoring-card is-${entry.status}${locked ? ' is-locked' : ''}`;
  card.dataset.monitoringProject = String(project.id);
  card.draggable = true;
  card.innerHTML = `
    <header class="server-monitoring-card-header">
      <span class="server-monitoring-card-drag" title="Drag to reorder" aria-hidden="true">&#8942;&#8942;</span>
      <span class="server-monitoring-server-icon">${serverTypeIcon(project.serverType)}</span>
      <span class="server-monitoring-card-identity"><strong>${escapeHtml(project.name || 'Untitled host')}</strong><small>${escapeHtml(serverHost(project) || 'No host')}:${escapeHtml(project.ssh?.port || 22)}</small></span>
      <span class="server-monitoring-card-status"><i></i>${monitoringStatusLabel(entry.status)}</span>
    </header>
    <div class="server-monitoring-card-body">
      <div class="server-monitoring-card-content">
        ${entry.error ? `<div class="server-monitoring-card-error"><svg class="button-icon" viewBox="0 0 24 24"><use href="#icon-alert"></use></svg>${escapeHtml(entry.error)}</div>` : ''}
        <div class="server-monitoring-card-metrics">
          ${monitoringMetric('CPU', Number.isFinite(cpu) ? `${cpu.toFixed(1)}%` : '--', sample ? `${sample.cpu?.cores || '--'} cores` : 'Waiting for SSH', 'metric-cpu', 'activity', cpu)}
          ${monitoringMetric('Memory', Number.isFinite(memory) ? `${memory.toFixed(1)}%` : '--', sample ? `${monitoringBytes(sample.memory?.usedBytes)} / ${monitoringBytes(sample.memory?.totalBytes)}` : 'Waiting for SSH', 'metric-memory', 'memory', memory)}
          ${monitoringMetric('Storage', rootVolume ? `${Number(rootVolume.usagePercent).toFixed(1)}%` : '--', rootVolume ? `${monitoringBytes(rootVolume.usedBytes)} / ${monitoringBytes(rootVolume.totalBytes)}` : 'Waiting for SSH', 'metric-storage', 'save', rootVolume?.usagePercent)}
          ${monitoringMetric('Uptime', sample ? monitoringDuration(sample.system?.uptimeSeconds) : '--', sample?.system?.hostname || 'Waiting for SSH', 'metric-uptime', 'server')}
        </div>
      </div>
      ${locked ? `<div class="server-monitoring-card-lock" role="status"><button class="button solid server-monitoring-card-connect" type="button" data-monitor-connect="${escapeHtml(project.id)}" ${sshConnecting || ['connecting', 'reconnecting'].includes(entry.status) ? 'disabled' : ''}><svg class="button-icon" viewBox="0 0 24 24"><use href="#icon-${terminalSession ? 'refresh' : 'server'}"></use></svg><span>${connectLabel}</span></button></div>` : ''}
    </div>`;
  card.querySelector('[data-monitor-connect]')?.addEventListener('click', (event) => {
    event.stopPropagation();
    connectServerMonitoringSsh(project.id, { restart: Boolean(terminalSession) }).catch((error) => showAlert(error.message || 'Could not connect SSH.'));
  });
  card.addEventListener('dragstart', (event) => {
    state.serverMonitoring.draggedProjectId = String(project.id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(project.id));
    requestAnimationFrame(() => card.classList.add('is-dragging'));
  });
  card.addEventListener('dragover', (event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; card.classList.add('is-drag-target'); });
  card.addEventListener('dragleave', () => card.classList.remove('is-drag-target'));
  card.addEventListener('drop', (event) => {
    event.preventDefault();
    const sourceId = state.serverMonitoring.draggedProjectId || event.dataTransfer.getData('text/plain');
    const targetId = String(project.id);
    if (!sourceId || sourceId === targetId) return;
    const order = state.serverMonitoring.order.filter((id) => id !== sourceId);
    order.splice(order.indexOf(targetId), 0, sourceId);
    state.serverMonitoring.order = order;
    persistServerMonitoringOrder();
    renderServerMonitoring();
  });
  card.addEventListener('dragend', () => { state.serverMonitoring.draggedProjectId = ''; card.classList.remove('is-dragging'); });
  return card;
}

let serverMonitoringGroupRotationTimer = null;

function serverMonitoringGroupedProjects(displayOrder) {
  const groups = new Map();
  for (const item of displayOrder) {
    const name = serverGroupName(item.project);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  const savedOrder = new Map(state.hostOrder.groups.map((name, index) => [name.toLocaleLowerCase(), index]));
  return [...groups.entries()].sort(([first], [second]) => {
    const firstIndex = savedOrder.get(first.toLocaleLowerCase()) ?? Number.MAX_SAFE_INTEGER;
    const secondIndex = savedOrder.get(second.toLocaleLowerCase()) ?? Number.MAX_SAFE_INTEGER;
    return firstIndex - secondIndex || first.localeCompare(second);
  });
}

function syncServerMonitoringGroupVisibility() {
  const sections = [...els.serverMonitoringBoard.querySelectorAll('.server-monitoring-group')];
  const rotating = state.serverMonitoring.viewMode === 'group' && els.appShell?.classList.contains('server-monitoring-fullscreen');
  if (!sections.length) return;
  state.serverMonitoring.fullscreenGroupIndex %= sections.length;
  sections.forEach((section, index) => { section.hidden = rotating && index !== state.serverMonitoring.fullscreenGroupIndex; });
}

function stopServerMonitoringGroupRotation() {
  if (serverMonitoringGroupRotationTimer) clearInterval(serverMonitoringGroupRotationTimer);
  serverMonitoringGroupRotationTimer = null;
}

function syncServerMonitoringGroupRotation() {
  syncServerMonitoringGroupVisibility();
  const sections = els.serverMonitoringBoard.querySelectorAll('.server-monitoring-group');
  const rotating = state.serverMonitoring.viewMode === 'group'
    && els.appShell?.classList.contains('server-monitoring-fullscreen')
    && sections.length > 1;
  if (!rotating) {
    stopServerMonitoringGroupRotation();
    return;
  }
  if (serverMonitoringGroupRotationTimer) return;
  serverMonitoringGroupRotationTimer = setInterval(() => {
    const currentSections = els.serverMonitoringBoard.querySelectorAll('.server-monitoring-group');
    if (!currentSections.length) return;
    state.serverMonitoring.fullscreenGroupIndex = (state.serverMonitoring.fullscreenGroupIndex + 1) % currentSections.length;
    syncServerMonitoringGroupVisibility();
  }, 5000);
}

function setServerMonitoringViewMode(mode) {
  state.serverMonitoring.viewMode = mode === 'group' ? 'group' : 'all';
  state.serverMonitoring.fullscreenGroupIndex = 0;
  els.serverMonitoringAllButton.classList.toggle('active', state.serverMonitoring.viewMode === 'all');
  els.serverMonitoringByGroupButton.classList.toggle('active', state.serverMonitoring.viewMode === 'group');
  els.serverMonitoringAllButton.setAttribute('aria-pressed', String(state.serverMonitoring.viewMode === 'all'));
  els.serverMonitoringByGroupButton.setAttribute('aria-pressed', String(state.serverMonitoring.viewMode === 'group'));
  renderServerMonitoring();
}

function renderServerMonitoring() {
  reconcileServerMonitoringEntries();
  const monitoring = state.serverMonitoring;
  els.serverMonitoringAllButton.classList.toggle('active', monitoring.viewMode === 'all');
  els.serverMonitoringByGroupButton.classList.toggle('active', monitoring.viewMode === 'group');
  els.serverMonitoringAllButton.setAttribute('aria-pressed', String(monitoring.viewMode === 'all'));
  els.serverMonitoringByGroupButton.setAttribute('aria-pressed', String(monitoring.viewMode === 'group'));
  const projects = serverMonitoringProjects();
  els.serverMonitoringEmpty.classList.toggle('hidden', Boolean(projects.length));
  els.serverMonitoringBoard.classList.toggle('hidden', !projects.length);
  els.serverMonitoringBoard.innerHTML = '';
  els.serverMonitoringBoard.classList.toggle('is-grouped', monitoring.viewMode === 'group');
  const projectsById = new Map(projects.map((project) => [String(project.id), project]));
  const displayOrder = monitoring.order
    .map((projectId, savedIndex) => ({
      projectId,
      savedIndex,
      project: projectsById.get(String(projectId))
    }))
    .filter((item) => item.project)
    .sort((first, second) => (
      serverMonitoringConnectionRank(first.project, monitoring.entries[first.projectId])
      - serverMonitoringConnectionRank(second.project, monitoring.entries[second.projectId])
      || first.savedIndex - second.savedIndex
    ));
  if (monitoring.viewMode === 'group') {
    for (const [groupName, groupProjects] of serverMonitoringGroupedProjects(displayOrder)) {
      const section = document.createElement('section');
      section.className = 'server-monitoring-group';
      section.dataset.monitoringGroup = groupName;
      section.innerHTML = `<header class="server-monitoring-group-heading"><h2>${escapeHtml(groupName)}</h2><span>${serverCountLabel(groupProjects.length)}</span></header><div class="server-monitoring-group-grid"></div>`;
      const grid = section.querySelector('.server-monitoring-group-grid');
      for (const { projectId, project } of groupProjects) {
        grid.appendChild(renderServerMonitoringCard(project, monitoring.entries[projectId]));
      }
      els.serverMonitoringBoard.appendChild(section);
    }
  } else {
    for (const { projectId, project } of displayOrder) {
      els.serverMonitoringBoard.appendChild(renderServerMonitoringCard(project, monitoring.entries[projectId]));
    }
  }
  syncServerMonitoringGroupRotation();
  const entries = Object.values(monitoring.entries);
  const liveCount = entries.filter((entry) => entry.status === 'live').length;
  const connectingCount = entries.filter((entry) => ['connecting', 'connecting-ssh', 'reconnecting'].includes(entry.status)).length;
  const eligibleCount = projects.length;
  const needsSsh = entries.filter((entry) => entry.status === 'ssh-required').length;
  const needsAttention = eligibleCount - liveCount - connectingCount - needsSsh;
  els.serverMonitoringReadiness.classList.toggle('hidden', !eligibleCount);
  els.monitorConnecting.textContent = connectingCount;
  els.monitorNeedsSsh.textContent = needsSsh;
  els.monitorNeedsAttention.textContent = needsAttention;
  els.monitorNeedsAttention.classList.toggle('readiness-error', needsAttention > 0);
  const allConnected = eligibleCount > 0 && liveCount === eligibleCount;
  const bulkAction = monitoring.bulkAction || (allConnected ? 'disconnect' : 'connect');
  els.serverMonitoringStatus.className = `server-monitoring-status ${liveCount ? 'is-live' : connectingCount ? 'is-connecting' : 'is-ssh-required'}`;
  els.serverMonitoringStatus.querySelector('span').textContent = `${liveCount} of ${eligibleCount} live`;
  els.serverMonitoringConnectAllButton.disabled = monitoring.connectingAll || !eligibleCount;
  els.serverMonitoringConnectAllButton.dataset.action = allConnected ? 'disconnect' : 'connect';
  els.serverMonitoringConnectAllButton.classList.toggle('danger', allConnected);
  els.serverMonitoringConnectAllButton.querySelector('use').setAttribute('href', `#icon-${allConnected ? 'power' : 'server'}`);
  const bulkLabel = monitoring.connectingAll
    ? bulkAction === 'disconnect' ? 'Disconnecting...' : 'Connecting...'
    : allConnected ? 'Disconnect all' : 'Connect all';
  els.serverMonitoringConnectAllButton.querySelector('span').textContent = bulkLabel;
  els.serverMonitoringConnectAllButton.setAttribute('aria-label', bulkLabel);
}

async function stopServerMonitoring(projectId = '') {
  const entries = projectId ? [state.serverMonitoring.entries[String(projectId)]] : Object.values(state.serverMonitoring.entries);
  await Promise.all(entries.filter(Boolean).map(async (entry) => {
    const sessionId = entry.sessionId;
    entry.sessionId = '';
    entry.terminalSessionId = '';
    if (sessionId) await window.deployerx.stopServerMonitoring(sessionId).catch(() => {});
  }));
}

async function startServerMonitoringForProject(project, terminalSession = getConnectedTerminalSession(project?.id)) {
  if (!project || isVncServerType(project.serverType)) return false;
  if (state.setup.mode === 'local' ? !activeWorkspaceCanUseServer('server.monitor', project.id)
    : !terminalSession?.sessionId || !terminalSession.connected) return false;
  reconcileServerMonitoringEntries();
  const entry = state.serverMonitoring.entries[String(project.id)];
  if (entry.sessionId) return true;
  entry.sample = null;
  entry.history = [];
  const sessionId = `monitor_${window.crypto.randomUUID()}`;
  entry.sessionId = sessionId;
  entry.terminalSessionId = terminalSession?.sessionId || '';
  entry.status = 'connecting';
  entry.error = '';
  renderServerMonitoring();
  try {
    const selectedUser = (project.ssh?.users || []).find((user) => user.id === terminalSession?.sshUserId) || defaultTerminalUser(project);
    const monitoringProject = structuredClone(project);
    if (selectedUser) monitoringProject.ssh = { ...monitoringProject.ssh, ...selectedUser };
    await window.deployerx.startServerMonitoring({ sessionId, project: monitoringProject, sshUserId: selectedUser?.id });
    return true;
  } catch (error) {
    if (entry.sessionId !== sessionId) return false;
    entry.sessionId = '';
    entry.terminalSessionId = '';
    entry.status = 'error';
    entry.error = error.message || 'Could not start monitoring.';
    renderServerMonitoring();
    return false;
  }
}

async function selectServerForMonitoring(projectId) {
  const project = state.projects.find((item) => String(item.id) === String(projectId));
  if (!project) return;
  state.serverMonitoring.selectedProjectId = String(project.id);
  renderProjects();
  renderServerMonitoring();
  requestAnimationFrame(() => els.serverMonitoringBoard.querySelector(`[data-monitoring-project="${CSS.escape(String(project.id))}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
}

function resolveServerMonitoringProject() {
  const findSshProject = (projectId) => state.projects.find((project) => (
    String(project.id) === String(projectId) && !isVncServerType(project.serverType)
  ));
  const pinned = state.projects
    .filter((project) => project.pinned)
    .sort((first, second) => (
      Number(serverPrimaryConnectionActive(second)) - Number(serverPrimaryConnectionActive(first))
      || (first.name || '').localeCompare(second.name || '')
    ));
  const orderedProjects = [...pinned, ...groupProjects().flatMap((group) => group.items)]
    .filter((project, index, projects) => projects.findIndex((item) => String(item.id) === String(project.id)) === index);
  return findSshProject(state.serverMonitoring.selectedProjectId)
    || (getConnectedTerminalSession(state.activeProject?.id) ? findSshProject(state.activeProject.id) : null)
    || orderedProjects.find((project) => !isVncServerType(project.serverType) && getConnectedTerminalSession(project.id))
    || orderedProjects.find((project) => !isVncServerType(project.serverType))
    || orderedProjects[0]
    || null;
}

function syncServerMonitoringProjectSelection() {
  const project = resolveServerMonitoringProject();
  state.serverMonitoring.selectedProjectId = project ? String(project.id) : '';
  return project;
}

async function connectServerMonitoringSsh(projectId = state.serverMonitoring.selectedProjectId, options = {}) {
  const project = state.projects.find((item) => String(item.id) === String(projectId));
  if (!project || isVncServerType(project.serverType)) return false;
  reconcileServerMonitoringEntries();
  const entry = state.serverMonitoring.entries[String(project.id)];
  const connectedSession = getConnectedTerminalSession(project.id);
  if (connectedSession || state.setup.mode === 'local') {
    if (options.restart) await stopServerMonitoring(project.id);
    return startServerMonitoringForProject(project, connectedSession);
  }
  const tabs = getTerminalTabs(project.id, true);
  let terminalSession = tabs.find(session => session.sessionId) || getTerminalSession(project.id);
  if (terminalSession.readOnly) {
    terminalSession = tabs.find(session => !session.readOnly);
    if (!terminalSession) {
      terminalSession = createTerminalTabSession(project.id);
      tabs.push(terminalSession);
    }
  }
  entry.status = terminalSession?.sessionId ? 'connecting-ssh' : 'ssh-required';
  entry.error = '';
  renderServerMonitoring();
  await connectTerminal(project, terminalSession, { useDefaultUser: Boolean(options.useDefaultUser) });
  entry.status = terminalSession?.connected ? 'connecting' : terminalSession?.sessionId ? 'connecting-ssh' : 'ssh-required';
  renderServerMonitoring();
  if (terminalSession?.connected) return startServerMonitoringForProject(project, terminalSession);
  return false;
}

async function connectAllServerMonitoring() {
  if (state.serverMonitoring.connectingAll) return;
  state.serverMonitoring.connectingAll = true;
  state.serverMonitoring.bulkAction = 'connect';
  renderServerMonitoring();
  try {
    for (const projectId of state.serverMonitoring.order) {
      const project = serverMonitoringProjects().find((item) => String(item.id) === String(projectId));
      if (project) await connectServerMonitoringSsh(project.id, { useDefaultUser: true });
    }
  } finally {
    state.serverMonitoring.connectingAll = false;
    state.serverMonitoring.bulkAction = '';
    renderServerMonitoring();
  }
}

async function disconnectAllServerMonitoring() {
  if (state.serverMonitoring.connectingAll) return;
  state.serverMonitoring.connectingAll = true;
  state.serverMonitoring.bulkAction = 'disconnect';
  renderServerMonitoring();
  try {
    const projects = serverMonitoringProjects();
    await stopServerMonitoring();
    if (state.setup.mode === 'local') return;
    for (const project of projects) {
      const projectId = String(project.id);
      for (const terminalSession of getTerminalTabs(projectId) || []) {
        if (!terminalSession.sessionId) continue;
        try {
          await window.deployerx.stopTerminal(terminalSession.sessionId);
        } catch {}
        removeTerminalSessionRegistration(terminalSession.sessionId);
      }
      const tabs = getTerminalTabs(projectId) || [];
      const agentTabs = tabs.filter(session => session.readOnly);
      for (const session of tabs) {
        if (!session.readOnly) disposeTerminalPane(session);
      }
      state.terminalTabCounters[projectId] = 0;
      state.terminalSessions[projectId] = agentTabs;
      delete state.activeTerminalTabIds[projectId];
      const entry = state.serverMonitoring.entries[projectId];
      if (entry) {
        entry.status = 'ssh-required';
        entry.sample = null;
        entry.history = [];
        entry.error = '';
      }
    }
    if (state.activeProject?.id) applyTerminalSessionToState(String(state.activeProject.id));
    renderProjects();
  } finally {
    state.serverMonitoring.connectingAll = false;
    state.serverMonitoring.bulkAction = '';
    renderServerMonitoring();
  }
}

let workspaceWindowVisible = true;
const changedMonitoringCards = new Set();
let monitoringLayoutChanged = false;
let monitoringPaintFrame = 0;

function scheduleMonitoringPaint(projectId, layoutChanged) {
  if (state.currentView !== 'server-monitoring' || !workspaceWindowVisible || document.hidden) return;
  changedMonitoringCards.add(projectId);
  monitoringLayoutChanged ||= layoutChanged;
  if (monitoringPaintFrame) return;
  monitoringPaintFrame = requestAnimationFrame(() => {
    monitoringPaintFrame = 0;
    if (state.currentView === 'server-monitoring' && workspaceWindowVisible && !document.hidden) {
      if (monitoringLayoutChanged) renderServerMonitoring();
      else {
        for (const project of state.projects) {
          const id = String(project.id);
          if (!changedMonitoringCards.has(id)) continue;
          const entry = state.serverMonitoring.entries[id];
          const card = els.serverMonitoringBoard.querySelector('[data-monitoring-project="' + CSS.escape(id) + '"]');
          if (entry && card) card.replaceWith(renderServerMonitoringCard(project, entry));
        }
      }
    }
    changedMonitoringCards.clear();
    monitoringLayoutChanged = false;
  });
}

function refreshVisibleWorkspace() {
  if (!workspaceWindowVisible || document.hidden) return;
  if (state.currentView === 'server-monitoring') renderServerMonitoring();
}
window.deployerx?.onWindowVisibility?.((visible) => {
  if (workspaceWindowVisible === visible) return;
  workspaceWindowVisible = visible;
  refreshVisibleWorkspace();
});
document.addEventListener('visibilitychange', refreshVisibleWorkspace);

function handleServerMonitoringEvent(event = {}) {
  const monitoring = state.serverMonitoring.entries[event.projectId];
  if (!monitoring || !event.sessionId || monitoring.sessionId !== event.sessionId) return;
  const previousStatus = monitoring.status;
  if (event.type === 'status') {
    monitoring.status = event.status || monitoring.status;
  } else if (event.type === 'error') {
    monitoring.status = 'error';
    monitoring.error = event.message || 'Metrics could not be collected.';
  } else if (event.type === 'sample' && event.sample) {
    monitoring.status = 'live';
    monitoring.error = '';
    monitoring.sample = event.sample;
    monitoring.history.push({ at: Date.parse(event.sample.sampledAt) || Date.now(), cpu: Number(event.sample.cpu?.usagePercent) || 0, memory: Number(event.sample.memory?.usagePercent) || 0, receive: Number(event.sample.network?.receiveBytesPerSecond) || 0, transmit: Number(event.sample.network?.transmitBytesPerSecond) || 0 });
    if (monitoring.history.length > 150) monitoring.history.splice(0, monitoring.history.length - 150);
  }
  scheduleMonitoringPaint(monitoring.projectId, monitoring.status !== previousStatus);
  if (state.activeProject?.id === monitoring.projectId) renderLiveMetrics();
}

function applyServerMonitoringFullscreen(enabled) {
  const active = Boolean(enabled);
  els.appShell?.classList.toggle('server-monitoring-fullscreen', active);
  els.serverMonitoringFullscreenButton.setAttribute('aria-pressed', String(active));
  els.serverMonitoringFullscreenButton.setAttribute('aria-label', 'Enter full screen monitoring');
  els.serverMonitoringFullscreenButton.title = 'Full screen';
  els.serverMonitoringFullscreenButton.querySelector('use')?.setAttribute('href', '#icon-maximize');
  if (active) els.serverMonitoringFullscreenButton.blur();
  syncServerMonitoringGroupRotation();
}

async function setServerMonitoringFullscreen(enabled) {
  const requested = Boolean(enabled);
  applyServerMonitoringFullscreen(requested);
  try {
    const active = await window.deployerx.setServerMonitoringFullscreen({ enabled: requested });
    if (Boolean(active) !== requested) {
      throw new Error(requested ? 'Windows did not enter full screen.' : 'Windows did not exit full screen.');
    }
    applyServerMonitoringFullscreen(active);
    return active;
  } catch (error) {
    if (!requested) applyServerMonitoringFullscreen(false);
    throw error;
  }
}

function showView(view) {
  closeTopNotificationsMenu();
  workspaceSearch.close();
  if (els.hostPicker.matches(':popover-open')) els.hostPicker.hidePopover();
  const moduleByView = {
    dashboard: 'overview',
    servers: 'hosts',
    sftp: 'hosts',
    project: 'hosts',
    'ssh-file': 'ssh',
    'server-monitoring': 'monitoring',
  };
  const viewByModule = {
    overview: 'dashboard',
    hosts: 'servers',
    ssh: 'servers',
    monitoring: 'server-monitoring',
  };
  const requestedModule = moduleByView[view];
  if (['cloud', 'local'].includes(state.setup.mode) && state.teams.activeTeam && requestedModule && !activeWorkspaceCanModule(requestedModule)) {
    const fallbackModule = state.teams.moduleCatalog.find((module) => activeWorkspaceCanModule(module.key));
    view = fallbackModule ? viewByModule[fallbackModule.key] : 'team';
  }
  if (['cloud', 'local'].includes(state.setup.mode) && !state.teams.activeTeamId && !['team', 'profile'].includes(view)) {
    view = 'team';
  }
  if (view !== 'ssh-file' && state.sshEditor.loading) resetSshEditor();
  if (state.currentView === 'team' && view !== 'team') showMcpToken(false);
  if (view === 'team' && state.currentView !== 'team') {
    state.beforeSettings = state.currentView;
  }
  state.currentView = view;
  els.appShell.classList.toggle('settings-active', view === 'team');
  showFileHostPicker(view === 'sftp');
  syncWorkspaceHeader();
  if (view === 'team') renderSettingsView();
  if (view === 'profile') renderProfileView();
  const isDashboard = view === 'dashboard';
  const isServerMonitoring = view === 'server-monitoring';
  const isServers = view === 'servers';
  const isProject = view === 'project' || view === 'sftp';
  const isSshFile = view === 'ssh-file';
  if (isSshFile && !sshEditorMonacoEditor) initializeSshEditorMonaco();
  const isProfile = view === 'profile';
  const isTeam = view === 'team';
  const isFullPageView = isProfile || isSshFile || isTeam;
  if (!isServerMonitoring && els.appShell?.classList.contains('server-monitoring-fullscreen')) {
    setServerMonitoringFullscreen(false).catch(() => applyServerMonitoringFullscreen(false));
  }
  document.body.classList.toggle('project-view-active', isProject);
  els.appShell?.classList.toggle('full-page-view', isFullPageView);
  els.dashboardView.classList.toggle('hidden', !isDashboard);
  if (isDashboard) renderRecentActivity();
  els.serverMonitoringView.classList.toggle('hidden', !isServerMonitoring);
  els.serversView.classList.toggle('hidden', !isServers);
  els.projectView.classList.toggle('hidden', !isProject);
  els.projectView.classList.toggle('choosing-host', view === 'sftp');
  syncActiveServerTab();
  els.sshFileView.classList.toggle('hidden', !isSshFile);
  els.profileView.classList.toggle('hidden', !isProfile);
  els.teamView.classList.toggle('hidden', !isTeam);
  els.serversButton.classList.toggle('active', isServers);
  els.accountSettings.classList.toggle('active', isTeam);
  const showRdp = Boolean(isProject && isRdpProject() && state.rdpSessionId && state.rdpProjectId === state.activeProject?.id);
  if (showRdp) requestAnimationFrame(syncRdpSize);
  if (isServerMonitoring) {
    renderServerMonitoring();
    for (const project of serverMonitoringProjects()) {
      const terminalSession = getConnectedTerminalSession(project.id);
      if (terminalSession && !state.serverMonitoring.entries[String(project.id)]?.sessionId) {
        startServerMonitoringForProject(project, terminalSession).catch(() => {});
      }
    }
  }
  activeRdpClient?.syncKeyboardFocus?.();
  if (isProject && state.activeProjectTab === 'ssh') restoreTerminalInteraction();
}

function setProjectTab(tab) {
  if (isRdpProject()) {
    state.activeProjectTab = 'rdp';
    syncWorkspaceHeader();
    els.projectSshTab.classList.remove('active');
    els.projectFtpTab.classList.remove('active');
    els.projectSshStatus.classList.remove('hidden');
    els.detailsSummary.classList.remove('hidden');
    els.disconnectTerminalButton.classList.remove('hidden');
    els.sshWorkspace.classList.add('hidden');
    els.ftpWorkspace.classList.add('hidden');
    els.rdpWorkspace.classList.remove('hidden');
    requestAnimationFrame(syncRdpSize);
    return;
  }
  state.activeProjectTab = tab === 'ftp' ? 'ftp' : 'ssh';
  syncWorkspaceHeader();
  syncActiveServerTab();
  const isFtp = state.activeProjectTab === 'ftp';
  if (isFtp) fileWorkspace.lastHost = state.activeProject?.id;
  const ftpSession = getFtpSession(state.activeProject?.id, isFtp);
  if (isFtp && ftpSession && !ftpSession.protocol) {
    ftpSession.protocol = fileProtocolLabel(state.activeProject);
    ftpSession.terminalTabId = getTerminalSession()?.tabId || '';
  }
  if (ftpSession) ftpSession.tabSelected = isFtp;
  const bar = els.terminalTabs.parentElement;
  const container = isFtp ? els.ftpWorkspace : els.sshWorkspace.querySelector('.terminal-main');
  if (bar.parentElement !== container) container.prepend(bar);
  showFileHostPicker(false);
  const isSsh = !isFtp;
  els.projectSshTab.hidden = !state.activeProject?.ssh?.host && isFtp;
  els.projectSshTab.classList.toggle('active', isSsh);
  els.projectFtpTab.classList.toggle('active', isFtp);
  els.projectSshTab.setAttribute('aria-selected', String(isSsh));
  els.projectFtpTab.setAttribute('aria-selected', String(isFtp));
  els.projectSshStatus.classList.toggle('hidden', !isSsh);
  els.detailsSummary.classList.toggle('hidden', !isSsh);
  els.disconnectTerminalButton.classList.toggle('hidden', !isSsh);
  els.sshWorkspace.classList.toggle('hidden', !isSsh);
  els.ftpWorkspace.classList.toggle('hidden', !isFtp);
  els.rdpWorkspace.classList.add('hidden');
  renderTerminalTabs();
  if (isFtp) {
    renderFtpBrowser();
    if (!state.ftpLocalLoaded) {
      ensureActiveProjectLocalFtpReady().catch((error) => showAlert(error.message || 'Could not load local files.'));
    }
  } else {
    restoreTerminalInteraction();
  }
}

function moveFocusBeforeHide(container, preferredTarget = null) {
  if (!container?.contains(document.activeElement)) return;
  const target = preferredTarget instanceof HTMLElement
    && preferredTarget.isConnected
    && !preferredTarget.hasAttribute('disabled')
    && preferredTarget.offsetParent !== null
    ? preferredTarget
    : null;
  if (target) target.focus({ preventScroll: true });
  else document.activeElement?.blur?.();
}

const modalOpeners = new WeakMap();

function setModalVisible(visible, modal) {
  dropdowns.close();
  if (visible && els.hostPicker.matches(':popover-open')) els.hostPicker.hidePopover();
  // Prompts manage their own return target, including the choice to suppress focus.
  if (modal !== els.confirmModal && modal !== els.terminalUserPromptModal) {
    if (visible && modal.classList.contains('hidden')) modalOpeners.set(modal, document.activeElement);
    if (!visible) {
      moveFocusBeforeHide(modal, modalOpeners.get(modal));
      modalOpeners.delete(modal);
    }
  }
  modal.classList.toggle('hidden', !visible);
}

function modalFocusableElements(modal) {
  return [...modal.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')]
    .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') &&
      element.getClientRects().length && element.getAttribute('aria-hidden') !== 'true' && element.checkVisibility({ visibilityProperty: true }));
}

function showToast(message, { tone = 'default', duration = 2600, category } = {}) {
  if (!els.toast || (category && !notificationProfile.allows(category))) return;
  window.clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.toggle('error', tone === 'error');
  els.toast.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  els.toast.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite');
  els.toast.classList.add('visible');
  toastTimer = window.setTimeout(() => {
    els.toast.classList.remove('visible');
  }, duration);
}

function showAlert(message) {
  let safeMessage = String(message || 'Something went wrong.').trim();
  safeMessage = safeMessage.replace(/^Error invoking remote method '[^']+':\s*/i, '');
  if (/^(?:TypeError|ReferenceError|RangeError|SyntaxError):/i.test(safeMessage) || /Cannot read properties of (?:undefined|null)/i.test(safeMessage)) {
    safeMessage = 'This action is temporarily unavailable. Please try again.';
  }
  showToast(safeMessage, { tone: 'error', duration: 6000 });
}

async function checkForAppUpdates() {
  if (!window.deployerx?.checkForUpdates || pendingActions.has('app:update:check')) return;
  pendingActions.add('app:update:check');
  setButtonLoading(els.appUpdateCheckButton, true);
  try {
    const update = await window.deployerx.checkForUpdates();
    applyAppUpdateState(update, { announce: true });
    if (update.status === 'up-to-date') showToast('DeployerX is already on the latest published release.');
    if (update.status === 'portable' || update.status === 'development' || update.status === 'unsupported') {
      showToast(update.message || 'Automatic updates are not available for this build.');
    }
  } catch (error) {
    showAlert(error.message || 'Could not check for updates.');
  } finally {
    pendingActions.delete('app:update:check');
    setButtonLoading(els.appUpdateCheckButton, false);
    renderAppUpdateCard();
  }
}

function promptUpdateInstall() {
  const update = state.app.updates;
  const dialog = document.getElementById('updateInstallDialog');
  if (dialog.open || update.status !== 'downloaded' || pendingActions.has('app:update:install')) return;
  closeTopNotificationsMenu();
  const version = update.downloadedVersion || update.availableVersion;
  document.getElementById('updateInstallVersion').textContent = 'DeployerX ' + version + ' · 100% downloaded';
  dialog.showModal();
  document.getElementById('updateInstallLater').focus();
}

async function handleUpdateAction() {
  const { status } = state.app.updates;
  if (status === 'downloaded') return promptUpdateInstall();
  if (status === 'manual-update') return openReleasesPage();
  if (status !== 'available' || pendingActions.has('app:update:download')) return;
  pendingActions.add('app:update:download');
  try {
    const update = await window.deployerx.downloadUpdate();
    applyAppUpdateState(update, { announce: true });
  } catch (error) {
    showAlert(error.message || 'Could not download the update.');
    await refreshAppUpdateState();
  } finally {
    pendingActions.delete('app:update:download');
  }
}

async function installAppUpdate() {
  const dialog = document.getElementById('updateInstallDialog');
  if (!dialog.open || state.app.updates.status !== 'downloaded' || pendingActions.has('app:update:install')) return;
  pendingActions.add('app:update:install');
  dialog.close();
  try {
    await window.deployerx.installUpdate();
  } catch (error) {
    showAlert(error.message || 'Could not install the downloaded update.');
  } finally {
    pendingActions.delete('app:update:install');
  }
}

async function openReleasesPage() {
  if (!window.deployerx?.openReleasesPage) return;
  try {
    await window.deployerx.openReleasesPage();
  } catch (error) {
    showAlert(error.message || 'Could not open the GitHub releases page.');
  }
}

window.alert = showAlert;

function friendlyAuthError(error, fallback = 'Something went wrong. Please try again.') {
  let message = String(error?.message || error || '').trim();
  message = message.replace(/^Error invoking remote method '[^']+':\s*/i, '');
  message = message.replace(/^Error:\s*/i, '');
  message = message.replace(/^Firebase error:\s*/i, '');

  const normalized = message.replace(/[_-]/g, ' ').toLowerCase();
  if (normalized.includes('invalid login credentials') || normalized.includes('invalid password')) {
    return 'Invalid email or password.';
  }
  if (normalized.includes('email not found')) return 'No account was found for this email.';
  if (normalized.includes('email exists')) return 'An account already exists for this email.';
  if (normalized.includes('invalid email')) return 'Enter a valid email address.';
  if (normalized.includes('weak password')) return 'Use a stronger password with at least 6 characters.';
  if (
    normalized.includes('too many attempts') ||
    normalized.includes('quota exceeded') ||
    normalized.includes('resource exhausted') ||
    normalized.includes('too many requests')
  ) {
    return 'The cloud service is temporarily busy. Please wait a moment and try again.';
  }
  if (normalized.includes('user disabled')) return 'This account has been disabled.';
  if (normalized.includes('operation not allowed')) return 'Email and password sign-in is not enabled for this app.';
  if (normalized.includes('expired oob code') || normalized.includes('invalid oob code')) {
    return 'That link is no longer valid. Request a new one and try again.';
  }
  if (normalized.includes('token expired') || normalized.includes('invalid id token')) {
    return 'Your session expired. Please sign in again.';
  }
  if (normalized.includes('auth:') || normalized.includes('remote method')) return fallback;
  return message || fallback;
}

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (!bytes) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size >= 10 || unitIndex === 0 ? Math.round(size) : size.toFixed(1)} ${units[unitIndex]}`;
}

function formatFtpDate(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function parentFtpPath(remotePath) {
  const normalized = String(remotePath || '.').replace(/\\/g, '/').replace(/\/+/g, '/') || '.';
  if (normalized === '/' || normalized === '.') return normalized;
  const absolute = normalized.startsWith('/');
  const parts = normalized.split('/').filter(Boolean);
  parts.pop();
  if (!parts.length) return absolute ? '/' : '.';
  return `${absolute ? '/' : ''}${parts.join('/')}`;
}

function fileNameFromPath(filePath = '') {
  return String(filePath || '').replace(/\\/g, '/').split('/').filter(Boolean).pop() || String(filePath || '');
}

function hasDraggedFiles(dataTransfer) {
  return Array.from(dataTransfer?.types || []).includes('Files');
}

function hasFtpDragType(dataTransfer, type) {
  return Array.from(dataTransfer?.types || []).includes(type);
}

function readFtpDragData(dataTransfer, type) {
  try {
    return JSON.parse(dataTransfer?.getData(type) || 'null');
  } catch {
    return null;
  }
}

function ftpDropDirectoryFromEvent(event, pane) {
  const browser = pane === 'local' ? els.ftpLocalBrowser : els.ftpRemoteBrowser;
  const row = event.target?.closest?.('.ftp-row[data-entry-type="directory"]');
  if (!row || !browser?.contains(row)) return null;
  return { path: row.dataset.entryPath || '', row, name: row.dataset.entryName || '' };
}

function setFtpDropActive(pane, active, destination = null) {
  const browser = pane === 'local' ? els.ftpLocalBrowser : els.ftpRemoteBrowser;
  if (!browser) return;

  browser.querySelectorAll('.ftp-row.is-drop-target').forEach((row) => row.classList.remove('is-drop-target'));
  browser.classList.toggle('is-drop-target', Boolean(active));
  if (!active) {
    browser.removeAttribute('data-drop-label');
    return;
  }

  const action = pane === 'local' ? 'download' : 'upload';
  browser.dataset.dropLabel = destination?.name ? `Drop to ${action} into ${destination.name}` : `Drop to ${action}`;
  destination?.row?.classList.add('is-drop-target');
}

function resetFtpDropState() {
  ftpLocalDragDepth = 0;
  ftpRemoteDragDepth = 0;
  setFtpDropActive('local', false);
  setFtpDropActive('remote', false);
}

async function droppedFtpLocalPaths(event) {
  const files = Array.from(event.dataTransfer?.files || []);
  const paths = [];

  for (const file of files) {
    let localPath = String(file?.path || '');
    if (!localPath && window.deployerx?.getPathForDroppedFile) {
      localPath = String(window.deployerx.getPathForDroppedFile(file) || '');
    }
    if (localPath) paths.push(localPath);
  }

  return [...new Set(paths)];
}

function filteredEntries(entries, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return entries;
  return entries.filter((entry) => `${entry.name} ${entry.mode || ''}`.toLowerCase().includes(needle));
}

function setButtonLoading(button, loading) {
  if (!button) return;
  button.classList.toggle('is-loading', loading);
  button.disabled = loading;
  if (loading) button.setAttribute('aria-busy', 'true');
  else button.removeAttribute('aria-busy');
}

async function withButtonLoading(actionKey, button, task) {
  if (pendingActions.has(actionKey)) return undefined;
  pendingActions.add(actionKey);
  setButtonLoading(button, true);
  try {
    return await task();
  } finally {
    pendingActions.delete(actionKey);
    setButtonLoading(button, false);
    if (actionKey.startsWith('ftp:upload:') || actionKey.startsWith('ftp:download:')) syncFileActions();
  }
}

async function answerConfirmation(confirmed) {
  const modal = els.confirmModal;
  const resolve = confirmModalResolve;
  if (!resolve || modal.hasAttribute('aria-busy')) return;
  if (confirmed && modal.dataset.summary === 'disconnect') {
    modal.setAttribute('aria-busy', 'true');
    els.confirmModalCancelButton.setAttribute('aria-disabled', 'true');
    els.confirmModalConfirmButton.setAttribute('aria-disabled', 'true');
    const motion = modal.querySelector('.disconnect-symbol').getAnimations({ subtree: true });
    if (motion.length) await Promise.allSettled(motion.map(animation => animation.finished));
    // A workspace change or a replacement prompt can dismiss this one mid-animation.
    if (confirmModalResolve !== resolve) return;
  }
  closeConfirmModal(confirmed);
}

function closeConfirmModal(confirmed, { restoreFocus = true } = {}) {
  if (!confirmModalResolve) return;
  const resolve = confirmModalResolve;
  const focusOrigin = confirmModalFocusOrigin;
  confirmModalResolve = null;
  confirmationRequest = null;
  confirmModalFocusOrigin = null;
  els.confirmModal.close();
  setModalVisible(false, els.confirmModal);
  els.confirmModal.removeAttribute('aria-busy');
  els.confirmModalCancelButton.removeAttribute('aria-disabled');
  els.confirmModalConfirmButton.removeAttribute('aria-disabled');
  resolve(Boolean(confirmed));
  if (restoreFocus && focusOrigin?.isConnected) {
    if (!document.activeElement || document.activeElement === document.body) focusOrigin.focus({ preventScroll: true });
  }
}

function confirmDesktopDisconnect(project, protocol) {
  return confirmDangerousAction(
    `Disconnect ${project?.name || 'this desktop'}?`,
    'You’ll stay signed in unless Windows ends the session.',
    'Disconnect',
    { disconnect: desktopConnectionAddress(project, protocol) }
  );
}

function renderConfirmationSummary({ importPreview, stop, disconnect, identity, address }) {
  const panel = document.getElementById('confirmationSummary');
  els.confirmModal.dataset.summary = importPreview ? 'import' : stop ? 'stop' : disconnect ? 'disconnect' : '';
  els.confirmModalAddress.textContent = disconnect || identity?.address || address || '';
  panel.hidden = !importPreview && !stop && !identity;
  panel.replaceChildren();
  if (panel.hidden) return;
  if (identity) {
    const fingerprint = document.createElement('code');
    fingerprint.className = 'prompt-fingerprint';
    // Keep each byte together when wrapping, without changing the copied fingerprint.
    for (const part of identity.fingerprint.split(/(?<=:)/)) {
      fingerprint.append(part, document.createElement('wbr'));
    }
    panel.append('SHA-256 fingerprint', fingerprint);
    return;
  }

  const rows = document.createElement('dl');
  rows.className = 'connection-summary';
  const add = (label, value) => {
    const name = document.createElement('dt');
    const detail = document.createElement('dd');
    name.textContent = label;
    detail.textContent = value;
    rows.append(name, detail);
  };
  if (importPreview) {
    const { file, hosts, groups } = importPreview;
    const card = document.createElement('div');
    card.className = 'import-file';
    card.innerHTML = icon('file') + '<div><strong></strong><small></small></div>';
    card.querySelector('strong').textContent = file;
    card.querySelector('small').textContent = serverCountLabel(hosts.length) + ' · ' +
      groups + (groups === 1 ? ' group' : ' groups');
    panel.append(card);
    for (const host of hosts) add(host.name, host.address || '—');
    panel.append(rows);
    const tip = document.createElement('p');
    tip.textContent = 'If names match, you can choose whether to replace the existing hosts.';
    panel.append(tip);
  } else {
    const terminals = Object.values(state.terminalSessions).flat().filter(session => session?.sessionId || session?.mcpSessionId);
    const files = Object.values(state.ftpSessions).flat().filter(session => session?.sessionId);
    const sessions = [...terminals, ...files];
    if (state.rdpSessionId) sessions.push({ projectId: state.rdpProjectId, connected: state.rdpStatus === 'connected' });
    const hosts = new Set(sessions.filter(session => session.connected || session.mcpSessionId).map(session => session.projectId));
    const transfers = fileWorkspace.transfers.filter(job => job.status === 'active').length +
      terminals.filter(session => session.upload?.active).length;
    add('Connected hosts', hosts.size);
    add('Open sessions', sessions.length);
    add('Transfers in progress', transfers);
    panel.append(rows);
  }
}

function confirmDangerousAction(message, detail = '', confirmLabel = 'Confirm', summary = {}) {
  if (confirmModalResolve) closeConfirmModal(false, { restoreFocus: false });
  const account = confirmLabel === 'Sign out' && state.setup.mode !== 'local' ? state.auth.session?.email : '';
  renderConfirmationSummary({ address: account, ...summary });
  actionPrompt.setAction(els.confirmModal, confirmLabel);
  els.confirmModalTitle.textContent = message;
  els.confirmModalDetail.textContent = detail;
  els.confirmModalConfirmLabel.textContent = confirmLabel;
  confirmModalFocusOrigin = document.activeElement;
  setModalVisible(true, els.confirmModal);
  // Native stacking keeps confirmations interactive above an open form or history dialog.
  els.confirmModal.showModal();
  els.confirmModalCancelButton.focus({ preventScroll: true });
  return new Promise(resolve => { confirmModalResolve = resolve; });
}

function closeTerminalUserPrompt(result = null, { restoreFocus = true } = {}) {
  const resolve = terminalUserPromptResolve;
  const focusOrigin = terminalUserPromptFocusOrigin;
  terminalUserPromptResolve = null;
  terminalUserPromptFocusOrigin = null;
  state.terminalUserPrompt = null;
  moveFocusBeforeHide(els.terminalUserPromptModal, restoreFocus ? focusOrigin : null);
  setModalVisible(false, els.terminalUserPromptModal);
  els.terminalUserPromptList.replaceChildren();
  els.terminalUserPromptModal.setAttribute('aria-hidden', 'true');
  if (resolve) resolve(result);
  if (restoreFocus && focusOrigin?.isConnected) {
    requestAnimationFrame(() => focusOrigin.focus({ preventScroll: true }));
  }
}

function readTerminalUserPromptSelection() {
  const selected = els.terminalUserPromptList.querySelector('input[name="terminal-user"]:checked');
  return selected?.value || '';
}

function submitTerminalUserPrompt(event) {
  event?.preventDefault?.();
  const selectedId = readTerminalUserPromptSelection();
  if (!selectedId) {
    els.terminalUserPromptList.querySelector('input[name="terminal-user"]')?.focus();
    return;
  }
  const user = state.terminalUserPrompt?.users?.find((item) => item.id === selectedId);
  closeTerminalUserPrompt(user ? structuredClone(user) : null);
}

function promptForTerminalUser(project, terminalSession, { confirmSingle = false, protocol = 'SSH' } = {}) {
  const users = (project.ssh?.users || []).filter(user => user?.id);
  if (!users.length || (users.length === 1 && !confirmSingle)) return Promise.resolve(users[0] || null);
  return promptForConnectionUser(project, users, {
    protocol, ssh: true, preferred: terminalSession?.sshUserId,
    address: `${project.ssh.host} · Port ${project.ssh.port || 22}`
  });
}

function promptForFtpUser(project) {
  const users = (project.ftp?.users || []).filter(user => user?.id);
  if (users.length <= 1) return Promise.resolve(users[0] || null);
  const protocol = fileProtocolLabel(project);
  return promptForConnectionUser(project, users, {
    protocol, address: protocol + ' · ' + (project.ftp.host || project.ssh?.host || project.name)
  });
}

function promptForConnectionUser(project, users, { protocol, address, ssh = false, preferred }) {
  if (terminalUserPromptResolve) closeTerminalUserPrompt(null, { restoreFocus: false });
  const hasSsh = Boolean(String(project?.ssh?.host || '').trim());
  const defaultId = ssh ? project.ssh.defaultUserId : project.ftp.defaultUserId;
  const preferredId = users.find(user => user.id === preferred)?.id || users.find(user => user.id === defaultId)?.id || users[0].id;
  state.terminalUserPrompt = { projectId: project.id, users: structuredClone(users), ssh };
  els.terminalUserPromptTitle.textContent = `Connect to ${project.name || 'this host'}`;
  document.getElementById('connectionUserLabel').textContent = protocol + ' user';
  els.terminalUserPromptDetail.textContent = address;
  els.terminalUserPromptList.replaceChildren(...users.map((user, index) => {
    const option = document.createElement('label');
    option.className = 'terminal-user-option';
    const authLabel = user.authType === 'key'
      ? (ssh ? 'SSH key authentication' : 'Private key authentication')
      : ssh || user.authType === 'password'
        ? 'Password authentication'
        : hasSsh ? 'Reuse SSH authentication' : 'No FTP authentication';
    const defaultLabel = user.id === defaultId ? ' · Default' : '';
    const name = ssh ? user.username || `${protocol} user ${index + 1}` : modalFtpUserLabel(user, index, { hasSsh });
    option.innerHTML = `
      <input type="radio" name="terminal-user" value="${escapeHtml(user.id)}" ${user.id === preferredId ? 'checked' : ''} required />
      <span class="terminal-user-option-copy">
        <strong>${escapeHtml(name)}</strong>
        <small>${escapeHtml(authLabel + defaultLabel)}</small>
      </span>`;
    return option;
  }));

  terminalUserPromptFocusOrigin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  setModalVisible(true, els.terminalUserPromptModal);
  els.terminalUserPromptModal.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => els.terminalUserPromptList.querySelector('input:checked')?.focus());
  return new Promise(resolve => { terminalUserPromptResolve = resolve; });
}

function defaultTerminalUser(project) {
  const users = Array.isArray(project?.ssh?.users) ? project.ssh.users.filter((user) => user?.id) : [];
  return users.find((user) => user.id === project?.ssh?.defaultUserId) || users[0] || null;
}

function terminalConnectionProject(project, selectedUser) {
  const connectionProject = structuredClone(project);
  const userId = String(selectedUser?.id || '').trim();
  const user = structuredClone(selectedUser || {});
  connectionProject.ssh = {
    ...connectionProject.ssh,
    ...user,
    users: userId ? [user] : [],
    defaultUserId: userId
  };
  return connectionProject;
}

window.deployerx?.onConfirmationExpired?.(id => {
  if (confirmationRequest?.id !== id) return;
  confirmationRequest.expired = true;
  closeConfirmModal(false);
});

window.deployerx?.onConfirmationRequest?.(async ({ id, message, detail, confirmLabel, importPreview, identity }) => {
  const answer = confirmDangerousAction(message, detail, confirmLabel, { importPreview, identity });
  const request = { id, expired: false };
  confirmationRequest = request;
  const confirmed = await answer;
  if (request.expired) return;
  if (identity) await window.deployerx.resolveRdpCertificate({ id, confirmed });
  else await window.deployerx.resolveConfirmation?.({ id, confirmed });
});

function toggleConnectionAuthFields(authType, passwordField, keyFields) {
  passwordField.classList.toggle('hidden', authType !== 'password');
  keyFields.classList.toggle('hidden', authType !== 'key');
}

function syncSecretToggleButton(button, visible) {
  const showLabel = button.dataset.showLabel || 'Show value';
  const hideLabel = button.dataset.hideLabel || 'Hide value';
  const label = visible ? hideLabel : showLabel;
  const icon = button.querySelector('use');

  button.dataset.secretVisible = visible ? 'true' : 'false';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', visible ? 'true' : 'false');
  button.setAttribute('title', label);
  if (icon) icon.setAttribute('href', visible ? '#icon-eye-off' : '#icon-eye');
}

function setSecretVisibility(button, visible) {
  const input = document.getElementById(button.dataset.secretTarget || '');
  if (!input) return;
  input.type = visible ? 'text' : 'password';
  syncSecretToggleButton(button, visible);
}

function resetSecretVisibility(scope = document) {
  scope.querySelectorAll('[data-secret-toggle]').forEach((button) => setSecretVisibility(button, false));
}

function initializeSecretVisibilityToggles() {
  document.querySelectorAll('[data-secret-toggle]').forEach((button) => {
    syncSecretToggleButton(button, false);
    button.addEventListener('click', () => {
      const visible = button.dataset.secretVisible === 'true';
      setSecretVisibility(button, !visible);
    });
  });
}

function updateAuthFields() {
  const sshRequired = !isRdpModal() && modalHasSshDetails();
  const usesKey = els.modalAuthType.value === 'key';
  toggleConnectionAuthFields(els.modalAuthType.value, els.modalPasswordField, els.modalKeyFields);
  els.modalSshPassword.required = sshRequired && !usesKey;
  els.modalPrivateKey.required = sshRequired && usesKey;
}

function updateFtpAuthFields() {
  const ftpConfigured = !isRdpModal() && modalHasFtpDetails();
  els.modalFtpPasswordField.classList.remove('hidden');
  els.modalFtpHost.required = false;
  els.modalFtpPort.required = false;
  els.modalFtpUsername.required = false;
  els.modalFtpPassword.required = ftpConfigured;
}

function updateTerminalStatus(text, connected = state.terminalConnected) {
  const terminalSession = getTerminalSession();
  if (terminalSession) {
    terminalSession.sessionId = state.activeTerminalSessionId;
    terminalSession.connected = Boolean(connected);
    terminalSession.status = text;
    terminalSession.pendingInput = state.pendingTerminalInput || '';
    terminalSession.outputBuffer = state.terminalOutputBuffer || '';
    if (terminalSession.sessionId) state.terminalSessionProjectIds[terminalSession.sessionId] = terminalSession.projectId;
  }
  state.terminalConnected = Boolean(connected);
  syncDirectoryRail();
  els.terminalStatus.textContent = text;
  syncWorkspaceHeader();
  els.projectView.classList.toggle('terminal-connected', connected);
  els.projectView.classList.toggle(
    'terminal-needs-connect',
    Boolean(state.activeProject && !terminalSession?.readOnly && !state.activeTerminalSessionId && !connected)
  );
  els.disconnectTerminalButton.disabled = !state.activeTerminalSessionId;
  els.connectTerminalButton.disabled = Boolean(state.activeTerminalSessionId || terminalSession?.readOnly)
    || !activeWorkspaceCanUseServer('server.terminal.open', state.activeProject?.id);
  renderSshUploadPanel(terminalSession);
  renderTerminalTabs(terminalSession?.projectId);
  renderProjects();
}

function setTerminalSessionStatus(session, text, connected = session?.connected) {
  if (!session) {
    updateTerminalStatus(text, connected);
    return;
  }

  session.status = text;
  session.connected = Boolean(connected);
  renderTerminalTabs(session.projectId);
  if (isVisibleTerminalSession(session)) {
    state.activeTerminalSessionId = session.sessionId;
    state.terminalConnected = session.connected;
    state.pendingTerminalInput = session.pendingInput || '';
    state.terminalOutputBuffer = session.outputBuffer || '';
    updateTerminalStatus(text, connected);
  } else {
    renderProjects();
  }
}

function appendTerminalSessionOutput(session, data) {
  if (!session) {
    writeTerminalOutput(data);
    return;
  }

  session.output = `${session.output || ''}${String(data ?? '')}`.slice(-terminalReplayLimit);
  writeTerminalOutput(data, session);
}

function fitTerminal() {
  if (els.appShell.classList.contains('hidden') || els.terminal.offsetParent === null) return;
  for (const pane of terminalPanes.values()) {
    if (pane.screen.offsetWidth && pane.screen.offsetHeight) pane.fitAddon.fit();
  }
}

function restoreTerminalInteraction({ focus = true } = {}) {
  requestAnimationFrame(() => {
    if (
      state.currentView !== 'project' ||
      state.activeProjectTab !== 'ssh' ||
      els.terminal.offsetParent === null
    ) return;
    fitTerminal();
    terminal.refresh(0, Math.max(0, terminal.rows - 1));
    resizeActiveTerminal();
    const acceptsInput = state.terminalConnected || (state.activeTerminalSessionId && getTerminalSession()?.connectInline);
    if (focus && acceptsInput && !isWorkspaceOverlayOpen() &&
        !document.activeElement.closest('#terminalFinder, [data-terminal-tab-rename-input]')) terminal.focus();
  });
}

function resizeActiveTerminal() {
  if (!state.activeTerminalSessionId) return;
  window.deployerx.resizeTerminal({
    sessionId: state.activeTerminalSessionId,
    cols: terminal.cols,
    rows: terminal.rows
  })?.catch(() => {});
}

function setSetupVisibility(visible) {
  if (visible) closeTopNotificationsMenu();
  if (visible && els.hostPicker.matches(':popover-open')) els.hostPicker.hidePopover();
  els.startupLoader.classList.add('hidden');
  els.setupModal.classList.toggle('hidden', !visible);
  els.appShell.classList.toggle('hidden', visible);
  if (!visible) els.setupModal.classList.remove('auth-mode');
}

function updateAuthMode(mode) {
  const recovering = mode === 'recover';
  state.auth.authMode = recovering || mode === 'register' ? mode : 'login';
  els.authPanel.classList.toggle('recovering', recovering);
  els.authPassword.closest('.field').classList.toggle('hidden', recovering);
  els.authPassword.required = !recovering;
  const isRegister = state.auth.authMode === 'register';
  els.authPanel.querySelector('.cloud-auth-brand use').setAttribute('href', isRegister ? '#icon-user' : '#icon-lock');
  els.authPanel.querySelector('.cloud-auth-title').textContent = isRegister ? 'Create an account' : 'Sign in';
  els.authPanel.querySelector('.cloud-auth-brand p').textContent = isRegister ? 'Set up a profile for your workspace.' : 'Continue to your workspace.';
  els.emailVerificationNotice.classList.add('hidden');
  els.loginTabButton.classList.toggle('active', !isRegister);
  els.registerTabButton.classList.toggle('active', isRegister);
  els.loginTabButton.setAttribute('aria-selected', String(!isRegister));
  els.registerTabButton.setAttribute('aria-selected', String(isRegister));
  els.signupNameFields.classList.toggle('hidden', !isRegister);
  els.confirmPasswordField.classList.toggle('hidden', !isRegister);
  els.authFirstName.required = isRegister;
  els.authLastName.required = isRegister;
  els.authConfirmPassword.required = isRegister;
  els.authSubmitButton.textContent = isRegister ? 'Create account' : 'Sign in';
  els.authFooterText.textContent = isRegister ? 'Already have an account?' : 'Need an account?';
  els.authFooterSwitchButton.textContent = isRegister ? 'Sign in' : 'Sign up';
  els.authPassword.autocomplete = isRegister ? 'new-password' : 'current-password';
  els.forgotPasswordButton.classList.toggle('hidden', isRegister || recovering);
  if (recovering) {
    els.authPanel.querySelector('.cloud-auth-brand use').setAttribute('href', '#icon-key');
    els.authPanel.querySelector('.cloud-auth-title').textContent = 'Reset your password';
    els.authPanel.querySelector('.cloud-auth-brand p').textContent = 'Enter your email address to receive a recovery link.';
    els.authSubmitButton.textContent = 'Send recovery link';
    els.authFooterSwitchButton.textContent = 'Back to sign in';
  }
  resetSecretVisibility(els.authPanel);
}

function applySetupState(setup = {}) {
  if ('primary' in setup) state.setup.primary = setup.primary;
  if (Object.prototype.hasOwnProperty.call(setup, 'setupComplete')) state.setup.complete = Boolean(setup.setupComplete);
  if (Object.prototype.hasOwnProperty.call(setup, 'mode')) state.setup.mode = setup.mode || '';
  if (Object.prototype.hasOwnProperty.call(setup, 'firebase')) state.setup.firebase = setup.firebase || null;
  if (Object.prototype.hasOwnProperty.call(setup, 'session')) {
    if (setup.session?.uid !== state.auth.session?.uid) {
      state.teams.invites = [];
      state.teams.cloudError = '';
      renderIncomingInvites();
    }
    state.auth.session = setup.session || null;
  }
  if (Object.prototype.hasOwnProperty.call(setup, 'activeTeamId')) state.teams.activeTeamId = setup.activeTeamId || '';
  state.teams.unlocked = Boolean(state.teams.activeTeamId);
  syncNotificationProfile();
  renderSettingsView();
}

function reconcileWorkspaceProjectAccess(previousWorkspace = null) {
  if (!['cloud', 'local'].includes(state.setup.mode) || !state.teams.activeTeam) return;
  const workspace = state.teams.activeTeam;
  const canViewServers = workspaceAccessCan(workspace, 'server.view') &&
    (state.setup.mode !== 'local' || activeWorkspaceCanModule('hosts'));
  const unauthorizedProjects = state.projects.filter((project) => (
    !canViewServers || !workspaceAccessCanServer(workspace, project.id)
  ));
  const lostRemoteAccess = workspaceAccessCan(previousWorkspace, 'server.terminal.open')
    && !workspaceAccessCan(workspace, 'server.terminal.open');
  const lostFileAccess = state.setup.mode === 'local' && ['server.files.read', 'server.files.write', 'server.files.delete']
    .some(key => workspaceAccessCan(previousWorkspace, key) && !workspaceAccessCan(workspace, key));
  const lostShellModule = state.setup.mode === 'local' && previousWorkspace &&
    (previousWorkspace.visibleModules.includes('*') || previousWorkspace.visibleModules.includes('ssh')) && !activeWorkspaceCanModule('ssh');
  const projectsToDisconnect = lostRemoteAccess || lostShellModule || lostFileAccess ? [...state.projects] : unauthorizedProjects;
  if (state.setup.mode === 'local' && projectsToDisconnect.some(p => p.id === state.activeProject?.id)) {
    resetSshEditor();
    resetFileWorkspace();
    if (state.currentView === 'ssh-file' || state.currentView === 'sftp') showView('servers');
  }

  for (const project of projectsToDisconnect) {
    disconnectProjectConnections(project.id).catch(() => {});
  }
  if (unauthorizedProjects.length) {
    const unauthorizedIds = new Set(unauthorizedProjects.map((project) => String(project.id)));
    state.projects = state.projects.filter((project) => !unauthorizedIds.has(String(project.id)));
    if (state.activeProject && unauthorizedIds.has(String(state.activeProject.id))) {
      state.activeProject = null;
      if (state.currentView === 'project') showView('servers');
    }
    renderProjects();
  }
  applyWorkspaceProjectPermissionControls();
}

function applyActiveWorkspaceAccess(access) {
  if (!access || !state.teams.activeTeam) return;
  const previousWorkspace = state.teams.activeTeam;
  const nextWorkspace = { ...previousWorkspace, ...access, id: previousWorkspace.id };
  state.teams.activeTeam = nextWorkspace;
  const teamIndex = state.teams.teams.findIndex((team) => team.id === state.teams.activeTeamId);
  if (teamIndex >= 0) state.teams.teams[teamIndex] = { ...state.teams.teams[teamIndex], ...nextWorkspace };
  reconcileWorkspaceProjectAccess(previousWorkspace);
  renderTeamView();
}

function applyTeamSnapshot(snapshot = {}) {
  const previousWorkspace = state.teams.activeTeam;
  if (previousWorkspace?.id !== snapshot.activeTeamId) closeWorkspaceIdentity();
  state.teams.lastTeamId = snapshot.lastTeamId || snapshot.activeTeamId || '';
  state.teams.linkedHosts = snapshot.linkedHosts || [];
  state.teams.teams = Array.isArray(snapshot.teams) ? snapshot.teams.filter(team => !team.suspended) : [];
  state.teams.activeTeamId = snapshot.activeTeamId || '';
  state.teams.activeTeam = snapshot.activeTeam || null;
  state.teams.people = snapshot.people || [];
  state.teams.preferences = snapshot.preferences || {};
  state.teams.members = Array.isArray(snapshot.members) ? snapshot.members : [];
  state.teams.teamInvites = Array.isArray(snapshot.teamInvites) ? snapshot.teamInvites : [];
  state.teams.invites = Array.isArray(snapshot.invites) ? snapshot.invites : [];
  state.teams.permissionCatalog = Array.isArray(snapshot.permissionCatalog) ? snapshot.permissionCatalog : [];
  state.teams.moduleCatalog = Array.isArray(snapshot.moduleCatalog) ? snapshot.moduleCatalog : [];
  state.teams.unlocked = Boolean(state.teams.activeTeamId);
  state.teams.cloudError = snapshot.cloudError || '';
  reconcileWorkspaceProjectAccess(previousWorkspace);
  renderTeamView();
  applySetupState({ setupComplete: state.setup.complete, mode: state.setup.mode, activeTeamId: state.teams.activeTeamId, session: state.auth.session });
}

function signedInForSettings() {
  return Boolean(state.auth.session && ['cloud', 'local'].includes(state.setup.mode));
}

function renderBackupHistory() {
  if (!els.backupHistoryList) return;
  const history = state.backupHistory.slice(-6).reverse();
  document.getElementById('backupWorkspace').textContent = state.teams.activeTeam?.name || 'Local mode';
  document.getElementById('backupContents').textContent =
    state.projects.length + (state.projects.length === 1 ? ' host' : ' hosts') + ' · Connection settings';
  const lastExport = state.backupHistory.findLast(item => item.label === 'Backup exported');
  document.getElementById('backupDate').textContent = lastExport?.time || '—';
  const recent = document.getElementById('backupRecentList');
  recent.innerHTML = history.length
    ? '<table><thead><tr><th>Date</th><th>Operation</th><th>Contents</th></tr></thead><tbody>' +
      history.slice(0, 3).map(item =>
        '<tr><td>' + escapeHtml(item.time) + '</td><td>' + escapeHtml(item.label) +
        '</td><td>' + escapeHtml(item.detail || '—') + '</td></tr>'
      ).join('') + '</tbody></table>'
    : '<p class="settings-muted">No backup history yet.</p>';
  if (!history.length) {
    els.backupHistoryList.innerHTML = '<div class="settings-muted">No backup history yet.</div>';
    return;
  }
  els.backupHistoryList.innerHTML = history
    .map((item) => `
      <div class="backup-history-row">
        <span>
          <strong>${escapeHtml(item.label)}</strong>
          <small>${escapeHtml(item.detail || '')}</small>
        </span>
        <time>${escapeHtml(item.time)}</time>
      </div>
    `)
    .join('');
}

function addBackupHistory(label, detail = '') {
  state.backupHistory.push({
    label,
    detail,
    time: new Date().toLocaleString()
  });
  renderBackupHistory();
  notificationProfile.record({ category: 'backups', title: label, detail, action: 'backup', summary: detail ? `${label} · ${detail}` : label });
  renderTopNotificationsMenu();
}

function setSettingsTab(tab) {
  const availableTabs = ['workspace', 'groups', 'members', 'backup', 'integrations', 'notifications', 'about'];
  if (state.settingsTab !== tab) els.teamView.scrollTop = 0;
  state.settingsTab = availableTabs.includes(tab) ? tab : 'workspace';
  renderSettingsView();
}

function identityInitials(name) {
  return String(name || '').trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('').toUpperCase();
}

function renderSettingsView() {
  if (!els.settingsPanels?.length) return;
  const loggedIn = signedInForSettings();
  const session = state.auth.session || {};
  const activeTeam = state.teams.activeTeam;
  const displayName = session.displayName || session.email?.split('@')[0] || 'DeployerX user';
  const initial = identityInitials(displayName);

  if (typeof collaboration !== 'undefined') collaboration.settings();
  settingsDestination.value = state.settingsTab;
  for (const item of els.settingsNavItems) {
    const selected = item.dataset.settingsTab === state.settingsTab;
    item.classList.toggle('active', selected);
    if (selected) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  for (const panel of els.settingsPanels) {
    panel.classList.toggle('active', panel.dataset.settingsPanel === state.settingsTab);
  }

  document.querySelectorAll('.gated-settings-panel').forEach((panel) => {
    panel.classList.toggle('settings-locked', !loggedIn);
  });

  if (els.topProfileInitial) els.topProfileInitial.innerHTML = loggedIn ? escapeHtml(initial || 'D') : icon('monitor');
  renderAccountMenu();
  document.getElementById('settingsMode').textContent = 'v' + state.app.version + ' · ' + (state.setup.mode === 'local' ? 'Local accounts' : loggedIn ? 'Cloud' : 'Offline');
  if (els.settingsWorkspaceName) els.settingsWorkspaceName.value = activeTeam?.name || 'DeployerX';
  if (els.aboutAppVersion) els.aboutAppVersion.textContent = `Version ${state.app.version}`;
  document.getElementById('workspaceInitial').textContent = activeTeam?.avatar || identityInitials(activeTeam?.name || 'DeployerX');
  const canEditDetails = loggedIn && activeWorkspaceCan('workspace.settings.update');
  document.getElementById('editWorkspaceIdentity').classList.toggle('hidden', !canEditDetails);
  if (!canEditDetails) closeWorkspaceIdentity();
  if (els.settingsWorkspaceName) els.settingsWorkspaceName.title = els.settingsWorkspaceName.value;
  if (els.deleteWorkspaceButton) {
    els.deleteWorkspaceButton.disabled = !activeTeam || activeTeam.role !== 'owner';
    els.deleteWorkspaceButton.title = activeTeam?.role === 'owner' ? '' : 'Only the workspace owner can delete this workspace.';
  }

  renderAppUpdateCard();
  renderBackupHistory();
  renderNotificationPreferences();
  renderServerGroupsSettings();
  renderProfileView();
  if (state.settingsTab !== 'integrations') showMcpToken(false);
  if (state.settingsTab === 'integrations') {
    loadMcpIntegration().catch((error) => showAlert(error.message || 'Could not load the MCP integration.'));
  }
}

function mcpCodexConfiguration(url) {
  return `[mcp_servers.deployerx]\nurl = "${url}"\nbearer_token_env_var = "DEPLOYERX_MCP_TOKEN"\ndefault_tools_approval_mode = "prompt"\ntool_timeout_sec = 300`;
}

function mcpGenericConfiguration(url, token = '<token>') {
  return JSON.stringify(
    {
      mcpServers: {
        deployerx: {
          type: 'http',
          url,
          headers: { Authorization: `Bearer ${token}` }
        }
      }
    },
    null,
    2
  );
}

function renderMcpClients(clients = []) {
  if (!els.mcpClientList) return;
  document.getElementById('mcpClientCount').textContent = clients.length
    ? clients.filter(client => client.connected).length + ' of ' + clients.length + ' connected' : '';
  els.mcpClientList.innerHTML = clients.length
    ? clients.map((client) => {
      const logo = `<img src="${escapeHtml(client.icon)}" alt="" />`;
      const connected = Boolean(client.connected);
      const action = connected
        ? `<button class="button outline mcp-disconnect-button compact" type="button" data-mcp-disconnect="${escapeHtml(client.id)}" aria-label="Disconnect ${escapeHtml(client.name)}" title="Disconnect ${escapeHtml(client.name)}">${icon('x')}<span>Disconnect</span></button>`
        : `<button class="button solid compact" type="button" data-mcp-connect="${escapeHtml(client.id)}">Connect MCP</button>`;
      return `<div class="mcp-client-row${connected ? ' is-connected' : ''}" data-mcp-client-id="${escapeHtml(client.id)}"><div class="mcp-client-logo">${logo}</div><div class="mcp-client-copy"><strong>${escapeHtml(client.name)}</strong><span>${escapeHtml(connected ? 'DeployerX MCP connected' : client.description || 'Installed on this PC')}</span></div>${action}</div>`;
    }).join('')
    : '<div class="mcp-client-empty"><strong>No supported agents detected</strong><span>Install an MCP-compatible local agent, then reopen this page.</span></div>';
  els.mcpClientList.querySelectorAll('[data-mcp-connect]').forEach((button) => {
    button.addEventListener('click', () => connectMcpClient(button.dataset.mcpConnect, button));
  });
  els.mcpClientList.querySelectorAll('[data-mcp-disconnect]').forEach((button) => {
    button.addEventListener('click', () => disconnectMcpClient(button.dataset.mcpDisconnect, button));
  });
}

function showMcpToken(reveal) {
  const token = state.mcpIntegration?.token;
  const button = document.getElementById('mcpRevealToken');
  button.setAttribute('aria-pressed', String(reveal));
  button.title = reveal ? 'Hide bearer token' : 'Show bearer token';
  button.setAttribute('aria-label', button.title);
  button.innerHTML = icon(reveal ? 'eye-off' : 'eye');
  els.mcpIntegrationToken.textContent = state.mcpIntegration?.needsBinding ? 'No token for this workspace'
    : !token ? 'Preparing secure token' : reveal ? token : '••••••••••••';
}

function renderMcpIntegration() {
  if (!els.mcpIntegrationStatus) return;
  const config = state.mcpIntegration || { configured: false, running: false, port: 43821, url: 'http://127.0.0.1:43821/mcp' };
  const status = config.lastError ? 'error' : config.running ? 'running' : config.enabled === false ? 'disconnected' : 'starting';
  const labels = { error: 'Connection error', running: 'Running', starting: 'Starting', disconnected: 'Disconnected' };
  const styles = { error: 'error', running: 'up-to-date', starting: 'unconfigured', disconnected: 'unconfigured' };
  const url = config.url || `http://127.0.0.1:${config.port || 43821}/mcp`;
  const token = config.token || '';

  els.mcpIntegrationStatus.textContent = labels[status];
  els.mcpIntegrationStatus.dataset.status = styles[status];
  els.mcpIntegrationStatus.title = config.lastError || '';
  if (els.mcpIntegrationError) {
    els.mcpIntegrationError.textContent = config.needsBinding
      ? 'Rotate the token to connect MCP to this workspace. Only one workspace can be connected on this device.'
      : config.lastError || '';
    els.mcpIntegrationError.hidden = !config.needsBinding && !config.lastError;
  }
  els.mcpIntegrationPort.value = String(config.port || 43821);
  els.mcpIntegrationUrl.textContent = url;
  document.getElementById('mcpRevealToken').disabled = !token;
  showMcpToken(false);
  els.mcpIntegrationToken.classList.toggle('mcp-secret-value', Boolean(token));
  els.mcpIntegrationServerCount.textContent = `${config.serverCount || 0} SSH/SFTP host${config.serverCount === 1 ? '' : 's'} available`;
  const tools = Array.isArray(config.tools) ? config.tools : [];
  els.mcpToolCount.textContent = tools.length ? `(${tools.length})` : '';
  els.mcpToolList.innerHTML = tools.length
    ? tools.map((tool) => `<div><code>${escapeHtml(tool.name)}</code><span>${escapeHtml(tool.description || tool.title || '')}</span></div>`).join('')
    : '<div class="mcp-tool-empty"><span>No tools reported by the MCP server.</span></div>';
  els.mcpIntegrationStartButton.querySelector('span').textContent = 'Apply port';
  els.mcpIntegrationTestButton.disabled = !config.running;
  els.mcpCopyTokenButton.disabled = !token;
  els.mcpIntegrationStartButton.disabled = Boolean(config.needsBinding);
  els.mcpRotateTokenButton.disabled = !config.configured && !config.needsBinding;
  els.mcpDisconnectButton.disabled = !config.enabled && !config.configured && !config.running;
  els.mcpCodexConfig.textContent = mcpCodexConfiguration(url);
  els.mcpGenericConfig.textContent = mcpGenericConfiguration(url);
  renderMcpClients(config.clients || []);
}

async function loadMcpIntegration() {
  const scope = activeProjectLoadWorkspaceId();
  let detectedClients;
  const clientsPromise = window.deployerx.listMcpClients().then((clients) => {
    if (scope !== activeProjectLoadWorkspaceId()) return;
    detectedClients = clients;
    state.mcpIntegration = { ...(state.mcpIntegration || {}), clients };
    renderMcpIntegration();
  }).catch(() => {});
  const service = await window.deployerx.getMcpIntegration();
  if (scope !== activeProjectLoadWorkspaceId()) return;
  state.mcpIntegration = detectedClients ? { ...service, clients: detectedClients } : service;
  renderMcpIntegration();
  await clientsPromise;
  return state.mcpIntegration;
}

async function applyMcpPortConfiguration(event) {
  event.preventDefault();
  setButtonLoading(els.mcpIntegrationStartButton, true);
  try {
    state.mcpIntegration = await window.deployerx.startMcpIntegration({ port: els.mcpIntegrationPort.value });
    renderMcpIntegration();
    showToast('MCP port applied');
  } catch (error) {
    await loadMcpIntegration().catch(() => {});
    showAlert(error.message || 'Could not apply the MCP port.');
  } finally {
    setButtonLoading(els.mcpIntegrationStartButton, false);
  }
}

async function testMcpIntegration() {
  els.mcpIntegrationTestButton.disabled = true;
  try {
    state.mcpIntegration = await window.deployerx.testMcpIntegration();
    renderMcpIntegration();
    showToast('MCP URL and token are working');
  } catch (error) {
    showAlert(error.message || 'MCP connection test failed.');
  } finally {
    els.mcpIntegrationTestButton.disabled = false;
  }
}

async function rotateMcpToken() {
  const scope = activeProjectLoadWorkspaceId();
  const move = state.mcpIntegration?.needsBinding;
  const confirmed = await confirmDangerousAction(
    move ? 'Connect MCP to ' + (state.teams.activeTeam?.name || 'local hosts') + '?' : 'Rotate the MCP token?',
    move ? 'This replaces the previous token. Connected local AI clients will be updated to use this workspace.'
      : 'Clients using the previous token will need the updated credential.',
    'Rotate token'
  );
  if (!confirmed || scope !== activeProjectLoadWorkspaceId()) return;
  const result = await window.deployerx.rotateMcpToken();
  if (scope !== activeProjectLoadWorkspaceId()) return;
  state.mcpIntegration = result;
  renderMcpIntegration();
  showToast('MCP token rotated');
}

async function disconnectMcpIntegration() {
  const confirmed = await confirmDangerousAction(
    'Disconnect DeployerX MCP?',
    'This removes DeployerX MCP from connected local agents, stops the local server, and disables automatic startup.',
    'Disconnect MCP'
  );
  if (!confirmed) return;
  setButtonLoading(els.mcpDisconnectButton, true);
  try {
    state.mcpIntegration = await window.deployerx.disconnectMcpIntegration();
    showToast('DeployerX MCP disconnected');
    await loadMcpIntegration();
  } catch (error) {
    showAlert(error.message || 'Could not disconnect DeployerX MCP.');
  } finally {
    setButtonLoading(els.mcpDisconnectButton, false);
  }
}

function copyMcpValue(value, successMessage) {
  if (!value) return;
  try {
    if (!window.deployerx.writeClipboard(value)) throw new Error('Clipboard write failed.');
    showToast(successMessage);
  } catch {
    showAlert('Could not copy this MCP value to the clipboard.');
  }
}

function applyTheme(themeId, { persist = true, announce = true } = {}) {
  themePreference = themePreferenceId(themeId);
  activeThemeId = resolveThemeId(themePreference, systemThemeQuery.matches);
  const theme = THEMES[activeThemeId];
  document.documentElement.dataset.theme = activeThemeId;
  for (const pane of terminalPanes.values()) {
    pane.terminal.options.theme = theme.terminal;
    pane.colors?.refresh();
  }
  if (window.monaco?.editor && sshEditorMonacoEditor) {
    window.monaco.editor.setTheme(sshEditorMonacoTheme());
  }

  const dark = theme.scheme === 'dark';
  els.themeToggle.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  els.themeToggle.setAttribute('aria-label', els.themeToggle.title);
  els.themeToggle.querySelector('use').setAttribute('href', dark ? '#icon-theme' : '#icon-moon');

  if (persist && themePreference) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themePreference);
    } catch {
      // Theme still applies for this session when local storage is unavailable.
    }
    try {
      const persistTheme = window.deployerx?.setTheme?.(themePreference);
      if (persistTheme && typeof persistTheme.catch === 'function') persistTheme.catch(() => {});
    } catch {
      // Theme still applies for this session when the main process is unavailable.
    }
  }
  if (announce) showToast(`${theme.label} applied`);
}

function renderProfileView() {
  if (!els.profileView) return;
  const offline = state.setup.mode === 'offline';
  els.profileView.querySelector('.profile-view-header').hidden = offline;
  els.profileOfflineContent.classList.toggle('hidden', !offline);
  els.profileAccountContent.classList.toggle('hidden', offline);
  const loggedIn = signedInForSettings();
  const session = state.auth.session || {};
  const displayName = session.displayName || session.email?.split('@')[0] || 'DeployerX user';
  const initial = identityInitials(displayName);
  const verified = Boolean(session.emailVerified || session.provider === 'google.com');

  if (els.profilePageAvatar) els.profilePageAvatar.textContent = initial || 'D';
  if (els.profilePageName) els.profilePageName.textContent = displayName;
  if (els.profilePageEmail) els.profilePageEmail.textContent = session.email || 'Offline mode';
  const [firstName, ...family] = displayName.trim().split(/\s+/);
  if (els.profilePageNameInput) els.profilePageNameInput.value = firstName;
  els.profileLastName.value = family.join(' ');
  const workspace = state.teams.activeTeam;
  document.getElementById('profileWorkspaceName').textContent = workspace?.name || '—';
  document.getElementById('profileWorkspaceRole').textContent = workspace ? workspaceRoleLabel(workspace.role) : '—';
  document.getElementById('profileSwitchWorkspace').disabled = els.topWorkspaceSelect.disabled;
  if (els.profilePageEmailInput) els.profilePageEmailInput.value = session.email || '';
  if (els.profilePageVerificationStatus) {
    els.profilePageVerificationStatus.textContent = state.setup.mode === 'local' ? 'Local account' : verified ? 'Verified' : 'Not verified';
    els.profilePageVerificationStatus.classList.toggle('verified', verified);
    els.profilePageVerificationStatus.classList.toggle('unverified', !verified);
  }
  els.profilePageLogoutButton.disabled = !loggedIn;
  els.profilePageLogoutButton.hidden = !loggedIn;
  if (els.profilePageSaveButton) els.profilePageSaveButton.disabled = !loggedIn;
  if (els.profilePageChangePasswordButton) els.profilePageChangePasswordButton.disabled = !loggedIn;
}

async function saveProfileName() {
  if (!signedInForSettings() || pendingActions.has('profile:save')) return;
  const firstName = els.profilePageNameInput.value.trim();
  const lastName = els.profileLastName.value.trim();
  if (!firstName) {
    showAlert('Enter your first name.');
    els.profilePageNameInput.focus();
    return;
  }
  const uid = state.auth.session.uid;
  try {
    const result = await withButtonLoading('profile:save', els.profilePageSaveButton, () =>
      window.deployerx.updateProfile({ firstName, lastName, uid }));
    if (!signedInForSettings() || uid !== state.auth.session.uid) return;
    state.auth.session = result.session;
    if (state.setup.mode === 'local') applyTeamSnapshot(result.teams);
    renderSettingsView();
    renderProfileView();
    if (result.warning) showAlert(result.warning);
    else showToast('Profile updated');
  } catch (error) {
    showAlert(error.message || 'Could not update your profile.');
  }
}

async function changeProfilePassword() {
  if (!signedInForSettings() || pendingActions.has('profile:password')) return;
  const currentPassword = els.profileCurrentPassword?.value || '';
  const newPassword = els.profileNewPassword?.value || '';
  const confirmPassword = els.profileConfirmPassword?.value || '';
  if (!currentPassword || !newPassword || !confirmPassword) {
    showAlert('Enter your current password and a new password.');
    return;
  }
  if (newPassword !== confirmPassword) {
    showAlert('New password and Confirm password must match.');
    els.profileConfirmPassword.focus();
    return;
  }
  const minimum = state.setup.mode === 'local' ? 8 : 6;
  if (newPassword.length < minimum) {
    showAlert(`Password must be at least ${minimum} characters.`);
    return;
  }
  try {
    pendingActions.add('profile:password');
    setButtonLoading(els.profilePageChangePasswordButton, true);
    await window.deployerx.changePassword({ currentPassword, newPassword });
    const snapshot = await window.deployerx.listTeams().catch(() => null);
    if (snapshot) applyTeamSnapshot(snapshot);
    els.profileCurrentPassword.value = '';
    els.profileNewPassword.value = '';
    els.profileConfirmPassword.value = '';
    resetSecretVisibility(els.profileView);
    showToast('Password changed successfully.');
  } catch (error) {
    const message = friendlyAuthError(error, 'Could not change your password.');
    showAlert(message === 'Invalid email or password.' ? 'Current password is incorrect.' : message);
  } finally {
    pendingActions.delete('profile:password');
    setButtonLoading(els.profilePageChangePasswordButton, false);
  }
}

async function refreshIncomingInvites({ ifStale = false } = {}) {
  if (!signedInForSettings() || !window.deployerx?.listIncomingInvites) return;
  if (ifStale && Date.now() - notificationProfile.lastInboxCheck < 30000) return;
  notificationProfile.lastInboxCheck = Date.now();
  const previous = state.teams.invites;
  const result = await window.deployerx.listIncomingInvites().catch(() => null);
  // Ignore late results after a sign-out, workspace switch or invitation acceptance.
  if (!Array.isArray(result?.invites) || result.uid !== state.auth.session?.uid || previous !== state.teams.invites) return;
  if (result.teams && state.setup.mode === 'cloud') {
    const previousId = state.teams.activeTeamId;
    const added = result.teams.teams.filter(team => !state.teams.teams.some(current => current.id === team.id));
    applyTeamSnapshot(result.teams);
    if (state.teams.activeTeamId && previousId !== state.teams.activeTeamId) {
      resetWorkspaceData();
      await enterCloudWorkspace();
    } else if (added.length) {
      showToast('Workspace access granted · ' + added.map(team => team.name).join(', '));
    }
    return;
  }
  const joined = new Set(state.teams.teams.map(team => team.id));
  state.teams.invites = result.invites.filter(invite => !joined.has(invite.teamId));
  renderIncomingInvites();
  renderTopNotificationsMenu();
}

function renderIncomingInvites() {
  const inviteCount = state.teams.invites.length + state.teams.teamInvites.length;
  els.workspaceInviteCount.textContent = String(inviteCount);
  const pending = [...state.teams.invites, ...state.teams.teamInvites]
    .filter(invite => !invite.status || invite.status === 'pending').length;
  const badge = document.getElementById('workspacePendingCount');
  badge.hidden = !pending;
  badge.textContent = pending + ' pending';
  document.getElementById('workspaceAccessCounts').textContent =
    state.teams.invites.length + ' received · ' + state.teams.teamInvites.length + ' sent';
  els.workspaceInvitesReceivedTab.textContent = `Received (${state.teams.invites.length})`;
  els.workspaceInvitesSentTab.textContent = `Sent (${state.teams.teamInvites.length})`;
  els.workspaceInviteCount.setAttribute('aria-label', `${inviteCount} ${inviteCount === 1 ? 'invitation' : 'invitations'}`);
  if (!els.incomingInvitesLists?.length) return;
  const invites = state.teams.invites || [];
  document.getElementById('workspaceSetupInvites').classList.toggle('hidden', !invites.length);

  for (const list of els.incomingInvitesLists) {
    const codes = new Map([...list.querySelectorAll('[data-join-code]')].map(input =>
      [input.closest('.team-row').querySelector('[data-accept-invite]').dataset.acceptInvite, input.value]));
    list.innerHTML = '';

    if (!invites.length) {
      list.innerHTML = '<div class="team-muted">No invitations sent to you.</div>';
      continue;
    }

    for (const invite of invites) {
      const canAccept = Boolean(invite.id && invite.teamId && (invite.emailLower || invite.email));
      const row = document.createElement('div');
      row.className = 'team-row';
      row.innerHTML = `
        <span class="team-row-copy">
          <strong>${escapeHtml(invite.teamName || 'Workspace invitation')}</strong>
          ${invite.remote ? '<span>' + escapeHtml(invite.origin) + '</span>' : ''}
          <span>${escapeHtml(invite.email || invite.emailLower || '')} - ${escapeHtml(workspaceRoleLabel(invite.role))}</span>
        </span>
        <span class="team-row-actions">
          ${invite.requiresCode ? '<input type="text" data-join-code autocomplete="off" placeholder="Invitation code" aria-label="Invitation code" />' : ''}
          <button class="button outline compact" type="button" data-accept-invite="${escapeHtml(invite.id)}" data-team-id="${escapeHtml(invite.teamId || '')}" ${canAccept ? '' : 'disabled'}>${canAccept ? 'Accept' : 'Unavailable'}</button>
        </span>
      `;
      row.querySelector('[data-accept-invite]')?.addEventListener('click', acceptInvite);
      if (invite.accessMethod === 'google' && state.setup.mode === 'cloud') {
        row.querySelector('.team-row-actions').textContent = 'Sign in with Google using this Gmail address.';
      }
      if (invite.requiresCode && codes.has(invite.id)) row.querySelector('[data-join-code]').value = codes.get(invite.id);
      list.appendChild(row);
    }
  }
}

function closeTopProfileMenu({ focusTrigger = false } = {}) {
  if (!els.topProfileMenu || !els.topProfileButton) return;
  els.topProfileMenu.classList.add('hidden');
  els.topProfileButton.setAttribute('aria-expanded', 'false');
  els.topProfileButton.classList.remove('active');
  if (focusTrigger) els.topProfileButton.focus();
}

let notificationProfile = new NotificationProfile('');
let notificationWorkspace = '';
let notificationFilter = 'all';
let notificationTimeTimer;

function closeTopNotificationsMenu({ focusTrigger = false } = {}) {
  if (!els.topNotificationsMenu.matches(':popover-open')) return;
  els.topNotificationsMenu.hidePopover();
  if (focusTrigger) els.topNotificationsButton.focus();
}

function syncNotificationProfile() {
  const account = signedInForSettings() && state.auth.session.uid
    ? 'account.' + state.auth.session.uid : state.setup.mode === 'offline' ? 'offline' : '';
  const workspace = state.teams.activeTeamId || '';
  if (account !== notificationProfile.id || workspace !== notificationWorkspace) {
    closeTopNotificationsMenu();
    if (account !== notificationProfile.id) notificationProfile = new NotificationProfile(account);
    notificationWorkspace = workspace;
    notificationProfile.activity = [];
    notificationProfile.syncIssue = null;
    state.backupHistory = [];
    clearCloudProjectsRetry();
    renderCloudWarning();
    renderTopUpdateAction();
  }
  renderTopNotificationsMenu();
}

function renderNotificationPreferences() {
  const cloud = signedInForSettings();
  document.getElementById('notificationProfileDescription').textContent = notificationProfile.sessionOnly
    ? 'Storage is unavailable. Changes will last for this session.'
    : cloud ? 'Choose which alerts appear on this device.'
      : 'Choose which alerts appear on this device in local mode.';
  if (!els.notificationPreferences.childElementCount) {
    els.notificationPreferences.innerHTML = Object.entries(notificationCategories).map(([key, [glyph, label, detail]]) => `
      <label class="notification-preference">
        ${icon(glyph)}
        <span><strong>${label}</strong><small>${detail}</small></span>
        <input type="checkbox" role="switch" data-notification-preference="${key}" aria-label="${label}" />
      </label>`).join('');
  }
  const paused = !notificationProfile.allows('enabled');
  let total = 0;
  let enabled = 0;
  for (const input of document.querySelectorAll('[data-notification-preference]')) {
    const key = input.dataset.notificationPreference;
    const hidden = !cloud && ['invitations', 'sync'].includes(key);
    input.closest('label').classList.toggle('hidden', hidden);
    input.checked = notificationProfile.preferences[key] !== false;
    input.disabled = key !== 'enabled' && paused;
    if (key === 'enabled' || hidden || !els.notificationPreferences.contains(input)) continue;
    total++;
    if (input.checked) enabled++;
  }
  document.getElementById('notificationTypeCount').textContent = paused
    ? 'Paused until notifications are on'
    : `${enabled} of ${total} enabled`;
}

function notificationItems() {
  const items = [];
  const profile = notificationProfile;
  if (signedInForSettings() && (state.teams.cloudError || cloudProjectsLastError)) {
    profile.syncIssue ??= {
      category: 'sync', id: 'sync', transient: true, time: Date.now(), action: 'settings',
      title: 'Cloud sync needs attention', detail: 'Review the sync warning in Workspace settings.'
    };
    items.push(profile.syncIssue);
  } else {
    profile.syncIssue = null;
  }
  if (signedInForSettings()) {
    for (const invite of state.teams.invites) {
      if (!invite.id || !invite.teamId || (invite.status && invite.status !== 'pending')) continue;
      const role = workspaceRoleLabel(invite.role).toLowerCase();
      items.push({
        id: 'invite:' + invite.teamId + ':' + invite.id, category: 'invitations', action: 'members',
        title: 'Workspace invitation',
        summary: invite.teamName ? `Invitation from ${invite.teamName}` : 'Workspace invitation',
        detail: `${invite.teamName || 'A workspace'} invited you to join as ${role === 'member' ? 'a' : 'an'} ${role}.`,
        time: Date.parse(invite.createdAt) || Date.now()
      });
    }
  }

  const update = state.app.updates;
  const label = updateActionLabel(update);
  if (label || update.status === 'error') {
    const version = update.downloadedVersion || update.availableVersion;
    const phase = update.status === 'downloading' ? 'available' : update.status;
    const title = update.status === 'error' ? 'Update check failed'
      : update.status === 'downloaded' ? 'Update ready · 100%'
      : update.status === 'downloading' ? 'DeployerX ' + version
      : update.error ? 'Update needs attention' : 'New Update Available';
    items.push({
      id: 'update:' + phase + ':' + (version || update.currentVersion),
      category: 'updates', title, time: Date.parse(update.lastCheckedAt) || Date.now(),
      detail: update.error || update.message || 'DeployerX ' + version,
      pinned: Boolean(label), label, action: 'updates'
    });
  }
  for (const event of profile.activity) {
    if (event.action === 'host') {
      const project = state.projects.find(item => item.id === event.projectId);
      if (!project || !activeWorkspaceCanModule('hosts') || !activeWorkspaceCanUseServer('server.view', project.id)) continue;
      event.detail = (project.name || 'Untitled host') + ' · ' + event.protocol;
      event.summary = event.title + (event.mcp ? ' to ' : ' · ') + (project.name || 'Untitled host');
    }
    items.push(event);
  }
  return profile.visible(items);
}

async function connectMcpClient(clientId, button) {
  setButtonLoading(button, true);
  try {
    const result = await window.deployerx.connectMcpClient(clientId);
    showToast(`${result.name} is connected. Restart ${result.name} to show DeployerX in its MCP tools.`, { duration: 7000 });
    await loadMcpIntegration();
  } catch (error) {
    showAlert(error.message || 'Could not add MCP to this agent.');
  } finally {
    setButtonLoading(button, false);
  }
}

function setWorkspaceInvitesTab(tab) {
  const sent = tab === 'sent' && !els.workspaceInvitesSentTab.disabled;
  els.workspaceInvitesReceivedTab.classList.toggle('active', !sent);
  els.workspaceInvitesReceivedTab.setAttribute('aria-selected', String(!sent));
  els.workspaceInvitesReceivedTab.tabIndex = sent ? -1 : 0;
  els.workspaceInvitesSentTab.classList.toggle('active', sent);
  els.workspaceInvitesSentTab.setAttribute('aria-selected', String(sent));
  els.workspaceInvitesSentTab.tabIndex = sent ? 0 : -1;
  els.workspaceInvitesReceivedPanel.classList.toggle('hidden', sent);
  els.workspaceInvitesSentPanel.classList.toggle('hidden', !sent);
}

function openWorkspaceInvitesModal() {
  refreshIncomingInvites({ ifStale: true });
  setWorkspaceInvitesTab(state.teams.invites.length ? 'received' : 'sent');
  setModalVisible(true, els.workspaceInvitesModal);
  requestAnimationFrame(() => {
    const activeTab = els.workspaceInvitesModal.querySelector('[role="tab"][aria-selected="true"]');
    activeTab?.focus();
  });
}

function closeWorkspaceInvitesModal() {
  setModalVisible(false, els.workspaceInvitesModal);
  (state.settingsTab === 'workspace' ? document.getElementById('workspaceAccessInvites') : els.workspaceInvitesButton).focus();
}

async function disconnectMcpClient(clientId, button) {
  setButtonLoading(button, true);
  try {
    const result = await window.deployerx.disconnectMcpClient(clientId);
    showToast(`${result.name} disconnected from DeployerX MCP`);
    await loadMcpIntegration();
  } catch (error) {
    showAlert(error.message || 'Could not disconnect this MCP agent.');
  } finally {
    setButtonLoading(button, false);
  }
}

async function connectAllMcpClients() {
  setButtonLoading(els.mcpConnectAllButton, true);
  try {
    const results = await window.deployerx.connectAllMcpClients();
    const connected = results.filter((item) => item.connected).length;
    showToast(`Added DeployerX MCP to ${connected} local agent${connected === 1 ? '' : 's'}. Restart the connected agent${connected === 1 ? '' : 's'} to load its MCP tools.`, { duration: 7000 });
    await loadMcpIntegration();
  } catch (error) {
    showAlert(error.message || 'Could not add MCP to local agents.');
  } finally {
    setButtonLoading(els.mcpConnectAllButton, false);
  }
}

function prepareCloudMcpConfig() {
  const token = state.mcpIntegration?.token;
  if (!token) return;
  copyMcpValue(mcpGenericConfiguration(state.mcpIntegration.url, token), 'Cloud MCP configuration copied');
  if (els.mcpCloudConnectNote) els.mcpCloudConnectNote.textContent = 'Configuration copied. Replace the localhost URL with a trusted HTTPS tunnel or private route before adding it to a hosted agent.';
}

function renderTopNotificationsMenu() {
  const items = notificationItems();
  const unread = items.filter(item => item.status !== 'read');
  const count = unread.length;
  const menu = els.topNotificationsMenu;
  const enabled = notificationProfile.allows('enabled');
  const summary = enabled ? `Notifications, ${count} unread` : 'Notifications are off';
  els.topNotificationsBadge.classList.toggle('hidden', !count);
  els.topNotificationsBadge.textContent = count > 99 ? '99+' : String(count || '');
  els.topNotificationsButton.setAttribute('aria-label', summary);
  els.topNotificationsButton.title = summary;
  if (els.notificationAnnouncement.textContent !== summary) els.notificationAnnouncement.textContent = summary;
  if (els.topNotificationsButton.getAttribute('aria-expanded') !== 'true') return;

  const list = els.notificationList;
  const focused = document.activeElement;
  const priorRow = focused.closest('[data-notification-id]');
  const index = Array.from(list.children).indexOf(priorRow);
  const shown = notificationFilter === 'unread' ? unread : items;
  for (const button of menu.querySelectorAll('[data-notifications-filter]')) {
    button.setAttribute('aria-pressed', String(button.dataset.notificationsFilter === notificationFilter));
  }
  document.getElementById('notificationUnreadCount').textContent = String(count);
  menu.querySelector('[data-notifications-mark-read]').disabled = !count;
  const clear = menu.querySelector('[data-notifications-clear]');
  clear.disabled = !shown.some(item => !item.pinned);
  clear.textContent = notificationFilter === 'unread' ? 'Clear unread' : 'Clear all';
  const emptyTitle = !enabled ? 'Notifications are off' : "You're all caught up";
  const emptyDetail = !enabled ? 'Turn them on in notification settings.'
    : notificationFilter === 'unread' ? 'No unread notifications.' : 'No notifications to show.';
  const html = shown.length ? shown.map(item => {
    const read = item.status === 'read';
    const toggle = read ? 'Mark as unread' : 'Mark as read';
    const date = new Date(item.time);
    const fullText = escapeHtml([item.title, item.detail, item.label].filter(Boolean).join(' — '));
    return `
      <div class="top-notification-item ${read ? '' : 'unread'}" data-notification-id="${escapeHtml(item.id)}">
        <button type="button" class="notification-toggle" title="${toggle}" aria-label="${toggle}, ${escapeHtml(item.title)}">${read ? icon('mail') : ''}</button>
        <button type="button" class="notification-open" data-notification-action="${item.action}"
          title="${fullText}" aria-label="${read ? '' : 'Unread, '}${fullText}, ${escapeHtml(date.toLocaleString())}">
          <span class="top-notification-icon">${icon(item.icon || notificationCategories[item.category][0])}</span>
          <span class="notification-copy">${escapeHtml(item.summary || item.title)}</span>
          ${item.pinned ? '<span class="notification-update-action">' + escapeHtml(item.label) + '</span>' : ''}
        </button>
        ${item.pinned ? '' : `<time datetime="${date.toISOString()}">${notificationTime(item.time)}</time>
        <button type="button" class="notification-dismiss" title="Dismiss" aria-label="Dismiss ${escapeHtml(item.title)}">${icon('x')}</button>`}
      </div>`;
  }).join('') : `<div class="top-notifications-empty">${icon(enabled ? 'check' : 'bell')}<strong>${emptyTitle}</strong><span>${emptyDetail}</span></div>`;
  if (list.innerHTML !== html) {
    const scroll = list.scrollTop;
    list.innerHTML = html;
    list.scrollTop = scroll;
  }
  if (priorRow && !focused.isConnected) {
    const row = Array.from(list.children).find(el => el.dataset.notificationId === priorRow.dataset.notificationId)
      || list.children[Math.min(index, list.childElementCount - 1)];
    (row?.querySelector('.' + focused.className) || menu.querySelector('[aria-pressed="true"]')).focus({ preventScroll: true });
  } else if (focused.disabled && menu.contains(focused)) {
    menu.querySelector('[aria-pressed="true"]').focus();
  }
}

async function openNotification(item) {
  const { action } = item;
  closeTopNotificationsMenu({ focusTrigger: true });
  notificationProfile.setStatus([item], 'read');
  renderTopNotificationsMenu();
  if (action === 'host') {
    if (!activeWorkspaceCanModule('hosts') || !activeWorkspaceCanUseServer('server.view', item.projectId)) return;
    if (['FTP', 'SFTP'].includes(item.protocol)) {
      const files = getFtpSessions(item.projectId).find(session => session.connected && session.protocol === item.protocol);
      if (files) return openFileHost(state.projects.find(project => project.id === item.projectId), false, files);
    }
    await openProject(item.projectId);
    if (state.activeProject?.id === item.projectId && ['SSH', 'FTP', 'SFTP'].includes(item.protocol)) {
      const tab = item.protocol === 'SSH' ? 'ssh' : 'ftp';
      if (state.activeProjectTab !== tab) setProjectTab(tab);
    }
    return;
  }
  if (action === 'updates' && item.pinned && state.app.updates.status !== 'downloading') {
    await handleUpdateAction();
  } else {
    if (action === 'members') setSettingsTab('members');
    else if (action === 'updates') setSettingsTab('about');
    else if (action === 'backup') setSettingsTab('backup');
    else setSettingsTab('workspace');
    showView('team');
    if (action === 'members') openWorkspaceInvitesModal();
    else if (action === 'backup') document.querySelector('[data-settings-dialog="settingsBackupHistoryDialog"]').click();
  }
}

function renderAccountMenu() {
  const signedIn = signedInForSettings();
  const workspace = signedIn ? state.teams.activeTeam?.name || 'Workspace' : 'Local workspace';
  els.topProfileButton.title = workspace + ' · Account menu';
  document.getElementById('accountSwitchWorkspace').hidden = !signedIn || els.topWorkspaceSelect.disabled;
  const action = els.topProfileLogoutButton;
  action.classList.toggle('danger', signedIn);
  action.querySelector('span').textContent = signedIn ? 'Sign out' : 'Sign in';
  action.querySelector('use').setAttribute('href', signedIn ? '#icon-log-out' : '#icon-users');
}

function openTopProfileMenu() {
  closeTopNotificationsMenu();
  renderAccountMenu();
  if (!els.topProfileMenu || !els.topProfileButton) return;
  els.topProfileMenu.classList.remove('hidden');
  els.topProfileButton.setAttribute('aria-expanded', 'true');
  els.topProfileButton.classList.add('active');
}

function renderTopWorkspaceSwitcher() {
  const isLocal = !['cloud', 'local'].includes(state.setup.mode);
  const hasWorkspaces = state.teams.teams.length > 0;
  const options = isLocal
    ? [{ id: '', name: 'Local workspace' }]
    : hasWorkspaces
      ? state.teams.teams.map((team) => ({ ...team, name: team.name || 'Workspace' }))
      : [{ id: '', name: 'No workspace selected' }];
  const selected = options.find((option) => option.id === state.teams.activeTeamId) || options[0];
  const select = els.topWorkspaceSelect;
  select.replaceChildren(...options.map(({ id, name, role, ownerEmail }) => {
    const label = id && state.setup.mode === 'local'
      ? [name, workspaceRoleLabel(role), options.some(other => other.id !== id && other.name === name) && ownerEmail]
        .filter(Boolean).join(' · ')
      : name;
    const option = new Option(label, id);
    if (id && label !== name) option.dataset.triggerLabel = name;
    if (id && !/\bworkspace$/i.test(name)) option.dataset.triggerLabel = `${name} Workspace`;
    return option;
  }));
  select.value = selected.id;
  select.disabled = isLocal || !hasWorkspaces;
  document.getElementById('profileSwitchWorkspace').disabled = select.disabled;
  renderAccountMenu();
}

function workspaceRoleLabel(role) {
  if (role === 'owner') return 'Owner';
  if (role === 'admin') return 'Admin';
  return 'Member';
}

function workspaceAccessCan(workspace, permission) {
  if (!workspace) return false;
  if (workspace.role === 'owner') return true;
  return !workspace.suspended
    && Array.isArray(workspace.permissions)
    && workspace.permissions.includes(permission);
}

function activeWorkspaceCan(permission) {
  const workspace = state.teams.activeTeam;
  return workspaceAccessCan(workspace, permission);
}

function workspaceAccessCanServer(workspace, serverId) {
  if (!workspace || !serverId) return false;
  if (workspace.role === 'owner') return true;
  return !workspace.suspended
    && (Array.isArray(workspace.serverIds)
      && (workspace.serverIds.includes('*') || workspace.serverIds.includes(String(serverId))));
}

function activeWorkspaceCanServer(serverId) {
  if (!['cloud', 'local'].includes(state.setup.mode)) return true;
  return workspaceAccessCanServer(state.teams.activeTeam, serverId);
}

function activeWorkspaceCanUseServer(permission, serverId = state.activeProject?.id) {
  if (!['cloud', 'local'].includes(state.setup.mode)) return true;
  if (state.setup.mode === 'local') {
    if (!activeWorkspaceCanModule('hosts')) return false;
    if (permission === 'server.desktop' && !state.setup.primary) return false;
    if (['server.terminal.open', 'server.command.execute'].includes(permission) && !activeWorkspaceCanModule('ssh')) return false;
    if (permission === 'server.monitor' && !activeWorkspaceCanModule('monitoring')) return false;
  } else if (permission.startsWith('server.files.') || ['server.desktop', 'server.monitor'].includes(permission)) {
    permission = 'server.terminal.open';
  }
  return activeWorkspaceCan(permission) && activeWorkspaceCanServer(serverId);
}

function activeWorkspaceCanCreateServer() {
  if (state.setup.mode === 'local') return activeWorkspaceCanModule('hosts') && activeWorkspaceCan('server.create');
  if (!['cloud', 'local'].includes(state.setup.mode)) return true;
  const workspace = state.teams.activeTeam;
  return workspaceAccessCan(workspace, 'server.create')
    && (workspace?.role === 'owner' || workspace?.serverIds?.includes('*'));
}

function setPermissionControl(control, allowed, reason, { hidden = false } = {}) {
  if (!control) return;
  control.classList.toggle('hidden', hidden && !allowed);
  if ('disabled' in control) control.disabled = !allowed;
  if (!allowed) {
    control.dataset.permissionReason = reason;
    control.title = reason;
  } else if (control.dataset.permissionReason) {
    delete control.dataset.permissionReason;
    control.removeAttribute('title');
  }
}

function applyWorkspaceProjectPermissionControls(project = state.activeProject) {
  const serverId = project?.id;
  const canUpdate = Boolean(serverId && activeWorkspaceCanUseServer('server.update', serverId));
  const canDelete = Boolean(serverId && activeWorkspaceCanUseServer('server.delete', serverId));
  const canConnect = Boolean(serverId && activeWorkspaceCanUseServer('server.terminal.open', serverId));
  const canFiles = Boolean(serverId && activeWorkspaceCanUseServer('server.files.read', serverId));
  const canDesktop = Boolean(serverId && activeWorkspaceCanUseServer('server.desktop', serverId));
  const remoteReason = 'Requires remote session permission for this host.';

  setPermissionControl(els.editProjectButton, canUpdate || canDelete, 'Requires permission to manage this host.', { hidden: true });
  const editLabel = canUpdate ? 'Edit host' : 'Host details';
  els.editProjectButton.setAttribute('aria-label', editLabel);
  els.editProjectButton.dataset.tooltip = editLabel;
  els.editProjectButton.title = editLabel;
  const editing = state.modalMode === 'edit' && state.modalDraft?.id === serverId;
  setPermissionControl(els.deleteProjectButton, editing && canDelete, 'Requires permission to delete this host.', { hidden: true });
  setPermissionControl(els.connectTerminalButton, canConnect, remoteReason);
  els.connectTerminalButton.hidden = !project?.ssh?.host;
  setPermissionControl(els.connectFtpButton, canFiles, 'Requires permission to read remote files.');
  const fileAccess = canFiles && activeWorkspaceCanModule('hosts') && !isRdpProject(project);
  document.getElementById('terminalFilesButton').hidden = !fileAccess;
  for (const id of ['connectSftpOption', 'connectFtpOption']) {
    setPermissionControl(document.getElementById(id), fileAccess, 'Requires permission to read remote files.');
  }
  setPermissionControl(els.connectRdpButton, canDesktop, 'Requires desktop access in the main window.');
  setPermissionControl(els.terminalNewTabButton, canConnect, remoteReason);
  if (canFiles) els.connectFtpButton.disabled = Boolean(state.ftpConnected);
  if (canDesktop) els.connectRdpButton.disabled = ['connecting', 'connected'].includes(state.rdpStatus);
  if (canConnect) {
    els.connectTerminalButton.disabled = Boolean(state.activeTerminalSessionId || getTerminalSession()?.readOnly);

    els.terminalNewTabButton.disabled = !serverId || isRdpProject(project);
  }
}

function syncHostTransferAccess() {
  const local = state.setup.mode === 'local';
  const canExport = !local || (collaboration.isDeviceOwner() && state.teams.activeTeam?.role === 'owner');
  const canImport = local ? canExport : activeWorkspaceCanCreateServer();
  const reason = 'Requires workspace and device ownership.';
  setPermissionControl(els.settingsImportHosts, canImport, local ? reason : 'Requires permission to create hosts and access to all hosts.', { hidden: true });
  setPermissionControl(els.settingsExportHosts, canExport, reason, { hidden: true });
  document.getElementById('settingsHostTransfer').hidden = !canImport && !canExport;
}

function defaultWorkspacePermissions(role) {
  const keys = state.teams.permissionCatalog.map(({ key }) => key);
  return role === 'admin' ? keys.filter(key => state.setup.mode !== 'local' || activeWorkspaceCan(key)) : keys.filter((key) => key === 'server.view');
}

function renderWorkspacePermissionInputs(container, selectedPermissions = [], { disabled = false, prefix = 'permission' } = {}) {
  if (!container) return;
  const local = state.setup.mode === 'local';
  const role = container.closest('[data-member-access-form]')?.querySelector('[data-member-role]')?.value || els.addWorkspaceUserRole.value;
  const selected = new Set(selectedPermissions);
  const groups = new Map();
  for (const permission of state.teams.permissionCatalog) {
    if (!groups.has(permission.group)) groups.set(permission.group, []);
    groups.get(permission.group).push(permission);
  }
  container.innerHTML = [...groups.entries()].map(([group, permissions]) => `
    <div class="workspace-permission-group">
      <strong>${escapeHtml(group)}</strong>
      ${permissions.map((permission) => {
        if (local && role === 'member' && permission.key.startsWith('members.') && permission.key !== 'members.view') return '';
        const locked = disabled || (local && !activeWorkspaceCan(permission.key));
        const inputId = `${prefix}-${permission.key.replace(/[^a-z0-9]+/gi, '-')}`;
        return `<label class="workspace-permission-option" for="${escapeHtml(inputId)}"><input id="${escapeHtml(inputId)}" type="checkbox" data-workspace-permission="${escapeHtml(permission.key)}" ${selected.has(permission.key) ? 'checked' : ''} ${locked ? 'disabled' : ''} /><span>${escapeHtml(permission.label)}</span></label>`;
      }).join('')}
    </div>
  `).join('');
}

function selectedWorkspacePermissions(container) {
  return [...(container?.querySelectorAll('[data-workspace-permission]:checked') || [])]
    .map((input) => input.dataset.workspacePermission)
    .filter(Boolean);
}

function blockedWorkspaceCommands(value) {
  return [...new Set(String(value || '').split(/\r?\n/).map((command) => command.trim()).filter(Boolean))].slice(0, 100);
}

function resetWorkspacePermissionInputs(container, role, prefix) {
  renderWorkspacePermissionInputs(container, defaultWorkspacePermissions(role), { prefix });
}

function activeWorkspaceCanModule(moduleId) {
  if (!['cloud', 'local'].includes(state.setup.mode)) return true;
  const workspace = state.teams.activeTeam;
  if (workspace?.role === 'owner') return true;
  return !workspace?.suspended
    && (Array.isArray(workspace?.visibleModules)
      && (workspace.visibleModules.includes('*') || workspace.visibleModules.includes(moduleId)));
}

function applyWorkspaceModuleVisibility() {
  const scoped = ['cloud', 'local'].includes(state.setup.mode) && Boolean(state.teams.activeTeam);
  els.serversButton.classList.toggle('hidden', scoped && !activeWorkspaceCanModule('hosts'));
  syncHostPickerAccess();
  if (state.currentView === 'project' && state.activeProjectTab === 'ssh') syncTerminalTools();
  syncHostTransferAccess();
  applyWorkspaceProjectPermissionControls();
}

function renderWorkspaceScopeInputs(container, items, selectedIds, type) {
  if (!container) return;
  const selected = new Set(Array.isArray(selectedIds) ? selectedIds : ['*']);
  const catalog = new Map(items.map((item) => [String(item.key), item]));
  // Preserve explicit grants absent from the loaded catalog instead of silently dropping them on save.
  for (const id of selected) {
    if (id !== '*' && !catalog.has(id)) catalog.set(id, { key: id, label: `Unavailable ${type === 'server' ? 'host' : type} · ${id}` });
  }
  container.dataset.scopeType = type;
  container.innerHTML = `
    ${type === 'server' ? '<input type="search" class="workspace-scope-search" data-scope-search aria-label="Search hosts by name or ID" placeholder="Search hosts by name or ID…" />' : ''}
    <div class="workspace-scope-summary" data-scope-summary role="status" aria-live="polite"></div>
    <div class="workspace-scope-tools">
      <button type="button" class="button outline compact" data-scope-select>Select ${type === 'server' ? 'results' : 'all listed'}</button>
      <button type="button" class="button outline compact" data-scope-clear>Clear selection</button>
    </div>
    <div class="workspace-scope-list" role="group" aria-label="${type === 'server' ? 'Server' : 'Module'} selection">
      ${[...catalog.values()].map((item) => `<label class="workspace-permission-option" data-scope-option>
        <input type="checkbox" data-workspace-${type}="${escapeHtml(item.key)}" ${selected.has('*') || selected.has(String(item.key)) ? 'checked' : ''} />
        <span>${escapeHtml(item.label)}</span>
      </label>`).join('')}
    </div>
    <span class="team-muted hidden" data-scope-empty></span>
    <small class="field-note" data-scope-help></small>`;
  const refresh = () => refreshWorkspaceScopeInputs(container);
  container.querySelector('[data-scope-search]')?.addEventListener('input', refresh);
  container.onchange = refresh;
  container.querySelector('[data-scope-select]').addEventListener('click', () => {
    container.querySelectorAll('[data-scope-option]:not(.hidden) input:not(:disabled)').forEach((input) => { input.checked = true; });
    refresh();
  });
  container.querySelector('[data-scope-clear]').addEventListener('click', () => {
    container.querySelectorAll('input[type="checkbox"]:not(:disabled)').forEach((input) => { input.checked = false; });
    refresh();
  });
  refresh();
}

function refreshWorkspaceScopeInputs(container) {
  const type = container.dataset.scopeType;
  const noun = type === 'server' ? 'host' : 'module';
  const all = container.dataset.scopeAll === 'true';
  const query = (container.querySelector('[data-scope-search]')?.value || '').trim().toLocaleLowerCase();
  const rows = [...container.querySelectorAll('[data-scope-option]')];
  let matches = 0;
  let selected = 0;
  rows.forEach((row) => {
    const input = row.querySelector('input');
    const match = `${row.textContent} ${input.dataset.workspaceModule || input.dataset.workspaceServer}`.toLocaleLowerCase().includes(query);
    row.classList.toggle('hidden', !match);
    if (match) matches++;
    if (input.checked) selected++;
  });
  container.querySelector('[data-scope-summary]').textContent = `${all ? `All ${noun}s allowed` : `${selected} selected`} · ${query ? `${matches} of ` : ''}${rows.length} listed`;
  container.querySelector('.workspace-scope-tools').classList.toggle('hidden', all);
  container.querySelector('[data-scope-select]').disabled = all || !matches;
  container.querySelector('[data-scope-clear]').disabled = all || !selected;
  const empty = container.querySelector('[data-scope-empty]');
  empty.classList.toggle('hidden', matches > 0);
  empty.textContent = rows.length ? `No ${noun}s match your search.` : `No ${noun}s available in your current workspace access.`;
  container.querySelector('[data-scope-help]').textContent = all
    ? `Includes future ${noun}s. Uncheck All ${noun}s to choose specific ones.`
    : `Only selected ${noun}s are allowed. None selected means no access.${type === 'server' ? ' Searching keeps your selections.' : ''}`;
}

function selectedWorkspaceScope(container, selector, allControl) {
  if (allControl?.checked) return ['*'];
  return [...(container?.querySelectorAll(`${selector}:checked`) || [])].map((input) => input.dataset.workspaceModule || input.dataset.workspaceServer || input.value).filter(Boolean);
}

function syncWorkspaceScopeAll(allControl, container) {
  if (!container) return;
  container.dataset.scopeAll = String(Boolean(allControl?.checked));
  container?.querySelectorAll('input[type="checkbox"]').forEach(input => {
    input.disabled = Boolean(allControl?.checked) ||
      (state.setup.mode === 'local' && input.dataset.workspaceModule && !activeWorkspaceCanModule(input.dataset.workspaceModule));
  });
  refreshWorkspaceScopeInputs(container);
}

function workspaceScopeLabel(ids, catalog, singular) {
  if (!Array.isArray(ids) || ids.includes('*')) return `All ${singular}s`;
  if (!ids.length) return `No ${singular}s`;
  const labels = new Map(catalog.map((item) => [String(item.key), item.label]));
  return ids.length === 1 ? labels.get(String(ids[0])) || `1 ${singular}` : `${ids.length} ${singular}s`;
}

function filterWorkspaceUsers() {
  const filter = els.workspaceRoleFilter;
  const search = document.getElementById('workspaceMemberSearch');
  const teamId = state.teams.activeTeamId || '';
  const total = state.teams.members.length;
  filter.disabled = !total;
  if (!total || filter.dataset.teamId !== teamId) {
    filter.dataset.teamId = teamId;
    search.value = '';
    filter.value = '';
  }
  const query = search.value.trim().toLowerCase();
  // Hide the editor with its member so filtering preserves unsaved changes.
  let visible = 0;
  for (const row of els.teamMembersList.querySelectorAll('[data-workspace-role]')) {
    row.hidden = Boolean((filter.value && row.dataset.workspaceRole !== filter.value) ||
      (query && !row.dataset.memberSearch.includes(query)));
    const editor = row.nextElementSibling;
    if (editor?.hasAttribute('data-member-access-row')) editor.hidden = row.hidden;
    if (!row.hidden) visible++;
  }
  els.workspaceUserCount.textContent = `${filter.value || query ? visible + ' of ' : ''}${total} ${total === 1 ? 'member' : 'members'}`;
  els.workspaceRoleEmpty.hidden = !total || visible > 0;
}

function renderTeamView() {
  sharingUI.sync();
  const activeTeam = state.teams.activeTeam;
  const activeRole = activeTeam?.role || '';
  const isWorkspaceOwner = activeRole === 'owner';
  const canInvite = activeWorkspaceCan('members.invite');
  const canCreateUser = activeWorkspaceCan('members.create');
  const canUpdateMembers = activeWorkspaceCan('members.update');
  const canRemoveMembers = activeWorkspaceCan('members.remove');
  const canPromoteMembers = activeWorkspaceCan('members.promote');
  const owner = state.teams.members.find((member) => member.role === 'owner');
  renderIncomingInvites();
  els.workspaceInvitesButton.disabled = !state.auth.session;
  els.workspaceInvitesSentTab.disabled = !canInvite;
  if (!canInvite && els.workspaceInvitesSentTab.getAttribute('aria-selected') === 'true') setWorkspaceInvitesTab('received');
  const missingAddUserAccess = Boolean(activeTeam && !canCreateUser && !canInvite);
  if (els.workspaceUserPermissionNotice) {
    els.workspaceUserPermissionNotice.classList.toggle('hidden', !missingAddUserAccess);
    els.workspaceUserPermissionNotice.innerHTML = missingAddUserAccess
      ? activeTeam?.suspended
        ? '<strong>Workspace access is suspended</strong><span>Contact the workspace owner or an authorized admin to resume access.</span>'
        : state.teams.cloudError
        ? '<strong>Workspace access could not be verified</strong><span>Refresh when Firebase is available. Add-user controls remain visible but disabled.</span>'
        : '<strong>Add-user access is restricted</strong><span>The workspace owner or an authorized admin must grant Create users or Invite users permission.</span>'
      : '';
  }
  els.teamHeaderCopy.innerHTML = activeTeam
    ? [
        icon('shield') + escapeHtml(workspaceRoleLabel(activeRole)),
        icon('users') + state.teams.members.length + (state.teams.members.length === 1 ? ' member' : ' members'),
        icon('server') + state.projects.length + (state.projects.length === 1 ? ' host' : ' hosts')
      ].map(value => '<span>' + value + '</span>').join('')
    : 'Create or accept a workspace invitation to start cloud sync.';
  if (els.teamOwnershipSummary) {
    if (!activeTeam) {
      els.teamOwnershipSummary.classList.add('hidden');
      els.teamOwnershipSummary.innerHTML = '';
    } else {
      const ownerLabel = [owner?.displayName || activeTeam.ownerName, owner?.email || activeTeam.ownerEmail].filter(Boolean).join(' · ');
      const ownerDetail = ownerLabel ? ` <span>Owner: ${escapeHtml(ownerLabel)}</span>` : '';
      els.teamOwnershipSummary.classList.remove('hidden');
      els.teamOwnershipSummary.className = `workspace-ownership-summary ${isWorkspaceOwner ? 'is-owner' : 'is-member'}`;
      els.teamOwnershipSummary.innerHTML = isWorkspaceOwner
        ? `<strong>You own this workspace.</strong><span>${escapeHtml(ownerLabel || state.auth.session?.email || '')}</span>`
        : `<strong>Your role is ${escapeHtml(workspaceRoleLabel(activeRole))}.</strong>${ownerDetail}`;
    }
  }
  renderCloudWarning();

  els.teamSelect.innerHTML = '';
  if (!state.teams.teams.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No workspaces yet';
    els.teamSelect.appendChild(option);
  } else {
    for (const team of state.teams.teams) {
      const option = document.createElement('option');
      option.value = team.id;
      option.textContent = `${team.name || 'Team'} (${team.role || 'member'})`;
      els.teamSelect.appendChild(option);
    }
  }
  els.teamSelect.value = state.teams.activeTeamId || '';
  els.switchTeamButton.disabled = !state.teams.activeTeamId || els.teamSelect.value === state.teams.activeTeamId;
  els.importLocalToCloudButton.disabled = !state.teams.activeTeamId;

  renderTopWorkspaceSwitcher();
  els.addWorkspaceUserButton.disabled = !activeTeam || (!canInvite && !canCreateUser);
  const addAdminOption = els.addWorkspaceUserRole.querySelector('option[value="admin"]');
  if (addAdminOption) addAdminOption.disabled = !canPromoteMembers;
  if (!canPromoteMembers && els.addWorkspaceUserRole.value === 'admin') els.addWorkspaceUserRole.value = 'member';
  applyWorkspaceModuleVisibility();

  const members = state.teams.members;
  const avatars = document.getElementById('workspaceMemberAvatars');
  avatars.replaceChildren(...members.slice(0, 5).map((member, index) => {
    const avatar = document.createElement('span');
    avatar.className = 'tone' + index;
    avatar.textContent = index < 4 ? identityInitials(member.displayName || member.email) : '+' + (members.length - 4);
    return avatar;
  }));
  els.teamMembersList.innerHTML = '';
  if (!state.teams.members.length) {
    els.teamMembersList.innerHTML = '<tr><td colspan="6" class="workspace-users-empty">No members yet.</td></tr>';
  } else {
    for (const member of state.teams.members) {
      const isOwner = member.role === 'owner';
      const isSelf = member.uid === state.auth.session?.uid;
      const roleLabel = workspaceRoleLabel(member.role);
      const canManageTargetAdmin = state.setup.mode === 'local' ? member.manageable : member.role !== 'admin' || isWorkspaceOwner || canPromoteMembers;
      const removeButton = canRemoveMembers && canManageTargetAdmin && !isOwner && !isSelf
        ? `<button class="button outline danger compact" type="button" data-remove-member="${escapeHtml(member.uid)}">${icon('trash')}Delete</button>`
        : '';
      const resetButton = state.setup.mode !== 'local' && member.accessMethod !== 'google' && isWorkspaceOwner && !isOwner && !isSelf
        ? `<button class="button outline compact" type="button" data-reset-member-password="${escapeHtml(member.uid)}">${icon('lock')}Reset</button>`
        : '';
      const canEdit = canUpdateMembers && canManageTargetAdmin && !isOwner && !isSelf;
      const editButton = canEdit
        ? `<button class="button outline compact" type="button" data-edit-member="${escapeHtml(member.uid)}" aria-expanded="false">${icon('edit')}Edit access</button>`
        : '';
      const suspendButton = canEdit
        ? `<button class="button outline compact ${member.suspended ? 'success' : 'warning'}" type="button" data-suspend-member="${escapeHtml(member.uid)}">${icon(member.suspended ? 'play' : 'pause')}${member.suspended ? 'Resume' : 'Suspend'}</button>`
        : '';
      const actionButtons = `${editButton}${suspendButton}${resetButton}${removeButton}`;
      const actionPlaceholder = isOwner ? 'Owner protected' : isSelf ? 'Your account' : 'No actions allowed';
      const moduleLabel = workspaceScopeLabel(member.visibleModules, state.teams.moduleCatalog, 'module');
      const serverCatalog = state.projects.map((project) => ({ key: String(project.id), label: project.name || 'Host' }));
      const serverLabel = workspaceScopeLabel(member.serverIds, serverCatalog, 'host');
      const statusLabel = member.suspended ? 'Suspended' : member.mustChangePassword ? 'Password change required'
        : member.accessMethod === 'google' ? 'Active · Google' : 'Active';
      const statusClass = member.suspended ? 'suspended' : member.mustChangePassword ? 'pending' : '';
      const row = document.createElement('tr');
      row.dataset.workspaceRole = member.role || 'member';
      row.dataset.memberSearch = [member.displayName, member.email].join(' ').toLowerCase();
      row.innerHTML = `
        <td><span class="member-summary"><span class="member-avatar" aria-hidden="true">${escapeHtml(identityInitials(member.displayName || member.email))}</span><span class="workspace-user-identity"><strong>${escapeHtml(member.displayName || member.email || 'Member')}</strong><small>${escapeHtml(member.email || '')}</small></span></span></td>
        <td><span class="team-role-pill">${escapeHtml(roleLabel)}</span></td>
        <td>${escapeHtml(moduleLabel)}</td>
        <td>${escapeHtml(serverLabel)}</td>
        <td><span class="workspace-user-status ${statusClass}">${statusLabel}</span></td>
        <td><div class="workspace-user-row-actions">${actionButtons || `<span class="workspace-user-protected">${actionPlaceholder}</span>`}</div></td>
      `;
      els.teamMembersList.appendChild(row);
      row.querySelector('[data-reset-member-password]')?.addEventListener('click', resetMemberPassword);
      row.querySelector('[data-remove-member]')?.addEventListener('click', removeMember);
      row.querySelector('[data-suspend-member]')?.addEventListener('click', toggleMemberSuspension);
      if (!canEdit) continue;
      const editorRow = document.createElement('tr');
      editorRow.className = 'workspace-user-editor-row hidden';
      editorRow.id = `workspace-user-access-${member.uid}`;
      editorRow.dataset.memberAccessRow = member.uid;
      editorRow.innerHTML = `<td colspan="6"><form class="workspace-user-access-form" data-member-access-form="${escapeHtml(member.uid)}">
        <header class="workspace-access-editor-header">
          <div><span class="workspace-access-editor-eyebrow">User access</span><h3>${escapeHtml(member.displayName || member.email || 'Member')}</h3></div>
          <label class="workspace-access-role"><span>Workspace role</span><select data-member-role><option value="member" ${member.role === 'member' ? 'selected' : ''}>Member</option><option value="admin" ${member.role === 'admin' ? 'selected' : ''} ${!canPromoteMembers ? 'disabled' : ''}>Admin</option></select></label>
        </header>
        <div class="workspace-access-editor-tabs" role="tablist" aria-label="User access settings">
          ${[['permissions', 'Permissions'], ['visibility', 'Modules & hosts'], ['commands', 'Command restrictions']].map(([key, title], index) => `<button type="button" role="tab" id="member-${escapeHtml(member.uid)}-tab-${key}" data-member-access-tab="${key}" aria-controls="member-${escapeHtml(member.uid)}-panel-${key}" aria-selected="${index === 0}" tabindex="${index === 0 ? '0' : '-1'}">${title}</button>`).join('')}
        </div>
        <div class="workspace-access-editor-body">
          <section class="workspace-user-access-panel" data-member-access-panel="permissions" id="member-${escapeHtml(member.uid)}-panel-permissions" role="tabpanel" aria-labelledby="member-${escapeHtml(member.uid)}-tab-permissions" tabindex="0">
            <p class="workspace-access-editor-hint">Choose what this user can do in the workspace.</p>
            <div class="workspace-permission-grid" data-member-permissions></div>
          </section>
          <section class="workspace-user-access-panel hidden" data-member-access-panel="visibility" id="member-${escapeHtml(member.uid)}-panel-visibility" role="tabpanel" aria-labelledby="member-${escapeHtml(member.uid)}-tab-visibility" tabindex="0">
            <p class="workspace-access-editor-hint">Allow all modules and hosts, or select specific ones below.</p>
            <div class="workspace-access-scope-grid">
            <fieldset class="workspace-permission-fieldset"><legend>Visible modules</legend><label class="workspace-scope-all"><input type="checkbox" data-member-all-modules ${!Array.isArray(member.visibleModules) || member.visibleModules.includes('*') ? 'checked' : ''} />All modules</label><div class="workspace-scope-options" data-member-modules></div></fieldset>
            <fieldset class="workspace-permission-fieldset"><legend>Host access</legend><label class="workspace-scope-all"><input type="checkbox" data-member-all-servers ${!Array.isArray(member.serverIds) || member.serverIds.includes('*') ? 'checked' : ''} />All hosts</label><div class="workspace-scope-options" data-member-servers></div></fieldset>
            </div>
          </section>
          <section class="workspace-user-access-panel hidden" data-member-access-panel="commands" id="member-${escapeHtml(member.uid)}-panel-commands" role="tabpanel" aria-labelledby="member-${escapeHtml(member.uid)}-tab-commands" tabindex="0">
            <label class="field"><span>Blocked saved commands</span><textarea rows="4" spellcheck="false" placeholder="One command per line, e.g. reboot" data-member-blocked-commands aria-describedby="member-${escapeHtml(member.uid)}-command-help">${escapeHtml((member.blockedCommands || []).join('\n'))}</textarea><small class="field-note" id="member-${escapeHtml(member.uid)}-command-help">${state.setup.mode === 'local' ? 'Exact matches only. Blocking commands also disables interactive SSH, desktop, credential management, file writes and deletion.' : 'Exact matches only. Disable interactive terminal access to prevent running these commands through a shell.'}</small></label>
          </section>
        </div>
        ${typeof member.emailAccess === 'boolean' && isWorkspaceOwner && (!member.suspended || member.emailAccess) ? '<button class="button outline compact" type="button" data-member-email-access>' + (member.emailAccess ? 'Disable email access' : 'Enable email access') + '</button>' : ''}
        <footer class="workspace-user-access-actions"><span>Changes apply after saving.</span><button class="button outline compact" type="button" data-member-access-cancel>Cancel</button><button class="button solid compact" type="submit">Save changes</button></footer>
      </form></td>`;
      els.teamMembersList.appendChild(editorRow);
      editorRow.querySelector('[data-member-email-access]')?.addEventListener('click', () => sharingUI.memberAccess(member));
      const permissionContainer = editorRow.querySelector('[data-member-permissions]');
      const moduleContainer = editorRow.querySelector('[data-member-modules]');
      const serverContainer = editorRow.querySelector('[data-member-servers]');
      const allModules = editorRow.querySelector('[data-member-all-modules]');
      const allServers = editorRow.querySelector('[data-member-all-servers]');
      renderWorkspacePermissionInputs(permissionContainer, member.permissions || [], { prefix: `member-${member.uid}` });
      renderWorkspaceScopeInputs(moduleContainer, state.teams.moduleCatalog, member.visibleModules, 'module');
      renderWorkspaceScopeInputs(serverContainer, serverCatalog, member.serverIds, 'server');
      if (state.setup.mode === 'local' && !isWorkspaceOwner) {
        allModules.disabled = !activeTeam.visibleModules.includes('*');
        allServers.disabled = !activeTeam.serverIds.includes('*');
      }
      syncWorkspaceScopeAll(allModules, moduleContainer);
      syncWorkspaceScopeAll(allServers, serverContainer);
      allModules?.addEventListener('change', () => syncWorkspaceScopeAll(allModules, moduleContainer));
      allServers?.addEventListener('change', () => syncWorkspaceScopeAll(allServers, serverContainer));
      bindMemberAccessTabs(editorRow);
      const closeEditor = () => {
        editorRow.classList.add('hidden');
        const editButton = row.querySelector('[data-edit-member]');
        editButton?.setAttribute('aria-expanded', 'false');
        editorRow.querySelector('form').reset();
        renderWorkspacePermissionInputs(permissionContainer, member.permissions || [], { prefix: `member-${member.uid}` });
        renderWorkspaceScopeInputs(moduleContainer, state.teams.moduleCatalog, member.visibleModules, 'module');
        renderWorkspaceScopeInputs(serverContainer, serverCatalog, member.serverIds, 'server');
        syncWorkspaceScopeAll(allModules, moduleContainer);
        syncWorkspaceScopeAll(allServers, serverContainer);
        editButton?.focus();
      };
      row.querySelector('[data-edit-member]')?.addEventListener('click', (event) => {
        if (!editorRow.classList.contains('hidden')) { closeEditor(); return; }
        els.teamMembersList.querySelectorAll('[data-edit-member][aria-expanded="true"]').forEach(button => button.click());
        editorRow.classList.remove('hidden');
        event.currentTarget.setAttribute('aria-expanded', 'true');
        editorRow.querySelector('[data-member-access-tab][aria-selected="true"]')?.focus();
      });
      editorRow.querySelector('[data-member-access-cancel]')?.addEventListener('click', closeEditor);
      row.querySelector('[data-edit-member]')?.setAttribute('aria-controls', editorRow.id);
      editorRow.querySelector('[data-member-role]')?.addEventListener('change', (event) => resetWorkspacePermissionInputs(permissionContainer, event.currentTarget.value, `member-${member.uid}`));
      editorRow.querySelector('[data-member-access-form]')?.addEventListener('submit', updateMemberAccess);
    }
  }

  const pending = state.teams.teamInvites.map((invite) => ({ ...invite, personal: false }));
  els.pendingInvitesList.innerHTML = '';
  if (!pending.length) {
    els.pendingInvitesList.innerHTML = '<div class="team-muted">No invitations sent from this workspace.</div>';
  } else {
    for (const invite of pending) {
      const canAccept = Boolean(invite.personal && invite.teamId && invite.emailLower);
      const canRevoke = Boolean(!invite.personal && canInvite && invite.id);
      const actionButton = canAccept
        ? `<button class="button outline compact" type="button" data-accept-invite="${escapeHtml(invite.id)}" data-team-id="${escapeHtml(invite.teamId || '')}">Accept</button>`
        : canRevoke
          ? `<button class="button plain danger compact" type="button" data-revoke-invite="${escapeHtml(invite.id)}" data-team-id="${escapeHtml(invite.teamId || state.teams.activeTeamId || '')}">Revoke</button>`
          : '<button class="button outline compact" type="button" disabled>Pending</button>';
      const row = document.createElement('div');
      row.className = 'team-row';
      row.innerHTML = `
        <span class="team-row-copy">
          <strong>${escapeHtml(invite.teamName || invite.email || 'Invite')}</strong>
          ${invite.accessMethod === 'google' ? '<span>Waiting for Google sign-in · Automatic access</span>' : ''}
          ${invite.delivery ? '<span>' + escapeHtml(({ queued: 'Email queued', sending: 'Sending email', sent: 'Email sent', failed: 'Email failed · check SMTP settings', unsent: 'Email not sent' })[invite.delivery] || '') + '</span>' : ''}
          <span>${escapeHtml(invite.email || invite.emailLower || '')} - ${escapeHtml(workspaceRoleLabel(invite.role))} - ${(invite.permissions || []).length} permissions</span>
        </span>
        <span class="team-row-actions">
          ${invite.canShare ? '<button class="button outline compact" type="button" data-compose-invite>Draft email</button>' : ''}
          ${activeTeam?.published && ['sent', 'failed', 'unsent'].includes(invite.delivery) ? '<button class="button outline compact" type="button" data-resend-invite>' + (invite.delivery === 'sent' ? 'Resend email' : 'Send email') + '</button>' : ''}
          ${invite.code ? '<button class="button outline compact" type="button" data-invitation-code>Show code</button>' : ''}
          ${actionButton}
        </span>
      `;
      row.querySelector('[data-accept-invite]')?.addEventListener('click', acceptInvite);
      row.querySelector('[data-revoke-invite]')?.addEventListener('click', revokeInvite);
      row.querySelector('[data-compose-invite]')?.addEventListener('click', () => collaboration.draftInvitation(invite));
      row.querySelector('[data-resend-invite]')?.addEventListener('click', () => sharingUI.resend(invite));
      row.querySelector('[data-invitation-code]')?.addEventListener('click', () => collaboration.invitation(invite.code));
      els.pendingInvitesList.appendChild(row);
    }
  }
  filterWorkspaceUsers();
}

function closeWorkspaceIdentity() {
  const form = document.getElementById('workspaceIdentityForm');
  form.classList.add('hidden');
  form.reset();
  delete form.dataset.teamId;
}

document.getElementById('editWorkspaceIdentity').addEventListener('click', () => {
  if (!activeWorkspaceCan('workspace.settings.update')) return;
  const form = document.getElementById('workspaceIdentityForm');
  const team = state.teams.activeTeam;
  form.dataset.teamId = team.id;
  form.classList.remove('hidden');
  const name = document.getElementById('workspaceDisplayName');
  name.value = team.name;
  document.getElementById('workspaceAvatar').value = team.avatar || '';
  name.select();
});
document.getElementById('cancelWorkspaceIdentity').addEventListener('click', closeWorkspaceIdentity);
document.getElementById('workspaceIdentityForm').addEventListener('submit', async event => {
  event.preventDefault();
  const teamId = event.currentTarget.dataset.teamId;
  if (teamId !== state.teams.activeTeamId || !activeWorkspaceCan('workspace.settings.update')) return;
  const name = document.getElementById('workspaceDisplayName').value.trim();
  const avatar = document.getElementById('workspaceAvatar').value.trim();
  try {
    const snapshot = await withButtonLoading('workspace:identity', event.submitter, () =>
      window.deployerx.renameTeam({ teamId, name, avatar }));
    if (!snapshot || teamId !== state.teams.activeTeamId) return;
    closeWorkspaceIdentity();
    applyTeamSnapshot(snapshot);
    showToast('Workspace details saved');
  } catch (error) {
    showAlert(friendlyAuthError(error, 'Could not save workspace details.'));
  }
});

function renderWorkspaceChoices(teams) {
  const choices = document.getElementById('workspaceChoices');
  const create = document.getElementById('workspaceNewChoice');
  const showCards = state.setup.mode === 'local';
  choices.classList.toggle('hidden', !showCards || !teams.length);
  create.classList.toggle('hidden', !showCards);
  choices.replaceChildren();
  if (!showCards) return;
  for (const team of teams) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'workspace-choice';
    button.dataset.teamId = team.id;
    const lastUsed = team.id === state.teams.lastTeamId;
    const detail = [workspaceRoleLabel(team.role), team.remote ? team.origin : team.ownerEmail].filter(Boolean).join(' · ');
    button.innerHTML = '<span class="workspace-choice-avatar" aria-hidden="true">' +
      escapeHtml(team.avatar || identityInitials(team.name)) + '</span>' +
      '<span class="workspace-choice-label"><strong>' + escapeHtml(team.name) + '</strong><small>' +
      escapeHtml(detail) + '</small></span>' +
      (lastUsed ? '<small class="workspace-last-used">Last used</small>' : '') + icon('chevron-right');
    button.addEventListener('click', () => chooseWorkspaceSetupOption(team.id));
    choices.append(button);
  }
}

document.getElementById('workspaceNewChoice').addEventListener('click', showWorkspaceCreatePanel);

function renderWorkspaceSetupPanel() {
  const teams = state.teams.teams || [];
  const hasTeams = teams.length > 0;
  const createWorkspaceValue = '__create_workspace__';

  els.workspaceSetupSelect.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = hasTeams ? 'Select a workspace' : 'No linked workspaces';
  placeholder.disabled = true;
  placeholder.hidden = true;
  placeholder.selected = true;
  els.workspaceSetupSelect.appendChild(placeholder);

  for (const team of teams) {
    const option = document.createElement('option');
    option.value = team.id;
    option.textContent = [team.avatar || identityInitials(team.name), team.name, workspaceRoleLabel(team.role),
      team.id === state.teams.lastTeamId ? 'Last used' : ''].filter(Boolean).join('  ·  ');
    els.workspaceSetupSelect.appendChild(option);
  }
  const createOption = document.createElement('option');
  createOption.value = createWorkspaceValue;
  createOption.textContent = 'Create workspace';
  els.workspaceSetupSelect.appendChild(createOption);

  els.workspaceSetupSelect.value = '';
  renderWorkspaceChoices(teams);
  const offlineCloud = state.setup.mode === 'cloud' && Boolean(state.teams.cloudError) && !hasTeams;
  els.workspaceSetupSelect.closest('.field').classList.toggle('hidden', state.setup.mode === 'local' || offlineCloud);
  els.workspaceContinueButton.classList.toggle('hidden', !offlineCloud);
  if (offlineCloud) {
    els.workspaceContinueButton.textContent = 'Retry';
    els.workspaceSetupCopy.textContent = state.teams.cloudError || 'Could not verify your workspace memberships. Check the connection and try again.';
    return;
  }
  els.workspaceSetupCopy.textContent = state.auth.session?.email || (hasTeams
    ? 'Select where you want to manage hosts.'
    : 'Accept an invitation or create a new workspace to continue.');
}

function refreshSelectedCloudWorkspace() {
  if (state.setup.mode !== 'cloud') return;
  const scope = activeProjectLoadWorkspaceId();
  window.deployerx.listTeams().then(snapshot => {
    if (scope !== activeProjectLoadWorkspaceId() || snapshot.activeTeamId !== state.teams.activeTeamId) return;
    applyTeamSnapshot(snapshot);
  }).catch(() => {});
}

async function chooseWorkspaceSetupOption(workspaceId) {
  if (workspaceId === '__create_workspace__') {
    showWorkspaceCreatePanel();
    return;
  }
  if (!workspaceId) return;
  if (els.workspaceSetupSelect.disabled) return;
  try {
    els.workspaceSetupSelect.disabled = true;
    applyTeamSnapshot(await window.deployerx.switchTeam(workspaceId));
    resetWorkspaceData();
    await enterCloudWorkspace();
    refreshSelectedCloudWorkspace();
  } catch (error) {
    showAlert(error.message || 'Could not switch workspace.');
    renderWorkspaceSetupPanel();
  } finally {
    els.workspaceSetupSelect.disabled = false;
  }
}

function showWorkspaceSetupPanel() {
  setSetupVisibility(true);
  els.setupModal.classList.add('auth-mode');
  els.setupModal.classList.add('workspace-selection-mode');
  els.authPanel.classList.add('hidden');
  els.workspaceCreatePanel.classList.add('hidden');
  els.workspaceSetupPanel.classList.remove('hidden');
  renderWorkspaceSetupPanel();
  requestAnimationFrame(() => {
    const first = document.querySelector('#workspaceChoices button');
    (state.setup.mode === 'local' ? first || document.getElementById('workspaceNewChoice') : els.workspaceSetupButton).focus();
  });
}

function showWorkspaceCreatePanel() {
  setSetupVisibility(true);
  els.setupModal.classList.add('auth-mode');
  els.setupModal.classList.remove('workspace-selection-mode');
  els.authPanel.classList.add('hidden');
  els.workspaceSetupPanel.classList.add('hidden');
  els.workspaceCreatePanel.classList.remove('hidden');
  els.workspaceCreateName.value = '';
  requestAnimationFrame(() => els.workspaceCreateName.focus());
}

function showWelcomePanel() {
  setSetupVisibility(true);
  els.setupModal.classList.add('auth-mode');
  els.setupModal.classList.remove('workspace-selection-mode');
  els.workspaceSetupPanel.classList.add('hidden');
  els.workspaceCreatePanel.classList.add('hidden');
  els.authPanel.classList.add('hidden');
  document.getElementById('welcomePanel').classList.remove('hidden');
  document.getElementById('welcomeLogin').focus();
}

function showAuthPanel() {
  document.getElementById('welcomePanel').classList.add('hidden');
  els.setupModal.classList.add('auth-mode');
  els.setupModal.classList.remove('workspace-selection-mode');
  els.workspaceSetupPanel.classList.add('hidden');
  els.workspaceCreatePanel.classList.add('hidden');
  els.authPanel.classList.remove('hidden');
  const configured = Boolean(state.setup.firebase?.configured);
  const googleConfigured = Boolean(state.setup.firebase?.googleConfigured);
  els.chooseFirebaseConfig.classList.toggle('hidden', googleConfigured || !window.deployerx?.selectFirebaseConfig);
  const note = !configured
    ? '<strong>Set up cloud sign-in</strong><span>Choose the firebase.config.json for your workspace’s Firebase project.</span>'
    : !googleConfigured
      ? '<strong>Google sign-in needs one more value</strong><span>Add googleClientId to firebase.config.json. Email and password sign-in can still be used.</span>'
      : '';
  els.firebaseConfigWarning.classList.toggle('hidden', !note);
  els.firebaseConfigWarning.innerHTML = note;
  els.emailVerificationNotice.classList.add('hidden');
  els.authSubmitButton.disabled = !configured;
  els.googleLoginButton.disabled = !configured || !googleConfigured;
  els.googleLoginButton.title = !configured
    ? 'Add firebase.config.json first.'
    : !googleConfigured
      ? 'Add googleClientId to firebase.config.json to enable Google sign-in.'
      : '';
  els.authEmail.focus();
}

function showAuthMessage(title, detail = '') {
  els.firebaseConfigWarning.classList.remove('hidden');
  els.firebaseConfigWarning.innerHTML = `<strong>${escapeHtml(title)}</strong>${detail ? `<span>${escapeHtml(detail)}</span>` : ''}`;
}

function showEmailVerificationNotice(email = '') {
  setSetupVisibility(true);
  showAuthPanel();
  state.auth.authMode = 'login';
  updateAuthMode('login');
  els.authEmail.value = email || els.authEmail.value;
  els.emailVerificationCopy.textContent = email
    ? `We sent a verification link to ${email}. Open it, then sign in again.`
    : 'Open the verification link sent to your inbox, then sign in again.';
  els.authPanel.querySelector('.cloud-auth-brand use').setAttribute('href', '#icon-mail');
  els.authPanel.querySelector('.cloud-auth-title').textContent = 'Verify your email';
  els.authPanel.querySelector('.cloud-auth-brand p').textContent = 'Follow the verification link in your inbox to continue.';
  els.emailVerificationNotice.classList.remove('hidden');
  document.getElementById('verificationSignInButton').focus();
  els.firebaseConfigWarning.classList.add('hidden');
  els.authPassword.value = '';
  els.authSubmitButton.disabled = false;
}

function setAuthLoading(loading, label = '') {
  els.authSubmitButton.disabled = loading || !state.setup.firebase?.configured;
  els.googleLoginButton.disabled = loading || !state.setup.firebase?.configured || !state.setup.firebase?.googleConfigured;
  els.continueWithoutLoginButton.disabled = loading;
  document.getElementById('authBrowseHosts').disabled = loading;
  els.forgotPasswordButton.disabled = loading;
  els.authFooterSwitchButton.disabled = loading;
  els.resendVerificationButton.disabled = loading;
  document.getElementById('verificationSignInButton').disabled = loading;
  els.verificationLogoutButton.disabled = loading;
  const action = { register: 'Create account', recover: 'Send recovery link', login: 'Sign in' };
  els.authSubmitButton.textContent = loading ? label || 'Please wait...' : action[state.auth.authMode];
  els.googleLoginButton.querySelector('span').textContent = loading && label === 'Opening Google...' ? 'Opening Google...' : 'Continue with Google';
}

let workspaceGeneration = 0;

function resetWorkspaceData() {
  ++workspaceGeneration;
  ++remoteConnectAttempt;
  activeRdpClient?.disconnect();
  activeRdpClient = null;
  state.rdpSessionId = null;
  state.rdpProjectId = '';
  state.rdpProtocol = '';
  state.rdpStatus = 'disconnected';
  if (state.rdpFullscreen) applyRdpFullscreen(false);
  resetSshEditor();
  els.sshEditorPath.textContent = '';
  els.sshEditorFileName.textContent = '';
  closeConfirmModal(false, { restoreFocus: false });
  if (state.terminalUserPrompt) closeTerminalUserPrompt(null, { restoreFocus: false });
  for (const modal of [els.projectModal, els.addWorkspaceUserModal, els.createTeamModal,
    els.serverGroupModal, els.exportPickerModal, els.workspaceInvitesModal]) {
    if (!modal.classList.contains('hidden')) setModalVisible(false, modal);
  }
  els.projectModalForm.reset();
  state.modalDraft = blankProject();
  state.modalSshUsers = [];
  state.modalFtpUsers = [];
  state.modalSelectedFtpUserId = '';
  state.modalSelectedSshUserId = '';
  state.exportPicker.selectedIds.clear();
  state.mcpIntegration = null;
  renderMcpIntegration();
  workspaceSearch.close();
  state.beforeSettings = null;
  if (state.setup.mode === 'local') collaboration.reset();
  resetFileWorkspace();
  hostLibrary.lastUsed.clear();
  hostLibrary.scope = 'all';
  hostLibrary.group = '';
  hostLibrary.sort = null;
  hostLibrary.collapsed.clear();
  hostLibrary.searchCollapsed.clear();
  document.getElementById('hostQuery').value = '';
  if (els.hostPicker.matches(':popover-open')) els.hostPicker.hidePopover();
  state.projects = [];
  state.recentActivity = [];
  state.activeProtocols.clear();
  state.openServerIds.clear();
  state.serverGroups = [];
  state.hostOrder = { groups: [], projects: [] };
  state.activeProject = null;
  state.serverMonitoring = {
    selectedProjectId: '',
    entries: {},
    order: [],
    viewMode: 'all',
    fullscreenGroupIndex: 0,
    connectingAll: false,
    bulkAction: '',
    draggedProjectId: ''
  };
  state.terminalSessions = {};
  clearTerminalPanes();
  state.terminalSessionProjectIds = {};
  state.activeTerminalTabIds = {};
  state.terminalTabCounters = {};
  state.terminalTabNames = {};
  state.ftpSessions = {};
  applyFtpSessionToState('');
  renderFtpBrowser();
  renderSshDirectory(null);
  els.serverMonitoringBoard.replaceChildren();
  state.activeTerminalSessionId = null;
  state.terminalConnected = false;
  state.ftpSessionId = null;
  state.ftpConnected = false;
  state.pendingTerminalInput = '';
  state.terminalOutputBuffer = '';
  renderProjects();
  renderServerGroupsSettings();
}

async function enterCloudWorkspace() {
  if (!state.teams.activeTeamId) {
    showWorkspaceSetupPanel();
    return;
  }
  setSetupVisibility(false);
  if (state.teams.activeTeam?.mustChangePassword) {
    showView('profile');
    showAlert('Change your temporary password before using this workspace.');
    return;
  }
  // Render the workspace immediately after authentication. Project data is a
  // separate cloud read and must not block or fail the login experience.
  showView('servers');
  if (state.setup.mode === 'local') collaboration.refreshPresence();
  loadProjects().catch((error) => {
    showToast(error.message || 'Cloud data is temporarily unavailable.');
  });
}

async function continueCloudStartup() {
  if (state.teams.activeTeam && state.teams.activeTeamId && (!state.teams.invites.length || state.auth.session?.provider === 'google.com')) {
    await enterCloudWorkspace();
    return;
  }

  resetWorkspaceData();
  showWorkspaceSetupPanel();
}

async function finishCloudAuth(result, isRegister = false) {
  applySetupState({ setupComplete: true, mode: 'cloud', session: result.session || null, firebase: state.setup.firebase });
  if (result.requiresEmailVerification || (state.auth.session && !state.auth.session.emailVerified && state.auth.session.provider !== 'google.com')) {
    resetWorkspaceData();
    showEmailVerificationNotice(state.auth.session?.email || '');
    if (isRegister) showToast('Verification email sent. Check your inbox before continuing.');
    return;
  }
  applyTeamSnapshot(result.teams || {});
  refreshIncomingInvites();
  els.authPassword.value = '';
  els.authConfirmPassword.value = '';
  resetWorkspaceData();
  if (result.session?.provider === 'google.com' && state.teams.activeTeam) {
    await enterCloudWorkspace();
    return;
  }
  showWorkspaceSetupPanel();
  if (isRegister) showToast('Confirmation email sent. Check your inbox to verify this account.');
}

async function activateOfflineMode() {
  try {
    const setup = await window.deployerx.setSetupMode('offline');
    if (setup.mode === 'local') return collaboration.enter(setup);
    state.auth.session = null;
    state.teams = { teams: [], activeTeamId: '', activeTeam: null, members: [], teamInvites: [], invites: [], permissionCatalog: [], moduleCatalog: [], unlocked: false, cloudError: '' };
    applySetupState(setup);
    resetWorkspaceData();
    setSetupVisibility(false);
    showView('servers');
    await loadProjects();
  } catch (error) {
    showAlert(error.message || 'Could not switch to offline mode.');
  }
}

async function activateCloudMode() {
  try {
    const setup = await window.deployerx.setSetupMode('cloud');
    resetWorkspaceData();
    applySetupState(setup);
    updateAuthMode('login');
    setSetupVisibility(true);
    showAuthPanel();
  } catch (error) {
    showAlert(error.message || 'Could not switch to cloud mode.');
  }
}

async function submitAuth(event) {
  event.preventDefault();
  if (pendingActions.has('auth:submit') || els.authSubmitButton.disabled) return;
  if (state.auth.authMode === 'recover') return forgotPassword();
  const isRegister = state.auth.authMode === 'register';
  if (isRegister && els.authPassword.value !== els.authConfirmPassword.value) {
    showAlert('Passwords must match.');
    els.authConfirmPassword.focus();
    return;
  }
  const payload = {
    firstName: els.authFirstName.value.trim(),
    lastName: els.authLastName.value.trim(),
    email: els.authEmail.value.trim(),
    password: els.authPassword.value
  };
  try {
    pendingActions.add('auth:submit');
    setAuthLoading(true, isRegister ? 'Creating account...' : 'Logging in...');
    const result =
      isRegister ? await window.deployerx.register(payload) : await window.deployerx.login(payload);
    await finishCloudAuth(result, isRegister);
  } catch (error) {
    showAuthMessage(isRegister ? 'Could not create account' : 'Sign-in failed', friendlyAuthError(error, 'Check your details and try again.'));
  } finally {
    pendingActions.delete('auth:submit');
    setAuthLoading(false);
  }
}

async function submitGoogleAuth() {
  if (pendingActions.has('auth:submit')) return;
  try {
    pendingActions.add('auth:submit');
    state.auth.googleLoginPending = true;
    state.auth.googleLoginLostFocus = false;
    setAuthLoading(true, 'Opening Google...');
    const result = await window.deployerx.loginWithGoogle();
    await finishCloudAuth(result);
  } catch (error) {
    if (!/google (?:login|sign-in) cancel(?:l)?ed/i.test(String(error?.message || error))) {
      showAuthMessage('Google sign-in failed', friendlyAuthError(error, 'Check your Google account and try again.'));
    }
  } finally {
    state.auth.googleLoginPending = false;
    state.auth.googleLoginLostFocus = false;
    pendingActions.delete('auth:submit');
    setAuthLoading(false);
  }
}

window.addEventListener('blur', () => {
  if (state.auth.googleLoginPending) state.auth.googleLoginLostFocus = true;
});

window.addEventListener('focus', async () => {
  if (!state.auth.googleLoginPending || !state.auth.googleLoginLostFocus) return;
  state.auth.googleLoginLostFocus = false;
  const cancelled = await window.deployerx.cancelGoogleLogin().catch(() => false);
  if (!cancelled) return;
  state.auth.googleLoginPending = false;
  pendingActions.delete('auth:submit');
  setAuthLoading(false);
});

async function forgotPassword() {
  const email = els.authEmail.value.trim();
  if (!email) {
    showAuthMessage('Email required', 'Enter your email address to receive a recovery link.');
    els.authEmail.focus();
    return;
  }
  try {
    setAuthLoading(true, 'Sending reset...');
    await window.deployerx.forgotPassword({ email });
    showAuthMessage('Reset email sent', `Check ${email} for the password reset link.`);
  } catch (error) {
    showAuthMessage('Could not send reset email', friendlyAuthError(error, 'Check the email address and try again.'));
  } finally {
    setAuthLoading(false);
  }
}

async function resendVerification() {
  try {
    setAuthLoading(true, 'Resending...');
    await window.deployerx.resendVerification();
    showEmailVerificationNotice(state.auth.session?.email || els.authEmail.value.trim());
    showToast('Verification email sent');
  } catch (error) {
    showAuthMessage('Could not resend verification', friendlyAuthError(error, 'Sign in again and try resending.'));
  } finally {
    setAuthLoading(false);
  }
}

async function logout(confirmFirst = true) {
  if (confirmFirst) {
    const ok = await confirmDangerousAction(
      state.setup.mode === 'local' ? 'Sign out of this window?' : 'Sign out of your cloud account?',
      state.setup.mode === 'local' ? 'Your connections in this window will close.' : 'Your cloud workspace data will stay available. Offline data on this device will not be deleted.',
      'Sign out'
    );
    if (!ok) return;
  }
  try {
    await disconnectAllProjectConnections();
    await window.deployerx.logout();
    if (state.setup.mode === 'local') return collaboration.signOut();
    state.auth.session = null;
    state.teams = { teams: [], activeTeamId: '', activeTeam: null, members: [], teamInvites: [], invites: [], permissionCatalog: [], moduleCatalog: [], unlocked: false, cloudError: '' };
    resetTerminalView();
    resetWorkspaceData();
    applySetupState({ setupComplete: true, mode: 'cloud', firebase: state.setup.firebase, session: null });
    setSetupVisibility(true);
    updateAuthMode('login');
    showAuthPanel();
  } catch (error) {
    showAlert(error.message || 'Could not sign out.');
  }
}

async function refreshCloudSession() {
  const result = await window.deployerx.authSession();
  if (result.teams) {
    state.auth.session = result.session || null;
    applyTeamSnapshot(result.teams);
  } else {
    applySetupState({ session: result.session || null });
    state.teams.cloudError = result.cloudError || '';
    renderTopNotificationsMenu();
    renderCloudWarning();
  }
  return result;
}

function sessionRequiresVerification(result) {
  return Boolean(
    result?.requiresEmailVerification ||
      (result?.session && !result.session.emailVerified && result.session.provider !== 'google.com')
  );
}

async function refreshCurrentPage() {
  if (pendingActions.has('page:refresh')) return;
  pendingActions.add('page:refresh');
  try {
    const currentView = state.currentView || 'dashboard';

    if (!state.setup.complete || !state.setup.mode) {
      const setup = await window.deployerx.getSetup();
      applySetupState(setup);
      renderTeamView();
      showToast('Page refreshed');
      return;
    }

    if (state.setup.mode === 'local') return collaboration.refresh();
    if (state.setup.mode === 'cloud') {
      if (!state.setup.firebase?.configured) {
        setSetupVisibility(true);
        showAuthPanel();
        showToast('Add the Firebase Web config to load cloud data.');
        return;
      }
      const sessionResult = await refreshCloudSession();
      if (!sessionResult.session) {
        setSetupVisibility(true);
        showAuthPanel();
        showToast('Sign in to continue');
        return;
      }
      if (sessionRequiresVerification(sessionResult)) {
        showEmailVerificationNotice(sessionResult.session.email || '');
        return;
      }
    }

    if (['dashboard', 'project', 'servers', 'server-monitoring', 'sftp'].includes(currentView)) {
      if (state.setup.mode === 'cloud' && !state.teams.activeTeamId) {
        resetWorkspaceData();
        showWorkspaceSetupPanel();
        showToast('Page refreshed');
        return;
      }

      const activeProjectId = state.activeProject?.id || '';
      await refreshProjects();
      if (state.currentView !== currentView) return;

      if (currentView === 'project') {
        if (state.activeProject?.id && state.activeProject.id !== activeProjectId) return;
        const project = activeProjectId ? state.projects.find((item) => item.id === activeProjectId) : null;
        if (project) populateProjectView(project);
        else showView('servers');
      } else {
        showView(currentView);
      }
    } else if (currentView === 'profile' || currentView === 'ssh-file') {
      showView(currentView);
    } else {
      renderSettingsView();
      renderTeamView();
      showView('team');
    }

    showToast('Page refreshed');
  } catch (error) {
    showAlert(error.message || 'Could not refresh this page.');
  } finally {
    pendingActions.delete('page:refresh');
  }
}

async function createTeam(event) {
  event.preventDefault();
  const button = event.submitter || els.createTeamForm.querySelector('button[type="submit"]');
  try {
    if (!await finishSshEditorChanges()) return;
    const snapshot = await withButtonLoading('team:create', button, () =>
      window.deployerx.createTeam({
        name: els.createTeamName.value.trim()
      })
    );
    if (!snapshot) return;
    els.createTeamName.value = '';
    setModalVisible(false, els.createTeamModal);
    applyTeamSnapshot(snapshot);
    resetWorkspaceData();
    await enterCloudWorkspace();
    showToast('Workspace created');
  } catch (error) {
    showAlert(error.message || 'Could not create workspace.');
  }
}

async function createWorkspace(event) {
  event.preventDefault();
  try {
    els.workspaceCreateButton.disabled = true;
    const snapshot = await window.deployerx.createTeam({
      name: els.workspaceCreateName.value.trim()
    });
    els.workspaceCreateName.value = '';
    applyTeamSnapshot(snapshot);
    resetWorkspaceData();
    await enterCloudWorkspace();
    showToast('Workspace created');
  } catch (error) {
    showAlert(error.message || 'Could not create workspace.');
  } finally {
    els.workspaceCreateButton.disabled = false;
  }
}

async function switchWorkspace(teamId, loadingControl) {
  if (!teamId || teamId === state.teams.activeTeamId || !await finishSshEditorChanges()) return;
  const previousTeamId = state.teams.activeTeamId;
  try {
    setButtonLoading(loadingControl, true);
    await disconnectAllProjectConnections();
    const snapshot = await window.deployerx.switchTeam(teamId);
    if (!snapshot) return;
    if (!els.workspaceInvitesModal.classList.contains('hidden')) closeWorkspaceInvitesModal();
    applyTeamSnapshot(snapshot);
    resetWorkspaceData();
    await enterCloudWorkspace();
    refreshSelectedCloudWorkspace();
    showToast('Workspace switched');
  } catch (error) {
    els.teamSelect.value = previousTeamId || '';
    showAlert(error.message || 'Could not switch workspace.');
  } finally {
    setButtonLoading(loadingControl, false);
    renderTeamView();
  }
}

async function switchTeam() {
  await switchWorkspace(els.teamSelect.value, els.switchTeamButton);
}

let addWorkspaceUserStep = 1;

function addWorkspaceUserMethod() {
  return els.addWorkspaceUserMethodCreate.checked ? 'create' : 'invite';
}

function addingGoogleAccount() {
  return state.setup.mode === 'cloud' && addWorkspaceUserMethod() === 'invite'
    && /^[^\s@/]+@(gmail|googlemail)\.com$/i.test(els.addWorkspaceUserEmail.value.trim());
}

function showAddWorkspaceUserError(message = '') {
  els.addWorkspaceUserError.textContent = message;
  els.addWorkspaceUserError.classList.toggle('hidden', !message);
  if (message) els.addWorkspaceUserError.focus();
}

function updateAddWorkspaceUserMethodFields() {
  const creating = addWorkspaceUserMethod() === 'create';
  els.addWorkspaceUserNameField.classList.toggle('hidden', !creating);
  els.addWorkspaceUserPasswordField.classList.toggle('hidden', !creating);
  els.addWorkspaceUserName.required = creating;
  els.addWorkspaceUserPassword.required = creating;
}

function addWorkspaceUserAccess() {
  return {
    role: els.addWorkspaceUserRole.value,
    permissions: selectedWorkspacePermissions(els.addWorkspaceUserPermissions),
    blockedCommands: blockedWorkspaceCommands(els.addWorkspaceUserBlockedCommands.value),
    visibleModules: selectedWorkspaceScope(els.addWorkspaceUserModules, '[data-workspace-module]', els.addWorkspaceUserAllModules),
    serverIds: selectedWorkspaceScope(els.addWorkspaceUserServers, '[data-workspace-server]', els.addWorkspaceUserAllServers)
  };
}

function renderAddWorkspaceUserReview() {
  const method = addWorkspaceUserMethod();
  const access = addWorkspaceUserAccess();
  const serverCatalog = state.projects.map((project) => ({ key: String(project.id), label: project.name || 'Host' }));
  els.addWorkspaceUserReview.innerHTML = `
    <dl>
      <div><dt>Method</dt><dd>${addingGoogleAccount() ? 'Automatic access on Google sign-in' : method === 'create' ? 'Create User' : 'Invite User'}</dd></div>
      ${method === 'create' ? `<div><dt>Name</dt><dd>${escapeHtml(els.addWorkspaceUserName.value.trim())}</dd></div>` : ''}
      <div><dt>Email</dt><dd>${escapeHtml(els.addWorkspaceUserEmail.value.trim())}</dd></div>
      <div><dt>Role</dt><dd>${escapeHtml(workspaceRoleLabel(access.role))}</dd></div>
      <div><dt>Permissions</dt><dd>${access.permissions.length}</dd></div>
      <div><dt>Modules</dt><dd>${escapeHtml(workspaceScopeLabel(access.visibleModules, state.teams.moduleCatalog, 'module'))}</dd></div>
      <div><dt>Host access</dt><dd>${escapeHtml(workspaceScopeLabel(access.serverIds, serverCatalog, 'host'))}</dd></div>
    </dl>`;
}

function setAddWorkspaceUserStep(step) {
  addWorkspaceUserStep = Math.max(1, Math.min(4, step));
  if (addWorkspaceUserStep === 3 && addingGoogleAccount()) {
    const email = els.addWorkspaceUserEmail.value.trim().toLowerCase();
    if (els.addWorkspaceUserForm.dataset.googleRecipient !== email) {
      // Automatic grants start with no hosts. Require a deliberate choice to share all.
      els.addWorkspaceUserForm.dataset.googleRecipient = email;
      els.addWorkspaceUserAllServers.checked = false;
      els.addWorkspaceUserServers.querySelectorAll('[data-workspace-server]').forEach(input => { input.checked = false; });
      syncWorkspaceScopeAll(els.addWorkspaceUserAllServers, els.addWorkspaceUserServers);
    }
  }
  const copy = ['Choose how to add this user.', 'Enter user details.', 'Choose role and access.', 'Review before saving.'];
  els.addWorkspaceUserStepCopy.textContent = copy[addWorkspaceUserStep - 1];
  els.addWorkspaceUserSteps.forEach((section) => section.classList.toggle('hidden', Number(section.dataset.addUserStep) !== addWorkspaceUserStep));
  els.addWorkspaceUserStepIndicators.forEach((indicator) => {
    const indicatorStep = Number(indicator.dataset.addUserStepIndicator);
    indicator.classList.toggle('active', indicatorStep === addWorkspaceUserStep);
    indicator.classList.toggle('complete', indicatorStep < addWorkspaceUserStep);
    if (indicatorStep === addWorkspaceUserStep) indicator.setAttribute('aria-current', 'step');
    else indicator.removeAttribute('aria-current');
  });
  els.addWorkspaceUserBackButton.classList.toggle('hidden', addWorkspaceUserStep === 1);
  els.addWorkspaceUserNextButton.classList.toggle('hidden', addWorkspaceUserStep === 4);
  els.addWorkspaceUserSubmitButton.classList.toggle('hidden', addWorkspaceUserStep !== 4);
  els.addWorkspaceUserSubmitButton.textContent = addWorkspaceUserMethod() === 'create' ? 'Create user'
    : addingGoogleAccount() ? 'Grant Google access'
    : state.setup.mode === 'local' ? 'Create invitation' : 'Send invitation';
  showAddWorkspaceUserError();
  updateAddWorkspaceUserMethodFields();
  if (addWorkspaceUserStep === 4) renderAddWorkspaceUserReview();
}

function validateAddWorkspaceUserStep() {
  if (addWorkspaceUserStep === 1) {
    if (addWorkspaceUserMethod() === 'create' && !activeWorkspaceCan('members.create')) throw new Error('You do not have permission to create users.');
    if (addWorkspaceUserMethod() === 'invite' && !activeWorkspaceCan('members.invite')) throw new Error('You do not have permission to invite users.');
  }
  if (addWorkspaceUserStep === 2) {
    const creating = addWorkspaceUserMethod() === 'create';
    if (creating && !els.addWorkspaceUserName.value.trim()) throw new Error('Name is required.');
    if (!els.addWorkspaceUserEmail.value.trim() || !els.addWorkspaceUserEmail.checkValidity()) throw new Error('Enter a valid email address.');
    const minimum = state.setup.mode === 'local' ? 8 : 6;
    if (creating && els.addWorkspaceUserPassword.value.length < minimum) throw new Error(`Temporary password must be at least ${minimum} characters.`);
  }
}

function openAddWorkspaceUserModal() {
  const canInvite = activeWorkspaceCan('members.invite');
  const canCreate = activeWorkspaceCan('members.create');
  if (!state.teams.activeTeam) return;
  els.addWorkspaceUserForm.reset();
  delete els.addWorkspaceUserForm.dataset.googleRecipient;
  els.addWorkspaceUserMethodInvite.disabled = !canInvite;
  els.addWorkspaceUserMethodCreate.disabled = !canCreate;
  els.addWorkspaceUserMethodInvite.checked = canInvite;
  els.addWorkspaceUserMethodCreate.checked = !canInvite && canCreate;
  els.addWorkspaceUserRole.value = 'member';
  const actor = state.teams.activeTeam;
  const allModules = actor?.role === 'owner' || !Array.isArray(actor?.visibleModules) || actor.visibleModules.includes('*');
  const allServers = actor?.role === 'owner' || !Array.isArray(actor?.serverIds) || actor.serverIds.includes('*');
  const availableModules = allModules ? state.teams.moduleCatalog : state.teams.moduleCatalog.filter((module) => actor.visibleModules.includes(module.key));
  const availableServers = state.projects.map((project) => ({ key: String(project.id), label: project.name || 'Host' }));
  els.addWorkspaceUserBlockedCommands.value = (actor.blockedCommands || []).join('\n');
  els.addWorkspaceUserAllModules.checked = allModules;
  els.addWorkspaceUserAllModules.disabled = !allModules;
  els.addWorkspaceUserAllServers.checked = state.setup.mode !== 'local' && allServers;
  els.addWorkspaceUserAllServers.disabled = !allServers;
  renderWorkspacePermissionInputs(els.addWorkspaceUserPermissions, defaultWorkspacePermissions('member'), { prefix: 'add-user' });
  renderWorkspaceScopeInputs(els.addWorkspaceUserModules, availableModules, allModules ? ['*'] : actor.visibleModules, 'module');
  renderWorkspaceScopeInputs(els.addWorkspaceUserServers, availableServers, state.setup.mode === 'local' ? [] : allServers ? ['*'] : actor.serverIds, 'server');
  syncWorkspaceScopeAll(els.addWorkspaceUserAllModules, els.addWorkspaceUserModules);
  syncWorkspaceScopeAll(els.addWorkspaceUserAllServers, els.addWorkspaceUserServers);
  setAddWorkspaceUserStep(1);
  setModalVisible(true, els.addWorkspaceUserModal);
  if (!canInvite && !canCreate) showAddWorkspaceUserError('Your role cannot add users. Ask the workspace owner to grant access.');
  (canInvite ? els.addWorkspaceUserMethodInvite : canCreate ? els.addWorkspaceUserMethodCreate : els.addWorkspaceUserCloseButton).focus();
}

function closeAddWorkspaceUserModal() {
  els.addWorkspaceUserPassword.value = '';
  setModalVisible(false, els.addWorkspaceUserModal);
  els.addWorkspaceUserButton.focus();
}

async function submitAddWorkspaceUser(event) {
  event.preventDefault();
  try {
    validateAddWorkspaceUserStep();
    const method = addWorkspaceUserMethod();
    const google = addingGoogleAccount();
    const payload = {
      teamId: state.teams.activeTeamId,
      displayName: els.addWorkspaceUserName.value.trim(),
      email: els.addWorkspaceUserEmail.value.trim(),
      password: els.addWorkspaceUserPassword.value,
      ...addWorkspaceUserAccess()
    };
    const snapshot = await withButtonLoading(`team:add-user:${method}`, els.addWorkspaceUserSubmitButton, () => method === 'create'
      ? window.deployerx.createTeamUser(payload)
      : window.deployerx.inviteTeamMember(payload));
    if (!snapshot) return;
    closeAddWorkspaceUserModal();
    applyTeamSnapshot(snapshot);
    if (snapshot.invitationCode) collaboration.invitation(snapshot.invitationCode);
    showToast(google ? 'Access saved. The workspace will appear on Google sign-in.'
      : method === 'create' ? 'User created' : snapshot.activeTeam?.published || snapshot.activeTeam?.remote ? 'Invitation queued' : 'Invite created');
  } catch (error) {
    showAddWorkspaceUserError(error.message || 'Could not add user.');
  }
}

function bindMemberAccessTabs(editor) {
  const tabs = [...editor.querySelectorAll('[data-member-access-tab]')];
  const activate = (tab) => {
    tabs.forEach(item => {
      item.setAttribute('aria-selected', String(item === tab));
      item.tabIndex = item === tab ? 0 : -1;
    });
    editor.querySelectorAll('[data-member-access-panel]').forEach(panel => {
      panel.classList.toggle('hidden', panel.dataset.memberAccessPanel !== tab.dataset.memberAccessTab);
    });
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', event => {
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault();
      activate(tabs[next]);
      tabs[next].focus();
    });
  });
}

async function updateMemberAccess(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const uid = form.dataset.memberAccessForm;
  const button = event.submitter || form.querySelector('button[type="submit"]');
  try {
    const snapshot = await withButtonLoading(`team:update-member:${uid}`, button, () => window.deployerx.updateTeamMember({
      teamId: state.teams.activeTeamId,
      uid,
      role: form.querySelector('[data-member-role]').value,
      permissions: selectedWorkspacePermissions(form.querySelector('[data-member-permissions]')),
      blockedCommands: blockedWorkspaceCommands(form.querySelector('[data-member-blocked-commands]')?.value),
      visibleModules: selectedWorkspaceScope(form.querySelector('[data-member-modules]'), '[data-workspace-module]', form.querySelector('[data-member-all-modules]')),
      serverIds: selectedWorkspaceScope(form.querySelector('[data-member-servers]'), '[data-workspace-server]', form.querySelector('[data-member-all-servers]'))
    }));
    if (!snapshot) return;
    applyTeamSnapshot(snapshot);
    showToast('User access updated');
  } catch (error) {
    showAlert(error.message || 'Could not update user access.');
  }
}

async function resetMemberPassword(event) {
  const uid = event.currentTarget.dataset.resetMemberPassword;
  const member = state.teams.members.find((item) => item.uid === uid);
  try {
    await withButtonLoading(`team:reset-password:${uid}`, event.currentTarget, () => window.deployerx.resetTeamMemberPassword({
      teamId: state.teams.activeTeamId,
      uid
    }));
    showToast(`Password reset sent to ${member?.email || 'user'}`);
  } catch (error) {
    showAlert(error.message || 'Could not send password reset.');
  }
}

async function toggleMemberSuspension(event) {
  const button = event.currentTarget;
  const uid = button.dataset.suspendMember;
  const member = state.teams.members.find((item) => item.uid === uid);
  if (!member) return;
  const suspending = !member.suspended;
  if (suspending) {
    const ok = await confirmDangerousAction(
      `Suspend ${member.email || 'this member'}?`,
      'Their workspace permissions will stop working until access is resumed.',
      'Suspend'
    );
    if (!ok) return;
  }
  try {
    const snapshot = await withButtonLoading(`team:suspend-member:${uid}`, button, () => window.deployerx.updateTeamMember({
      teamId: state.teams.activeTeamId,
      uid,
      role: member.role,
      permissions: member.permissions,
      blockedCommands: member.blockedCommands,
      visibleModules: member.visibleModules,
      serverIds: member.serverIds,
      suspended: suspending
    }));
    if (!snapshot) return;
    applyTeamSnapshot(snapshot);
    showToast(suspending ? 'Member access suspended' : 'Member access resumed');
  } catch (error) {
    showAlert(error.message || `Could not ${suspending ? 'suspend' : 'resume'} member access.`);
  }
}

async function acceptInvite(event) {
  const button = event.currentTarget;
  const inviteId = button.dataset.acceptInvite;
  const codeInput = button.closest('.team-row')?.querySelector('[data-join-code]');
  if (codeInput && !codeInput.value.trim()) return codeInput.focus();
  if (!await finishSshEditorChanges()) return;
  try {
    const snapshot = await withButtonLoading(`team:accept:${inviteId}`, button, () =>
      window.deployerx.acceptTeamInvite({
        inviteId,
        ...(codeInput ? { code: codeInput.value.trim() } : {}),
        teamId: button.dataset.teamId
      })
    );
    if (!snapshot) return;
    if (!els.workspaceInvitesModal.classList.contains('hidden')) closeWorkspaceInvitesModal();
    applyTeamSnapshot(snapshot);
    resetWorkspaceData();
    await enterCloudWorkspace();
    showToast('Invite accepted');
  } catch (error) {
    showAlert(error.message || 'Could not accept invite.');
  }
}

async function revokeInvite(event) {
  const button = event.currentTarget;
  const invite = state.teams.teamInvites.find((item) => item.id === button.dataset.revokeInvite);
  const ok = await confirmDangerousAction(
    `Revoke invite for ${invite?.email || invite?.emailLower || 'this email'}?`,
    'They will no longer be able to join this workspace from this invite.',
    'Revoke'
  );
  if (!ok) return;
  try {
    const snapshot = await withButtonLoading(`team:revoke:${button.dataset.revokeInvite}`, button, () =>
      window.deployerx.revokeTeamInvite({
        inviteId: button.dataset.revokeInvite,
        teamId: button.dataset.teamId
      })
    );
    if (!snapshot) return;
    applyTeamSnapshot(snapshot);
    showToast('Invite revoked');
  } catch (error) {
    showAlert(error.message || 'Could not revoke invite.');
  }
}

async function removeMember(event) {
  const uid = event.currentTarget.dataset.removeMember;
  const member = state.teams.members.find((item) => item.uid === uid);
  const ok = await confirmDangerousAction(
    `Remove ${member?.email || 'this member'}?`,
    'They will lose access to this workspace.',
    'Remove'
  );
  if (!ok) return;
  try {
    const snapshot = await window.deployerx.removeTeamMember({ teamId: state.teams.activeTeamId, uid });
    applyTeamSnapshot(snapshot);
    showToast('Member removed');
  } catch (error) {
    showAlert(error.message || 'Could not remove member.');
  }
}

async function deleteWorkspace() {
  const team = state.teams.activeTeam;
  if (!team || team.role !== 'owner') return;
  const ok = await confirmDangerousAction(
    `Delete ${team.name || 'this workspace'}?`,
    'This permanently deletes this workspace, its hosts, memberships and invitations. This cannot be undone.',
    'Delete workspace'
  );
  if (!ok) return;
  try {
    const snapshot = await withButtonLoading('workspace:delete', els.deleteWorkspaceButton, () =>
      window.deployerx.deleteTeam({ teamId: team.id, confirmName: team.name })
    );
    if (!snapshot) return;
    applyTeamSnapshot(snapshot);
    resetWorkspaceData();
    showWorkspaceSetupPanel();
    showToast('Workspace deleted');
  } catch (error) {
    showAlert(error.message || 'Could not delete workspace.');
  }
}

async function importLocalToCloud() {
  if (!state.teams.activeTeamId) return;
  const history = state.backupHistory;
  const ok = await confirmDangerousAction(
    'Import local hosts into this workspace?',
    'Local hosts will replace workspace hosts with the same ID.',
    'Import'
  );
  if (!ok) return;
  try {
    const result = await window.deployerx.importLocalToCloud();
    await refreshProjects();
    if (history !== state.backupHistory) return;
    const detail = serverCountLabel(result.projectCount);
    addBackupHistory('Local hosts imported', detail);
    showToast(`Imported ${detail}`, { category: 'backups' });
  } catch (error) {
    showAlert(error.message || 'Could not import local hosts.');
  }
}

async function initializeApp() {
  try {
    hydrateStartupMetadata();
    refreshAppUpdateState().catch(() => {});
    const setup = await withTimeout(
      window.deployerx.getSetup(),
      STARTUP_IPC_TIMEOUT_MS,
      'Startup took too long. Please try again.'
    );
    applySetupState(setup);
    updateAuthMode('login');
    renderTeamView();

    if (!state.setup.complete || !state.setup.mode) {
      showWelcomePanel();
      return;
    }

    if (state.setup.mode === 'local') return collaboration.enter(setup);
    if (state.setup.mode === 'offline') {
      setSetupVisibility(false);
      showView('servers');
      await loadProjects();
      return;
    }

    // Cloud reads cannot succeed until the Firebase Web config is present.
    // Stop before invoking auth/session IPC so a misconfigured install does
    // not emit repeated handler stack traces in the terminal.
    if (!state.setup.firebase?.configured) {
      setSetupVisibility(true);
      showAuthPanel();
      return;
    }

    const sessionRefreshPromise = refreshCloudSession();
    let sessionResult;
    try {
      sessionResult = await withTimeout(
        sessionRefreshPromise,
        CLOUD_SESSION_TIMEOUT_MS,
        'Cloud session took too long to refresh.'
      );
    } catch (error) {
      if (!state.auth.session) {
        const latestSetup = await window.deployerx.getSetup().catch(() => null);
        if (latestSetup) applySetupState(latestSetup);
      }

      sessionRefreshPromise
        .then(async (lateResult) => {
          if (!lateResult.session) {
            setSetupVisibility(true);
            showAuthPanel();
            return;
          }
          if (sessionRequiresVerification(lateResult)) {
            showEmailVerificationNotice(lateResult.session.email || '');
            return;
          }
          if (state.setup.mode === 'cloud') await continueCloudStartup();
        })
        .catch(() => {});

      if (state.auth.session) {
        showToast('Restored your saved session while cloud sync reconnects.');
        await continueCloudStartup();
      } else {
        setSetupVisibility(true);
        showAuthPanel();
        showToast('Cloud connection is taking longer than usual.');
      }
      return;
    }

    if (!sessionResult.session) {
      setSetupVisibility(true);
      showAuthPanel();
      return;
    }
    if (sessionRequiresVerification(sessionResult)) {
      showEmailVerificationNotice(sessionResult.session.email || '');
      return;
    }

    await continueCloudStartup();
  } catch (error) {
    showAlert(error.message || 'Could not initialize DeployerX.');
    setSetupVisibility(true);
    showAuthPanel();
  }
}

function createModalSshUser() {
  return {
    id: `ssh-user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    username: '',
    authType: 'password',
    password: '',
    privateKey: '',
    passphrase: ''
  };
}

function activeModalSshUser() {
  return state.modalSshUsers.find((user) => user.id === state.modalSelectedSshUserId) || null;
}

function clearModalSshUserValidity() {
  [els.modalSshUsername, els.modalSshPassword, els.modalPrivateKey].forEach((field) => field?.setCustomValidity(''));
}

function saveActiveModalSshUser() {
  const user = activeModalSshUser();
  if (!user) return;
  user.username = els.modalSshUsername.value.trim();
  user.authType = els.modalAuthType.value === 'key' ? 'key' : 'password';
  user.password = els.modalSshPassword.value;
  user.privateKey = els.modalPrivateKey.value;
  user.passphrase = els.modalKeyPassphrase.value;
}

function renderModalSshUsers() {
  if (!els.modalSshUserTabs) return;
  els.modalSshUserTabs.replaceChildren(...state.modalSshUsers.map((user, index) => {
    const button = document.createElement('button');
    const selected = user.id === state.modalSelectedSshUserId;
    button.type = 'button';
    button.className = `ssh-user-tab${selected ? ' active' : ''}`;
    button.dataset.sshUserId = user.id;
    button.innerHTML = icon('user');
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;

    const label = document.createElement('span');
    label.textContent = user.username || `User ${index + 1}`;
    button.appendChild(label);
    if (user.id === state.modalDraft.ssh.defaultUserId) {
      const badge = document.createElement('small');
      badge.textContent = 'Default';
      button.appendChild(badge);
    }
    return button;
  }));

  const selectedUser = activeModalSshUser();
  const isDefault = selectedUser?.id === state.modalDraft.ssh.defaultUserId;
  els.modalSshUserEditorTitle.textContent = selectedUser?.username || 'New SSH user';
  els.modalSshUserEditorStatus.textContent = isDefault ? 'Default connection user' : 'Additional connection user';
  els.modalDefaultSshUserButton.disabled = Boolean(isDefault);
  els.modalDefaultSshUserButton.textContent = isDefault ? 'Default account' : 'Make default';
  els.modalRemoveSshUserButton.disabled = state.modalSshUsers.length <= 1;
}

function loadActiveModalSshUser() {
  let user = activeModalSshUser();
  if (!user) {
    user = state.modalSshUsers[0] || createModalSshUser();
    if (!state.modalSshUsers.length) state.modalSshUsers.push(user);
    state.modalSelectedSshUserId = user.id;
  }
  clearModalSshUserValidity();
  els.modalSshUsername.value = user.username;
  els.modalAuthType.value = user.authType;
  els.modalSshPassword.value = user.password;
  els.modalPrivateKey.value = user.privateKey;
  els.modalKeyPassphrase.value = user.passphrase;
  resetSecretVisibility(els.modalSshFields);
  updateAuthFields();
  renderModalSshUsers();
}

function selectModalSshUser(userId) {
  if (!state.modalSshUsers.some((user) => user.id === userId)) return;
  saveActiveModalSshUser();
  state.modalSelectedSshUserId = userId;
  loadActiveModalSshUser();
}

function addModalSshUser() {
  saveActiveModalSshUser();
  const user = createModalSshUser();
  state.modalSshUsers.push(user);
  state.modalSelectedSshUserId = user.id;
  loadActiveModalSshUser();
  requestAnimationFrame(() => els.modalSshUsername.focus());
}

function removeActiveModalSshUser() {
  if (state.modalSshUsers.length <= 1) return;
  const removedIndex = state.modalSshUsers.findIndex((user) => user.id === state.modalSelectedSshUserId);
  if (removedIndex < 0) return;
  const [removedUser] = state.modalSshUsers.splice(removedIndex, 1);
  if (state.modalDraft.ssh.defaultUserId === removedUser.id) {
    state.modalDraft.ssh.defaultUserId = state.modalSshUsers[0].id;
  }
  state.modalSelectedSshUserId = state.modalSshUsers[Math.min(removedIndex, state.modalSshUsers.length - 1)].id;
  loadActiveModalSshUser();
}

function makeActiveModalSshUserDefault() {
  saveActiveModalSshUser();
  const user = activeModalSshUser();
  if (!user) return;
  state.modalDraft.ssh.defaultUserId = user.id;
  renderModalSshUsers();
}

function createModalFtpUser(authType = 'password') {
  return {
    id: `ftp-user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    username: '',
    authType,
    password: '',
    privateKey: '',
    passphrase: ''
  };
}

function activeModalFtpUser() {
  return state.modalFtpUsers.find((user) => user.id === state.modalSelectedFtpUserId) || null;
}

function isBlankModalFtpUser(user = {}) {
  return ![user.username, user.authType, user.password, user.privateKey, user.passphrase]
    .some((value) => String(value || '').trim() !== '');
}

function modalFtpUserLabel(user, index, { hasSsh = modalHasSshDetails() } = {}) {
  if (user.username) return user.username;
  if (user.authType) return `FTP user ${index + 1}`;
  return hasSsh ? 'Use SSH user' : `FTP user ${index + 1}`;
}

function clearModalFtpUserValidity() {
  [els.modalFtpUsername, els.modalFtpPassword]
    .forEach((field) => field?.setCustomValidity(''));
}

function saveActiveModalFtpUser() {
  const user = activeModalFtpUser();
  if (!user) return;
  user.username = els.modalFtpUsername.value.trim();
  user.authType = 'password';
  user.password = els.modalFtpPassword.value;
  user.privateKey = '';
  user.passphrase = '';
}

function renderModalFtpUsers() {
  const hasSsh = modalHasSshDetails();
  els.modalFtpUserTabs.replaceChildren(...state.modalFtpUsers.map((user, index) => {
    const button = document.createElement('button');
    const selected = user.id === state.modalSelectedFtpUserId;
    button.type = 'button';
    button.className = `ssh-user-tab${selected ? ' active' : ''}`;
    button.dataset.ftpUserId = user.id;
    button.innerHTML = icon('user');
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    const label = document.createElement('span');
    label.textContent = modalFtpUserLabel(user, index, { hasSsh });
    button.appendChild(label);
    if (user.id === state.modalDraft.ftp.defaultUserId) {
      const badge = document.createElement('small');
      badge.textContent = 'Default';
      button.appendChild(badge);
    }
    return button;
  }));

  const selectedUser = activeModalFtpUser();
  const isDefault = selectedUser?.id === state.modalDraft.ftp.defaultUserId;
  els.modalFtpUserEditorTitle.textContent = selectedUser
    ? modalFtpUserLabel(selectedUser, state.modalFtpUsers.indexOf(selectedUser), { hasSsh })
    : 'FTP user';
  els.modalFtpUserEditorStatus.textContent = isDefault ? 'Default file-transfer user' : 'Additional file-transfer user';
  els.modalDefaultFtpUserButton.disabled = Boolean(isDefault);
  els.modalDefaultFtpUserButton.textContent = isDefault ? 'Default account' : 'Make default';
  els.modalRemoveFtpUserButton.disabled = state.modalFtpUsers.length <= 1;
}

function loadActiveModalFtpUser() {
  let user = activeModalFtpUser();
  if (!user) {
    user = state.modalFtpUsers[0] || createModalFtpUser('');
    if (!state.modalFtpUsers.length) state.modalFtpUsers.push(user);
    state.modalSelectedFtpUserId = user.id;
  }
  clearModalFtpUserValidity();
  els.modalFtpUsername.value = user.username;
  els.modalFtpPassword.value = user.password;
  resetSecretVisibility(els.modalFtpUserTabs.closest('[data-project-step-panel]'));
  updateFtpAuthFields();
  renderModalFtpUsers();
}

function selectModalFtpUser(userId) {
  if (!state.modalFtpUsers.some((user) => user.id === userId)) return;
  saveActiveModalFtpUser();
  state.modalSelectedFtpUserId = userId;
  loadActiveModalFtpUser();
}

function addModalFtpUser() {
  saveActiveModalFtpUser();
  const user = createModalFtpUser();
  const defaultUser = state.modalFtpUsers.find((candidate) => candidate.id === state.modalDraft.ftp.defaultUserId);
  const defaultUserIsBlank = isBlankModalFtpUser(defaultUser);
  state.modalFtpUsers.push(user);
  if (defaultUserIsBlank) state.modalDraft.ftp.defaultUserId = user.id;
  state.modalSelectedFtpUserId = user.id;
  loadActiveModalFtpUser();
  requestAnimationFrame(() => els.modalFtpUsername.focus());
}

function removeActiveModalFtpUser() {
  if (state.modalFtpUsers.length <= 1) return;
  const removedIndex = state.modalFtpUsers.findIndex((user) => user.id === state.modalSelectedFtpUserId);
  if (removedIndex < 0) return;
  const [removedUser] = state.modalFtpUsers.splice(removedIndex, 1);
  if (state.modalDraft.ftp.defaultUserId === removedUser.id) state.modalDraft.ftp.defaultUserId = state.modalFtpUsers[0].id;
  state.modalSelectedFtpUserId = state.modalFtpUsers[Math.min(removedIndex, state.modalFtpUsers.length - 1)].id;
  loadActiveModalFtpUser();
}

function makeActiveModalFtpUserDefault() {
  saveActiveModalFtpUser();
  const user = activeModalFtpUser();
  if (!user) return;
  state.modalDraft.ftp.defaultUserId = user.id;
  renderModalFtpUsers();
}

function validateModalSshUsers() {
  saveActiveModalSshUser();
  clearModalSshUserValidity();
  const usernames = new Set();
  for (const user of state.modalSshUsers) {
    let field = null;
    let message = '';
    const normalizedUsername = user.username.toLowerCase();
    if (!user.username) {
      field = els.modalSshUsername;
      message = 'Enter a username for this SSH user.';
    } else if (usernames.has(normalizedUsername)) {
      field = els.modalSshUsername;
      message = 'Each SSH user must have a unique username.';
    } else if (user.authType === 'key' && !user.privateKey.trim()) {
      field = els.modalPrivateKey;
      message = `Enter a private key for ${user.username}.`;
    } else if (user.authType !== 'key' && !user.password) {
      field = els.modalSshPassword;
      message = `Enter a password for ${user.username}.`;
    }
    usernames.add(normalizedUsername);
    if (!field) continue;
    selectModalSshUser(user.id);
    field.setCustomValidity(message);
    requestAnimationFrame(() => {
      field.focus();
      field.reportValidity();
    });
    return false;
  }
  return true;
}

function validateModalFtpUsers({ hasSsh = false } = {}) {
  saveActiveModalFtpUser();
  clearModalFtpUserValidity();
  const usernames = new Set();
  const allowsImplicitSshUser = hasSsh && state.modalFtpUsers.length === 1;
  for (const user of state.modalFtpUsers) {
    const username = String(user.username || '').trim();
    const userHasDetails = [username, user.authType, user.password, user.privateKey, user.passphrase]
      .some((value) => String(value || '').trim() !== '');
    if (!userHasDetails && allowsImplicitSshUser) continue;

    let field = null;
    let message = '';
    const normalizedUsername = username.toLowerCase();
    if (!username) {
      field = els.modalFtpUsername;
      message = 'Enter a username for this FTP user.';
    } else if (usernames.has(normalizedUsername)) {
      field = els.modalFtpUsername;
      message = 'Each FTP user must have a unique username.';
    } else if (!user.password) {
      field = els.modalFtpPassword;
      message = `Enter a password for ${username}.`;
    }
    if (normalizedUsername) usernames.add(normalizedUsername);
    if (!field) continue;
    selectModalFtpUser(user.id);
    field.setCustomValidity(message);
    requestAnimationFrame(() => {
      field.focus();
      field.reportValidity();
    });
    return false;
  }
  return true;
}

function modalHasSshDetails() {
  saveActiveModalSshUser();
  if (els.modalSshHost.value.trim()) return true;
  if (state.modalSshUsers.length > 1) return true;
  return state.modalSshUsers.some((user) => (
    String(user.password || '').length > 0
    || String(user.privateKey || '').trim() !== ''
    || String(user.passphrase || '').length > 0
    || user.authType === 'key'
    || !['', 'root'].includes(String(user.username || '').trim().toLowerCase())
  ));
}

function modalHasFtpDetails() {
  saveActiveModalFtpUser();
  const endpointHasDetails = String(els.modalFtpHost.value || '').trim() !== '';
  const usersHaveDetails = state.modalFtpUsers.some((user) => (
    [user.username, user.password, user.privateKey, user.passphrase]
      .some((value) => String(value || '').trim() !== '')
  ));
  return endpointHasDetails || usersHaveDetails || state.modalFtpUsers.length > 1;
}

function reportProjectConnectionValidity(step, field, message) {
  setProjectModalStep(step, { focus: false });
  field.setCustomValidity(message);
  requestAnimationFrame(() => {
    field.focus();
    field.reportValidity();
  });
  return false;
}

function validateModalConnectionSettings() {
  saveActiveModalSshUser();
  clearModalSshUserValidity();
  [els.modalSshHost, els.modalFtpHost, els.modalFtpUsername, els.modalFtpPassword]
    .forEach((field) => field.setCustomValidity(''));

  const hasSsh = modalHasSshDetails();
  const hasFtp = modalHasFtpDetails();
  if (!hasSsh && !hasFtp) {
    return reportProjectConnectionValidity(3, els.modalFtpHost, 'Configure an FTP connection, or go back and configure SSH.');
  }

  if (hasSsh) {
    if (!els.modalSshHost.value.trim()) {
      return reportProjectConnectionValidity(1, els.modalSshHost, 'Enter the SSH host or remove the incomplete SSH details.');
    }
    const currentStep = state.modalStep;
    setProjectModalStep(1, { focus: false });
    if (!validateModalSshUsers()) return false;
    setProjectModalStep(currentStep, { focus: false });
  }

  if (hasFtp && !hasSsh) {
    if (!els.modalFtpHost.value.trim()) {
      return reportProjectConnectionValidity(3, els.modalFtpHost, 'Enter the FTP host address.');
    }
  }
  if (hasFtp) {
    const currentStep = state.modalStep;
    setProjectModalStep(3, { focus: false });
    if (!validateModalFtpUsers({ hasSsh })) return false;
    setProjectModalStep(currentStep, { focus: false });
  }
  return true;
}

const projectModalStepDescriptions = [
  'Configure a saved connection.',
  'Optionally add SSH users and choose the default.',
  'Choose direct, VPN, or proxy access.',
  'Configure FTP independently or reuse SSH.'
];

function isRdpModal() {
  return isVncServerType(els.modalServerType?.value);
}

function proxyModeUsesWindowsVpn(mode = els.modalProxyMode?.value) {
  return mode === 'windows-vpn';
}

function proxyModeUsesManualEndpoint(mode = els.modalProxyMode?.value) {
  return mode === 'socks5' || mode === 'http-connect';
}

function renderWindowsVpnOptions(selectedName = '') {
  if (!els.modalProxyVpnProfile) return;
  const profiles = Array.isArray(state.windowsVpnProfiles) ? state.windowsVpnProfiles : [];
  const currentValue = String(selectedName || els.modalProxyVpnProfile.value || '').trim();
  els.modalProxyVpnProfile.innerHTML = '';

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = profiles.length ? 'Select a Windows VPN profile' : 'No Windows VPN profiles found';
  els.modalProxyVpnProfile.appendChild(placeholder);

  for (const profile of profiles) {
    const option = document.createElement('option');
    option.value = profile.name;
    option.textContent = profile.connected ? `${profile.name} (Connected)` : profile.name;
    els.modalProxyVpnProfile.appendChild(option);
  }

  els.modalProxyVpnProfile.value = profiles.some((profile) => profile.name === currentValue) ? currentValue : '';
  if (els.modalProxyVpnProfileHelp) {
    els.modalProxyVpnProfileHelp.textContent = profiles.length
      ? 'Choose a VPN profile already installed on this Windows device.'
      : 'No Windows VPN profiles were detected on this Windows device yet.';
  }
}

async function loadWindowsVpnProfiles({ preferredProfile = '' } = {}) {
  if (!window.deployerx?.listWindowsVpnProfiles) return;
  if (els.modalRefreshVpnProfilesButton) {
    els.modalRefreshVpnProfilesButton.disabled = true;
    els.modalRefreshVpnProfilesButton.textContent = 'Refreshing...';
  }
  try {
    const profiles = await window.deployerx.listWindowsVpnProfiles();
    state.windowsVpnProfiles = Array.isArray(profiles) ? profiles : [];
    state.windowsVpnProfilesLoaded = true;
    renderWindowsVpnOptions(preferredProfile);
  } catch (error) {
    state.windowsVpnProfiles = [];
    state.windowsVpnProfilesLoaded = false;
    renderWindowsVpnOptions('');
    if (els.modalProxyVpnProfileHelp) {
      els.modalProxyVpnProfileHelp.textContent = error.message || 'Could not load Windows VPN profiles.';
    }
  } finally {
    if (els.modalRefreshVpnProfilesButton) {
      els.modalRefreshVpnProfilesButton.disabled = !proxyModeUsesWindowsVpn();
      els.modalRefreshVpnProfilesButton.textContent = 'Refresh Windows VPN profiles';
    }
  }
}

function renderModalProxyFields() {
  const mode = els.modalProxyMode?.value || 'none';
  const windowsVpn = proxyModeUsesWindowsVpn(mode);
  const manualProxy = proxyModeUsesManualEndpoint(mode);
  const rdp = isRdpModal();
  document.getElementById('routeHint').textContent = windowsVpn
    ? 'Choose a Windows VPN profile installed on this device.'
    : manualProxy ? 'Enter the proxy address and port.' : 'Connect directly to this host. You can add a proxy or VPN later.';

  els.modalProxyVpnProfileField?.classList.toggle('hidden', !windowsVpn);
  els.modalProxyVpnActions?.classList.toggle('hidden', !windowsVpn);
  els.modalProxyHostField?.classList.toggle('hidden', !manualProxy);
  els.modalProxyPortField?.classList.toggle('hidden', !manualProxy);
  els.modalProxyUsernameField?.classList.toggle('hidden', !manualProxy);
  els.modalProxyPasswordField?.classList.toggle('hidden', !manualProxy);
  els.modalProxyWindowsOnlyNotice?.classList.toggle('hidden', !(rdp && manualProxy));

  if (els.modalProxyVpnProfile) {
    els.modalProxyVpnProfile.disabled = !windowsVpn;
    els.modalProxyVpnProfile.required = windowsVpn;
  }
  if (els.modalRefreshVpnProfilesButton) els.modalRefreshVpnProfilesButton.disabled = !windowsVpn;
  if (els.modalProxyHost) {
    els.modalProxyHost.disabled = !manualProxy;
    els.modalProxyHost.required = manualProxy;
  }
  if (els.modalProxyPort) {
    els.modalProxyPort.disabled = !manualProxy;
    els.modalProxyPort.required = manualProxy;
  }
  [els.modalProxyUsername, els.modalProxyPassword].filter(Boolean).forEach((field) => {
    field.disabled = !manualProxy;
  });

  if (windowsVpn && !state.windowsVpnProfilesLoaded) {
    loadWindowsVpnProfiles({ preferredProfile: state.modalDraft.proxy?.windowsVpnProfile || '' }).catch(() => {});
  }
}

function getProjectModalSteps() {
  const panels = [...els.projectModalStepPanels]
    .filter((panel) => !isRdpModal() || panel.id !== 'projectStepPanelFtp')
    .sort((left, right) => Number(left.dataset.projectStepPanel) - Number(right.dataset.projectStepPanel));
  const buttons = [...els.projectModalStepButtons]
    .filter((button) => !isRdpModal() || button.id !== 'projectStepButtonFtp')
    .sort((left, right) => Number(left.dataset.projectStepButton) - Number(right.dataset.projectStepButton));
  if (els.projectModalForm.classList.contains('metadata-only')) return { panels: panels.slice(0, 1), buttons: buttons.slice(0, 1) };
  return { panels, buttons };
}

function selectedWindowsProtocol() {
  return els.modalWindowsProtocol?.value === 'rdp' ? 'rdp' : 'vnc';
}

function setModalWindowsProtocol(protocol, { resetPort = false } = {}) {
  const nextProtocol = protocol === 'rdp' ? 'rdp' : 'vnc';
  const previousProtocol = selectedWindowsProtocol();
  if (els.modalWindowsProtocol) els.modalWindowsProtocol.value = nextProtocol;
  if (resetPort) {
    const previousDefault = previousProtocol === 'rdp' ? 3389 : 5900;
    if (!els.modalRdpPort.value || Number(els.modalRdpPort.value) === previousDefault) {
      els.modalRdpPort.value = nextProtocol === 'rdp' ? 3389 : 5900;
    }
  }
  renderWindowsProtocolFields();
}

function renderWindowsProtocolFields() {
  const protocol = selectedWindowsProtocol();
  const rdpProtocol = protocol === 'rdp';
  els.modalWindowsProtocolControl?.querySelectorAll('[data-windows-protocol]').forEach((button) => {
    const active = button.dataset.windowsProtocol === protocol;
    button.classList.toggle('active', active);
    button.setAttribute('aria-checked', active ? 'true' : 'false');
  });
  if (els.modalWindowsConnectionHeading) els.modalWindowsConnectionHeading.textContent = 'Windows connection';
  if (els.modalWindowsConnectionDescription) {
    els.modalWindowsConnectionDescription.textContent = rdpProtocol
      ? 'Enter the Windows Remote Desktop endpoint and account credentials.'
      : 'Enter the host address and VNC credentials.';
  }
  if (els.modalWindowsHostLabel) els.modalWindowsHostLabel.textContent = 'Host or IP address';
  if (els.modalWindowsUsernameLabel) {
    els.modalWindowsUsernameLabel.innerHTML = rdpProtocol ? 'Username' : 'Username <small class="field-optional">Optional</small>';
  }
  if (els.modalWindowsPasswordLabel) els.modalWindowsPasswordLabel.textContent = 'Password';
  els.modalRdpDomainField?.classList.toggle('hidden', !rdpProtocol);
  els.modalRdpUsername.required = isRdpModal() && rdpProtocol;
  els.modalRdpDomain.disabled = !isRdpModal() || !rdpProtocol;
  const passwordToggle = els.modalRdpPassword.closest('.secret-input')?.querySelector('[data-secret-toggle]');
  passwordToggle?.setAttribute('data-show-label', `Show ${protocol.toUpperCase()} password`);
  passwordToggle?.setAttribute('data-hide-label', `Hide ${protocol.toUpperCase()} password`);
  els.projectConnectionStepLabel.textContent = isRdpModal() ? 'Windows' : 'SSH';
}

function updateModalConnectionMode() {
  const rdp = isRdpModal();
  els.modalSshFields?.classList.toggle('hidden', rdp);
  els.modalRdpFields?.classList.toggle('hidden', !rdp);
  [els.modalSshHost, els.modalSshPort, els.modalSshUsername, els.modalAuthType, els.modalSshPassword, els.modalPrivateKey, els.modalKeyPassphrase]
    .filter(Boolean)
    .forEach((field) => { field.disabled = rdp; });
  [els.modalRdpHost, els.modalRdpPort, els.modalRdpUsername, els.modalRdpPassword]
    .filter(Boolean)
    .forEach((field) => { field.disabled = !rdp; });
  document.getElementById('hostConnectionHint').textContent = rdp
    ? 'Windows hosts can use VNC or Remote Desktop.'
    : 'Configure SSH access, file transfer, or both.';
  els.modalRdpHost.required = rdp;
  els.modalRdpPassword.required = rdp;
  els.modalSshHost.required = false;
  els.modalSshUsername.required = false;
  renderWindowsProtocolFields();
  renderModalProxyFields();
  const ftpStepButton = els.projectModalStepButtons.find((button) => button.id === 'projectStepButtonFtp');
  ftpStepButton?.closest('.server-wizard-progress')?.classList.toggle('windows-flow', rdp);
  ftpStepButton?.closest('.server-wizard-step-item')?.classList.toggle('hidden', rdp);
  els.projectModalStepPanels.find((panel) => panel.id === 'projectStepPanelFtp')?.classList.toggle('hidden', rdp || state.modalStep !== 3);
  if (rdp && state.modalStep > 2) setProjectModalStep(2, { focus: false });
}

function setProjectModalStep(step, { focus = true } = {}) {
  const { panels, buttons } = getProjectModalSteps();
  const nextStep = Math.max(0, Math.min(step, panels.length - 1));
  state.modalStep = nextStep;

  els.projectModalStepPanels.forEach((panel) => {
    const index = panels.indexOf(panel);
    const active = index === nextStep;
    panel.classList.toggle('hidden', !active);
    panel.setAttribute('aria-hidden', active ? 'false' : 'true');
  });

  els.projectModalStepButtons.forEach((button) => {
    const index = buttons.indexOf(button);
    const active = index === nextStep;
    button.classList.toggle('active', active);
    const completed = index >= 0 && index < nextStep;
    button.classList.toggle('completed', completed);
    button.querySelector('.server-wizard-step-number').innerHTML = completed ? icon('check') : String(index + 1);
    if (active) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });

  els.projectModalSubtitle.textContent = rdpStepDescription(nextStep);
  els.projectModalBackButton.classList.toggle('hidden', nextStep === 0);
  els.projectModalNextButton.classList.toggle('hidden', nextStep === panels.length - 1);
  const canSave = panels[nextStep]?.id === 'projectStepPanelSsh' || nextStep === panels.length - 1;
  els.projectModalSaveButton.classList.toggle('hidden', !canSave);

  if (!focus) return;
  const firstField = panels[nextStep]?.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
  requestAnimationFrame(() => firstField?.focus());
}

function rdpStepDescription(step) {
  if (isRdpModal() && step === 0) return 'Name the Windows host and choose its group.';
  if (isRdpModal() && step === 1) return `Enter the ${selectedWindowsProtocol().toUpperCase()} connection credentials.`;
  if (isRdpModal() && step === 2) return 'Choose direct or Windows VPN access.';
  return projectModalStepDescriptions[step];
}

function validateProjectProxySettings() {
  const mode = els.modalProxyMode?.value || 'none';
  const rdp = isRdpModal();
  const windowsVpn = proxyModeUsesWindowsVpn(mode);
  const manualProxy = proxyModeUsesManualEndpoint(mode);

  els.modalProxyMode?.setCustomValidity('');
  els.modalProxyVpnProfile?.setCustomValidity('');
  els.modalProxyHost?.setCustomValidity('');
  els.modalProxyPort?.setCustomValidity('');

  if (rdp && manualProxy) {
    els.modalProxyMode.setCustomValidity(`${selectedWindowsProtocol().toUpperCase()} connections currently support only direct access or a Windows VPN profile.`);
    return els.modalProxyMode;
  }
  if (windowsVpn && !String(els.modalProxyVpnProfile?.value || '').trim()) {
    els.modalProxyVpnProfile.setCustomValidity('Choose a Windows VPN profile for this host.');
    return els.modalProxyVpnProfile;
  }
  if (manualProxy && !String(els.modalProxyHost?.value || '').trim()) {
    els.modalProxyHost.setCustomValidity('Enter the proxy host.');
    return els.modalProxyHost;
  }
  if (manualProxy && !(Number(els.modalProxyPort?.value || 0) > 0)) {
    els.modalProxyPort.setCustomValidity('Enter a valid proxy port.');
    return els.modalProxyPort;
  }
  return null;
}

function validateProjectModalStep(step) {
  const panel = getProjectModalSteps().panels[step];
  if (!panel) return true;
  if (panel.id === 'projectStepPanelProxy') {
    const proxyField = validateProjectProxySettings();
    if (proxyField) {
      setProjectModalStep(step, { focus: false });
      requestAnimationFrame(() => {
        proxyField.focus();
        proxyField.reportValidity();
      });
      return false;
    }
  }
  if (panel.id === 'projectStepPanelSsh' && !isRdpModal() && modalHasSshDetails()) {
    const currentStep = state.modalStep;
    setProjectModalStep(step, { focus: false });
    if (!validateModalSshUsers()) return false;
    setProjectModalStep(currentStep, { focus: false });
  }

  const invalidField = Array.from(panel.querySelectorAll('input, select, textarea')).find(
    (field) => !field.checkValidity()
  );
  if (!invalidField) return true;

  setProjectModalStep(step, { focus: false });
  requestAnimationFrame(() => {
    invalidField.focus();
    invalidField.reportValidity();
  });
  return false;
}

function navigateProjectModalStep(step) {
  const { panels } = getProjectModalSteps();
  const targetStep = Math.max(0, Math.min(step, panels.length - 1));

  if (targetStep > state.modalStep) {
    while (state.modalStep < targetStep) {
      if (!validateProjectModalStep(state.modalStep)) return;
      setProjectModalStep(state.modalStep + 1, { focus: false });
    }
  } else {
    setProjectModalStep(targetStep, { focus: false });
  }

  const firstField = panels[targetStep]?.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
  requestAnimationFrame(() => firstField?.focus());
}

function fillModal(project) {
  const normalizedProject = normalizeProject(project);
  const windowsProtocol = windowsConnectionProtocol(normalizedProject);
  const remoteConnection = normalizedProject[windowsProtocol];
  state.modalDraft = structuredClone(normalizedProject);
  if (typeof collaboration !== 'undefined') collaboration.fillHost(normalizedProject);
  const editing = state.modalMode === 'edit';
  const readOnly = editing && !activeWorkspaceCanUseServer('server.update', normalizedProject.id);
  els.projectModalForm.classList.toggle('is-readonly', readOnly);
  els.projectModalForm.querySelector('.project-modal-body').inert = readOnly;
  applyWorkspaceProjectPermissionControls();
  resetSecretVisibility(els.projectModal);
  els.modalProjectName.value = normalizedProject.name || '';
  renderProjectGroupOptions(normalizedProject.group || '');
  els.modalServerType.value = isVncServerType(normalizedProject.serverType) ? 'vnc' : normalizedProject.serverType || 'ubuntu';
  if (!els.modalServerType.value) els.modalServerType.selectedIndex = 0;
  els.modalProxyMode.value = normalizedProject.proxy?.mode || 'none';
  renderWindowsVpnOptions(normalizedProject.proxy?.windowsVpnProfile || '');
  els.modalProxyVpnProfile.value = normalizedProject.proxy?.windowsVpnProfile || '';
  els.modalProxyHost.value = normalizedProject.proxy?.host || '';
  els.modalProxyPort.value = normalizedProject.proxy?.port || '';
  els.modalProxyUsername.value = normalizedProject.proxy?.username || '';
  els.modalProxyPassword.value = normalizedProject.proxy?.password || '';
  els.modalSshHost.setCustomValidity('');
  els.modalSshHost.value = normalizedProject.ssh?.host || '';
  els.modalSshPort.value = normalizedProject.ssh?.port || 22;
  state.modalSshUsers = structuredClone(normalizedProject.ssh.users);
  state.modalSelectedSshUserId = normalizedProject.ssh.defaultUserId;
  loadActiveModalSshUser();
  els.modalRdpHost.value = remoteConnection?.host || '';
  els.modalRdpPort.value = remoteConnection?.port || (windowsProtocol === 'rdp' ? 3389 : 5900);
  els.modalRdpUsername.value = remoteConnection?.username || '';
  els.modalRdpDomain.value = normalizedProject.rdp?.domain || '';
  els.modalRdpPassword.value = remoteConnection?.password || '';
  setModalWindowsProtocol(windowsProtocol);
  els.modalFtpHost.value = normalizedProject.ftp?.host || '';
  els.modalFtpPort.value = normalizedProject.ftp?.port || (modalHasSshDetails() ? '' : 21);
  state.modalFtpUsers = structuredClone(normalizedProject.ftp.users);
  state.modalSelectedFtpUserId = normalizedProject.ftp.defaultUserId;
  if (!modalHasSshDetails() && state.modalFtpUsers.length === 1 && isBlankModalFtpUser(state.modalFtpUsers[0])) {
    state.modalFtpUsers[0].authType = 'password';
  }
  loadActiveModalFtpUser();
  updateAuthFields();
  updateFtpAuthFields();
  updateModalConnectionMode();
  loadWindowsVpnProfiles({ preferredProfile: normalizedProject.proxy?.windowsVpnProfile || '' }).catch(() => {});
}

function readModalProject() {
  saveActiveModalSshUser();
  saveActiveModalFtpUser();
  const rdp = isRdpModal();
  const windowsProtocol = selectedWindowsProtocol();
  const emptyProject = blankProject();

  return {
    ...state.modalDraft,
    name: els.modalProjectName.value.trim(),
    group: els.modalProjectGroup.value.trim(),
    serverType: rdp ? windowsProtocol : els.modalServerType.value,
    commands: rdp ? [] : state.modalDraft.commands,
    variables: normalizeVariables(state.modalDraft.variables),
    proxy: normalizeProjectProxy({
      mode: els.modalProxyMode.value,
      windowsVpnProfile: els.modalProxyVpnProfile.value.trim(),
      host: els.modalProxyHost.value.trim(),
      port: els.modalProxyPort.value ? Number(els.modalProxyPort.value) : '',
      username: els.modalProxyUsername.value.trim(),
      password: els.modalProxyPassword.value
    }, emptyProject.proxy),
    ssh: rdp ? emptyProject.ssh : normalizeSshConnection({
      host: els.modalSshHost.value.trim(),
      port: Number(els.modalSshPort.value || 22),
      timeout: 20000,
      users: structuredClone(state.modalSshUsers),
      defaultUserId: state.modalDraft.ssh.defaultUserId
    }, emptyProject.ssh),
    vnc: rdp && windowsProtocol === 'vnc' ? {
      host: els.modalRdpHost.value.trim(),
      port: Number(els.modalRdpPort.value || 5900),
      username: els.modalRdpUsername.value.trim(),
      password: els.modalRdpPassword.value
    } : emptyProject.vnc,
    rdp: rdp && windowsProtocol === 'rdp' ? {
      host: els.modalRdpHost.value.trim(),
      port: Number(els.modalRdpPort.value || 3389),
      username: els.modalRdpUsername.value.trim(),
      domain: els.modalRdpDomain.value.trim(),
      password: els.modalRdpPassword.value
    } : emptyProject.rdp,
    ftp: rdp ? emptyProject.ftp : normalizeFtpConnection({
      host: els.modalFtpHost.value.trim(),
      port: els.modalFtpPort.value ? Number(els.modalFtpPort.value) : '',
      users: structuredClone(state.modalFtpUsers),
      defaultUserId: state.modalDraft.ftp.defaultUserId
    }, emptyProject.ftp),
    ...(state.setup.mode === 'local' ? collaboration.readHost() : {})
  };
}

function serverPrimaryConnectionActive(project) {
  const connection = projectConnectionState(project.id);
  return isVncServerType(project.serverType) ? connection.vnc : connection.ssh || connection.ftp || connection.mcp;
}

function serverHasSessions(project) {
  const id = project.id;
  if (isRdpProject(project)) return state.rdpProjectId === id && Boolean(state.rdpSessionId || state.rdpStatus === 'connecting');
  return Boolean(state.serverMonitoring.entries[id]?.sessionId)
    || getTerminalTabs(id)?.some(tab => tab.sessionId || tab.mcpSessionId)
    || getFtpSessions(id).some(file => file.sessionId || file.connectingId);
}

function syncActiveServerTab() {
  const activeId = state.currentView === 'project' ? state.activeProject?.id : null;
  for (const tab of els.connectedServerTabs.children) {
    const button = tab.querySelector('.server-tab-select');
    if (tab.dataset.serverId !== String(activeId)) {
      button.removeAttribute('aria-current');
    } else if (!button.hasAttribute('aria-current')) {
      button.setAttribute('aria-current', 'page');
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
}

function renderConnectedServerTabs(projects) {
  const bar = els.connectedServerTabs;
  els.serverTabStrip.classList.toggle('hidden', !projects.length);
  // Keep the picker outside the scrolling tabs and available before the first connection.
  if (projects.length && !els.serverTabStrip.contains(els.hostPickerButton)) {
    els.serverTabStrip.append(els.hostPickerButton);
  } else if (!projects.length && els.serverTabStrip.contains(els.hostPickerButton)) {
    els.serversButton.after(els.hostPickerButton);
  }
  syncHostPickerAccess();
  // Reuse the buttons so a refresh or host search keeps connection order, focus and scroll.
  const existing = new Map(Array.from(bar.children, (tab) => [tab.dataset.serverId, tab]));
  for (const project of projects) {
    const id = String(project.id);
    const name = project.name || 'Untitled host';
    const services = connectedServicesForProject(project).join(' + ');
    let tab = existing.get(id);
    if (!tab) {
      tab = document.createElement('div');
      tab.className = 'server-tab';
      tab.dataset.serverId = id;
      tab.innerHTML = `
        <button class="server-tab-select" type="button" aria-controls="projectView">
          <span class="server-tab-name"></span><small></small>
        </button>
        <button class="server-tab-close" type="button">${icon('x')}</button>
      `;
      bar.appendChild(tab);
    }
    existing.delete(id);
    const select = tab.querySelector('.server-tab-select');
    const close = tab.querySelector('.server-tab-close');
    if (tab.dataset.serverType !== project.serverType) {
      tab.dataset.serverType = project.serverType;
      select.querySelector('.project-os-icon')?.remove();
      select.insertAdjacentHTML('afterbegin', serverTypeIcon(project.serverType));
    }
    select.querySelector('.server-tab-name').textContent = name;
    const badge = select.querySelector('small');
    const terminals = getTerminalTabs(project.id);
    const liveCount = terminals?.filter(tab => tab.connected || tab.mcpSessionId).length;
    const idleAgent = !services && terminals?.some(tab => tab.readOnly);
    badge.textContent = liveCount || (idleAgent ? '0' : services);
    badge.hidden = !badge.textContent;
    select.title = [name, serverHost(project), idleAgent ? 'MCP idle' : services].filter(Boolean).join(' · ');
    close.title = serverHasSessions(project) ? `Disconnect ${name}` : `Close ${name}`;
    close.setAttribute('aria-label', close.title);
  }
  for (const tab of existing.values()) {
    state.openServerIds.delete(tab.dataset.serverId);
    tab.remove();
  }
  syncActiveServerTab();
}

async function closeConnectedServerTab(tab) {
  const project = state.projects.find((item) => String(item.id) === tab.dataset.serverId);
  if (!project) return;
  const projectId = project.id;
  if (serverHasSessions(project)) {
    const confirmed = isRdpProject(project)
      ? await confirmDesktopDisconnect(project, state.rdpProtocol || windowsConnectionProtocol(project))
      : await confirmDangerousAction(
          `Disconnect ${project.name || 'this host'}?`,
          'All terminals, file transfers and monitoring for this host will stop.',
          'Disconnect',
          { disconnect: [...connectedServicesForProject(project), serverHost(project)].filter(Boolean).join(' · ') }
        );
    if (!confirmed || !tab.isConnected) return;
  }
  const neighbor = tab.nextElementSibling || tab.previousElementSibling;
  await withButtonLoading(`server:disconnect:${projectId}`, tab.querySelector('.server-tab-close'), async () => {
    if (state.sshEditor.dirty && getTerminalSessionById(state.sshEditor.sessionId)?.projectId === projectId) {
      await saveSshEditorFile();
      if (state.sshEditor.dirty) throw new Error('Save the current file before disconnecting.');
    }
    await stopServerMonitoring(projectId);
    delete state.serverMonitoring.entries[projectId];
    await disconnectProjectConnections(projectId, { bestEffort: false });
    state.openServerIds.delete(projectId);
    renderProjects();
    if (state.currentView === 'server-monitoring') renderServerMonitoring();
    if (state.activeProject?.id !== projectId) return;
    const next = neighbor?.isConnected ? neighbor : els.connectedServerTabs.firstElementChild;
    if (state.currentView === 'project' && next) return openConnectedServer(next.dataset.serverId);
    state.activeProject = null;
    if (state.currentView === 'project') showView('servers');
  });
}

async function openConnectedServer(id, { preferShell = false } = {}) {
  const project = state.projects.find((item) => String(item.id) === id);
  if (!project || (!state.openServerIds.has(project.id) && !serverPrimaryConnectionActive(project))) return;
  const terminalSession = getTerminalSession(project.id);
  if (state.currentView === 'project' && state.activeProject?.id === project.id) {
    if (state.activeProjectTab === 'ssh' && terminalSession?.connected) return restoreTerminalInteraction();
    if (state.activeProjectTab === 'ftp' && state.ftpConnected && !(preferShell && getConnectedTerminalSession(project.id))) return;
  }
  const liveShell = getConnectedTerminalSession(project.id);
  if (preferShell && liveShell && getFtpSession(project.id)) getFtpSession(project.id).tabSelected = false;
  const runningTab = liveShell || getTerminalTabs(project.id)?.find(tab => tab.mcpSessionId);
  if (runningTab && !terminalSession?.connected && !terminalSession?.mcpSessionId) {
    state.activeTerminalTabIds[project.id] = runningTab.tabId;
  }
  await openProject(project.id);
}

function matchesHostQuery(project, query) {
  if (!query) return true;
  const connection = isRdpProject(project) ? windowsConnection(project) : project.ssh?.host ? project.ssh : project.ftp;
  return [
    project.name, serverGroupName(project), serverTypeLabel(project.serverType), serverHost(project),
    connection?.username, ...(connection?.users || []).map((user) => user.username)
  ].filter(Boolean).join(' ').toLowerCase().includes(query);
}

function syncHostPickerAccess() {
  const allowed = activeWorkspaceCanModule('hosts');
  els.hostPickerButton.classList.toggle('hidden', !allowed);
  if (!els.hostPicker.matches(':popover-open')) return;
  if (allowed) renderHostPicker();
  else els.hostPicker.hidePopover();
}

function hostConnectionUnavailable(project, connected) {
  const allowed = isRdpProject(project) ? activeWorkspaceCanUseServer('server.desktop', project.id)
    : (project.ssh?.host && activeWorkspaceCanUseServer('server.terminal.open', project.id))
      || activeWorkspaceCanUseServer('server.files.read', project.id);
  if (!allowed) return 'Requires remote session permission for this host.';
  if (connected) return '';
  if (!serverHost(project)) return 'No host configured';
  if (isRdpProject(project)) return state.rdpStatus === 'connecting' ? 'Connecting to a desktop…' : '';
  if (getFtpSession(project.id)?.connectingId) return `Connecting to ${fileProtocolLabel(project)}…`;
  return getTerminalTabs(project.id)?.some((session) => session.sessionId) ? 'Connecting…' : '';
}

function renderHostPicker() {
  const query = els.hostPickerSearch.value.trim().toLowerCase();
  const results = els.hostPickerResults;
  const focusedId = document.activeElement?.dataset.hostId;
  const matches = state.projects.filter((project) =>
    activeWorkspaceCanUseServer('server.view', project.id) && (query ? matchesHostQuery(project, query) : project.pinned)
  );
  // Enter uses the first result. Prefer an exact address or name over a partial match.
  const exact = (project) => Boolean(query) && (project.name?.toLowerCase() === query || serverHost(project).toLowerCase() === query);
  matches.sort((a, b) => Number(exact(b)) - Number(exact(a)) || (a.name || '').localeCompare(b.name || ''));
  els.hostPickerNew.classList.toggle('hidden', !activeWorkspaceCanCreateServer() || Boolean(query && matches.length));
  els.hostPickerStatus.classList.toggle('hidden', Boolean(matches.length));
  els.hostPickerStatus.textContent = query ? 'No matching hosts' : 'No favorites yet';
  results.innerHTML = (!query && matches.length ? '<h3>Favorites</h3>' : '') + matches.map((project) => {
    const name = project.name || 'Untitled host';
    const host = serverHost(project);
    const connected = serverPrimaryConnectionActive(project);
    const reason = hostConnectionUnavailable(project, connected);
    const action = connected ? 'Resume' : 'Connect';
    return `
      <button type="button" data-host-id="${escapeHtml(project.id)}" ${reason ? 'disabled' : ''}
        aria-label="${action} ${escapeHtml(name)}" title="${escapeHtml(reason || name + ' · ' + host)}">
        ${serverTypeIcon(project.serverType)}
        <span class="host-picker-identity">${escapeHtml(name)}${query ? `<small>${escapeHtml(host || 'No host')}</small>` : ''}</span>
        ${query ? `<span class="host-picker-action">${action}</span>` : ''}
      </button>`;
  }).join('');
  if (focusedId) {
    const previous = results.querySelector(`[data-host-id="${CSS.escape(focusedId)}"]:enabled`);
    (previous || els.hostPickerSearch).focus({ preventScroll: true });
  }
}

async function connectPickedHost(id) {
  const project = state.projects.find((item) => String(item.id) === id);
  if (!project || !activeWorkspaceCanModule('hosts') || !activeWorkspaceCanUseServer('server.view', id)) return;
  const connected = serverPrimaryConnectionActive(project);
  const reason = hostConnectionUnavailable(project, connected);
  if (reason) return showToast(reason);
  if (connected) return openConnectedServer(id);
  // Only one Windows desktop can be active. Let the user keep it if they cancel.
  if (isRdpProject(project) && state.rdpSessionId) {
    await disconnectRdp();
    if (state.rdpSessionId || !state.projects.includes(project)) return;
  }
  await openProject(project.id);
  if (state.currentView !== 'project' || state.activeProject?.id !== project.id) return;
  if (isRdpProject()) return connectRdp();
  setProjectTab('ssh');
}

function sortServerProjects(projects) {
  const order = hostSortOrder();
  if (order === 'custom') {
    const positions = new Map(state.hostOrder.projects.map((id, index) => [id, index]));
    const position = (host) => positions.get(String(host.id)) ?? Infinity;
    return [...projects].sort((a, b) => position(a) - position(b));
  }
  const direction = order === 'desc' ? -1 : 1;
  return [...projects].sort((a, b) => direction * (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }));
}

const activityIcons = {
  'Connected': 'check',
  'Disconnected': 'disconnect',
  'Connection failed': 'alert',
  'Upload completed': 'export',
  'Download completed': 'import',
  'Upload failed': 'alert',
  'Download failed': 'alert'
};

function recordActivity(projectId, protocol, action) {
  // Keep session history in memory. Never store paths, credentials or raw error messages.
  state.recentActivity.unshift({ projectId, protocol, action, timestamp: Date.now() });
  if (action === 'Connected') hostLibrary.lastUsed.set(projectId, Date.now());
  if (state.recentActivity.length > 50) state.recentActivity.length = 50;
  // Session changes belong in history. Only confirmed MCP access gets a success alert.
  if (action === 'Connected' || action === 'Disconnected') return;
  notificationProfile.record({
    category: action === 'Connection failed' ? 'connections' : 'transfers', projectId, protocol, action: 'host',
    title: action, icon: activityIcons[action]
  });
  renderTopNotificationsMenu();
}

// Track the first open and last close for each protocol, including background and bulk disconnects.
function syncConnectionActivity(activeProtocols) {
  for (const { id } of state.projects) {
    const previous = state.activeProtocols.get(id) || [];
    const current = activeProtocols.get(id) || [];
    for (const service of previous) {
      if (!current.includes(service)) recordActivity(id, service, 'Disconnected');
    }
    for (const service of current) {
      if (!previous.includes(service)) recordActivity(id, service, 'Connected');
    }
  }
  state.activeProtocols = activeProtocols;
}

function renderRecentActivity() {
  const names = new Map(state.projects.map((project) => [project.id, project.name || 'Untitled host']));
  const events = state.recentActivity.filter((event) => names.has(event.projectId));
  if (!events.length) {
    els.dashboardRecentActivity.innerHTML = `
      <li class="session-empty">${icon('activity')}<strong>No activity yet</strong>
        <span>Connections and file transfers will appear here.</span>
      </li>`;
    return;
  }
  const today = new Date().toDateString();
  const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });
  const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });
  els.dashboardRecentActivity.innerHTML = events.map(({ projectId, protocol, action, timestamp }) => {
    const date = new Date(timestamp);
    const formatted = (date.toDateString() === today ? time : dateTime).format(date);
    const iconName = activityIcons[action];
    return `
      <li class="session-event">
        <span class="session-event-icon is-${iconName}">${icon(iconName)}</span>
        <div class="session-event-details">
          <strong title="${escapeHtml(names.get(projectId))}">${escapeHtml(names.get(projectId))}</strong>
          <span>${escapeHtml(action)}</span>
        </div>
        <span class="session-event-protocol">${escapeHtml(protocol)}</span>
        <time datetime="${date.toISOString()}" title="${escapeHtml(date.toLocaleString())}">${escapeHtml(formatted)}</time>
      </li>`;
  }).join('');
}

function renderDashboardStats(stats = dashboardStats()) {
  if (!els.dashboardStatsGrid) return;
  els.dashboardStatsGrid.innerHTML = '';
  const statCards = [
    ['Hosts', stats.total, 'Hosts in this workspace', 'server', 'cyan'],
    ['Connected', stats.connected, 'At least one active session', 'activity', 'green'],
    ['Disconnected', stats.total - stats.connected, 'No active sessions', 'disconnect', 'neutral']
  ];
  els.dashboardProtocols.innerHTML = Object.entries(stats.counts).map(([protocol, count]) => `
    <div class="session-protocol" data-protocol="${protocol}">
      <span>${protocol}</span><strong>${count}</strong>
      <div class="protocol-track" aria-hidden="true"><i style="width:${stats.connected ? count / stats.connected * 100 : 0}%"></i></div>
    </div>
  `).join('');
  for (const [label, value, note, iconName, tone] of statCards) {
    const statCard = document.createElement('article');
    statCard.className = `dashboard-stat-card ${tone}`;
    statCard.innerHTML = `
      <div class="dashboard-stat-heading">
        <span class="dashboard-stat-icon ${tone}">${icon(iconName)}</span>
        <span class="dashboard-stat-label">${escapeHtml(label)}</span>
      </div>
      <strong class="dashboard-stat-value">${escapeHtml(value)}</strong>
      <span class="dashboard-stat-note">${escapeHtml(note)}</span>
    `;
    els.dashboardStatsGrid.appendChild(statCard);
  }
}

function renderProjects() {
  syncHostTransferAccess();
  const stats = dashboardStats();
  syncConnectionActivity(stats.activeProtocols);
  if (notificationProfile.activity.length) renderTopNotificationsMenu();
  renderDashboardStats(stats);
  if (state.currentView === 'dashboard' || !state.projects.length) renderRecentActivity();
  // Opening a host and establishing a session are independent actions.
  renderConnectedServerTabs(state.projects.filter(project =>
    state.openServerIds.has(project.id) || stats.activeProtocols.has(project.id)));
  if (state.activeProject && els.projectView.classList.contains('terminal-needs-connect')) {
    document.getElementById('connectionHostName').textContent = state.activeProject.name || 'Untitled host';
    document.getElementById('connectionHostAddress').textContent = serverHost(state.activeProject);
  }
  renderProjectGroupOptions();
  if (!document.getElementById('fileHostPicker').hidden) renderFileHosts();
  renderHostLibrary();
}

function reorderHostGroup(sourceName, targetName, placeAfter) {
  const groups = groupProjects().map((group) => group.name);
  const sourceIndex = groups.findIndex((name) => name.toLocaleLowerCase() === sourceName.toLocaleLowerCase());
  if (sourceIndex < 0) return;
  const [source] = groups.splice(sourceIndex, 1);
  const targetIndex = groups.findIndex((name) => name.toLocaleLowerCase() === targetName.toLocaleLowerCase());
  if (targetIndex < 0) return;
  groups.splice(targetIndex + (placeAfter ? 1 : 0), 0, source);
  state.hostOrder.groups = groups;
  persistHostOrder();
}

function reorderHostProject(sourceId, targetId, projectIds, placeAfter) {
  const sourceIndex = projectIds.indexOf(String(sourceId));
  if (sourceIndex < 0) return;
  const [source] = projectIds.splice(sourceIndex, 1);
  const targetIndex = projectIds.indexOf(String(targetId));
  if (targetIndex < 0) return;
  projectIds.splice(targetIndex + (placeAfter ? 1 : 0), 0, source);

  reconcileHostOrder();
  state.hostOrder.custom = true;
  hostLibrary.sort = null;
  // Only replace slots in the visible row of favorites or the regular grid.
  const visibleIds = new Set(projectIds);
  let nextProjectIndex = 0;
  state.hostOrder.projects = state.hostOrder.projects.map((projectId) => (
    visibleIds.has(String(projectId)) ? projectIds[nextProjectIndex++] : projectId
  ));
  persistHostOrder();
}

function projectRouteSummary(project = {}) {
  const proxy = normalizeProjectProxy(project.proxy || {});
  if (proxy.mode === 'windows-vpn') return proxy.windowsVpnProfile ? `Windows VPN: ${proxy.windowsVpnProfile}` : 'Windows VPN';
  if (proxy.mode === 'socks5') return proxy.host ? `SOCKS5 via ${proxy.host}:${proxy.port || ''}`.replace(/:$/, '') : 'SOCKS5 proxy';
  if (proxy.mode === 'http-connect') return proxy.host ? `HTTP CONNECT via ${proxy.host}:${proxy.port || ''}`.replace(/:$/, '') : 'HTTP CONNECT proxy';
  return 'Direct';
}

function renderDetailsSummary(project, terminalSession = null) {
  const route = projectRouteSummary(project);
  if (isVncServerType(project.serverType)) {
    const protocol = windowsConnectionProtocol(project).toUpperCase();
    const connection = windowsConnection(project);
    const windowsUser = connection.username || '-';
    const port = connection.port || (protocol === 'RDP' ? 3389 : 5900);
    const rows = [
      ['Host', `${serverGroupName(project)} - Windows`],
      [`${protocol} Host`, `${windowsUser}@${connection.host || '-'}:${port}`],
      ['Route', route]
    ];
    els.detailsSummary.innerHTML = rows
      .map(
        ([label, value]) =>
          `<div><dt>${escapeHtml(label)}</dt><dd title="${escapeHtml(value)}">${escapeHtml(value)}</dd></div>`
      )
      .join('');
    return;
  }
  const connectionHost = project.ssh?.host || project.ftp?.host || '';
  const connectionUser = terminalSession?.sshUsername || project.ssh?.username || project.ftp?.username || '';
  const connectionPort = project.ssh?.host ? project.ssh?.port || 22 : project.ftp?.port || 22;
  const rows = [
    ['Host', `${serverGroupName(project)} - ${project.serverType || '-'}`],
    ['Host', `${connectionUser || '-'}@${connectionHost || '-'}:${connectionPort}`],
    ['Route', route]
  ];

  els.detailsSummary.innerHTML = rows
    .map(
      ([label, value]) =>
        `<div><dt>${escapeHtml(label)}</dt><dd title="${escapeHtml(value)}">${escapeHtml(value)}</dd></div>`
    )
    .join('');
}

function syncActiveFtpSession() {
  const ftpSession = getFtpSession(state.activeProject?.id, Boolean(state.activeProject));
  if (!ftpSession) return;
  ftpSession.sessionId = state.ftpSessionId;
  ftpSession.connected = Boolean(state.ftpConnected);
  ftpSession.localCurrentPath = state.ftpLocalCurrentPath || '';
  ftpSession.localParentPath = state.ftpLocalParentPath || '';
  ftpSession.localLoaded = Boolean(state.ftpLocalLoaded);
  ftpSession.localEntries = Array.isArray(state.ftpLocalEntries) ? [...state.ftpLocalEntries] : [];
  ftpSession.localSelectedPath = state.ftpLocalSelectedPath || '';
  ftpSession.localBackStack = [...state.ftpLocalBackStack];
  ftpSession.localForwardStack = [...state.ftpLocalForwardStack];
  ftpSession.localFilter = state.ftpLocalFilter || '';
  ftpSession.currentPath = state.ftpCurrentPath || '/';
  ftpSession.parentPath = state.ftpParentPath || '/';
  ftpSession.entries = Array.isArray(state.ftpEntries) ? [...state.ftpEntries] : [];
  ftpSession.selectedPath = state.ftpSelectedPath || '';
  ftpSession.backStack = [...state.ftpBackStack];
  ftpSession.forwardStack = [...state.ftpForwardStack];
  ftpSession.remoteFilter = state.ftpRemoteFilter || '';
}

function applyFtpSessionToState(projectId) {
  const ftpSession = getFtpSession(projectId);
  state.ftpSessionId = ftpSession?.sessionId || null;
  state.ftpConnected = Boolean(ftpSession?.connected);
  state.ftpLocalCurrentPath = ftpSession?.localCurrentPath || '';
  state.ftpLocalParentPath = ftpSession?.localParentPath || '';
  state.ftpLocalLoaded = Boolean(ftpSession?.localLoaded);
  state.ftpLocalEntries = Array.isArray(ftpSession?.localEntries) ? [...ftpSession.localEntries] : [];
  state.ftpLocalSelectedPath = ftpSession?.localSelectedPath || '';
  state.ftpLocalBackStack = Array.isArray(ftpSession?.localBackStack) ? [...ftpSession.localBackStack] : [];
  state.ftpLocalForwardStack = Array.isArray(ftpSession?.localForwardStack) ? [...ftpSession.localForwardStack] : [];
  state.ftpLocalFilter = ftpSession?.localFilter || '';
  state.ftpCurrentPath = ftpSession?.currentPath || '/';
  state.ftpParentPath = ftpSession?.parentPath || '/';
  state.ftpEntries = Array.isArray(ftpSession?.entries) ? [...ftpSession.entries] : [];
  state.ftpSelectedPath = ftpSession?.selectedPath || '';
  state.ftpBackStack = Array.isArray(ftpSession?.backStack) ? [...ftpSession.backStack] : [];
  state.ftpForwardStack = Array.isArray(ftpSession?.forwardStack) ? [...ftpSession.forwardStack] : [];
  state.ftpRemoteFilter = ftpSession?.remoteFilter || '';
}

function updateFtpStatus(message, connected = state.ftpConnected) {
  state.ftpConnected = Boolean(connected);
  syncActiveFtpSession();
  syncConnectionProgress();
  els.ftpStatus.textContent = getFtpSession()?.connectingId ? 'Connecting…' : message;
  els.ftpWorkspace.classList.toggle('terminal-connected', state.ftpConnected);
  els.connectFtpButton.disabled = state.ftpConnected || Boolean(getFtpSession()?.connectingId)
    || !activeWorkspaceCanUseServer('server.files.read', state.activeProject?.id);
  els.disconnectFtpButton.disabled = !state.ftpSessionId;
  els.ftpPathInput.disabled = !state.ftpConnected;
  updateFilePath(els.ftpPathInput, state.ftpCurrentPath || '/');
  els.ftpBackButton.disabled = !state.ftpConnected || !state.ftpBackStack.length;
  els.ftpForwardButton.disabled = !state.ftpConnected || !state.ftpForwardStack.length;
  els.ftpRemoteFilter.disabled = !state.ftpConnected;
  if (!state.ftpConnected) resetFtpDropState();
  renderFtpActionState();
  renderProjects();
}

function updateLocalFtpStatus(message = 'Local files') {
  els.ftpLocalStatus.textContent = message;
  els.ftpLocalPathInput.disabled = !state.activeProject && state.currentView !== 'sftp';
  const privateFolder = state.setup.mode === 'local' && !collaboration.isDeviceOwner();
  els.ftpLocalPathPickerButton.disabled = els.ftpLocalPathInput.disabled || privateFolder;
  if (privateFolder) els.ftpLocalStatus.textContent = 'Workspace transfer folder';
  updateFilePath(els.ftpLocalPathInput, state.ftpLocalCurrentPath || '');
  els.ftpLocalBackButton.disabled = !state.ftpLocalBackStack.length;
  els.ftpLocalForwardButton.disabled = !state.ftpLocalForwardStack.length;
  renderFtpActionState();
}

function selectedFtpLocalEntry() {
  return state.ftpLocalEntries.find((entry) => entry.path === state.ftpLocalSelectedPath) || null;
}

function selectedFtpEntry() {
  return state.ftpEntries.find((entry) => entry.path === state.ftpSelectedPath) || null;
}

function renderFtpActionState() {
  syncFileActions();
  hideFtpContextMenu();
}

function renderFtpRow(entry, pane, selected, onSelect, onOpen, onContextMenu) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = `ftp-row ${selected ? 'selected' : ''}`;
  row.draggable = true;
  row.dataset.entryPath = entry.path;
  row.dataset.entryType = entry.type;
  row.dataset.entryName = entry.name;
  row.innerHTML = `
    <span class="ftp-name">${fileGlyph(entry)}<strong>${escapeHtml(entry.name)}</strong></span>
    <span>${escapeHtml(fileKind(entry))}</span>
    <span>${entry.type === 'directory' ? '—' : escapeHtml(formatBytes(entry.size))}</span>
    <span title="${escapeHtml(formatFtpDate(entry.modifiedAt))}">${fileDate(entry.modifiedAt)}</span>
  `;
  row.addEventListener('click', onSelect);
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    onSelect();
    if (onContextMenu) onContextMenu(event);
  });
  row.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    row.dispatchEvent(new MouseEvent('dblclick'));
  });
  row.addEventListener('dblclick', () => {
    if (entry.type === 'directory') onOpen();
    else (pane === 'local' ? openLocalFtpEntry(entry) : openRemoteFtpEntry(entry)).catch(error => showAlert(error.message));
  });
  row.addEventListener('dragstart', (event) => {
    if (!event.dataTransfer) return;
    event.dataTransfer.effectAllowed = 'copy';
    if (pane === 'local') {
      event.dataTransfer.setData(FTP_LOCAL_DRAG_TYPE, JSON.stringify({ paths: [entry.path] }));
    } else {
      event.dataTransfer.setData(FTP_REMOTE_DRAG_TYPE, JSON.stringify({ entry }));
    }
    event.dataTransfer.setData('text/plain', entry.name);
    requestAnimationFrame(() => row.classList.add('is-dragging'));
  });
  row.addEventListener('dragend', () => {
    row.classList.remove('is-dragging');
    resetFtpDropState();
  });
  return row;
}

function renderLocalFtpBrowser() {
  els.ftpLocalFilter.value = state.ftpLocalFilter;
  els.ftpLocalFileList.innerHTML = '';

  if (!state.ftpLocalLoaded) {
    const empty = document.createElement('div');
    empty.className = 'ftp-empty';
    empty.textContent = 'Loading local files...';
    empty.addEventListener('contextmenu', (event) => showFtpContextMenu(event, 'local'));
    els.ftpLocalFileList.appendChild(empty);
    return;
  }

  const entries = sortedFileEntries(state.ftpLocalEntries, state.ftpLocalFilter, 'Local');
  if (!entries.some((entry) => entry.path === state.ftpLocalSelectedPath)) state.ftpLocalSelectedPath = '';
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'ftp-empty';
    empty.textContent = state.ftpLocalFilter ? 'No local matches.' : 'This local folder is empty.';
    empty.addEventListener('contextmenu', (event) => showFtpContextMenu(event, 'local'));
    els.ftpLocalFileList.appendChild(empty);
    return;
  }

  for (const entry of entries) {
    els.ftpLocalFileList.appendChild(
      renderFtpRow(
        entry,
        'local',
        entry.path === state.ftpLocalSelectedPath,
        () => {
          state.ftpLocalSelectedPath = entry.path;
          syncActiveFtpSession();
          for (const item of els.ftpLocalFileList.children) item.classList.toggle('selected', item.dataset.entryPath === entry.path);
          syncFileActions();
        },
        () => openLocalFtpPath(entry.path, { pushHistory: true }).catch((error) => showAlert(error.message || 'Could not open local folder.')),
        (event) => showFtpContextMenu(event, 'local', entry)
      )
    );
  }
}

function renderRemoteFtpBrowser() {
  els.ftpRemoteFilter.value = state.ftpRemoteFilter;
  els.ftpFileList.innerHTML = '';

  if (!state.ftpConnected) {
    const empty = document.createElement('div');
    empty.className = 'ftp-empty';
    empty.textContent = 'Connect to browse this host.';
    empty.addEventListener('contextmenu', (event) => showFtpContextMenu(event, 'remote'));
    els.ftpFileList.appendChild(empty);
    return;
  }

  const entries = sortedFileEntries(state.ftpEntries, state.ftpRemoteFilter, 'Remote');
  if (!entries.some((entry) => entry.path === state.ftpSelectedPath)) state.ftpSelectedPath = '';
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'ftp-empty';
    empty.textContent = state.ftpRemoteFilter ? 'No matching files.' : 'This remote folder is empty. Drop files or folders here to upload.';
    empty.addEventListener('contextmenu', (event) => showFtpContextMenu(event, 'remote'));
    els.ftpFileList.appendChild(empty);
    return;
  }

  for (const entry of entries) {
    els.ftpFileList.appendChild(
      renderFtpRow(
        entry,
        'remote',
        entry.path === state.ftpSelectedPath,
        () => {
          state.ftpSelectedPath = entry.path;
          syncActiveFtpSession();
          for (const item of els.ftpFileList.children) item.classList.toggle('selected', item.dataset.entryPath === entry.path);
          syncFileActions();
        },
        () => openFtpPath(entry.path, { pushHistory: true }).catch((error) => showAlert(error.message || 'Could not open remote folder.')),
        (event) => showFtpContextMenu(event, 'remote', entry)
      )
    );
  }
}

function renderFtpBrowser() {
  renderLocalFtpBrowser();
  renderRemoteFtpBrowser();
  updateLocalFtpStatus(fileNameFromPath(state.ftpLocalCurrentPath) || 'Local files');
  updateFtpStatus(state.ftpConnected ? 'Connected' : 'Not connected', state.ftpConnected);
  syncActiveFtpSession();
}

async function persistActiveProjectLocalSettings(localPath = state.ftpLocalCurrentPath) {
  if (!state.activeProject?.id) return;
  await window.deployerx.setProjectLocalSettings(state.activeProject.id, {
    ftpLocalPath: localPath || ''
  });
}

async function ensureActiveProjectLocalFtpReady(projectId = state.activeProject?.id) {
  if (state.setup.mode === 'local' && !activeWorkspaceCanUseServer('server.files.read', projectId)) return;
  const activeProjectId = String(projectId || '').trim();
  if (!activeProjectId) return;

  const ftpSession = getFtpSession(activeProjectId, true);
  if (ftpSession?.localLoaded && ftpSession.localCurrentPath) return;

  const request = ++fileWorkspace.localRequest;
  let targetPath = ftpSession?.localCurrentPath || '';
  if (!targetPath) {
    const localSettings = await window.deployerx.getProjectLocalSettings(activeProjectId);
    if (fileWorkspace.localRequest !== request || ftpSession !== getFtpSession()) return;
    targetPath = String(localSettings?.ftpLocalPath || '').trim();
    if (state.activeProject?.id === activeProjectId && targetPath) {
      state.ftpLocalCurrentPath = targetPath;
      state.ftpLocalLoaded = false;
      renderFtpBrowser();
    }
  }

  if (state.activeProject?.id !== activeProjectId) return;

  try {
    await refreshLocalFtpList(targetPath || undefined, { persist: false, projectId: activeProjectId });
  } catch (error) {
    const current = () => fileWorkspace.localRequest === request + 1 && ftpSession === getFtpSession();
    if (!current()) return;
    if (!targetPath) throw error;
    await window.deployerx.setProjectLocalSettings(activeProjectId, { ftpLocalPath: '' });
    if (!current()) return;
    await refreshLocalFtpList('', { persist: false, projectId: activeProjectId });
    showAlert('Your saved local folder was not found, so the file browser opened your home folder.');
  }
}

async function refreshLocalFtpList(pathOverride = state.ftpLocalCurrentPath, options = {}) {
  const targetProjectId = String(options.projectId || state.activeProject?.id || '').trim();
  const requestId = ++fileWorkspace.localRequest;
  const previousPath = state.ftpLocalCurrentPath;
  const result = await withFileActivity('Loading local files...', () => window.deployerx.localList({ path: pathOverride || undefined }));
  if (requestId !== fileWorkspace.localRequest || String(state.activeProject?.id || '') !== targetProjectId) return;
  state.ftpLocalCurrentPath = result.path || pathOverride || '';
  state.ftpLocalParentPath = result.parentPath || '';
  state.ftpLocalLoaded = true;
  state.ftpLocalEntries = Array.isArray(result.items) ? result.items : [];
  state.ftpLocalSelectedPath = '';
  if (options.pushHistory && previousPath && previousPath !== state.ftpLocalCurrentPath) {
    state.ftpLocalBackStack.push(previousPath);
    state.ftpLocalForwardStack = [];
  }
  updateLocalFtpStatus(fileNameFromPath(state.ftpLocalCurrentPath) || 'Local files');
  renderFtpBrowser();
  if (options.persist !== false && state.ftpLocalCurrentPath) {
    persistActiveProjectLocalSettings(state.ftpLocalCurrentPath).catch(() => {});
  }
}

function renderFtpSession(session) {
  if (session !== getFtpSession()) {
    renderProjects();
    return;
  }
  applyFtpSessionToState(session.projectId);
  renderFtpBrowser();
}

async function refreshFtpList(pathOverride = state.ftpCurrentPath, options = {}, session = getFtpSession()) {
  if (!session?.sessionId) return;
  const { sessionId, currentPath: previousPath } = session;
  const requestId = session.listRequest = (session.listRequest || 0) + 1;
  if (session === getFtpSession()) updateFtpStatus('Loading...', true);
  try {
    const result = await withFileActivity('Loading remote files…', () =>
      window.deployerx.ftpList({ sessionId, path: pathOverride || '/' })
    );
    if (!hasFtpSession(session) || session.sessionId !== sessionId || requestId !== session.listRequest) return;
    session.currentPath = result.path || pathOverride || '/';
    session.parentPath = result.parentPath || parentFtpPath(session.currentPath);
    session.entries = Array.isArray(result.items) ? result.items : [];
    session.selectedPath = '';
    if (options.pushHistory && previousPath && previousPath !== session.currentPath) {
      session.backStack.push(previousPath);
      session.forwardStack = [];
    }
    if (session === getFtpSession()) renderFtpSession(session);
  } catch (error) {
    if (!hasFtpSession(session) || session.sessionId !== sessionId || requestId !== session.listRequest) return;
    if (session === getFtpSession()) updateFtpStatus('Connected', true);
    throw error;
  }
}

async function connectFtp() {
  const project = state.activeProject;
  if (!project || state.ftpSessionId || getFtpSession()?.connectingId) return;
  if (!activeWorkspaceCanUseServer('server.files.read', project.id)) {
    showAlert('You do not have permission to open a remote session for this host.');
    return;
  }
  const session = getFtpSession(project.id, true);
  const terminal = getTerminalSession();
  if (!session.protocol) {
    session.protocol = fileProtocolLabel(project);
    session.terminalTabId = terminal?.tabId || '';
  }
  const protocol = session.protocol.toLowerCase();
  const useSsh = protocol === 'sftp' && project.ssh?.host;
  const preferredId = session.sshUserId || (terminal?.connected && session.terminalTabId === terminal.tabId ? terminal.sshUserId : '');
  const sshUser = useSsh && await promptForTerminalUser(project, { sshUserId: preferredId }, { protocol: 'SFTP' });
  if (useSsh && !sshUser) return;
  const selectedUser = useSsh ? null : await promptForFtpUser(project);
  if (session !== getFtpSession() || session.connectingId || session.sessionId ||
      (!useSsh && project.ftp?.users?.length > 1 && !selectedUser)) return;
  if (sshUser) {
    session.sshUserId = sshUser.id;
    session.sshUsername = sshUser.username;
    renderTerminalTabs(project.id);
  }
  const connectionProject = sshUser ? terminalConnectionProject(project, sshUser) : selectedUser ? {
    ...project,
    ftp: {
      ...project.ftp,
      username: selectedUser.username,
      authType: selectedUser.authType,
      password: selectedUser.password,
      privateKey: selectedUser.privateKey,
      passphrase: selectedUser.passphrase
    }
  } : project;
  const sessionId = crypto.randomUUID();
  const endpoint = useSsh ? connectionProject.ssh : connectionProject.ftp;
  session.connectingAddress = connectionAddress({
    ...endpoint, host: endpoint.host || project.ssh?.host || '', port: endpoint.port || (protocol === 'ftp' ? 21 : 22)
  });
  session.connectingId = sessionId;
  try {
    updateFtpStatus('Connecting...', false);
    const response = await window.deployerx.ftpConnect({
      sessionId, project: connectionProject, protocol, sshUserId: sshUser?.id, ftpUserId: selectedUser?.id
    });
    if (session.connectingId !== sessionId || !hasFtpSession(session)) {
      if (response?.ok !== false) await window.deployerx.ftpDisconnect(response?.sessionId || sessionId);
      return;
    }
    if (!response) throw new Error('File connection interrupted.');
    if (response.ok === false) {
      const failure = response.error || {};
      throw Object.assign(new Error(failure.message || `Could not connect using ${session.protocol}.`), { code: failure.code || 'FTP_CONNECT_FAILED' });
    }
    session.connectingId = '';
    session.sessionId = response.sessionId || sessionId;
    if (response.protocol) session.protocol = response.protocol.toUpperCase();
    session.connected = true;
    session.currentPath = response.path || '/';
    renderFtpSession(session);
    if (session === getFtpSession() && !session.localLoaded) await ensureActiveProjectLocalFtpReady(project.id);
    if (hasFtpSession(session)) await refreshFtpList(session.currentPath, {}, session);
  } catch (error) {
    if (!hasFtpSession(session) || (!session.connected && session.connectingId !== sessionId)) return;
    if (!session.connected) {
      session.connectingId = '';
      recordActivity(project.id, session.protocol, 'Connection failed');
      if (session === getFtpSession()) updateFtpStatus('Connection failed', false);
      else if (state.currentView === 'dashboard') renderRecentActivity();
    }
    showAlert(error.message || `Could not connect using ${session.protocol}.`);
  }
}

async function disconnectFtp() {
  const session = getFtpSession();
  if (!session?.sessionId || pendingActions.has('ftp:disconnect:' + session.sessionId)) return;
  const { sessionId } = session;
  await withButtonLoading('ftp:disconnect:' + sessionId, null, () => window.deployerx.ftpDisconnect(sessionId));
  if (!hasFtpSession(session) || session.sessionId !== sessionId) return;
  clearRemoteSession(session);
}

function clearRemoteSession(session) {
  Object.assign(session, {
    sessionId: null, connected: false, currentPath: '/', parentPath: '/',
    entries: [], selectedPath: '', backStack: [], forwardStack: []
  });
  renderFtpSession(session);
}

async function openLocalFtpPath(localPath, options = {}) {
  await refreshLocalFtpList(localPath || els.ftpLocalPathInput.value, options);
}

async function chooseLocalFtpPath() {
  if (!state.activeProject && state.currentView !== 'sftp') return;
  const localPath = await window.deployerx.selectLocalFolder(state.ftpLocalCurrentPath || '');
  if (!localPath) return;
  await openLocalFtpPath(localPath, { pushHistory: true });
}

async function openFtpPath(remotePath, options = {}) {
  if (!state.ftpConnected) return;
  await refreshFtpList(remotePath || els.ftpPathInput.value || '/', options);
}

async function goLocalFtpHistory(direction) {
  const fromPath = state.ftpLocalCurrentPath;
  const stackFrom = direction < 0 ? state.ftpLocalBackStack : state.ftpLocalForwardStack;
  const stackTo = direction < 0 ? state.ftpLocalForwardStack : state.ftpLocalBackStack;
  const nextPath = stackFrom.pop();
  if (!nextPath) return;
  if (fromPath) stackTo.push(fromPath);
  try {
    await refreshLocalFtpList(nextPath);
  } catch (error) {
    stackFrom.push(nextPath);
    if (fromPath) stackTo.pop();
    throw error;
  }
}

async function goFtpHistory(direction) {
  if (!state.ftpConnected) return;
  const fromPath = state.ftpCurrentPath;
  const stackFrom = direction < 0 ? state.ftpBackStack : state.ftpForwardStack;
  const stackTo = direction < 0 ? state.ftpForwardStack : state.ftpBackStack;
  const nextPath = stackFrom.pop();
  if (!nextPath) return;
  if (fromPath) stackTo.push(fromPath);
  try {
    await refreshFtpList(nextPath);
  } catch (error) {
    stackFrom.push(nextPath);
    if (fromPath) stackTo.pop();
    throw error;
  }
}

function hideFtpContextMenu() {
  if (!els.ftpContextMenu) return;
  els.terminalTabs.querySelector('[aria-expanded="true"]')?.removeAttribute('aria-expanded');
  moveFocusBeforeHide(els.ftpContextMenu);
  els.ftpContextMenu.classList.add('hidden');
  hostLibrary.menuTrigger?.setAttribute('aria-expanded', 'false');
  hostLibrary.menuTrigger = null;
  els.ftpContextMenu.setAttribute('aria-hidden', 'true');
}

function promptFileName(title, currentName = '') {
  const dialog = document.getElementById('fileNameDialog');
  const input = document.getElementById('fileNameInput');
  actionPrompt.setSymbol(dialog, currentName ? 'edit' : 'folder-plus');
  document.getElementById('fileNameHeading').textContent = title;
  dialog.returnValue = '';
  input.value = currentName;
  input.setCustomValidity('');
  input.oninput = () => input.setCustomValidity('');
  dialog.querySelector('button[value="cancel"]').onclick = () => dialog.close('cancel');
  dialog.querySelector('form').onsubmit = event => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value || value === '.' || value === '..' || /[\\/]/.test(value)) {
      input.setCustomValidity('Enter a single file or folder name.');
      input.reportValidity();
      return;
    }
    dialog.close('save');
  };
  dialog.showModal();
  input.select();
  return new Promise(resolve => dialog.addEventListener('close', () => {
    resolve(dialog.returnValue === 'save' ? input.value.trim() : '');
  }, { once: true }));
}

async function openLocalFtpEntry(entry) {
  if (!entry) return;
  if (entry.type === 'directory') {
    await openLocalFtpPath(entry.path, { pushHistory: true });
    return;
  }
  await window.deployerx.localOpen({ entry });
}

async function openLocalFtpEntryWith(entry) {
  if (!entry || entry.type === 'directory') return;
  await window.deployerx.localOpenWith({ entry });
}

async function renameLocalFtpEntry(entry) {
  if (!entry) return;
  const name = await promptFileName('Rename local item', entry.name);
  if (!name || name === entry.name) return;
  await window.deployerx.localRename({ entry, name });
  await refreshLocalFtpList();
  showToast('Local item renamed');
}

async function openRemoteFtpEntry(entry) {
  if (!entry || !state.ftpSessionId) return;
  if (entry.type === 'directory') {
    await openFtpPath(entry.path, { pushHistory: true });
    return;
  }
  await window.deployerx.ftpOpen({ sessionId: state.ftpSessionId, entry });
}

async function openRemoteFtpEntryWith(entry) {
  if (!entry || entry.type === 'directory' || !state.ftpSessionId) return;
  await window.deployerx.ftpOpenWith({ sessionId: state.ftpSessionId, entry });
}

async function renameRemoteFtpEntry(entry) {
  if (!entry || !state.ftpSessionId) return;
  const session = getFtpSession();
  const sessionId = state.ftpSessionId;
  const name = await promptFileName(entry.type === 'directory' ? 'Rename remote folder' : 'Rename remote file', entry.name);
  if (!name || name === entry.name || state.ftpSessionId !== sessionId) return;
  await window.deployerx.ftpRename({ sessionId, entry, name });
  if (hasFtpSession(session) && session.sessionId === sessionId) await refreshFtpList(session.currentPath, {}, session);
  showToast('Remote item renamed');
}

async function createFtpFolderFromMenu(pane) {
  const sessionId = state.ftpSessionId;
  const currentPath = () => pane === 'local' ? state.ftpLocalCurrentPath : state.ftpCurrentPath;
  const path = currentPath();
  const name = await promptFileName('New folder name');
  if (!name || sessionId !== state.ftpSessionId || path !== currentPath()) return;
  if (pane === 'local') await makeLocalFtpFolder(name);
  else await makeFtpFolder(name);
}

function getFtpContextItems(pane, entry) {
  const isLocal = pane === 'local';
  const hasEntry = Boolean(entry);
  const canUseLocalDirectory = Boolean(state.ftpLocalCurrentPath);
  const canUseRemoteDirectory = Boolean(state.ftpConnected && state.ftpSessionId);
  const canWrite = canUseRemoteDirectory && activeWorkspaceCanUseServer('server.files.write');
  const canLaunch = state.setup.mode !== 'local' || collaboration.isDeviceOwner();

  return [
    {
      label: entry?.type === 'directory' ? 'Open folder' : 'Open',
      disabled: !hasEntry || (!isLocal && !canUseRemoteDirectory) || (!canLaunch && entry.type !== 'directory'),
      action: () => (isLocal ? openLocalFtpEntry(entry) : openRemoteFtpEntry(entry))
    },
    {
      label: 'Open with…',
      disabled: !hasEntry || !canLaunch || entry.type === 'directory' || (!isLocal && !canUseRemoteDirectory),
      action: () => (isLocal ? openLocalFtpEntryWith(entry) : openRemoteFtpEntryWith(entry))
    },
    {
      label: isLocal ? 'Upload' : 'Download',
      disabled: !hasEntry || (isLocal ? !canWrite : !canUseLocalDirectory),
      action: () => (isLocal ? uploadFtpFile(entry) : downloadFtpFile(entry))
    },
    {
      label: entry ? 'Copy path' : 'Copy folder path',
      disabled: !entry && (isLocal ? !canUseLocalDirectory : !canUseRemoteDirectory),
      action: () => navigator.clipboard.writeText(entry?.path || (isLocal ? state.ftpLocalCurrentPath : state.ftpCurrentPath))
    },
    {
      label: 'Rename',
      disabled: !hasEntry || (!isLocal && !canWrite),
      action: () => (isLocal ? renameLocalFtpEntry(entry) : renameRemoteFtpEntry(entry))
    },
    {
      label: 'Delete',
      disabled: !hasEntry || (!isLocal && (!canUseRemoteDirectory || !activeWorkspaceCanUseServer('server.files.delete'))),
      action: () => (isLocal ? deleteLocalFtpEntry(entry) : deleteFtpEntry(entry))
    },
    {
      label: 'Refresh',
      disabled: isLocal ? !canUseLocalDirectory : !canUseRemoteDirectory,
      action: () => (isLocal ? refreshLocalFtpList() : refreshFtpList())
    },
    {
      label: 'New folder',
      disabled: isLocal ? !canUseLocalDirectory : !canWrite,
      action: () => createFtpFolderFromMenu(pane)
    }
  ];
}

function showFtpContextMenu(event, pane, entry = null) {
  showContextMenuItems(event, getFtpContextItems(pane, entry));
}

function showContextMenuItems(event, items) {
  event.preventDefault();
  event.stopPropagation();
  const menu = els.ftpContextMenu;
  if (!menu) return;
  hideFtpContextMenu();
  menu.innerHTML = '';

  for (const item of items) {
    if (item.separator) menu.appendChild(document.createElement('hr'));
    const button = document.createElement('button');
    button.type = 'button';
    button.role = 'menuitem';
    button.textContent = item.label;
    if (item.dialog) {
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', item.dialog.id);
    }
    if (item.checked !== undefined) {
      button.role = 'menuitemradio';
      button.setAttribute('aria-checked', String(item.checked));
      if (item.checked) button.insertAdjacentHTML('beforeend', icon('check'));
    }
    if (item.icon) button.insertAdjacentHTML('afterbegin', icon(item.icon));
    button.disabled = Boolean(item.disabled);
    button.addEventListener('click', async () => {
      hideFtpContextMenu();
      try { await item.action(); } catch (error) { showAlert(error.message || 'Could not complete this action.'); }
    });
    menu.appendChild(button);
  }

  menu.classList.remove('hidden');
  menu.setAttribute('aria-hidden', 'false');
  const rect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.querySelector('button:enabled')?.focus({ preventScroll: true });
}

function recordFtpTransferUndo(ftpSession, action) {
  ftpSession.undoStack.push(action);
  if (ftpSession.undoStack.length > 20) ftpSession.undoStack.shift();
}

async function undoLastFtpTransfer() {
  const ftpSession = getFtpSession();
  const action = ftpSession?.undoStack?.pop();
  if (!action) {
    showToast('Nothing to undo');
    return;
  }

  try {
    if (action.kind === 'upload') {
      if (!state.ftpSessionId || state.ftpSessionId !== action.sessionId) {
        throw new Error('Reconnect to the original file session before undoing this upload.');
      }
      await withFileActivity('Undoing upload...', async () => {
        for (const entry of [...action.entries].reverse()) {
          await window.deployerx.ftpDelete({ sessionId: action.sessionId, entry });
        }
      });
      if (ftpSession.sessionId === action.sessionId) await refreshFtpList(ftpSession.currentPath, {}, ftpSession);
      showToast(action.entries.length === 1 ? 'Upload undone' : `${action.entries.length} uploads undone`);
      return;
    }

    if (action.kind === 'download') {
      await withFileActivity('Undoing download...', async () => {
        for (const entry of [...action.entries].reverse()) {
          await window.deployerx.localDelete({ entry });
        }
      });
      await refreshLocalFtpList();
      showToast(action.entries.length === 1 ? 'Download undone' : `${action.entries.length} downloads undone`);
    }
  } catch (error) {
    ftpSession.undoStack.push(action);
    showAlert(error.message || 'Could not undo the file transfer.');
  }
}

async function uploadFtpFile(entryOverride = null) {
  const entry = entryOverride || selectedFtpLocalEntry();
  if (!entry) return;
  await uploadFtpPaths([entry.path]);
}

async function uploadFtpPaths(localPaths = [], remoteDirectoryOverride = '') {
  const paths = [...new Set(localPaths.map((localPath) => String(localPath || '').trim()).filter(Boolean))];
  const session = getFtpSession();
  if (!session?.sessionId || !session.connected || !paths.length || pendingActions.has('ftp:upload:' + state.ftpSessionId)) return;
  const { sessionId } = session;

  const label = paths.length === 1 ? fileNameFromPath(paths[0]) : `${paths.length} items`;
  const remoteDirectory = remoteDirectoryOverride || state.ftpCurrentPath;
  const canUndo = remoteDirectory === state.ftpCurrentPath;
  const existingRemoteNames = new Set(state.ftpEntries.map((entry) => entry.name));
  const localEntriesByPath = new Map(state.ftpLocalEntries.map((entry) => [entry.path, entry]));
  const uploadedEntries = [];
  try {
    await withTransferActivity(session, session.protocol, 'Upload', `Uploading ${label}...`, () =>
      withButtonLoading('ftp:upload:' + sessionId, null, async () => {
        for (const localPath of paths) {
          const localEntry = localEntriesByPath.get(localPath);
          const result = await trackFileTransfer(session, 'Upload', { sessionId, localPath, remoteDirectory }, localEntry);
          if (canUndo && localEntry && !existingRemoteNames.has(localEntry.name) && result?.remotePath) {
            uploadedEntries.push({ path: result.remotePath, type: localEntry.type });
          }
        }
      })
    );
    if (!hasFtpSession(session) || session.sessionId !== sessionId) return;
    await refreshFtpList(session.currentPath, {}, session);
    if (uploadedEntries.length === paths.length) {
      recordFtpTransferUndo(session, { kind: 'upload', sessionId, entries: uploadedEntries });
    }
    showToast(paths.length === 1 ? `Uploaded ${label}` : `Uploaded ${paths.length} items`, { category: 'transfers' });
  } catch (error) {
    if (!error.canceled) showAlert(error.message || 'Could not upload item.');
  }
}

function canDropOnFtpRemote(dataTransfer) {
  const hasLocalItems = hasFtpDragType(dataTransfer, FTP_LOCAL_DRAG_TYPE) || hasDraggedFiles(dataTransfer);
  return Boolean(hasLocalItems && state.ftpConnected && state.ftpSessionId && !pendingActions.has('ftp:upload:' + state.ftpSessionId));
}

function canDropOnFtpLocal(dataTransfer) {
  return Boolean(
    hasFtpDragType(dataTransfer, FTP_REMOTE_DRAG_TYPE) &&
      state.ftpConnected &&
      state.ftpSessionId &&
      state.ftpLocalCurrentPath &&
      !pendingActions.has('ftp:download:' + state.ftpSessionId)
  );
}

function handleFtpRemoteDragEnter(event) {
  if (!hasFtpDragType(event.dataTransfer, FTP_LOCAL_DRAG_TYPE) && !hasDraggedFiles(event.dataTransfer)) return;
  event.preventDefault();
  event.stopPropagation();
  ftpRemoteDragDepth = 1;
  const droppable = canDropOnFtpRemote(event.dataTransfer);
  setFtpDropActive('remote', droppable, droppable ? ftpDropDirectoryFromEvent(event, 'remote') : null);
}

function handleFtpRemoteDragOver(event) {
  if (!hasFtpDragType(event.dataTransfer, FTP_LOCAL_DRAG_TYPE) && !hasDraggedFiles(event.dataTransfer)) return;
  event.preventDefault();
  event.stopPropagation();
  const droppable = canDropOnFtpRemote(event.dataTransfer);
  if (event.dataTransfer) event.dataTransfer.dropEffect = droppable ? 'copy' : 'none';
  setFtpDropActive('remote', droppable, droppable ? ftpDropDirectoryFromEvent(event, 'remote') : null);
}

function handleFtpRemoteDragLeave(event) {
  if (!hasFtpDragType(event.dataTransfer, FTP_LOCAL_DRAG_TYPE) && !hasDraggedFiles(event.dataTransfer)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.relatedTarget && els.ftpRemoteBrowser?.contains(event.relatedTarget)) return;
  ftpRemoteDragDepth = 0;
  setFtpDropActive('remote', false);
}

async function handleFtpRemoteDrop(event) {
  const hasLocalDrag = hasFtpDragType(event.dataTransfer, FTP_LOCAL_DRAG_TYPE);
  if (!hasLocalDrag && !hasDraggedFiles(event.dataTransfer)) return;
  event.preventDefault();
  event.stopPropagation();
  const destination = ftpDropDirectoryFromEvent(event, 'remote');
  resetFtpDropState();

  if (!state.ftpConnected || !state.ftpSessionId) {
    showAlert('Connect to a host before uploading files.');
    return;
  }

  const dragData = hasLocalDrag ? readFtpDragData(event.dataTransfer, FTP_LOCAL_DRAG_TYPE) : null;
  const localPaths = Array.isArray(dragData?.paths) ? dragData.paths : await droppedFtpLocalPaths(event);
  if (!localPaths.length) {
    showAlert('Could not read the dropped files. Try dropping local files or folders directly from Explorer.');
    return;
  }

  await uploadFtpPaths(localPaths, destination?.path || state.ftpCurrentPath);
}

async function downloadFtpFile(entryOverride = null) {
  const entry = entryOverride || selectedFtpEntry();
  if (!entry) return;
  await downloadFtpEntries([entry]);
}

async function downloadFtpEntries(entries = [], localDirectoryOverride = '') {
  const remoteEntries = entries.filter((entry) => entry?.path && entry?.name);
  const session = getFtpSession();
  if (!session?.sessionId || !remoteEntries.length || pendingActions.has('ftp:download:' + state.ftpSessionId)) return;
  const { sessionId } = session;
  const localDirectory = localDirectoryOverride || state.ftpLocalCurrentPath;
  const label = remoteEntries.length === 1 ? remoteEntries[0].name : `${remoteEntries.length} items`;
  const canUndo = localDirectory === state.ftpLocalCurrentPath;
  const existingLocalNames = new Set(state.ftpLocalEntries.map((entry) => entry.name));
  const downloadedEntries = [];
  try {
    await withTransferActivity(session, session.protocol, 'Download', `Downloading ${label}...`, () =>
      withButtonLoading('ftp:download:' + sessionId, null, async () => {
        for (const entry of remoteEntries) {
          const result = await trackFileTransfer(session, 'Download', { sessionId, entry, localDirectory }, entry);
          if (canUndo && !existingLocalNames.has(entry.name) && result?.localPath) {
            downloadedEntries.push({ path: result.localPath, type: entry.type });
          }
        }
      })
    );
    if (session === getFtpSession()) await refreshLocalFtpList();
    else session.localLoaded = false;
    if (downloadedEntries.length === remoteEntries.length) {
      recordFtpTransferUndo(session, { kind: 'download', entries: downloadedEntries });
    }
    showToast(remoteEntries.length === 1 ? `Downloaded ${label}` : `Downloaded ${remoteEntries.length} items`, { category: 'transfers' });
  } catch (error) {
    if (!error.canceled) showAlert(error.message || 'Could not download item.');
  }
}

function handleFtpLocalDragEnter(event) {
  if (!hasFtpDragType(event.dataTransfer, FTP_REMOTE_DRAG_TYPE)) return;
  event.preventDefault();
  event.stopPropagation();
  ftpLocalDragDepth = 1;
  const droppable = canDropOnFtpLocal(event.dataTransfer);
  setFtpDropActive('local', droppable, droppable ? ftpDropDirectoryFromEvent(event, 'local') : null);
}

function handleFtpLocalDragOver(event) {
  if (!hasFtpDragType(event.dataTransfer, FTP_REMOTE_DRAG_TYPE)) return;
  event.preventDefault();
  event.stopPropagation();
  const droppable = canDropOnFtpLocal(event.dataTransfer);
  if (event.dataTransfer) event.dataTransfer.dropEffect = droppable ? 'copy' : 'none';
  setFtpDropActive('local', droppable, droppable ? ftpDropDirectoryFromEvent(event, 'local') : null);
}

function handleFtpLocalDragLeave(event) {
  if (!hasFtpDragType(event.dataTransfer, FTP_REMOTE_DRAG_TYPE)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.relatedTarget && els.ftpLocalBrowser?.contains(event.relatedTarget)) return;
  ftpLocalDragDepth = 0;
  setFtpDropActive('local', false);
}

async function handleFtpLocalDrop(event) {
  if (!hasFtpDragType(event.dataTransfer, FTP_REMOTE_DRAG_TYPE)) return;
  event.preventDefault();
  event.stopPropagation();
  const destination = ftpDropDirectoryFromEvent(event, 'local');
  const dragData = readFtpDragData(event.dataTransfer, FTP_REMOTE_DRAG_TYPE);
  resetFtpDropState();

  if (!state.ftpConnected || !state.ftpSessionId) {
    showAlert('Connect to a host before downloading files.');
    return;
  }
  if (!state.ftpLocalCurrentPath) {
    showAlert('Choose a local folder before downloading remote items.');
    return;
  }
  if (!dragData?.entry?.path) {
    showAlert('Could not read the dropped remote item.');
    return;
  }

  await downloadFtpEntries([dragData.entry], destination?.path || state.ftpLocalCurrentPath);
}

async function makeLocalFtpFolder(nameOverride = '') {
  if (!state.ftpLocalCurrentPath || pendingActions.has('local:mkdir')) return;
  const name = String(nameOverride || '').trim();
  if (!name) return;
  try {
    await withButtonLoading('local:mkdir', null, () =>
      window.deployerx.localMkdir({
        directory: state.ftpLocalCurrentPath,
        name
      })
    );
    await refreshLocalFtpList();
    showToast('Local folder created');
  } catch (error) {
    showAlert(error.message || 'Could not create local folder.');
  }
}

async function makeFtpFolder(nameOverride = '') {
  const session = getFtpSession();
  if (!session?.sessionId || pendingActions.has('ftp:mkdir:' + session.sessionId)) return;
  const { sessionId, currentPath } = session;
  const name = String(nameOverride || '').trim();
  if (!name) return;
  try {
    await withButtonLoading('ftp:mkdir:' + sessionId, null, () =>
      window.deployerx.ftpMkdir({ sessionId, remoteDirectory: currentPath, name })
    );
    if (hasFtpSession(session) && session.sessionId === sessionId) await refreshFtpList(session.currentPath, {}, session);
    showToast('Remote folder created');
  } catch (error) {
    showAlert(error.message || 'Could not create remote folder.');
  }
}

async function deleteLocalFtpEntry(entryOverride = null) {
  const entry = entryOverride || selectedFtpLocalEntry();
  if (!entry || pendingActions.has('local:delete')) return;
  const ok = await confirmDangerousAction(
    `Delete local "${entry.name}"?`,
    entry.type === 'directory' ? 'This deletes the local folder and its contents.' : 'This deletes the local file.',
    'Delete'
  );
  if (!ok) return;
  try {
    await withButtonLoading('local:delete', null, () => window.deployerx.localDelete({ entry }));
    await refreshLocalFtpList();
    showToast('Local item deleted');
  } catch (error) {
    showAlert(error.message || 'Could not delete local item.');
  }
}

async function deleteFtpEntry(entryOverride = null) {
  const entry = entryOverride || selectedFtpEntry();
  const session = getFtpSession();
  if (!session?.sessionId || !entry || pendingActions.has('ftp:delete:' + session.sessionId)) return;
  const { sessionId } = session;
  const ok = await confirmDangerousAction(
    `Delete remote ${entry.type === 'directory' ? 'folder' : 'file'} "${entry.name}"?`,
    entry.type === 'directory' ? 'This deletes the remote folder and its contents.' : 'This action cannot be undone.',
    'Delete'
  );
  if (!ok || session !== getFtpSession() || session.sessionId !== sessionId) return;
  try {
    await withButtonLoading('ftp:delete:' + sessionId, null, () => window.deployerx.ftpDelete({ sessionId, entry }));
    if (hasFtpSession(session) && session.sessionId === sessionId) await refreshFtpList(session.currentPath, {}, session);
    showToast('Remote item deleted');
  } catch (error) {
    showAlert(error.message || 'Could not delete remote item.');
  }
}

function populateProjectView(project) {
  const normalizedProject = normalizeProject(project);
  const projectChanged = Boolean(state.activeProject?.id && state.activeProject.id !== normalizedProject.id);
  if (projectChanged && !state.sshEditor.dirty) resetSshEditor();
  const windowsServer = isRdpProject(normalizedProject);
  state.activeProject = structuredClone(normalizedProject);
  state.openServerIds.add(normalizedProject.id);
  applyWorkspaceProjectPermissionControls(state.activeProject);
  if (!windowsServer) {
    state.activeProjectTab = 'ssh';
    const ftpSession = getFtpSession(normalizedProject.id);
    if (ftpSession?.tabSelected || (ftpSession?.connected && !getConnectedTerminalSession(normalizedProject.id))) {
      state.activeProjectTab = 'ftp';
      if (ftpSession.terminalTabId) state.activeTerminalTabIds[normalizedProject.id] = ftpSession.terminalTabId;
    }
  }
  const remoteProtocol = windowsConnectionProtocol(normalizedProject);
  const remoteConnection = windowsConnection(normalizedProject);
  const remoteLabel = remoteProtocol.toUpperCase();
  const remotePort = remoteConnection.port || (remoteProtocol === 'rdp' ? 3389 : 5900);
  els.projectView.classList.toggle('windows-project', windowsServer);
  els.projectSshTab.parentElement.classList.toggle('hidden', windowsServer);
  els.rdpWorkspace.classList.toggle('hidden', !windowsServer);
  els.sshWorkspace.classList.toggle('hidden', windowsServer);
  els.ftpWorkspace.classList.add('hidden');
  els.terminalProjectLabel.textContent = windowsServer ? remoteLabel : 'SSH';
  const disconnectTitle = windowsServer ? `Disconnect ${remoteLabel}` : 'Disconnect SSH';
  els.disconnectTerminalButton.setAttribute('aria-label', disconnectTitle);
  els.disconnectTerminalButton.dataset.tooltip = disconnectTitle;
  els.disconnectTerminalButton.title = disconnectTitle;
  els.rdpToolbarLabel.textContent = windowsServer
    ? `${remoteConnection.host || 'Windows'}:${remotePort}`
    : 'Windows Remote Desktop';
  els.rdpConnectTitle.textContent = remoteProtocol === 'rdp' ? 'Windows Remote Desktop' : 'Windows VNC';
  els.rdpCanvas.classList.toggle('hidden', remoteProtocol !== 'rdp');
  els.vncCanvas.classList.toggle('hidden', remoteProtocol !== 'vnc');
  els.activeProjectName.textContent = normalizedProject.name || 'Untitled host';
  renderDetailsSummary(normalizedProject);
  updateVncDisplaySelector(vncDisplays, selectedVncDisplayId);

  if (windowsServer) {
    prepareRdpClient(remoteProtocol).catch(() => {});
    const currentSession = state.rdpProjectId === normalizedProject.id && (state.rdpSessionId || state.rdpStatus === 'connecting');
    const message = currentSession
      ? (state.rdpStatus === 'connected' ? 'Connected' : 'Connecting...')
      : 'Not connected';
    if (currentSession) setRdpStatus(state.rdpStatus, message);
    else renderRdpStatus('disconnected', message, { hasSession: false, resetDisplays: false });
    showView('project');
    renderProjects();
    setProjectTab('rdp');
    requestAnimationFrame(() => {
      syncRdpSize();
      if (currentSession && state.rdpStatus === 'connected') {
        if (remoteProtocol === 'rdp') els.rdpCanvas.focus();
        else activeRdpClient?.focus();
      }
      else els.connectRdpButton.focus();
    });
    return;
  }

  // The chooser owns no session. Only an explicit SSH action creates a terminal tab.
  const terminalSession = getTerminalSession(normalizedProject.id);
  getFtpSession(normalizedProject.id, true);
  applyTerminalSessionToState(normalizedProject.id);
  applyFtpSessionToState(normalizedProject.id);
  renderDetailsSummary(normalizedProject, terminalSession);
  updateTerminalStatus(terminalSession?.status || (terminalSession?.connected ? 'Connected' : 'Not connected'), Boolean(terminalSession?.connected));
  updateFtpStatus(state.ftpConnected ? 'Connected' : 'Not connected', state.ftpConnected);
  showView('project');
  renderProjects();
  setProjectTab(state.activeProjectTab);
  if (terminalSession?.connected && terminalSession.sessionId) {
    if (!terminalSession.homeDirectory) ensureTerminalHomeDirectory(terminalSession.sessionId).catch(() => {});
    else refreshSshDirectory(terminalSession).catch(() => {});
  }
  requestAnimationFrame(() => {
    if (state.activeProjectTab === 'ftp') {
      if (!state.ftpSessionId) els.connectFtpButton.focus();
      return;
    }
    fitTerminal();
    if (!state.activeTerminalSessionId && !terminalSession?.readOnly) {
      els.terminalConnectOverlay.querySelector('button:enabled:not([hidden])')?.focus();
    }
  });
}

function activeProjectLoadWorkspaceId() {
  return ['cloud', 'local'].includes(state.setup.mode) ? JSON.stringify([state.auth.session?.uid, state.teams.activeTeamId, workspaceGeneration]) : 'local';
}

function renderCloudWarning() {
  const warning = signedInForSettings() && (state.teams.cloudError || cloudProjectsLastError);
  els.teamCloudWarning.classList.toggle('hidden', !warning);
  els.teamCloudWarning.innerHTML = warning
    ? `<strong>Cloud sync needs attention</strong><span>${escapeHtml(warning)}</span>`
    : '';
}

async function refreshProjects() {
  const requestedWorkspaceId = activeProjectLoadWorkspaceId();
  const data = await window.deployerx.listProjects();
  if (requestedWorkspaceId !== activeProjectLoadWorkspaceId()) return false;
  if (data.workspaceAccess) applyActiveWorkspaceAccess(data.workspaceAccess);
  if (data.cloudError) {
    if (cloudProjectsLastError !== data.cloudError) showToast('Cloud sync needs attention. Check Workspace settings.', { category: 'sync' });
    cloudProjectsLastError = data.cloudError;
    renderCloudWarning();
    renderTopNotificationsMenu();
    scheduleCloudProjectsRetry(data.cloudRetryAt);
    return false;
  }

  clearCloudProjectsRetry();
  renderCloudWarning();
  renderTopNotificationsMenu();
  const activeProjectId = state.activeProject?.id || '';
  const nextProjects = (data.projects || []).map(normalizeProject);
  // A transient cloud response must not make an actively connected server
  // disappear from the workspace. Explicit deletes disconnect the project
  // first, so preserving only active connections does not resurrect deletes.
  const nextProjectIds = new Set(nextProjects.map((project) => String(project.id)));
  const activeMissingProjects = state.setup.mode === 'local' ? [] : state.projects.filter((project) => (
    !nextProjectIds.has(String(project.id))
      && serverPrimaryConnectionActive(project)
      && activeWorkspaceCanUseServer('server.view', project.id)
  ));
  state.projects = [...nextProjects, ...activeMissingProjects];
  state.serverGroups = readStoredServerGroups();
  rememberServerGroups(...state.projects.map((project) => project.group));
  state.hostOrder = readStoredHostOrder();
  reconcileHostOrder();
  if (activeProjectId) {
    state.activeProject = state.projects.find((project) => project.id === activeProjectId) || null;
    if (!state.activeProject && state.currentView === 'project') showView('servers');
  }
  const monitoringProject = syncServerMonitoringProjectSelection();
  renderProjects();
  renderServerGroupsSettings();
  if (state.setup.mode === 'local') {
    renderTeamView();
    collaboration.settings();
  }
  if (state.currentView === 'server-monitoring' && monitoringProject) {
    await selectServerForMonitoring(monitoringProject.id);
  }
  return true;
}

function startWorkspaceAutoRefresh() {
  clearInterval(workspaceRefreshTimer);
  workspaceRefreshTimer = setInterval(() => {
    if (state.setup.mode === 'local' || workspaceRefreshInFlight || !signedInForSettings() || pendingActions.size) return;
    if (!els.workspaceSetupPanel.classList.contains('hidden') && !els.setupModal.classList.contains('hidden')) {
      refreshIncomingInvites({ ifStale: true });
      return;
    }
    if (!state.teams.activeTeamId) return;
    if (document.querySelector('.modal:not(.hidden), dialog[open]')) return;
    workspaceRefreshInFlight = true;
    if (state.teams.teamInvites.some(invite => invite.accessMethod === 'google')) refreshSelectedCloudWorkspace();
    else if (state.auth.session?.provider === 'google.com' || notificationProfile.allows('invitations')) refreshIncomingInvites({ ifStale: true });
    refreshProjects().catch(() => {}).finally(() => {
      workspaceRefreshInFlight = false;
    });
  }, 60 * 1000);
}

function stopWorkspaceAutoRefresh() {
  clearInterval(workspaceRefreshTimer);
  workspaceRefreshTimer = null;
}

let projectLoadPromise = null;
let projectLoadWorkspaceId = '';
let cloudProjectsRetryTimer = null;
let cloudProjectsRetryCount = 0;
let cloudProjectsLastError = '';

function clearCloudProjectsRetry() {
  if (cloudProjectsRetryTimer) clearTimeout(cloudProjectsRetryTimer);
  cloudProjectsRetryTimer = null;
  cloudProjectsRetryCount = 0;
  cloudProjectsLastError = '';
}

function scheduleCloudProjectsRetry(retryAt = 0) {
  if (cloudProjectsRetryTimer || (!retryAt && cloudProjectsRetryCount >= 3)) return;
  cloudProjectsRetryCount += 1;
  cloudProjectsRetryTimer = setTimeout(() => {
    cloudProjectsRetryTimer = null;
    refreshProjects().catch(() => {});
  }, Math.max(2500, Math.min(2_147_483_647, Number(retryAt) - Date.now() || 0)));
}

async function loadProjects() {
  const workspaceId = activeProjectLoadWorkspaceId();
  if (projectLoadPromise && projectLoadWorkspaceId === workspaceId) return projectLoadPromise;
  const loadPromise = (async () => {
    try {
      const loaded = await refreshProjects();
      if (!loaded || workspaceId !== activeProjectLoadWorkspaceId()) return;
      state.activeProject = null;
      renderProjects();
      if (state.currentView === 'dashboard') showView('dashboard');
    } finally {
      if (projectLoadPromise === loadPromise) {
        projectLoadPromise = null;
        projectLoadWorkspaceId = '';
      }
    }
  })();
  projectLoadPromise = loadPromise;
  projectLoadWorkspaceId = workspaceId;
  return loadPromise;
}

async function saveProject(project) {
  const existing = project?.id && state.projects.some((item) => String(item.id) === String(project.id));
  const allowed = existing
    ? activeWorkspaceCanUseServer('server.update', project.id)
    : activeWorkspaceCanCreateServer();
  if (!allowed) throw new Error(existing
    ? 'You do not have permission to change this host.'
    : 'You do not have permission to create hosts.');
  const scope = activeProjectLoadWorkspaceId();
  const saved = normalizeProject(await window.deployerx.saveProject(normalizeProject(project)));
  const snapshot = state.setup.mode === 'local' ? await window.deployerx.listTeams() : null;
  if (scope !== activeProjectLoadWorkspaceId() || (snapshot && snapshot.activeTeamId !== state.teams.activeTeamId)) {
    throw new Error('Workspace changed. Open the original workspace to check your changes.');
  }
  if (snapshot) applyTeamSnapshot(snapshot);
  const index = state.projects.findIndex((item) => item.id === saved.id);
  if (index >= 0) state.projects[index] = saved;
  else state.projects.unshift(saved);
  if (state.activeProject?.id === saved.id) state.activeProject = structuredClone(saved);
  if (saved.group) rememberServerGroups(saved.group);
  return saved;
}

function serverCountLabel(count) {
  return `${count} host${count === 1 ? '' : 's'}`;
}

function exportPickerItems() {
  return state.projects.map((project) => ({
    id: String(project.id),
    title: project.name || 'Untitled host',
    meta: `${serverGroupName(project)} - ${serverTypeLabel(project.serverType)} - ${serverHost(project) || 'no host'}`
  }));
}

function filteredExportPickerItems() {
  const query = els.exportPickerSearch.value.trim().toLowerCase();
  const items = exportPickerItems();
  if (!query) return items;
  return items.filter((item) => `${item.title} ${item.meta}`.toLowerCase().includes(query));
}

function updateExportPickerSelectionState(visibleItems = filteredExportPickerItems()) {
  const selectedCount = state.exportPicker.selectedIds.size;
  const visibleSelectedCount = visibleItems.filter((item) => state.exportPicker.selectedIds.has(item.id)).length;
  els.exportPickerCount.textContent = `${selectedCount} selected`;
  els.exportPickerSelectAll.checked = visibleItems.length > 0 && visibleSelectedCount === visibleItems.length;
  els.exportPickerSelectAll.indeterminate = visibleSelectedCount > 0 && visibleSelectedCount < visibleItems.length;
  els.exportPickerExportButton.disabled = selectedCount === 0;
}

function renderExportPicker() {
  const visibleItems = filteredExportPickerItems();
  els.exportPickerList.innerHTML = '';

  if (!visibleItems.length) {
    const empty = document.createElement('div');
    empty.className = 'export-picker-empty';
    empty.textContent = 'No matches found.';
    els.exportPickerList.appendChild(empty);
    updateExportPickerSelectionState(visibleItems);
    return;
  }

  for (const item of visibleItems) {
    const row = document.createElement('label');
    row.className = 'export-picker-row';
    row.innerHTML = `
      <input class="export-check" type="checkbox" data-export-id="${escapeHtml(item.id)}" ${state.exportPicker.selectedIds.has(item.id) ? 'checked' : ''} />
      <span class="export-picker-copy">
        <strong>${escapeHtml(item.title)}</strong>
        <span>${escapeHtml(item.meta)}</span>
      </span>
    `;

    row.querySelector('input').addEventListener('change', (event) => {
      if (event.target.checked) state.exportPicker.selectedIds.add(item.id);
      else state.exportPicker.selectedIds.delete(item.id);
      updateExportPickerSelectionState(visibleItems);
    });

    els.exportPickerList.appendChild(row);
  }

  updateExportPickerSelectionState(visibleItems);
}

function exportProjects() {
  const items = exportPickerItems();
  if (!items.length) {
    showToast('No hosts to export');
    return;
  }

  const scope = document.getElementById('exportScope');
  scope.replaceChildren(new Option('All hosts (' + items.length + ')', 'all'), new Option('Select hosts…', 'selected'));
  document.getElementById('exportGroups').checked = true;
  const allIds = items.map(item => item.id);
  scope.onchange = () => {
    const custom = scope.value === 'selected';
    document.getElementById('exportSelection').hidden = !custom;
    els.exportPickerSearch.value = '';
    if (custom) {
      renderExportPicker();
      els.exportPickerSearch.focus();
    } else {
      state.exportPicker.selectedIds = new Set(allIds);
      updateExportPickerSelectionState(items);
    }
  };
  setModalVisible(true, els.exportPickerModal);
  scope.onchange();
  scope.parentElement.querySelector('.dropdown-trigger')?.focus();
}

function closeExportPicker() {
  document.getElementById('exportScope').onchange = null;
  setModalVisible(false, els.exportPickerModal);
  state.exportPicker.selectedIds.clear();
  els.exportPickerSearch.value = '';
  els.exportPickerList.innerHTML = '';
}

function toggleExportPickerSelectAll() {
  const visibleItems = filteredExportPickerItems();
  for (const item of visibleItems) {
    if (els.exportPickerSelectAll.checked) state.exportPicker.selectedIds.add(item.id);
    else state.exportPicker.selectedIds.delete(item.id);
  }
  renderExportPicker();
}

async function confirmExportPicker(event) {
  event.preventDefault();
  const selectedIds = [...state.exportPicker.selectedIds];
  if (!selectedIds.length) return;

  try {
    const result = await window.deployerx.exportProjects(selectedIds, document.getElementById('exportGroups').checked);
    if (result?.canceled) return;
    closeExportPicker();
    showToast(`Exported ${serverCountLabel(result.count)}`);
  } catch (error) {
    showAlert(error.message || 'Could not export hosts.');
  }
}

function importResultDetail(result) {
  const skipped = result.skippedProjectDuplicateCount ?? result.skippedDuplicateCount;
  const replaced = result.replacedProjectDuplicateCount ?? result.replacedDuplicateCount;
  const parts = [];
  if (replaced) parts.push(`${replaced} replaced`);
  if (skipped) parts.push(`${skipped} skipped`);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

async function importProjects() {
  try {
    const result = await window.deployerx.importProjects();
    if (result?.canceled) return;
    state.projects = (result.projects || []).map(normalizeProject);
    if (state.activeProject) {
      state.activeProject = state.projects.find((project) => project.id === state.activeProject.id) || state.activeProject;
    }
    renderProjects();
    showToast(`Imported ${serverCountLabel(result.count)}${importResultDetail(result)}`);
  } catch (error) {
    showAlert(error.message || 'Could not import hosts.');
  }
}

async function exportAccount() {
  const history = state.backupHistory;
  try {
    const result = await window.deployerx.exportAccount();
    if (result?.canceled || history !== state.backupHistory) return;
    const detail = serverCountLabel(result.projectCount);
    addBackupHistory('Backup exported', detail);
    showToast(`Exported ${detail}`, { category: 'backups' });
  } catch (error) {
    showAlert(error.message || 'Could not export backup.');
  }
}

async function importAccount() {
  const history = state.backupHistory;
  try {
    const result = await window.deployerx.importAccount();
    if (result?.canceled || history !== state.backupHistory) return;
    await refreshProjects();
    if (history !== state.backupHistory) return;
    const detail = serverCountLabel(result.projectCount) + importResultDetail(result);
    addBackupHistory('Backup restored', detail);
    showToast(`Imported ${detail}`, { category: 'backups' });
  } catch (error) {
    showAlert(error.message || 'Could not restore backup.');
  }
}

async function openProject(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project || !activeWorkspaceCanUseServer('server.view', projectId)) return;
  if (state.activeProject?.id !== projectId && (state.sshEditor.dirty || state.sshEditor.saving)) {
    if (!await finishSshEditorChanges() || !state.projects.includes(project)) return;
  }
  populateProjectView(normalizeProject(project));
}

function openCreateModal() {
  if (!activeWorkspaceCanCreateServer()) {
    showAlert('You do not have permission to create hosts.');
    return;
  }
  state.modalMode = 'create';
  state.modalDraft = blankProject();
  els.projectModalTitle.textContent = 'New host';
  fillModal(state.modalDraft);
  setProjectModalStep(0, { focus: false });
  setModalVisible(true, els.projectModal);
  els.modalProjectName.focus();
}

function openEditModal() {
  if (!state.activeProject) return;
  const canEdit = activeWorkspaceCanUseServer('server.update', state.activeProject.id);
  if (!canEdit && !activeWorkspaceCanUseServer('server.delete', state.activeProject.id)) {
    showAlert('You do not have permission to change this host.');
    return;
  }
  state.modalMode = 'edit';
  els.projectModalTitle.textContent = canEdit ? 'Edit host' : 'Host details';
  fillModal(state.activeProject);
  setProjectModalStep(0, { focus: false });
  if (!canEdit) els.projectModalSubtitle.textContent = 'You can delete this host but cannot change its settings.';
  setModalVisible(true, els.projectModal);
  (canEdit ? els.modalProjectName : els.projectModalCancelButton).focus();
}

async function commitModalProject(event) {
  event.preventDefault();
  if (pendingActions.has('project:save') || pendingActions.has('project:delete')) return;
  if (state.modalMode === 'edit' && !activeWorkspaceCanUseServer('server.update', state.modalDraft?.id)) return;
  const { panels } = getProjectModalSteps();
  const savingFromConnectionStep = panels[state.modalStep]?.id === 'projectStepPanelSsh';
  if (!savingFromConnectionStep && state.modalStep < panels.length - 1) {
    navigateProjectModalStep(state.modalStep + 1);
    return;
  }

  const lastStepToValidate = savingFromConnectionStep ? state.modalStep : panels.length - 1;
  for (let step = 0; step <= lastStepToValidate; step += 1) {
    if (!validateProjectModalStep(step)) return;
  }
  if (!els.projectModalForm.classList.contains('metadata-only') && !isRdpModal() && !validateModalConnectionSettings()) return;

  const project = readModalProject();
  let saved;
  try {
    saved = await withButtonLoading('project:save', els.projectModalSaveButton, () => saveProject(project));
    if (!saved) return;
  } catch (error) {
    showAlert(error.message || 'Could not save host.');
    return;
  }

  const shouldOpenRdp = isVncServerType(saved.serverType);
  if (shouldOpenRdp && state.rdpProjectId === saved.id) {
    await disconnectRdp({ confirm: false });
  }
  state.activeProject = saved;
  renderProjects();
  populateProjectView(saved);
  setModalVisible(false, els.projectModal);
  if (shouldOpenRdp) requestAnimationFrame(() => connectRdp());
}

async function deleteCurrentProject() {
  if (state.modalMode !== 'edit' || els.projectModal.classList.contains('hidden') ||
      !state.activeProject || state.modalDraft?.id !== state.activeProject.id ||
      pendingActions.has('project:delete') || pendingActions.has('project:save')) return;
  if (!activeWorkspaceCanUseServer('server.delete', state.activeProject.id)) {
    showAlert('You do not have permission to delete this host.');
    return;
  }
  const projectId = state.activeProject.id;
  const projectName = state.activeProject.name;
  const ok = await confirmDangerousAction(
    `Delete host "${projectName}"?`,
    'This action cannot be undone.',
    'Delete'
  );
  if (!ok || pendingActions.has('project:delete') || state.activeProject?.id !== projectId
      || state.modalDraft?.id !== projectId || !activeWorkspaceCanUseServer('server.delete', projectId)) return;
  try {
    await withButtonLoading('project:delete', els.deleteProjectButton, () => window.deployerx.deleteProject(projectId));
    if (state.setup.mode === 'local') applyTeamSnapshot(await window.deployerx.listTeams());
  } catch (error) {
    showAlert(error.message || 'Could not delete host.');
    return;
  }

  setModalVisible(false, els.projectModal);
  await disconnectProjectConnections(projectId);
  state.projects = state.projects.filter((project) => project.id !== projectId);
  state.activeProject = state.projects[0] || null;
  renderProjects();
  if (state.activeProject) {
    populateProjectView(state.activeProject);
  } else {
    showView('servers');
  }
}

function appendLog(message, kind = 'log') {
  const prefix = kind === 'error' ? '[stderr] ' : '';
  const rendered = `${prefix}${message}`.replace(/\n/g, '\r\n');
  const needsBreak = !String(message).endsWith('\n') && !String(message).endsWith('\r');
  const terminalSession = getTerminalSession();
  appendTerminalSessionOutput(terminalSession, rendered);
  if (needsBreak) appendTerminalSessionOutput(terminalSession, '\r\n');
}

function stripTerminalControls(data) {
  return String(data ?? '')
    .replace(/\x1B\][^\x07]*(?:\x07|\x1B\\)/g, '')
    .replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1B[()][A-Za-z0-9]/g, '')
    .replace(/\x0f/g, '');
}

function applyTerminalBackspaces(text) {
  if (!text.includes('\b')) return text;
  const output = [];

  for (const char of String(text ?? '')) {
    if (char === '\b') {
      const lastChar = output[output.length - 1];
      if (lastChar && lastChar !== '\n') output.pop();
    } else {
      output.push(char);
    }
  }

  return output.join('');
}

function appendTerminalOutputBuffer(data, terminalSession = getTerminalSession()) {
  const rawText = String(data ?? '');
  const visibleText = applyTerminalBackspaces(stripTerminalControls(rawText).replace(/\r/g, '\n'));

  if (!terminalSession) {
    state.terminalOutputBuffer = `${state.terminalOutputBuffer}${visibleText}`.slice(-4000);
    return;
  }

  terminalSession.outputBuffer = `${terminalSession.outputBuffer || ''}${visibleText}`.slice(-4000);
  const directoryMarkerConsumed = consumeTerminalDirectoryMarkers(rawText, terminalSession);
  if (!directoryMarkerConsumed) syncTerminalDirectoryFromOutput(terminalSession.outputBuffer, terminalSession);
  if (isVisibleTerminalSession(terminalSession)) {
    state.terminalOutputBuffer = terminalSession.outputBuffer;
  }
}

function handleTerminalData(data, terminalSession = getTerminalSession()) {
  appendTerminalSessionOutput(terminalSession, data);
  appendTerminalOutputBuffer(data, terminalSession);
}

function resetTerminalView() {
  const terminalSession = getTerminalSession();
  if (terminalSession) {
    terminalSession.sessionId = null;
    terminalSession.connected = false;
    terminalSession.status = 'Not connected';
    terminalSession.pendingInput = '';
    terminalSession.outputBuffer = '';
    terminalSession.commandBuffer = '';
    terminalSession.pendingDirectoryCandidate = '';
    terminalSession.awaitingPwd = false;
    terminalSession.directoryMarkerBuffer = '';
    terminalSession.directoryPromptMarkerSeen = false;
    terminalSession.upload = blankTerminalUploadState();
  }
  state.activeTerminalSessionId = null;
  state.terminalConnected = false;
  state.pendingTerminalInput = '';
  state.terminalOutputBuffer = '';
  renderVisibleTerminalSession(terminalSession);
  updateTerminalStatus('Not connected', false);
}

async function ensureTerminal(terminalSession, project) {
  if (!project || !terminalSession || terminalSession.readOnly) return false;
  if (terminalSession.connected) return true;
  if (terminalSession.sessionId) return false;
  if (isVisibleTerminalSession(terminalSession)) fitTerminal();

  const startupPath = String(terminalSession.startupDirectory || '').trim();
  const startupDirectory = startupPath && startupPath !== '/' ? normalizeRemoteShellPath(startupPath) : '';
  terminalSession.startupDirectory = startupDirectory;
  const sessionId = `terminal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  terminalSession.sessionId = sessionId;
  terminalSession.connected = false;
  terminalSession.status = 'Connecting...';
  terminalSession.connectionFailed = false;
  terminalSession.output = 'Ready.\r\n';
  if (terminalPanes.has(terminalSession)) writeTerminalOutput('\x1bc' + terminalSession.output, terminalSession);
  terminalSession.pendingInput = '';
  terminalSession.outputBuffer = '';
  terminalSession.currentDirectory = '';
  terminalSession.homeDirectory = '';
  terminalSession.previousDirectory = '';
  terminalSession.directoryPath = '';
  terminalSession.directoryParentPath = '';
  terminalSession.directoryEntries = [];
  terminalSession.directorySelectedPath = '';
  terminalSession.directoryLoading = false;
  terminalSession.directoryError = '';
  terminalSession.directoryUnavailable = false;
  terminalSession.directoryMarkerBuffer = '';
  terminalSession.directoryPromptMarkerSeen = false;
  state.terminalSessionProjectIds[sessionId] = project.id;
  if (isVisibleTerminalSession(terminalSession)) {
    state.activeTerminalSessionId = sessionId;
    state.pendingTerminalInput = terminalSession.pendingInput;
    updateTerminalStatus('Connecting...', false);
    if (terminalSession.connectInline) restoreTerminalInteraction();
  } else {
    renderTerminalTabs(project.id);
    renderProjects();
  }
  appendTerminalSessionOutput(terminalSession, `Opening terminal: ${project.name}\r\n`);

  const emulator = terminalPanes.get(terminalSession)?.terminal || terminal;
  let response;
  try {
    response = await window.deployerx.startTerminal({
      sessionId,
      project,
      sshUserId: terminalSession.sshUserId,
      cols: emulator.cols,
      rows: emulator.rows,
      startupDirectory
    });
  } catch (error) {
    if (getTerminalSessionById(sessionId) !== terminalSession) return false;
    throw error;
  }
  const nextSessionId = response.sessionId || sessionId;
  if (getTerminalSessionById(sessionId) !== terminalSession) {
    await window.deployerx.stopTerminal(nextSessionId);
    return false;
  }
  if (nextSessionId !== sessionId) {
    removeTerminalSessionRegistration(sessionId);
    state.terminalSessionProjectIds[nextSessionId] = project.id;
    terminalSession.sessionId = nextSessionId;
    if (isVisibleTerminalSession(terminalSession)) state.activeTerminalSessionId = nextSessionId;
  }
  setTimeout(() => {
    if (!isVisibleTerminalSession(terminalSession)) return;
    fitTerminal();
    resizeActiveTerminal();
  }, 250);
  return false;
}

async function sendTerminalInput(input, sessionId = state.activeTerminalSessionId) {
  if (!input) return;
  const terminalSession = sessionId ? getTerminalSessionById(sessionId) : getTerminalSession();
  if (terminalSession?.readOnly) return;
  if (sessionId && !terminalSession) return;
  const targetConnected = Boolean(terminalSession?.connected);

  if (!targetConnected) {
    if (sessionId && terminalSession && sessionId === terminalSession.sessionId && isVisibleTerminalSession(terminalSession)) {
      state.pendingTerminalInput = `${state.pendingTerminalInput || ''}${input}`;
      terminalSession.pendingInput = state.pendingTerminalInput;
    } else {
      updateTerminalStatus('Connect SSH first', false);
    }
    return;
  }

  trackTerminalInputChunk(input, sessionId);
  window.deployerx.sendTerminalInput({
    sessionId,
    input
  });
}

async function disconnectTerminal() {
  if (!state.activeTerminalSessionId) return;
  const sessionId = state.activeTerminalSessionId;
  const ok = await confirmDangerousAction(
    'Disconnect this terminal?',
    'Running commands in this terminal will stop.',
    'Disconnect',
    { disconnect: connectionAddress(state.activeProject.ssh, getTerminalSessionById(sessionId)?.sshUsername) }
  );
  if (!ok) return;
  if (getTerminalSessionById(sessionId)) await window.deployerx.stopTerminal(sessionId);
}

function isConnectionTimeout(detail) {
  return /timed?\s*out|ETIMEDOUT|timeout|did not (?:respond|finish authentication and session setup) within/i.test(detail);
}

function showSshConnectionError(session, detail) {
  const timedOut = isConnectionTimeout(detail);
  const authFailed = /authentication|permission denied|all configured auth|invalid (?:password|key)/i.test(detail);
  const project = state.activeProject;
  if ((!timedOut && !authFailed) || !isVisibleTerminalSession(session) || state.currentView !== 'project' ||
      state.activeProjectTab !== 'ssh') {
    showAlert(detail);
    return;
  }
  const multiple = project.ssh.users?.length > 1;
  showConnectionError({
    project, address: connectionAddress(project.ssh, session.sshUsername), timedOut, detail, multiple,
    onAction(action) {
      if (!isVisibleTerminalSession(session) || session.sessionId || state.currentView !== 'project') return;
      if (action === 'change') {
        if (multiple) connectTerminal(state.activeProject, session);
        else openEditModal();
      } else if (action === 'retry') {
        connectTerminal(state.activeProject, session, { retryUserId: session.sshUserId });
      }
    }
  });
}

function showConnectionError({ project, address, timedOut, detail, multiple = false, onAction }) {
  const dialog = document.getElementById('sshConnectionError');
  if (dialog.open || document.querySelector('.modal:not(.hidden), dialog[open]')) {
    showAlert(detail);
    return;
  }
  document.getElementById('sshFailureTitle').textContent = timedOut ? 'Connection timed out' : 'Authentication failed';
  document.getElementById('sshFailureHost').textContent = address;
  document.getElementById('sshFailureDetail').textContent = timedOut
    ? 'Check the address and port for ' + project.name + '.'
    : 'Check the SSH credentials for ' + project.name + '.';
  const change = document.getElementById('sshFailureChange');
  change.textContent = multiple ? 'Change user' : 'Edit host';
  change.hidden = !multiple && !activeWorkspaceCanUseServer('server.update', project.id);
  const retry = document.getElementById('sshFailureRetry');
  document.getElementById('sshFailureClose').onclick = () => dialog.close();
  change.onclick = () => dialog.close('change');
  retry.onclick = () => dialog.close('retry');
  dialog.returnValue = '';
  dialog.addEventListener('close', () => onAction(dialog.returnValue), { once: true });
  dialog.showModal();
}

async function connectTerminal(project = state.activeProject, terminalSession = getTerminalSession(project?.id, true), options = {}) {
  if (!project || !terminalSession || terminalSession.readOnly || terminalSession.sessionId || terminalSession.connected) return;
  if (!activeWorkspaceCanUseServer('server.terminal.open', project.id)) {
    showAlert('You do not have permission to open a remote session for this host.');
    return;
  }
  try {
    const retryUser = options.retryUserId && project.ssh?.users?.find(user => user.id === options.retryUserId);
    const selectedUser = options.useDefaultUser
      ? defaultTerminalUser(project)
      : retryUser || await promptForTerminalUser(project, terminalSession, options);
    if (!selectedUser) {
      if (options.newTab && state.activeProject?.id === project.id && !terminalSession.sessionId) {
        await closeTerminalTab(terminalSession.tabId, 'single', { keepHostOpen: true });
      }
      return;
    }
    terminalSession.sshUserId = selectedUser.id;
    terminalSession.sshUsername = selectedUser.username;
    if (isVisibleTerminalSession(terminalSession)) renderDetailsSummary(project, terminalSession);
    const connectionProject = terminalConnectionProject(project, selectedUser);
    await ensureTerminal(terminalSession, connectionProject);
  } catch (error) {
    if (!terminalSession.connectionFailed && getTerminalTabs(project.id)?.includes(terminalSession)) {
      terminalSession.connectionFailed = true;
      recordActivity(project.id, 'SSH', 'Connection failed');
    }
    removeTerminalSessionRegistration(terminalSession.sessionId);
    terminalSession.sessionId = null;
    terminalSession.connected = false;
    terminalSession.status = 'Connection failed';
    if (isVisibleTerminalSession(terminalSession)) {
      state.activeTerminalSessionId = null;
      state.terminalConnected = false;
      updateTerminalStatus('Connection failed', false);
    } else {
      renderTerminalTabs(project.id);
      renderProjects();
    }
    appendTerminalSessionOutput(terminalSession, `[stderr] ${error.message}\r\n`);
    showSshConnectionError(terminalSession, error.message || 'Could not connect SSH.');
  }
}

async function uploadFileToCurrentSshPath() {
  const terminalSession = getTerminalSession();
  if (!terminalSession?.sessionId || !terminalSession.connected || pendingActions.has('terminal:upload')) return;
  if (terminalSession.pendingDirectoryCandidate) {
    showAlert('Wait for the current directory to finish updating, then upload.');
    return;
  }

  let remoteDirectory = String(terminalSession.currentDirectory || '').trim();
  if (!remoteDirectory) {
    try {
      await ensureTerminalHomeDirectory(terminalSession.sessionId);
    } catch {}
    remoteDirectory = String(terminalSession.currentDirectory || terminalSession.homeDirectory || '').trim();
  }
  if (!remoteDirectory) {
    showAlert('Current SSH path is not ready yet. Try again in a moment.');
    return;
  }

  const localPath = await window.deployerx.selectUpload();
  if (!localPath) return;

  const fileName = fileNameFromPath(localPath);
  const remotePath = joinRemoteShellPath(remoteDirectory, fileName);
  setTerminalUploadState(terminalSession, {
    active: true,
    fileName,
    remotePath,
    transferredBytes: 0,
    totalBytes: 0,
    percent: 0,
    cancelRequested: false
  });

  try {
    await withButtonLoading('terminal:upload', els.sshUploadButton, () =>
      window.deployerx.uploadTerminalFile({
        sessionId: terminalSession.sessionId,
        localPath,
        remoteDirectory
      })
    );
  } catch (error) {
    const canceled = Boolean(terminalSession.upload?.cancelRequested);
    setTerminalUploadState(terminalSession, blankTerminalUploadState());
    if (canceled || /canceled/i.test(String(error?.message || ''))) {
      showToast('Upload canceled');
      return;
    }
    if (getTerminalTabs(terminalSession.projectId)?.includes(terminalSession)) {
      recordActivity(terminalSession.projectId, 'SSH', 'Upload failed');
      if (state.currentView === 'dashboard') renderRecentActivity();
    }
    showAlert(error.message || 'Could not upload file.');
  }
}

async function cancelCurrentSshUpload() {
  const terminalSession = getTerminalSession();
  if (!terminalSession?.sessionId || !terminalSession.upload?.active || terminalSession.upload.cancelRequested) return;

  setTerminalUploadState(terminalSession, {
    ...terminalSession.upload,
    cancelRequested: true
  });

  try {
    const canceled = await window.deployerx.cancelTerminalUpload(terminalSession.sessionId);
    if (!canceled) {
      setTerminalUploadState(terminalSession, {
        ...terminalSession.upload,
        cancelRequested: false
      });
    }
  } catch (error) {
    setTerminalUploadState(terminalSession, {
      ...terminalSession.upload,
      cancelRequested: false
    });
    showAlert(error.message || 'Could not cancel upload.');
  }
}

async function emergencyStop() {
  const ok = await confirmDangerousAction(
    'Emergency stop',
    'This immediately closes all terminals and remote sessions and interrupts active file transfers.',
    'Stop all sessions',
    { stop: true }
  );
  if (!ok) return;
  ++remoteConnectAttempt;
  const rdpClient = activeRdpClient;
  activeRdpClient = null;
  rdpClient?.disconnect();
  await window.deployerx.emergencyStop();
  const activeProjectId = state.activeProject?.id || '';
  state.terminalSessions = {};
  clearTerminalPanes();
  state.terminalSessionProjectIds = {};
  state.activeTerminalTabIds = {};
  state.terminalTabCounters = {};
  state.terminalTabNames = {};
  state.ftpSessions = {};
  state.activeTerminalSessionId = null;
  state.terminalConnected = false;
  state.rdpSessionId = null;
  state.rdpProjectId = '';
  state.rdpProtocol = '';
  state.rdpStatus = 'disconnected';
  state.ftpSessionId = null;
  state.ftpConnected = false;
  state.ftpCurrentPath = '/';
  state.ftpParentPath = '/';
  state.ftpEntries = [];
  state.ftpSelectedPath = '';
  state.ftpBackStack = [];
  state.ftpForwardStack = [];
  state.pendingTerminalInput = '';
  state.terminalOutputBuffer = '';
  if (activeProjectId) {
    state.ftpSessions[activeProjectId] = [blankFtpSession(activeProjectId)];
    if (!isRdpProject()) {
      applyTerminalSessionToState(activeProjectId);
      updateTerminalStatus('Not connected', false);
      setProjectTab('ssh');
    }
  }
  appendLog('Emergency stop requested.\n', 'error');
  renderFtpBrowser();
  if (isRdpProject()) setRdpStatus('disconnected', 'Not connected');
}

els.serversButton.addEventListener('click', () => showView('servers'));
els.hostPicker.addEventListener('beforetoggle', (event) => {
  const opening = event.newState === 'open';
  els.hostPickerButton.setAttribute('aria-expanded', String(opening));
  els.hostPickerSearch.value = '';
  if (opening) renderHostPicker();
  else els.hostPickerResults.replaceChildren();
});
els.hostPickerSearch.addEventListener('input', () => {
  renderHostPicker();
  els.hostPickerResults.scrollTop = 0;
});
els.hostPickerNew.addEventListener('click', () => {
  els.hostPicker.hidePopover();
  openCreateModal();
});
els.hostPickerResults.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-host-id]:enabled');
  if (!button) return;
  els.hostPicker.hidePopover();
  connectPickedHost(button.dataset.hostId).catch((error) => showAlert(error.message || 'Could not open this host.'));
});
els.hostPicker.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    els.hostPicker.hidePopover();
    els.hostPickerButton.focus();
  } else if (event.key === 'Enter' && event.target === els.hostPickerSearch) {
    event.preventDefault();
    if (els.hostPickerSearch.value.trim()) els.hostPickerResults.querySelector('button')?.click();
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const items = [els.hostPickerSearch, ...els.hostPicker.querySelectorAll('button:enabled:not(.hidden)')];
    const next = items.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1);
    items[(next + items.length) % items.length].focus();
  }
});
els.connectedServerTabs.addEventListener('click', (event) => {
  const tab = event.target.closest('.server-tab');
  if (!tab) return;
  if (event.target.closest('.server-tab-close')) {
    closeConnectedServerTab(tab).catch((error) => showAlert(error.message || 'Could not disconnect this host.'));
  } else if (event.target.closest('.server-tab-select')) {
    const preferShell = state.currentView === 'project' && state.activeProject?.id === tab.dataset.serverId;
    openConnectedServer(tab.dataset.serverId, { preferShell }).catch((error) => showAlert(error.message || 'Could not open this host.'));
  }
});
els.connectedServerTabs.addEventListener('keydown', (event) => {
  const tab = event.target.closest('.server-tab');
  if (!tab) return;
  const bar = els.connectedServerTabs;
  let target;
  if (event.key === 'ArrowLeft') target = tab.previousElementSibling || bar.lastElementChild;
  if (event.key === 'ArrowRight') target = tab.nextElementSibling || bar.firstElementChild;
  if (event.key === 'Home') target = bar.firstElementChild;
  if (event.key === 'End') target = bar.lastElementChild;
  if (!target) return;
  event.preventDefault();
  target.querySelector('.server-tab-select').focus();
});
els.connectedServerTabs.addEventListener('wheel', (event) => {
  const bar = els.connectedServerTabs;
  if (event.ctrlKey || event.deltaX || bar.scrollWidth <= bar.clientWidth) return;
  event.preventDefault();
  bar.scrollLeft += event.deltaY;
}, { passive: false });

function isWorkspaceOverlayOpen() {
  return !els.topProfileMenu.classList.contains('hidden') ||
    workspaceSearch.isOpen() ||
    !els.ftpContextMenu.classList.contains('hidden') ||
    Boolean(document.querySelector('dialog[open], .modal:not(.hidden), :popover-open'));
}

function isEditableShortcutTarget(target) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing) return;
  const primaryModifier = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (['ArrowDown', 'ArrowUp'].includes(event.key) && !primaryModifier && !event.altKey &&
      event.target instanceof HTMLButtonElement && event.target.matches('[aria-haspopup="menu"]') &&
      event.target !== els.topProfileButton && event.target.getAttribute('aria-expanded') !== 'true') {
    event.preventDefault();
    if (event.target.matches('[data-terminal-tab-select]')) {
      event.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true,
        clientX: event.target.getBoundingClientRect().left, clientY: event.target.getBoundingClientRect().bottom }));
    } else event.target.click();
    if (event.key === 'ArrowUp' && !els.ftpContextMenu.classList.contains('hidden')) {
      Array.from(els.ftpContextMenu.querySelectorAll('button:enabled')).at(-1)?.focus();
    }
    return;
  }
  if (isWorkspaceOverlayOpen()) {
    if (primaryModifier && key === 'r') event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && els.appShell?.classList.contains('server-monitoring-fullscreen')) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) {
      setServerMonitoringFullscreen(false)
        .then(() => els.serverMonitoringFullscreenButton.focus())
        .catch((error) => showAlert(error.message || 'Could not exit full screen monitoring.'));
    }
    return;
  }
  if (state.rdpStatus === 'connected' && (els.vncCanvas.contains(event.target) || event.target === els.rdpCanvas)) return;
  if (event.key === 'Escape' && state.rdpFullscreen) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) toggleRdpFullscreen().catch((error) => showAlert(error.message || 'Could not exit full view.'));
    return;
  }
  if (event.key === 'Escape' && state.currentView === 'project' && state.activeProjectTab === 'ftp' &&
      !document.getElementById('fileHostPicker').hidden) {
    event.preventDefault();
    showFileHostPicker(false);
    document.getElementById('RemoteEndpoint').focus();
    return;
  }
  if (els.terminal?.contains(event.target)) return;
  if (state.currentView === 'ssh-file') {
    if (primaryModifier && !event.altKey && !event.shiftKey && key === 's') {
      event.preventDefault();
      if (!event.repeat && !els.sshEditorSaveButton.disabled) els.sshEditorSaveButton.click();
    } else if (event.key === 'Escape' && !els.sshEditorMonaco.contains(event.target)) {
      event.preventDefault();
      if (!event.repeat) els.sshEditorBackButton.click();
    }
  }
  if (state.currentView === 'project' && state.activeProjectTab === 'ssh' && !isEditableShortcutTarget(event.target)) {
    if (primaryModifier && !event.altKey && key === 'f') {
      event.preventDefault();
      toggleTerminalSearch(true);
      return;
    }
    if (event.altKey && !primaryModifier && !event.shiftKey && /^[1-9]$/.test(key)) {
      const tab = els.terminalTabs.querySelectorAll('[data-terminal-tab-select]')[Number(key) - 1];
      if (tab) {
        event.preventDefault();
        tab.click();
      }
      return;
    }
    if (event.key === 'Escape' && !document.getElementById('terminalFinder').hidden) toggleTerminalSearch(false);
  }
  if (event.altKey || event.shiftKey || !primaryModifier) return;
  if (
    key === 'z' &&
    state.currentView === 'project' &&
    state.activeProjectTab === 'ftp' &&
    document.getElementById('fileHostPicker').hidden &&
    !els.ftpWorkspace.classList.contains('hidden') &&
    !isEditableShortcutTarget(event.target)
  ) {
    event.preventDefault();
    if (!event.repeat) undoLastFtpTransfer().catch((error) => showAlert(error.message || 'Could not undo the file transfer.'));
    return;
  }
  if (key === 'r') {
    event.preventDefault();
    if (!event.repeat) refreshCurrentPage();
  }
});
els.loginTabButton.addEventListener('click', () => updateAuthMode('login'));
els.registerTabButton.addEventListener('click', () => updateAuthMode('register'));
els.authForm.addEventListener('submit', submitAuth);
els.googleLoginButton.addEventListener('click', submitGoogleAuth);
els.chooseFirebaseConfig.addEventListener('click', async () => {
  try {
    const result = await window.deployerx.selectFirebaseConfig();
    if (result.canceled) return;
    state.setup.firebase = result.firebase;
    showAuthPanel();
  } catch (error) {
    showAuthMessage('Could not load Firebase configuration', error.message);
  }
});
document.getElementById('welcomeLogin').addEventListener('click', () => {
  updateAuthMode('login');
  showAuthPanel();
});
document.getElementById('welcomeRegister').addEventListener('click', () => {
  updateAuthMode('register');
  showAuthPanel();
});
document.getElementById('welcomeLocal').addEventListener('click', activateOfflineMode);
document.getElementById('verificationSignInButton').addEventListener('click', () => {
  updateAuthMode('login');
  showAuthPanel();
  els.authPassword.focus();
});
els.forgotPasswordButton.addEventListener('click', () => {
  updateAuthMode('recover');
  showAuthPanel();
});
els.resendVerificationButton.addEventListener('click', resendVerification);
els.verificationLogoutButton.addEventListener('click', () => logout(false));
els.continueWithoutLoginButton.addEventListener('click', activateOfflineMode);
document.getElementById('authBrowseHosts').addEventListener('click', () => els.continueWithoutLoginButton.click());
els.authFooterSwitchButton.addEventListener('click', () => {
  updateAuthMode(state.auth.authMode === 'login' ? 'register' : 'login');
  showAuthPanel();
});
els.aboutExternalLinks.forEach((button) => button.addEventListener('click', async () => {
  button.disabled = true;
  try {
    await window.deployerx.openExternalUrl(button.dataset.aboutExternal);
  } catch (error) {
    showAlert(error.message || 'Could not open the external destination.');
  } finally {
    button.disabled = false;
  }
}));
els.serverGroupCreateButton.addEventListener('click', () => openServerGroupModal());
els.serverGroupList.addEventListener('click', (event) => {
  const editButton = event.target.closest('[data-edit-server-group]');
  if (editButton) {
    openServerGroupModal({ group: editButton.dataset.editServerGroup });
    return;
  }
  const deleteButton = event.target.closest('[data-delete-server-group]');
  if (deleteButton) {
    deleteServerGroup(deleteButton.dataset.deleteServerGroup, deleteButton)
      .catch((error) => showAlert(error.message || 'Could not delete the group.'));
  }
});
document.querySelectorAll('[data-open-notification-settings]').forEach((button) => button.addEventListener('click', () => {
  closeTopNotificationsMenu();
  closeTopProfileMenu();
  setSettingsTab('notifications');
  showView('team');
  document.querySelector('[data-notification-preference="enabled"]').focus();
}));
const captionControls = navigator.windowControlsOverlay;
if (captionControls) {
  const syncCaptionControls = () => {
    document.documentElement.classList.toggle('window-controls', captionControls.visible);
  };
  captionControls.addEventListener('geometrychange', syncCaptionControls);
  syncCaptionControls();
}
els.themeToggle.addEventListener('click', () => {
  applyTheme(activeThemeId === 'deployerx-dark' ? 'deployerx-light' : 'deployerx-dark', { announce: false });
});
els.terminalFontMenu.addEventListener('toggle', (event) => {
  if (event.newState === 'open' && !els.terminalFontMenu.contains(document.activeElement)) {
    document.getElementById('terminalFontFamilyButton').focus({ preventScroll: true });
  }
});
els.terminalFontMenu.addEventListener('beforetoggle', (event) => {
  if (event.newState === 'closed') dropdowns.close({ within: els.terminalFontMenu });
});
els.settingsLoginButtons.forEach((button) => button.addEventListener('click', activateCloudMode));
els.mcpIntegrationForm.addEventListener('submit', applyMcpPortConfiguration);
els.mcpIntegrationTestButton.addEventListener('click', testMcpIntegration);
els.mcpRotateTokenButton.addEventListener('click', () => rotateMcpToken().catch((error) => showAlert(error.message || 'Could not rotate the MCP token.')));
els.mcpDisconnectButton.addEventListener('click', () => disconnectMcpIntegration().catch((error) => showAlert(error.message || 'Could not disconnect DeployerX MCP.')));
els.mcpCopyUrlButton.addEventListener('click', () => copyMcpValue(state.mcpIntegration?.url || els.mcpIntegrationUrl.textContent, 'MCP URL copied'));
document.getElementById('showManualSetup').addEventListener('click', () => {
  const manual = document.getElementById('mcpManual');
  manual.open = true;
  manual.querySelector('summary').focus();
  manual.scrollIntoView({ block: 'start' });
});
document.getElementById('mcpRevealToken').addEventListener('click', event => {
  showMcpToken(event.currentTarget.getAttribute('aria-pressed') !== 'true');
});
els.mcpCopyTokenButton.addEventListener('click', () => copyMcpValue(state.mcpIntegration?.token, 'MCP token copied'));
els.mcpCopyCodexConfigButton.addEventListener('click', () => copyMcpValue(els.mcpCodexConfig.textContent, 'Codex configuration copied'));
els.mcpCopyGenericConfigButton.addEventListener('click', () => copyMcpValue(els.mcpGenericConfig.textContent, 'MCP configuration copied'));
els.appUpdateCheckButton?.addEventListener('click', checkForAppUpdates);
els.appUpdateRestartButton?.addEventListener('click', handleUpdateAction);
document.getElementById('updateInstallLater').addEventListener('click', () => document.getElementById('updateInstallDialog').close());
document.getElementById('updateInstallNow').addEventListener('click', installAppUpdate);
els.appUpdateOpenReleasesButton?.addEventListener('click', openReleasesPage);
els.settingsImportAccountButton.addEventListener('click', importAccount);
els.settingsExportAccountButton.addEventListener('click', exportAccount);
els.deleteWorkspaceButton.addEventListener('click', deleteWorkspace);
els.workspaceCreateForm.addEventListener('submit', createWorkspace);
els.workspaceSetupSelect.addEventListener('change', () => {
  chooseWorkspaceSetupOption(els.workspaceSetupSelect.value).catch(error => showAlert(error.message));
});
els.workspaceContinueButton.addEventListener('click', async () => {
  if (!state.teams.cloudError) return enterCloudWorkspace();
  els.workspaceContinueButton.disabled = true;
  try {
    const result = await refreshCloudSession();
    if (!result.session) return showAuthPanel();
    if (sessionRequiresVerification(result)) return showEmailVerificationNotice(result.session.email);
    showWorkspaceSetupPanel();
  } catch (error) {
    showAlert(error.message);
  } finally {
    els.workspaceContinueButton.disabled = false;
  }
});
els.workspaceLogoutButton.addEventListener('click', logout);
els.workspaceCreateBackButton.addEventListener('click', showWorkspaceSetupPanel);
els.workspaceCreateLogoutButton.addEventListener('click', logout);
els.serverMonitoringConnectAllButton.addEventListener('click', () => {
  const disconnecting = els.serverMonitoringConnectAllButton.dataset.action === 'disconnect';
  const action = disconnecting ? disconnectAllServerMonitoring : connectAllServerMonitoring;
  action().catch((error) => showAlert(error.message || `Could not ${disconnecting ? 'disconnect' : 'connect'} all hosts.`));
});
els.serverMonitoringAllButton.addEventListener('click', () => setServerMonitoringViewMode('all'));
els.serverMonitoringByGroupButton.addEventListener('click', () => setServerMonitoringViewMode('group'));
els.serverMonitoringFullscreenButton.addEventListener('click', () => {
  setServerMonitoringFullscreen(true).catch((error) => showAlert(error.message || 'Could not enter full screen monitoring.'));
});
els.settingsImportHosts.addEventListener('click', importProjects);
els.settingsExportHosts.addEventListener('click', exportProjects);
els.goOnlineButton.addEventListener('click', activateCloudMode);
document.getElementById('browseLocalHosts').addEventListener('click', () => showView('servers'));
function openSettings() {
  closeTopProfileMenu();
  closeTopNotificationsMenu();
  setSettingsTab(state.settingsTab || 'workspace');
  showView('team');
}
els.accountSettings.addEventListener('click', openSettings);
document.getElementById('settingsBack').addEventListener('click', () => {
  const view = state.beforeSettings;
  const needsProject = view === 'project' || view === 'ssh-file';
  showView(!view || (needsProject && !state.activeProject) ? 'servers' : view);
  if (state.currentView === 'servers') els.serversButton.focus();
});
els.topProfileButton.addEventListener('click', () => {
  if (els.topProfileButton.getAttribute('aria-expanded') === 'true') closeTopProfileMenu();
  else openTopProfileMenu();
});
els.topProfileDropdown.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing) return;
  const open = els.topProfileButton.getAttribute('aria-expanded') === 'true';
  if (open && event.key === 'Escape') {
    event.preventDefault();
    closeTopProfileMenu({ focusTrigger: true });
    return;
  }
  if (!['ArrowDown', 'ArrowUp'].includes(event.key) && !(open && ['Home', 'End'].includes(event.key))) return;
  event.preventDefault();
  if (!open) openTopProfileMenu();
  const options = modalFocusableElements(els.topProfileMenu);
  const index = options.indexOf(document.activeElement);
  const last = options.length - 1;
  if (event.key === 'Home') options[0]?.focus();
  else if (event.key === 'End') options[last]?.focus();
  else if (event.key === 'ArrowUp') options[index > 0 ? index - 1 : last]?.focus();
  else options[index < last ? index + 1 : 0]?.focus();
});
els.topProfileDropdown.addEventListener('focusout', (event) => {
  if (event.relatedTarget && !els.topProfileDropdown.contains(event.relatedTarget)) closeTopProfileMenu();
});
els.topProfileMenuButton.addEventListener('click', () => {
  closeTopProfileMenu();
  showView('profile');
});
els.topProfileLogoutButton.addEventListener('click', () => {
  closeTopProfileMenu();
  if (signedInForSettings()) logout();
  else activateCloudMode();
});
els.profileBackButton.addEventListener('click', () => showView('servers'));
for (const id of ['profileSwitchWorkspace', 'accountSwitchWorkspace']) {
  document.getElementById(id).addEventListener('click', (event) => {
    // The originating click is outside the switcher and would dismiss it again.
    event.stopPropagation();
    closeTopProfileMenu();
    if (state.currentView === 'team') {
      setSettingsTab('workspace');
      els.teamSelect.parentElement.querySelector('.dropdown-trigger')?.click();
    } else els.topWorkspaceButton?.click();
  });
}
els.profilePageSaveButton.addEventListener('click', saveProfileName);
els.profilePageChangePasswordButton.addEventListener('click', changeProfilePassword);
els.profilePageLogoutButton.addEventListener('click', logout);
els.topUpdateButton?.addEventListener('click', handleUpdateAction);
els.teamView.addEventListener('change', (event) => {
  const key = event.target.dataset.notificationPreference;
  if (!key) return;
  notificationProfile.preferences[key] = event.target.checked;
  notificationProfile.save();
  renderNotificationPreferences();
  renderTopUpdateAction();
  renderTopNotificationsMenu();
});

els.topNotificationsMenu.addEventListener('beforetoggle', (event) => {
  const opening = event.newState === 'open';
  els.topNotificationsButton.setAttribute('aria-expanded', String(opening));
  els.topNotificationsButton.classList.toggle('active', opening);
  clearInterval(notificationTimeTimer);
  if (!opening) {
    els.notificationList.replaceChildren();
    return;
  }
  closeTopProfileMenu();
  dropdowns.close();
  notificationFilter = 'all';
  if (notificationProfile.allows('invitations')) refreshIncomingInvites({ ifStale: true });
  renderTopNotificationsMenu();
  els.notificationList.scrollTop = 0;
  notificationTimeTimer = setInterval(renderTopNotificationsMenu, 60000);
  requestAnimationFrame(() => {
    if (els.topNotificationsMenu.matches(':popover-open') && !els.topNotificationsMenu.contains(document.activeElement)) {
      (els.notificationList.querySelector('.notification-open') || els.topNotificationsMenu.querySelector('[aria-pressed="true"]')).focus();
    }
  });
});
els.topNotificationsButton.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown') return;
  event.preventDefault();
  els.topNotificationsMenu.showPopover();
});
els.topNotificationsMenu.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.hasAttribute('data-notifications-close')) return closeTopNotificationsMenu({ focusTrigger: true });
  if (button.dataset.notificationsFilter) {
    notificationFilter = button.dataset.notificationsFilter;
    els.notificationList.scrollTop = 0;
  } else {
    const items = notificationItems();
    const id = button.closest('[data-notification-id]')?.dataset.notificationId;
    if (id) {
      const item = items.find(entry => entry.id === id);
      if (!item) return renderTopNotificationsMenu();
      if (button.dataset.notificationAction) {
        openNotification(item).catch(error => showAlert(error.message || 'Could not open this notification.'));
        return;
      }
      notificationProfile.setStatus([item], button.matches('.notification-dismiss') ? 'cleared'
        : item.status === 'read' ? 'unread' : 'read');
    } else if (button.hasAttribute('data-notifications-mark-read')) {
      notificationProfile.setStatus(items, 'read');
    } else if (button.hasAttribute('data-notifications-clear')) {
      notificationProfile.setStatus(notificationFilter === 'unread' ? items.filter(item => item.status !== 'read') : items, 'cleared');
    }
  }
  renderTopNotificationsMenu();
});
els.topNotificationsMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeTopNotificationsMenu({ focusTrigger: true });
    return;
  }
  const rows = Array.from(els.notificationList.querySelectorAll('.notification-open'));
  if (!rows.length || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const index = rows.indexOf(event.target.closest('.top-notification-item')?.querySelector('.notification-open'));
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
    : event.key === 'ArrowDown' ? index + 1 : index > 0 ? index - 1 : rows.length - 1;
  rows[next % rows.length].focus();
});
els.topNotificationsDropdown.addEventListener('focusout', (event) => {
  if (event.relatedTarget && !els.topNotificationsDropdown.contains(event.relatedTarget)) closeTopNotificationsMenu();
});

els.projectSshTab.addEventListener('click', () => setProjectTab('ssh'));
els.projectFtpTab.addEventListener('click', () => setProjectTab('ftp'));
els.editProjectButton.addEventListener('click', openEditModal);
els.deleteProjectButton.addEventListener('click', deleteCurrentProject);
els.emergencyStopButton.addEventListener('click', emergencyStop);
els.connectTerminalButton.addEventListener('click', () => {
  const session = getTerminalSession();
  const connect = session
    ? connectTerminal(state.activeProject, session, { confirmSingle: true })
    : openNewTerminalTab(null, { confirmSingle: true });
  connect.catch((error) => showAlert(error.message || 'Could not connect SSH.'));
});
els.terminalNewTabButton.addEventListener('click', () => {
  openNewTerminalTab().catch((error) => showAlert(error.message || 'Could not open a new terminal.'));
});
els.terminalTabs.addEventListener('contextmenu', (event) => {
  if (event.target.closest('[data-terminal-tab-rename-input]')) return;
  const tab = event.target.closest('[data-terminal-tab-id]');
  if (tab) showTerminalTabMenu(event, tab.dataset.terminalTabId);
});

function selectSessionTab(tab, focus = true) {
  cancelTerminalTabClick();
  if (tab.dataset.fileTabId) {
    activateFileTab(getFtpSessions().find(item => item.tabId === Number(tab.dataset.fileTabId)));
  } else {
    if (state.activeProjectTab === 'ftp') setProjectTab('ssh');
    activateTerminalTab(tab.dataset.terminalTabId, { focus });
  }
  if (!focus || tab.dataset.fileTabId) {
    requestAnimationFrame(() => els.terminalTabs.querySelector('[aria-selected="true"]')?.focus());
  }
}

els.terminalTabs.addEventListener('click', (event) => {
  const fileTab = event.target.closest('[data-file-tab-id]');
  if (fileTab) {
    cancelTerminalTabClick();
    if (event.target.closest('.terminal-tab-close')) {
      const session = getFtpSessions().find(item => item.tabId === Number(fileTab.dataset.fileTabId));
      closeFileTab(session).catch(error => showAlert(error.message || 'Could not close the file connection.'));
    } else selectSessionTab(fileTab);
    return;
  }
  const unpinButton = event.target.closest('[data-terminal-tab-unpin]');
  if (unpinButton) {
    cancelTerminalTabClick();
    toggleTerminalPin(unpinButton.dataset.terminalTabUnpin);
    return;
  }
  const closeButton = event.target.closest('[data-terminal-tab-close]');
  if (closeButton) {
    cancelTerminalTabClick();
    closeTerminalTab(closeButton.dataset.terminalTabClose).catch((error) => showAlert(error.message || 'Could not close the terminal.'));
    return;
  }
  const tabButton = event.target.closest('[data-terminal-tab-select]');
  if (!tabButton) return;
  if (event.detail > 1) {
    cancelTerminalTabClick();
    return;
  }
  const tab = tabButton.closest('.terminal-tab');
  cancelTerminalTabClick();
  if (event.detail === 0 || state.activeProjectTab === 'ftp') {
    selectSessionTab(tab);
    return;
  }
  const tabId = tab.dataset.terminalTabId;
  terminalTabClickTimer = setTimeout(() => {
    terminalTabClickTimer = null;
    if (state.activeProjectTab === 'ssh') activateTerminalTab(tabId);
  }, 180);
});
els.terminalTabs.addEventListener('dblclick', (event) => {
  const renameTarget = event.target.closest('[data-terminal-tab-rename], [data-terminal-tab-select]');
  if (!renameTarget) return;
  cancelTerminalTabClick();
  event.preventDefault();
  event.stopPropagation();
  startTerminalTabRename(renameTarget.dataset.terminalTabRename || renameTarget.dataset.terminalTabSelect);
});
els.terminalTabs.addEventListener('keydown', (event) => {
  if (event.target.matches('[data-terminal-tab-rename-input]')) {
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      finishTerminalTabRename(event.target.dataset.terminalTabRenameInput, event.target.textContent, { save: event.key === 'Enter' });
    }
    return;
  }
  if (event.key === 'F2' && event.target.matches('[data-terminal-tab-select]')) {
    event.preventDefault();
    startTerminalTabRename(event.target.dataset.terminalTabSelect);
    return;
  }
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = Array.from(els.terminalTabs.querySelectorAll('.terminal-tab'));
  const currentTab = event.target.closest('.terminal-tab');
  const currentIndex = Math.max(0, tabs.indexOf(currentTab));
  let nextIndex = currentIndex;
  if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
  if (event.key === 'Home') nextIndex = 0;
  if (event.key === 'End') nextIndex = tabs.length - 1;
  if (!tabs[nextIndex]) return;
  event.preventDefault();
  selectSessionTab(tabs[nextIndex], false);
});
els.terminalTabs.addEventListener('focusout', (event) => {
  const renameLabel = event.target.closest('[data-terminal-tab-rename-input]');
  if (renameLabel) finishTerminalTabRename(renameLabel.dataset.terminalTabRenameInput, renameLabel.textContent);
});
els.connectRdpButton.addEventListener('click', () => {
  // Reopening an idle desktop tab must still confirm a switch from another live desktop.
  if (state.rdpSessionId && state.rdpProjectId !== state.activeProject?.id) {
    return connectPickedHost(state.activeProject.id);
  }
  return connectRdp();
});
els.vncDisplaySelector?.addEventListener('click', (event) => {
  const option = event.target.closest('[data-vnc-display-id]');
  if (!option || !activeRdpClient?.selectDisplay(option.dataset.vncDisplayId)) return;
});
els.rdpHeaderFullscreenButton.addEventListener('click', () => toggleRdpFullscreen().catch((error) => showAlert(error.message || 'Could not change full view.')));
els.rdpFullscreenButton.addEventListener('click', () => toggleRdpFullscreen().catch((error) => showAlert(error.message || 'Could not change full view.')));
els.disconnectTerminalButton.addEventListener('click', () => {
  if (isRdpProject()) disconnectRdp().catch((error) => showAlert(error.message || 'Could not disconnect VNC.'));
  else disconnectTerminal().catch((error) => showAlert(error.message || 'Could not disconnect SSH.'));
});

function setDirectoryRailCollapsed(collapsed, { persist = true } = {}) {
  els.sshWorkspace.classList.toggle('directory-rail-collapsed', collapsed);
  els.sshWorkspace.classList.toggle('directory-rail-expanded', !collapsed);
  els.directoryRailToggle.setAttribute('aria-expanded', String(!collapsed));
  if (collapsed) els.sshWorkspace.classList.remove('dock-full');
  syncTerminalTools();
  if (persist && window.innerWidth > 1180) localStorage.setItem('deployerx-script-rail-collapsed', String(collapsed));
}

let directoryRailWasCompact = window.innerWidth <= 1180;
let compactDirectoryRailOpen = false;
function syncDirectoryRail() {
  const allowed = state.setup.mode !== 'local' || activeWorkspaceCanUseServer('server.files.read') || activeWorkspaceCanUseServer('server.monitor');
  const available = Boolean(allowed && state.terminalConnected && state.activeTerminalSessionId && !isRdpProject());
  els.directoryRailToggle.classList.toggle('hidden', !available);
  if (!available) compactDirectoryRailOpen = false;
  const collapsed = window.innerWidth <= 1180
    ? !compactDirectoryRailOpen
    : localStorage.getItem('deployerx-script-rail-collapsed') === 'true';
  setDirectoryRailCollapsed(!available || collapsed, { persist: false });
}

function syncResponsivePanels({ initial = false } = {}) {
  const isCompact = window.innerWidth <= 1180;
  if (initial || isCompact !== directoryRailWasCompact) {
    compactDirectoryRailOpen = false;
    syncDirectoryRail();
  }
  directoryRailWasCompact = isCompact;
}
syncResponsivePanels({ initial: true });
window.addEventListener('resize', () => {
  syncResponsivePanels();
  requestAnimationFrame(fitTerminal);
});
els.directoryRailToggle.addEventListener('click', () => {
  if (!state.terminalConnected) return;
  const shouldCollapse = !els.sshWorkspace.classList.contains('directory-rail-collapsed');
  if (window.innerWidth <= 1180) compactDirectoryRailOpen = !shouldCollapse;
  setDirectoryRailCollapsed(shouldCollapse);
  requestAnimationFrame(fitTerminal);
});
els.sshDirectoryPath.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  openSshDirectoryPath(els.sshDirectoryPath.value).catch((error) => showAlert(error.message || 'Could not open remote folder.'));
});
els.sshDirectoryUpButton.addEventListener('click', () => {
  const session = getTerminalSession();
  const parentPath = session?.directoryParentPath || parentFtpPath(session?.currentDirectory || '/');
  openSshDirectoryPath(parentPath).catch((error) => showAlert(error.message || 'Could not open parent directory.'));
});
els.sshDirectoryRefreshButton.addEventListener('click', () => {
  refreshSshDirectory().catch((error) => showAlert(error.message || 'Could not refresh remote folder.'));
});
els.sshDirectoryDownloadButton.addEventListener('click', () => {
  const session = getTerminalSession();
  const entry = selectedSshDirectoryEntry(session);
  if (!entry) return;
  downloadSshDirectoryEntry(entry).catch((error) => showAlert(error.message || 'Could not download remote item.'));
});
els.sshDirectoryList.addEventListener('contextmenu', (event) => {
  if (event.target.closest('.ssh-directory-row')) return;
  showSshDirectoryContextMenu(event);
});
els.sshEditorBackButton.addEventListener('click', async () => {
  if ((state.sshEditor.dirty || state.sshEditor.saving) && !await finishSshEditorChanges()) return;
  if (state.currentView !== 'ssh-file') return;
  showView('project');
  setProjectTab('ssh');
  requestAnimationFrame(fitTerminal);
});
els.sshEditorSaveButton.addEventListener('click', () => saveSshEditorFile().catch(() => {}));
els.sshEditorDownloadButton.addEventListener('click', () => {
  downloadSshFile({
    sessionId: state.sshEditor.sessionId,
    path: state.sshEditor.path,
    name: remoteShellBaseName(state.sshEditor.path)
  }).catch((error) => showAlert(error.message || 'Could not download remote file.'));
});
els.sshEditorTextarea.addEventListener('input', markSshEditorDirty);
els.sshUploadButton.addEventListener('click', () =>
  uploadFileToCurrentSshPath().catch((error) => showAlert(error.message || 'Could not upload file.'))
);
els.sshUploadCancelButton.addEventListener('click', () =>
  cancelCurrentSshUpload().catch((error) => showAlert(error.message || 'Could not cancel upload.'))
);
els.connectFtpButton.addEventListener('click', connectFtp);
els.disconnectFtpButton.addEventListener('click', () => {
  disconnectFtp().catch((error) => showAlert(error.message || 'Could not disconnect this file session.'));
});
els.ftpLocalBackButton.addEventListener('click', () => goLocalFtpHistory(-1).catch((error) => showAlert(error.message || 'Could not go back.')));
els.ftpLocalForwardButton.addEventListener('click', () => goLocalFtpHistory(1).catch((error) => showAlert(error.message || 'Could not go forward.')));
els.ftpLocalPathPickerButton.addEventListener('click', () => chooseLocalFtpPath().catch((error) => showAlert(error.message || 'Could not choose local folder.')));
els.ftpLocalPathInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  openLocalFtpPath(els.ftpLocalPathInput.value, { pushHistory: true }).catch((error) => showAlert(error.message || 'Could not open local path.'));
});
els.ftpLocalFilter.addEventListener('input', () => {
  state.ftpLocalFilter = els.ftpLocalFilter.value;
  renderFtpBrowser();
});
els.ftpLocalFileList.addEventListener('contextmenu', (event) => {
  if (event.target.closest('.ftp-row')) return;
  showFtpContextMenu(event, 'local');
});
els.ftpRemoteFilter.addEventListener('input', () => {
  state.ftpRemoteFilter = els.ftpRemoteFilter.value;
  renderFtpBrowser();
});
els.ftpBackButton.addEventListener('click', () => goFtpHistory(-1).catch((error) => showAlert(error.message || 'Could not go back.')));
els.ftpForwardButton.addEventListener('click', () => goFtpHistory(1).catch((error) => showAlert(error.message || 'Could not go forward.')));
els.ftpPathInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  openFtpPath(els.ftpPathInput.value, { pushHistory: true }).catch((error) => showAlert(error.message || 'Could not open path.'));
});
els.ftpFileList.addEventListener('contextmenu', (event) => {
  if (event.target.closest('.ftp-row')) return;
  showFtpContextMenu(event, 'remote');
});
els.ftpLocalBrowser.addEventListener('dragenter', handleFtpLocalDragEnter);
els.ftpLocalBrowser.addEventListener('dragover', handleFtpLocalDragOver);
els.ftpLocalBrowser.addEventListener('dragleave', handleFtpLocalDragLeave);
els.ftpLocalBrowser.addEventListener('drop', (event) => {
  handleFtpLocalDrop(event).catch((error) => showAlert(error.message || 'Could not download dropped items.'));
});
els.ftpRemoteBrowser.addEventListener('dragenter', handleFtpRemoteDragEnter);
els.ftpRemoteBrowser.addEventListener('dragover', handleFtpRemoteDragOver);
els.ftpRemoteBrowser.addEventListener('dragleave', handleFtpRemoteDragLeave);
els.ftpRemoteBrowser.addEventListener('drop', (event) => {
  handleFtpRemoteDrop(event).catch((error) => showAlert(error.message || 'Could not upload dropped items.'));
});
document.addEventListener('click', (event) => {
  if (!els.ftpContextMenu || els.ftpContextMenu.contains(event.target)) return;
  hideFtpContextMenu();
});
els.ftpContextMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    hostLibrary.menuTrigger?.focus({ preventScroll: true });
    els.terminalTabs.querySelector('[aria-expanded="true"]')?.focus({ preventScroll: true });
    return hideFtpContextMenu();
  }
  if (event.key === 'Tab') {
    hostLibrary.menuTrigger?.focus({ preventScroll: true });
    return hideFtpContextMenu();
  }
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const items = Array.from(els.ftpContextMenu.querySelectorAll('button:enabled'));
  const index = items.indexOf(event.target);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
  items[next]?.focus();
});
els.terminalTabs.addEventListener('scroll', () => {
  if (els.terminalTabs.querySelector('[aria-expanded="true"]')) hideFtpContextMenu();
});
document.addEventListener('dragend', resetFtpDropState);
document.addEventListener('dragover', (event) => {
  if (hasDraggedFiles(event.dataTransfer)) event.preventDefault();
});
document.addEventListener('drop', (event) => {
  if (hasDraggedFiles(event.dataTransfer)) event.preventDefault();
  resetFtpDropState();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  hideFtpContextMenu();
});
els.logoutButton.addEventListener('click', logout);
els.teamSelect.addEventListener('change', () => {
  els.switchTeamButton.disabled = !els.teamSelect.value || els.teamSelect.value === state.teams.activeTeamId;
});
els.switchTeamButton.addEventListener('click', switchTeam);
els.topWorkspaceSelect.addEventListener('change', () => {
  switchWorkspace(els.topWorkspaceSelect.value, els.topWorkspaceButton);
});
document.addEventListener('click', (event) => {
  if (!els.topProfileDropdown.contains(event.target)) closeTopProfileMenu();
});
els.openCreateTeamButton.addEventListener('click', () => {
  els.createTeamName.value = '';
  setModalVisible(true, els.createTeamModal);
  els.createTeamName.focus();
});
els.addWorkspaceUserButton.addEventListener('click', openAddWorkspaceUserModal);
els.workspaceRoleFilter.addEventListener('change', filterWorkspaceUsers);
document.getElementById('workspaceMemberSearch').addEventListener('input', filterWorkspaceUsers);
els.workspaceInvitesButton.addEventListener('click', openWorkspaceInvitesModal);
document.getElementById('workspaceAccessUsers').addEventListener('click', () => setSettingsTab('members'));
document.getElementById('workspaceAccessInvites').addEventListener('click', openWorkspaceInvitesModal);
els.workspaceInvitesCloseButton.addEventListener('click', closeWorkspaceInvitesModal);
els.workspaceInvitesDoneButton.addEventListener('click', closeWorkspaceInvitesModal);
els.workspaceInvitesReceivedTab.addEventListener('click', () => setWorkspaceInvitesTab('received'));
els.workspaceInvitesSentTab.addEventListener('click', () => setWorkspaceInvitesTab('sent'));
els.workspaceInvitesModal.addEventListener('click', (event) => {
  if (event.target === els.workspaceInvitesModal || event.target.classList.contains('modal-backdrop')) closeWorkspaceInvitesModal();
});
for (const [modal, cancel] of [
  [els.projectModal, els.projectModalCancelButton],
  [els.serverGroupModal, els.serverGroupCancelButton],
  [els.createTeamModal, els.createTeamCancelButton],
  [els.exportPickerModal, els.exportPickerCancelButton],
  [els.addWorkspaceUserModal, els.addWorkspaceUserCancelButton],
  [els.workspaceInvitesModal, els.workspaceInvitesCloseButton]
]) {
  modal.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) cancel.click();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = modalFocusableElements(modal);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (first && document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  });
}

els.workspaceInvitesModal.addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || !event.target.matches('[role="tab"]')) return;
  event.preventDefault();
  const nextTab = event.target === els.workspaceInvitesReceivedTab && !els.workspaceInvitesSentTab.disabled ? 'sent' : 'received';
  setWorkspaceInvitesTab(nextTab);
  (nextTab === 'sent' ? els.workspaceInvitesSentTab : els.workspaceInvitesReceivedTab).focus();
});
els.addWorkspaceUserForm.addEventListener('submit', submitAddWorkspaceUser);
els.addWorkspaceUserCloseButton.addEventListener('click', closeAddWorkspaceUserModal);
els.addWorkspaceUserCancelButton.addEventListener('click', closeAddWorkspaceUserModal);
els.addWorkspaceUserBackButton.addEventListener('click', () => setAddWorkspaceUserStep(addWorkspaceUserStep - 1));
els.addWorkspaceUserNextButton.addEventListener('click', () => {
  try {
    validateAddWorkspaceUserStep();
    setAddWorkspaceUserStep(addWorkspaceUserStep + 1);
  } catch (error) {
    showAddWorkspaceUserError(error.message);
  }
});
[els.addWorkspaceUserMethodInvite, els.addWorkspaceUserMethodCreate].forEach((input) => input.addEventListener('change', updateAddWorkspaceUserMethodFields));
els.addWorkspaceUserRole.addEventListener('change', () => resetWorkspacePermissionInputs(els.addWorkspaceUserPermissions, els.addWorkspaceUserRole.value, 'add-user'));
els.addWorkspaceUserAllModules.addEventListener('change', () => syncWorkspaceScopeAll(els.addWorkspaceUserAllModules, els.addWorkspaceUserModules));
els.addWorkspaceUserAllServers.addEventListener('change', () => syncWorkspaceScopeAll(els.addWorkspaceUserAllServers, els.addWorkspaceUserServers));
els.addWorkspaceUserModal.addEventListener('click', (event) => {
  if (event.target === els.addWorkspaceUserModal || event.target.classList.contains('modal-backdrop')) closeAddWorkspaceUserModal();
});
els.importLocalToCloudButton.addEventListener('click', importLocalToCloud);
els.createTeamForm.addEventListener('submit', createTeam);
els.createTeamCloseButton.addEventListener('click', () => setModalVisible(false, els.createTeamModal));
els.createTeamCancelButton.addEventListener('click', () => setModalVisible(false, els.createTeamModal));
els.createTeamModal.addEventListener('click', (event) => {
  if (event.target === els.createTeamModal || event.target.classList.contains('modal-backdrop')) setModalVisible(false, els.createTeamModal);
});

els.projectModalForm.addEventListener('submit', commitModalProject);
els.exportPickerForm.addEventListener('submit', confirmExportPicker);
els.projectModalCloseButton.addEventListener('click', () => setModalVisible(false, els.projectModal));
els.projectModalCancelButton.addEventListener('click', () => setModalVisible(false, els.projectModal));
els.projectModalBackButton.addEventListener('click', () => navigateProjectModalStep(state.modalStep - 1));
els.projectModalNextButton.addEventListener('click', () => navigateProjectModalStep(state.modalStep + 1));
els.projectModalStepButtons.forEach((button) => {
  button.addEventListener('click', () => navigateProjectModalStep(Number(button.dataset.projectStepButton)));
});
els.modalServerType.addEventListener('change', () => {
  updateModalConnectionMode();
  setProjectModalStep(state.modalStep, { focus: false });
});
els.modalWindowsProtocolControl?.addEventListener('click', (event) => {
  const option = event.target.closest('[data-windows-protocol]');
  if (!option) return;
  setModalWindowsProtocol(option.dataset.windowsProtocol, { resetPort: true });
  setProjectModalStep(state.modalStep, { focus: false });
});
els.modalProxyMode?.addEventListener('change', () => {
  els.modalProxyMode.setCustomValidity('');
  renderModalProxyFields();
});
els.modalProxyVpnProfile?.addEventListener('change', () => els.modalProxyVpnProfile.setCustomValidity(''));
els.modalRefreshVpnProfilesButton?.addEventListener('click', () => {
  loadWindowsVpnProfiles({ preferredProfile: els.modalProxyVpnProfile?.value || state.modalDraft.proxy?.windowsVpnProfile || '' }).catch((error) => {
    showAlert(error.message || 'Could not load Windows VPN profiles.');
  });
});
[els.modalProxyHost, els.modalProxyPort, els.modalProxyUsername, els.modalProxyPassword].filter(Boolean).forEach((field) => {
  field.addEventListener('input', () => field.setCustomValidity(''));
});
els.terminalUserPromptForm.addEventListener('submit', submitTerminalUserPrompt);
els.terminalUserPromptCloseButton.addEventListener('click', () => closeTerminalUserPrompt(null));
els.terminalUserPromptCancelButton.addEventListener('click', () => closeTerminalUserPrompt(null));
els.terminalUserPromptModal.addEventListener('click', (event) => {
  if (event.target === els.terminalUserPromptModal || event.target.classList.contains('modal-backdrop')) closeTerminalUserPrompt(null);
});
els.terminalUserPromptModal.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeTerminalUserPrompt(null);
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = [
    ...els.terminalUserPromptModal.querySelectorAll('button:not(:disabled), input:not(:disabled)')
  ].filter((element) => element.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
els.exportPickerCloseButton.addEventListener('click', closeExportPicker);
els.exportPickerCancelButton.addEventListener('click', closeExportPicker);
els.exportPickerSearch.addEventListener('input', renderExportPicker);
els.exportPickerSelectAll.addEventListener('change', toggleExportPickerSelectAll);
els.confirmModalCancelButton.addEventListener('click', () => answerConfirmation(false));
els.confirmModalConfirmButton.addEventListener('click', () => answerConfirmation(true));
els.confirmModal.addEventListener('cancel', event => {
  event.preventDefault();
  answerConfirmation(false);
});
els.confirmModal.addEventListener('click', event => {
  if (event.target !== els.confirmModal) return;
  const { left, right, top, bottom } = els.confirmModal.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) answerConfirmation(false);
});
els.confirmModal.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    answerConfirmation(false);
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = [els.confirmModalCancelButton, els.confirmModalConfirmButton].filter((button) => !button.disabled);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
els.serverGroupForm.addEventListener('submit', (event) => {
  saveServerGroupFromModal(event).catch((error) => showAlert(error.message || 'Could not save the group.'));
});
els.serverGroupName.addEventListener('input', () => els.serverGroupName.setCustomValidity(''));
els.serverGroupCloseButton.addEventListener('click', closeServerGroupModal);
els.serverGroupCancelButton.addEventListener('click', closeServerGroupModal);
els.serverGroupModal.addEventListener('click', (event) => {
  if (event.target === els.serverGroupModal || event.target.classList.contains('modal-backdrop')) closeServerGroupModal();
});
els.modalSshUserTabs.addEventListener('click', (event) => {
  const button = event.target.closest('[data-ssh-user-id]');
  if (button) selectModalSshUser(button.dataset.sshUserId);
});
els.modalSshUserTabs.addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const buttons = Array.from(els.modalSshUserTabs.querySelectorAll('[data-ssh-user-id]'));
  const currentIndex = buttons.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % buttons.length;
  if (event.key === 'Home') nextIndex = 0;
  if (event.key === 'End') nextIndex = buttons.length - 1;
  event.preventDefault();
  buttons[nextIndex]?.click();
  requestAnimationFrame(() => els.modalSshUserTabs.querySelector('[tabindex="0"]')?.focus());
});
els.modalSshHost.addEventListener('input', () => els.modalSshHost.setCustomValidity(''));
els.modalAddSshUserButton.addEventListener('click', addModalSshUser);
els.modalRemoveSshUserButton.addEventListener('click', removeActiveModalSshUser);
els.modalDefaultSshUserButton.addEventListener('click', makeActiveModalSshUserDefault);
els.modalSshUsername.addEventListener('input', () => {
  els.modalSshUsername.setCustomValidity('');
  saveActiveModalSshUser();
  renderModalSshUsers();
});
els.modalSshPassword.addEventListener('input', () => els.modalSshPassword.setCustomValidity(''));
els.modalPrivateKey.addEventListener('input', () => els.modalPrivateKey.setCustomValidity(''));
els.modalFtpUserTabs.addEventListener('click', (event) => {
  const button = event.target.closest('[data-ftp-user-id]');
  if (button) selectModalFtpUser(button.dataset.ftpUserId);
});
els.modalFtpUserTabs.addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const buttons = Array.from(els.modalFtpUserTabs.querySelectorAll('[data-ftp-user-id]'));
  const currentIndex = buttons.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % buttons.length;
  if (event.key === 'Home') nextIndex = 0;
  if (event.key === 'End') nextIndex = buttons.length - 1;
  event.preventDefault();
  buttons[nextIndex]?.click();
  requestAnimationFrame(() => els.modalFtpUserTabs.querySelector('[tabindex="0"]')?.focus());
});
els.modalAddFtpUserButton.addEventListener('click', addModalFtpUser);
els.modalRemoveFtpUserButton.addEventListener('click', removeActiveModalFtpUser);
els.modalDefaultFtpUserButton.addEventListener('click', makeActiveModalFtpUserDefault);
els.modalFtpUsername.addEventListener('input', () => {
  els.modalFtpUsername.setCustomValidity('');
  saveActiveModalFtpUser();
  renderModalFtpUsers();
});
els.modalFtpPassword.addEventListener('input', () => {
  els.modalFtpPassword.setCustomValidity('');
  saveActiveModalFtpUser();
});
els.modalAuthType.addEventListener('change', () => {
  clearModalSshUserValidity();
  updateAuthFields();
  saveActiveModalSshUser();
});
els.modalSelectKeyButton.addEventListener('click', async () => {
  const privateKey = await window.deployerx.selectKey();
  if (privateKey) {
    els.modalPrivateKey.value = privateKey;
    els.modalPrivateKey.setCustomValidity('');
    saveActiveModalSshUser();
  }
});

window.deployerx?.onAppUpdateEvent?.((update) => {
  applyAppUpdateState(update, { announce: true });
});
function handleDesktopEvent(protocol, event) {
  if (event.type !== 'proxy-error' || state.rdpProtocol !== protocol || state.rdpSessionId !== event.sessionId) return;
  failDesktopConnection(event.message || `The local ${protocol.toUpperCase()} transport failed.`);
}

window.deployerx?.onVncEvent?.((event) => handleDesktopEvent('vnc', event));
window.deployerx?.onRdpEvent?.((event) => handleDesktopEvent('rdp', event));

window.deployerx?.onVncFullscreenChanged?.((enabled) => applyRdpFullscreen(enabled));
window.deployerx?.onServerMonitoringFullscreenChanged?.((enabled) => applyServerMonitoringFullscreen(enabled));

function mcpTerminalSession(event) {
  const projectId = String(event.projectId || '');
  if (!projectId || !event.sessionId) return null;
  const opening = event.type === 'connecting';
  const tabs = getTerminalTabs(projectId) || (opening ? (state.terminalSessions[projectId] = []) : null);
  const current = tabs?.find(item => item.mcpSessionId === event.sessionId);
  if (current || !opening) return current;

  // The host stays open with its transcript between MCP commands.
  state.openServerIds.add(projectId);
  // Keep a transcript for sequential runs, but never mix concurrent output.
  const agents = tabs.filter(item => item.readOnly);
  let session = agents.find(item => !item.mcpSessionId);
  if (!session) {
    let number = 1;
    while (agents.some(item => item.agentNumber === number)) number++;
    session = blankTerminalSession(projectId, {
      tabId: `mcp-terminal-${event.sessionId}`,
      label: number === 1 ? 'MCP Agent' : `MCP Agent ${number}`
    });
    session.agentNumber = number;
    session.output = `MCP Agent activity on ${event.projectName || 'host'}\r\n`;
    session.readOnly = true;
    tabs.push(session);
  }
  // Interactive SSH input, resize, uploads and monitoring use sessionId only.
  session.mcpSessionId = event.sessionId;
  session.sshUsername = event.payload?.username || '';
  session.status = 'Connecting MCP agent…';
  return session;
}

window.deployerx?.onMcpTerminalEvent?.((event) => {
  // SFTP and metrics tools open a connection without a terminal session.
  if (event.type === 'connected') {
    notificationProfile.recordMcpConnection(event.projectId, event.payload.protocol);
    renderTopNotificationsMenu();
    return;
  }
  const session = mcpTerminalSession(event);
  if (!session) return;
  if (event.type === 'started') {
    session.status = 'MCP command running';
    if (!event.payload?.reusedConnection) {
      notificationProfile.recordMcpConnection(session.projectId, 'SSH');
      renderTopNotificationsMenu();
    }
  }
  if (event.type === 'log' || event.type === 'error') {
    appendTerminalSessionOutput(session, String(event.payload || ''));
    return;
  }
  if (event.type === 'completed') {
    session.mcpSessionId = null;
    session.status = `MCP command finished (${event.payload?.exitCode ?? 'unknown'})`;
  }
  if (event.type === 'failed') {
    session.mcpSessionId = null;
    session.status = 'MCP command failed';
    appendTerminalSessionOutput(session, `\r\n${String(event.payload || 'MCP command failed.')}\r\n`);
  }
  if (isVisibleTerminalSession(session)) updateTerminalStatus(session.status, false);
  else {
    renderTerminalTabs(session.projectId);
    if (event.type !== 'started') renderProjects();
  }
});

window.deployerx?.onTerminalEvent?.(async (event) => {
  const terminalSession = getTerminalSessionById(event.sessionId);
  if (!terminalSession) return;

  if (event.type === 'connected') {
    terminalSession.connected = true;
    if (isVisibleTerminalSession(terminalSession)) renderDetailsSummary(state.activeProject, terminalSession);
    setTerminalSessionStatus(terminalSession, terminalSession.sshUsername ? `Connected as ${terminalSession.sshUsername}` : 'Connected', true);
    if (isVisibleTerminalSession(terminalSession)) restoreTerminalInteraction();
    ensureTerminalHomeDirectory(event.sessionId).catch(() => {});
    if (terminalSession.pendingInput) {
      trackTerminalInputChunk(terminalSession.pendingInput, event.sessionId);
      window.deployerx.sendTerminalInput({
        sessionId: event.sessionId,
        input: terminalSession.pendingInput
      });
      terminalSession.pendingInput = '';
      terminalSession.startupDirectory = '';
      if (isVisibleTerminalSession(terminalSession)) state.pendingTerminalInput = '';
    }
    if (state.currentView === 'server-monitoring') {
      const project = state.projects.find((item) => String(item.id) === String(terminalSession.projectId));
      const monitoring = state.serverMonitoring.entries[String(terminalSession.projectId)];
      if (project && monitoring && !monitoring.sessionId) await startServerMonitoringForProject(project, terminalSession);
    }
  }
  if (event.type === 'upload-started') {
    setTerminalUploadState(terminalSession, {
      active: true,
      fileName: event.payload?.fileName || '',
      remotePath: event.payload?.remotePath || '',
      transferredBytes: 0,
      totalBytes: Number(event.payload?.totalBytes || 0),
      percent: 0
    });
  }
  if (event.type === 'upload-progress') {
    setTerminalUploadState(terminalSession, {
      active: true,
      fileName: event.payload?.fileName || terminalSession.upload?.fileName || '',
      remotePath: event.payload?.remotePath || terminalSession.upload?.remotePath || '',
      transferredBytes: Number(event.payload?.transferredBytes || 0),
      totalBytes: Number(event.payload?.totalBytes || 0),
      percent: Number(event.payload?.percent || 0)
    });
  }
  if (event.type === 'upload-complete') {
    recordActivity(terminalSession.projectId, 'SSH', 'Upload completed');
    if (state.currentView === 'dashboard') renderRecentActivity();
    setTerminalUploadState(terminalSession, blankTerminalUploadState());
    refreshSshDirectory(terminalSession).catch(() => {});
    showToast(`Uploaded ${event.payload?.fileName || 'file'} to ${event.payload?.remotePath || 'remote folder'}`, { category: 'transfers' });
  }
  if (event.type === 'log') handleTerminalData(event.payload, terminalSession);
  if (event.type === 'error') handleTerminalData(event.payload, terminalSession);
  if (event.type === 'failed' || event.type === 'closed') {
    const payloadMessage = typeof event.payload === 'object'
      ? event.payload?.message || event.payload?.error
      : event.payload;
    const detail = String(payloadMessage || (event.type === 'failed' ? 'SSH connection failed without a diagnostic message.' : 'Terminal closed.')).trim();
    const message = event.type === 'failed' ? `[SSH connection error] ${detail}\n` : `${detail}\n`;
    terminalSession.connectionFailed = event.type === 'failed';
    if (terminalSession.connectionFailed) {
      recordActivity(terminalSession.projectId, 'SSH', 'Connection failed');
      showSshConnectionError(terminalSession, detail);
    }
    appendTerminalSessionOutput(terminalSession, `\r\n${message.replace(/\n/g, '\r\n')}`);
    appendTerminalOutputBuffer(message, terminalSession);
    const closedSessionId = terminalSession.sessionId;
    terminalSession.sessionId = null;
    terminalSession.connected = false;
    terminalSession.pendingInput = '';
    terminalSession.commandBuffer = '';
    terminalSession.pendingDirectoryCandidate = '';
    terminalSession.awaitingPwd = false;
    terminalSession.directoryMarkerBuffer = '';
    terminalSession.directoryPromptMarkerSeen = false;
    terminalSession.upload = blankTerminalUploadState();
    if (state.sshEditor.sessionId === event.sessionId) {
      clearTimeout(sshEditorAutosaveTimer);
      state.sshEditor.saving = false;
      els.sshEditorStatus.textContent = 'SSH disconnected';
      els.sshEditorSaveButton.disabled = true;
      els.sshEditorDownloadButton.disabled = true;
    }
    removeTerminalSessionRegistration(closedSessionId);
    if (isVisibleTerminalSession(terminalSession)) renderDetailsSummary(state.activeProject, terminalSession);
    setTerminalSessionStatus(terminalSession, event.type === 'failed' ? 'Connection failed' : 'Disconnected', false);
    const monitoring = state.serverMonitoring.entries[String(terminalSession.projectId)];
    if (monitoring) renderServerMonitoring();
  }
});

window.deployerx?.onServerMonitoringEvent?.((event) => handleServerMonitoringEvent(event));

let terminalKeyboardSelection = null;
initializeTerminalWorkspace();
let terminalTabClickTimer = null;

function cancelTerminalTabClick() {
  if (terminalTabClickTimer === null) return;
  clearTimeout(terminalTabClickTimer);
  terminalTabClickTimer = null;
}

function terminalCursorOffset() {
  const buffer = terminal.buffer.active;
  return (buffer.baseY + buffer.cursorY) * terminal.cols + buffer.cursorX;
}

function updateTerminalKeyboardSelection(key) {
  const buffer = terminal.buffer.active;
  const maximumOffset = Math.max(0, buffer.length * terminal.cols);
  if (!terminalKeyboardSelection) {
    const cursorOffset = terminalCursorOffset();
    terminalKeyboardSelection = { anchor: cursorOffset, focus: cursorOffset };
  }

  const selection = terminalKeyboardSelection;
  const currentRow = Math.floor(selection.focus / terminal.cols);
  switch (key) {
    case 'ArrowLeft':
      selection.focus -= 1;
      break;
    case 'ArrowRight':
      selection.focus += 1;
      break;
    case 'ArrowUp':
      selection.focus -= terminal.cols;
      break;
    case 'ArrowDown':
      selection.focus += terminal.cols;
      break;
    case 'Home':
      selection.focus = currentRow * terminal.cols;
      break;
    case 'End':
      selection.focus = Math.min((currentRow + 1) * terminal.cols, maximumOffset);
      break;
    case 'PageUp':
      selection.focus -= terminal.rows * terminal.cols;
      break;
    case 'PageDown':
      selection.focus += terminal.rows * terminal.cols;
      break;
    default:
      return false;
  }

  selection.focus = Math.max(0, Math.min(selection.focus, maximumOffset));
  const start = Math.min(selection.anchor, selection.focus);
  const length = Math.abs(selection.focus - selection.anchor);
  if (!length) {
    terminal.clearSelection();
    return true;
  }

  terminal.select(start % terminal.cols, Math.floor(start / terminal.cols), length);
  const focusRow = Math.floor(selection.focus / terminal.cols);
  if (focusRow < buffer.viewportY || focusRow >= buffer.viewportY + terminal.rows) {
    terminal.scrollToLine(Math.max(0, focusRow - Math.floor(terminal.rows / 2)));
  }
  return true;
}

function consumeTerminalKeyboardEvent(event) {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
}

function handleTerminalKeyboardShortcut(event) {
  if (event.type !== 'keydown') return false;
  const key = event.key || '';
  const normalizedKey = key.toLowerCase();
  const primaryModifier = event.ctrlKey || event.metaKey;
  const isCopyShortcut =
    (primaryModifier && normalizedKey === 'c') ||
    (event.ctrlKey && (key === 'Insert' || event.code === 'Insert'));
  const isPasteShortcut =
    (primaryModifier && normalizedKey === 'v') ||
    (event.shiftKey && (key === 'Insert' || event.code === 'Insert'));

  if (primaryModifier && event.shiftKey && normalizedKey === 'f') {
    toggleTerminalSearch(true);
    consumeTerminalKeyboardEvent(event);
    return true;
  }
  if (isCopyShortcut) {
    const selection = terminal.getSelection();
    // Plain Ctrl+C without a selection remains SIGINT for the remote shell.
    if (!selection && primaryModifier && normalizedKey === 'c' && !event.shiftKey) {
      terminalKeyboardSelection = null;
      return false;
    }
    if (selection) window.deployerx.writeClipboard(selection);
    consumeTerminalKeyboardEvent(event);
    return true;
  }

  if (isPasteShortcut) {
    const clipboardText = window.deployerx.readClipboard();
    if (clipboardText) terminal.paste(clipboardText);
    terminalKeyboardSelection = null;
    consumeTerminalKeyboardEvent(event);
    return true;
  }

  if (event.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(key)) {
    updateTerminalKeyboardSelection(key);
    consumeTerminalKeyboardEvent(event);
    return true;
  }

  terminalKeyboardSelection = null;
  return false;
}

function bindTerminalPane({ terminal, terminalWriteQueue, session }) {
  terminal.attachCustomKeyEventHandler(event => !handleTerminalKeyboardShortcut(event));
  terminal.onData(data => {
    const outputSession = terminalWriteQueue[0]?.session;
    if (isTerminalProtocolResponse(data) && outputSession) {
      if (!outputSession.readOnly && outputSession.connected && outputSession.sessionId === terminalWriteQueue[0].id) {
        sendTerminalInput(data, outputSession.sessionId).catch(() => {});
      }
      return;
    }
    if (!session?.sessionId || session.readOnly || !isVisibleTerminalSession(session)) return;
    sendTerminalInput(data, session.sessionId).catch(error => appendLog(error.message, 'error'));
  });
  terminal.onResize(({ cols, rows }) => {
    if (!session?.sessionId || session.readOnly) return;
    window.deployerx.resizeTerminal({ sessionId: session.sessionId, cols, rows })?.catch(() => {});
  });
}
els.terminal.addEventListener('wheel', terminalFonts.zoom, { capture: true, passive: false });
window.addEventListener('resize', () => {
  fitTerminal();
  syncRdpSize();
});
new ResizeObserver(() => fitTerminal()).observe(els.terminal);
new ResizeObserver(() => syncRdpSize()).observe(els.rdpViewport);

collaboration.initialize();
initializeHostLibrary();
workspaceSearch.initialize();
initializeFileWorkspace();
initializeSecretVisibilityToggles();
systemThemeQuery.addEventListener('change', () => {
  if (!themePreference) applyTheme('', { persist: false, announce: false });
});
applyTheme(themePreference, { persist: false, announce: false });
startWorkspaceAutoRefresh();
showView('servers');
initializeApp().catch((error) => {
  showAlert(error.message || 'Could not initialize DeployerX.');
  setSetupVisibility(true);
  showAuthPanel();
});
