const THEME_STORAGE_KEY = 'deployerx.theme';
const THEME_DEFAULT_MIGRATION_KEY = 'deployerx.theme.default-v2';
const DATABASE_ACCESS_WINDOW_PROFILE_ID = new URLSearchParams(window.location.search).get('databaseAccessProfileId')?.trim() || '';
const IS_DATABASE_ACCESS_WINDOW = Boolean(DATABASE_ACCESS_WINDOW_PROFILE_ID);
const DATABASE_MANAGER_ENABLED = false;
const SERVER_GROUPS_STORAGE_KEY = 'deployerx.server-groups.v1';
const SERVER_SIDEBAR_ORDER_STORAGE_KEY = 'deployerx.server-sidebar-order.v1';
const SERVER_MONITORING_ORDER_STORAGE_KEY = 'deployerx.server-monitoring-order.v1';
const NOTIFICATIONS_READ_STORAGE_KEY = 'deployerx.notifications.read.v1';
const DATABASE_QUERY_TABS_STORAGE_KEY = 'deployerx.database-query-tabs.v1';
const TERMINAL_TAB_NAMES_STORAGE_KEY = 'deployerx.terminal-tab-names.v1';

const DEFAULT_THEME_ID = 'deployerx-light';
const THEMES = {
  'deployerx-light': {
    label: 'DeployerX Light',
    terminal: {
      background: '#000000', foreground: '#d4d4d8', cursor: '#22c55e', selectionBackground: '#334155',
      black: '#18181b', red: '#f87171', green: '#22c55e', yellow: '#facc15',
      blue: '#60a5fa', magenta: '#c084fc', cyan: '#22d3ee', white: '#e5e7eb'
    }
  },
  'termius-dark': {
    label: 'X Dark',
    terminal: {
      background: '#000000', foreground: '#d7e0e7', cursor: '#4ddd98', selectionBackground: '#29443c',
      black: '#151b23', red: '#ff6b73', green: '#4ddd98', yellow: '#f1c75b',
      blue: '#62a8ff', magenta: '#c49aff', cyan: '#45d7d2', white: '#e8eef2'
    }
  },
  'tokyo-day': {
    label: 'Tokyo Day',
    terminal: {
      background: '#000000', foreground: '#c0caf5', cursor: '#7aa2f7', selectionBackground: '#33467c',
      black: '#15161e', red: '#f7768e', green: '#9ece6a', yellow: '#e0af68',
      blue: '#7aa2f7', magenta: '#bb9af7', cyan: '#7dcfff', white: '#c0caf5'
    }
  },
  'catppuccin-mocha': {
    label: 'Catppuccin Mocha',
    terminal: {
      background: '#000000', foreground: '#cdd6f4', cursor: '#f5e0dc', selectionBackground: '#45475a',
      black: '#181825', red: '#f38ba8', green: '#a6e3a1', yellow: '#f9e2af',
      blue: '#89b4fa', magenta: '#cba6f7', cyan: '#94e2d5', white: '#cdd6f4'
    }
  },
  'gruvbox-dark': {
    label: 'Gruvbox Dark',
    terminal: {
      background: '#000000', foreground: '#ebdbb2', cursor: '#fabd2f', selectionBackground: '#504945',
      black: '#282828', red: '#fb4934', green: '#b8bb26', yellow: '#fabd2f',
      blue: '#83a598', magenta: '#d3869b', cyan: '#8ec07c', white: '#ebdbb2'
    }
  },
  'solarized-light': {
    label: 'Solarized Light',
    terminal: {
      background: '#000000', foreground: '#586e75', cursor: '#268bd2', selectionBackground: '#eee8d5',
      black: '#073642', red: '#dc322f', green: '#859900', yellow: '#b58900',
      blue: '#268bd2', magenta: '#6c71c4', cyan: '#2aa198', white: '#eee8d5'
    }
  }
};

function storedThemeId() {
  try {
    const persisted = window.deployerx?.getTheme?.();
    if (THEMES[persisted]) return persisted;
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    const themeId = THEMES[stored] ? stored : DEFAULT_THEME_ID;
    if (!window.localStorage.getItem(THEME_DEFAULT_MIGRATION_KEY)) {
      window.localStorage.setItem(THEME_DEFAULT_MIGRATION_KEY, 'complete');
    }
    if (themeId !== stored) window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
    return themeId;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

let activeThemeId = storedThemeId();
document.documentElement.dataset.theme = activeThemeId;
if (IS_DATABASE_ACCESS_WINDOW) document.documentElement.dataset.databaseAccessWindow = 'true';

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
  featureFlags: {
    databaseManager: DATABASE_MANAGER_ENABLED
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
  currentView: 'dashboard',
  settingsTab: 'workspace',
  serverGroups: [],
  sidebarOrder: {
    groups: [],
    projects: []
  },
  serverGroupModal: {
    mode: 'create',
    originalName: '',
    selectOnSave: false
  },
  backupHistory: [],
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
  templates: [],
  databaseManager: {
    profiles: [],
    plugins: { items: [], loading: false, error: '', filter: 'all', search: '' },
    loading: false,
    error: '',
    editingProfileId: '',
    activeTab: 'connections',
    connectionStates: new Map(),
    accessStates: new Map(),
    events: { lastSequence: 0, pluginRefreshTimer: null, schemaRefreshTimer: null },
    query: {
      running: false,
      awaitingApproval: false,
      requestId: '',
      page: 1,
      resultIndex: 0,
      resultSelection: { selectedRows: [], cell: null },
      tableContext: null,
      lastRequest: null,
      execution: null
    },
    rowMutation: {
      running: false,
      editor: null
    },
    notebooks: {
      items: [],
      activeId: '',
      revision: null,
      cells: [],
      tags: [],
      executions: new Map(),
      loading: false,
      saving: false,
      runningCellId: '',
      requestId: '',
      dirty: false
    },
    tasks: {
      items: [],
      loading: false,
      pollTimer: null
    },
    logs: {
      entries: [],
      total: 0,
      truncated: false,
      sources: {},
      loading: false,
      error: '',
      searchTimer: null,
      refreshTimer: null,
      requestSequence: 0
    },
    queryTabs: {
      scope: '',
      session: null,
      renamingTabId: '',
      persistTimer: null,
      recoveryWarningShown: false
    },
    schema: {
      loading: false,
      capabilities: null,
      capabilitiesProfileId: '',
      capabilitiesLoading: false,
      principalCapabilities: null,
      principalCapabilitiesProfileId: '',
      principalCapabilitiesLoading: false,
      actionRunning: false,
      requestId: '',
      profileId: '',
      snapshot: null,
      error: '',
      expandedSchemas: new Set(),
      expandedTables: new Set(),
      erOpen: false
    },
    queryLibrary: {
      activeView: 'schema',
      profileId: '',
      savedQueries: [],
      history: [],
      savedLoading: false,
      historyLoading: false,
      savedLoaded: false,
      historyLoaded: false,
      savedError: '',
      historyError: '',
      activeSavedQueryId: '',
      editingSavedQueryId: '',
      modalQuery: ''
    }
  },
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
  sshRailView: 'directory',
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
  scriptCommandQueue: [],
  scriptRunnerActive: false,
  scriptWaitingForPrompt: false,
  scriptPromptTimer: null,
  scriptReadyMarker: '',
  scriptPromptMarkerActive: false,
  scriptTerminalSessionId: '',
  terminalOutputBuffer: '',
  terminalRawBuffer: '',
  modalMode: 'create',
  modalDraft: blankProject(),
  modalStep: 0,
  modalSshUsers: [],
  modalSelectedSshUserId: '',
  modalFtpUsers: [],
  modalSelectedFtpUserId: '',
  windowsVpnProfiles: [],
  windowsVpnProfilesLoaded: false,
  activeTemplateId: '',
  activeTemplateCategory: 'All',
  duplicateTemplateDraft: null,
  variablePrompt: null,
  terminalUserPrompt: null,
  exportPicker: {
    type: '',
    selectedIds: new Set()
  }
};

let activeRdpClient = null;
let vncDisplays = [];
let selectedVncDisplayId = 'all';
const remoteClientModulePromises = { rdp: null, vnc: null };
const remoteClientReadyPromises = { rdp: null, vnc: null };
let rdpTransportErrorMessage = '';
let remoteConnectAttempt = 0;

const terminal = new Terminal({
  cols: 120,
  rows: 34,
  cursorBlink: true,
  convertEol: false,
  fontFamily: '"Cascadia Mono", Consolas, "Courier New", monospace',
  fontSize: 13,
  lineHeight: 1.35,
  scrollback: 5000,
  theme: THEMES[activeThemeId].terminal
});
const fitAddon = new FitAddon.FitAddon();
terminal.loadAddon(fitAddon);

const builtInVariableNames = new Set(['project_name', 'server_group', 'server_type', 'ssh_host', 'ssh_port', 'ssh_username']);
const templateCategories = ['Server', 'Laravel', 'Node.js', 'Database', 'Docker', 'Maintenance', 'Security', 'Hosting', 'Web Server', 'Cache', 'Control Panel', 'PaaS'];
const terminalReplayLimit = 160000;
const terminalWriteQueue = [];

function writeTerminalOutput(data, session = null) {
  const entry = { session };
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
    startupDirectory,
    sshUserId: '',
    sshUsername: '',
    sessionId: null,
    connected: false,
    status: 'Not connected',
    output: 'Ready.\r\n',
    pendingInput: '',
    outputBuffer: '',
    rawBuffer: '',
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

function blankFtpSession(projectId = '') {
  return {
    projectId,
    sessionId: null,
    connected: false,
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
  tabs.forEach((session, index) => {
    if (!session.customLabel || !String(session.label || '').trim()) {
      session.label = `Terminal ${index + 1}`;
      session.customLabel = false;
    }
  });
  state.terminalTabCounters[projectId] = tabs.length;
  saveTerminalTabNames(projectId, tabs);
}

function terminalTabNamesForProject(projectId) {
  if (!projectId) return [];
  if (!Array.isArray(state.terminalTabNames[projectId])) {
    try {
      const stored = JSON.parse(window.localStorage.getItem(TERMINAL_TAB_NAMES_STORAGE_KEY) || '{}');
      state.terminalTabNames = stored && typeof stored === 'object' ? stored : {};
    } catch {
      state.terminalTabNames = {};
    }
  }
  return Array.isArray(state.terminalTabNames[projectId]) ? state.terminalTabNames[projectId] : [];
}

function saveTerminalTabNames(projectId, tabs = state.terminalSessions[projectId]) {
  if (!projectId || !Array.isArray(tabs)) return;
  const names = tabs.map((session) => session.customLabel ? String(session.label || '').trim() : '');
  while (names.length && !names[names.length - 1]) names.pop();
  terminalTabNamesForProject(projectId);
  if (names.length) state.terminalTabNames[projectId] = names;
  else delete state.terminalTabNames[projectId];
  try {
    window.localStorage.setItem(TERMINAL_TAB_NAMES_STORAGE_KEY, JSON.stringify(state.terminalTabNames));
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
  session.label = trimmed || `Terminal ${Math.max(1, (getTerminalTabs(projectId) || []).indexOf(session) + 1)}`;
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
  if (!state.terminalSessions[projectId] && create) {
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

function getFtpSession(projectId = state.activeProject?.id, create = false) {
  if (!projectId) return null;
  if (!state.ftpSessions[projectId] && create) state.ftpSessions[projectId] = blankFtpSession(projectId);
  return state.ftpSessions[projectId] || null;
}

function projectConnectionState(projectId) {
  const terminalSessions = getTerminalTabs(projectId);
  const ftpSession = getFtpSession(projectId);
  return {
    ssh: Boolean(terminalSessions?.some((session) => session.sessionId && session.connected)),
    ftp: Boolean(ftpSession?.sessionId && ftpSession.connected),
    vnc: Boolean(state.rdpProjectId === projectId && state.rdpSessionId && state.rdpStatus === 'connected')
  };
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
  if (isVisibleTerminalSession(session)) renderSshUploadPanel(session);
}

function setTerminalSessionDirectory(session, directory, { setHome = false } = {}) {
  if (!session) return;
  const normalized = normalizeRemoteShellPath(directory);
  if (!normalized) return;
  const previous = String(session.currentDirectory || '');
  if (previous && previous !== normalized) session.previousDirectory = previous;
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
  const remoteAccessAllowed = activeWorkspaceCanUseServer('server.terminal.open', session?.projectId || state.activeProject?.id);
  const connected = Boolean(remoteAccessAllowed && session?.sessionId && session?.connected);
  const waitingForPathUpdate = Boolean(session?.pendingDirectoryCandidate);
  const currentPath = String(session?.currentDirectory || session?.homeDirectory || '').trim();
  els.sshDirectoryPath.value = waitingForPathUpdate
    ? String(session?.pendingDirectoryCandidate || currentPath)
    : currentPath;
  els.sshDirectoryPath.disabled = !connected || waitingForPathUpdate;
  els.sshDirectoryUpButton.disabled = !connected || waitingForPathUpdate || !currentPath || currentPath === '/';
  els.sshDirectoryRefreshButton.disabled = !connected || waitingForPathUpdate || !currentPath || Boolean(session?.directoryUnavailable);
  const selectedDirectoryEntry = session?.directoryEntries?.find((entry) => entry.path === session.directorySelectedPath);
  els.sshDirectoryDownloadButton.disabled = !connected || waitingForPathUpdate || !selectedDirectoryEntry || Boolean(session?.directoryUnavailable);

  const upload = session?.upload || blankTerminalUploadState();
  const uploadInFlight = Boolean(upload.active || pendingActions.has('terminal:upload'));
  const canUpload = Boolean(connected && currentPath && !waitingForPathUpdate && !session?.directoryUnavailable && !uploadInFlight);
  els.sshUploadButton.disabled = !canUpload;

  els.sshUploadProgress.classList.toggle('hidden', !upload.active);
  els.sshUploadCancelButton.classList.toggle('hidden', !upload.active);
  els.sshUploadCancelButton.disabled = Boolean(!upload.active || upload.cancelRequested);
  els.sshUploadCancelButton.textContent = upload.cancelRequested ? 'Cancelling...' : 'Cancel upload';
  renderSshDirectory(session);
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

function setSshRailView(view) {
  const nextView = ['directory', 'scripts'].includes(view) ? view : 'directory';
  state.sshRailView = nextView;
  els.sshDirectoryPanel.classList.toggle('hidden', nextView !== 'directory');
  els.sshScriptPanel.classList.toggle('hidden', nextView !== 'scripts');
  els.sshDirectoryTab.classList.toggle('active', nextView === 'directory');
  els.sshScriptTab.classList.toggle('active', nextView === 'scripts');
  els.sshDirectoryTab.setAttribute('aria-selected', String(nextView === 'directory'));
  els.sshScriptTab.setAttribute('aria-selected', String(nextView === 'scripts'));
}

function renderSshDirectory(session = getTerminalSession()) {
  if (!els.sshDirectoryList) return;
  const connected = Boolean(session?.sessionId && session?.connected);
  const currentPath = String(session?.currentDirectory || session?.homeDirectory || '').trim();
  els.sshDirectoryList.innerHTML = '';

  if (!connected) {
    els.sshDirectoryStatus.textContent = 'Connect SSH to browse files.';
    return;
  }
  if (session.pendingDirectoryCandidate || session.directoryLoading) {
    els.sshDirectoryStatus.textContent = session.pendingDirectoryCandidate ? 'Opening directory...' : 'Loading directory...';
    return;
  }
  if (session.directoryError) {
    els.sshDirectoryStatus.textContent = session.directoryError;
    return;
  }

  const entries = session.directoryPath === currentPath ? session.directoryEntries : [];
  els.sshDirectoryStatus.textContent = entries.length
    ? `${entries.length} item${entries.length === 1 ? '' : 's'}`
    : 'This directory is empty.';
  for (const entry of entries) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `ssh-directory-row ${entry.path === session.directorySelectedPath ? 'selected' : ''}`;
    row.dataset.entryPath = entry.path;
    row.dataset.entryType = entry.type;
    row.dataset.entryName = entry.name;
    row.innerHTML = `
      <span class="ssh-directory-name">${icon(entry.type === 'directory' ? 'folder-open' : 'file')}<strong>${escapeHtml(entry.name)}</strong></span>
      <span class="ssh-directory-meta">${entry.type === 'directory' ? 'Folder' : formatByteCount(entry.size)}</span>
    `;
    row.addEventListener('click', () => {
      if (entry.type === 'directory') {
        session.directorySelectedPath = '';
        openSshDirectoryPath(entry.path).catch((error) => showAlert(error.message || 'Could not open server directory.'));
      } else {
        session.directorySelectedPath = entry.path;
        openSshEditorFile(entry).catch((error) => showAlert(error.message || 'Could not open server file.'));
      }
    });
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      session.directorySelectedPath = entry.path;
      renderSshUploadPanel(session);
      showSshDirectoryContextMenu(event, entry);
    });
    els.sshDirectoryList.appendChild(row);
  }
}

async function refreshSshDirectory(session = getTerminalSession(), pathOverride = '') {
  if (!session?.sessionId || !session.connected) {
    renderSshDirectory(session);
    return;
  }
  const remotePath = normalizeRemoteShellPath(pathOverride || session.currentDirectory || session.homeDirectory || '.');
  if (session.directoryUnavailable) {
    session.directoryError = 'SFTP file browsing is unavailable on this server. Enable the SSH SFTP subsystem, then reconnect.';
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
      session.directoryError = result.message || 'SFTP file browsing is unavailable on this server.';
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
  renderSshDirectory(session);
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

function sshEditorValue() {
  return sshEditorMonacoModel?.getValue() ?? els.sshEditorTextarea.value;
}

function setSshEditorValue(value, filePath = '') {
  const text = String(value ?? '');
  els.sshEditorTextarea.value = text;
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
      theme: databaseQueryMonacoTheme(),
      ariaLabel: 'Server file editor',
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
    sshEditorMonacoModel.onDidChangeContent(() => {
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

async function openSshEditorFile(entry) {
  const session = getTerminalSession();
  if (!entry?.path || !session?.sessionId || !session.connected) return;
  if (state.sshEditor.dirty) {
    await saveSshEditorFile();
    if (state.sshEditor.dirty) await saveSshEditorFile();
    if (state.sshEditor.dirty) throw new Error('Save the current file before opening another file.');
  }
  showView('ssh-file');
  els.sshEditorFileName.textContent = entry.name || remoteShellBaseName(entry.path) || 'File';
  els.sshEditorFileName.title = entry.path;
  els.sshEditorPath.textContent = entry.path;
  els.sshEditorStatus.textContent = 'Loading...';
  els.sshEditorSaveButton.disabled = true;
  els.sshEditorDownloadButton.disabled = true;
  try {
    const result = await window.deployerx.readTerminalFile({ sessionId: session.sessionId, path: entry.path });
    state.sshEditor = { sessionId: session.sessionId, path: result.path || entry.path, dirty: false, saving: false };
    setSshEditorValue(result.content || '', result.path || entry.path);
    els.sshEditorStatus.textContent = 'Saved';
    els.sshEditorSaveButton.disabled = false;
    els.sshEditorDownloadButton.disabled = false;
    requestAnimationFrame(() => {
      sshEditorMonacoEditor?.layout();
      sshEditorMonacoEditor?.focus();
    });
  } catch (error) {
    showView('project');
    throw error;
  }
}

async function downloadSshFile({ sessionId = '', path = '', name = '' } = {}) {
  const terminalSession = getTerminalSessionById(sessionId) || getTerminalSession();
  const remotePath = normalizeRemoteShellPath(path);
  if (!terminalSession?.sessionId || !terminalSession.connected || !remotePath || remotePath === '.') return;
  const localPath = await window.deployerx.selectTerminalDownload(name || remoteShellBaseName(remotePath) || 'download');
  if (!localPath) return;
  await withFileActivity(`Downloading ${name || remoteShellBaseName(remotePath)}...`, () =>
    window.deployerx.downloadTerminalFile({ sessionId: terminalSession.sessionId, path: remotePath, localPath })
  );
  showToast(`Downloaded ${name || remoteShellBaseName(remotePath)}`);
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
  const result = await withFileActivity(`Downloading ${entry.name}...`, () =>
    window.deployerx.downloadTerminalEntryToDirectory({
      sessionId: session.sessionId,
      entry,
      localDirectory
    })
  );
  showToast(`Downloaded ${entry.name} to ${result.localPath}`);
}

async function renameSshDirectoryEntry(entry) {
  const session = getTerminalSession();
  if (!entry || !session?.sessionId || !session.connected) return;
  const name = promptFileName('Rename server item', entry.name);
  if (!name || name === entry.name) return;
  await window.deployerx.renameTerminalEntry({ sessionId: session.sessionId, entry, name });
  session.directorySelectedPath = '';
  await refreshSshDirectory(session);
  showToast('Server item renamed');
}

async function deleteSshDirectoryEntry(entry) {
  const session = getTerminalSession();
  if (!entry || !session?.sessionId || !session.connected) return;
  const ok = await confirmDangerousAction(
    `Delete server "${entry.name}"?`,
    entry.type === 'directory' ? 'This deletes the server folder and all of its contents.' : 'This action cannot be undone.',
    'Delete'
  );
  if (!ok) return;
  await withFileActivity(`Deleting ${entry.name}...`, () =>
    window.deployerx.deleteTerminalEntry({ sessionId: session.sessionId, entry })
  );
  session.directorySelectedPath = '';
  await refreshSshDirectory(session);
  showToast('Server item deleted');
}

async function createSshDirectory() {
  const session = getTerminalSession();
  const remoteDirectory = String(session?.currentDirectory || session?.homeDirectory || '').trim();
  if (!session?.sessionId || !session.connected || !remoteDirectory) return;
  const name = promptFileName('New folder name');
  if (!name) return;
  await window.deployerx.makeTerminalDirectory({ sessionId: session.sessionId, remoteDirectory, name });
  await refreshSshDirectory(session);
  showToast('Server folder created');
}

function getSshDirectoryContextItems(entry = null) {
  const session = getTerminalSession();
  const connected = Boolean(session?.sessionId && session.connected);
  const ready = Boolean(connected && !session.pendingDirectoryCandidate && !session.directoryLoading && !session.directoryUnavailable);
  return [
    { label: 'Open', disabled: !ready || !entry, action: () => openSshDirectoryEntry(entry) },
    { label: 'Open with...', disabled: !ready || !entry || entry.type === 'directory', action: () => openSshDirectoryEntryWith(entry) },
    { label: 'Download', disabled: !ready || !entry, action: () => downloadSshDirectoryEntry(entry) },
    { label: 'Rename', disabled: !ready || !entry, action: () => renameSshDirectoryEntry(entry) },
    { label: 'Delete', disabled: !ready || !entry, action: () => deleteSshDirectoryEntry(entry) },
    { label: 'Refresh', disabled: !ready, action: () => refreshSshDirectory(session) },
    { label: 'Upload file', disabled: !ready || Boolean(session?.upload?.active), action: () => uploadFileToCurrentSshPath() },
    { label: 'New folder', disabled: !ready, action: () => createSshDirectory() }
  ];
}

function showSshDirectoryContextMenu(event, entry = null) {
  showContextMenuItems(event, getSshDirectoryContextItems(entry));
}

function saveSshEditorFile() {
  if (sshEditorSavePromise) return sshEditorSavePromise;
  const editorState = state.sshEditor;
  if (!editorState.path) return Promise.resolve();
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
      els.sshEditorStatus.textContent = unchanged ? 'Saved to server' : 'Unsaved changes';
      if (!unchanged) sshEditorAutosaveTimer = setTimeout(() => saveSshEditorFile().catch(() => {}), 900);
    } catch (error) {
      editorState.dirty = true;
      if (state.sshEditor === editorState) els.sshEditorStatus.textContent = error.message || 'Save failed';
      throw error;
    } finally {
      editorState.saving = false;
      if (state.sshEditor === editorState) els.sshEditorSaveButton.disabled = false;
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
  state.terminalRawBuffer = terminalSession?.rawBuffer || '';
}

function renderVisibleTerminalSession(session = getTerminalSession()) {
  terminal.reset();
  terminal.clear();
  writeTerminalOutput(session?.output || 'Ready.\r\n', session);
  renderTerminalTabs(session?.projectId);
}

function renderTerminalTabs(projectId = state.activeProject?.id) {
  if (!els.terminalTabs || !els.terminalNewTabButton) return;
  if (projectId && state.activeProject?.id !== projectId) return;
  const tabs = getTerminalTabs(projectId, Boolean(projectId));
  const activeTabId = projectId ? state.activeTerminalTabIds[projectId] : '';
  els.terminalTabs.replaceChildren();

  for (const session of tabs || []) {
    const tab = document.createElement('div');
    const isActive = session.tabId === activeTabId;
    const isConnecting = Boolean(session.sessionId && !session.connected);
    const displayLabel = terminalTabDisplayLabel(session);
    tab.className = `terminal-tab${isActive ? ' active' : ''}${session.connected ? ' connected' : ''}${isConnecting ? ' connecting' : ''}`;
    tab.dataset.terminalTabId = session.tabId;
    const isRenaming = state.terminalTabRename?.projectId === projectId && state.terminalTabRename.tabId === session.tabId;
    tab.innerHTML = `
      <button class="terminal-tab-select" type="button" role="tab" aria-controls="terminal" aria-selected="${isActive}" tabindex="${isActive ? '0' : '-1'}" title="${escapeHtml(displayLabel)}" data-terminal-tab-select="${escapeHtml(session.tabId)}">
        <span class="terminal-tab-status" aria-hidden="true"></span>
        <span class="terminal-tab-label${isRenaming ? ' terminal-tab-rename-label' : ''}"${isRenaming ? ` contenteditable="plaintext-only" role="textbox" aria-label="Terminal name" data-terminal-tab-rename-input="${escapeHtml(session.tabId)}"` : ` data-terminal-tab-rename="${escapeHtml(session.tabId)}"`}>${escapeHtml(isRenaming ? session.label || '' : displayLabel)}</span>
      </button>
      <button class="terminal-tab-close" type="button" aria-label="Close ${escapeHtml(displayLabel)}" title="Close terminal" data-terminal-tab-close="${escapeHtml(session.tabId)}">
        ${icon('x')}
      </button>`;
    els.terminalTabs.appendChild(tab);
  }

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

async function openNewTerminalTab() {
  const projectId = state.activeProject?.id;
  if (!projectId || isRdpProject()) return;
  const session = createTerminalTabSession(projectId);
  getTerminalTabs(projectId, true).push(session);
  state.activeTerminalTabIds[projectId] = session.tabId;
  activateTerminalTab(session.tabId);
  await connectTerminal();
}

async function closeTerminalTab(tabId) {
  const projectId = state.activeProject?.id;
  const tabs = getTerminalTabs(projectId);
  const index = tabs?.findIndex((session) => session.tabId === tabId) ?? -1;
  if (index < 0) return;
  const session = tabs[index];
  const wasActive = state.activeTerminalTabIds[projectId] === tabId;

  if (session.sessionId) {
    const ok = await confirmDangerousAction(
      `Close ${session.label || 'this terminal'}?`,
      'Running commands in this terminal session will be stopped.',
      'Close terminal'
    );
    if (!ok) return;
    if (state.scriptTerminalSessionId === session.sessionId) stopScriptQueue();
    await window.deployerx.stopTerminal(session.sessionId);
    removeTerminalSessionRegistration(session.sessionId);
  }

  tabs.splice(index, 1);
  if (!tabs.length) {
    state.terminalTabCounters[projectId] = 0;
    const replacement = createTerminalTabSession(projectId);
    tabs.push(replacement);
  }
  renumberTerminalTabs(projectId, tabs);
  if (!wasActive) {
    renderTerminalTabs(projectId);
    renderProjects();
    return;
  }
  const nextSession = tabs[Math.min(index, tabs.length - 1)];
  state.activeTerminalTabIds[projectId] = nextSession.tabId;
  activateTerminalTab(nextSession.tabId);
}

function removeTerminalSessionRegistration(sessionId) {
  if (!sessionId) return;
  delete state.terminalSessionProjectIds[sessionId];
}

async function disconnectProjectConnections(projectId) {
  if (state.rdpSessionId && state.rdpProjectId === projectId) {
    await disconnectRdp({ confirm: false });
  }

  const terminalSessions = getTerminalTabs(projectId);
  for (const terminalSession of terminalSessions || []) {
    if (!terminalSession.sessionId) continue;
    try {
      await window.deployerx.stopTerminal(terminalSession.sessionId);
    } catch {}
    removeTerminalSessionRegistration(terminalSession.sessionId);
  }

  const ftpSession = getFtpSession(projectId);
  if (ftpSession?.sessionId) {
    try {
      await window.deployerx.ftpDisconnect(ftpSession.sessionId);
    } catch {}
  }

  if (projectId) {
    state.terminalTabCounters[projectId] = 0;
    const terminalSession = createTerminalTabSession(projectId);
    state.terminalSessions[projectId] = [terminalSession];
    state.activeTerminalTabIds[projectId] = terminalSession.tabId;
    state.ftpSessions[projectId] = blankFtpSession(projectId);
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

const els = {
  startupLoader: document.getElementById('startupLoader'),
  startupAppVersion: document.getElementById('startupAppVersion'),
  appShell: document.querySelector('.app-shell'),
  setupModal: document.getElementById('setupModal'),
  authPanel: document.getElementById('authPanel'),
  firebaseConfigWarning: document.getElementById('firebaseConfigWarning'),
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
  workspaceSetupDropdown: document.getElementById('workspaceSetupDropdown'),
  workspaceSetupSelect: document.getElementById('workspaceSetupSelect'),
  workspaceSetupButton: document.getElementById('workspaceSetupButton'),
  workspaceSetupLabel: document.getElementById('workspaceSetupLabel'),
  workspaceSetupMenu: document.getElementById('workspaceSetupMenu'),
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
  serverMonitoringAllButton: document.getElementById('serverMonitoringAllButton'),
  serverMonitoringByGroupButton: document.getElementById('serverMonitoringByGroupButton'),
  serverMonitoringFullscreenButton: document.getElementById('serverMonitoringFullscreenButton'),
  serverMonitoringConnectAllButton: document.getElementById('serverMonitoringConnectAllButton'),
  serversView: document.getElementById('serversView'),
  serversOverviewTotal: document.getElementById('serversOverviewTotal'),
  serversOverviewGroups: document.getElementById('serversOverviewGroups'),
  serversOverviewConnected: document.getElementById('serversOverviewConnected'),
  serversOverviewFavorites: document.getElementById('serversOverviewFavorites'),
  serversOverviewCommands: document.getElementById('serversOverviewCommands'),
  serverFilterPopover: document.getElementById('serverFilterPopover'),
  serversFilterButton: document.getElementById('serversFilterButton'),
  serversFilterBadge: document.getElementById('serversFilterBadge'),
  serverFilterPanel: document.getElementById('serverFilterPanel'),
  serversFilterSearch: document.getElementById('serversFilterSearch'),
  serversFilterGroup: document.getElementById('serversFilterGroup'),
  serversFilterGroupDropdown: document.getElementById('serversFilterGroupDropdown'),
  serversFilterGroupButton: document.getElementById('serversFilterGroupButton'),
  serversFilterGroupLabel: document.getElementById('serversFilterGroupLabel'),
  serversFilterGroupMenu: document.getElementById('serversFilterGroupMenu'),
  serversFilterSystem: document.getElementById('serversFilterSystem'),
  serversFilterSystemDropdown: document.getElementById('serversFilterSystemDropdown'),
  serversFilterSystemButton: document.getElementById('serversFilterSystemButton'),
  serversFilterSystemLabel: document.getElementById('serversFilterSystemLabel'),
  serversFilterSystemMenu: document.getElementById('serversFilterSystemMenu'),
  serversFilterConnection: document.getElementById('serversFilterConnection'),
  serversFilterConnectionDropdown: document.getElementById('serversFilterConnectionDropdown'),
  serversFilterConnectionButton: document.getElementById('serversFilterConnectionButton'),
  serversFilterConnectionLabel: document.getElementById('serversFilterConnectionLabel'),
  serversFilterConnectionMenu: document.getElementById('serversFilterConnectionMenu'),
  serversFilterCommands: document.getElementById('serversFilterCommands'),
  serversFilterCommandsDropdown: document.getElementById('serversFilterCommandsDropdown'),
  serversFilterCommandsButton: document.getElementById('serversFilterCommandsButton'),
  serversFilterCommandsLabel: document.getElementById('serversFilterCommandsLabel'),
  serversFilterCommandsMenu: document.getElementById('serversFilterCommandsMenu'),
  serversFilterSort: document.getElementById('serversFilterSort'),
  serversFilterSortDropdown: document.getElementById('serversFilterSortDropdown'),
  serversFilterSortButton: document.getElementById('serversFilterSortButton'),
  serversFilterSortLabel: document.getElementById('serversFilterSortLabel'),
  serversFilterSortMenu: document.getElementById('serversFilterSortMenu'),
  serversFilterFavorites: document.getElementById('serversFilterFavorites'),
  serversFilterResults: document.getElementById('serversFilterResults'),
  serversFilterResetButton: document.getElementById('serversFilterResetButton'),
  databaseManagerView: document.getElementById('databaseManagerView'),
  databaseProfileCount: document.getElementById('databaseProfileCount'),
  databaseProductionCount: document.getElementById('databaseProductionCount'),
  databaseReadOnlyCount: document.getElementById('databaseReadOnlyCount'),
  databaseProfilesRefreshButton: document.getElementById('databaseProfilesRefreshButton'),
  databasePluginSettingsButton: document.getElementById('databasePluginSettingsButton'),
  databaseProfileAddButton: document.getElementById('databaseProfileAddButton'),
  databaseProfileEmptyAddButton: document.getElementById('databaseProfileEmptyAddButton'),
  databaseProfileSearch: document.getElementById('databaseProfileSearch'),
  databaseProfilesError: document.getElementById('databaseProfilesError'),
  databaseProfilesLoading: document.getElementById('databaseProfilesLoading'),
  databaseProfileList: document.getElementById('databaseProfileList'),
  databaseProfilesEmpty: document.getElementById('databaseProfilesEmpty'),
  databaseConnectionsTab: document.getElementById('databaseConnectionsTab'),
  databaseQueryTab: document.getElementById('databaseQueryTab'),
  databaseNotebooksTab: document.getElementById('databaseNotebooksTab'),
  databaseTasksTab: document.getElementById('databaseTasksTab'),
  databaseLogsTab: document.getElementById('databaseLogsTab'),
  databaseConnectionsPanel: document.getElementById('databaseConnectionsPanel'),
  databasePluginsPanel: document.getElementById('databasePluginsPanel'),
  databaseQueryPanel: document.getElementById('databaseQueryPanel'),
  databaseNotebooksPanel: document.getElementById('databaseNotebooksPanel'),
  databaseTasksPanel: document.getElementById('databaseTasksPanel'),
  databaseLogsPanel: document.getElementById('databaseLogsPanel'),
  databaseQueryProfile: document.getElementById('databaseQueryProfile'),
  databaseQueryPageSize: document.getElementById('databaseQueryPageSize'),
  databaseQueryProfileBadge: document.getElementById('databaseQueryProfileBadge'),
  databaseQueryRunButton: document.getElementById('databaseQueryRunButton'),
  databaseQueryRunAllButton: document.getElementById('databaseQueryRunAllButton'),
  databaseQueryRunLabel: document.getElementById('databaseQueryRunLabel'),
  databaseQueryFormatButton: document.getElementById('databaseQueryFormatButton'),
  databaseQueryExplainButton: document.getElementById('databaseQueryExplainButton'),
  databaseQueryImportButton: document.getElementById('databaseQueryImportButton'),
  databaseQueryDumpButton: document.getElementById('databaseQueryDumpButton'),
  databaseQuerySaveButton: document.getElementById('databaseQuerySaveButton'),
  databaseQueryCancelButton: document.getElementById('databaseQueryCancelButton'),
  databaseQueryTabs: document.getElementById('databaseQueryTabs'),
  databaseQueryNewTabButton: document.getElementById('databaseQueryNewTabButton'),
  databaseQueryEditorHost: document.getElementById('databaseQueryEditorHost'),
  databaseQueryEditor: document.getElementById('databaseQueryEditor'),
  databaseQueryMonaco: document.getElementById('databaseQueryMonaco'),
  databaseQueryError: document.getElementById('databaseQueryError'),
  databaseQueryStatus: document.getElementById('databaseQueryStatus'),
  databaseQueryTiming: document.getElementById('databaseQueryTiming'),
  databaseQueryResultSet: document.getElementById('databaseQueryResultSet'),
  databaseRowInsertButton: document.getElementById('databaseRowInsertButton'),
  databaseRowEditButton: document.getElementById('databaseRowEditButton'),
  databaseRowDeleteButton: document.getElementById('databaseRowDeleteButton'),
  databaseQueryCopyResultsButton: document.getElementById('databaseQueryCopyResultsButton'),
  databaseQueryInspectButton: document.getElementById('databaseQueryInspectButton'),
  databaseQueryResultExportFormat: document.getElementById('databaseQueryResultExportFormat'),
  databaseQueryExportResultsButton: document.getElementById('databaseQueryExportResultsButton'),
  databaseQueryResults: document.getElementById('databaseQueryResults'),
  databaseQueryPlan: document.getElementById('databaseQueryPlan'),
  databaseQueryEmpty: document.getElementById('databaseQueryEmpty'),
  databaseQueryPagination: document.getElementById('databaseQueryPagination'),
  databaseQueryPreviousPage: document.getElementById('databaseQueryPreviousPage'),
  databaseQueryNextPage: document.getElementById('databaseQueryNextPage'),
  databaseQueryPageLabel: document.getElementById('databaseQueryPageLabel'),
  databaseSchemaStatus: document.getElementById('databaseSchemaStatus'),
  databaseSchemaManageButton: document.getElementById('databaseSchemaManageButton'),
  databasePrincipalManageButton: document.getElementById('databasePrincipalManageButton'),
  databaseSchemaErButton: document.getElementById('databaseSchemaErButton'),
  databaseSchemaRefreshButton: document.getElementById('databaseSchemaRefreshButton'),
  databaseSchemaCancelButton: document.getElementById('databaseSchemaCancelButton'),
  databaseSchemaSearch: document.getElementById('databaseSchemaSearch'),
  databaseSchemaError: document.getElementById('databaseSchemaError'),
  databaseSchemaEmpty: document.getElementById('databaseSchemaEmpty'),
  databaseSchemaTree: document.getElementById('databaseSchemaTree'),
  databaseSchemaErPanel: document.getElementById('databaseSchemaErPanel'),
  databaseSchemaErSummary: document.getElementById('databaseSchemaErSummary'),
  databaseSchemaErList: document.getElementById('databaseSchemaErList'),
  databaseHistoryClearButton: document.getElementById('databaseHistoryClearButton'),
  databaseSchemaLibraryTab: document.getElementById('databaseSchemaLibraryTab'),
  databaseSavedLibraryTab: document.getElementById('databaseSavedLibraryTab'),
  databaseHistoryLibraryTab: document.getElementById('databaseHistoryLibraryTab'),
  databaseSchemaLibraryPanel: document.getElementById('databaseSchemaLibraryPanel'),
  databaseSavedLibraryPanel: document.getElementById('databaseSavedLibraryPanel'),
  databaseHistoryLibraryPanel: document.getElementById('databaseHistoryLibraryPanel'),
  databaseSavedQuerySearch: document.getElementById('databaseSavedQuerySearch'),
  databaseSavedQueryError: document.getElementById('databaseSavedQueryError'),
  databaseSavedQueryEmpty: document.getElementById('databaseSavedQueryEmpty'),
  databaseSavedQueryList: document.getElementById('databaseSavedQueryList'),
  databaseQueryHistoryError: document.getElementById('databaseQueryHistoryError'),
  databaseQueryHistoryEmpty: document.getElementById('databaseQueryHistoryEmpty'),
  databaseQueryHistoryList: document.getElementById('databaseQueryHistoryList'),
  databaseNotebookProfile: document.getElementById('databaseNotebookProfile'),
  databaseNotebookSelect: document.getElementById('databaseNotebookSelect'),
  databaseNotebookNewButton: document.getElementById('databaseNotebookNewButton'),
  databaseNotebookDuplicateButton: document.getElementById('databaseNotebookDuplicateButton'),
  databaseNotebookRenameButton: document.getElementById('databaseNotebookRenameButton'),
  databaseNotebookDeleteButton: document.getElementById('databaseNotebookDeleteButton'),
  databaseNotebookSaveButton: document.getElementById('databaseNotebookSaveButton'),
  databaseNotebookError: document.getElementById('databaseNotebookError'),
  databaseNotebookName: document.getElementById('databaseNotebookName'),
  databaseNotebookDescription: document.getElementById('databaseNotebookDescription'),
  databaseNotebookTags: document.getElementById('databaseNotebookTags'),
  databaseNotebookCells: document.getElementById('databaseNotebookCells'),
  databaseNotebookAddSqlButton: document.getElementById('databaseNotebookAddSqlButton'),
  databaseNotebookAddMarkdownButton: document.getElementById('databaseNotebookAddMarkdownButton'),
  databaseNotebookAddChartButton: document.getElementById('databaseNotebookAddChartButton'),
  databaseTasksProfile: document.getElementById('databaseTasksProfile'),
  databaseTasksState: document.getElementById('databaseTasksState'),
  databaseTasksRefreshButton: document.getElementById('databaseTasksRefreshButton'),
  databaseTasksError: document.getElementById('databaseTasksError'),
  databaseTasksList: document.getElementById('databaseTasksList'),
  databaseTasksEmpty: document.getElementById('databaseTasksEmpty'),
  databaseLogsProfile: document.getElementById('databaseLogsProfile'),
  databaseLogsCategory: document.getElementById('databaseLogsCategory'),
  databaseLogsSeverity: document.getElementById('databaseLogsSeverity'),
  databaseLogsSearch: document.getElementById('databaseLogsSearch'),
  databaseLogsRefreshButton: document.getElementById('databaseLogsRefreshButton'),
  databaseLogsError: document.getElementById('databaseLogsError'),
  databaseLogsWarning: document.getElementById('databaseLogsWarning'),
  databaseLogsLoading: document.getElementById('databaseLogsLoading'),
  databaseLogsSummary: document.getElementById('databaseLogsSummary'),
  databaseLogsList: document.getElementById('databaseLogsList'),
  databaseLogsEmpty: document.getElementById('databaseLogsEmpty'),
  projectView: document.getElementById('projectView'),
  sshFileView: document.getElementById('sshFileView'),
  profileView: document.getElementById('profileView'),
  teamView: document.getElementById('teamView'),
  projectGrid: document.getElementById('projectGrid'),
  projectList: document.getElementById('projectList'),
  serverSearch: document.getElementById('serverSearch'),
  topWorkspaceSwitcher: document.getElementById('topWorkspaceSwitcher'),
  topWorkspaceButton: document.getElementById('topWorkspaceButton'),
  topWorkspaceLabel: document.getElementById('topWorkspaceLabel'),
  topWorkspaceMenu: document.getElementById('topWorkspaceMenu'),
  topNotificationsButton: document.getElementById('topNotificationsButton'),
  topNotificationsDropdown: document.getElementById('topNotificationsDropdown'),
  topNotificationsMenu: document.getElementById('topNotificationsMenu'),
  topNotificationsBadge: document.getElementById('topNotificationsBadge'),
  topUpdateButton: document.getElementById('topUpdateButton'),
  topUpdateButtonLabel: document.getElementById('topUpdateButtonLabel'),
  sidebarToggleButton: document.getElementById('sidebarToggleButton'),
  topProfileDropdown: document.getElementById('topProfileDropdown'),
  topProfileButton: document.getElementById('topProfileButton'),
  topProfileInitial: document.getElementById('topProfileInitial'),
  topProfileMenu: document.getElementById('topProfileMenu'),
  topProfileMenuButton: document.getElementById('topProfileMenuButton'),
  topProfileLogoutButton: document.getElementById('topProfileLogoutButton'),
  dashboardButton: document.getElementById('dashboardButton'),
  serverMonitoringButton: document.getElementById('serverMonitoringButton'),
  serversButton: document.getElementById('serversButton'),
  topSshButton: document.getElementById('topSshButton'),
  goOnlineButton: document.getElementById('goOnlineButton'),
  profileOfflineContent: document.getElementById('profileOfflineContent'),
  profileAccountContent: document.getElementById('profileAccountContent'),
  teamButton: document.getElementById('teamButton'),
  profileBackButton: document.getElementById('profileBackButton'),
  profilePageAvatar: document.getElementById('profilePageAvatar'),
  profilePageName: document.getElementById('profilePageName'),
  profilePageEmail: document.getElementById('profilePageEmail'),
  profilePageVerificationStatus: document.getElementById('profilePageVerificationStatus'),
  profilePageNameInput: document.getElementById('profilePageNameInput'),
  profilePageEmailInput: document.getElementById('profilePageEmailInput'),
  profilePageSaveButton: document.getElementById('profilePageSaveButton'),
  profilePageLogoutButton: document.getElementById('profilePageLogoutButton'),
  profileCurrentPassword: document.getElementById('profileCurrentPassword'),
  profileNewPassword: document.getElementById('profileNewPassword'),
  profileConfirmPassword: document.getElementById('profileConfirmPassword'),
  profilePageChangePasswordButton: document.getElementById('profilePageChangePasswordButton'),
  sidebarWorkspaceName: document.getElementById('sidebarWorkspaceName'),
  sidebarWorkspaceMeta: document.getElementById('sidebarWorkspaceMeta'),
  dashboardImportAccountButton: document.getElementById('dashboardImportAccountButton'),
  dashboardExportAccountButton: document.getElementById('dashboardExportAccountButton'),
  dashboardImportProjectsButton: document.getElementById('dashboardImportProjectsButton'),
  dashboardExportProjectsButton: document.getElementById('dashboardExportProjectsButton'),
  dashboardServersButton: document.getElementById('dashboardServersButton'),
  dashboardCreateButton: document.getElementById('dashboardCreateButton'),
  sidebarAddServerButton: document.getElementById('sidebarAddServerButton'),
  dashboardStatsGrid: document.getElementById('dashboardStatsGrid'),
  dashboardHealthSummary: document.getElementById('dashboardHealthSummary'),
  dashboardGroupSummary: document.getElementById('dashboardGroupSummary'),
  dashboardServerSections: document.getElementById('dashboardServerSections'),
  dashboardSystemOverview: document.getElementById('dashboardSystemOverview'),
  dashboardConnectionReadiness: document.getElementById('dashboardConnectionReadiness'),
  dashboardRecentActivity: document.getElementById('dashboardRecentActivity'),
  dashboardDatabaseStatus: document.getElementById('dashboardDatabaseStatus'),
  dashboardDatabaseButton: document.getElementById('dashboardDatabaseButton'),
  dashboardQuickAddButton: document.getElementById('dashboardQuickAddButton'),
  dashboardHealthButton: document.getElementById('dashboardHealthButton'),
  dashboardTemplatesButton: document.getElementById('dashboardTemplatesButton'),
  topDatabasesButton: document.getElementById('topDatabasesButton'),
  databaseProfileModal: document.getElementById('databaseProfileModal'),
  databaseProfileForm: document.getElementById('databaseProfileForm'),
  databaseProfileModalTitle: document.getElementById('databaseProfileModalTitle'),
  databaseProfileCloseButton: document.getElementById('databaseProfileCloseButton'),
  databaseProfileCancelButton: document.getElementById('databaseProfileCancelButton'),
  databaseProfileSaveButton: document.getElementById('databaseProfileSaveButton'),
  databaseProfileNextButton: document.getElementById('databaseProfileNextButton'),
  databaseProfileBackButton: document.getElementById('databaseProfileBackButton'),
  databaseProfileChooser: document.getElementById('databaseProfileChooser'),
  databaseProfileConfigure: document.getElementById('databaseProfileConfigure'),
  databaseProfileCatalogueSearch: document.getElementById('databaseProfileCatalogueSearch'),
  databaseProfileCatalogueFilters: document.getElementById('databaseProfileCatalogueFilters'),
  databaseProfileCatalogue: document.getElementById('databaseProfileCatalogue'),
  databaseProfileDriverIdentity: document.getElementById('databaseProfileDriverIdentity'),
  databaseProfileChangeDriverButton: document.getElementById('databaseProfileChangeDriverButton'),
  databaseProfileModalSubtitle: document.getElementById('databaseProfileModalSubtitle'),
  databaseProfileStepChoose: document.getElementById('databaseProfileStepChoose'),
  databaseProfileStepConfigure: document.getElementById('databaseProfileStepConfigure'),
  databaseProfileDriver: document.getElementById('databaseProfileDriver'),
  databaseProfileName: document.getElementById('databaseProfileName'),
  databaseProfileConnectionStringField: document.getElementById('databaseProfileConnectionStringField'),
  databaseProfileConnectionString: document.getElementById('databaseProfileConnectionString'),
  databaseProfileNetworkFields: document.getElementById('databaseProfileNetworkFields'),
  databaseProfileHost: document.getElementById('databaseProfileHost'),
  databaseProfilePort: document.getElementById('databaseProfilePort'),
  databaseProfileUsername: document.getElementById('databaseProfileUsername'),
  databaseProfilePassword: document.getElementById('databaseProfilePassword'),
  databaseProfilePluginCredentials: document.getElementById('databaseProfilePluginCredentials'),
  databaseProfileGeneralDatabaseFields: document.getElementById('databaseProfileGeneralDatabaseFields'),
  databaseProfileDatabasesPanelFields: document.getElementById('databaseProfileDatabasesPanelFields'),
  databaseProfileDatabaseFields: document.getElementById('databaseProfileDatabaseFields'),
  databaseProfileLocalResourcePanel: document.getElementById('databaseProfileLocalResourcePanel'),
  databaseProfileLocalResourceTitle: document.getElementById('databaseProfileLocalResourceTitle'),
  databaseProfileLocalResourceHelp: document.getElementById('databaseProfileLocalResourceHelp'),
  databaseProfileNoConnectionPanel: document.getElementById('databaseProfileNoConnectionPanel'),
  databaseProfileBuiltinSettings: document.getElementById('databaseProfileBuiltinSettings'),
  databaseProfilePluginSettings: document.getElementById('databaseProfilePluginSettings'),
  databaseProfileDatabaseField: document.getElementById('databaseProfileDatabaseField'),
  databaseProfileDatabase: document.getElementById('databaseProfileDatabase'),
  databaseProfileSchemaField: document.getElementById('databaseProfileSchemaField'),
  databaseProfileSchema: document.getElementById('databaseProfileSchema'),
  databaseProfileEnvironment: document.getElementById('databaseProfileEnvironment'),
  databaseProfileAccessMode: document.getElementById('databaseProfileAccessMode'),
  databaseProfileProject: document.getElementById('databaseProfileProject'),
  databaseProfileSslField: document.getElementById('databaseProfileSslField'),
  databaseProfileSslMode: document.getElementById('databaseProfileSslMode'),
  databaseProfileTags: document.getElementById('databaseProfileTags'),
  databaseProfileSavePassword: document.getElementById('databaseProfileSavePassword'),
  databaseProfileDetectJson: document.getElementById('databaseProfileDetectJson'),
  databaseProfileSslCa: document.getElementById('databaseProfileSslCa'),
  databaseProfileSslClient: document.getElementById('databaseProfileSslClient'),
  databaseProfileStartupScript: document.getElementById('databaseProfileStartupScript'),
  databaseProfileQueryTimeout: document.getElementById('databaseProfileQueryTimeout'),
  databaseProfileFormError: document.getElementById('databaseProfileFormError'),
  databaseQueryApprovalModal: document.getElementById('databaseQueryApprovalModal'),
  databaseQueryApprovalForm: document.getElementById('databaseQueryApprovalForm'),
  databaseQueryApprovalTitle: document.getElementById('databaseQueryApprovalTitle'),
  databaseQueryApprovalProfile: document.getElementById('databaseQueryApprovalProfile'),
  databaseQueryApprovalClassification: document.getElementById('databaseQueryApprovalClassification'),
  databaseQueryApprovalSql: document.getElementById('databaseQueryApprovalSql'),
  databaseQueryApprovalTypedField: document.getElementById('databaseQueryApprovalTypedField'),
  databaseQueryApprovalTypedName: document.getElementById('databaseQueryApprovalTypedName'),
  databaseQueryApprovalError: document.getElementById('databaseQueryApprovalError'),
  databaseQueryApprovalCloseButton: document.getElementById('databaseQueryApprovalCloseButton'),
  databaseQueryApprovalCancelButton: document.getElementById('databaseQueryApprovalCancelButton'),
  databaseQueryApprovalRunButton: document.getElementById('databaseQueryApprovalRunButton'),
  databaseQueryApprovalRunLabel: document.getElementById('databaseQueryApprovalRunLabel'),
  databaseQueryInspectorModal: document.getElementById('databaseQueryInspectorModal'),
  databaseQueryInspectorTitle: document.getElementById('databaseQueryInspectorTitle'),
  databaseQueryInspectorMeta: document.getElementById('databaseQueryInspectorMeta'),
  databaseQueryInspectorType: document.getElementById('databaseQueryInspectorType'),
  databaseQueryInspectorValue: document.getElementById('databaseQueryInspectorValue'),
  databaseQueryInspectorCloseButton: document.getElementById('databaseQueryInspectorCloseButton'),
  databaseQueryInspectorCopyButton: document.getElementById('databaseQueryInspectorCopyButton'),
  databaseRowEditorModal: document.getElementById('databaseRowEditorModal'),
  databaseRowEditorForm: document.getElementById('databaseRowEditorForm'),
  databaseRowEditorTitle: document.getElementById('databaseRowEditorTitle'),
  databaseRowEditorContext: document.getElementById('databaseRowEditorContext'),
  databaseRowEditorFields: document.getElementById('databaseRowEditorFields'),
  databaseRowEditorError: document.getElementById('databaseRowEditorError'),
  databaseRowEditorCloseButton: document.getElementById('databaseRowEditorCloseButton'),
  databaseRowEditorCancelButton: document.getElementById('databaseRowEditorCancelButton'),
  databaseRowEditorSubmitButton: document.getElementById('databaseRowEditorSubmitButton'),
  databaseRowEditorSubmitLabel: document.getElementById('databaseRowEditorSubmitLabel'),
  databaseSchemaActionModal: document.getElementById('databaseSchemaActionModal'),
  databaseSchemaActionForm: document.getElementById('databaseSchemaActionForm'),
  databaseSchemaActionTitle: document.getElementById('databaseSchemaActionTitle'),
  databaseSchemaActionProfile: document.getElementById('databaseSchemaActionProfile'),
  databaseSchemaAction: document.getElementById('databaseSchemaAction'),
  databaseSchemaActionSchemaField: document.getElementById('databaseSchemaActionSchemaField'),
  databaseSchemaActionSchema: document.getElementById('databaseSchemaActionSchema'),
  databaseSchemaActionTableField: document.getElementById('databaseSchemaActionTableField'),
  databaseSchemaActionTable: document.getElementById('databaseSchemaActionTable'),
  databaseSchemaActionNewNameField: document.getElementById('databaseSchemaActionNewNameField'),
  databaseSchemaActionNewName: document.getElementById('databaseSchemaActionNewName'),
  databaseSchemaActionColumnNameField: document.getElementById('databaseSchemaActionColumnNameField'),
  databaseSchemaActionColumnName: document.getElementById('databaseSchemaActionColumnName'),
  databaseSchemaActionColumnTypeField: document.getElementById('databaseSchemaActionColumnTypeField'),
  databaseSchemaActionColumnType: document.getElementById('databaseSchemaActionColumnType'),
  databaseSchemaActionNullableField: document.getElementById('databaseSchemaActionNullableField'),
  databaseSchemaActionNullable: document.getElementById('databaseSchemaActionNullable'),
  databaseSchemaActionCascadeField: document.getElementById('databaseSchemaActionCascadeField'),
  databaseSchemaActionCascade: document.getElementById('databaseSchemaActionCascade'),
  databaseSchemaActionObjectNameField: document.getElementById('databaseSchemaActionObjectNameField'),
  databaseSchemaActionObjectNameLabel: document.getElementById('databaseSchemaActionObjectNameLabel'),
  databaseSchemaActionObjectName: document.getElementById('databaseSchemaActionObjectName'),
  databaseSchemaActionIndexColumnsField: document.getElementById('databaseSchemaActionIndexColumnsField'),
  databaseSchemaActionIndexColumnsLabel: document.getElementById('databaseSchemaActionIndexColumnsLabel'),
  databaseSchemaActionIndexColumns: document.getElementById('databaseSchemaActionIndexColumns'),
  databaseSchemaActionUniqueField: document.getElementById('databaseSchemaActionUniqueField'),
  databaseSchemaActionUnique: document.getElementById('databaseSchemaActionUnique'),
  databaseSchemaActionReferencedSchemaField: document.getElementById('databaseSchemaActionReferencedSchemaField'),
  databaseSchemaActionReferencedSchema: document.getElementById('databaseSchemaActionReferencedSchema'),
  databaseSchemaActionReferencedTableField: document.getElementById('databaseSchemaActionReferencedTableField'),
  databaseSchemaActionReferencedTable: document.getElementById('databaseSchemaActionReferencedTable'),
  databaseSchemaActionReferencedColumnsField: document.getElementById('databaseSchemaActionReferencedColumnsField'),
  databaseSchemaActionReferencedColumns: document.getElementById('databaseSchemaActionReferencedColumns'),
  databaseSchemaActionOnDeleteField: document.getElementById('databaseSchemaActionOnDeleteField'),
  databaseSchemaActionOnDelete: document.getElementById('databaseSchemaActionOnDelete'),
  databaseSchemaActionOnUpdateField: document.getElementById('databaseSchemaActionOnUpdateField'),
  databaseSchemaActionOnUpdate: document.getElementById('databaseSchemaActionOnUpdate'),
  databaseSchemaActionViewQueryField: document.getElementById('databaseSchemaActionViewQueryField'),
  databaseSchemaActionViewQuery: document.getElementById('databaseSchemaActionViewQuery'),
  databaseSchemaActionRoutineKindField: document.getElementById('databaseSchemaActionRoutineKindField'),
  databaseSchemaActionRoutineKind: document.getElementById('databaseSchemaActionRoutineKind'),
  databaseSchemaActionDefinitionField: document.getElementById('databaseSchemaActionDefinitionField'),
  databaseSchemaActionDefinition: document.getElementById('databaseSchemaActionDefinition'),
  databaseSchemaColumnsSection: document.getElementById('databaseSchemaColumnsSection'),
  databaseSchemaAddColumnButton: document.getElementById('databaseSchemaAddColumnButton'),
  databaseSchemaColumns: document.getElementById('databaseSchemaColumns'),
  databaseSchemaActionError: document.getElementById('databaseSchemaActionError'),
  databaseSchemaActionCloseButton: document.getElementById('databaseSchemaActionCloseButton'),
  databaseSchemaActionCancelButton: document.getElementById('databaseSchemaActionCancelButton'),
  databaseSchemaActionSubmitButton: document.getElementById('databaseSchemaActionSubmitButton'),
  databasePrincipalModal: document.getElementById('databasePrincipalModal'),
  databasePrincipalForm: document.getElementById('databasePrincipalForm'),
  databasePrincipalTitle: document.getElementById('databasePrincipalTitle'),
  databasePrincipalProfile: document.getElementById('databasePrincipalProfile'),
  databasePrincipalAction: document.getElementById('databasePrincipalAction'),
  databasePrincipalExistingField: document.getElementById('databasePrincipalExistingField'),
  databasePrincipalExisting: document.getElementById('databasePrincipalExisting'),
  databasePrincipalInventoryStatus: document.getElementById('databasePrincipalInventoryStatus'),
  databasePrincipalNameLabel: document.getElementById('databasePrincipalNameLabel'),
  databasePrincipalName: document.getElementById('databasePrincipalName'),
  databasePrincipalHostField: document.getElementById('databasePrincipalHostField'),
  databasePrincipalHost: document.getElementById('databasePrincipalHost'),
  databasePrincipalNewNameField: document.getElementById('databasePrincipalNewNameField'),
  databasePrincipalNewName: document.getElementById('databasePrincipalNewName'),
  databasePrincipalPasswordField: document.getElementById('databasePrincipalPasswordField'),
  databasePrincipalPassword: document.getElementById('databasePrincipalPassword'),
  databasePrincipalValidUntilField: document.getElementById('databasePrincipalValidUntilField'),
  databasePrincipalValidUntil: document.getElementById('databasePrincipalValidUntil'),
  databasePrincipalRoleOptions: document.getElementById('databasePrincipalRoleOptions'),
  databasePrincipalLogin: document.getElementById('databasePrincipalLogin'),
  databasePrincipalInherit: document.getElementById('databasePrincipalInherit'),
  databasePrincipalCreateDatabase: document.getElementById('databasePrincipalCreateDatabase'),
  databasePrincipalCreateRole: document.getElementById('databasePrincipalCreateRole'),
  databasePrincipalReplication: document.getElementById('databasePrincipalReplication'),
  databasePrincipalBypassRls: document.getElementById('databasePrincipalBypassRls'),
  databasePrincipalSuperuser: document.getElementById('databasePrincipalSuperuser'),
  databasePrincipalClearPasswordField: document.getElementById('databasePrincipalClearPasswordField'),
  databasePrincipalClearPassword: document.getElementById('databasePrincipalClearPassword'),
  databasePrincipalIfExistsField: document.getElementById('databasePrincipalIfExistsField'),
  databasePrincipalIfExists: document.getElementById('databasePrincipalIfExists'),
  databasePrincipalRoleField: document.getElementById('databasePrincipalRoleField'),
  databasePrincipalRole: document.getElementById('databasePrincipalRole'),
  databasePrincipalScopeField: document.getElementById('databasePrincipalScopeField'),
  databasePrincipalScope: document.getElementById('databasePrincipalScope'),
  databasePrincipalDatabaseField: document.getElementById('databasePrincipalDatabaseField'),
  databasePrincipalDatabase: document.getElementById('databasePrincipalDatabase'),
  databasePrincipalSchemaField: document.getElementById('databasePrincipalSchemaField'),
  databasePrincipalSchema: document.getElementById('databasePrincipalSchema'),
  databasePrincipalObjectField: document.getElementById('databasePrincipalObjectField'),
  databasePrincipalObject: document.getElementById('databasePrincipalObject'),
  databasePrincipalPrivilegesField: document.getElementById('databasePrincipalPrivilegesField'),
  databasePrincipalPrivileges: document.getElementById('databasePrincipalPrivileges'),
  databasePrincipalGrantOptionField: document.getElementById('databasePrincipalGrantOptionField'),
  databasePrincipalGrantOption: document.getElementById('databasePrincipalGrantOption'),
  databasePrincipalGrantOptionLabel: document.getElementById('databasePrincipalGrantOptionLabel'),
  databasePrincipalGrantInventoryStatus: document.getElementById('databasePrincipalGrantInventoryStatus'),
  databasePrincipalGrantInventory: document.getElementById('databasePrincipalGrantInventory'),
  databasePrincipalInspectButton: document.getElementById('databasePrincipalInspectButton'),
  databasePrincipalError: document.getElementById('databasePrincipalError'),
  databasePrincipalCloseButton: document.getElementById('databasePrincipalCloseButton'),
  databasePrincipalCancelButton: document.getElementById('databasePrincipalCancelButton'),
  databasePrincipalSubmitButton: document.getElementById('databasePrincipalSubmitButton'),
  databaseSavedQueryModal: document.getElementById('databaseSavedQueryModal'),
  databaseSavedQueryForm: document.getElementById('databaseSavedQueryForm'),
  databaseSavedQueryModalTitle: document.getElementById('databaseSavedQueryModalTitle'),
  databaseSavedQueryModalProfile: document.getElementById('databaseSavedQueryModalProfile'),
  databaseSavedQueryCloseButton: document.getElementById('databaseSavedQueryCloseButton'),
  databaseSavedQueryCancelButton: document.getElementById('databaseSavedQueryCancelButton'),
  databaseSavedQuerySubmitButton: document.getElementById('databaseSavedQuerySubmitButton'),
  databaseSavedQueryName: document.getElementById('databaseSavedQueryName'),
  databaseSavedQueryDescription: document.getElementById('databaseSavedQueryDescription'),
  databaseSavedQueryTags: document.getElementById('databaseSavedQueryTags'),
  databaseSavedQueryFormError: document.getElementById('databaseSavedQueryFormError'),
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
  commands: document.getElementById('commands'),
  projectTemplateDropdown: document.getElementById('projectTemplateDropdown'),
  projectTemplateSelect: document.getElementById('projectTemplateSelect'),
  projectTemplateButton: document.getElementById('projectTemplateButton'),
  projectTemplateLabel: document.getElementById('projectTemplateLabel'),
  projectTemplateMenu: document.getElementById('projectTemplateMenu'),
  runProjectButton: document.getElementById('runProjectButton'),
  saveCommandsButton: document.getElementById('saveCommandsButton'),
  editProjectButton: document.getElementById('editProjectButton'),
  deleteProjectButton: document.getElementById('deleteProjectButton'),
  emergencyStopButton: document.getElementById('emergencyStopButton'),
  connectTerminalButton: document.getElementById('connectTerminalButton'),
  terminalConnectOverlay: document.getElementById('terminalConnectOverlay'),
  terminalTabs: document.getElementById('terminalTabs'),
  terminalNewTabButton: document.getElementById('terminalNewTabButton'),
  disconnectTerminalButton: document.getElementById('disconnectTerminalButton'),
  scriptRail: document.getElementById('scriptRail'),
  scriptRailToggle: document.getElementById('scriptRailToggle'),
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
  modalProjectGroupDropdown: document.getElementById('modalProjectGroupDropdown'),
  modalProjectGroupButton: document.getElementById('modalProjectGroupButton'),
  modalProjectGroupLabel: document.getElementById('modalProjectGroupLabel'),
  modalProjectGroupMenu: document.getElementById('modalProjectGroupMenu'),
  modalServerTypeDropdown: document.getElementById('modalServerTypeDropdown'),
  modalServerType: document.getElementById('modalServerType'),
  modalServerTypeButton: document.getElementById('modalServerTypeButton'),
  modalServerTypeLabel: document.getElementById('modalServerTypeLabel'),
  modalServerTypeMenu: document.getElementById('modalServerTypeMenu'),
  modalTemplateField: document.getElementById('modalTemplateField'),
  modalTemplateDropdown: document.getElementById('modalTemplateDropdown'),
  modalTemplateSelect: document.getElementById('modalTemplateSelect'),
  modalTemplateButton: document.getElementById('modalTemplateButton'),
  modalTemplateLabel: document.getElementById('modalTemplateLabel'),
  modalTemplateMenu: document.getElementById('modalTemplateMenu'),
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
  modalAuthTypeDropdown: document.getElementById('modalAuthTypeDropdown'),
  modalAuthType: document.getElementById('modalAuthType'),
  modalAuthTypeButton: document.getElementById('modalAuthTypeButton'),
  modalAuthTypeLabel: document.getElementById('modalAuthTypeLabel'),
  modalAuthTypeMenu: document.getElementById('modalAuthTypeMenu'),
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
  templatePageForm: document.getElementById('templatePageForm'),
  templateEditorEmptyState: document.getElementById('templateEditorEmptyState'),
  templatePageCancelButton: document.getElementById('templatePageCancelButton'),
  templatePageSaveButton: document.getElementById('templatePageSaveButton'),
  templateCategoryChips: document.getElementById('templateCategoryChips'),
  importTemplatesButton: document.getElementById('importTemplatesButton'),
  exportTemplatesButton: document.getElementById('exportTemplatesButton'),
  newTemplateButton: document.getElementById('newTemplateButton'),
  deleteTemplateButton: document.getElementById('deleteTemplateButton'),
  duplicateTemplateButton: document.getElementById('duplicateTemplateButton'),
  templateSearch: document.getElementById('templateSearch'),
  templateList: document.getElementById('templateList'),
  templateName: document.getElementById('templateName'),
  templateCategory: document.getElementById('templateCategory'),
  templateCommands: document.getElementById('templateCommands'),
  templateVariableSummary: document.getElementById('templateVariableSummary'),
  templateEditorNote: document.getElementById('templateEditorNote'),
  toast: document.getElementById('toast'),
  sshRailToolbar: document.getElementById('sshRailToolbar'),
  sshDirectoryTab: document.getElementById('sshDirectoryTab'),
  sshScriptTab: document.getElementById('sshScriptTab'),
  sshDirectoryPanel: document.getElementById('sshDirectoryPanel'),
  sshScriptPanel: document.getElementById('sshScriptPanel'),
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
  exportPickerTitle: document.getElementById('exportPickerTitle'),
  exportPickerSubtitle: document.getElementById('exportPickerSubtitle'),
  exportPickerCloseButton: document.getElementById('exportPickerCloseButton'),
  exportPickerCancelButton: document.getElementById('exportPickerCancelButton'),
  exportPickerExportButton: document.getElementById('exportPickerExportButton'),
  exportPickerSearch: document.getElementById('exportPickerSearch'),
  exportPickerSelectAll: document.getElementById('exportPickerSelectAll'),
  exportPickerList: document.getElementById('exportPickerList'),
  exportPickerCount: document.getElementById('exportPickerCount'),
  duplicateTemplateModal: document.getElementById('duplicateTemplateModal'),
  duplicateTemplateForm: document.getElementById('duplicateTemplateForm'),
  duplicateTemplateCloseButton: document.getElementById('duplicateTemplateCloseButton'),
  duplicateTemplateCancelButton: document.getElementById('duplicateTemplateCancelButton'),
  duplicateTemplateSaveButton: document.getElementById('duplicateTemplateSaveButton'),
  duplicateTemplateName: document.getElementById('duplicateTemplateName'),
  duplicateTemplateCategory: document.getElementById('duplicateTemplateCategory'),
  variablePromptModal: document.getElementById('variablePromptModal'),
  variablePromptForm: document.getElementById('variablePromptForm'),
  variablePromptTitle: document.getElementById('variablePromptTitle'),
  variablePromptDetail: document.getElementById('variablePromptDetail'),
  variablePromptList: document.getElementById('variablePromptList'),
  variablePromptCloseButton: document.getElementById('variablePromptCloseButton'),
  variablePromptCancelButton: document.getElementById('variablePromptCancelButton'),
  variablePromptSaveButton: document.getElementById('variablePromptSaveButton'),
  variablePromptSaveLabel: document.getElementById('variablePromptSaveLabel'),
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
  confirmModalEyebrow: document.getElementById('confirmModalEyebrow'),
  confirmModalAccount: document.getElementById('confirmModalAccount'),
  confirmModalAccountLabel: document.getElementById('confirmModalAccountLabel'),
  confirmModalIconUse: document.getElementById('confirmModalIconUse'),
  confirmModalConfirmIconUse: document.getElementById('confirmModalConfirmIconUse'),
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
  themeOptions: Array.from(document.querySelectorAll('[data-theme-option]')),
  activeThemeLabel: document.getElementById('activeThemeLabel'),
  settingsLoginButtons: Array.from(document.querySelectorAll('[data-settings-login]')),
  settingsProfileAvatar: document.getElementById('settingsProfileAvatar'),
  settingsProfileName: document.getElementById('settingsProfileName'),
  settingsProfileEmail: document.getElementById('settingsProfileEmail'),
  settingsVerificationStatus: document.getElementById('settingsVerificationStatus'),
  settingsProfileNameInput: document.getElementById('settingsProfileNameInput'),
  settingsProfileEmailInput: document.getElementById('settingsProfileEmailInput'),
  settingsProfileSaveButton: document.getElementById('settingsProfileSaveButton'),
  settingsProfileLogoutButton: document.getElementById('settingsProfileLogoutButton'),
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
  incomingInvitesLists: document.querySelectorAll('[data-incoming-invites-list]'),
  pendingInvitesList: document.getElementById('pendingInvitesList'),
  teamCloudWarning: document.getElementById('teamCloudWarning'),
  createTeamModal: document.getElementById('createTeamModal'),
  createTeamForm: document.getElementById('createTeamForm'),
  createTeamCloseButton: document.getElementById('createTeamCloseButton'),
  createTeamCancelButton: document.getElementById('createTeamCancelButton'),
  createTeamName: document.getElementById('createTeamName')
};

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

function applyAppUpdateState(update = {}, { toastOnDownloaded = false } = {}) {
  const previousStatus = state.app.updates.status;
  state.app.updates = normalizeAppUpdateState(update);
  if (state.app.updates.currentVersion) state.app.version = state.app.updates.currentVersion;
  renderAppUpdateCard();
  renderTopUpdateAction();
  renderTopNotificationsMenu();
  if (toastOnDownloaded && previousStatus !== 'downloaded' && state.app.updates.status === 'downloaded') {
    const version = state.app.updates.downloadedVersion || state.app.updates.availableVersion || 'the latest release';
    showToast(`Update ${version} is ready. Restart DeployerX to install it.`);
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
      return 'Found';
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
    els.appUpdateCheckButton.title = update.canCheck ? '' : 'Update checks are not available for this build.';
  }
  if (els.appUpdateRestartButton) {
    els.appUpdateRestartButton.classList.toggle('hidden', !update.canInstall);
    els.appUpdateRestartButton.disabled = !update.canInstall;
  }
  if (els.appUpdateOpenReleasesButton) {
    els.appUpdateOpenReleasesButton.disabled = !update.releasePageUrl;
  }
}

function renderTopUpdateAction() {
  if (!els.topUpdateButton || !els.topUpdateButtonLabel) return;
  const update = normalizeAppUpdateState(state.app.updates);
  const visible = ['available', 'downloading', 'downloaded', 'manual-update'].includes(update.status);
  const version = update.downloadedVersion || update.availableVersion || '';

  els.topUpdateButton.classList.toggle('hidden', !visible);
  els.topUpdateButton.dataset.status = update.status || 'idle';
  els.topUpdateButton.disabled = update.status === 'available' || update.status === 'downloading';

  if (update.status === 'downloaded') {
    els.topUpdateButtonLabel.textContent = 'Update now';
    els.topUpdateButton.title = version ? `Restart and install DeployerX ${version}` : 'Restart and install the downloaded update';
    els.topUpdateButton.setAttribute('aria-label', els.topUpdateButton.title);
    return;
  }

  if (update.status === 'downloading') {
    const percent = Math.max(0, Math.min(100, Math.round(update.downloadPercent)));
    els.topUpdateButtonLabel.textContent = `Downloading ${percent}%`;
    els.topUpdateButton.title = version ? `Downloading DeployerX ${version}` : 'Downloading application update';
    els.topUpdateButton.setAttribute('aria-label', `${els.topUpdateButton.title}, ${percent}% complete`);
    return;
  }

  els.topUpdateButtonLabel.textContent = 'Update available';
  els.topUpdateButton.title = update.status === 'manual-update'
    ? 'Automatic update metadata is unavailable. Open update settings for details.'
    : (version ? `DeployerX ${version} is available and will download automatically` : 'An update is available and will download automatically');
  els.topUpdateButton.setAttribute('aria-label', els.topUpdateButton.title);
}

let toastTimer = null;
let dashboardRefreshTimer = null;
let workspaceRefreshTimer = null;
let workspaceRefreshInFlight = false;
let dashboardRefreshInFlight = false;
let dashboardOperationsLoaded = false;
let confirmModalResolve = null;
let confirmModalFocusOrigin = null;
let variablePromptResolve = null;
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

function normalizeCommands(value) {
  return value
    .split('\n')
    .map((command) => command.trim())
    .filter(Boolean);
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

function extractTemplateVariables(commands) {
  const names = new Set();
  const commandList = Array.isArray(commands) ? commands : normalizeCommands(String(commands ?? ''));

  for (const command of commandList) {
    for (const match of String(command).matchAll(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g)) {
      names.add(match[1]);
    }
  }

  return [...names].sort((first, second) => first.localeCompare(second));
}

function projectVariableMap(project) {
  const customVariables = normalizeVariables(project?.variables);
  const builtInVariables = {
    project_name: project?.name || '',
    server_group: project?.group || '',
    server_type: project?.serverType || '',
    ssh_host: project?.ssh?.host || '',
    ssh_port: String(project?.ssh?.port || 22),
    ssh_username: project?.ssh?.username || ''
  };

  for (const name of builtInVariableNames) {
    if (String(customVariables[name] || '').trim() === '') delete customVariables[name];
  }

  return {
    ...builtInVariables,
    ...customVariables
  };
}

function resolveCommandVariables(command, project) {
  const variables = projectVariableMap(project);
  return String(command).replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (token, name) =>
    Object.prototype.hasOwnProperty.call(variables, name) ? variables[name] : token
  );
}

function resolveTemplateCommands(commands, project) {
  return (Array.isArray(commands) ? commands : []).map((command) => resolveCommandVariables(command, project));
}

function missingTemplateVariables(commands, project) {
  const variables = projectVariableMap(project);
  return extractTemplateVariables(commands).filter(
    (name) => !Object.prototype.hasOwnProperty.call(variables, name) || String(variables[name]).trim() === ''
  );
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

function normalizeTemplateCategory(category) {
  const trimmed = String(category || '').trim();
  return templateCategories.includes(trimmed) ? trimmed : 'Server';
}

function normalizeTemplate(template = {}) {
  const commands = Array.isArray(template.commands) ? template.commands : [];
  return {
    ...template,
    category: normalizeTemplateCategory(template.category),
    commands,
    variables: Array.isArray(template.variables) ? template.variables : extractTemplateVariables(commands),
    builtIn: Boolean(template.builtIn),
    readOnly: Boolean(template.readOnly),
    source: template.source ? String(template.source) : template.builtIn ? 'library' : 'user'
  };
}

function isBuiltInTemplate(template) {
  return Boolean(template?.builtIn || template?.readOnly || template?.source === 'library');
}

function getTemplateById(templateId) {
  return state.templates.find((item) => String(item.id) === String(templateId)) || null;
}

function projectBadge(project) {
  return (project.name || 'DX').slice(0, 2).toUpperCase();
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

function workspaceStorageScope() {
  return state.setup.mode === 'cloud' && state.teams.activeTeamId
    ? `team:${state.teams.activeTeamId}`
    : 'offline';
}

function serverGroupStorageKey() {
  return `${SERVER_GROUPS_STORAGE_KEY}:${workspaceStorageScope()}`;
}

function readStoredServerGroups() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(serverGroupStorageKey()) || '[]');
    return dedupeServerGroups(Array.isArray(stored) ? stored : []);
  } catch {
    return [];
  }
}

function persistServerGroups() {
  state.serverGroups = dedupeServerGroups(state.serverGroups);
  try {
    window.localStorage.setItem(serverGroupStorageKey(), JSON.stringify(state.serverGroups));
  } catch {
    // Group assignments still remain persisted with their servers.
  }
}

function rememberServerGroups(...names) {
  state.serverGroups = dedupeServerGroups([...state.serverGroups, ...names]);
  persistServerGroups();
}

function normalizeSidebarOrder(order = {}) {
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
    projects: uniqueStrings(order.projects)
  };
}

function sidebarOrderStorageKey() {
  return `${SERVER_SIDEBAR_ORDER_STORAGE_KEY}:${workspaceStorageScope()}`;
}

function readStoredSidebarOrder() {
  try {
    return normalizeSidebarOrder(JSON.parse(window.localStorage.getItem(sidebarOrderStorageKey()) || '{}'));
  } catch {
    return normalizeSidebarOrder();
  }
}

function persistSidebarOrder() {
  state.sidebarOrder = normalizeSidebarOrder(state.sidebarOrder);
  try {
    window.localStorage.setItem(sidebarOrderStorageKey(), JSON.stringify(state.sidebarOrder));
  } catch {
    // The visual order falls back to server and group names when storage is unavailable.
  }
}

function reconcileSidebarOrder() {
  const groupNames = dedupeServerGroups(state.projects.map((project) => serverGroupName(project)));
  if (state.projects.some((project) => !normalizeServerGroupName(project.group))) groupNames.push('Ungrouped');
  const canonicalGroups = new Map(groupNames.map((name) => [name.toLocaleLowerCase(), name]));
  const orderedGroups = state.sidebarOrder.groups
    .map((name) => canonicalGroups.get(name.toLocaleLowerCase()))
    .filter(Boolean);
  const orderedGroupKeys = new Set(orderedGroups.map((name) => name.toLocaleLowerCase()));
  orderedGroups.push(...groupNames.filter((name) => !orderedGroupKeys.has(name.toLocaleLowerCase())).sort((a, b) => a.localeCompare(b)));

  const projectIds = state.projects.map((project) => String(project.id));
  const projectIdSet = new Set(projectIds);
  const orderedProjects = state.sidebarOrder.projects.filter((id) => projectIdSet.has(String(id)));
  const orderedProjectIds = new Set(orderedProjects);
  const missingProjects = state.projects.filter((project) => !orderedProjectIds.has(String(project.id)));
  if (!orderedProjects.length) {
    missingProjects.sort((first, second) => {
      const groupComparison = serverGroupName(first).localeCompare(serverGroupName(second));
      return groupComparison || (first.name || '').localeCompare(second.name || '');
    });
  }
  orderedProjects.push(...missingProjects.map((project) => String(project.id)));
  state.sidebarOrder = { groups: orderedGroups, projects: orderedProjects };
  persistSidebarOrder();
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

function closeModalProjectGroupMenu({ focusTrigger = false } = {}) {
  els.modalProjectGroupMenu.classList.add('hidden');
  els.modalProjectGroupMenu.classList.remove('opens-up');
  els.modalProjectGroupMenu.style.removeProperty('top');
  els.modalProjectGroupMenu.style.removeProperty('right');
  els.modalProjectGroupMenu.style.removeProperty('bottom');
  els.modalProjectGroupMenu.style.removeProperty('left');
  els.modalProjectGroupMenu.style.removeProperty('width');
  els.modalProjectGroupButton.setAttribute('aria-expanded', 'false');
  if (focusTrigger) els.modalProjectGroupButton.focus();
}

function renderProjectGroupOptions(selectedValue = els.modalProjectGroup.value, { keepOpen = false } = {}) {
  if (!els.modalProjectGroupMenu) return;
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

  const selectedLabel = selectedGroup || 'Ungrouped';
  els.modalProjectGroupLabel.textContent = selectedLabel;
  els.modalProjectGroupButton.setAttribute('aria-label', `Group: ${selectedLabel}`);
  els.modalProjectGroupMenu.replaceChildren();
  const optionList = document.createElement('div');
  optionList.className = 'group-option-list';
  optionList.setAttribute('role', 'listbox');
  optionList.setAttribute('aria-label', 'Choose saved group');

  for (const group of choices) {
    const optionButton = document.createElement('button');
    const isSelected = group.toLocaleLowerCase() === selectedGroup.toLocaleLowerCase();
    optionButton.type = 'button';
    optionButton.className = 'workspace-switcher-option';
    optionButton.dataset.projectGroup = group;
    optionButton.setAttribute('role', 'option');
    optionButton.setAttribute('aria-selected', String(isSelected));
    optionButton.tabIndex = -1;
    optionButton.innerHTML = `<span>${escapeHtml(group || 'Ungrouped')}</span>${isSelected ? icon('check') : ''}`;
    optionList.appendChild(optionButton);
  }

  els.modalProjectGroupMenu.appendChild(optionList);
  const createFooter = document.createElement('div');
  createFooter.className = 'group-create-footer';
  const createButton = document.createElement('button');
  createButton.type = 'button';
  createButton.className = 'workspace-switcher-option group-create-option';
  createButton.dataset.createProjectGroup = '';
  createButton.innerHTML = `${icon('plus')}<span>Create group</span>`;
  createFooter.appendChild(createButton);
  els.modalProjectGroupMenu.appendChild(createFooter);

  if (keepOpen) {
    els.modalProjectGroupMenu.classList.remove('hidden');
    els.modalProjectGroupButton.setAttribute('aria-expanded', 'true');
  } else {
    closeModalProjectGroupMenu();
  }
}

function positionModalProjectGroupMenu() {
  const triggerRect = els.modalProjectGroupButton.getBoundingClientRect();
  const viewportGap = 8;
  const menuGap = 6;
  const width = Math.min(triggerRect.width, window.innerWidth - viewportGap * 2);
  const desiredMenuHeight = Math.ceil(els.modalProjectGroupMenu.getBoundingClientRect().height);
  const spaceBelow = Math.max(0, window.innerHeight - triggerRect.bottom - viewportGap - menuGap);
  const spaceAbove = Math.max(0, triggerRect.top - viewportGap - menuGap);
  const opensUp = spaceBelow < desiredMenuHeight && spaceAbove > spaceBelow;
  const left = Math.min(Math.max(viewportGap, triggerRect.left), window.innerWidth - width - viewportGap);
  els.modalProjectGroupMenu.classList.toggle('opens-up', opensUp);
  els.modalProjectGroupMenu.style.left = `${left}px`;
  els.modalProjectGroupMenu.style.width = `${width}px`;
  els.modalProjectGroupMenu.style.top = opensUp ? 'auto' : `${triggerRect.bottom + menuGap}px`;
  els.modalProjectGroupMenu.style.bottom = opensUp ? `${window.innerHeight - triggerRect.top + menuGap}px` : 'auto';
}

function openModalProjectGroupMenu() {
  els.modalProjectGroupMenu.classList.remove('hidden', 'opens-up');
  els.modalProjectGroupMenu.style.visibility = 'hidden';
  positionModalProjectGroupMenu();
  els.modalProjectGroupMenu.style.removeProperty('visibility');
  els.modalProjectGroupButton.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => {
    const selected = els.modalProjectGroupMenu.querySelector('[aria-selected="true"]');
    (selected || els.modalProjectGroupMenu.querySelector('.workspace-switcher-option'))?.focus();
  });
}

function openServerGroupModal({ group = '', selectOnSave = false } = {}) {
  const originalName = normalizeServerGroupName(group);
  state.serverGroupModal = {
    mode: originalName ? 'edit' : 'create',
    originalName,
    selectOnSave: Boolean(selectOnSave)
  };
  closeModalProjectGroupMenu();
  els.serverGroupModalTitle.textContent = originalName ? 'Rename group' : 'Create group';
  els.serverGroupModalSubtitle.textContent = originalName
    ? 'The new name will be applied to every server in this group.'
    : 'Add a group that can be selected from any server popup.';
  els.serverGroupSaveLabel.textContent = originalName ? 'Save changes' : 'Create group';
  els.serverGroupName.value = originalName;
  els.serverGroupName.setCustomValidity('');
  setModalVisible(true, els.serverGroupModal);
  requestAnimationFrame(() => {
    els.serverGroupName.focus();
    if (originalName) els.serverGroupName.select();
  });
}

function closeServerGroupModal() {
  setModalVisible(false, els.serverGroupModal);
  els.serverGroupForm.reset();
  els.serverGroupName.setCustomValidity('');
  state.serverGroupModal = { mode: 'create', originalName: '', selectOnSave: false };
}

function validateServerGroupName(name, originalName = '') {
  if (!name) return 'Enter a group name.';
  if (name.toLocaleLowerCase() === 'ungrouped') return 'Ungrouped is reserved for servers without a group.';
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
    await refreshProjectsAndTemplates().catch(() => {});
    throw error;
  }
}

function replaceServerGroupInCatalog(originalName, nextName = '') {
  const originalKey = originalName.toLocaleLowerCase();
  state.serverGroups = state.serverGroups.filter((group) => group.toLocaleLowerCase() !== originalKey);
  if (nextName) state.serverGroups.push(nextName);
  persistServerGroups();
  state.sidebarOrder.groups = state.sidebarOrder.groups
    .map((group) => group.toLocaleLowerCase() === originalKey ? nextName : group)
    .filter(Boolean);
  persistSidebarOrder();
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
          <small>${serverCount} server${serverCount === 1 ? '' : 's'}</small>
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
  showToast(editing ? 'Server group renamed' : 'Server group created');
}

async function deleteServerGroup(group, button) {
  const normalizedGroup = normalizeServerGroupName(group);
  const serverCount = state.projects.filter(
    (project) => normalizeServerGroupName(project.group).toLocaleLowerCase() === normalizedGroup.toLocaleLowerCase()
  ).length;
  const confirmed = await confirmDangerousAction(
    `Delete ${normalizedGroup}?`,
    serverCount
      ? `${serverCount} server${serverCount === 1 ? '' : 's'} will be moved to Ungrouped. The servers will not be deleted.`
      : 'The group will be removed. No servers will be deleted.',
    'Delete group'
  );
  if (!confirmed) return;

  await withButtonLoading(`server-group:delete:${normalizedGroup.toLocaleLowerCase()}`, button, async () => {
    await updateServersInGroup(normalizedGroup, '');
    replaceServerGroupInCatalog(normalizedGroup);
  });
  renderServerGroupsSettings();
  renderProjects();
  showToast('Server group deleted');
}

function groupProjects(projects = state.projects) {
  const groups = new Map();
  for (const project of projects) {
    const name = serverGroupName(project);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(project);
  }
  const groupOrder = new Map(state.sidebarOrder.groups.map((name, index) => [name.toLocaleLowerCase(), index]));
  const projectOrder = new Map(state.sidebarOrder.projects.map((id, index) => [String(id), index]));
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
  const total = projects.length;
  let sshConnected = 0;
  let ftpConnected = 0;
  let commands = 0;
  const groups = new Set();

  for (const project of projects) {
    const connection = projectConnectionState(project.id);
    if (connection.ssh) sshConnected += 1;
    if (connection.ftp) ftpConnected += 1;
    commands += project.commands?.length || 0;
    groups.add(serverGroupName(project));
  }

  return {
    total,
    groups: groups.size,
    sshConnected,
    ftpConnected,
    commands,
    disconnected: total - sshConnected
  };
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
    label: normalizedType || 'Server',
  };
  return `<span class="project-os-icon" title="${escapeHtml(os.label)}">${icon(os.icon)}</span>`;
}

function serverTypeLabel(serverType) {
  const normalizedType = String(serverType || '').trim().toLowerCase();
  return SERVER_TYPE_ICONS[normalizedType]?.label || normalizedType || 'Server';
}

function serverHost(project) {
  return isVncServerType(project?.serverType)
    ? windowsConnection(project).host || ''
    : project?.ssh?.host || project?.ftp?.host || '';
}

function formatDateTime(value) {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Never';
  return date.toLocaleString();
}

function dropdownVerticalSpace(trigger, edgePadding = 8) {
  const triggerRect = trigger.getBoundingClientRect();
  const clippingContainer = trigger.closest('.modal-body');
  const clippingRect = clippingContainer?.getBoundingClientRect();
  const topBoundary = Math.max(0, clippingRect?.top ?? 0);
  const bottomBoundary = Math.min(window.innerHeight, clippingRect?.bottom ?? window.innerHeight);
  return {
    spaceBelow: Math.max(0, bottomBoundary - triggerRect.bottom - edgePadding),
    spaceAbove: Math.max(0, triggerRect.top - topBoundary - edgePadding)
  };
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

let openProjectDropdown = null;
let projectDropdownId = 0;
const projectDropdownForms = new WeakSet();

function projectDropdownName(select) {
  if (select.getAttribute('aria-label')) return select.getAttribute('aria-label');
  const field = select.closest('.field, label');
  const label = field?.querySelector(':scope > span');
  return label?.textContent?.trim() || 'Select option';
}

function renderProjectDropdown(controller) {
  const { select, button, label } = controller;
  const options = Array.from(select.options);
  const selected = options.find((option) => option.selected) || options[0];
  label.textContent = selected?.textContent || 'Select option';
  button.title = selected?.textContent || '';
  button.disabled = select.disabled;
  button.setAttribute('aria-label', `${controller.name}: ${selected?.textContent || 'Select option'}`);
  button.setAttribute('aria-invalid', select.matches(':invalid') ? 'true' : 'false');
  if (!openProjectDropdown || openProjectDropdown !== controller) return;
  const optionMarkup = options.map((option) => {
    const isSelected = option === selected;
    return `<button class="workspace-switcher-option" type="button" role="option" data-project-dropdown-value="${escapeHtml(option.value)}" aria-selected="${isSelected}" tabindex="-1" ${option.disabled ? 'disabled' : ''}><span>${escapeHtml(option.textContent)}</span>${isSelected ? icon('check') : ''}</button>`;
  }).join('');
  const searchMarkup = controller.searchable
    ? `<div class="project-dropdown-search"><input class="project-dropdown-search-input" type="search" value="${escapeHtml(controller.searchQuery)}" placeholder="${escapeHtml(select.dataset.searchPlaceholder || 'Search options (regex)...')}" aria-label="${escapeHtml(select.dataset.searchPlaceholder || 'Search options with a regular expression')}" aria-controls="${controller.optionsId}" aria-describedby="${controller.statusId}" maxlength="200" autocomplete="off" spellcheck="false" data-project-dropdown-search-input /></div>`
    : '';
  const emptyMarkup = controller.searchable
    ? `<div id="${controller.statusId}" class="project-dropdown-empty hidden" role="status" aria-live="polite">${escapeHtml(select.dataset.searchEmpty || 'No matching options.')}</div>`
    : '';
  controller.menu.innerHTML = `${searchMarkup}<div id="${controller.optionsId}" role="listbox" aria-label="${escapeHtml(controller.name)}">${optionMarkup}</div>${emptyMarkup}`;
  filterProjectDropdownOptions(controller);
}

function filterProjectDropdownOptions(controller) {
  const query = controller.searchQuery.trim();
  let pattern = null;
  let invalid = false;
  try { if (query) pattern = new RegExp(query, 'i'); }
  catch { invalid = true; }
  const options = Array.from(controller.menu.querySelectorAll('.workspace-switcher-option'));
  let visibleOptions = 0;
  for (const option of options) {
    const visible = !query || (!invalid && pattern.test(option.textContent));
    option.hidden = !visible;
    if (visible) visibleOptions += 1;
  }
  const search = controller.menu.querySelector('[data-project-dropdown-search-input]');
  if (search) {
    if (invalid) search.setAttribute('aria-invalid', 'true');
    else search.removeAttribute('aria-invalid');
  }
  if (search) search.title = invalid ? 'Invalid regular expression.' : '';
  const status = controller.menu.querySelector('.project-dropdown-empty');
  if (status) {
    status.textContent = invalid ? 'Invalid regular expression.' : controller.select.dataset.searchEmpty || 'No matching options.';
    status.classList.toggle('hidden', !invalid && visibleOptions > 0);
  }
}

function closeProjectDropdown({ focusTrigger = false } = {}) {
  const controller = openProjectDropdown;
  if (!controller) return;
  controller.wrapper.classList.remove('is-open');
  controller.menu.classList.add('hidden');
  controller.button.setAttribute('aria-expanded', 'false');
  controller.menu.style.removeProperty('top');
  controller.menu.style.removeProperty('bottom');
  controller.menu.style.removeProperty('left');
  controller.menu.style.removeProperty('width');
  controller.menu.style.removeProperty('max-height');
  controller.searchQuery = '';
  openProjectDropdown = null;
  if (focusTrigger && controller.wrapper.isConnected) controller.button.focus();
}

function positionProjectDropdown(controller) {
  const rect = controller.button.getBoundingClientRect();
  const viewportGap = 8;
  const menuGap = 6;
  const minimumWidth = 180;
  const width = Math.min(Math.max(rect.width, minimumWidth), window.innerWidth - viewportGap * 2);
  const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - viewportGap - menuGap);
  const spaceAbove = Math.max(0, rect.top - viewportGap - menuGap);
  const opensUp = spaceBelow < 180 && spaceAbove > spaceBelow;
  const maxHeight = Math.max(120, Math.min(280, opensUp ? spaceAbove : spaceBelow));
  const left = Math.min(Math.max(viewportGap, rect.left), window.innerWidth - width - viewportGap);
  controller.menu.style.left = `${left}px`;
  controller.menu.style.width = `${width}px`;
  controller.menu.style.maxHeight = `${maxHeight}px`;
  controller.menu.style.top = opensUp ? 'auto' : `${rect.bottom + menuGap}px`;
  controller.menu.style.bottom = opensUp ? `${window.innerHeight - rect.top + menuGap}px` : 'auto';
}

function openEnhancedProjectDropdown(controller, { focusLast = false } = {}) {
  if (controller.select.disabled) return;
  closeProjectDropdown();
  openProjectDropdown = controller;
  controller.wrapper.classList.add('is-open');
  controller.button.setAttribute('aria-expanded', 'true');
  controller.menu.classList.remove('hidden');
  renderProjectDropdown(controller);
  positionProjectDropdown(controller);
  requestAnimationFrame(() => {
    const search = controller.menu.querySelector('[data-project-dropdown-search-input]');
    const options = Array.from(controller.menu.querySelectorAll('.workspace-switcher-option:not(:disabled)'));
    const selected = controller.menu.querySelector('[aria-selected="true"]:not(:disabled)');
    (search || (focusLast ? options.at(-1) : selected || options[0]))?.focus();
  });
}

function enhanceProjectDropdown(select) {
  if (!(select instanceof HTMLSelectElement) || select.multiple || select.dataset.projectDropdownEnhanced === 'true') return;
  if (select.classList.contains('hidden') || select.closest('.top-workspace-switcher')) return;
  select.dataset.projectDropdownEnhanced = 'true';
  const id = select.id || `projectDropdown${++projectDropdownId}`;
  const menuId = `${id}ComponentMenu`;
  const optionsId = `${menuId}Options`;
  const statusId = `${menuId}Status`;
  const wrapper = document.createElement('div');
  wrapper.className = 'project-dropdown top-workspace-switcher';
  wrapper.dataset.selectId = id;
  const button = document.createElement('button');
  button.className = 'workspace-switcher-trigger';
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', optionsId);
  const label = document.createElement('span');
  label.className = 'workspace-switcher-label';
  const chevron = document.createElement('span');
  chevron.className = 'workspace-switcher-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  button.append(label, chevron);
  const menu = document.createElement('div');
  menu.id = menuId;
  menu.className = 'workspace-switcher-menu project-dropdown-menu hidden';
  select.before(wrapper);
  wrapper.append(select, button, menu);
  select.classList.add('project-dropdown-native');
  const originalTabIndex = select.getAttribute('tabindex');
  select.tabIndex = -1;
  const controller = {
    select,
    wrapper,
    button,
    label,
    menu,
    name: projectDropdownName(select),
    optionsId,
    statusId,
    originalTabIndex,
    searchable: select.dataset.projectDropdownSearch === 'true',
    searchQuery: ''
  };

  const valueDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  if (valueDescriptor?.get && valueDescriptor?.set) {
    Object.defineProperty(select, 'value', {
      configurable: true,
      enumerable: valueDescriptor.enumerable,
      get() { return valueDescriptor.get.call(this); },
      set(value) {
        valueDescriptor.set.call(this, value);
        queueMicrotask(() => { if (wrapper.isConnected) renderProjectDropdown(controller); });
      }
    });
  }

  button.addEventListener('click', () => {
    if (openProjectDropdown === controller) closeProjectDropdown();
    else openEnhancedProjectDropdown(controller);
  });
  button.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    openEnhancedProjectDropdown(controller, { focusLast: event.key === 'ArrowUp' });
  });
  menu.addEventListener('click', (event) => {
    const option = event.target.closest('[data-project-dropdown-value]');
    if (!option || option.disabled) return;
    select.value = option.dataset.projectDropdownValue;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    renderProjectDropdown(controller);
    closeProjectDropdown({ focusTrigger: true });
  });
  menu.addEventListener('input', (event) => {
    if (!event.target.matches('[data-project-dropdown-search-input]')) return;
    controller.searchQuery = event.target.value;
    filterProjectDropdownOptions(controller);
  });
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      closeProjectDropdown({ focusTrigger: event.key === 'Escape' });
      return;
    }
    const options = Array.from(menu.querySelectorAll('.workspace-switcher-option:not(:disabled):not([hidden])'));
    const search = menu.querySelector('[data-project-dropdown-search-input]');
    if (document.activeElement === search) {
      if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key) || !options.length) return;
      event.preventDefault();
      if (event.key === 'Enter') options[0].click();
      else (event.key === 'ArrowDown' ? options[0] : options.at(-1)).focus();
      return;
    }
    if (!options.length) return;
    const currentIndex = options.indexOf(document.activeElement);
    let nextIndex = currentIndex;
    if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
    else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = options.length - 1;
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      document.activeElement?.click();
      return;
    } else return;
    event.preventDefault();
    options[nextIndex]?.focus();
  });
  select.addEventListener('change', () => renderProjectDropdown(controller));
  select.addEventListener('focus', () => button.focus());
  select.addEventListener('invalid', (event) => {
    event.preventDefault();
    button.setAttribute('aria-invalid', 'true');
    button.focus();
  });
  new MutationObserver(() => renderProjectDropdown(controller)).observe(select, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'label', 'selected']
  });
  const form = select.form;
  if (form && !projectDropdownForms.has(form)) {
    projectDropdownForms.add(form);
    form.addEventListener('reset', () => window.setTimeout(() => {
      form.querySelectorAll('select[data-project-dropdown-enhanced="true"]').forEach((field) => field.dispatchEvent(new Event('change')));
    }, 0));
  }
  renderProjectDropdown(controller);
}

function enhanceProjectDropdowns(root = document) {
  if (root instanceof HTMLSelectElement) enhanceProjectDropdown(root);
  root.querySelectorAll?.('select').forEach(enhanceProjectDropdown);
}

function initializeProjectDropdowns() {
  enhanceProjectDropdowns();
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element) enhanceProjectDropdowns(node);
      }
    }
    if (openProjectDropdown && !openProjectDropdown.wrapper.isConnected) closeProjectDropdown();
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', (event) => {
    if (openProjectDropdown && !openProjectDropdown.wrapper.contains(event.target)) closeProjectDropdown();
  });
  window.addEventListener('resize', () => { if (openProjectDropdown) positionProjectDropdown(openProjectDropdown); });
  window.addEventListener('scroll', (event) => {
    if (openProjectDropdown && !openProjectDropdown.menu.contains(event.target)) closeProjectDropdown();
  }, true);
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
    || !activeWorkspaceCanUseServer('server.terminal.open', state.activeProject?.id);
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
  renderProjects();
}

function updateVncDisplaySelector(displays = [], selectedDisplayId = 'all') {
  vncDisplays = Array.isArray(displays) ? displays : [];
  selectedVncDisplayId = String(selectedDisplayId || 'all');
  const visible = state.rdpStatus === 'connected'
    && state.rdpProtocol === 'vnc'
    && state.rdpProjectId === state.activeProject?.id
    && windowsConnectionProtocol(state.activeProject) === 'vnc'
    && vncDisplays.length > 1;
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

async function connectRdp() {
  const project = state.activeProject;
  if (!isRdpProject(project) || state.rdpStatus === 'connecting') return;
  if (!activeWorkspaceCanUseServer('server.terminal.open', project.id)) {
    showAlert('You do not have permission to open a remote session for this server.');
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
    rdpTransportErrorMessage = '';
    setRdpStatus('connecting', `Connecting to ${connection.host}:${connection.port || defaultPort}...`);
    const clientModule = await prepareRdpClient(protocol);
    if (attempt !== remoteConnectAttempt) return;
    const responsePromise = withButtonLoading(`${protocol}:connect`, els.connectRdpButton, () =>
      protocol === 'rdp'
        ? window.deployerx.startRdp({ projectId: project.id, rdp: { host: connection.host, port: connection.port || defaultPort } })
        : window.deployerx.startVnc({ projectId: project.id, vnc: { host: connection.host, port: connection.port || defaultPort } })
    );
    const response = await responsePromise;
    if (!response) throw new Error('Remote connection startup was interrupted.');
    if (attempt !== remoteConnectAttempt) {
      await stopRemoteSession(protocol, response.sessionId);
      return;
    }
    state.rdpSessionId = response.sessionId;
    state.rdpProjectId = project.id;
    state.rdpProtocol = protocol;
    els.connectRdpButton.disabled = true;
    els.disconnectTerminalButton.disabled = false;
    const sessionId = response.sessionId;
    const callbacks = {
      readClipboard: () => window.deployerx.readClipboard(),
      writeClipboard: (text) => window.deployerx.writeClipboard(text),
      onEscape: () => {
        if (!state.rdpFullscreen) return false;
        toggleRdpFullscreen().catch((error) => showAlert(error.message || 'Could not exit full view.'));
        return true;
      },
      onConnected: () => {
        if (activeRdpClient !== client || state.rdpSessionId !== sessionId) return;
        rdpTransportErrorMessage = '';
        setRdpStatus('connected', 'Connected');
        client.syncKeyboardFocus?.();
        if (protocol === 'vnc') updateVncDisplaySelector(vncDisplays, selectedVncDisplayId);
      },
      onDisplaysChanged: (displays, selectedDisplayId) => {
        if (activeRdpClient === client && state.rdpSessionId === sessionId && protocol === 'vnc') {
          updateVncDisplaySelector(displays, selectedDisplayId);
        }
      },
      onSessionReady: (message) => {
        if (activeRdpClient === client && state.rdpSessionId === sessionId) setRdpStatus('connecting', message || 'Secured. Waiting for the Windows desktop...');
      },
      onEnded: (message) => {
        if (activeRdpClient !== client) return;
        activeRdpClient = null;
        if (state.rdpSessionId === sessionId) {
          state.rdpSessionId = null;
          state.rdpProjectId = '';
          state.rdpProtocol = '';
          setRdpStatus('disconnected', rdpTransportErrorMessage || message || 'Not connected', project.id);
        }
        stopRemoteSession(protocol, sessionId).catch(() => {});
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
          verifyServer: fingerprint => confirmDangerousAction(
            `Trust the VNC server at ${response.destination} for this session?`,
            `Verify its SHA-256 key fingerprint with the server administrator. ${fingerprint}`, 'Trust server'),
          isActive: () => state.currentView === 'project' && state.rdpProjectId === state.activeProject?.id && state.rdpStatus === 'connected' });
    activeRdpClient = client;
    await client.connect(protocol === 'rdp' ? {
      destination: response.destination,
      proxyUrl: response.proxyUrl,
      username: connection.username,
      domain: connection.domain,
      password: connection.password
    } : {
      proxyUrl: response.proxyUrl,
      username: connection.username,
      password: connection.password
    });
  } catch (error) {
    if (attempt !== remoteConnectAttempt) return;
    const message = rdpMessage(rdpTransportErrorMessage, '') || rdpMessage(error.message, `Could not start ${protocol.toUpperCase()}.`);
    rdpTransportErrorMessage = '';
    activeRdpClient = null;
    if (state.rdpSessionId) stopRemoteSession(protocol, state.rdpSessionId).catch(() => {});
    state.rdpSessionId = null;
    state.rdpProjectId = '';
    state.rdpProtocol = '';
    setRdpStatus('error', message, project.id);
    showAlert(message);
  }
}

async function disconnectRdp({ confirm = true } = {}) {
  if (!state.rdpSessionId) return;
  const protocol = state.rdpProtocol || windowsConnectionProtocol();
  const sessionId = state.rdpSessionId;
  const projectId = state.rdpProjectId;
  if (confirm) {
    const ok = await confirmDangerousAction(
      `Disconnect the ${protocol.toUpperCase()} session?`,
      'The remote Windows session remains signed in unless Windows signs it out.',
      'Disconnect'
    );
    if (!ok || state.rdpSessionId !== sessionId) return;
  }
  ++remoteConnectAttempt;
  const client = activeRdpClient;
  activeRdpClient = null;
  client?.disconnect();
  await stopRemoteSession(protocol, sessionId);
  if (state.rdpSessionId === sessionId) {
    state.rdpSessionId = null;
    state.rdpProjectId = '';
    state.rdpProtocol = '';
    setRdpStatus('disconnected', 'Not connected', projectId);
  }
}

async function toggleRdpFullscreen() {
  if (!isRdpProject() || rdpFullscreenTransitionPending) return;
  const requested = !state.rdpFullscreen;
  const previous = state.rdpFullscreen;
  rdpFullscreenTransitionPending = true;
  [els.rdpHeaderFullscreenButton, els.rdpFullscreenButton].forEach((button) => { button.disabled = true; });
  try {
    const enabled = await window.deployerx.setVncFullscreen({ enabled: requested });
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
    requestAnimationFrame(() => activeRdpClient?.focus());
    settleRdpFullscreenSize();
  } else {
    rdpFullscreenResizeTimers.forEach(clearTimeout);
    rdpFullscreenResizeTimers = [];
  }
  requestAnimationFrame(syncRdpSize);
}

const DATABASE_DRIVER_UI = Object.freeze({
  postgresql: Object.freeze({ name: 'PostgreSQL', defaultPort: 5432, defaultUsername: 'postgres', capabilities: Object.freeze({ schemas: true, fileBased: false, supportsSsl: true, supportsSsh: true, connectionString: true }) }),
  mysql: Object.freeze({ name: 'MySQL / MariaDB', defaultPort: 3306, defaultUsername: 'root', capabilities: Object.freeze({ schemas: false, fileBased: false, supportsSsl: true, supportsSsh: true, connectionString: true }) }),
  sqlite: Object.freeze({ name: 'SQLite', defaultPort: null, defaultUsername: '', capabilities: Object.freeze({ schemas: false, fileBased: true, supportsSsl: false, supportsSsh: false, connectionString: false }) })
});

const DATABASE_ACCESS_DRIVER_IDS = new Set(['postgresql', 'mysql', 'sqlite']);

const BUNDLED_DATABASE_PLUGINS = Object.freeze([
  Object.freeze({ pluginId: 'mysql', name: 'MySQL', logo: 'mysql.svg', description: 'Native MySQL connections, schema browsing and queries.' }),
  Object.freeze({ pluginId: 'mariadb', name: 'MariaDB', logo: 'mariadb.svg', description: 'MariaDB database connectivity.' }),
  Object.freeze({ pluginId: 'postgresql', name: 'PostgreSQL', logo: 'postgresql.svg', description: 'Native PostgreSQL connections, schema browsing and queries.' }),
  Object.freeze({ pluginId: 'supabase', name: 'Supabase', logo: 'supabase.svg', description: 'Supabase PostgreSQL projects and managed database workflows.' }),
  Object.freeze({ pluginId: 'mongodb', name: 'MongoDB', logo: 'mongodb.svg', description: 'MongoDB databases and collections.' }),
  Object.freeze({ pluginId: 'clickhouse', name: 'ClickHouse', logo: 'clickhouse.svg', description: 'ClickHouse analytics databases.' }),
  Object.freeze({ pluginId: 'redis', name: 'Redis', logo: 'redis.svg', description: 'Redis data stores, persistence, and recovery workflows.' }),
  Object.freeze({ pluginId: 'sqlite', name: 'SQLite', logo: 'sqlite.svg', description: 'Local SQLite files with native queries and browsing.' })
]);

function bundledDatabasePlugin(plugin) {
  return {
    ...plugin,
    version: state.app.version,
    installedVersion: state.app.version,
    supported: true,
    approved: true,
    installed: true,
    enabled: true,
    bundled: true,
    signatureVerified: true,
    integrityStatus: 'verified',
    health: { status: 'ready' }
  };
}

function mergeBundledDatabasePlugins(catalog = []) {
  const remote = new Map((Array.isArray(catalog) ? catalog : []).map((plugin) => [plugin.pluginId, plugin]));
  const bundled = BUNDLED_DATABASE_PLUGINS.map((plugin) => {
    const catalogPlugin = remote.get(plugin.pluginId);
    remote.delete(plugin.pluginId);
    return bundledDatabasePlugin({ ...catalogPlugin, ...plugin, driver: catalogPlugin?.driver || null });
  });
  return [...bundled, ...remote.values()];
}

function setDatabasePluginItems(catalog) {
  state.databaseManager.plugins.items = mergeBundledDatabasePlugins(catalog);
  return state.databaseManager.plugins.items;
}

function databaseDriverUi(driverId) {
  const plugin = state.databaseManager.plugins.items.find((item) => item.pluginId === driverId && item.installed && item.enabled && item.driver);
  return DATABASE_DRIVER_UI[driverId] || plugin?.driver || { name: String(driverId || 'Database'), defaultPort: null, credentialSlots: [], capabilities: {} };
}

function databaseProfileDriverCapabilities(driver) {
  const capabilities = driver?.capabilities || {};
  return {
    schemas: capabilities.schemas === true ? true : capabilities.schemas === false ? false : null,
    fileBased: capabilities.fileBased === true || capabilities.file_based === true,
    folderBased: capabilities.folderBased === true || capabilities.folder_based === true,
    noConnectionRequired: capabilities.noConnectionRequired === true || capabilities.no_connection_required === true,
    singleDatabase: capabilities.singleDatabase === true || capabilities.single_database === true,
    supportsSsl: capabilities.supportsSsl === true || capabilities.supports_ssl === true,
    supportsSsh: capabilities.supportsSsh === true || capabilities.supports_ssh === true,
    connectionString: capabilities.connectionString !== false && capabilities.connection_string !== false
  };
}

function databaseProfileCatalogueEntries() {
  const builtins = [
    { id: 'mysql', name: 'MySQL', description: 'MySQL and MariaDB databases', category: 'SQL', installed: true, verified: true, logo: './assets/database-logos/mysql.svg', color: '#f97316' },
    { id: 'postgresql', name: 'PostgreSQL', description: 'PostgreSQL databases', category: 'SQL', installed: true, verified: true, logo: './assets/database-logos/postgresql.svg', color: '#3b82f6' },
    { id: 'sqlite', name: 'SQLite', description: 'Local SQLite database files', category: 'SQL', installed: true, verified: true, logo: './assets/database-logos/sqlite.svg', color: '#0ea5e9' }
  ];
  const plugins = state.databaseManager.plugins.items
    .filter((item) => item.installed && item.enabled && item.driver)
    .map((item) => {
      const driver = item.driver;
      const capabilities = databaseProfileDriverCapabilities(driver);
      const category = capabilities.fileBased || capabilities.folderBased ? 'Local' : capabilities.noConnectionRequired ? 'API' : 'Other';
      return {
        id: item.pluginId,
        name: driver.name || item.name || item.pluginId,
        description: item.description || 'Installed database driver',
        category,
        installed: true,
        verified: Boolean(item.signatureVerified),
        logo: null,
        color: '#64748b',
        plugin: true
      };
    });
  return [...builtins, ...plugins];
}

function databaseProfileCatalogueIcon(entry) {
  if (entry.logo) return `<img src="${entry.logo}" alt="" aria-hidden="true" />`;
  const initials = String(entry.name || 'DB').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  return `<span class="database-profile-catalogue-initials">${escapeHtml(initials || 'DB')}</span>`;
}

function renderDatabaseProfileCatalogue() {
  if (!els.databaseProfileCatalogue) return;
  const entries = databaseProfileCatalogueEntries();
  const term = String(els.databaseProfileCatalogueSearch?.value || '').trim().toLowerCase();
  const activeFilter = els.databaseProfileCatalogueFilters?.dataset.activeFilter || 'All';
  const filtered = entries.filter((entry) => (activeFilter === 'All' || entry.category === activeFilter) && `${entry.name} ${entry.description} ${entry.category}`.toLowerCase().includes(term));
  const categories = [...new Set(entries.map((entry) => entry.category))];
  if (els.databaseProfileCatalogueFilters) {
    if (!categories.includes(activeFilter) && activeFilter !== 'All') els.databaseProfileCatalogueFilters.dataset.activeFilter = 'All';
    const currentFilter = els.databaseProfileCatalogueFilters.dataset.activeFilter || 'All';
    els.databaseProfileCatalogueFilters.innerHTML = ['All', ...categories].map((category) => `<button type="button" class="database-profile-filter-chip ${category === currentFilter ? 'active' : ''}" data-database-profile-filter="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join('');
  }
  if (!filtered.length) {
    els.databaseProfileCatalogue.innerHTML = '<div class="database-profile-catalogue-empty">No installed database drivers match your search.</div>';
    return;
  }
  const byCategory = categories.map((category) => [category, filtered.filter((entry) => entry.category === category)]).filter(([, list]) => list.length);
  els.databaseProfileCatalogue.innerHTML = byCategory.map(([category, list]) => `
    <section class="database-profile-catalogue-section">
      <h3>${escapeHtml(category)} <span>${list.length}</span></h3>
      <div class="database-profile-catalogue-grid">
        ${list.map((entry) => `<button type="button" class="database-profile-catalogue-card" data-database-profile-driver="${escapeHtml(entry.id)}" style="--driver-accent:${escapeHtml(entry.color)}">
          <span class="database-profile-catalogue-icon">${databaseProfileCatalogueIcon(entry)}</span>
          <span class="database-profile-catalogue-copy"><strong>${escapeHtml(entry.name)}</strong><small>${escapeHtml(entry.description)}</small></span>
          <span class="database-profile-catalogue-status">Installed</span>
        </button>`).join('')}
      </div>
    </section>`).join('');
}

function renderDatabaseProfileDriverIdentity() {
  if (!els.databaseProfileDriverIdentity) return;
  const driverId = els.databaseProfileDriver.value;
  const driver = databaseDriverUi(driverId);
  const entry = databaseProfileCatalogueEntries().find((item) => item.id === driverId);
  els.databaseProfileDriverIdentity.innerHTML = `<span class="database-profile-driver-identity-icon" style="--driver-accent:${escapeHtml(entry?.color || '#64748b')}">${entry ? databaseProfileCatalogueIcon(entry) : '<span class="database-profile-catalogue-initials">DB</span>'}</span><span><strong>${escapeHtml(driver.name || entry?.name || driverId)}</strong><small>${escapeHtml(entry?.description || 'Database connection')}</small></span>`;
}

function applyDatabaseProfileConnectionString() {
  const value = String(els.databaseProfileConnectionString.value || '').trim();
  if (!value) return;
  let parsed;
  try { parsed = new URL(value); } catch { return; }
  const driverId = els.databaseProfileDriver.value;
  const protocols = driverId === 'mysql' ? new Set(['mysql:', 'mariadb:']) : driverId === 'postgresql' ? new Set(['postgres:', 'postgresql:']) : new Set();
  if (!protocols.has(parsed.protocol) || !parsed.hostname) return;
  const decode = (text) => { try { return decodeURIComponent(text); } catch { return text; } };
  els.databaseProfileHost.value = parsed.hostname;
  els.databaseProfilePort.value = parsed.port || String(databaseDriverUi(driverId).defaultPort || '');
  els.databaseProfileUsername.value = decode(parsed.username || '');
  els.databaseProfilePassword.value = decode(parsed.password || '');
  els.databaseProfileDatabase.value = decode(parsed.pathname.replace(/^\//, ''));
}

function setDatabaseProfileWizardStep(step) {
  const configure = step === 'configure';
  els.databaseProfileChooser.classList.toggle('hidden', configure);
  els.databaseProfileConfigure.classList.toggle('hidden', !configure);
  els.databaseProfileBackButton.classList.toggle('hidden', !configure);
  els.databaseProfileNextButton.classList.toggle('hidden', configure);
  els.databaseProfileSaveButton.classList.toggle('hidden', !configure);
  els.databaseProfileStepChoose.classList.toggle('active', !configure);
  els.databaseProfileStepConfigure.classList.toggle('active', configure);
  els.databaseProfileModalSubtitle.textContent = configure ? 'Configure connection' : 'Choose a database';
  if (configure) {
    renderDatabaseProfileDriverIdentity();
    requestAnimationFrame(() => els.databaseProfileName.focus());
  } else {
    requestAnimationFrame(() => els.databaseProfileCatalogueSearch.focus());
  }
}

function setDatabaseProfileConfigTab(tab) {
  for (const button of els.databaseProfileConfigure.querySelectorAll('[data-database-profile-tab]')) {
    const active = button.dataset.databaseProfileTab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  }
  for (const panel of els.databaseProfileConfigure.querySelectorAll('[data-database-profile-panel]')) {
    panel.classList.toggle('hidden', panel.dataset.databaseProfilePanel !== tab);
  }
}

function syncDatabaseProfileDriverOptions(selectedDriverId = els.databaseProfileDriver.value) {
  const plugins = state.databaseManager.plugins.items.filter((item) => item.installed && item.enabled && item.driver && !DATABASE_DRIVER_UI[item.pluginId]);
  els.databaseProfileDriver.innerHTML = Object.entries(DATABASE_DRIVER_UI).map(([id, driver]) => `<option value="${escapeHtml(id)}">${escapeHtml(driver.name)}</option>`).join('')
    + plugins.map((plugin) => `<option value="${escapeHtml(plugin.pluginId)}">${escapeHtml(plugin.driver.name || plugin.name)}</option>`).join('');
  const availableIds = [...Object.keys(DATABASE_DRIVER_UI), ...plugins.map((item) => item.pluginId)];
  els.databaseProfileDriver.value = availableIds.includes(selectedDriverId) ? selectedDriverId : 'postgresql';
}

function databaseProfileEndpoint(profile) {
  if (profile.endpoint?.kind === 'network') return `${profile.endpoint.host}:${profile.endpoint.port}`;
  if (profile.endpoint?.kind === 'file') return profile.localResource?.displayName || 'Local file';
  if (profile.endpoint?.kind === 'folder') return profile.localResource?.displayName || 'Local folder';
  if (profile.endpoint?.kind === 'api') return profile.endpoint.baseUrl || 'API connection';
  return 'Connectionless';
}

function databaseAccessButtonState(profile, connectionState) {
  const accessState = state.databaseManager.accessStates.get(profile.id) || '';
  if (!DATABASE_ACCESS_DRIVER_IDS.has(profile.driverId)) {
    return {
      accessState,
      available: false,
      label: `DB Access Manager is unavailable for ${profile.name}`,
      reason: 'DB Access Manager supports PostgreSQL, MySQL / MariaDB, and SQLite profiles only.'
    };
  }
  if (profile.ssl?.clientCertificateRequired) {
    return {
      accessState,
      available: false,
      label: `DB Access Manager is unavailable for ${profile.name}`,
      reason: 'Client-certificate database profiles are not supported by DB Access Manager yet.'
    };
  }
  if (connectionState !== 'ready') {
    const reason = connectionState === 'opening'
      ? 'Wait for the database connection to finish opening.'
      : connectionState === 'closing'
        ? 'Wait for the database connection to finish closing.'
        : 'Connect this database before opening DB Access Manager.';
    return { accessState, available: false, label: `Open ${profile.name} in DB Access Manager`, reason };
  }
  if (accessState === 'launching') {
    return { accessState, available: false, label: `Opening ${profile.name} in DB Access Manager`, reason: 'DB Access Manager is opening.' };
  }
  if (accessState === 'active') {
    return { accessState, available: true, label: `Focus ${profile.name} in DB Access Manager`, reason: 'DB Access Manager is open. Click to focus it.' };
  }
  if (accessState === 'failed') {
    return { accessState, available: true, label: `Retry opening ${profile.name} in DB Access Manager`, reason: 'DB Access Manager failed to open. Click to try again.' };
  }
  return { accessState, available: true, label: `Open ${profile.name} in DB Access Manager`, reason: 'Open in DB Access Manager' };
}

function databaseAccessButton(profile, connectionState) {
  const access = databaseAccessButtonState(profile, connectionState);
  const buttonStyle = access.accessState === 'active' ? 'solid' : access.accessState === 'failed' ? 'outline danger' : 'outline';
  return `<button class="button ${buttonStyle} compact icon-only" type="button" data-database-profile-access="${escapeHtml(profile.id)}" aria-label="${escapeHtml(access.label)}" title="${escapeHtml(access.reason)}" ${access.available ? '' : 'disabled'} ${access.accessState === 'launching' ? 'aria-busy="true"' : ''}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-external-link"></use></svg></button>`;
}

function renderDatabaseProfiles() {
  const profiles = state.databaseManager.profiles || [];
  const query = String(els.databaseProfileSearch.value || '').trim().toLowerCase();
  const filtered = profiles.filter((profile) => [profile.name, profile.driverId, profile.database, profile.environment, ...(profile.tags || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(query));
  els.databaseProfileCount.textContent = String(profiles.length);
  els.databaseProductionCount.textContent = String(profiles.filter((profile) => profile.environment === 'production').length);
  els.databaseReadOnlyCount.textContent = String(profiles.filter((profile) => profile.accessMode === 'read-only').length);
  els.databaseProfilesLoading.classList.toggle('hidden', !state.databaseManager.loading);
  els.databaseProfilesError.textContent = state.databaseManager.error || '';
  els.databaseProfilesError.classList.toggle('hidden', !state.databaseManager.error);
  const showEmpty = !state.databaseManager.loading && !state.databaseManager.error && filtered.length === 0;
  els.databaseProfilesEmpty.classList.toggle('hidden', !showEmpty);
  els.databaseProfileList.classList.toggle('hidden', state.databaseManager.loading || Boolean(state.databaseManager.error) || filtered.length === 0);
  if (!filtered.length) {
    els.databaseProfileList.innerHTML = '';
    return;
  }
  els.databaseProfileList.innerHTML = `
    <div class="database-profile-table-header" aria-hidden="true">
      <span>Profile</span><span>Database</span><span>Environment</span><span>Access</span><span>Actions</span>
    </div>
    ${filtered.map((profile) => {
      const driver = databaseDriverUi(profile.driverId);
      const connectionState = state.databaseManager.connectionStates.get(profile.id) || '';
      const connectionReady = connectionState === 'ready';
      const connectionBusy = connectionState === 'opening' || connectionState === 'closing';
      const databaseLabel = profile.database || databaseProfileEndpoint(profile);
      const accessButton = databaseAccessButton(profile, connectionState);
      const setupRequired = profile.cloudOnly;
      const setupReason = profile.driverState === 'required' ? 'Install this database driver on this device first.' : 'Add credentials on this device.';
      const syncConflict = profile.cloudSyncState === 'conflict';
      const syncPending = ['pending', 'offline', 'unavailable'].includes(profile.cloudSyncState);
      const accessLabel = syncConflict ? 'Sync conflict' : setupRequired ? 'Setup required' : syncPending ? 'Sync pending' : profile.accessMode === 'read-only' ? 'Read only' : 'Read and write';
      const accessTitle = syncConflict ? 'Cloud metadata changed on another device. Choose which version to keep.' : setupRequired ? setupReason : syncPending ? 'Cloud metadata will retry automatically.' : '';
      return `<div class="database-profile-row" data-database-profile-id="${escapeHtml(profile.id)}">
        <div class="database-profile-identity">
          <span class="database-profile-driver-icon" aria-hidden="true"><svg class="button-icon" viewBox="0 0 24 24"><use href="#icon-database"></use></svg></span>
          <div><strong>${escapeHtml(profile.name)}</strong><small>${escapeHtml(driver.name)} · ${escapeHtml(databaseProfileEndpoint(profile))}</small></div>
        </div>
        <span class="database-profile-cell" data-label="Database">${escapeHtml(databaseLabel)}</span>
        <span class="database-environment-badge ${escapeHtml(profile.environment)}">${escapeHtml(profile.environment || 'unclassified')}</span>
        <span class="database-access-badge" title="${escapeHtml(accessTitle)}">${escapeHtml(accessLabel)}</span>
        <div class="database-profile-actions">
          ${syncConflict
            ? `<button class="button outline compact icon-only" type="button" data-database-profile-conflict-local="${escapeHtml(profile.id)}" aria-label="Keep this device metadata for ${escapeHtml(profile.name)}" title="Keep this device metadata"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-save"></use></svg></button><button class="button outline compact icon-only" type="button" data-database-profile-conflict-cloud="${escapeHtml(profile.id)}" aria-label="Use cloud metadata for ${escapeHtml(profile.name)}" title="Use cloud metadata"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-cloud"></use></svg></button>${accessButton}`
            : `${['file', 'folder'].includes(profile.endpoint?.kind) && !setupRequired ? `<button class="button outline compact icon-only" type="button" data-database-profile-bind="${escapeHtml(profile.id)}" aria-label="Choose local resource for ${escapeHtml(profile.name)}" title="Choose local database resource"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-folder-open"></use></svg></button>` : ''}
              <button class="button ${connectionReady ? 'solid' : 'outline'} compact icon-only" type="button" data-database-profile-connection="${escapeHtml(profile.id)}" aria-label="${connectionReady ? 'Close' : 'Open'} ${escapeHtml(profile.name)}" title="${escapeHtml(connectionState === 'opening' ? 'Opening connection' : connectionState === 'closing' ? 'Closing connection' : connectionReady ? 'Close connection' : 'Open connection')}" ${setupRequired || connectionBusy ? 'disabled' : ''}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-power"></use></svg></button>
              ${accessButton}
              <button class="button outline compact icon-only" type="button" data-database-profile-test="${escapeHtml(profile.id)}" aria-label="Test ${escapeHtml(profile.name)}" title="${escapeHtml(connectionState === 'testing' ? 'Testing connection' : connectionState === 'tested' ? 'Connection test passed' : connectionState === 'failed' ? 'Connection failed; test again' : connectionReady ? 'Close the connection before running a separate test' : 'Test connection')}" ${setupRequired || connectionState === 'testing' || connectionBusy || connectionReady ? 'disabled' : ''}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-check"></use></svg></button>
              <button class="button outline compact icon-only" type="button" data-database-profile-edit="${escapeHtml(profile.id)}" aria-label="${setupRequired ? 'Set up' : 'Edit'} ${escapeHtml(profile.name)}" title="${escapeHtml(setupRequired ? setupReason : 'Edit profile')}" ${profile.driverState === 'required' ? 'disabled' : ''}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-edit"></use></svg></button>
              <button class="button outline danger compact icon-only" type="button" data-database-profile-delete="${escapeHtml(profile.id)}" aria-label="Delete ${escapeHtml(profile.name)}" title="Delete profile"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-trash"></use></svg></button>`}
        </div>
      </div>`;
    }).join('')}`;
}

async function loadDatabaseProfiles() {
  state.databaseManager.loading = true;
  state.databaseManager.error = '';
  renderDatabaseProfiles();
  try {
    state.databaseManager.profiles = await window.deployerx.listDatabaseProfiles({ limit: 500 });
    const statuses = await window.deployerx.listDatabaseConnectionStatuses();
    state.databaseManager.connectionStates = new Map((statuses || []).map((status) => [status.profileId, status.state]));
  } catch (error) {
    state.databaseManager.error = error.message || 'Could not load database profiles.';
  } finally {
    state.databaseManager.loading = false;
    syncDatabaseQueryProfiles();
    renderDatabaseProfiles();
  }
}

function syncDatabaseProfileDriver({ resetPort = false } = {}) {
  const driverId = els.databaseProfileDriver.value;
  const driver = databaseDriverUi(driverId);
  const isPlugin = !DATABASE_DRIVER_UI[driverId];
  const slots = isPlugin && Array.isArray(driver.credentialSlots) ? driver.credentialSlots : [];
  const usesConnectionUri = slots.some((slot) => slot.type === 'connection-uri');
  const capabilities = databaseProfileDriverCapabilities(driver);
  const connectionless = capabilities.noConnectionRequired || usesConnectionUri;
  const localResource = capabilities.fileBased || capabilities.folderBased;
  const network = !localResource && !connectionless;
  const multiDatabase = network && capabilities.schemas === false && !capabilities.singleDatabase;
  const supportsConnectionString = network && capabilities.connectionString && !usesConnectionUri;
  const supportsSsl = network && capabilities.supportsSsl;

  const visibleTabs = new Set(['general', 'advanced', 'appearance']);
  if (multiDatabase) visibleTabs.add('databases');
  if (supportsSsl) visibleTabs.add('ssl');
  if (network) {
    visibleTabs.add('ssh');
    visibleTabs.add('kubernetes');
  }
  for (const button of els.databaseProfileConfigure.querySelectorAll('[data-database-profile-tab]')) {
    button.classList.toggle('hidden', !visibleTabs.has(button.dataset.databaseProfileTab));
  }
  const activeTab = els.databaseProfileConfigure.querySelector('[data-database-profile-tab].active')?.dataset.databaseProfileTab || 'general';
  if (!visibleTabs.has(activeTab)) setDatabaseProfileConfigTab('general');

  els.databaseProfileConnectionStringField.classList.toggle('hidden', !supportsConnectionString);
  els.databaseProfileConnectionString.placeholder = driverId === 'mysql'
    ? 'mysql://user:pass@localhost:3306/database'
    : driverId === 'postgresql'
      ? 'postgres://user:pass@localhost:5432/database'
      : 'driver://user:pass@localhost/database';
  els.databaseProfileNetworkFields.classList.toggle('hidden', !network);
  els.databaseProfileDatabaseFields.classList.toggle('hidden', !network || capabilities.singleDatabase);
  els.databaseProfileDatabaseFields.classList.toggle('single-field', capabilities.schemas !== true);
  els.databaseProfileDatabaseField.classList.toggle('hidden', !network || capabilities.singleDatabase);
  els.databaseProfileSchemaField.classList.toggle('hidden', !network || capabilities.schemas !== true);
  (multiDatabase ? els.databaseProfileDatabasesPanelFields : els.databaseProfileGeneralDatabaseFields).append(els.databaseProfileDatabaseFields);
  els.databaseProfileDatabaseField.querySelector('span').textContent = multiDatabase ? 'Initial database' : 'Database';
  els.databaseProfileSchemaField.querySelector('span').textContent = 'Default schema';
  els.databaseProfileSslField.classList.toggle('hidden', !supportsSsl);
  els.databaseProfileProject.disabled = !network;
  els.databaseProfileUsername.closest('.field').classList.toggle('hidden', isPlugin);
  els.databaseProfilePassword.closest('.field').classList.toggle('hidden', isPlugin);
  els.databaseProfileSavePassword.closest('label').classList.toggle('hidden', !network && !slots.length);
  els.databaseProfileLocalResourcePanel.classList.toggle('hidden', !localResource);
  els.databaseProfileNoConnectionPanel.classList.toggle('hidden', !capabilities.noConnectionRequired);
  if (localResource) {
    const folder = capabilities.folderBased;
    els.databaseProfileLocalResourceTitle.textContent = folder ? 'Local database folder' : 'Local database file';
    els.databaseProfileLocalResourceHelp.textContent = folder
      ? 'Choose the database folder after saving this profile.'
      : driverId === 'sqlite'
        ? 'Choose an existing SQLite file after saving, or create a new SQLite database from the connection row.'
        : 'Choose the database file after saving this profile.';
  }
  if (!network) els.databaseProfileProject.value = '';
  if (resetPort) {
    els.databaseProfilePort.value = driver.defaultPort ? String(driver.defaultPort) : '';
    if (!state.databaseManager.editingProfileId) {
      els.databaseProfileUsername.value = driver.defaultUsername || (driverId === 'mysql' ? 'root' : driverId === 'postgresql' ? 'postgres' : '');
      els.databaseProfileDatabase.value = '';
      els.databaseProfileSchema.value = driverId === 'postgresql' ? 'public' : '';
    }
  }
  els.databaseProfilePluginCredentials.classList.toggle('hidden', !slots.length);
  els.databaseProfilePluginCredentials.innerHTML = slots.map((slot) => `<label class="field ${slots.length === 1 ? 'span-2' : ''}"><span>${escapeHtml(slot.label || slot.id)}</span><input type="${['password', 'token', 'private-key', 'connection-uri'].includes(slot.type) ? 'password' : 'text'}" data-database-plugin-credential="${escapeHtml(slot.id)}" autocomplete="off" ${slot.required && !state.databaseManager.editingProfileId ? 'required' : ''} placeholder="${state.databaseManager.editingProfileId ? 'Leave empty to keep saved value' : ''}"></label>`).join('');
  const settings = isPlugin && Array.isArray(driver.settings?.fields) ? driver.settings.fields.filter((field) => field?.key).slice(0, 100) : [];
  const builtinSettings = driverId === 'mysql' ? [
    { key: 'maxAllowedPacket', label: 'Max allowed packet', type: 'number', value: '1073741824' },
    { key: 'socketTimeout', label: 'Socket timeout (milliseconds)', type: 'number', value: '600000' },
    { key: 'connectTimeout', label: 'Connect timeout (milliseconds)', type: 'number', value: '60000' },
    { key: 'timezone', label: 'Session timezone', type: 'text', value: 'SYSTEM' },
    { key: 'pipesAsConcat', label: 'Set PIPES_AS_CONCAT SQL mode on connect', type: 'checkbox', value: true }
  ] : [];
  els.databaseProfileBuiltinSettings.classList.toggle('hidden', !builtinSettings.length);
  els.databaseProfileBuiltinSettings.innerHTML = builtinSettings.map((field) => field.type === 'checkbox'
    ? `<label class="field checkbox-field span-2"><input type="checkbox" data-database-builtin-setting="${field.key}" ${field.value ? 'checked' : ''}><span>${field.label}</span></label>`
    : `<label class="field"><span>${field.label}</span><input type="${field.type}" value="${field.value}" data-database-builtin-setting="${field.key}" autocomplete="off"></label>`).join('');
  els.databaseProfilePluginSettings.classList.toggle('hidden', !settings.length);
  els.databaseProfilePluginSettings.innerHTML = settings.map((field) => {
    const key = escapeHtml(field.key);
    const label = escapeHtml(field.label || field.key);
    if (field.type === 'boolean') return `<label class="field checkbox-field"><input type="checkbox" data-database-plugin-setting="${key}"><span>${label}</span></label>`;
    if (Array.isArray(field.options) && field.options.length) return `<label class="field"><span>${label}</span><select data-database-plugin-setting="${key}" ${field.required ? 'required' : ''}>${field.options.slice(0, 100).map((option) => `<option value="${escapeHtml(option.value ?? option)}">${escapeHtml(option.label ?? option)}</option>`).join('')}</select></label>`;
    return `<label class="field"><span>${label}</span><input type="${field.type === 'number' ? 'number' : 'text'}" data-database-plugin-setting="${key}" autocomplete="off" ${field.required ? 'required' : ''}></label>`;
  }).join('');
  renderDatabaseProfileDriverIdentity();
}

function populateDatabaseProfileProjects(selectedProjectId = '') {
  els.databaseProfileProject.innerHTML = '<option value="">Direct connection</option>' + state.projects
    .map((project) => `<option value="${escapeHtml(project.id)}">${escapeHtml(project.name || 'Untitled server')}</option>`)
    .join('');
  if (state.projects.some((project) => String(project.id) === String(selectedProjectId))) els.databaseProfileProject.value = selectedProjectId;
}

function openDatabaseProfileModal(profile = null) {
  state.databaseManager.editingProfileId = profile?.id || '';
  els.databaseProfileForm.reset();
  syncDatabaseProfileDriverOptions(profile?.driverId || 'postgresql');
  els.databaseProfileDriver.disabled = Boolean(profile);
  els.databaseProfileModalTitle.textContent = profile ? 'Edit database' : 'Add database';
  els.databaseProfileSaveButton.lastChild.textContent = profile ? ' Update profile' : ' Save profile';
  els.databaseProfileName.value = profile?.name || '';
  els.databaseProfileConnectionString.value = '';
  els.databaseProfileHost.value = profile?.endpoint?.host || '';
  els.databaseProfilePort.value = String(profile?.endpoint?.port || databaseDriverUi(profile?.driverId || 'postgresql').defaultPort || '');
  els.databaseProfileUsername.value = profile?.settings?.username || '';
  els.databaseProfilePassword.value = '';
  els.databaseProfilePassword.placeholder = profile?.credentialSecretRefs?.length ? 'Leave empty to keep saved password' : '';
  els.databaseProfileDatabase.value = profile?.database || '';
  els.databaseProfileSchema.value = profile?.defaultSchema || (profile?.driverId === 'postgresql' ? 'public' : '');
  els.databaseProfileEnvironment.value = profile?.environment || 'unclassified';
  els.databaseProfileAccessMode.value = profile?.accessMode || 'read-write';
  els.databaseProfileSslMode.value = profile?.ssl?.mode || 'disabled';
  els.databaseProfileSslCa.checked = profile?.ssl?.caPathRequired === true;
  els.databaseProfileSslClient.checked = profile?.ssl?.clientCertificateRequired === true;
  els.databaseProfileSavePassword.checked = profile ? profile.credentialSecretRefs?.length > 0 : true;
  els.databaseProfileDetectJson.checked = profile?.detectJsonInTextColumns === true;
  els.databaseProfileStartupScript.value = profile?.startupScript || '';
  els.databaseProfileQueryTimeout.value = String(profile?.queryTimeoutMs || 60000);
  els.databaseProfileTags.value = (profile?.tags || []).join(', ');
  populateDatabaseProfileProjects(profile?.projectId || '');
  els.databaseProfileFormError.textContent = '';
  els.databaseProfileFormError.classList.add('hidden');
  syncDatabaseProfileDriver({ resetPort: !profile });
  for (const input of els.databaseProfilePluginSettings.querySelectorAll('[data-database-plugin-setting]')) {
    const value = profile?.settings?.[input.dataset.databasePluginSetting];
    if (input.type === 'checkbox') input.checked = value === true;
    else if (value !== undefined && value !== null) input.value = String(value);
  }
  for (const input of els.databaseProfileBuiltinSettings.querySelectorAll('[data-database-builtin-setting]')) {
    const value = profile?.settings?.[input.dataset.databaseBuiltinSetting];
    if (input.type === 'checkbox' && value !== undefined) input.checked = value === true;
    else if (value !== undefined && value !== null) input.value = String(value);
  }
  renderDatabaseProfileCatalogue();
  setDatabaseProfileConfigTab('general');
  setDatabaseProfileWizardStep(profile ? 'configure' : 'choose');
  setModalVisible(true, els.databaseProfileModal);
}

function closeDatabaseProfileModal() {
  state.databaseManager.editingProfileId = '';
  setModalVisible(false, els.databaseProfileModal);
}

function databaseProfileFormPayload() {
  const driverId = els.databaseProfileDriver.value;
  const driver = databaseDriverUi(driverId);
  const isPlugin = !DATABASE_DRIVER_UI[driverId];
  const capabilities = databaseProfileDriverCapabilities(driver);
  const usesConnectionUri = isPlugin && Array.isArray(driver.credentialSlots) && driver.credentialSlots.some((slot) => slot.type === 'connection-uri');
  const endpointKind = capabilities.fileBased ? 'file' : capabilities.folderBased ? 'folder' : capabilities.noConnectionRequired || usesConnectionUri ? 'none' : 'network';
  const projectId = endpointKind === 'network' ? els.databaseProfileProject.value : '';
  const password = els.databaseProfileSavePassword.checked ? els.databaseProfilePassword.value : '';
  const pluginCredentials = els.databaseProfileSavePassword.checked ? Object.fromEntries([...els.databaseProfilePluginCredentials.querySelectorAll('[data-database-plugin-credential]')]
    .map((input) => [input.dataset.databasePluginCredential, input.value]).filter(([, value]) => value))
    : {};
  const pluginSettings = Object.fromEntries([...els.databaseProfilePluginSettings.querySelectorAll('[data-database-plugin-setting]')].map((input) => {
    const value = input.type === 'checkbox' ? input.checked : input.type === 'number' && input.value !== '' ? Number(input.value) : input.value;
    return [input.dataset.databasePluginSetting, value];
  }).filter(([, value]) => value !== ''));
  const builtinSettings = Object.fromEntries([...els.databaseProfileBuiltinSettings.querySelectorAll('[data-database-builtin-setting]')].map((input) => {
    const value = input.type === 'checkbox' ? input.checked : input.type === 'number' && input.value !== '' ? Number(input.value) : input.value;
    return [input.dataset.databaseBuiltinSetting, value];
  }).filter(([, value]) => value !== ''));
  const username = els.databaseProfileUsername.value.trim();
  return {
    name: els.databaseProfileName.value,
    driverId,
    endpoint: endpointKind === 'network' ? { kind: 'network', host: els.databaseProfileHost.value, port: Number(els.databaseProfilePort.value) } : { kind: endpointKind },
    database: endpointKind !== 'network' || capabilities.singleDatabase ? null : els.databaseProfileDatabase.value,
    defaultSchema: endpointKind !== 'network' || capabilities.schemas !== true ? null : els.databaseProfileSchema.value,
    environment: els.databaseProfileEnvironment.value,
    accessMode: els.databaseProfileAccessMode.value,
    projectId: projectId || null,
    tunnel: projectId ? { type: 'server', projectId } : { type: 'none' },
    ssl: {
      mode: endpointKind !== 'network' || (isPlugin && !driver.capabilities?.supportsSsl) ? 'disabled' : els.databaseProfileSslMode.value,
      caPathRequired: endpointKind === 'network' && els.databaseProfileSslCa.checked,
      clientCertificateRequired: endpointKind === 'network' && els.databaseProfileSslClient.checked
    },
    tags: els.databaseProfileTags.value.split(',').map((tag) => tag.trim()).filter(Boolean),
    settings: isPlugin ? pluginSettings : endpointKind !== 'network' ? {} : { ...(username ? { username } : {}), ...builtinSettings },
    startupScript: els.databaseProfileStartupScript.value,
    queryTimeoutMs: Number(els.databaseProfileQueryTimeout.value || 60000),
    credentials: isPlugin ? pluginCredentials : password ? { password } : {}
  };
}

async function saveDatabaseProfile(event) {
  event.preventDefault();
  if (!els.databaseProfileChooser.classList.contains('hidden')) {
    setDatabaseProfileWizardStep('configure');
    return;
  }
  const editing = state.databaseManager.profiles.find((profile) => profile.id === state.databaseManager.editingProfileId) || null;
  els.databaseProfileFormError.classList.add('hidden');
  setButtonLoading(els.databaseProfileSaveButton, true);
  try {
    const payload = databaseProfileFormPayload();
    if (editing?.cloudOnly) await window.deployerx.createDatabaseProfile({ ...payload, id: editing.id, sharedConnectionId: null, cloudRevision: editing.cloudRevision ?? editing.revision ?? 0 });
    else if (editing) await window.deployerx.updateDatabaseProfile(editing.id, editing.revision, payload, editing.cloudRevision ?? null);
    else await window.deployerx.createDatabaseProfile(payload);
    closeDatabaseProfileModal();
    await loadDatabaseProfiles();
    showToast(editing ? 'Database profile updated.' : 'Database profile added.');
  } catch (error) {
    els.databaseProfileFormError.textContent = error.message || 'Could not save the database profile.';
    els.databaseProfileFormError.classList.remove('hidden');
  } finally {
    setButtonLoading(els.databaseProfileSaveButton, false);
  }
}

async function deleteDatabaseProfile(profile) {
  const confirmed = await confirmDangerousAction(
    `Delete ${profile.name}?`,
    'This removes the saved database profile from the workspace.',
    'Delete profile'
  );
  if (!confirmed) return;
  await window.deployerx.deleteDatabaseProfile(profile.id, profile.revision, profile.cloudRevision ?? null);
  await loadDatabaseProfiles();
  showToast('Database profile deleted.');
}

async function resolveDatabaseProfileCloudConflict(profile, strategy, button) {
  const keepLocal = strategy === 'keep-local';
  const confirmed = await confirmDangerousAction(
    keepLocal ? `Keep this device's ${profile.name} metadata?` : `Use cloud metadata for ${profile.name}?`,
    keepLocal
      ? 'The current cloud metadata will be replaced only if it has not changed again. Device credentials and local resources remain on this device.'
      : 'Local connection metadata will be replaced by the current cloud version. Device credentials and local resources are preserved when compatible; if the cloud profile was removed, the local profile will also be removed.',
    keepLocal ? 'Keep this device' : 'Use cloud version'
  );
  if (!confirmed) return;
  await withButtonLoading(`database-manager:cloud-conflict:${profile.id}`, button, () => window.deployerx.resolveDatabaseProfileCloudConflict(profile.id, strategy));
  await loadDatabaseProfiles();
  showToast(keepLocal ? 'This device metadata was synchronized.' : 'Cloud metadata was applied.');
}

async function testDatabaseProfile(profile, button) {
  if (['file', 'folder'].includes(profile.endpoint?.kind) && !profile.localResource?.bound) {
    const bound = await bindDatabaseProfileLocalResource(profile, button);
    if (!bound) return;
    button = els.databaseProfileList.querySelector(`[data-database-profile-test="${CSS.escape(profile.id)}"]`) || button;
  }
  const result = await withButtonLoading(`database-manager:test:${profile.id}`, button, () => window.deployerx.testDatabaseProfile(profile.id));
  if (!result) return;
  if (result.status !== 'success') throw new Error(result.error?.safeMessage || 'The database connection failed.');
  const version = result.serverVersion ? ` (${result.serverVersion})` : '';
  showToast(`${profile.name} connected in ${Math.round(result.latencyMs)} ms${version}.`);
}

async function toggleDatabaseConnection(profile, button) {
  const current = state.databaseManager.connectionStates.get(profile.id);
  if (current === 'ready') {
    const result = await withButtonLoading(`database-manager:close:${profile.id}`, button, () => window.deployerx.closeDatabaseConnection(profile.id));
    if (!result) return;
    state.databaseManager.connectionStates.set(profile.id, 'closed');
    renderDatabaseProfiles();
    renderDatabaseQueryProfile();
    showToast(`${profile.name} disconnected.`);
    return;
  }
  if (['file', 'folder'].includes(profile.endpoint?.kind) && !profile.localResource?.bound) {
    const bound = await bindDatabaseProfileLocalResource(profile, button);
    if (!bound) return;
    button = els.databaseProfileList.querySelector(`[data-database-profile-connection="${CSS.escape(profile.id)}"]`) || button;
  }
  const result = await withButtonLoading(`database-manager:open:${profile.id}`, button, () => window.deployerx.openDatabaseConnection(profile.id));
  if (!result) return;
  if (result.state !== 'ready') throw new Error(result.evidence?.error?.safeMessage || 'The database connection could not be opened.');
  state.databaseManager.connectionStates.set(profile.id, 'ready');
  renderDatabaseProfiles();
  renderDatabaseQueryProfile();
  const mode = result.connectionMode === 'physical-pool' ? 'Pooled session' : result.connectionMode === 'logical' ? 'Managed session' : 'Operation-scoped session';
  showToast(`${profile.name} connected. ${mode}.`);
}

async function openDatabaseAccess(profile) {
  state.databaseManager.accessStates.set(profile.id, 'launching');
  renderDatabaseProfiles();
  try {
    const result = await window.deployerx.openDatabaseAccess(profile.id);
    if (!['active', 'focused', 'launching'].includes(result?.state)) {
      throw new Error('DB Access Manager returned an unsupported launch state.');
    }
    state.databaseManager.accessStates.set(profile.id, result.state === 'launching' ? 'launching' : 'active');
    renderDatabaseProfiles();
    if (result.state === 'focused') showToast(`${profile.name} DB Access Manager focused.`);
    else if (result.state === 'active') showToast(`${profile.name} opened in DB Access Manager.`);
    else showToast(`${profile.name} DB Access Manager is opening.`);
  } catch (error) {
    state.databaseManager.accessStates.set(profile.id, 'failed');
    renderDatabaseProfiles();
    throw error;
  }
}

async function bindDatabaseProfileLocalResource(profile, button) {
  const result = await withButtonLoading(`database-manager:bind:${profile.id}`, button, () => window.deployerx.bindDatabaseProfileLocalResource(profile.id));
  if (!result || result.cancelled || !result.bound) return false;
  await loadDatabaseProfiles();
  showToast(`${result.displayName} linked to ${profile.name}.`);
  return true;
}

let databaseQueryApprovalResolve = null;
let databaseQueryApprovalMode = 'query';
let databaseQueryMonacoEditor = null;
let databaseQueryMonacoModel = null;
let databaseQueryMonacoSuppressInput = false;
let databaseQueryMonacoSuppressSelection = false;
let databaseQueryResultGrid = null;
let databaseQueryInspectedValue = null;
const databaseNotebookMonacoEditors = new Map();

function selectedDatabaseQueryProfile() {
  return state.databaseManager.profiles.find((profile) => profile.id === els.databaseQueryProfile.value) || null;
}

function databaseQueryEditorValue() {
  return databaseQueryMonacoModel?.getValue() ?? els.databaseQueryEditor.value;
}

function setDatabaseQueryEditorValue(value, { emit = false } = {}) {
  const text = String(value ?? '');
  els.databaseQueryEditor.value = text;
  if (databaseQueryMonacoModel && databaseQueryMonacoModel.getValue() !== text) {
    databaseQueryMonacoSuppressInput = true;
    databaseQueryMonacoModel.setValue(text);
    databaseQueryMonacoSuppressInput = false;
  }
  if (emit) els.databaseQueryEditor.dispatchEvent(new Event('input', { bubbles: true }));
}

function databaseQueryEditorSelection() {
  if (!databaseQueryMonacoEditor || !databaseQueryMonacoModel) {
    return { start: Number(els.databaseQueryEditor.selectionStart) || 0, end: Number(els.databaseQueryEditor.selectionEnd) || 0 };
  }
  const selection = databaseQueryMonacoEditor.getSelection();
  if (!selection) return { start: 0, end: 0 };
  return {
    start: databaseQueryMonacoModel.getOffsetAt(selection.getStartPosition()),
    end: databaseQueryMonacoModel.getOffsetAt(selection.getEndPosition())
  };
}

function setDatabaseQueryEditorSelection(startValue, endValue) {
  const maximum = databaseQueryEditorValue().length;
  const start = Math.min(Math.max(Number(startValue) || 0, 0), maximum);
  const end = Math.min(Math.max(Number(endValue) || start, start), maximum);
  els.databaseQueryEditor.setSelectionRange(start, end);
  if (!databaseQueryMonacoEditor || !databaseQueryMonacoModel || !window.monaco) return;
  databaseQueryMonacoSuppressSelection = true;
  databaseQueryMonacoEditor.setSelection(new window.monaco.Selection(
    databaseQueryMonacoModel.getPositionAt(start).lineNumber,
    databaseQueryMonacoModel.getPositionAt(start).column,
    databaseQueryMonacoModel.getPositionAt(end).lineNumber,
    databaseQueryMonacoModel.getPositionAt(end).column
  ));
  databaseQueryMonacoSuppressSelection = false;
}

function focusDatabaseQueryEditor() {
  if (databaseQueryMonacoEditor) databaseQueryMonacoEditor.focus();
  else els.databaseQueryEditor.focus();
}

function replaceDatabaseQueryEditorSelection(text) {
  if (databaseQueryMonacoEditor && databaseQueryMonacoModel) {
    const selection = databaseQueryMonacoEditor.getSelection();
    databaseQueryMonacoEditor.executeEdits('database-manager', [{ range: selection, text, forceMoveMarkers: true }]);
    databaseQueryMonacoEditor.pushUndoStop();
    databaseQueryMonacoEditor.focus();
    return;
  }
  const { start, end } = databaseQueryEditorSelection();
  els.databaseQueryEditor.setRangeText(text, start, end, 'end');
  els.databaseQueryEditor.dispatchEvent(new Event('input', { bubbles: true }));
  els.databaseQueryEditor.focus();
}

function setDatabaseQueryEditorReadOnly(readOnly) {
  els.databaseQueryEditor.readOnly = Boolean(readOnly);
  databaseQueryMonacoEditor?.updateOptions({ readOnly: Boolean(readOnly) });
}

function databaseQueryMonacoTheme() {
  return ['deployerx-light', 'tokyo-day', 'solarized-light'].includes(activeThemeId) ? 'vs-light' : 'vs-dark';
}

function selectedDatabaseEditorProfile() {
  if (state.databaseManager.activeTab === 'notebooks') {
    return state.databaseManager.profiles.find((profile) => profile.id === els.databaseNotebookProfile.value) || null;
  }
  return selectedDatabaseQueryProfile();
}

function databaseQueryCompletionSuggestions(monaco, model, position) {
  const word = model.getWordUntilPosition(position);
  const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
  const kinds = {
    keyword: monaco.languages.CompletionItemKind.Keyword,
    module: monaco.languages.CompletionItemKind.Module,
    class: monaco.languages.CompletionItemKind.Class,
    interface: monaco.languages.CompletionItemKind.Interface,
    field: monaco.languages.CompletionItemKind.Field
  };
  return window.DatabaseQueryEditorTools.buildDatabaseSqlCompletions(
    state.databaseManager.schema.snapshot,
    selectedDatabaseEditorProfile()?.driverId
  ).map((item) => ({ ...item, kind: kinds[item.kind] || monaco.languages.CompletionItemKind.Text, range }));
}

function initializeDatabaseQueryMonaco() {
  const amdRequire = window.require;
  if (typeof amdRequire !== 'function' || typeof amdRequire.config !== 'function') return;
  const vsPath = new URL('../../node_modules/monaco-editor/min/vs', window.location.href).href.replace(/\/$/, '');
  amdRequire.config({ paths: { vs: vsPath } });
  amdRequire(['vs/editor/editor.main'], () => {
    const monaco = window.monaco;
    if (!monaco?.editor || databaseQueryMonacoEditor) return;
    databaseQueryMonacoModel = monaco.editor.createModel(els.databaseQueryEditor.value, 'sql');
    databaseQueryMonacoEditor = monaco.editor.create(els.databaseQueryMonaco, {
      model: databaseQueryMonacoModel,
      theme: databaseQueryMonacoTheme(),
      ariaLabel: 'SQL query editor',
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: "Consolas, 'Courier New', monospace",
      fontSize: 13,
      lineHeight: 21,
      lineNumbersMinChars: 3,
      padding: { top: 12, bottom: 12 },
      scrollBeyondLastLine: false,
      roundedSelection: false,
      tabSize: 2,
      insertSpaces: true,
      wordWrap: 'off',
      fixedOverflowWidgets: true,
      renderLineHighlight: 'line',
      readOnly: state.databaseManager.query.running
    });
    databaseQueryMonacoModel.onDidChangeContent(() => {
      els.databaseQueryEditor.value = databaseQueryMonacoModel.getValue();
      const selection = databaseQueryEditorSelection();
      els.databaseQueryEditor.setSelectionRange(selection.start, selection.end);
      if (!databaseQueryMonacoSuppressInput) els.databaseQueryEditor.dispatchEvent(new Event('input', { bubbles: true }));
    });
    databaseQueryMonacoEditor.onDidChangeCursorSelection(() => {
      if (databaseQueryMonacoSuppressSelection) return;
      const selection = databaseQueryEditorSelection();
      els.databaseQueryEditor.setSelectionRange(selection.start, selection.end);
      els.databaseQueryEditor.dispatchEvent(new Event('select', { bubbles: true }));
    });
    databaseQueryMonacoEditor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      els.databaseQueryEditor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    });
    databaseQueryMonacoEditor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter, () => {
      els.databaseQueryEditor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, shiftKey: true, bubbles: true }));
    });
    monaco.languages.registerCompletionItemProvider('sql', {
      triggerCharacters: ['.', '"', '`'],
      provideCompletionItems: (model, position) => ({ suggestions: databaseQueryCompletionSuggestions(monaco, model, position) })
    });
    monaco.languages.registerDocumentFormattingEditProvider('sql', {
      provideDocumentFormattingEdits: (model) => [{
        range: model.getFullModelRange(),
        text: window.DatabaseQueryEditorTools.formatDatabaseSql(model.getValue(), selectedDatabaseEditorProfile()?.driverId, window.sqlFormatter)
      }]
    });
    els.databaseQueryMonaco.classList.remove('hidden');
    els.databaseQueryEditorHost.classList.add('monaco-ready');
    const selectionStart = els.databaseQueryEditor.selectionStart;
    const selectionEnd = els.databaseQueryEditor.selectionEnd;
    setDatabaseQueryEditorSelection(selectionStart, selectionEnd);
    window.dispatchEvent(new CustomEvent('database-query-monaco-ready'));
  }, () => {
    els.databaseQueryMonaco.classList.add('hidden');
    els.databaseQueryEditorHost.classList.remove('monaco-ready');
  });
}

function formatDatabaseQueryEditor() {
  const sql = databaseQueryEditorValue();
  if (!sql.trim() || state.databaseManager.query.running) return;
  const selection = databaseQueryEditorSelection();
  const hasSelection = selection.end > selection.start;
  const source = hasSelection ? sql.slice(selection.start, selection.end) : sql;
  const formatted = window.DatabaseQueryEditorTools.formatDatabaseSql(source, selectedDatabaseQueryProfile()?.driverId, window.sqlFormatter);
  if (hasSelection) {
    setDatabaseQueryEditorSelection(selection.start, selection.end);
    replaceDatabaseQueryEditorSelection(formatted);
  } else {
    setDatabaseQueryEditorValue(formatted, { emit: true });
    setDatabaseQueryEditorSelection(0, 0);
    focusDatabaseQueryEditor();
  }
}

function databaseQueryTabsStorageKey(scope = workspaceStorageScope()) {
  return `${DATABASE_QUERY_TABS_STORAGE_KEY}:${scope}`;
}

function ensureDatabaseQueryTabs() {
  const tabsState = state.databaseManager.queryTabs;
  const scope = workspaceStorageScope();
  if (tabsState.session && tabsState.scope === scope) return tabsState.session;
  if (tabsState.persistTimer) clearTimeout(tabsState.persistTimer);
  tabsState.persistTimer = null;
  tabsState.scope = scope;
  tabsState.renamingTabId = '';
  let serialized = '';
  try {
    serialized = window.localStorage.getItem(databaseQueryTabsStorageKey(scope)) || '';
  } catch {}
  tabsState.session = window.DatabaseQueryTabs.restoreSession(serialized);
  return tabsState.session;
}

function activeDatabaseQueryTab() {
  return window.DatabaseQueryTabs.activeTab(ensureDatabaseQueryTabs());
}

function persistDatabaseQueryTabs() {
  const tabsState = state.databaseManager.queryTabs;
  if (!tabsState.session || tabsState.scope !== workspaceStorageScope()) return;
  if (tabsState.persistTimer) clearTimeout(tabsState.persistTimer);
  tabsState.persistTimer = null;
  try {
    const serialized = window.DatabaseQueryTabs.serializeSession(tabsState.session);
    window.localStorage.setItem(databaseQueryTabsStorageKey(tabsState.scope), serialized);
    tabsState.recoveryWarningShown = false;
  } catch (error) {
    if (!tabsState.recoveryWarningShown) {
      tabsState.recoveryWarningShown = true;
      showToast(error.message || 'Query tab recovery is unavailable.');
    }
  }
}

function scheduleDatabaseQueryTabsPersistence() {
  const tabsState = state.databaseManager.queryTabs;
  if (tabsState.persistTimer) clearTimeout(tabsState.persistTimer);
  tabsState.persistTimer = setTimeout(persistDatabaseQueryTabs, 250);
}

function captureActiveDatabaseQueryTab({ dirty } = {}) {
  const tab = activeDatabaseQueryTab();
  if (!tab) return null;
  const selection = databaseQueryEditorSelection();
  const patch = {
    query: databaseQueryEditorValue(),
    profileId: els.databaseQueryProfile.value,
    pageSize: Number(els.databaseQueryPageSize.value) || 100,
    selectionStart: selection.start,
    selectionEnd: selection.end,
    savedQueryId: state.databaseManager.queryLibrary.activeSavedQueryId,
    page: state.databaseManager.query.page,
    resultIndex: state.databaseManager.query.resultIndex,
    lastRequest: state.databaseManager.query.lastRequest,
    execution: state.databaseManager.query.execution
  };
  if (typeof dirty === 'boolean') patch.dirty = dirty;
  const updated = window.DatabaseQueryTabs.updateTab(state.databaseManager.queryTabs.session, tab.id, patch);
  scheduleDatabaseQueryTabsPersistence();
  return updated;
}

function renderDatabaseQueryTabs() {
  const session = ensureDatabaseQueryTabs();
  const running = state.databaseManager.query.running;
  const renamingTabId = state.databaseManager.queryTabs.renamingTabId;
  els.databaseQueryTabs.innerHTML = session.tabs.map((tab) => {
    const active = tab.id === session.activeTabId;
    const label = `${tab.title}${tab.dirty ? ' (unsaved)' : ''}`;
    const main = tab.id === renamingTabId
      ? `<input class="database-query-tab-rename" type="text" maxlength="80" value="${escapeHtml(tab.title)}" aria-label="Rename ${escapeHtml(tab.title)}">`
      : `<button class="database-query-tab-main" type="button" role="tab" aria-selected="${active}" aria-controls="databaseQueryEditor" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}" tabindex="${active ? '0' : '-1'}" data-database-query-tab-activate="${escapeHtml(tab.id)}" ${running ? 'disabled' : ''}>${escapeHtml(tab.title)}</button>`;
    return `<div class="database-query-tab${active ? ' active' : ''}${tab.dirty ? ' dirty' : ''}" data-database-query-tab-id="${escapeHtml(tab.id)}">${main}<button class="database-query-tab-close" type="button" aria-label="Close ${escapeHtml(tab.title)}" title="Close tab" data-database-query-tab-close="${escapeHtml(tab.id)}" ${running ? 'disabled' : ''}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-x"></use></svg></button></div>`;
  }).join('');
  els.databaseQueryNewTabButton.disabled = running || session.tabs.length >= window.DatabaseQueryTabs.MAX_QUERY_TABS;
  if (renamingTabId) requestAnimationFrame(() => {
    const input = els.databaseQueryTabs.querySelector('.database-query-tab-rename');
    input?.focus();
    input?.select();
  });
}

function applyActiveDatabaseQueryTab() {
  const tab = activeDatabaseQueryTab();
  if (!tab) return;
  setDatabaseQueryEditorValue(tab.query);
  if (state.databaseManager.profiles.some((profile) => profile.id === tab.profileId)) els.databaseQueryProfile.value = tab.profileId;
  if ([...els.databaseQueryPageSize.options].some((option) => Number(option.value) === tab.pageSize)) {
    els.databaseQueryPageSize.value = String(tab.pageSize);
  } else {
    els.databaseQueryPageSize.value = '100';
  }
  state.databaseManager.query.page = tab.page;
  state.databaseManager.query.resultIndex = tab.resultIndex;
  state.databaseManager.query.lastRequest = tab.lastRequest;
  state.databaseManager.query.tableContext = tab.execution ? tab.lastRequest?.tableContext || null : null;
  renderDatabaseQueryExecution(tab.execution, { capture: false });
  renderDatabaseQueryProfile();
  state.databaseManager.queryLibrary.activeSavedQueryId = tab.savedQueryId;
  if (state.databaseManager.queryLibrary.activeView === 'saved') renderDatabaseSavedQueries();
  renderDatabaseQueryTabs();
  requestAnimationFrame(() => {
    setDatabaseQueryEditorSelection(tab.selectionStart, tab.selectionEnd);
    focusDatabaseQueryEditor();
    updateDatabaseQueryControls();
  });
}

function addDatabaseQueryTab(input = {}) {
  if (state.databaseManager.query.running) return null;
  captureActiveDatabaseQueryTab();
  try {
    const tab = window.DatabaseQueryTabs.addTab(ensureDatabaseQueryTabs(), {
      profileId: els.databaseQueryProfile.value,
      pageSize: Number(els.databaseQueryPageSize.value) || 100,
      ...input
    });
    state.databaseManager.queryTabs.renamingTabId = '';
    applyActiveDatabaseQueryTab();
    scheduleDatabaseQueryTabsPersistence();
    return tab;
  } catch (error) {
    showToast(error.message || 'Could not open another query tab.');
    return null;
  }
}

function activateDatabaseQueryTab(tabId) {
  if (state.databaseManager.query.running || activeDatabaseQueryTab()?.id === tabId) return;
  captureActiveDatabaseQueryTab();
  if (!window.DatabaseQueryTabs.activateTab(ensureDatabaseQueryTabs(), tabId)) return;
  state.databaseManager.queryTabs.renamingTabId = '';
  applyActiveDatabaseQueryTab();
  scheduleDatabaseQueryTabsPersistence();
}

async function closeDatabaseQueryTab(tabId) {
  if (state.databaseManager.query.running) return;
  captureActiveDatabaseQueryTab();
  const tab = ensureDatabaseQueryTabs().tabs.find((item) => item.id === tabId);
  if (!tab) return;
  if (tab.dirty) {
    const confirmed = await confirmDangerousAction(`Close ${tab.title}?`, 'Unsaved query changes in this tab will be discarded.', 'Close tab');
    if (!confirmed) return;
  }
  window.DatabaseQueryTabs.closeTab(state.databaseManager.queryTabs.session, tabId);
  state.databaseManager.queryTabs.renamingTabId = '';
  applyActiveDatabaseQueryTab();
  scheduleDatabaseQueryTabsPersistence();
}

function beginDatabaseQueryTabRename(tabId) {
  if (state.databaseManager.query.running) return;
  const tab = ensureDatabaseQueryTabs().tabs.find((item) => item.id === tabId);
  if (!tab) return;
  state.databaseManager.queryTabs.renamingTabId = tabId;
  renderDatabaseQueryTabs();
}

function finishDatabaseQueryTabRename({ cancel = false } = {}) {
  const tabId = state.databaseManager.queryTabs.renamingTabId;
  if (!tabId) return;
  const input = els.databaseQueryTabs.querySelector('.database-query-tab-rename');
  if (!cancel) window.DatabaseQueryTabs.renameTab(ensureDatabaseQueryTabs(), tabId, input?.value);
  state.databaseManager.queryTabs.renamingTabId = '';
  renderDatabaseQueryTabs();
  scheduleDatabaseQueryTabsPersistence();
}

async function requestDatabaseNotebookDiscard() {
  const notebooks = state.databaseManager.notebooks;
  if (!notebooks.dirty || notebooks.saving) return true;
  return confirmDangerousAction('Discard unsaved notebook changes?', 'The current notebook has edits that are not saved.', 'Discard changes');
}

function renderLegacyDatabasePlugins() {
  const plugins = state.databaseManager.plugins.items || [];
  const panel = els.databasePluginsPanel;
  if (!panel) return;
  const error = state.databaseManager.plugins.error;
  panel.innerHTML = `<div class="database-panel-heading"><div><h2>Driver plugins</h2><p>Install approved database drivers for this device. Plugin UI bundles are never executed.</p></div><button class="button outline compact icon-only" type="button" data-database-plugin-refresh aria-label="Refresh driver catalog" title="Refresh driver catalog"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-refresh"></use></svg></button></div>
    ${error ? `<div class="database-manager-error" role="alert">${escapeHtml(error)}</div>` : ''}
    ${state.databaseManager.plugins.loading ? '<div class="database-manager-loading" role="status" aria-live="polite">Loading driver catalog...</div>' : ''}
    <div class="database-plugin-list">${plugins.length ? plugins.map((plugin) => {
      const health = plugin.health || {};
      const integrityBlocked = ['failed', 'reinstall-required'].includes(plugin.integrityStatus);
      const signatureBlocked = plugin.installed && plugin.signatureVerified === false;
      const runtimeUnavailable = plugin.runtimeRequirement?.status === 'unavailable';
      const runtimeBlocked = integrityBlocked || signatureBlocked || runtimeUnavailable;
      const healthStatus = signatureBlocked ? 'warning' : plugin.integrityStatus === 'failed' ? 'crashed' : plugin.integrityStatus === 'reinstall-required' || runtimeUnavailable ? 'warning' : !plugin.installed ? 'not-installed' : !plugin.enabled ? 'disabled' : health.status || 'unknown';
      const healthLabel = signatureBlocked ? 'Signature required' : plugin.integrityStatus === 'failed' ? 'Integrity failed' : plugin.integrityStatus === 'reinstall-required' ? 'Reinstall required' : runtimeUnavailable ? 'Runtime unavailable' : ({ ready: 'Ready', warning: 'Attention', crashed: 'Crashed', disabled: 'Disabled', unknown: 'Not checked', 'not-installed': 'Not installed' }[healthStatus] || 'Not checked');
      const healthDetail = signatureBlocked ? 'Install a signed release before using this driver.' : integrityBlocked ? 'Driver files must be reinstalled before use.' : healthStatus === 'crashed'
        ? `${health.crashCount || 1} recorded crash${health.crashCount === 1 ? '' : 'es'}${health.lastErrorCode ? ` · ${health.lastErrorCode}` : ''}`
        : health.lastCheckedAt ? `Checked ${formatDateTime(health.lastCheckedAt)}` : health.lastErrorCode || '';
      const runtimeDetail = plugin.runtimeRequirement?.id === 'python'
        ? plugin.runtimeRequirement.status === 'unavailable'
          ? plugin.runtimeRequirement.reason || 'Python is not available on this device.'
          : `Requires Python ${plugin.runtimeRequirement.minimumVersion || '3.8'} or newer${plugin.runtimeRequirement.version ? ` (detected ${plugin.runtimeRequirement.version})` : ''}.`
        : plugin.runtimeRequirement?.status === 'unavailable'
          ? plugin.runtimeRequirement.reason || `${plugin.runtimeRequirement.label || 'A required component'} is not available on this device.`
          : plugin.runtimeRequirement?.label ? `Requires ${plugin.runtimeRequirement.label} on this device.` : '';
      const primaryAction = !plugin.installed
        ? `<button class="button solid compact" data-database-plugin-install="${escapeHtml(plugin.pluginId)}" ${plugin.supported ? '' : 'disabled'}>Install</button>`
        : signatureBlocked
          ? plugin.supported
            ? `<button class="button solid compact" data-database-plugin-install="${escapeHtml(plugin.pluginId)}">Reinstall</button>`
            : '<button class="button outline compact" type="button" disabled>Signature required</button>'
        : integrityBlocked
          ? `<button class="button solid compact" data-database-plugin-install="${escapeHtml(plugin.pluginId)}" ${plugin.supported ? '' : 'disabled'}>Reinstall</button>`
          : plugin.enabled
            ? `<button class="button outline compact" data-database-plugin-disable="${escapeHtml(plugin.pluginId)}">Disable</button>`
            : runtimeUnavailable
              ? '<button class="button outline compact" type="button" data-database-plugin-runtime-refresh><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-refresh"></use></svg>Recheck</button>'
              : `<button class="button outline compact" data-database-plugin-enable="${escapeHtml(plugin.pluginId)}">Enable</button>`;
      const signatureLabel = plugin.installed ? plugin.signatureVerified ? 'signed' : 'signature required' : plugin.signature ? 'signed' : 'unsigned';
      return `<article class="database-plugin-row"><div><strong>${escapeHtml(plugin.name)}</strong><small>${escapeHtml(plugin.pluginId)} v${escapeHtml(plugin.version)} · ${signatureLabel}${plugin.installed ? ` <span class="database-plugin-health status-${escapeHtml(healthStatus)}">${escapeHtml(healthLabel)}</span>` : ''}</small><p>${escapeHtml(plugin.supported ? (plugin.description || 'Ready to install.') : (plugin.unsupportedReason || 'Unavailable on this device.'))}${runtimeDetail ? ` <span>${escapeHtml(runtimeDetail)}</span>` : ''}${healthDetail ? ` <span>${escapeHtml(healthDetail)}</span>` : ''}</p></div><div class="database-plugin-actions">${plugin.installed && plugin.enabled && !runtimeBlocked ? `<button class="button outline compact" data-database-plugin-health="${escapeHtml(plugin.pluginId)}">Check</button>` : ''}${primaryAction}${plugin.installed ? `<button class="button outline danger compact" data-database-plugin-remove="${escapeHtml(plugin.pluginId)}">Remove</button>` : ''}</div></article>`;
    }).join('') : '<div class="database-manager-empty compact"><strong>No approved driver plugins</strong><p>Built-in drivers remain available without plugins.</p></div>'}</div>`;
}

function databasePluginLogo(plugin) {
  if (plugin.logo && /^[a-z0-9-]+\.svg$/.test(plugin.logo)) {
    return `<img src="./assets/database-logos/${escapeHtml(plugin.logo)}" alt="" aria-hidden="true" />`;
  }
  return '<svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-database"></use></svg>';
}

function databasePluginCard(plugin) {
  const health = plugin.health || {};
  const integrityBlocked = ['failed', 'reinstall-required'].includes(plugin.integrityStatus);
  const signatureBlocked = plugin.installed && plugin.signatureVerified === false;
  const runtimeUnavailable = plugin.runtimeRequirement?.status === 'unavailable';
  const runtimeBlocked = integrityBlocked || signatureBlocked || runtimeUnavailable;
  const healthStatus = signatureBlocked ? 'warning' : plugin.integrityStatus === 'failed' ? 'crashed' : plugin.integrityStatus === 'reinstall-required' || runtimeUnavailable ? 'warning' : !plugin.installed ? 'not-installed' : !plugin.enabled ? 'disabled' : health.status || 'unknown';
  const healthLabel = signatureBlocked ? 'Signature required' : plugin.integrityStatus === 'failed' ? 'Integrity failed' : plugin.integrityStatus === 'reinstall-required' ? 'Reinstall required' : runtimeUnavailable ? 'Runtime unavailable' : ({ ready: 'Ready', warning: 'Attention', crashed: 'Crashed', disabled: 'Disabled', unknown: 'Not checked', 'not-installed': 'Not installed' }[healthStatus] || 'Not checked');
  const healthDetail = signatureBlocked ? 'Install a signed release before using this driver.' : integrityBlocked ? 'Driver files must be reinstalled before use.' : healthStatus === 'crashed'
    ? `${health.crashCount || 1} recorded crash${health.crashCount === 1 ? '' : 'es'}${health.lastErrorCode ? ` - ${health.lastErrorCode}` : ''}`
    : health.lastCheckedAt ? `Checked ${formatDateTime(health.lastCheckedAt)}` : health.lastErrorCode || '';
  const runtimeDetail = plugin.runtimeRequirement?.id === 'python'
    ? plugin.runtimeRequirement.status === 'unavailable'
      ? plugin.runtimeRequirement.reason || 'Python is not available on this device.'
      : `Requires Python ${plugin.runtimeRequirement.minimumVersion || '3.8'} or newer${plugin.runtimeRequirement.version ? ` (detected ${plugin.runtimeRequirement.version})` : ''}.`
    : plugin.runtimeRequirement?.status === 'unavailable'
      ? plugin.runtimeRequirement.reason || `${plugin.runtimeRequirement.label || 'A required component'} is not available on this device.`
      : plugin.runtimeRequirement?.label ? `Requires ${plugin.runtimeRequirement.label} on this device.` : '';
  const primaryAction = plugin.bundled
    ? '<span class="database-plugin-installed-mark"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-check"></use></svg>Installed</span>'
    : !plugin.installed
      ? `<button class="button solid compact" data-database-plugin-install="${escapeHtml(plugin.pluginId)}" ${plugin.supported ? '' : 'disabled'}>Install</button>`
      : signatureBlocked
        ? plugin.supported
          ? `<button class="button solid compact" data-database-plugin-install="${escapeHtml(plugin.pluginId)}">Reinstall</button>`
          : '<button class="button outline compact" type="button" disabled>Signature required</button>'
        : integrityBlocked
          ? `<button class="button solid compact" data-database-plugin-install="${escapeHtml(plugin.pluginId)}" ${plugin.supported ? '' : 'disabled'}>Reinstall</button>`
          : plugin.enabled
            ? `<button class="button outline compact" data-database-plugin-disable="${escapeHtml(plugin.pluginId)}">Disable</button>`
            : runtimeUnavailable
              ? '<button class="button outline compact" type="button" data-database-plugin-runtime-refresh><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-refresh"></use></svg>Recheck</button>'
              : `<button class="button outline compact" data-database-plugin-enable="${escapeHtml(plugin.pluginId)}">Enable</button>`;
  const signatureLabel = plugin.bundled ? 'Bundled with DeployerX' : plugin.installed ? plugin.signatureVerified ? 'Signed release' : 'Signature required' : plugin.signature ? 'Signed release' : 'Unsigned';
  return `<article class="database-plugin-row ${plugin.bundled ? 'is-bundled' : ''}">
    <div class="database-plugin-visual">${databasePluginLogo(plugin)}</div>
    <div class="database-plugin-body">
      <div class="database-plugin-title"><strong>${escapeHtml(plugin.name)}</strong>${plugin.installed ? ` <span class="database-plugin-health status-${escapeHtml(healthStatus)}">${escapeHtml(healthLabel)}</span>` : ''}</div>
      <small>${escapeHtml(plugin.pluginId)}${plugin.version ? ` v${escapeHtml(plugin.version)}` : ''} &middot; ${signatureLabel}</small>
      <p>${escapeHtml(plugin.supported ? (plugin.description || 'Ready to install.') : (plugin.unsupportedReason || 'Unavailable on this device.'))}${runtimeDetail ? ` <span>${escapeHtml(runtimeDetail)}</span>` : ''}${healthDetail ? ` <span>${escapeHtml(healthDetail)}</span>` : ''}</p>
      <div class="database-plugin-tags"><span>Database driver</span><span>${plugin.bundled ? 'Core' : 'Registry'}</span></div>
    </div>
    <div class="database-plugin-actions">${!plugin.bundled && plugin.installed && plugin.enabled && !runtimeBlocked ? `<button class="button outline compact" data-database-plugin-health="${escapeHtml(plugin.pluginId)}">Check</button>` : ''}${primaryAction}${plugin.installed && !plugin.bundled ? `<button class="button outline danger compact" data-database-plugin-remove="${escapeHtml(plugin.pluginId)}">Remove</button>` : ''}</div>
  </article>`;
}

function renderDatabasePlugins() {
  const plugins = state.databaseManager.plugins.items || [];
  const panel = els.databasePluginsPanel;
  if (!panel) return;
  const installedCount = plugins.filter((plugin) => plugin.installed).length;
  const enabledCount = plugins.filter((plugin) => plugin.installed && plugin.enabled).length;
  const availableCount = plugins.filter((plugin) => !plugin.installed).length;
  const updateCount = plugins.filter((plugin) => plugin.installedVersion && plugin.version && plugin.installedVersion !== plugin.version).length;
  const query = state.databaseManager.plugins.search.trim().toLowerCase();
  const filter = state.databaseManager.plugins.filter;
  const visiblePlugins = plugins.filter((plugin) => {
    if (filter === 'installed' && !plugin.installed) return false;
    if (filter === 'available' && plugin.installed) return false;
    if (filter === 'updates' && !(plugin.installedVersion && plugin.version && plugin.installedVersion !== plugin.version)) return false;
    return !query || [plugin.name, plugin.pluginId, plugin.description].filter(Boolean).join(' ').toLowerCase().includes(query);
  });
  const error = state.databaseManager.plugins.error;
  panel.innerHTML = `<div class="database-plugin-hero">
      <div class="database-plugin-hero-title"><span class="database-plugin-hero-icon"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-database"></use></svg></span><div><h2>Plugin Center</h2><p>Install and manage database integrations available on this device.</p></div></div>
      <button class="button outline compact" type="button" data-database-plugin-refresh><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-refresh"></use></svg>Refresh</button>
    </div>
    <div class="database-plugin-summary" aria-label="Plugin summary">
      <div><span>Installed</span><strong>${installedCount}</strong></div>
      <div><span>Enabled</span><strong>${enabledCount}</strong></div>
      <div><span>Available</span><strong>${availableCount}</strong></div>
      <div><span>Updates</span><strong>${updateCount}</strong></div>
    </div>
    ${error ? `<div class="database-manager-error" role="alert">${escapeHtml(error)}</div>` : ''}
    ${state.databaseManager.plugins.loading ? '<div class="database-manager-loading" role="status" aria-live="polite">Loading plugin catalog...</div>' : ''}
    <div class="database-plugin-catalog-heading"><div><h3>Database plugins</h3><p>Bundled integrations are ready to use. Add approved drivers from the registry when needed.</p></div><label class="database-plugin-search app-search"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-search"></use></svg><input type="search" value="${escapeHtml(state.databaseManager.plugins.search)}" placeholder="Search plugins" aria-label="Search database plugins" data-database-plugin-search /></label></div>
    <div class="database-plugin-filters" role="group" aria-label="Filter plugins">
      <button class="${filter === 'all' ? 'active' : ''}" type="button" data-database-plugin-filter="all">All <span>${plugins.length}</span></button>
      <button class="${filter === 'installed' ? 'active' : ''}" type="button" data-database-plugin-filter="installed">Installed <span>${installedCount}</span></button>
      <button class="${filter === 'available' ? 'active' : ''}" type="button" data-database-plugin-filter="available">Available <span>${availableCount}</span></button>
      <button class="${filter === 'updates' ? 'active' : ''}" type="button" data-database-plugin-filter="updates">Updates <span>${updateCount}</span></button>
    </div>
    <div class="database-plugin-list">${visiblePlugins.length ? visiblePlugins.map(databasePluginCard).join('') : '<div class="database-manager-empty compact"><strong>No matching plugins</strong><p>Try a different search or filter.</p></div>'}</div>`;
}

async function loadDatabasePlugins() {
  if (!els.databasePluginsPanel) return;
  state.databaseManager.plugins.items = mergeBundledDatabasePlugins(state.databaseManager.plugins.items);
  if (!window.deployerx?.listDatabasePlugins) {
    renderDatabasePlugins();
    return;
  }
  state.databaseManager.plugins.loading = true;
  state.databaseManager.plugins.error = '';
  renderDatabasePlugins();
  try { setDatabasePluginItems(await window.deployerx.listDatabasePlugins()); }
  catch (error) { state.databaseManager.plugins.error = error.message || 'Could not load driver plugins.'; }
  finally { state.databaseManager.plugins.loading = false; syncDatabaseProfileDriverOptions(); renderDatabaseProfileCatalogue(); renderDatabasePlugins(); renderDatabaseProfiles(); }
}

async function setDatabaseManagerTab(tab) {
  const active = ['query', 'notebooks', 'tasks', 'logs'].includes(tab) ? tab : 'connections';
  if (state.databaseManager.activeTab === 'notebooks' && active !== 'notebooks' && !(await requestDatabaseNotebookDiscard())) return false;
  state.databaseManager.activeTab = active;
  const queryActive = active === 'query';
  const notebooksActive = active === 'notebooks';
  if ((queryActive || notebooksActive) && !databaseQueryMonacoEditor) initializeDatabaseQueryMonaco();
  const tasksActive = active === 'tasks';
  const logsActive = active === 'logs';
  const tabs = [
    ['connections', els.databaseConnectionsTab, els.databaseConnectionsPanel],
    ['query', els.databaseQueryTab, els.databaseQueryPanel],
    ['notebooks', els.databaseNotebooksTab, els.databaseNotebooksPanel],
    ['tasks', els.databaseTasksTab, els.databaseTasksPanel],
    ['logs', els.databaseLogsTab, els.databaseLogsPanel]
  ];
  for (const [name, tabElement, panel] of tabs) {
    if (!tabElement || !panel) continue;
    const selected = name === active;
    tabElement.classList.toggle('active', selected);
    tabElement.setAttribute('aria-selected', String(selected));
    tabElement.tabIndex = selected ? 0 : -1;
    panel.classList.toggle('hidden', !selected);
  }
  if (!notebooksActive) disposeDatabaseNotebookMonacoEditors();
  if (!tasksActive && state.databaseManager.tasks.pollTimer) {
    clearTimeout(state.databaseManager.tasks.pollTimer);
    state.databaseManager.tasks.pollTimer = null;
  }
  if (!logsActive && state.databaseManager.logs.refreshTimer) {
    clearTimeout(state.databaseManager.logs.refreshTimer);
    state.databaseManager.logs.refreshTimer = null;
  }
  if (queryActive) {
    const queryTab = activeDatabaseQueryTab();
    syncDatabaseQueryProfiles(queryTab?.profileId || '');
    applyActiveDatabaseQueryTab();
    setDatabaseQueryLibraryView(state.databaseManager.queryLibrary.activeView);
    requestAnimationFrame(focusDatabaseQueryEditor);
  }
  if (notebooksActive) {
    syncDatabaseNotebookProfiles();
    if (!state.databaseManager.notebooks.cells.length) newDatabaseNotebook();
    loadDatabaseNotebooks().catch((error) => showAlert(error.message || 'Could not load database notebooks.'));
  }
  if (tasksActive) {
    syncDatabaseTaskProfiles();
    loadDatabaseTasks().catch((error) => showAlert(error.message || 'Could not load database tasks.'));
  }
  if (logsActive) {
    syncDatabaseLogProfiles();
    loadDatabaseOperationalLogs().catch((error) => showAlert(error.message || 'Could not load operational logs.'));
  }
  return true;
}

function handleDatabaseTablistKeydown(event, tabs, activate) {
  const current = event.target.closest('[role="tab"]');
  const currentIndex = tabs.indexOf(current);
  if (currentIndex < 0) return;
  let nextIndex = currentIndex;
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
  else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = tabs.length - 1;
  else return;
  event.preventDefault();
  const next = tabs[nextIndex];
  Promise.resolve(activate(nextIndex)).then((activated) => {
    const focusTarget = activated === false
      ? tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')
      : next;
    requestAnimationFrame(() => focusTarget?.focus());
  }).catch((error) => showAlert(error.message || 'Could not switch database view.'));
}

function syncDatabaseQueryProfiles(preferredProfileId = '') {
  const previous = IS_DATABASE_ACCESS_WINDOW
    ? DATABASE_ACCESS_WINDOW_PROFILE_ID
    : preferredProfileId || activeDatabaseQueryTab()?.profileId || els.databaseQueryProfile.value;
  const profiles = (state.databaseManager.profiles || []).filter((profile) => !profile.cloudOnly);
  els.databaseQueryProfile.innerHTML = profiles.length
    ? profiles.map((profile) => `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.name)} - ${escapeHtml(databaseDriverUi(profile.driverId).name)}</option>`).join('')
    : '<option value="">No database profiles</option>';
  const selected = profiles.some((profile) => profile.id === previous) ? previous : profiles[0]?.id || '';
  els.databaseQueryProfile.value = selected;
  els.databaseQueryProfile.disabled = IS_DATABASE_ACCESS_WINDOW || !profiles.length || state.databaseManager.query.running;
  const queryTab = activeDatabaseQueryTab();
  if (queryTab && profiles.length && queryTab.profileId !== selected) {
    window.DatabaseQueryTabs.updateTab(state.databaseManager.queryTabs.session, queryTab.id, { profileId: selected });
    scheduleDatabaseQueryTabsPersistence();
  }
  renderDatabaseQueryProfile();
}

function renderDatabaseQueryProfile() {
  const profile = selectedDatabaseQueryProfile();
  els.databaseQueryProfileBadge.className = 'database-query-profile-badge';
  if (!profile) {
    els.databaseQueryProfileBadge.textContent = 'No connection';
  } else {
    const environment = profile.environment || 'unclassified';
    const access = profile.accessMode === 'read-only' ? 'Read only' : 'Read and write';
    const connectionState = state.databaseManager.connectionStates.get(profile.id) || '';
    const connectionLabel = connectionState === 'testing' ? 'Testing' : connectionState === 'opening' ? 'Connecting' : connectionState === 'ready' ? 'Connected' : connectionState === 'closing' ? 'Disconnecting' : connectionState === 'failed' ? 'Connection failed' : '';
    els.databaseQueryProfileBadge.textContent = `${environment} - ${access}${connectionLabel ? ` - ${connectionLabel}` : ''}`;
    if (environment === 'production') els.databaseQueryProfileBadge.classList.add('production');
    if (profile.accessMode === 'read-only') els.databaseQueryProfileBadge.classList.add('read-only');
  }
  updateDatabaseQueryControls();
  syncDatabaseSchemaProfile(profile);
  syncDatabaseQueryLibraryProfile(profile);
}

function databaseSchemaTableKey(schemaName, tableName) {
  return JSON.stringify([schemaName, tableName]);
}

function resetDatabaseSchema(profileId = '') {
  const schema = state.databaseManager.schema;
  schema.loading = false;
  schema.requestId = '';
  schema.profileId = profileId;
  schema.snapshot = null;
  schema.error = '';
  schema.capabilities = null;
  schema.capabilitiesProfileId = '';
  schema.capabilitiesLoading = false;
  schema.principalCapabilities = null;
  schema.principalCapabilitiesProfileId = '';
  schema.principalCapabilitiesLoading = false;
  schema.actionRunning = false;
  schema.expandedSchemas = new Set();
  schema.expandedTables = new Set();
  schema.erOpen = false;
  els.databaseSchemaSearch.value = '';
  renderDatabaseSchema();
}

function quoteDatabaseIdentifier(identifier, driverId) {
  const value = String(identifier ?? '');
  if (driverId === 'mysql') return `\`${value.replaceAll('`', '``')}\``;
  return `"${value.replaceAll('"', '""')}"`;
}

function insertDatabaseIdentifier(parts) {
  const profile = selectedDatabaseQueryProfile();
  if (!profile || state.databaseManager.query.running) return;
  const text = parts.map((part) => quoteDatabaseIdentifier(part, profile.driverId)).join('.');
  replaceDatabaseQueryEditorSelection(text);
}

function databaseSchemaTable(schemaName, tableName) {
  const schema = state.databaseManager.schema.snapshot?.schemas?.find((item) => item.name === schemaName);
  return schema?.tables?.find((item) => item.name === tableName) || null;
}

function databaseTableContext(profile, schemaName, table) {
  return Object.freeze({
    profileId: profile.id,
    schema: schemaName,
    table: table.name,
    type: table.type,
    columns: table.columns.map((column) => ({ ...column })),
    primaryKeyColumns: table.columns.filter((column) => column.primaryKey).map((column) => column.name)
  });
}

async function browseDatabaseTable(schemaName, tableName) {
  const profile = selectedDatabaseQueryProfile();
  const table = databaseSchemaTable(schemaName, tableName);
  if (!profile || !table || state.databaseManager.query.running) return;
  const query = `SELECT * FROM ${[schemaName, tableName].map((part) => quoteDatabaseIdentifier(part, profile.driverId)).join('.')}`;
  setDatabaseQueryEditorValue(query);
  captureActiveDatabaseQueryTab({ dirty: true });
  await executeDatabaseQuery({ mode: 'all', tableContext: databaseTableContext(profile, schemaName, table) });
}

function renderDatabaseSchemaEr(snapshot) {
  const diagram = snapshot && window.DatabaseErDiagram ? window.DatabaseErDiagram.normalizeErDiagram(snapshot) : null;
  const schemaState = state.databaseManager.schema;
  els.databaseSchemaErButton.classList.toggle('hidden', !snapshot || state.databaseManager.queryLibrary.activeView !== 'schema');
  els.databaseSchemaErButton.setAttribute('aria-pressed', String(schemaState.erOpen));
  els.databaseSchemaErPanel.classList.toggle('hidden', !snapshot || !schemaState.erOpen);
  if (!diagram) {
    els.databaseSchemaErSummary.textContent = '';
    els.databaseSchemaErList.replaceChildren();
    return;
  }
  els.databaseSchemaErSummary.textContent = `${diagram.nodes.length} table${diagram.nodes.length === 1 ? '' : 's'} - ${diagram.edges.length} relationship${diagram.edges.length === 1 ? '' : 's'}${diagram.truncated ? ' - partial' : ''}`;
  els.databaseSchemaErList.innerHTML = diagram.edges.length
    ? diagram.edges.map((edge) => `<div class="database-schema-er-edge"><strong>${escapeHtml(edge.name)}</strong><span>${escapeHtml(edge.source.replace('\0', '.'))} ${escapeHtml(edge.columns.join(', '))} \u2192 ${escapeHtml(edge.target.replace('\0', '.'))} ${escapeHtml(edge.referencedColumns.join(', '))}</span></div>`).join('')
    : '<div class="database-schema-message">No foreign-key relationships were returned by this driver.</div>';
}

function renderDatabaseSchema() {
  const schemaState = state.databaseManager.schema;
  const schemaVisible = state.databaseManager.queryLibrary.activeView === 'schema';
  const snapshot = schemaState.snapshot;
  const search = String(els.databaseSchemaSearch.value || '').trim().toLowerCase();
  const administrationAvailable = schemaVisible && schemaState.capabilities?.available === true;
  const principalAdministrationAvailable = schemaVisible && schemaState.principalCapabilities?.available === true;
  els.databaseSchemaManageButton.classList.toggle('hidden', !administrationAvailable);
  els.databasePrincipalManageButton.classList.toggle('hidden', !principalAdministrationAvailable);
  els.databaseSchemaManageButton.disabled = schemaState.loading || schemaState.actionRunning;
  els.databasePrincipalManageButton.disabled = schemaState.loading || schemaState.actionRunning;
  renderDatabaseSchemaEr(snapshot);
  if (schemaVisible) els.databaseSchemaRefreshButton.disabled = schemaState.loading || !selectedDatabaseQueryProfile();
  els.databaseSchemaCancelButton.classList.toggle('hidden', !schemaVisible || !schemaState.loading);
  els.databaseSchemaSearch.disabled = !snapshot;
  els.databaseSchemaError.textContent = schemaState.error;
  els.databaseSchemaError.classList.toggle('hidden', !schemaState.error);
  if (schemaVisible && schemaState.loading) els.databaseSchemaStatus.textContent = 'Loading schema';
  else if (schemaVisible && snapshot) {
    const tableCount = snapshot.schemas.reduce((count, schema) => count + schema.tables.length, 0);
    els.databaseSchemaStatus.textContent = `${tableCount} object${tableCount === 1 ? '' : 's'}${snapshot.truncated ? ' - partial' : ''}`;
  } else if (schemaVisible) els.databaseSchemaStatus.textContent = schemaState.profileId ? 'Schema not loaded' : 'Select a connection';
  if (!snapshot) {
    els.databaseSchemaTree.innerHTML = '';
    els.databaseSchemaTree.classList.add('hidden');
    els.databaseSchemaErPanel.classList.add('hidden');
    els.databaseSchemaEmpty.textContent = schemaState.loading ? 'Loading schema...' : (schemaState.error ? 'Schema unavailable' : 'Select a connection');
    els.databaseSchemaEmpty.classList.toggle('hidden', Boolean(schemaState.error));
    return;
  }
  const schemas = snapshot.schemas.map((schema) => {
    const schemaMatches = schema.name.toLowerCase().includes(search);
    const tables = schema.tables.filter((table) => !search || schemaMatches || [table.name, table.type, ...table.columns.flatMap((column) => [column.name, column.dataType])]
      .filter(Boolean).join(' ').toLowerCase().includes(search));
    return { schema, tables };
  }).filter((entry) => entry.tables.length || (!search && entry.schema.tables.length === 0));
  els.databaseSchemaEmpty.textContent = search ? 'No matching schema objects' : 'No schema objects';
  els.databaseSchemaEmpty.classList.toggle('hidden', schemas.length > 0);
  els.databaseSchemaTree.classList.toggle('hidden', schemas.length === 0 || schemaState.erOpen);
  els.databaseSchemaTree.innerHTML = schemas.map(({ schema, tables }) => {
    const schemaExpanded = search || schemaState.expandedSchemas.has(schema.name);
    return `<div class="database-schema-group" role="treeitem" aria-expanded="${schemaExpanded}">
      <button class="database-schema-node schema" type="button" data-database-schema-toggle="${escapeHtml(schema.name)}">
        <svg class="database-schema-chevron${schemaExpanded ? ' expanded' : ''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-chevron-right"></use></svg>
        <svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-database"></use></svg>
        <span>${escapeHtml(schema.name)}</span><small>${tables.length}</small>
      </button>
      <div class="database-schema-children${schemaExpanded ? '' : ' hidden'}" role="group">${tables.map((table) => {
        const tableKey = databaseSchemaTableKey(schema.name, table.name);
        const tableExpanded = search || schemaState.expandedTables.has(tableKey);
        const columns = table.columns.filter((column) => !search || schema.name.toLowerCase().includes(search) || [table.name, table.type, column.name, column.dataType].filter(Boolean).join(' ').toLowerCase().includes(search));
        return `<div class="database-schema-table" role="treeitem" aria-expanded="${tableExpanded}">
          <div class="database-schema-table-row">
            <button class="database-schema-toggle" type="button" data-database-table-toggle="${escapeHtml(tableKey)}" aria-label="${tableExpanded ? 'Collapse' : 'Expand'} ${escapeHtml(table.name)}">
              <svg class="database-schema-chevron${tableExpanded ? ' expanded' : ''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-chevron-right"></use></svg>
            </button>
            <button class="database-schema-node table" type="button" data-database-table-schema="${escapeHtml(schema.name)}" data-database-table-name="${escapeHtml(table.name)}" title="Insert ${escapeHtml(table.name)}">
              <svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#${table.type === 'view' ? 'icon-eye' : 'icon-file'}"></use></svg>
              <span>${escapeHtml(table.name)}</span><small>${escapeHtml(table.type)}</small>
            </button>
            <button class="database-schema-browse" type="button" data-database-table-browse-schema="${escapeHtml(schema.name)}" data-database-table-browse-name="${escapeHtml(table.name)}" aria-label="Browse ${escapeHtml(table.name)}" title="Browse rows">
              <svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-eye"></use></svg>
            </button>
          </div>
          <div class="database-schema-columns${tableExpanded ? '' : ' hidden'}" role="group">${columns.map((column) => `<button class="database-schema-column" type="button" role="treeitem" data-database-column-name="${escapeHtml(column.name)}" title="Insert ${escapeHtml(column.name)}">
            ${column.primaryKey ? '<svg class="button-icon primary-key" viewBox="0 0 24 24" aria-label="Primary key"><use href="#icon-key"></use></svg>' : '<span class="database-schema-column-spacer"></span>'}
            <span>${escapeHtml(column.name)}</span><small>${escapeHtml(column.dataType || 'unknown')}${column.nullable ? '' : ' - required'}</small>
          </button>`).join('')}</div>
        </div>`;
      }).join('')}</div>
    </div>`;
  }).join('');
}

async function loadDatabaseSchema({ force = false } = {}) {
  const profile = selectedDatabaseQueryProfile();
  const schemaState = state.databaseManager.schema;
  if (!profile || schemaState.loading) return;
  if (!force && schemaState.profileId === profile.id && schemaState.snapshot) return;
  const requestId = `dbs_${window.crypto.randomUUID()}`;
  schemaState.loading = true;
  schemaState.requestId = requestId;
  schemaState.profileId = profile.id;
  schemaState.error = '';
  renderDatabaseSchema();
  try {
    const result = await window.deployerx.loadDatabaseSchema({ requestId, profileId: profile.id });
    if (schemaState.requestId !== requestId) return;
    schemaState.snapshot = result.snapshot;
    schemaState.expandedSchemas = new Set(result.snapshot.schemas.slice(0, 1).map((schema) => schema.name));
    schemaState.error = '';
  } catch (error) {
    if (schemaState.requestId !== requestId) return;
    if (error.code !== 'DATABASE_MANAGER_DRIVER_REQUEST_CANCELLED') schemaState.error = error.message || 'Could not load the database schema.';
  } finally {
    if (schemaState.requestId === requestId) {
      schemaState.loading = false;
      schemaState.requestId = '';
      renderDatabaseSchema();
    }
  }
}

function syncDatabaseSchemaProfile(profile) {
  const schemaState = state.databaseManager.schema;
  const profileId = profile?.id || '';
  if (schemaState.profileId === profileId) {
    renderDatabaseSchema();
    if (profileId && schemaState.capabilitiesProfileId !== profileId && !schemaState.capabilitiesLoading) loadDatabaseSchemaCapabilities(profile).catch(() => {});
    if (profileId && schemaState.principalCapabilitiesProfileId !== profileId && !schemaState.principalCapabilitiesLoading) loadDatabasePrincipalCapabilities(profile).catch(() => {});
    if (profileId && state.databaseManager.activeTab === 'query' && !schemaState.loading && !schemaState.snapshot && !schemaState.error) {
      loadDatabaseSchema().catch(() => {});
    }
    return;
  }
  if (schemaState.requestId) window.deployerx.cancelDatabaseSchema(schemaState.requestId).catch(() => {});
  resetDatabaseSchema(profileId);
  if (profileId) {
    loadDatabaseSchemaCapabilities(profile).catch(() => {});
    loadDatabasePrincipalCapabilities(profile).catch(() => {});
  }
  if (profileId && state.databaseManager.activeTab === 'query') loadDatabaseSchema().catch(() => {});
}

async function cancelDatabaseSchema() {
  const requestId = state.databaseManager.schema.requestId;
  if (!requestId) return;
  await window.deployerx.cancelDatabaseSchema(requestId);
}

const DATABASE_SCHEMA_ACTION_LABELS = Object.freeze({
  'create-schema': 'Create schema', 'drop-schema': 'Drop schema', 'create-table': 'Create table',
  'rename-table': 'Rename table', 'drop-table': 'Drop table', 'add-column': 'Add column',
  'rename-column': 'Rename column', 'drop-column': 'Drop column', 'set-column-nullable': 'Change column nullability',
  'create-index': 'Create index', 'drop-index': 'Drop index', 'add-foreign-key': 'Add foreign key',
  'drop-foreign-key': 'Drop foreign key', 'create-view': 'Create view', 'replace-view': 'Replace view',
  'drop-view': 'Drop view', 'create-materialized-view': 'Create materialized view',
  'drop-materialized-view': 'Drop materialized view', 'refresh-materialized-view': 'Refresh materialized view',
  'create-routine': 'Create routine', 'drop-routine': 'Drop routine', 'create-trigger': 'Create trigger', 'drop-trigger': 'Drop trigger'
});

async function loadDatabaseSchemaCapabilities(profile) {
  const schemaState = state.databaseManager.schema;
  const profileId = profile?.id || '';
  if (!profileId || typeof window.deployerx.getDatabaseSchemaCapabilities !== 'function') {
    schemaState.capabilities = null;
    schemaState.capabilitiesProfileId = profileId;
    renderDatabaseSchema();
    return;
  }
  schemaState.capabilitiesLoading = true;
  schemaState.capabilitiesProfileId = profileId;
  try {
    const capabilities = await window.deployerx.getDatabaseSchemaCapabilities(profileId);
    if (schemaState.profileId === profileId) schemaState.capabilities = capabilities;
  } catch {
    if (schemaState.profileId === profileId) schemaState.capabilities = null;
  } finally {
    if (schemaState.profileId === profileId) schemaState.capabilitiesLoading = false;
    renderDatabaseSchema();
  }
}

async function loadDatabasePrincipalCapabilities(profile) {
  const schemaState = state.databaseManager.schema;
  const profileId = profile?.id || '';
  if (!profileId || typeof window.deployerx.getDatabasePrincipalCapabilities !== 'function') {
    schemaState.principalCapabilities = null;
    schemaState.principalCapabilitiesProfileId = profileId;
    renderDatabaseSchema();
    return;
  }
  schemaState.principalCapabilitiesLoading = true;
  schemaState.principalCapabilitiesProfileId = profileId;
  try {
    const capabilities = await window.deployerx.getDatabasePrincipalCapabilities(profileId);
    if (schemaState.profileId === profileId) schemaState.principalCapabilities = capabilities;
  } catch {
    if (schemaState.profileId === profileId) schemaState.principalCapabilities = null;
  } finally {
    if (schemaState.profileId === profileId) schemaState.principalCapabilitiesLoading = false;
    renderDatabaseSchema();
  }
}

function addDatabaseSchemaColumn(input = {}) {
  if (els.databaseSchemaColumns.children.length >= 100) return;
  const row = document.createElement('div');
  row.className = 'database-schema-column-editor';
  row.innerHTML = `
    <label class="field"><span>Name</span><input data-database-schema-column-name type="text" maxlength="512" autocomplete="off" value="${escapeHtml(input.name || '')}" required></label>
    <label class="field"><span>Data type</span><input data-database-schema-column-type type="text" maxlength="80" autocomplete="off" value="${escapeHtml(input.dataType || '')}" placeholder="VARCHAR(255)" required></label>
    <label class="database-schema-column-option"><input data-database-schema-column-nullable type="checkbox" ${input.nullable === false ? '' : 'checked'}> Nullable</label>
    <label class="database-schema-column-option"><input data-database-schema-column-primary type="checkbox" ${input.primaryKey ? 'checked' : ''}> Primary key</label>
    <label class="database-schema-column-option"><input data-database-schema-column-unique type="checkbox" ${input.unique ? 'checked' : ''}> Unique</label>
    <button class="button outline danger compact icon-only" type="button" data-database-schema-column-remove aria-label="Remove column" title="Remove column"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-trash"></use></svg></button>`;
  els.databaseSchemaColumns.appendChild(row);
}

function syncDatabaseSchemaActionFields() {
  const action = els.databaseSchemaAction.value;
  const tableAction = ['create-table', 'rename-table', 'drop-table', 'add-column', 'rename-column', 'drop-column', 'set-column-nullable', 'create-index', 'drop-index', 'add-foreign-key', 'drop-foreign-key', 'create-trigger', 'drop-trigger'].includes(action);
  const columnName = ['add-column', 'rename-column', 'drop-column', 'set-column-nullable'].includes(action);
  const columnType = ['add-column', 'set-column-nullable'].includes(action);
  const indexAction = ['create-index', 'drop-index'].includes(action);
  const foreignKeyAction = ['add-foreign-key', 'drop-foreign-key'].includes(action);
  const viewAction = ['create-view', 'replace-view', 'drop-view', 'create-materialized-view', 'drop-materialized-view', 'refresh-materialized-view'].includes(action);
  const routineAction = ['create-routine', 'drop-routine'].includes(action);
  const triggerAction = ['create-trigger', 'drop-trigger'].includes(action);
  const objectAction = indexAction || foreignKeyAction || viewAction || routineAction || triggerAction;
  const foreignKeyCreate = action === 'add-foreign-key';
  els.databaseSchemaActionTableField.classList.toggle('hidden', !tableAction);
  els.databaseSchemaActionNewNameField.classList.toggle('hidden', !['rename-table', 'rename-column'].includes(action));
  els.databaseSchemaActionColumnNameField.classList.toggle('hidden', !columnName);
  els.databaseSchemaActionColumnTypeField.classList.toggle('hidden', !columnType);
  els.databaseSchemaActionNullableField.classList.toggle('hidden', !columnType);
  els.databaseSchemaActionCascadeField.classList.toggle('hidden', action !== 'drop-schema');
  els.databaseSchemaActionObjectNameField.classList.toggle('hidden', !objectAction);
  els.databaseSchemaActionObjectNameLabel.textContent = indexAction ? 'Index name' : foreignKeyAction ? 'Constraint name' : routineAction ? 'Routine name' : triggerAction ? 'Trigger name' : 'View name';
  els.databaseSchemaActionIndexColumnsField.classList.toggle('hidden', !['create-index', 'add-foreign-key'].includes(action));
  els.databaseSchemaActionIndexColumnsLabel.textContent = foreignKeyCreate ? 'Foreign-key columns' : 'Indexed columns';
  els.databaseSchemaActionUniqueField.classList.toggle('hidden', action !== 'create-index');
  els.databaseSchemaActionReferencedSchemaField.classList.toggle('hidden', !foreignKeyCreate);
  els.databaseSchemaActionReferencedTableField.classList.toggle('hidden', !foreignKeyCreate);
  els.databaseSchemaActionReferencedColumnsField.classList.toggle('hidden', !foreignKeyCreate);
  els.databaseSchemaActionOnDeleteField.classList.toggle('hidden', !foreignKeyCreate);
  els.databaseSchemaActionOnUpdateField.classList.toggle('hidden', !foreignKeyCreate);
  els.databaseSchemaActionViewQueryField.classList.toggle('hidden', !['create-view', 'replace-view', 'create-materialized-view'].includes(action));
  els.databaseSchemaActionRoutineKindField.classList.toggle('hidden', !routineAction);
  els.databaseSchemaActionDefinitionField.classList.toggle('hidden', !['create-routine', 'create-trigger'].includes(action));
  els.databaseSchemaColumnsSection.classList.toggle('hidden', action !== 'create-table');
  els.databaseSchemaActionSubmitButton.classList.toggle('danger', action.startsWith('drop-'));
  els.databaseSchemaActionTitle.textContent = DATABASE_SCHEMA_ACTION_LABELS[action] || 'Manage schema';
  if (action === 'create-table' && !els.databaseSchemaColumns.children.length) addDatabaseSchemaColumn({ name: 'id', dataType: 'BIGINT', nullable: false, primaryKey: true });
}

function openDatabaseSchemaAction() {
  const profile = selectedDatabaseQueryProfile();
  const actions = state.databaseManager.schema.capabilities?.actions || [];
  if (!profile || !actions.length || state.databaseManager.schema.actionRunning) return;
  els.databaseSchemaAction.innerHTML = actions.map((action) => `<option value="${escapeHtml(action)}">${escapeHtml(DATABASE_SCHEMA_ACTION_LABELS[action] || action)}</option>`).join('');
  els.databaseSchemaAction.value = actions.includes('create-table') ? 'create-table' : actions[0];
  els.databaseSchemaActionProfile.textContent = `${profile.name} - ${databaseDriverUi(profile.driverId).name}`;
  els.databaseSchemaActionSchema.value = profile.defaultSchema || state.databaseManager.schema.snapshot?.schemas?.[0]?.name || (profile.driverId === 'sqlite' ? 'main' : 'public');
  els.databaseSchemaActionTable.value = '';
  els.databaseSchemaActionNewName.value = '';
  els.databaseSchemaActionColumnName.value = '';
  els.databaseSchemaActionColumnType.value = '';
  els.databaseSchemaActionNullable.checked = true;
  els.databaseSchemaActionCascade.checked = false;
  els.databaseSchemaActionObjectName.value = '';
  els.databaseSchemaActionIndexColumns.value = '';
  els.databaseSchemaActionUnique.checked = false;
  els.databaseSchemaActionReferencedSchema.value = els.databaseSchemaActionSchema.value;
  els.databaseSchemaActionReferencedTable.value = '';
  els.databaseSchemaActionReferencedColumns.value = '';
  els.databaseSchemaActionOnDelete.value = 'no-action';
  els.databaseSchemaActionOnUpdate.value = 'no-action';
  els.databaseSchemaActionViewQuery.value = '';
  els.databaseSchemaActionRoutineKind.value = 'function';
  els.databaseSchemaActionDefinition.value = '';
  els.databaseSchemaColumns.innerHTML = '';
  els.databaseSchemaActionError.classList.add('hidden');
  syncDatabaseSchemaActionFields();
  setModalVisible(true, els.databaseSchemaActionModal);
  requestAnimationFrame(() => els.databaseSchemaAction.focus());
}

function closeDatabaseSchemaAction() {
  if (state.databaseManager.schema.actionRunning) return;
  setModalVisible(false, els.databaseSchemaActionModal);
}

function collectDatabaseSchemaAction() {
  const action = els.databaseSchemaAction.value;
  const payload = { action, schema: els.databaseSchemaActionSchema.value.trim() };
  if (['create-table', 'rename-table', 'drop-table', 'add-column', 'rename-column', 'drop-column', 'set-column-nullable', 'create-index', 'drop-index', 'add-foreign-key', 'drop-foreign-key'].includes(action)) payload.table = els.databaseSchemaActionTable.value.trim();
  if (['rename-table', 'rename-column'].includes(action)) payload.newName = els.databaseSchemaActionNewName.value.trim();
  if (['add-column', 'rename-column', 'drop-column', 'set-column-nullable'].includes(action)) payload.columnName = els.databaseSchemaActionColumnName.value.trim();
  if (['add-column', 'set-column-nullable'].includes(action)) payload.column = { name: payload.columnName, dataType: els.databaseSchemaActionColumnType.value.trim(), nullable: els.databaseSchemaActionNullable.checked };
  if (action === 'create-table') payload.columns = [...els.databaseSchemaColumns.querySelectorAll('.database-schema-column-editor')].map((row) => ({
    name: row.querySelector('[data-database-schema-column-name]').value.trim(), dataType: row.querySelector('[data-database-schema-column-type]').value.trim(),
    nullable: row.querySelector('[data-database-schema-column-nullable]').checked, primaryKey: row.querySelector('[data-database-schema-column-primary]').checked,
    unique: row.querySelector('[data-database-schema-column-unique]').checked
  }));
  if (action === 'drop-schema') payload.cascade = els.databaseSchemaActionCascade.checked;
  if (['create-index', 'drop-index'].includes(action)) payload.indexName = els.databaseSchemaActionObjectName.value.trim();
  if (action === 'create-index') {
    payload.indexColumns = databaseSchemaIdentifierList(els.databaseSchemaActionIndexColumns.value);
    payload.unique = els.databaseSchemaActionUnique.checked;
  }
  if (['add-foreign-key', 'drop-foreign-key'].includes(action)) payload.constraintName = els.databaseSchemaActionObjectName.value.trim();
  if (action === 'add-foreign-key') {
    payload.foreignKeyColumns = databaseSchemaIdentifierList(els.databaseSchemaActionIndexColumns.value);
    payload.referencedSchema = els.databaseSchemaActionReferencedSchema.value.trim();
    payload.referencedTable = els.databaseSchemaActionReferencedTable.value.trim();
    payload.referencedColumns = databaseSchemaIdentifierList(els.databaseSchemaActionReferencedColumns.value);
    payload.onDelete = els.databaseSchemaActionOnDelete.value;
    payload.onUpdate = els.databaseSchemaActionOnUpdate.value;
  }
  if (['create-view', 'replace-view', 'drop-view', 'create-materialized-view', 'drop-materialized-view', 'refresh-materialized-view', 'create-routine', 'drop-routine', 'create-trigger', 'drop-trigger'].includes(action)) payload.objectName = els.databaseSchemaActionObjectName.value.trim();
  if (['create-view', 'replace-view', 'create-materialized-view'].includes(action)) payload.query = els.databaseSchemaActionViewQuery.value.trim();
  if (['create-routine', 'drop-routine'].includes(action)) payload.routineKind = els.databaseSchemaActionRoutineKind.value;
  if (['create-routine', 'create-trigger'].includes(action)) payload.definition = els.databaseSchemaActionDefinition.value.trim();
  return payload;
}

function databaseSchemaIdentifierList(value) {
  return String(value || '').split(',').map((item) => item.trim()).filter(Boolean);
}

function databaseSchemaActionSummary(payload) {
  const target = payload.objectName || payload.indexName || payload.constraintName || payload.table
    ? `${payload.schema}.${payload.objectName || payload.indexName || payload.constraintName || payload.table}`
    : payload.schema;
  return `${DATABASE_SCHEMA_ACTION_LABELS[payload.action] || 'Schema change'}: ${target}`;
}

async function invokeDatabaseSchemaAction(payload, profile) {
  try {
    return await window.deployerx.executeDatabaseSchemaAction(payload);
  } catch (error) {
    if (!['DATABASE_MANAGER_QUERY_CONFIRMATION_REQUIRED', 'DATABASE_MANAGER_QUERY_TYPED_CONFIRMATION_REQUIRED'].includes(error.code)) throw error;
    const approval = await requestDatabaseQueryApproval(error, { query: databaseSchemaActionSummary(payload) }, profile, { title: 'Confirm schema change', runLabel: 'Apply change' });
    if (!approval) return null;
    return window.deployerx.executeDatabaseSchemaAction({ ...payload, approval });
  }
}

async function saveDatabaseSchemaAction(event) {
  event.preventDefault();
  const profile = selectedDatabaseQueryProfile();
  if (!profile || state.databaseManager.schema.actionRunning) return;
  const payload = { requestId: `dba_${window.crypto.randomUUID()}`, profileId: profile.id, ...collectDatabaseSchemaAction() };
  state.databaseManager.schema.actionRunning = true;
  els.databaseSchemaActionSubmitButton.disabled = true;
  els.databaseSchemaActionError.classList.add('hidden');
  renderDatabaseSchema();
  try {
    const result = await invokeDatabaseSchemaAction(payload, profile);
    if (!result) return;
    setModalVisible(false, els.databaseSchemaActionModal);
    await loadDatabaseSchema({ force: true });
    showToast('Database schema updated.');
  } catch (error) {
    els.databaseSchemaActionError.textContent = error.message || 'Could not update the database schema.';
    els.databaseSchemaActionError.classList.remove('hidden');
  } finally {
    state.databaseManager.schema.actionRunning = false;
    els.databaseSchemaActionSubmitButton.disabled = false;
    renderDatabaseSchema();
  }
}

const DATABASE_PRINCIPAL_ACTION_LABELS = Object.freeze({
  'create-principal': 'Create user or role', 'alter-principal': 'Change user or role', 'rename-principal': 'Rename user or role',
  'drop-principal': 'Drop user or role', 'lock-principal': 'Lock user', 'unlock-principal': 'Unlock user',
  grant: 'Grant privileges', revoke: 'Revoke privileges', 'grant-role': 'Grant role membership', 'revoke-role': 'Revoke role membership'
});

function syncDatabasePrincipalPrivileges() {
  const capabilities = state.databaseManager.schema.principalCapabilities;
  const privileges = capabilities?.privileges?.[els.databasePrincipalScope.value] || [];
  els.databasePrincipalPrivileges.innerHTML = privileges.map((privilege) => `<label><input type="checkbox" value="${escapeHtml(privilege)}"> ${escapeHtml(privilege)}</label>`).join('');
}

function syncDatabasePrincipalFields() {
  const profile = selectedDatabaseQueryProfile();
  const action = els.databasePrincipalAction.value;
  const driverId = profile?.driverId || '';
  const accountChange = ['create-principal', 'alter-principal'].includes(action);
  const privilegeChange = ['grant', 'revoke'].includes(action);
  const roleChange = ['grant-role', 'revoke-role'].includes(action);
  els.databasePrincipalNameLabel.textContent = driverId === 'postgresql' ? 'Role' : 'User';
  els.databasePrincipalExistingField.classList.toggle('hidden', action === 'create-principal');
  els.databasePrincipalHostField.classList.toggle('hidden', driverId !== 'mysql');
  els.databasePrincipalNewNameField.classList.toggle('hidden', action !== 'rename-principal');
  els.databasePrincipalPasswordField.classList.toggle('hidden', !accountChange);
  els.databasePrincipalValidUntilField.classList.toggle('hidden', driverId !== 'postgresql' || !accountChange);
  els.databasePrincipalRoleOptions.classList.toggle('hidden', driverId !== 'postgresql' || action !== 'create-principal');
  els.databasePrincipalClearPasswordField.classList.toggle('hidden', driverId !== 'postgresql' || action !== 'alter-principal');
  els.databasePrincipalIfExistsField.classList.toggle('hidden', action !== 'drop-principal');
  els.databasePrincipalRoleField.classList.toggle('hidden', !roleChange);
  els.databasePrincipalScopeField.classList.toggle('hidden', !privilegeChange);
  els.databasePrincipalPrivilegesField.classList.toggle('hidden', !privilegeChange);
  els.databasePrincipalGrantOptionField.classList.toggle('hidden', !privilegeChange && !roleChange);
  els.databasePrincipalGrantOptionLabel.textContent = roleChange ? 'Apply to the role admin option' : action === 'grant' ? 'Allow granting these privileges' : 'Revoke only the grant option';
  syncDatabasePrincipalScopeFields();
  els.databasePrincipalSubmitButton.classList.toggle('danger', action.startsWith('drop-') || action.startsWith('revoke'));
  els.databasePrincipalTitle.textContent = DATABASE_PRINCIPAL_ACTION_LABELS[action] || 'Manage users and privileges';
}

function syncDatabasePrincipalScopeFields() {
  const profile = selectedDatabaseQueryProfile();
  const action = els.databasePrincipalAction.value;
  const scope = els.databasePrincipalScope.value;
  const privilegeChange = ['grant', 'revoke'].includes(action);
  const databaseScope = privilegeChange && (profile?.driverId === 'mysql' ? ['database', 'table'].includes(scope) : scope === 'database');
  const schemaScope = privilegeChange && profile?.driverId === 'postgresql' && scope !== 'database';
  const objectScope = privilegeChange && (scope === 'table' || scope === 'sequence');
  els.databasePrincipalDatabaseField.classList.toggle('hidden', !databaseScope);
  els.databasePrincipalSchemaField.classList.toggle('hidden', !schemaScope);
  els.databasePrincipalObjectField.classList.toggle('hidden', !objectScope);
  if (privilegeChange) syncDatabasePrincipalPrivileges();
}

async function openDatabasePrincipalAdministration() {
  const profile = selectedDatabaseQueryProfile();
  const capabilities = state.databaseManager.schema.principalCapabilities;
  if (!profile || !capabilities?.actions?.length || state.databaseManager.schema.actionRunning) return;
  els.databasePrincipalAction.innerHTML = capabilities.actions.map((action) => `<option value="${escapeHtml(action)}">${escapeHtml(DATABASE_PRINCIPAL_ACTION_LABELS[action] || action)}</option>`).join('');
  els.databasePrincipalAction.value = capabilities.actions.includes('create-principal') ? 'create-principal' : capabilities.actions[0];
  els.databasePrincipalScope.innerHTML = Object.keys(capabilities.privileges || {}).map((scope) => `<option value="${escapeHtml(scope)}">${escapeHtml(scope.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join(' '))}</option>`).join('');
  els.databasePrincipalProfile.textContent = `${profile.name} - ${databaseDriverUi(profile.driverId).name}`;
  els.databasePrincipalName.value = '';
  els.databasePrincipalHost.value = '%';
  els.databasePrincipalNewName.value = '';
  els.databasePrincipalValidUntil.value = '';
  els.databasePrincipalLogin.checked = true;
  els.databasePrincipalInherit.checked = true;
  els.databasePrincipalCreateDatabase.checked = false;
  els.databasePrincipalCreateRole.checked = false;
  els.databasePrincipalReplication.checked = false;
  els.databasePrincipalBypassRls.checked = false;
  els.databasePrincipalSuperuser.checked = false;
  els.databasePrincipalClearPassword.checked = false;
  els.databasePrincipalIfExists.checked = true;
  els.databasePrincipalRole.value = '';
  els.databasePrincipalDatabase.value = profile.database || '';
  els.databasePrincipalSchema.value = profile.defaultSchema || 'public';
  els.databasePrincipalObject.value = '';
  els.databasePrincipalGrantOption.checked = false;
  els.databasePrincipalError.classList.add('hidden');
  els.databasePrincipalGrantInventory.replaceChildren();
  els.databasePrincipalGrantInventoryStatus.textContent = 'Choose or enter an account to inspect its direct visible grants.';
  els.databasePrincipalPassword.innerHTML = '<option value="">No password change</option>';
  els.databasePrincipalExisting.innerHTML = '<option value="">Enter an account manually</option>';
  els.databasePrincipalInventoryStatus.textContent = 'Loading account inventory...';
  const [secretsResult, principalsResult] = await Promise.allSettled([
    typeof window.deployerx.listDatabaseCredentials === 'function' ? window.deployerx.listDatabaseCredentials() : [],
    typeof window.deployerx.listDatabasePrincipals === 'function' ? window.deployerx.listDatabasePrincipals(profile.id) : { principals: [] }
  ]);
  if (secretsResult.status === 'fulfilled') {
    const secrets = secretsResult.value;
    const passwordSecrets = (secrets || []).filter((secret) => secret.secretType === 'password');
    els.databasePrincipalPassword.insertAdjacentHTML('beforeend', passwordSecrets.map((secret) => `<option value="${escapeHtml(secret.id)}">${escapeHtml(secret.name)}</option>`).join(''));
  } else {
    els.databasePrincipalPassword.insertAdjacentHTML('beforeend', '<option value="" disabled>Saved passwords unavailable</option>');
  }
  if (principalsResult.status === 'fulfilled') {
    const principals = principalsResult.value?.principals || [];
    els.databasePrincipalExisting.insertAdjacentHTML('beforeend', principals.map((principal, index) => {
      const account = profile.driverId === 'mysql' ? `${principal.name}@${principal.host}` : principal.name;
      const stateLabel = profile.driverId === 'mysql'
        ? principal.locked ? ' - locked' : principal.credentialExpired ? ' - credential expired' : ''
        : principal.superuser ? ' - superuser' : principal.login ? ' - login' : ' - role';
      return `<option value="${index}" data-name="${escapeHtml(principal.name)}" data-host="${escapeHtml(principal.host || '')}">${escapeHtml(account + stateLabel)}</option>`;
    }).join(''));
    els.databasePrincipalInventoryStatus.textContent = principals.length
      ? `${principals.length} account${principals.length === 1 ? '' : 's'} available${principalsResult.value.truncated ? ' - first 500 shown' : ''}`
      : 'No accounts were returned by this connection.';
  } else {
    els.databasePrincipalInventoryStatus.textContent = 'Account inventory unavailable; enter an account manually.';
  }
  syncDatabasePrincipalFields();
  setModalVisible(true, els.databasePrincipalModal);
  requestAnimationFrame(() => els.databasePrincipalAction.focus());
}

function closeDatabasePrincipalAdministration() {
  if (state.databaseManager.schema.actionRunning) return;
  els.databasePrincipalPassword.value = '';
  setModalVisible(false, els.databasePrincipalModal);
}

async function inspectDatabasePrincipalGrants() {
  const profile = selectedDatabaseQueryProfile();
  const principal = els.databasePrincipalName.value.trim();
  if (!profile || !principal || typeof window.deployerx.inspectDatabasePrincipal !== 'function') {
    els.databasePrincipalGrantInventoryStatus.textContent = principal ? 'Privilege inspection is unavailable for this connection.' : 'Choose or enter an account to inspect its direct visible grants.';
    els.databasePrincipalGrantInventory.replaceChildren();
    return;
  }
  els.databasePrincipalInspectButton.disabled = true;
  els.databasePrincipalGrantInventoryStatus.textContent = 'Loading visible privileges...';
  els.databasePrincipalGrantInventory.replaceChildren();
  try {
    const inventory = await window.deployerx.inspectDatabasePrincipal({
      profileId: profile.id,
      principal,
      ...(profile.driverId === 'mysql' ? { host: els.databasePrincipalHost.value.trim() || '%' } : {})
    });
    const grants = inventory?.grants || [];
    els.databasePrincipalGrantInventory.innerHTML = grants.length
      ? grants.map((grant) => `<div class="database-principal-grant-row"><strong title="${escapeHtml(grant.privilege)}">${escapeHtml(grant.privilege)}</strong><span title="${escapeHtml(grant.object)}">${escapeHtml(grant.object)}</span><small>${escapeHtml(grant.scope)}${grant.grantable ? ' - grantable' : ''}</small></div>`).join('')
      : '<div class="database-schema-message">No direct visible grants were returned for this account.</div>';
    els.databasePrincipalGrantInventoryStatus.textContent = `${grants.length} visible grant${grants.length === 1 ? '' : 's'}${inventory?.truncated ? ' - first 1000 shown' : ''}`;
  } catch (error) {
    els.databasePrincipalGrantInventoryStatus.textContent = error.message || 'Could not inspect privileges for this account.';
  } finally {
    els.databasePrincipalInspectButton.disabled = false;
  }
}

function collectDatabasePrincipalAction() {
  const profile = selectedDatabaseQueryProfile();
  const action = els.databasePrincipalAction.value;
  const payload = { action, principal: els.databasePrincipalName.value.trim() };
  if (profile?.driverId === 'mysql') payload.host = els.databasePrincipalHost.value.trim() || '%';
  if (action === 'rename-principal') payload.newName = els.databasePrincipalNewName.value.trim();
  if (['create-principal', 'alter-principal'].includes(action)) {
    if (els.databasePrincipalPassword.value) payload.passwordSecretRefId = els.databasePrincipalPassword.value;
    if (profile?.driverId === 'postgresql' && els.databasePrincipalValidUntil.value) payload.validUntil = new Date(els.databasePrincipalValidUntil.value).toISOString();
    if (profile?.driverId === 'postgresql' && action === 'create-principal') payload.options = {
      login: els.databasePrincipalLogin.checked, inherit: els.databasePrincipalInherit.checked,
      createDatabase: els.databasePrincipalCreateDatabase.checked, createRole: els.databasePrincipalCreateRole.checked,
      replication: els.databasePrincipalReplication.checked, bypassRls: els.databasePrincipalBypassRls.checked,
      superuser: els.databasePrincipalSuperuser.checked
    };
    if (profile?.driverId === 'postgresql' && action === 'alter-principal') payload.clearPassword = els.databasePrincipalClearPassword.checked;
  }
  if (action === 'drop-principal') payload.ifExists = els.databasePrincipalIfExists.checked;
  if (['grant-role', 'revoke-role'].includes(action)) {
    payload.role = els.databasePrincipalRole.value.trim();
    payload.adminOption = els.databasePrincipalGrantOption.checked;
  }
  if (['grant', 'revoke'].includes(action)) {
    const type = els.databasePrincipalScope.value;
    payload.scope = { type };
    if (profile?.driverId === 'mysql' && ['database', 'table'].includes(type)) payload.scope.database = els.databasePrincipalDatabase.value.trim();
    if (profile?.driverId === 'postgresql' && type === 'database') payload.scope.database = els.databasePrincipalDatabase.value.trim();
    if (profile?.driverId === 'postgresql' && type !== 'database') payload.scope.schema = els.databasePrincipalSchema.value.trim();
    if (['table', 'sequence'].includes(type)) payload.scope.objectName = els.databasePrincipalObject.value.trim();
    payload.privileges = [...els.databasePrincipalPrivileges.querySelectorAll('input:checked')].map((input) => input.value);
    payload.grantOption = els.databasePrincipalGrantOption.checked;
  }
  return payload;
}

async function invokeDatabasePrincipalAction(payload, profile) {
  try {
    return await window.deployerx.executeDatabasePrincipalAction(payload);
  } catch (error) {
    if (!['DATABASE_MANAGER_QUERY_CONFIRMATION_REQUIRED', 'DATABASE_MANAGER_QUERY_TYPED_CONFIRMATION_REQUIRED'].includes(error.code)) throw error;
    const summary = `${DATABASE_PRINCIPAL_ACTION_LABELS[payload.action] || 'Account change'}: ${payload.principal}`;
    const approval = await requestDatabaseQueryApproval(error, { query: summary }, profile, { title: 'Confirm user or privilege change', runLabel: 'Apply change' });
    if (!approval) return null;
    return window.deployerx.executeDatabasePrincipalAction({ ...payload, approval });
  }
}

async function saveDatabasePrincipalAction(event) {
  event.preventDefault();
  const profile = selectedDatabaseQueryProfile();
  if (!profile || state.databaseManager.schema.actionRunning) return;
  let action;
  try {
    action = collectDatabasePrincipalAction();
  } catch {
    els.databasePrincipalError.textContent = 'Check the account and expiry values.';
    els.databasePrincipalError.classList.remove('hidden');
    return;
  }
  const payload = { requestId: `dbp_${window.crypto.randomUUID()}`, profileId: profile.id, ...action };
  state.databaseManager.schema.actionRunning = true;
  els.databasePrincipalSubmitButton.disabled = true;
  els.databasePrincipalError.classList.add('hidden');
  renderDatabaseSchema();
  try {
    const result = await invokeDatabasePrincipalAction(payload, profile);
    if (!result) return;
    els.databasePrincipalPassword.value = '';
    setModalVisible(false, els.databasePrincipalModal);
    showToast('Database users and privileges updated.');
  } catch (error) {
    els.databasePrincipalError.textContent = error.message || 'Could not update database users or privileges.';
    els.databasePrincipalError.classList.remove('hidden');
  } finally {
    els.databasePrincipalPassword.value = '';
    state.databaseManager.schema.actionRunning = false;
    els.databasePrincipalSubmitButton.disabled = false;
    renderDatabaseSchema();
  }
}

function setDatabaseQueryLibraryView(view) {
  const active = ['schema', 'saved', 'history'].includes(view) ? view : 'schema';
  const library = state.databaseManager.queryLibrary;
  if (view !== 'schema') {
    els.databaseSchemaManageButton.classList.add('hidden');
    els.databasePrincipalManageButton.classList.add('hidden');
  }
  library.activeView = active;
  const entries = [
    ['schema', els.databaseSchemaLibraryTab, els.databaseSchemaLibraryPanel],
    ['saved', els.databaseSavedLibraryTab, els.databaseSavedLibraryPanel],
    ['history', els.databaseHistoryLibraryTab, els.databaseHistoryLibraryPanel]
  ];
  for (const [name, tab, panel] of entries) {
    const selected = name === active;
    tab.classList.toggle('active', selected);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    panel.classList.toggle('hidden', !selected);
  }
  els.databaseHistoryClearButton.classList.toggle('hidden', active !== 'history');
  els.databaseSchemaRefreshButton.setAttribute('aria-label', active === 'schema' ? 'Refresh database schema' : active === 'saved' ? 'Refresh saved queries' : 'Refresh query history');
  els.databaseSchemaRefreshButton.title = active === 'schema' ? 'Refresh schema' : active === 'saved' ? 'Refresh saved queries' : 'Refresh history';
  if (active === 'schema') {
    renderDatabaseSchema();
    if (!state.databaseManager.schema.snapshot && !state.databaseManager.schema.loading && !state.databaseManager.schema.error) loadDatabaseSchema().catch(() => {});
  } else if (active === 'saved') {
    renderDatabaseSavedQueries();
    if (!library.savedLoaded && !library.savedLoading) loadDatabaseSavedQueries().catch(() => {});
  } else {
    renderDatabaseQueryHistory();
    if (!library.historyLoaded && !library.historyLoading) loadDatabaseQueryHistory().catch(() => {});
  }
}

function syncDatabaseQueryLibraryProfile(profile) {
  const library = state.databaseManager.queryLibrary;
  const profileId = profile?.id || '';
  if (library.profileId === profileId) {
    if (library.activeView === 'saved') renderDatabaseSavedQueries();
    else if (library.activeView === 'history') renderDatabaseQueryHistory();
    return;
  }
  library.profileId = profileId;
  library.savedQueries = [];
  library.history = [];
  library.savedLoaded = false;
  library.historyLoaded = false;
  library.savedError = '';
  library.historyError = '';
  library.activeSavedQueryId = '';
  els.databaseSavedQuerySearch.value = '';
  if (library.activeView === 'saved') loadDatabaseSavedQueries().catch(() => {});
  else if (library.activeView === 'history') loadDatabaseQueryHistory().catch(() => {});
}

function renderDatabaseSavedQueries() {
  const library = state.databaseManager.queryLibrary;
  const search = String(els.databaseSavedQuerySearch.value || '').trim().toLowerCase();
  const filtered = library.savedQueries.filter((savedQuery) => !search || [savedQuery.name, savedQuery.description, savedQuery.query, ...(savedQuery.tags || [])]
    .filter(Boolean).join(' ').toLowerCase().includes(search));
  els.databaseSchemaStatus.textContent = library.savedLoading ? 'Loading saved queries' : `${library.savedQueries.length} saved quer${library.savedQueries.length === 1 ? 'y' : 'ies'}`;
  els.databaseSchemaRefreshButton.disabled = library.savedLoading || !library.profileId;
  els.databaseSavedQueryError.textContent = library.savedError;
  els.databaseSavedQueryError.classList.toggle('hidden', !library.savedError);
  els.databaseSavedQueryEmpty.textContent = search ? 'No matching saved queries' : 'No saved queries';
  els.databaseSavedQueryEmpty.classList.toggle('hidden', library.savedLoading || Boolean(library.savedError) || filtered.length > 0);
  els.databaseSavedQueryList.classList.toggle('hidden', library.savedLoading || Boolean(library.savedError) || filtered.length === 0);
  els.databaseSavedQueryList.innerHTML = filtered.map((savedQuery) => `<div class="database-library-item${savedQuery.id === library.activeSavedQueryId ? ' active' : ''}">
    <button class="database-library-open" type="button" data-database-saved-query-open="${escapeHtml(savedQuery.id)}" title="Open ${escapeHtml(savedQuery.name)}">
      <strong>${escapeHtml(savedQuery.name)}</strong>
      <span>${escapeHtml(savedQuery.description || savedQuery.query.replace(/\s+/g, ' ').slice(0, 100))}</span>
      <small>${escapeHtml((savedQuery.tags || []).join(' - ') || formatDateTime(savedQuery.updatedAt))}</small>
    </button>
    <div class="database-library-item-actions">
      <button class="button outline compact icon-only" type="button" data-database-saved-query-edit="${escapeHtml(savedQuery.id)}" aria-label="Edit ${escapeHtml(savedQuery.name)}" title="Edit saved query"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-edit"></use></svg></button>
      <button class="button outline danger compact icon-only" type="button" data-database-saved-query-delete="${escapeHtml(savedQuery.id)}" aria-label="Delete ${escapeHtml(savedQuery.name)}" title="Delete saved query"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-trash"></use></svg></button>
    </div>
  </div>`).join('');
}

async function loadDatabaseSavedQueries() {
  const library = state.databaseManager.queryLibrary;
  if (!library.profileId || library.savedLoading) {
    renderDatabaseSavedQueries();
    return;
  }
  library.savedLoading = true;
  library.savedError = '';
  renderDatabaseSavedQueries();
  try {
    library.savedQueries = await window.deployerx.listDatabaseSavedQueries({ profileId: library.profileId, limit: 500 });
    library.savedLoaded = true;
  } catch (error) {
    library.savedError = error.message || 'Could not load saved queries.';
  } finally {
    library.savedLoading = false;
    renderDatabaseSavedQueries();
  }
}

function renderDatabaseQueryHistory() {
  const library = state.databaseManager.queryLibrary;
  els.databaseSchemaStatus.textContent = library.historyLoading ? 'Loading query history' : `${library.history.length} histor${library.history.length === 1 ? 'y item' : 'y items'}`;
  els.databaseSchemaRefreshButton.disabled = library.historyLoading || !library.profileId;
  els.databaseHistoryClearButton.disabled = library.historyLoading || library.history.length === 0;
  els.databaseQueryHistoryError.textContent = library.historyError;
  els.databaseQueryHistoryError.classList.toggle('hidden', !library.historyError);
  els.databaseQueryHistoryEmpty.classList.toggle('hidden', library.historyLoading || Boolean(library.historyError) || library.history.length > 0);
  els.databaseQueryHistoryList.classList.toggle('hidden', library.historyLoading || Boolean(library.historyError) || library.history.length === 0);
  els.databaseQueryHistoryList.innerHTML = library.history.map((entry) => `<div class="database-library-item history ${escapeHtml(entry.status)}">
    <button class="database-library-open" type="button" data-database-history-open="${escapeHtml(entry.id)}" title="Open query from history">
      <strong>${escapeHtml(entry.query.replace(/\s+/g, ' ').slice(0, 120))}</strong>
      <span><span class="database-history-status ${escapeHtml(entry.status)}">${escapeHtml(entry.status)}</span>${entry.classification ? ` ${escapeHtml(entry.classification)}` : ''} - ${Math.round(Number(entry.executionTimeMs) || 0)} ms</span>
      <small>${escapeHtml(formatDateTime(entry.createdAt))}${entry.safeMessage ? ` - ${escapeHtml(entry.safeMessage)}` : ''}</small>
    </button>
  </div>`).join('');
}

async function loadDatabaseQueryHistory() {
  const library = state.databaseManager.queryLibrary;
  if (!library.profileId || library.historyLoading) {
    renderDatabaseQueryHistory();
    return;
  }
  library.historyLoading = true;
  library.historyError = '';
  renderDatabaseQueryHistory();
  try {
    library.history = await window.deployerx.listDatabaseQueryHistory({ profileId: library.profileId, limit: 100 });
    library.historyLoaded = true;
  } catch (error) {
    library.historyError = error.message || 'Could not load query history.';
  } finally {
    library.historyLoading = false;
    renderDatabaseQueryHistory();
  }
}

function openDatabaseQueryText(query, savedQueryId = '') {
  const sql = String(query || '');
  const savedQuery = state.databaseManager.queryLibrary.savedQueries.find((item) => item.id === savedQueryId) || null;
  const current = activeDatabaseQueryTab();
  const shouldOpenNewTab = Boolean(current?.query.trim() || current?.execution || current?.dirty);
  if (shouldOpenNewTab) {
    const opened = addDatabaseQueryTab({
      title: savedQuery?.name || 'History query',
      query: sql,
      savedQueryId,
      dirty: !savedQueryId
    });
    if (!opened) return;
  } else if (current) {
    window.DatabaseQueryTabs.updateTab(ensureDatabaseQueryTabs(), current.id, {
      title: savedQuery?.name || current.title,
      query: sql,
      savedQueryId,
      selectionStart: 0,
      selectionEnd: 0,
      dirty: !savedQueryId,
      page: 1,
      lastRequest: null,
      execution: null
    });
    applyActiveDatabaseQueryTab();
    scheduleDatabaseQueryTabsPersistence();
  }
  focusDatabaseQueryEditor();
  if (state.databaseManager.queryLibrary.activeView === 'saved') renderDatabaseSavedQueries();
}

function openDatabaseSavedQueryModal(savedQuery = null, query = null) {
  const profile = selectedDatabaseQueryProfile();
  const sql = String(query ?? savedQuery?.query ?? databaseQueryEditorValue()).trim();
  if (!profile || !sql) return;
  const library = state.databaseManager.queryLibrary;
  library.editingSavedQueryId = savedQuery?.id || '';
  library.modalQuery = sql;
  els.databaseSavedQueryModalTitle.textContent = savedQuery ? 'Update saved query' : 'Save query';
  els.databaseSavedQueryModalProfile.textContent = profile.name;
  els.databaseSavedQueryName.value = savedQuery?.name || '';
  els.databaseSavedQueryDescription.value = savedQuery?.description || '';
  els.databaseSavedQueryTags.value = (savedQuery?.tags || []).join(', ');
  els.databaseSavedQueryFormError.classList.add('hidden');
  setModalVisible(true, els.databaseSavedQueryModal);
  requestAnimationFrame(() => els.databaseSavedQueryName.focus());
}

function closeDatabaseSavedQueryModal() {
  setModalVisible(false, els.databaseSavedQueryModal);
  state.databaseManager.queryLibrary.editingSavedQueryId = '';
  state.databaseManager.queryLibrary.modalQuery = '';
}

async function saveDatabaseSavedQuery(event) {
  event.preventDefault();
  const profile = selectedDatabaseQueryProfile();
  const library = state.databaseManager.queryLibrary;
  if (!profile || !library.modalQuery) return;
  const editing = library.savedQueries.find((savedQuery) => savedQuery.id === library.editingSavedQueryId) || null;
  const savedQuery = {
    profileId: profile.id,
    name: els.databaseSavedQueryName.value,
    description: els.databaseSavedQueryDescription.value,
    query: library.modalQuery,
    tags: els.databaseSavedQueryTags.value.split(',').map((tag) => tag.trim()).filter(Boolean)
  };
  setButtonLoading(els.databaseSavedQuerySubmitButton, true);
  try {
    const result = editing
      ? await window.deployerx.updateDatabaseSavedQuery(editing.id, editing.revision, savedQuery)
      : await window.deployerx.createDatabaseSavedQuery(savedQuery);
    library.activeSavedQueryId = result.id;
    const queryTab = activeDatabaseQueryTab();
    const updatesCurrentTab = queryTab && (!editing || queryTab.savedQueryId === editing.id);
    if (updatesCurrentTab) {
      window.DatabaseQueryTabs.updateTab(ensureDatabaseQueryTabs(), queryTab.id, {
        title: result.name,
        savedQueryId: result.id,
        dirty: false
      });
      renderDatabaseQueryTabs();
      scheduleDatabaseQueryTabsPersistence();
    }
    closeDatabaseSavedQueryModal();
    await loadDatabaseSavedQueries();
    setDatabaseQueryLibraryView('saved');
    showToast(editing ? 'Saved query updated.' : 'Query saved.');
  } catch (error) {
    els.databaseSavedQueryFormError.textContent = error.message || 'Could not save the query.';
    els.databaseSavedQueryFormError.classList.remove('hidden');
  } finally {
    setButtonLoading(els.databaseSavedQuerySubmitButton, false);
  }
}

async function deleteDatabaseSavedQuery(savedQuery) {
  const confirmed = await confirmDangerousAction(`Delete ${savedQuery.name}?`, 'The query text will be removed from saved queries. Query history is unchanged.', 'Delete saved query');
  if (!confirmed) return;
  await window.deployerx.deleteDatabaseSavedQuery(savedQuery.id, savedQuery.revision);
  if (state.databaseManager.queryLibrary.activeSavedQueryId === savedQuery.id) state.databaseManager.queryLibrary.activeSavedQueryId = '';
  for (const queryTab of ensureDatabaseQueryTabs().tabs) {
    if (queryTab.savedQueryId === savedQuery.id) {
      window.DatabaseQueryTabs.updateTab(state.databaseManager.queryTabs.session, queryTab.id, { savedQueryId: '', dirty: true });
    }
  }
  renderDatabaseQueryTabs();
  scheduleDatabaseQueryTabsPersistence();
  await loadDatabaseSavedQueries();
  showToast('Saved query deleted.');
}

function syncDatabaseNotebookProfiles() {
  const previous = els.databaseNotebookProfile.value;
  const profiles = state.databaseManager.profiles || [];
  els.databaseNotebookProfile.innerHTML = profiles.length
    ? profiles.map((profile) => `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.name)} - ${escapeHtml(databaseDriverUi(profile.driverId).name)}</option>`).join('')
    : '<option value="">No database profiles</option>';
  els.databaseNotebookProfile.value = profiles.some((profile) => profile.id === previous) ? previous : profiles[0]?.id || '';
  els.databaseNotebookProfile.disabled = !profiles.length || state.databaseManager.notebooks.runningCellId !== '';
}

function databaseNotebookCell(type = 'sql', content = '', chart = null) {
  const cell = { id: `nbc_${window.crypto.randomUUID()}`, type, content, collapsed: false };
  if (type === 'chart') cell.chart = { sourceCellId: chart?.sourceCellId || '', chartType: chart?.chartType || 'bar', categoryColumn: chart?.categoryColumn || '', valueColumn: chart?.valueColumn || '' };
  return cell;
}

function newDatabaseNotebook() {
  const notebooks = state.databaseManager.notebooks;
  notebooks.activeId = '';
  notebooks.revision = null;
  notebooks.cells = [databaseNotebookCell('sql')];
  notebooks.tags = [];
  notebooks.executions = new Map();
  notebooks.dirty = false;
  els.databaseNotebookSelect.value = '';
  els.databaseNotebookName.value = '';
  els.databaseNotebookDescription.value = '';
  els.databaseNotebookTags.value = '';
  els.databaseNotebookError.classList.add('hidden');
  renderDatabaseNotebook();
  requestAnimationFrame(() => els.databaseNotebookName.focus());
}

async function duplicateDatabaseNotebook() {
  const notebooks = state.databaseManager.notebooks;
  if (!notebooks.activeId || !notebooks.cells.length) return;
  const idMap = new Map(notebooks.cells.map((cell) => [cell.id, `nbc_${window.crypto.randomUUID()}`]));
  notebooks.cells = notebooks.cells.map((cell) => ({
    ...cell,
    id: idMap.get(cell.id),
    ...(cell.type === 'chart' ? { chart: { ...cell.chart, sourceCellId: idMap.get(cell.chart.sourceCellId) || '' } } : {})
  }));
  notebooks.activeId = '';
  notebooks.revision = null;
  notebooks.tags = [...(notebooks.tags || [])];
  els.databaseNotebookName.value = `${els.databaseNotebookName.value.trim() || 'Notebook'} copy`.slice(0, 200);
  notebooks.dirty = true;
  renderDatabaseNotebook();
}

function databaseNotebookMarkdown(content) {
  const source = String(content || '');
  if (!source.trim()) return '<p class="muted">Markdown preview</p>';
  if (!window.marked?.parse || !window.DOMPurify?.sanitize) return `<p>${escapeHtml(source)}</p>`;
  const parsed = window.marked.parse(source, { async: false, breaks: false, gfm: true });
  return window.DOMPurify.sanitize(parsed, {
    ALLOWED_TAGS: ['h1', 'h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'strong', 'em', 'del', 'code', 'pre', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'br'],
    ALLOWED_ATTR: []
  });
}

function databaseNotebookResult(execution) {
  if (!execution) return '<div class="database-notebook-cell-empty">Not run</div>';
  if (execution.error) return `<div class="database-manager-error">${escapeHtml(execution.error)}</div>`;
  const result = execution.result;
  if (!result?.columns?.length) return `<div class="database-notebook-cell-empty">${Number(result?.affectedRows) || 0} rows affected</div>`;
  return `<div class="database-notebook-result"><table><thead><tr>${result.columns.map((column) => `<th>${escapeHtml(column.name)}</th>`).join('')}</tr></thead><tbody>${result.rows.slice(0, 100).map((row) => `<tr>${row.map((value) => `<td title="${escapeHtml(databaseQueryCellText(value).slice(0, 1000))}">${escapeHtml(databaseQueryCellText(value).slice(0, 200))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function databaseNotebookChartGraphic(chartType, categoryName, valueName, points) {
  if (!points.length) return '<div class="database-notebook-cell-empty">No numeric rows to chart</div>';
  const width = 720;
  const height = 240;
  const left = 54;
  const right = 704;
  const top = 18;
  const bottom = 198;
  const minimum = Math.min(0, ...points.map((point) => point.value));
  const maximum = Math.max(0, ...points.map((point) => point.value));
  const span = maximum - minimum || 1;
  const y = (value) => top + ((maximum - value) / span) * (bottom - top);
  const zeroY = y(0);
  const step = (right - left) / Math.max(points.length, 1);
  const labelStep = Math.max(1, Math.ceil(points.length / 8));
  const labels = points.map((point, index) => {
    if (index % labelStep !== 0 && index !== points.length - 1) return '';
    const x = left + step * (index + 0.5);
    return `<text x="${x.toFixed(2)}" y="222" text-anchor="middle">${escapeHtml(point.label.slice(0, 12))}</text>`;
  }).join('');
  const marks = chartType === 'line'
    ? `<path class="database-notebook-chart-line" d="${points.map((point, index) => `${index ? 'L' : 'M'} ${(left + step * (index + 0.5)).toFixed(2)} ${y(point.value).toFixed(2)}`).join(' ')}"></path>${points.map((point, index) => `<circle class="database-notebook-chart-point" cx="${(left + step * (index + 0.5)).toFixed(2)}" cy="${y(point.value).toFixed(2)}" r="4"><title>${escapeHtml(`${point.label}: ${point.value}`)}</title></circle>`).join('')}`
    : points.map((point, index) => {
      const valueY = y(point.value);
      const barWidth = Math.max(6, Math.min(44, step * 0.62));
      return `<rect class="database-notebook-chart-bar" x="${(left + step * (index + 0.5) - barWidth / 2).toFixed(2)}" y="${Math.min(valueY, zeroY).toFixed(2)}" width="${barWidth.toFixed(2)}" height="${Math.max(1, Math.abs(zeroY - valueY)).toFixed(2)}"><title>${escapeHtml(`${point.label}: ${point.value}`)}</title></rect>`;
    }).join('');
  return `<div class="database-notebook-chart-graphic"><strong>${escapeHtml(valueName)} by ${escapeHtml(categoryName)}</strong><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(`${chartType} chart of ${valueName} by ${categoryName}`)}" preserveAspectRatio="xMidYMid meet"><line class="database-notebook-chart-axis" x1="${left}" y1="${zeroY.toFixed(2)}" x2="${right}" y2="${zeroY.toFixed(2)}"></line>${marks}${labels}</svg></div>`;
}

function databaseNotebookChart(cell, sqlCells, running) {
  const sourceCell = sqlCells.find((item) => item.id === cell.chart?.sourceCellId) || sqlCells[0] || null;
  const execution = sourceCell ? state.databaseManager.notebooks.executions.get(sourceCell.id) : null;
  const result = execution?.result;
  const columns = Array.isArray(result?.columns) ? result.columns : [];
  const rows = Array.isArray(result?.rows) ? result.rows.slice(0, 20) : [];
  const columnNames = columns.map((column) => column.name);
  const numericColumns = columns.filter((column, index) => rows.some((row) => Number.isFinite(Number(row[index]))));
  const categoryName = columnNames.includes(cell.chart?.categoryColumn) ? cell.chart.categoryColumn : columnNames[0] || '';
  const valueName = numericColumns.some((column) => column.name === cell.chart?.valueColumn)
    ? cell.chart.valueColumn
    : numericColumns.find((column) => column.name !== categoryName)?.name || numericColumns[0]?.name || '';
  const categoryIndex = columnNames.indexOf(categoryName);
  const valueIndex = columnNames.indexOf(valueName);
  const points = categoryIndex >= 0 && valueIndex >= 0
    ? rows.map((row) => ({ label: databaseQueryCellText(row[categoryIndex]), value: Number(row[valueIndex]) })).filter((point) => Number.isFinite(point.value))
    : [];
  const sourceOptions = sqlCells.map((item) => {
    const index = state.databaseManager.notebooks.cells.indexOf(item) + 1;
    return `<option value="${escapeHtml(item.id)}" ${item.id === sourceCell?.id ? 'selected' : ''}>SQL cell ${index}</option>`;
  }).join('');
  const columnOptions = (selected, candidates) => candidates.map((column) => `<option value="${escapeHtml(column.name)}" ${column.name === selected ? 'selected' : ''}>${escapeHtml(column.name)}</option>`).join('');
  const controls = `<div class="database-notebook-chart-controls">
    <label><span>Source</span><select data-database-notebook-chart="${escapeHtml(cell.id)}" data-chart-field="sourceCellId" ${running ? 'disabled' : ''}>${sourceOptions}</select></label>
    <label><span>Chart</span><select data-database-notebook-chart="${escapeHtml(cell.id)}" data-chart-field="chartType" ${running ? 'disabled' : ''}><option value="bar" ${cell.chart?.chartType !== 'line' ? 'selected' : ''}>Bar</option><option value="line" ${cell.chart?.chartType === 'line' ? 'selected' : ''}>Line</option></select></label>
    <label><span>Category</span><select data-database-notebook-chart="${escapeHtml(cell.id)}" data-chart-field="categoryColumn" ${!columns.length || running ? 'disabled' : ''}>${columnOptions(categoryName, columns)}</select></label>
    <label><span>Value</span><select data-database-notebook-chart="${escapeHtml(cell.id)}" data-chart-field="valueColumn" ${!numericColumns.length || running ? 'disabled' : ''}>${columnOptions(valueName, numericColumns)}</select></label>
  </div>`;
  if (!sourceCell) return `${controls}<div class="database-notebook-cell-empty">Add a SQL cell to configure this chart</div>`;
  if (execution?.error) return `${controls}<div class="database-manager-error">${escapeHtml(execution.error)}</div>`;
  if (!result) return `${controls}<div class="database-notebook-cell-empty">Run SQL cell ${state.databaseManager.notebooks.cells.indexOf(sourceCell) + 1} to render this chart</div>`;
  return controls + databaseNotebookChartGraphic(cell.chart?.chartType || 'bar', categoryName, valueName, points);
}

function disposeDatabaseNotebookMonacoEditors() {
  for (const entry of databaseNotebookMonacoEditors.values()) {
    entry.editor.dispose();
    entry.model.dispose();
  }
  databaseNotebookMonacoEditors.clear();
}

function databaseNotebookSelectedSql(cellId) {
  const entry = databaseNotebookMonacoEditors.get(cellId);
  if (!entry) return '';
  const selection = entry.editor.getSelection();
  return selection && !selection.isEmpty() ? entry.model.getValueInRange(selection).trim() : '';
}

function mountDatabaseNotebookMonacoEditors() {
  if (!window.monaco?.editor || state.databaseManager.activeTab !== 'notebooks') return;
  const notebooks = state.databaseManager.notebooks;
  for (const cell of notebooks.cells.filter((item) => item.type === 'sql')) {
    const host = els.databaseNotebookCells.querySelector(`[data-database-notebook-monaco="${CSS.escape(cell.id)}"]`);
    if (!host || databaseNotebookMonacoEditors.has(cell.id)) continue;
    const model = window.monaco.editor.createModel(cell.content, 'sql');
    const editor = window.monaco.editor.create(host, {
      model,
      theme: databaseQueryMonacoTheme(),
      ariaLabel: 'SQL notebook cell',
      automaticLayout: true,
      minimap: { enabled: false },
      fontFamily: "Consolas, 'Courier New', monospace",
      fontSize: 12,
      lineHeight: 20,
      lineNumbersMinChars: 3,
      padding: { top: 10, bottom: 10 },
      scrollBeyondLastLine: false,
      roundedSelection: false,
      tabSize: 2,
      insertSpaces: true,
      wordWrap: 'off',
      fixedOverflowWidgets: true,
      renderLineHighlight: 'line',
      readOnly: Boolean(notebooks.runningCellId)
    });
    model.onDidChangeContent(() => {
      const current = notebooks.cells.find((item) => item.id === cell.id);
      if (!current) return;
      current.content = model.getValue();
      const textarea = els.databaseNotebookCells.querySelector(`[data-database-notebook-content="${CSS.escape(cell.id)}"]`);
      if (textarea) textarea.value = current.content;
      notebooks.dirty = true;
      els.databaseNotebookSaveButton.disabled = !els.databaseNotebookName.value.trim() || Boolean(notebooks.runningCellId);
    });
    editor.addCommand(window.monaco.KeyMod.CtrlCmd | window.monaco.KeyCode.Enter, () => {
      runDatabaseNotebookCell(cell.id, databaseNotebookSelectedSql(cell.id)).catch((error) => showAlert(error.message || 'Could not run the notebook cell.'));
    });
    editor.addCommand(window.monaco.KeyMod.Shift | window.monaco.KeyMod.Alt | window.monaco.KeyCode.KeyF, () => formatDatabaseNotebookCell(cell.id));
    databaseNotebookMonacoEditors.set(cell.id, { editor, model });
    host.parentElement.classList.add('monaco-ready');
  }
}

function formatDatabaseNotebookCell(cellId) {
  const notebooks = state.databaseManager.notebooks;
  if (notebooks.runningCellId) return;
  const cell = notebooks.cells.find((item) => item.id === cellId && item.type === 'sql');
  if (!cell?.content.trim()) return;
  const entry = databaseNotebookMonacoEditors.get(cellId);
  const selection = entry?.editor.getSelection();
  const hasSelection = Boolean(selection && !selection.isEmpty());
  const source = hasSelection ? entry.model.getValueInRange(selection) : cell.content;
  const formatted = window.DatabaseQueryEditorTools.formatDatabaseSql(source, selectedDatabaseEditorProfile()?.driverId, window.sqlFormatter);
  if (entry) {
    if (hasSelection) entry.editor.executeEdits('format', [{ range: selection, text: formatted, forceMoveMarkers: true }]);
    else entry.model.setValue(formatted);
    entry.editor.focus();
  } else {
    cell.content = formatted;
    notebooks.dirty = true;
    renderDatabaseNotebook();
  }
}

function renderDatabaseNotebook() {
  const notebooks = state.databaseManager.notebooks;
  const running = Boolean(notebooks.runningCellId);
  disposeDatabaseNotebookMonacoEditors();
  els.databaseNotebookSelect.innerHTML = '<option value="">New notebook</option>' + notebooks.items.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('');
  els.databaseNotebookSelect.value = notebooks.activeId;
  els.databaseNotebookSelect.disabled = notebooks.loading || running;
  els.databaseNotebookNewButton.disabled = running;
  els.databaseNotebookDuplicateButton.disabled = !notebooks.activeId || running || notebooks.saving;
  els.databaseNotebookRenameButton.disabled = !notebooks.activeId || running || notebooks.saving;
  els.databaseNotebookDeleteButton.disabled = !notebooks.activeId || running || notebooks.saving;
  if (document.activeElement !== els.databaseNotebookTags) els.databaseNotebookTags.value = (notebooks.tags || []).join(', ');
  els.databaseNotebookSaveButton.disabled = !els.databaseNotebookProfile.value || !els.databaseNotebookName.value.trim() || !notebooks.cells.length || running || notebooks.saving;
  els.databaseNotebookAddSqlButton.disabled = running || notebooks.cells.length >= 100;
  els.databaseNotebookAddMarkdownButton.disabled = running || notebooks.cells.length >= 100;
  els.databaseNotebookAddChartButton.disabled = running || notebooks.cells.length >= 100 || !notebooks.cells.some((cell) => cell.type === 'sql');
  const sqlCells = notebooks.cells.filter((cell) => cell.type === 'sql');
  els.databaseNotebookCells.innerHTML = notebooks.cells.map((cell, index) => {
    const execution = notebooks.executions.get(cell.id);
    const cellRunning = notebooks.runningCellId === cell.id;
    const sourceRemovalBlocked = cell.type === 'sql' && sqlCells.length === 1 && notebooks.cells.some((item) => item.type === 'chart');
    return `<article class="database-notebook-cell ${cell.type}${cell.collapsed ? ' collapsed' : ''}" data-database-notebook-cell="${escapeHtml(cell.id)}" tabindex="0">
      <header><span>${cell.type === 'sql' ? 'SQL' : cell.type === 'chart' ? 'Chart' : 'Markdown'}</span><div>
        ${cell.type === 'sql' ? `<button class="button outline compact" type="button" data-database-notebook-format="${escapeHtml(cell.id)}" title="Format SQL" ${running ? 'disabled' : ''}>Format</button><button class="button ${cellRunning ? 'outline danger' : 'solid'} compact icon-only" type="button" data-database-notebook-${cellRunning ? 'cancel' : 'run'}="${escapeHtml(cell.id)}" aria-label="${cellRunning ? 'Cancel cell' : 'Run cell'}" title="${cellRunning ? 'Cancel cell' : 'Run cell'}"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-${cellRunning ? 'stop' : 'play'}"></use></svg></button>` : ''}
        <button class="button outline compact icon-only" type="button" data-database-notebook-collapse="${escapeHtml(cell.id)}" aria-label="${cell.collapsed ? 'Expand cell' : 'Collapse cell'}" title="${cell.collapsed ? 'Expand cell' : 'Collapse cell'}" ${running ? 'disabled' : ''}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-chevron-right"></use></svg></button>
        <button class="button outline compact icon-only database-notebook-move-up" type="button" data-database-notebook-move="${escapeHtml(cell.id)}" data-direction="-1" aria-label="Move cell up" title="Move up" ${index === 0 || running ? 'disabled' : ''}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-chevron-right"></use></svg></button>
        <button class="button outline compact icon-only database-notebook-move-down" type="button" data-database-notebook-move="${escapeHtml(cell.id)}" data-direction="1" aria-label="Move cell down" title="Move down" ${index === notebooks.cells.length - 1 || running ? 'disabled' : ''}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-chevron-right"></use></svg></button>
        <button class="button outline danger compact icon-only" type="button" data-database-notebook-remove="${escapeHtml(cell.id)}" aria-label="Remove cell" title="${sourceRemovalBlocked ? 'Remove chart cells first' : 'Remove cell'}" ${notebooks.cells.length === 1 || running || sourceRemovalBlocked ? 'disabled' : ''}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-trash"></use></svg></button>
      </div></header>
      ${cell.type === 'sql' ? `<div class="database-notebook-editor-host"><textarea data-database-notebook-content="${escapeHtml(cell.id)}" spellcheck="false" aria-label="SQL cell" ${running ? 'disabled' : ''}>${escapeHtml(cell.content)}</textarea><div class="database-notebook-monaco" data-database-notebook-monaco="${escapeHtml(cell.id)}" aria-label="SQL notebook cell"></div></div>` : cell.type === 'markdown' ? `<textarea data-database-notebook-content="${escapeHtml(cell.id)}" spellcheck="true" aria-label="Markdown cell" ${running ? 'disabled' : ''}>${escapeHtml(cell.content)}</textarea>` : ''}
      ${cell.type === 'markdown' ? `<div class="database-notebook-markdown" data-database-notebook-preview="${escapeHtml(cell.id)}">${databaseNotebookMarkdown(cell.content)}</div>` : cell.type === 'chart' ? databaseNotebookChart(cell, sqlCells, running) : databaseNotebookResult(execution)}
    </article>`;
  }).join('');
  requestAnimationFrame(mountDatabaseNotebookMonacoEditors);
}

function moveDatabaseNotebookCell(cellId, direction) {
  const cells = state.databaseManager.notebooks.cells;
  const index = cells.findIndex((item) => item.id === cellId);
  const target = index + Number(direction);
  if (index < 0 || target < 0 || target >= cells.length || state.databaseManager.notebooks.runningCellId) return false;
  [cells[index], cells[target]] = [cells[target], cells[index]];
  state.databaseManager.notebooks.dirty = true;
  renderDatabaseNotebook();
  return true;
}

async function loadDatabaseNotebooks() {
  const notebooks = state.databaseManager.notebooks;
  const profileId = els.databaseNotebookProfile.value;
  if (!profileId || notebooks.loading) return;
  notebooks.loading = true;
  els.databaseNotebookError.classList.add('hidden');
  renderDatabaseNotebook();
  try {
    notebooks.items = await window.deployerx.listDatabaseNotebooks({ profileId, limit: 500 });
    if (notebooks.activeId && !notebooks.items.some((item) => item.id === notebooks.activeId)) newDatabaseNotebook();
    else renderDatabaseNotebook();
  } catch (error) {
    els.databaseNotebookError.textContent = error.message || 'Could not load notebooks.';
    els.databaseNotebookError.classList.remove('hidden');
  } finally {
    notebooks.loading = false;
    renderDatabaseNotebook();
  }
}

async function openDatabaseNotebook(id) {
  if (!id) { newDatabaseNotebook(); return; }
  const notebook = await window.deployerx.getDatabaseNotebook(id);
  if (!notebook) throw new Error('Notebook was not found.');
  const stateValue = state.databaseManager.notebooks;
  stateValue.activeId = notebook.id;
  stateValue.revision = notebook.revision;
  stateValue.cells = notebook.cells.map((cell) => ({ ...cell }));
  stateValue.tags = [...(notebook.tags || [])];
  stateValue.executions = new Map();
  stateValue.dirty = false;
  els.databaseNotebookName.value = notebook.name;
  els.databaseNotebookDescription.value = notebook.description || '';
  els.databaseNotebookTags.value = stateValue.tags.join(', ');
  renderDatabaseNotebook();
}

async function saveDatabaseNotebook() {
  const notebooks = state.databaseManager.notebooks;
  if (notebooks.saving) return;
  const tags = els.databaseNotebookTags.value.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean).slice(0, 20);
  const payload = { profileId: els.databaseNotebookProfile.value, name: els.databaseNotebookName.value, description: els.databaseNotebookDescription.value, tags, cells: notebooks.cells.map((cell) => ({ id: cell.id, type: cell.type, content: cell.content, collapsed: cell.collapsed, ...(cell.type === 'chart' ? { chart: { ...cell.chart } } : {}) })) };
  notebooks.saving = true;
  renderDatabaseNotebook();
  try {
    const saved = notebooks.activeId
      ? await window.deployerx.updateDatabaseNotebook(notebooks.activeId, notebooks.revision, payload)
      : await window.deployerx.createDatabaseNotebook(payload);
    notebooks.activeId = saved.id;
    notebooks.revision = saved.revision;
    notebooks.tags = tags;
    notebooks.dirty = false;
    await loadDatabaseNotebooks();
    showToast('Notebook saved.');
  } catch (error) {
    els.databaseNotebookError.textContent = error.message || 'Could not save the notebook.';
    els.databaseNotebookError.classList.remove('hidden');
  } finally { notebooks.saving = false; renderDatabaseNotebook(); }
}

async function deleteDatabaseNotebook() {
  const notebooks = state.databaseManager.notebooks;
  if (!(await requestDatabaseNotebookDiscard())) return;
  const current = notebooks.items.find((item) => item.id === notebooks.activeId);
  if (!current) return;
  const confirmed = await confirmDangerousAction(`Delete ${current.name}?`, 'The notebook cells will be removed from this device.', 'Delete notebook');
  if (!confirmed) return;
  await window.deployerx.deleteDatabaseNotebook(current.id, current.revision);
  newDatabaseNotebook();
  await loadDatabaseNotebooks();
  showToast('Notebook deleted.');
}

async function runDatabaseNotebookCell(cellId, queryOverride = '') {
  const notebooks = state.databaseManager.notebooks;
  const cell = notebooks.cells.find((item) => item.id === cellId);
  const profile = state.databaseManager.profiles.find((item) => item.id === els.databaseNotebookProfile.value);
  const query = String(queryOverride || cell?.content || '').trim();
  if (!cell || cell.type !== 'sql' || !query || !profile || notebooks.runningCellId) return;
  const payload = { requestId: `dbq_${window.crypto.randomUUID()}`, profileId: profile.id, query, page: 1, pageSize: 100, source: 'notebook' };
  notebooks.runningCellId = cell.id;
  notebooks.requestId = payload.requestId;
  renderDatabaseNotebook();
  try {
    let execution;
    try { execution = await window.deployerx.executeDatabaseQuery(payload); }
    catch (error) {
      if (!['DATABASE_MANAGER_QUERY_CONFIRMATION_REQUIRED', 'DATABASE_MANAGER_QUERY_TYPED_CONFIRMATION_REQUIRED'].includes(error.code)) throw error;
      const approval = await requestDatabaseQueryApproval(error, payload, profile, { runLabel: 'Run cell' });
      if (!approval) return;
      execution = await window.deployerx.executeDatabaseQuery({ ...payload, approval });
    }
    notebooks.executions.set(cell.id, { result: execution.result });
  } catch (error) {
    if (error.code !== 'DATABASE_MANAGER_DRIVER_REQUEST_CANCELLED') notebooks.executions.set(cell.id, { error: error.message || 'Cell execution failed.' });
  } finally {
    notebooks.runningCellId = '';
    notebooks.requestId = '';
    renderDatabaseNotebook();
  }
}

async function cancelDatabaseNotebookCell() {
  const requestId = state.databaseManager.notebooks.requestId;
  if (requestId) await window.deployerx.cancelDatabaseQuery(requestId);
}

function syncDatabaseTaskProfiles() {
  const previous = els.databaseTasksProfile.value;
  els.databaseTasksProfile.innerHTML = '<option value="">All connections</option>' + (state.databaseManager.profiles || []).map((profile) => `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.name)}</option>`).join('');
  els.databaseTasksProfile.value = state.databaseManager.profiles.some((profile) => profile.id === previous) ? previous : '';
}

function renderDatabaseTasks() {
  const tasks = state.databaseManager.tasks;
  els.databaseTasksRefreshButton.disabled = tasks.loading;
  els.databaseTasksEmpty.classList.toggle('hidden', tasks.loading || tasks.items.length > 0);
  els.databaseTasksList.innerHTML = tasks.items.map((task) => {
    const profile = state.databaseManager.profiles.find((item) => item.id === task.profileId);
    const percent = Math.min(100, Math.max(0, Number(task.progress?.percent) || 0));
    const stateLabel = task.state.charAt(0).toUpperCase() + task.state.slice(1);
    const typeLabel = task.type.charAt(0).toUpperCase() + task.type.slice(1);
    const itemProgress = task.progress?.itemsTotal ? `${task.progress.itemsCompleted} of ${task.progress.itemsTotal} items` : '';
    const byteProgress = task.progress?.bytesTotal ? `${formatBytes(task.progress.bytesCompleted)} of ${formatBytes(task.progress.bytesTotal)}` : '';
    const detail = [task.progress?.message, itemProgress, byteProgress, task.safeMessage].filter(Boolean).join(' - ');
    return `<article class="database-task-item">
      <div class="database-task-heading"><div><strong>${escapeHtml(task.label)}</strong><small>${escapeHtml(`${typeLabel} - ${profile?.name || 'Unknown connection'} - ${formatDateTime(task.updatedAt)}`)}</small></div><span class="database-task-state state-${escapeHtml(task.state)}">${escapeHtml(stateLabel)}</span></div>
      <div class="database-task-progress" role="progressbar" aria-label="${escapeHtml(`${task.label} progress`)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width: ${percent}%"></span></div>
      <div class="database-task-footer"><span>${escapeHtml(detail || task.progress?.phase || stateLabel)}</span>${task.canCancel && ['queued', 'running', 'interrupted'].includes(task.state) ? `<button class="button outline danger compact" type="button" data-database-task-cancel="${escapeHtml(task.id)}">Cancel</button>` : ''}</div>
    </article>`;
  }).join('');
}

function scheduleDatabaseTaskPoll() {
  const tasks = state.databaseManager.tasks;
  if (tasks.pollTimer) clearTimeout(tasks.pollTimer);
  tasks.pollTimer = null;
  if (state.currentView !== 'database' || state.databaseManager.activeTab !== 'tasks' || !tasks.items.some((task) => ['queued', 'running', 'interrupted'].includes(task.state))) return;
  tasks.pollTimer = setTimeout(() => {
    tasks.pollTimer = null;
    if (state.currentView === 'database') loadDatabaseTasks().catch(() => {});
  }, 1500);
}

async function loadDatabaseTasks() {
  const tasks = state.databaseManager.tasks;
  if (tasks.loading || state.databaseManager.activeTab !== 'tasks') return;
  tasks.loading = true;
  els.databaseTasksError.classList.add('hidden');
  renderDatabaseTasks();
  try {
    tasks.items = await window.deployerx.listDatabaseTasks({ profileId: els.databaseTasksProfile.value || undefined, state: els.databaseTasksState.value || undefined, limit: 200 });
  } catch (error) {
    els.databaseTasksError.textContent = error.message || 'Could not load database tasks.';
    els.databaseTasksError.classList.remove('hidden');
  } finally {
    tasks.loading = false;
    renderDatabaseTasks();
    scheduleDatabaseTaskPoll();
  }
}

async function cancelDatabaseTask(taskId, button) {
  if (button) button.disabled = true;
  try {
    await window.deployerx.cancelDatabaseTask(taskId);
    await loadDatabaseTasks();
    showToast('Database task canceled.');
  } catch (error) {
    if (button) button.disabled = false;
    throw error;
  }
}

function syncDatabaseLogProfiles() {
  const previous = els.databaseLogsProfile.value;
  els.databaseLogsProfile.innerHTML = '<option value="">All connections</option>' + (state.databaseManager.profiles || []).map((profile) => `<option value="${escapeHtml(profile.id)}">${escapeHtml(profile.name)}</option>`).join('');
  els.databaseLogsProfile.value = state.databaseManager.profiles.some((profile) => profile.id === previous) ? previous : '';
}

function databaseOperationalLogMetrics(entry) {
  const metrics = entry?.metrics || {};
  if (entry.category === 'query') return [
    Number(metrics.executionTimeMs) > 0 ? `${Number(metrics.executionTimeMs).toLocaleString()} ms` : '',
    Number(metrics.rowCount) > 0 ? `${Number(metrics.rowCount).toLocaleString()} rows` : '',
    Number(metrics.affectedRows) > 0 ? `${Number(metrics.affectedRows).toLocaleString()} affected` : ''
  ].filter(Boolean);
  if (entry.category === 'task') return [
    Number.isFinite(Number(metrics.percent)) ? `${Math.min(100, Math.max(0, Number(metrics.percent)))}%` : '',
    Number(metrics.itemsCompleted) > 0 ? `${Number(metrics.itemsCompleted).toLocaleString()} items` : '',
    Number(metrics.bytesCompleted) > 0 ? formatBytes(metrics.bytesCompleted) : ''
  ].filter(Boolean);
  if (entry.category === 'driver') return [
    Number(metrics.crashCount) > 0 ? `${Number(metrics.crashCount).toLocaleString()} crashes` : '',
    Number(metrics.protocolErrorCount) > 0 ? `${Number(metrics.protocolErrorCount).toLocaleString()} protocol errors` : '',
    Number(metrics.stderrEventCount) > 0 ? `${Number(metrics.stderrEventCount).toLocaleString()} stderr events` : ''
  ].filter(Boolean);
  return [];
}

function renderDatabaseOperationalLogs() {
  const logs = state.databaseManager.logs;
  const entries = logs.entries || [];
  const unavailableSources = Object.entries(logs.sources || {}).filter(([, status]) => status !== 'fulfilled').map(([source]) => source);
  els.databaseLogsRefreshButton.disabled = logs.loading;
  els.databaseLogsLoading.classList.toggle('hidden', !logs.loading);
  els.databaseLogsError.textContent = logs.error;
  els.databaseLogsError.classList.toggle('hidden', !logs.error);
  els.databaseLogsWarning.textContent = unavailableSources.length ? `Some log sources are unavailable: ${unavailableSources.join(', ')}.` : '';
  els.databaseLogsWarning.classList.toggle('hidden', unavailableSources.length === 0);
  els.databaseLogsSummary.textContent = logs.truncated ? `Showing ${entries.length.toLocaleString()} of ${logs.total.toLocaleString()} matching entries` : `${entries.length.toLocaleString()} ${entries.length === 1 ? 'entry' : 'entries'}`;
  els.databaseLogsSummary.classList.toggle('hidden', logs.loading || Boolean(logs.error) || entries.length === 0);
  els.databaseLogsEmpty.classList.toggle('hidden', logs.loading || Boolean(logs.error) || entries.length > 0);
  els.databaseLogsList.classList.toggle('hidden', logs.loading || Boolean(logs.error) || entries.length === 0);
  els.databaseLogsList.innerHTML = entries.map((entry) => {
    const categoryLabel = { query: 'Query', task: 'Task', connection: 'Connection', schema: 'Schema', driver: 'Driver' }[entry.category] || 'Event';
    const stateLabel = String(entry.state || 'unknown').replace(/[-_]+/g, ' ');
    const operationLabel = String(entry.operation || categoryLabel).replace(/[-_]+/g, ' ');
    const metrics = databaseOperationalLogMetrics(entry);
    return `<article class="database-log-entry severity-${escapeHtml(entry.severity || 'info')}">
      <time datetime="${escapeHtml(entry.occurredAt || '')}">${escapeHtml(entry.occurredAt ? formatDateTime(entry.occurredAt) : 'Time unavailable')}</time>
      <div class="database-log-body"><div class="database-log-heading"><strong>${escapeHtml(operationLabel)}</strong><span class="database-log-state">${escapeHtml(stateLabel)}</span></div><p>${escapeHtml(entry.summary || `${categoryLabel} event`)}</p><div class="database-log-metadata"><span>${escapeHtml(categoryLabel)}</span><span>${escapeHtml(entry.profileName || 'Unknown connection')}</span>${entry.code ? `<code>${escapeHtml(entry.code)}</code>` : ''}${metrics.map((metric) => `<span>${escapeHtml(metric)}</span>`).join('')}</div></div>
    </article>`;
  }).join('');
}

async function loadDatabaseOperationalLogs() {
  if (state.databaseManager.activeTab !== 'logs') return;
  const logs = state.databaseManager.logs;
  const requestSequence = ++logs.requestSequence;
  logs.loading = true;
  logs.error = '';
  renderDatabaseOperationalLogs();
  try {
    const result = await window.deployerx.listDatabaseOperationalLogs({
      profileId: els.databaseLogsProfile.value || undefined,
      categories: els.databaseLogsCategory.value ? [els.databaseLogsCategory.value] : [],
      severities: els.databaseLogsSeverity.value ? [els.databaseLogsSeverity.value] : [],
      search: els.databaseLogsSearch.value.trim(),
      limit: 500
    });
    if (requestSequence !== logs.requestSequence) return;
    logs.entries = Array.isArray(result?.entries) ? result.entries : [];
    logs.total = Number(result?.total) || 0;
    logs.truncated = Boolean(result?.truncated);
    logs.sources = result?.sources || {};
  } catch (error) {
    if (requestSequence !== logs.requestSequence) return;
    logs.entries = [];
    logs.total = 0;
    logs.truncated = false;
    logs.sources = {};
    logs.error = error.message || 'Could not load operational logs.';
  } finally {
    if (requestSequence === logs.requestSequence) {
      logs.loading = false;
      renderDatabaseOperationalLogs();
    }
  }
}

function scheduleDatabaseOperationalLogRefresh(delay = 120) {
  const logs = state.databaseManager.logs;
  if (state.currentView !== 'database' || state.databaseManager.activeTab !== 'logs') return;
  if (logs.refreshTimer) clearTimeout(logs.refreshTimer);
  logs.refreshTimer = setTimeout(() => {
    logs.refreshTimer = null;
    loadDatabaseOperationalLogs().catch(() => {});
  }, delay);
}

function currentDatabaseManagerWorkspaceId() {
  return state.setup.mode === 'cloud' ? state.teams.activeTeamId : 'local';
}

function handleDatabaseManagerEvent(event) {
  if (!event || event.databaseManagerEventVersion !== 1 || !Number.isSafeInteger(event.sequence)) return;
  if (event.sequence <= state.databaseManager.events.lastSequence) return;
  state.databaseManager.events.lastSequence = event.sequence;
  const workspaceId = currentDatabaseManagerWorkspaceId();
  if (event.workspaceId !== 'device' && event.workspaceId !== workspaceId) return;
  const payload = event.payload || {};

  if (['batch-completion', 'task-state', 'plugin-state'].includes(event.type)) scheduleDatabaseOperationalLogRefresh();

  if (event.type === 'connection-status') {
    state.databaseManager.connectionStates.set(payload.profileId, payload.state);
    renderDatabaseProfiles();
    renderDatabaseQueryProfile();
    return;
  }
  if (event.type === 'access-manager-state' && payload.profileId) {
    if (['active', 'focused'].includes(payload.state)) {
      state.databaseManager.accessStates.set(payload.profileId, 'active');
    } else if (payload.state === 'launching') {
      state.databaseManager.accessStates.set(payload.profileId, 'launching');
    } else if (['closed', 'exited'].includes(payload.state)) {
      state.databaseManager.accessStates.delete(payload.profileId);
    } else if (payload.state === 'failed') {
      state.databaseManager.accessStates.set(payload.profileId, 'failed');
    } else {
      return;
    }
    renderDatabaseProfiles();
    return;
  }
  if (event.type === 'query-progress' && payload.requestId === state.databaseManager.query.requestId) {
    if (payload.state === 'running') els.databaseQueryStatus.textContent = 'Running';
    else if (payload.state === 'cancelled') els.databaseQueryStatus.textContent = 'Cancelled';
    else if (payload.state === 'failed') els.databaseQueryStatus.textContent = 'Failed';
    return;
  }
  if (event.type === 'task-state' && state.currentView === 'database' && state.databaseManager.activeTab === 'tasks') {
    clearTimeout(state.databaseManager.tasks.pollTimer);
    state.databaseManager.tasks.pollTimer = setTimeout(() => {
      state.databaseManager.tasks.pollTimer = null;
      loadDatabaseTasks().catch(() => {});
    }, 50);
    return;
  }
  if (event.type === 'plugin-state' && state.databaseManager.activeTab === 'plugins') {
    clearTimeout(state.databaseManager.events.pluginRefreshTimer);
    state.databaseManager.events.pluginRefreshTimer = setTimeout(() => {
      state.databaseManager.events.pluginRefreshTimer = null;
      loadDatabasePlugins().catch(() => {});
    }, 50);
    return;
  }
  if (event.type === 'schema-change' && payload.state === 'changed' && payload.profileId === selectedDatabaseQueryProfile()?.id) {
    state.databaseManager.schema.snapshot = null;
    state.databaseManager.schema.profileId = '';
    renderDatabaseSchema();
    if (state.databaseManager.activeTab === 'query' && state.databaseManager.queryLibrary.activeView === 'schema') {
      clearTimeout(state.databaseManager.events.schemaRefreshTimer);
      state.databaseManager.events.schemaRefreshTimer = setTimeout(() => {
        state.databaseManager.events.schemaRefreshTimer = null;
        loadDatabaseSchema({ force: true }).catch(() => {});
      }, 50);
    }
  }
}

async function clearDatabaseQueryHistory() {
  const profile = selectedDatabaseQueryProfile();
  if (!profile) return;
  const confirmed = await confirmDangerousAction(`Clear ${profile.name} query history?`, 'Saved queries are not affected.', 'Clear history');
  if (!confirmed) return;
  await window.deployerx.clearDatabaseQueryHistory({ profileId: profile.id });
  await loadDatabaseQueryHistory();
  showToast('Query history cleared.');
}

function databaseRowCapability() {
  const context = state.databaseManager.query.tableContext;
  const profile = selectedDatabaseQueryProfile();
  const result = selectedDatabaseQueryResult();
  const selectedRows = state.databaseManager.query.resultSelection.selectedRows;
  const supported = ['postgresql', 'mysql', 'sqlite'].includes(profile?.driverId);
  let baseReason = '';
  if (!context || !result?.columns?.length) baseReason = 'Browse a table to manage rows.';
  else if (!profile || context.profileId !== profile.id) baseReason = 'The table result belongs to another connection.';
  else if (context.type !== 'table') baseReason = 'Views cannot be edited from the result grid.';
  else if (!supported) baseReason = 'This database driver does not support row editing.';
  else if (profile.accessMode === 'read-only') baseReason = 'This connection is read only.';
  const resultColumns = new Set((result?.columns || []).map((column) => column.name));
  const keys = context?.primaryKeyColumns || [];
  const keysAvailable = keys.length > 0 && keys.every((name) => resultColumns.has(name));
  return {
    context,
    profile,
    result,
    selectedRows,
    insert: { enabled: !baseReason, reason: baseReason },
    edit: {
      enabled: !baseReason && keysAvailable && selectedRows.length === 1,
      reason: baseReason || (!keys.length ? 'This table has no primary key.' : !keysAvailable ? 'The result does not include every primary-key column.' : 'Select exactly one row to edit.')
    },
    delete: {
      enabled: !baseReason && keysAvailable && selectedRows.length >= 1 && selectedRows.length <= 100,
      reason: baseReason || (!keys.length ? 'This table has no primary key.' : !keysAvailable ? 'The result does not include every primary-key column.' : selectedRows.length > 100 ? 'Delete at most 100 rows at a time.' : 'Select one or more rows to delete.')
    }
  };
}

function updateDatabaseRowControls() {
  const capability = databaseRowCapability();
  for (const [button, action] of [
    [els.databaseRowInsertButton, capability.insert],
    [els.databaseRowEditButton, capability.edit],
    [els.databaseRowDeleteButton, capability.delete]
  ]) {
    button.disabled = state.databaseManager.query.running || state.databaseManager.rowMutation.running || !action.enabled;
    button.title = action.enabled ? button.getAttribute('aria-label') : action.reason;
  }
}

function databaseRowColumnKind(column) {
  const type = String(column.dataType || '').toLowerCase();
  if (/(^|\W)(bytea|blob|binary|varbinary|image)(\W|$)/.test(type)) return 'binary';
  if (/json/.test(type)) return 'json';
  if (/(^|\W)(bool|boolean|bit)(\W|$)/.test(type)) return 'boolean';
  if (/(^|\W)(tinyint|smallint|mediumint|int|integer|bigint|serial|bigserial|decimal|numeric|real|float|double|money)(\W|$)/.test(type)) return 'number';
  return 'text';
}

function databaseRowResultValue(result, rowIndex, columnName) {
  const columnIndex = result.columns.findIndex((column) => column.name === columnName);
  return columnIndex < 0 ? undefined : result.rows[rowIndex]?.[columnIndex];
}

function databaseRowEditorValue(value, kind) {
  if (value === null || value === undefined) return '';
  if (kind === 'json' || (value && typeof value === 'object' && value.type !== 'binary')) {
    try { return JSON.stringify(value, null, 2); } catch { return ''; }
  }
  if (kind === 'binary') return databaseQueryCellText(value);
  return String(value);
}

function databaseRowEditorField(column, index, action, value) {
  const kind = databaseRowColumnKind(column);
  const primaryKey = action === 'update' && column.primaryKey;
  const binary = kind === 'binary';
  const included = action === 'update' ? !primaryKey && !binary : !binary && column.nullable === false && !column.defaultValue;
  const nullValue = value === null;
  const controlId = `databaseRowValue${index}`;
  const escapedValue = escapeHtml(databaseRowEditorValue(value, kind));
  let control;
  if (kind === 'json') control = `<textarea id="${controlId}" data-database-row-value rows="4" ${included ? '' : 'disabled'}>${escapedValue}</textarea>`;
  else if (kind === 'boolean') control = `<select id="${controlId}" data-database-row-value ${included && !nullValue ? '' : 'disabled'}><option value="true" ${value === true ? 'selected' : ''}>True</option><option value="false" ${value === false ? 'selected' : ''}>False</option></select>`;
  else control = `<input id="${controlId}" data-database-row-value type="text" ${kind === 'number' ? 'inputmode="decimal"' : ''} value="${escapedValue}" ${included && !nullValue && !primaryKey && !binary ? '' : 'disabled'}>`;
  const inclusion = primaryKey
    ? '<span class="database-row-field-lock">Primary key</span>'
    : binary
      ? '<span class="database-row-field-lock">Read only</span>'
      : `<label class="database-row-field-option"><input type="checkbox" data-database-row-include ${included ? 'checked' : ''}> Include</label>`;
  return `<div class="database-row-field" data-database-row-column="${escapeHtml(column.name)}" data-database-row-kind="${kind}">
    <div class="database-row-field-heading"><label for="${controlId}"><strong>${escapeHtml(column.name)}</strong><small>${escapeHtml(column.dataType || 'unknown')}${column.nullable ? '' : ' - required'}</small></label>${inclusion}</div>
    <div class="database-row-field-control">${control}<label class="database-row-null${column.nullable && !primaryKey && !binary ? '' : ' hidden'}"><input type="checkbox" data-database-row-null ${nullValue && included ? 'checked' : ''} ${included ? '' : 'disabled'}> NULL</label></div>
  </div>`;
}

function openDatabaseRowEditor(action) {
  const capability = databaseRowCapability();
  const allowed = action === 'update' ? capability.edit : capability.insert;
  if (!allowed.enabled) return;
  const rowIndex = action === 'update' ? capability.selectedRows[0] : null;
  state.databaseManager.rowMutation.editor = { action, context: capability.context, rowIndex };
  els.databaseRowEditorTitle.textContent = action === 'update' ? 'Edit row' : 'Insert row';
  els.databaseRowEditorContext.textContent = `${capability.profile.name} - ${capability.context.schema}.${capability.context.table}`;
  els.databaseRowEditorSubmitLabel.textContent = action === 'update' ? 'Save changes' : 'Insert row';
  els.databaseRowEditorFields.innerHTML = capability.context.columns.map((column, index) => databaseRowEditorField(
    column,
    index,
    action,
    rowIndex === null ? undefined : databaseRowResultValue(capability.result, rowIndex, column.name)
  )).join('');
  els.databaseRowEditorError.classList.add('hidden');
  setModalVisible(true, els.databaseRowEditorModal);
  requestAnimationFrame(() => els.databaseRowEditorFields.querySelector('input:not(:disabled), textarea:not(:disabled), select:not(:disabled)')?.focus());
}

function closeDatabaseRowEditor() {
  if (state.databaseManager.rowMutation.running) return;
  state.databaseManager.rowMutation.editor = null;
  setModalVisible(false, els.databaseRowEditorModal);
}

function syncDatabaseRowEditorField(field) {
  const included = field.querySelector('[data-database-row-include]')?.checked !== false;
  const nullInput = field.querySelector('[data-database-row-null]');
  if (nullInput) nullInput.disabled = !included;
  const value = field.querySelector('[data-database-row-value]');
  if (value) value.disabled = !included || Boolean(nullInput?.checked);
}

function collectDatabaseRowEditorValues() {
  const values = {};
  for (const field of els.databaseRowEditorFields.querySelectorAll('[data-database-row-column]')) {
    const include = field.querySelector('[data-database-row-include]');
    if (!include || !include.checked) continue;
    const name = field.dataset.databaseRowColumn;
    if (field.querySelector('[data-database-row-null]')?.checked) {
      values[name] = null;
      continue;
    }
    const kind = field.dataset.databaseRowKind;
    const raw = field.querySelector('[data-database-row-value]').value;
    if (kind === 'json') {
      try { values[name] = JSON.parse(raw); } catch { throw new Error(`${name} must contain valid JSON.`); }
    } else if (kind === 'boolean') values[name] = raw === 'true';
    else if (kind === 'number') {
      const numeric = Number(raw);
      if (!raw.trim() || !Number.isFinite(numeric) || (/int|serial/i.test(field.querySelector('small')?.textContent || '') && !Number.isSafeInteger(numeric))) throw new Error(`${name} must be a safe numeric value.`);
      values[name] = numeric;
    } else values[name] = raw;
  }
  if (!Object.keys(values).length) throw new Error('Include at least one column.');
  return values;
}

function databaseRowKey(context, result, rowIndex) {
  const key = {};
  for (const name of context.primaryKeyColumns) key[name] = databaseRowResultValue(result, rowIndex, name);
  return key;
}

function requestDatabaseRowApproval(error, payload, profile, summary, options = {}) {
  return requestDatabaseQueryApproval(error, { ...payload, query: summary }, profile, options);
}

async function invokeDatabaseRowMutation(payload, profile, summary) {
  try {
    return await window.deployerx.mutateDatabaseRows(payload);
  } catch (error) {
    if (!['DATABASE_MANAGER_QUERY_CONFIRMATION_REQUIRED', 'DATABASE_MANAGER_QUERY_TYPED_CONFIRMATION_REQUIRED'].includes(error.code)) throw error;
    const approval = await requestDatabaseRowApproval(error, payload, profile, summary, { runLabel: 'Save row' });
    if (!approval) return null;
    return window.deployerx.mutateDatabaseRows({ ...payload, approval });
  }
}

async function refreshDatabaseTableAfterMutation() {
  await executeDatabaseQuery({ page: state.databaseManager.query.page, reuseLast: true });
  await loadDatabaseSchema({ force: true });
}

async function saveDatabaseRow(event) {
  event.preventDefault();
  const editor = state.databaseManager.rowMutation.editor;
  const capability = databaseRowCapability();
  if (!editor || state.databaseManager.rowMutation.running || editor.context !== capability.context) return;
  els.databaseRowEditorError.classList.add('hidden');
  let values;
  try { values = collectDatabaseRowEditorValues(); } catch (error) {
    els.databaseRowEditorError.textContent = error.message;
    els.databaseRowEditorError.classList.remove('hidden');
    return;
  }
  const payload = {
    requestId: `dbr_${window.crypto.randomUUID()}`,
    profileId: editor.context.profileId,
    action: editor.action === 'update' ? 'update' : 'insert',
    schema: editor.context.schema,
    table: editor.context.table,
    values
  };
  if (payload.action === 'update') payload.key = databaseRowKey(editor.context, capability.result, editor.rowIndex);
  state.databaseManager.rowMutation.running = true;
  els.databaseRowEditorSubmitButton.disabled = true;
  updateDatabaseQueryControls();
  try {
    const result = await invokeDatabaseRowMutation(payload, capability.profile, `${payload.action.toUpperCase()} row in ${editor.context.schema}.${editor.context.table}`);
    if (!result) return;
    state.databaseManager.rowMutation.editor = null;
    setModalVisible(false, els.databaseRowEditorModal);
    await refreshDatabaseTableAfterMutation();
    showToast(`${payload.action === 'insert' ? 'Row inserted' : 'Row updated'}.`);
  } catch (error) {
    els.databaseRowEditorError.textContent = error.message || 'Could not save the row.';
    els.databaseRowEditorError.classList.remove('hidden');
  } finally {
    state.databaseManager.rowMutation.running = false;
    els.databaseRowEditorSubmitButton.disabled = false;
    updateDatabaseQueryControls();
  }
}

async function deleteSelectedDatabaseRows() {
  const capability = databaseRowCapability();
  if (!capability.delete.enabled || state.databaseManager.rowMutation.running) return;
  const count = capability.selectedRows.length;
  const payload = {
    requestId: `dbr_${window.crypto.randomUUID()}`,
    profileId: capability.context.profileId,
    action: 'delete',
    schema: capability.context.schema,
    table: capability.context.table,
    keys: capability.selectedRows.map((rowIndex) => databaseRowKey(capability.context, capability.result, rowIndex))
  };
  const approval = await requestDatabaseRowApproval(
    { code: 'DATABASE_MANAGER_QUERY_CONFIRMATION_REQUIRED', details: { classification: 'destructive', typedConfirmationRequired: false } },
    payload,
    capability.profile,
    `DELETE ${count} selected row${count === 1 ? '' : 's'} from ${capability.context.schema}.${capability.context.table}`,
    { title: `Delete ${count} row${count === 1 ? '' : 's'}?`, runLabel: 'Delete rows' }
  );
  if (!approval) return;
  state.databaseManager.rowMutation.running = true;
  updateDatabaseQueryControls();
  try {
    const result = await window.deployerx.mutateDatabaseRows({ ...payload, approval });
    if (!result) return;
    await refreshDatabaseTableAfterMutation();
    showToast(`${count} row${count === 1 ? '' : 's'} deleted.`);
  } catch (error) {
    showAlert(error.message || 'Could not delete the selected rows.');
  } finally {
    state.databaseManager.rowMutation.running = false;
    updateDatabaseQueryControls();
  }
}

function updateDatabaseQueryControls() {
  const running = state.databaseManager.query.running || state.databaseManager.rowMutation.running;
  const runnable = Boolean(selectedDatabaseQueryProfile() && databaseQueryEditorValue().trim());
  const selectedQuery = selectedDatabaseQueryText();
  els.databaseQueryRunButton.disabled = running || !runnable;
  els.databaseQuerySaveButton.disabled = running || !runnable;
  els.databaseQueryRunAllButton.disabled = running || !runnable;
  els.databaseQueryRunAllButton.classList.toggle('hidden', !selectedQuery);
  els.databaseQueryRunLabel.textContent = selectedQuery ? 'Run selection' : 'Run';
  els.databaseQueryCancelButton.classList.toggle('hidden', !running || state.databaseManager.query.awaitingApproval);
  els.databaseQueryProfile.disabled = IS_DATABASE_ACCESS_WINDOW || running || !(state.databaseManager.profiles || []).length;
  els.databaseQueryPageSize.disabled = running;
  setDatabaseQueryEditorReadOnly(running);
  els.databaseQueryFormatButton.disabled = running || !databaseQueryEditorValue().trim();
  els.databaseQueryExplainButton.disabled = running || !runnable;
  els.databaseQueryImportButton.disabled = running || !Boolean(selectedDatabaseQueryProfile());
  els.databaseQueryDumpButton.disabled = running || !Boolean(selectedDatabaseQueryProfile());
  els.databaseQueryNewTabButton.disabled = running || ensureDatabaseQueryTabs().tabs.length >= window.DatabaseQueryTabs.MAX_QUERY_TABS;
  const selectedResult = selectedDatabaseQueryResult();
  const exportable = Boolean(selectedResult?.columns?.length);
  els.databaseQueryResultSet.disabled = running;
  els.databaseQueryCopyResultsButton.disabled = running || !exportable;
  els.databaseQueryInspectButton.disabled = running || !state.databaseManager.query.resultSelection.cell;
  els.databaseQueryResultExportFormat.disabled = running || !exportable;
  els.databaseQueryExportResultsButton.disabled = running || !exportable;
  const exportLabel = databaseQuerySupportsFullExport() ? 'Export all query rows' : state.databaseManager.query.resultSelection.selectedRows.length ? 'Export selected rows' : 'Export current result page';
  els.databaseQueryExportResultsButton.title = exportLabel;
  els.databaseQueryExportResultsButton.setAttribute('aria-label', exportLabel);
  updateDatabaseRowControls();
  const pagination = databaseQueryExecutionResults().length === 1 ? selectedResult?.pagination : null;
  if (pagination) {
    els.databaseQueryPreviousPage.disabled = running || pagination.page <= 1;
    els.databaseQueryNextPage.disabled = running || !pagination.hasMore;
  }
}

function handleDatabaseQueryEditorInput() {
  const tab = activeDatabaseQueryTab();
  if (!tab) return;
  const wasDirty = tab.dirty;
  try {
    captureActiveDatabaseQueryTab({ dirty: true });
    els.databaseQueryError.classList.add('hidden');
  } catch (error) {
    setDatabaseQueryEditorValue(tab.query);
    setDatabaseQueryEditorSelection(tab.selectionStart, tab.selectionEnd);
    els.databaseQueryError.textContent = error.message || 'The query is too large for an editor tab.';
    els.databaseQueryError.classList.remove('hidden');
  }
  if (!wasDirty) renderDatabaseQueryTabs();
  state.databaseManager.query.tableContext = null;
  updateDatabaseQueryControls();
}

function handleDatabaseQueryEditorSelection() {
  try { captureActiveDatabaseQueryTab(); } catch {}
  updateDatabaseQueryControls();
}

function selectedDatabaseQueryText() {
  const { start, end } = databaseQueryEditorSelection();
  if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) return '';
  return databaseQueryEditorValue().slice(start, end).trim();
}

function databaseQueryCellText(value) {
  if (value === null) return 'NULL';
  if (value && typeof value === 'object' && value.type === 'binary') return `Binary (${Number(value.byteLength) || 0} bytes)`;
  if (value && typeof value === 'object') {
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return String(value);
}

function resetDatabaseQueryResultSelection() {
  state.databaseManager.query.resultSelection = { selectedRows: [], cell: null };
  databaseQueryInspectedValue = null;
  setModalVisible(false, els.databaseQueryInspectorModal);
}

function databaseQuerySelectionStatus(result = selectedDatabaseQueryResult()) {
  const rows = result?.rows || [];
  const selectedCount = state.databaseManager.query.resultSelection.selectedRows.length;
  const base = `${rows.length} row${rows.length === 1 ? '' : 's'}`;
  els.databaseQueryStatus.textContent = selectedCount ? `${base} - ${selectedCount} selected` : base;
}

function openDatabaseQueryValueInspector() {
  const result = selectedDatabaseQueryResult();
  const selection = state.databaseManager.query.resultSelection.cell;
  if (!result || !selection) return;
  const value = result.rows?.[selection.row]?.[selection.column];
  const column = result.columns?.[selection.column];
  const inspected = window.DatabaseResultGrid.inspectValue(value);
  databaseQueryInspectedValue = inspected;
  els.databaseQueryInspectorTitle.textContent = column?.name || 'Inspect value';
  els.databaseQueryInspectorMeta.textContent = `Row ${selection.row + 1}${column?.dataType ? ` - ${column.dataType}` : ''}`;
  els.databaseQueryInspectorType.textContent = `${inspected.label}${inspected.byteLength ? ` - ${inspected.byteLength} bytes` : ''}`;
  els.databaseQueryInspectorValue.textContent = inspected.formatted;
  setModalVisible(true, els.databaseQueryInspectorModal);
  requestAnimationFrame(() => els.databaseQueryInspectorCloseButton.focus());
}

function closeDatabaseQueryValueInspector() {
  setModalVisible(false, els.databaseQueryInspectorModal);
}

async function copyDatabaseQueryInspectedValue() {
  if (!databaseQueryInspectedValue) return;
  await navigator.clipboard.writeText(databaseQueryInspectedValue.formatted);
  showToast('Selected value copied.');
}

function updateDatabaseQueryResultSelection({ rowIndex, columnIndex = null, event }) {
  const result = selectedDatabaseQueryResult();
  if (!result) return;
  const current = state.databaseManager.query.resultSelection;
  let selectedRows;
  if (event?.shiftKey && current.selectedRows.length) {
    const anchor = current.selectedRows[current.selectedRows.length - 1];
    const start = Math.min(anchor, rowIndex);
    const end = Math.max(anchor, rowIndex);
    selectedRows = Array.from({ length: end - start + 1 }, (_item, offset) => start + offset);
  } else if (event?.ctrlKey || event?.metaKey) {
    const rows = new Set(current.selectedRows);
    if (rows.has(rowIndex)) rows.delete(rowIndex);
    else rows.add(rowIndex);
    selectedRows = [...rows];
  } else {
    selectedRows = [rowIndex];
  }
  state.databaseManager.query.resultSelection = window.DatabaseResultGrid.normalizeSelection({
    selectedRows,
    cell: Number.isInteger(columnIndex) ? { row: rowIndex, column: columnIndex } : current.cell
  }, result.rows.length, result.columns.length);
  databaseQueryResultGrid?.setSelection(state.databaseManager.query.resultSelection);
  databaseQuerySelectionStatus(result);
  updateDatabaseQueryControls();
  if (event?.detail >= 2 && Number.isInteger(columnIndex)) openDatabaseQueryValueInspector();
}

function mountDatabaseQueryResultGrid(result) {
  databaseQueryResultGrid?.destroy();
  databaseQueryResultGrid = window.DatabaseResultGrid.createVirtualizedGrid({
    container: els.databaseQueryResults,
    columns: result.columns,
    rows: result.rows,
    selection: state.databaseManager.query.resultSelection,
    renderCell: ({ inspected }) => ({
      text: inspected.display,
      title: ['json', 'binary'].includes(inspected.kind) ? `${inspected.label} value` : ''
    }),
    onRowClick: ({ rowIndex, event }) => updateDatabaseQueryResultSelection({ rowIndex, event }),
    onCellClick: ({ rowIndex, columnIndex, event }) => updateDatabaseQueryResultSelection({ rowIndex, columnIndex, event })
  });
}

function planChildValue(value) {
  if (!value || typeof value !== 'object') return [];
  const children = [];
  for (const key of ['Plans', 'plans', 'query_block', 'nested_loop', 'grouping_operation', 'ordering_operation', 'table', 'attached_subqueries', 'subqueries']) {
    if (value[key] !== undefined) children.push([key, value[key]]);
  }
  return children;
}

function renderDatabaseQueryPlan(plan) {
  els.databaseQueryPlan.replaceChildren();
  if (plan === null || plan === undefined) {
    els.databaseQueryPlan.classList.add('hidden');
    return;
  }
  const heading = document.createElement('div');
  heading.className = 'database-query-plan-heading';
  heading.textContent = 'Execution plan';
  els.databaseQueryPlan.appendChild(heading);
  const list = document.createElement('ul');
  list.className = 'database-query-plan-tree';
  const renderNode = (parent, value, title, depth = 0) => {
    if (depth > 20) return;
    if (Array.isArray(value)) {
      value.slice(0, 2000).forEach((item, index) => renderNode(parent, item, `${title} ${index + 1}`, depth));
      return;
    }
    const item = document.createElement('li');
    item.className = 'database-query-plan-node';
    const label = document.createElement('strong');
    let nodeTitle = title;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      nodeTitle = value['Node Type'] || value.nodeType || value.operation || value.detail || value.table_name || value.access_type || title;
    }
    label.textContent = String(nodeTitle || 'Plan step').slice(0, 240);
    item.appendChild(label);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const details = Object.entries(value).filter(([key, entry]) => !planChildValue(value).some(([childKey]) => childKey === key) && (entry === null || ['string', 'number', 'boolean'].includes(typeof entry))).slice(0, 12);
      if (details.length) {
        const meta = document.createElement('small');
        meta.textContent = details.map(([key, entry]) => `${key}: ${String(entry)}`).join(' - ').slice(0, 1000);
        item.appendChild(meta);
      }
      const children = planChildValue(value);
      if (children.length) {
        const childList = document.createElement('ul');
        childList.className = 'database-query-plan-tree';
        children.forEach(([key, entry]) => {
          renderNode(childList, entry, key, depth + 1);
        });
        item.appendChild(childList);
      }
    } else if (value !== null && value !== undefined) {
      const meta = document.createElement('small');
      meta.textContent = String(value).slice(0, 1000);
      item.appendChild(meta);
    }
    parent.appendChild(item);
  };
  renderNode(list, plan, 'Plan');
  els.databaseQueryPlan.appendChild(list);
  els.databaseQueryPlan.classList.remove('hidden');
}

function databaseQueryExecutionResults(execution = state.databaseManager.query.execution) {
  if (!execution?.result) return [];
  return [execution.result, ...(execution.result.additionalResults || [])];
}

function selectedDatabaseQueryResult() {
  const results = databaseQueryExecutionResults();
  return results[state.databaseManager.query.resultIndex] || results[0] || null;
}

function selectedDatabaseQueryTransferResult() {
  const result = selectedDatabaseQueryResult();
  if (!result) return null;
  const selectedRows = state.databaseManager.query.resultSelection.selectedRows;
  if (!selectedRows.length) return result;
  return {
    ...result,
    rows: selectedRows.map((rowIndex) => result.rows[rowIndex]).filter(Boolean),
    pagination: null,
    additionalResults: []
  };
}

function databaseQuerySupportsFullExport() {
  const execution = state.databaseManager.query.execution;
  const previous = state.databaseManager.query.lastRequest;
  return Boolean(
    execution?.classification === 'read'
    && execution.statementCount === 1
    && String(execution.requestId || '').startsWith('dbq_')
    && previous?.profileId
    && previous?.query
    && state.databaseManager.query.resultSelection.selectedRows.length === 0
  );
}

async function copyDatabaseQueryResults() {
  const result = selectedDatabaseQueryTransferResult();
  if (!result?.columns?.length) return;
  const serialized = await window.deployerx.serializeDatabaseQueryResults({ format: 'tsv', result });
  await window.deployerx.writeClipboard(serialized.content);
  const selected = state.databaseManager.query.resultSelection.selectedRows.length > 0;
  showToast(`Copied ${result.rows.length} ${selected ? 'selected ' : ''}row${result.rows.length === 1 ? '' : 's'}.`);
}

async function exportDatabaseQueryResults() {
  const sourceResult = selectedDatabaseQueryResult();
  const result = selectedDatabaseQueryTransferResult();
  const previous = state.databaseManager.query.lastRequest;
  const profile = state.databaseManager.profiles.find((item) => item.id === previous?.profileId) || selectedDatabaseQueryProfile();
  if (!profile || !result?.columns?.length) return;
  const format = els.databaseQueryResultExportFormat.value === 'json' ? 'json' : 'csv';
  const page = sourceResult?.pagination?.page || 1;
  const statement = databaseQueryExecutionResults().length > 1 ? `-statement-${state.databaseManager.query.resultIndex + 1}` : '';
  const selected = state.databaseManager.query.resultSelection.selectedRows.length ? '-selected' : '';
  if (databaseQuerySupportsFullExport()) {
    const requestId = `dbe_${window.crypto.randomUUID()}`;
    state.databaseManager.query.requestId = requestId;
    setDatabaseQueryRunning(true);
    els.databaseQueryStatus.textContent = 'Exporting';
    try {
      const exported = await window.deployerx.exportDatabaseQuery({
        requestId,
        profileId: previous.profileId,
        query: previous.query,
        pageSize: Number(els.databaseQueryPageSize.value) || 100,
        format,
        suggestedName: `${profile.name}-all-rows`
      });
      if (exported.cancelled) els.databaseQueryStatus.textContent = 'Ready';
      else {
        els.databaseQueryStatus.textContent = `Exported ${exported.rowCount.toLocaleString()} rows`;
        showToast(`${exported.displayName} exported.`);
      }
    } finally {
      state.databaseManager.query.requestId = '';
      setDatabaseQueryRunning(false);
    }
    return;
  }
  const exported = await window.deployerx.exportDatabaseQueryResults({ format, result, suggestedName: `${profile.name}${statement}${selected}-page-${page}` });
  if (!exported.cancelled) showToast(`${exported.displayName} exported.`);
}

function renderDatabaseQueryExecution(execution, { capture = true } = {}) {
  databaseQueryResultGrid?.destroy();
  databaseQueryResultGrid = null;
  resetDatabaseQueryResultSelection();
  state.databaseManager.query.execution = execution;
  const results = databaseQueryExecutionResults(execution);
  state.databaseManager.query.resultIndex = Math.min(Math.max(state.databaseManager.query.resultIndex, 0), Math.max(results.length - 1, 0));
  const result = results[state.databaseManager.query.resultIndex] || null;
  els.databaseQueryResultSet.classList.toggle('hidden', results.length <= 1);
  els.databaseQueryResultSet.innerHTML = results.map((_item, index) => `<option value="${index}">Statement ${index + 1}</option>`).join('');
  els.databaseQueryResultSet.value = String(state.databaseManager.query.resultIndex);
  els.databaseQueryError.classList.add('hidden');
  if (!result) {
    renderDatabaseQueryPlan(null);
    els.databaseQueryResults.innerHTML = '';
    els.databaseQueryResults.classList.add('hidden');
    els.databaseQueryEmpty.classList.remove('hidden');
    els.databaseQueryEmpty.textContent = 'No results';
    els.databaseQueryPagination.classList.add('hidden');
    els.databaseQueryStatus.textContent = 'Ready';
    els.databaseQueryTiming.textContent = '';
    state.databaseManager.query.resultIndex = 0;
    if (capture) captureActiveDatabaseQueryTab();
    return;
  }
  const columns = result.columns || [];
  const rows = result.rows || [];
  renderDatabaseQueryPlan(result.plan);
  els.databaseQueryStatus.textContent = columns.length ? `${rows.length} row${rows.length === 1 ? '' : 's'}` : `${result.affectedRows || 0} row${result.affectedRows === 1 ? '' : 's'} affected`;
  els.databaseQueryTiming.textContent = `${Math.round(Number(result.executionTimeMs) || 0)} ms`;
  if (columns.length) {
    mountDatabaseQueryResultGrid(result);
    els.databaseQueryResults.classList.remove('hidden');
    els.databaseQueryEmpty.classList.add('hidden');
  } else {
    els.databaseQueryResults.innerHTML = '';
    els.databaseQueryResults.classList.add('hidden');
    els.databaseQueryEmpty.classList.remove('hidden');
    els.databaseQueryEmpty.textContent = result.affectedRows ? `${result.affectedRows} rows affected` : 'Statement completed';
  }
  const pagination = results.length === 1 ? result.pagination : null;
  els.databaseQueryPagination.classList.toggle('hidden', !pagination);
  if (pagination) {
    state.databaseManager.query.page = pagination.page;
    els.databaseQueryPageLabel.textContent = `Page ${pagination.page}`;
    els.databaseQueryPreviousPage.disabled = state.databaseManager.query.running || pagination.page <= 1;
    els.databaseQueryNextPage.disabled = state.databaseManager.query.running || !pagination.hasMore;
  }
  if (capture) captureActiveDatabaseQueryTab();
}

function setDatabaseQueryRunning(running) {
  state.databaseManager.query.running = running;
  if (running) {
    els.databaseQueryStatus.textContent = 'Running';
    els.databaseQueryTiming.textContent = '';
    els.databaseQueryError.classList.add('hidden');
  }
  updateDatabaseQueryControls();
  renderDatabaseQueryTabs();
}

function closeDatabaseQueryApproval(approval = null) {
  setModalVisible(false, els.databaseQueryApprovalModal);
  if (!databaseQueryApprovalResolve) return;
  const resolve = databaseQueryApprovalResolve;
  databaseQueryApprovalResolve = null;
  resolve(approval);
  databaseQueryApprovalMode = 'query';
}

function requestDatabaseQueryApproval(error, payload, profile, options = {}) {
  if (databaseQueryApprovalResolve) closeDatabaseQueryApproval(null);
  const batch = error.code === 'DATABASE_MANAGER_BATCH_REQUIRED';
  const statementCount = Math.max(2, Number(error.details?.statementCount) || 2);
  const policyClassification = String(error.details?.classification || 'change');
  const classification = batch ? `${statementCount} statements` : policyClassification;
  const risky = !batch || ['mutation', 'destructive', 'unknown'].includes(policyClassification);
  const typed = !batch && error.details?.typedConfirmationRequired === true;
  databaseQueryApprovalMode = batch ? 'batch' : 'query';
  els.databaseQueryApprovalTitle.textContent = options.title || (batch ? 'Run SQL batch' : profile.environment === 'production' ? 'Confirm production change' : 'Confirm query');
  els.databaseQueryApprovalProfile.textContent = profile.name;
  els.databaseQueryApprovalClassification.textContent = classification;
  els.databaseQueryApprovalClassification.className = `database-query-classification ${batch ? 'batch' : classification}`;
  els.databaseQueryApprovalSql.textContent = payload.query.slice(0, 4000);
  els.databaseQueryApprovalTypedField.classList.toggle('hidden', !typed);
  els.databaseQueryApprovalTypedName.value = '';
  els.databaseQueryApprovalTypedName.placeholder = typed ? profile.name : '';
  els.databaseQueryApprovalError.classList.add('hidden');
  els.databaseQueryApprovalRunButton.classList.toggle('danger', risky);
  els.databaseQueryApprovalRunLabel.textContent = options.runLabel || (batch ? 'Run batch' : 'Run query');
  setModalVisible(true, els.databaseQueryApprovalModal);
  requestAnimationFrame(() => (typed ? els.databaseQueryApprovalTypedName : els.databaseQueryApprovalRunButton).focus());
  return new Promise((resolve) => { databaseQueryApprovalResolve = resolve; });
}

async function invokeDatabaseQuery(payload, profile) {
  try {
    return await window.deployerx.executeDatabaseQuery(payload);
  } catch (error) {
    const batchRequired = error.code === 'DATABASE_MANAGER_BATCH_REQUIRED';
    if (!['DATABASE_MANAGER_BATCH_REQUIRED', 'DATABASE_MANAGER_QUERY_CONFIRMATION_REQUIRED', 'DATABASE_MANAGER_QUERY_TYPED_CONFIRMATION_REQUIRED'].includes(error.code)) throw error;
    state.databaseManager.query.awaitingApproval = true;
    updateDatabaseQueryControls();
    const approval = await requestDatabaseQueryApproval(error, payload, profile);
    state.databaseManager.query.awaitingApproval = false;
    updateDatabaseQueryControls();
    if (!approval) return null;
    if (batchRequired) return invokeDatabaseQuery({ ...payload, batch: true, approval }, profile);
    return window.deployerx.executeDatabaseQuery({ ...payload, approval });
  }
}

async function executeDatabaseQuery({ page = 1, reuseLast = false, mode = 'selection-or-all', tableContext = null } = {}) {
  if (state.databaseManager.query.running) return;
  let profile = selectedDatabaseQueryProfile();
  const previous = state.databaseManager.query.lastRequest;
  const query = reuseLast
    ? previous?.query
    : mode === 'all'
      ? databaseQueryEditorValue().trim()
      : selectedDatabaseQueryText() || databaseQueryEditorValue().trim();
  const profileId = reuseLast ? previous?.profileId : profile?.id;
  const effectiveTableContext = reuseLast ? previous?.tableContext || null : tableContext;
  profile = state.databaseManager.profiles.find((item) => item.id === profileId) || profile;
  if (!profile || !query) return;
  if (['file', 'folder'].includes(profile.endpoint?.kind) && !profile.localResource?.bound) {
    const bound = await bindDatabaseProfileLocalResource(profile, els.databaseQueryRunButton);
    if (!bound) return;
    profile = state.databaseManager.profiles.find((item) => item.id === profile.id) || profile;
    els.databaseQueryProfile.value = profile.id;
  }
  const payload = {
    requestId: `dbq_${window.crypto.randomUUID()}`,
    profileId: profile.id,
    query,
    page,
    pageSize: Number(els.databaseQueryPageSize.value) || 100,
    source: 'editor'
  };
  state.databaseManager.query.tableContext = effectiveTableContext;
  state.databaseManager.query.lastRequest = { profileId: profile.id, query, tableContext: effectiveTableContext };
  captureActiveDatabaseQueryTab();
  state.databaseManager.query.requestId = payload.requestId;
  setDatabaseQueryRunning(true);
  try {
    const execution = await invokeDatabaseQuery(payload, profile);
    if (execution) {
      state.databaseManager.query.resultIndex = 0;
      renderDatabaseQueryExecution(execution);
    }
    else {
      els.databaseQueryStatus.textContent = 'Ready';
      els.databaseQueryTiming.textContent = '';
    }
  } catch (error) {
    if (error.code === 'DATABASE_MANAGER_DRIVER_REQUEST_CANCELLED') {
      els.databaseQueryStatus.textContent = 'Cancelled';
      els.databaseQueryTiming.textContent = '';
    } else {
      els.databaseQueryStatus.textContent = 'Failed';
      els.databaseQueryError.textContent = error.message || 'The database query failed.';
      els.databaseQueryError.classList.remove('hidden');
    }
  } finally {
    state.databaseManager.query.requestId = '';
    setDatabaseQueryRunning(false);
    state.databaseManager.queryLibrary.historyLoaded = false;
    if (state.databaseManager.queryLibrary.activeView === 'history') loadDatabaseQueryHistory().catch(() => {});
  }
}

async function explainDatabaseQuery() {
  if (state.databaseManager.query.running) return;
  const profile = selectedDatabaseQueryProfile();
  const query = selectedDatabaseQueryText() || databaseQueryEditorValue().trim();
  if (!profile || !query) return;
  const requestId = `dbx_${window.crypto.randomUUID()}`;
  state.databaseManager.query.requestId = requestId;
  setDatabaseQueryRunning(true);
  try {
    const execution = await window.deployerx.explainDatabaseQuery({ requestId, profileId: profile.id, query });
    if (execution) {
      state.databaseManager.query.lastRequest = { profileId: profile.id, query, tableContext: null };
      state.databaseManager.query.resultIndex = 0;
      renderDatabaseQueryExecution({ requestId, profileId: profile.id, classification: 'read', statementCount: 1, totalExecutionTimeMs: execution.result.executionTimeMs, result: execution.result });
      showToast('Query plan loaded.');
    }
  } catch (error) {
    if (error.code !== 'DATABASE_MANAGER_DRIVER_REQUEST_CANCELLED') showAlert(error.message || 'Could not explain the database query.');
  } finally {
    state.databaseManager.query.requestId = '';
    setDatabaseQueryRunning(false);
  }
}

async function executeDatabaseTransfer(operation) {
  if (state.databaseManager.query.running) return;
  const profile = selectedDatabaseQueryProfile();
  if (!profile) return;
  if (['file', 'folder'].includes(profile.endpoint?.kind) && !profile.localResource?.bound) {
    const bound = await bindDatabaseProfileLocalResource(profile, operation === 'import' ? els.databaseQueryImportButton : els.databaseQueryDumpButton);
    if (!bound) return;
  }
  const payload = { operation, profileId: profile.id };
  try {
    let result;
    try { result = await window.deployerx.executeDatabaseTransfer(payload); }
    catch (error) {
      if (operation !== 'import' || !['DATABASE_MANAGER_QUERY_CONFIRMATION_REQUIRED', 'DATABASE_MANAGER_QUERY_TYPED_CONFIRMATION_REQUIRED'].includes(error.code)) throw error;
      const approval = await requestDatabaseQueryApproval(error, { ...payload, query: `Import a dump into ${profile.name}` }, profile, { title: 'Confirm database import', runLabel: 'Import database' });
      if (!approval) return;
      result = await window.deployerx.executeDatabaseTransfer({ ...payload, approval });
    }
    if (result?.cancelled) return;
    showToast(`${operation === 'import' ? 'Import' : 'Dump'} completed.`);
    if (state.databaseManager.activeTab === 'tasks') loadDatabaseTasks().catch(() => {});
  } catch (error) {
    showAlert(error.message || `Could not ${operation} the database.`);
  }
}

async function cancelDatabaseQuery() {
  const requestId = state.databaseManager.query.requestId;
  if (!requestId) return;
  els.databaseQueryStatus.textContent = 'Cancelling';
  if (requestId.startsWith('dbe_')) {
    await window.deployerx.cancelDatabaseQueryExport(requestId);
    return;
  }
  await window.deployerx.cancelDatabaseQuery(requestId);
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
  try { window.localStorage.setItem(serverMonitoringOrderStorageKey(), JSON.stringify(state.serverMonitoring.order)); } catch {}
}

function serverMonitoringProjects() {
  return state.projects.filter((project) => !isVncServerType(project.serverType));
}

function reconcileServerMonitoringEntries() {
  const projects = serverMonitoringProjects();
  const projectIds = new Set(projects.map((project) => String(project.id)));
  if (!state.serverMonitoring.order.length) {
    try { state.serverMonitoring.order = JSON.parse(window.localStorage.getItem(serverMonitoringOrderStorageKey()) || '[]'); } catch { state.serverMonitoring.order = []; }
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
  const sshConnecting = !terminalSession && Boolean(getTerminalTabs(project.id)?.some((session) => session.sessionId));
  if (!entry.sessionId && terminalSession) entry.status = 'connecting';
  else if (!entry.sessionId) entry.status = sshConnecting ? 'connecting-ssh' : 'ssh-required';
  const sample = entry.sample;
  const cpu = Number(sample?.cpu?.usagePercent);
  const memory = Number(sample?.memory?.usagePercent);
  const volumes = Array.isArray(sample?.storage) ? sample.storage : [];
  const rootVolume = volumes.find((item) => item.mount === '/') || volumes[0];
  const locked = entry.status !== 'live';
  const connectLabel = sshConnecting || ['connecting', 'reconnecting'].includes(entry.status)
    ? 'Connecting...'
    : terminalSession
      ? 'Retry Monitor'
      : 'Connect SSH';
  const card = document.createElement('article');
  card.className = `server-monitoring-card is-${entry.status}${locked ? ' is-locked' : ''}`;
  card.dataset.monitoringProject = String(project.id);
  card.draggable = true;
  card.innerHTML = `
    <header class="server-monitoring-card-header">
      <span class="server-monitoring-card-drag" title="Drag to reorder" aria-hidden="true">&#8942;&#8942;</span>
      <span class="server-monitoring-server-icon">${serverTypeIcon(project.serverType)}</span>
      <span class="server-monitoring-card-identity"><strong>${escapeHtml(project.name || 'Untitled Server')}</strong><small>${escapeHtml(serverHost(project) || 'No host')}:${escapeHtml(project.ssh?.port || 22)}</small></span>
      <span class="server-monitoring-card-status"><i></i>${monitoringStatusLabel(entry.status)}</span>
    </header>
    <div class="server-monitoring-card-body">
      <div class="server-monitoring-card-content">
        ${entry.error ? `<div class="server-monitoring-card-error"><svg class="button-icon" viewBox="0 0 24 24"><use href="#icon-alert"></use></svg>${escapeHtml(entry.error)}</div>` : ''}
        <div class="server-monitoring-card-metrics">
          ${monitoringMetric('CPU', Number.isFinite(cpu) ? `${cpu.toFixed(1)}%` : '--', sample ? `${sample.cpu?.cores || '--'} cores` : 'Waiting for SSH', 'metric-cpu', 'activity', cpu)}
          ${monitoringMetric('Memory', Number.isFinite(memory) ? `${memory.toFixed(1)}%` : '--', sample ? `${monitoringBytes(sample.memory?.usedBytes)} / ${monitoringBytes(sample.memory?.totalBytes)}` : 'Waiting for SSH', 'metric-memory', 'database', memory)}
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
  const savedOrder = new Map(state.sidebarOrder.groups.map((name, index) => [name.toLocaleLowerCase(), index]));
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
      section.innerHTML = `<header class="server-monitoring-group-heading"><h2>${escapeHtml(groupName)}</h2><span>${groupProjects.length} server${groupProjects.length === 1 ? '' : 's'}</span></header><div class="server-monitoring-group-grid"></div>`;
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
  const allConnected = eligibleCount > 0 && liveCount === eligibleCount;
  const bulkAction = monitoring.bulkAction || (allConnected ? 'disconnect' : 'connect');
  els.serverMonitoringStatus.className = `server-monitoring-status ${liveCount ? 'is-live' : connectingCount ? 'is-connecting' : 'is-ssh-required'}`;
  els.serverMonitoringStatus.querySelector('span').textContent = liveCount ? `${liveCount} of ${eligibleCount} live` : connectingCount ? `${connectingCount} connecting` : 'No live servers';
  els.serverMonitoringConnectAllButton.disabled = monitoring.connectingAll || !eligibleCount;
  els.serverMonitoringConnectAllButton.dataset.action = allConnected ? 'disconnect' : 'connect';
  els.serverMonitoringConnectAllButton.classList.toggle('danger', allConnected);
  els.serverMonitoringConnectAllButton.querySelector('use').setAttribute('href', `#icon-${allConnected ? 'power' : 'server'}`);
  const bulkLabel = monitoring.connectingAll
    ? bulkAction === 'disconnect' ? 'Disconnecting...' : 'Connecting...'
    : allConnected ? 'Disconnect All' : 'Connect All';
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
  if (!project || !terminalSession?.sessionId || !terminalSession.connected || isVncServerType(project.serverType)) return false;
  reconcileServerMonitoringEntries();
  const entry = state.serverMonitoring.entries[String(project.id)];
  if (entry.sessionId) return true;
  const sessionId = `monitor_${window.crypto.randomUUID()}`;
  entry.sessionId = sessionId;
  entry.terminalSessionId = terminalSession.sessionId;
  entry.status = 'connecting';
  entry.error = '';
  renderServerMonitoring();
  try {
    const selectedUser = (project.ssh?.users || []).find((user) => user.id === terminalSession.sshUserId) || defaultTerminalUser(project);
    const monitoringProject = structuredClone(project);
    if (selectedUser) monitoringProject.ssh = { ...monitoringProject.ssh, ...selectedUser };
    await window.deployerx.startServerMonitoring({ sessionId, project: monitoringProject });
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
  if (connectedSession) {
    if (options.restart) await stopServerMonitoring(project.id);
    return startServerMonitoringForProject(project, connectedSession);
  }
  const terminalSession = getTerminalTabs(project.id, true)?.find((session) => session.sessionId) || getTerminalSession(project.id, true);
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
    for (const project of projects) {
      const projectId = String(project.id);
      for (const terminalSession of getTerminalTabs(projectId) || []) {
        if (!terminalSession.sessionId) continue;
        try {
          await window.deployerx.stopTerminal(terminalSession.sessionId);
        } catch {}
        removeTerminalSessionRegistration(terminalSession.sessionId);
      }
      state.terminalTabCounters[projectId] = 0;
      const terminalSession = createTerminalTabSession(projectId);
      state.terminalSessions[projectId] = [terminalSession];
      state.activeTerminalTabIds[projectId] = terminalSession.tabId;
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

async function openSidebarProject(projectId) {
  await openProject(projectId);
  if (!isVncServerType(state.activeProject?.serverType)) setProjectTab(state.activeProject?.ssh?.host ? 'ssh' : 'ftp');
}

function openTopSshTerminal() {
  const sshProjects = state.projects.filter((project) => !isVncServerType(project.serverType) && project.ssh?.host);
  const activeProject = sshProjects.find((project) => String(project.id) === String(state.activeProject?.id));
  const project = activeProject
    || sshProjects.find((candidate) => getConnectedTerminalSession(candidate.id))
    || sshProjects.find((candidate) => candidate.pinned)
    || sshProjects[0];
  if (!project) {
    showView('servers');
    showToast('Add an SSH server to open a terminal.');
    return;
  }
  openProject(project.id);
  setProjectTab('ssh');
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
  if (state.currentView === 'dashboard' && dashboardShowsDatabaseManager()) refreshDashboardOperations().catch(() => {});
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
    monitoring.history.push({ cpu: Number(event.sample.cpu?.usagePercent) || 0, memory: Number(event.sample.memory?.usagePercent) || 0, receive: Number(event.sample.network?.receiveBytesPerSecond) || 0, transmit: Number(event.sample.network?.transmitBytesPerSecond) || 0 });
    if (monitoring.history.length > 150) monitoring.history.splice(0, monitoring.history.length - 150);
  }
  scheduleMonitoringPaint(monitoring.projectId, monitoring.status !== previousStatus);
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
  if (view === 'templates') {
    state.settingsTab = 'templates';
    view = 'team';
  }
  const moduleByView = {
    dashboard: 'overview',
    servers: 'hosts',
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
  if (state.setup.mode === 'cloud' && state.teams.activeTeam && requestedModule && !activeWorkspaceCanModule(requestedModule)) {
    const fallbackModule = state.teams.moduleCatalog.find((module) => activeWorkspaceCanModule(module.key));
    view = fallbackModule ? viewByModule[fallbackModule.key] : 'team';
  }
  if (IS_DATABASE_ACCESS_WINDOW && state.setup.complete && state.setup.mode && view !== 'database') {
    view = 'database';
  }
  if (view === 'database' && !IS_DATABASE_ACCESS_WINDOW && !databaseManagerEnabled()) {
    view = 'dashboard';
  }
  if (state.setup.mode === 'cloud' && !state.teams.activeTeamId && !['team', 'profile'].includes(view)) {
    view = 'team';
  }
  state.currentView = view;
  if (view === 'database') {
    setDatabaseManagerTab(state.databaseManager.activeTab);
    if (!IS_DATABASE_ACCESS_WINDOW) {
      loadDatabasePlugins().catch(() => {});
      loadDatabaseProfiles().catch((error) => showAlert(error.message || 'Could not load database profiles.'));
    }
  }
  if (view === 'team') renderSettingsView();
  if (view === 'profile') renderProfileView();
  const isDashboard = view === 'dashboard';
  const isServerMonitoring = view === 'server-monitoring';
  const isServers = view === 'servers';
  const isDatabase = view === 'database';
  const isProject = view === 'project';
  const isSshFile = view === 'ssh-file';
  if (isSshFile && !sshEditorMonacoEditor) initializeSshEditorMonaco();
  const isProfile = view === 'profile';
  const isTeam = view === 'team';
  const isFullPageView = isProfile || isSshFile || isTeam;
  if (!isServerMonitoring && els.appShell?.classList.contains('server-monitoring-fullscreen')) {
    setServerMonitoringFullscreen(false).catch(() => applyServerMonitoringFullscreen(false));
  }
  document.body.classList.toggle('project-view-active', isProject);
  if (isDashboard) startDashboardAutoRefresh();
  else stopDashboardAutoRefresh();
  if (!isProject && !isServerMonitoring) {
    els.projectList?.querySelectorAll('.project-item.active').forEach((item) => {
      item.classList.remove('active');
      item.querySelector('[aria-current]')?.removeAttribute('aria-current');
    });
  }
  els.appShell?.classList.toggle('full-page-view', isFullPageView);
  syncSidebarForView(view);
  els.dashboardView.classList.toggle('hidden', !isDashboard);
  els.serverMonitoringView.classList.toggle('hidden', !isServerMonitoring);
  els.serversView.classList.toggle('hidden', !isServers);
  els.databaseManagerView.classList.toggle('hidden', !isDatabase);
  els.projectView.classList.toggle('hidden', !isProject);
  els.sshFileView.classList.toggle('hidden', !isSshFile);
  els.profileView.classList.toggle('hidden', !isProfile);
  els.teamView.classList.toggle('hidden', !isTeam);
  els.dashboardButton.classList.toggle('active', isDashboard);
  els.serverMonitoringButton.classList.toggle('active', isServerMonitoring);
  els.serversButton.classList.toggle('active', isServers);
  els.topSshButton.classList.toggle('active', isProject && !isRdpProject() && state.activeProjectTab === 'ssh');
  els.teamButton.classList.toggle('active', isTeam);
  els.topDatabasesButton.classList.toggle('active', isDatabase);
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
    els.topSshButton.classList.remove('active');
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
  const isFtp = state.activeProjectTab === 'ftp';
  const isSsh = !isFtp;
  els.topSshButton.classList.toggle('active', isSsh);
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
  if (isFtp) {
    renderFtpBrowser();
    if (!state.ftpLocalLoaded) {
      ensureActiveProjectLocalFtpReady().catch((error) => showAlert(error.message || 'Could not load local files.'));
    }
  } else {
    restoreTerminalInteraction();
  }
}

const databaseModalFocusOrigins = new WeakMap();

function isDatabaseManagerModal(modal) {
  return Boolean(modal?.id?.startsWith('database') && modal.id.endsWith('Modal'));
}

function syncDatabaseManagerModalIsolation() {
  const appShell = document.querySelector('.app-shell');
  if (appShell) appShell.inert = databaseManagerModalEntries().some(([candidate]) => !candidate.classList.contains('hidden'));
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

function setModalVisible(visible, modal) {
  const databaseModal = isDatabaseManagerModal(modal);
  const wasVisible = !modal.classList.contains('hidden');
  if (databaseModal && visible && !wasVisible && document.activeElement instanceof HTMLElement) {
    databaseModalFocusOrigins.set(modal, document.activeElement);
  }
  modal.classList.toggle('hidden', !visible);
  if (!databaseModal) return;
  modal.setAttribute('aria-hidden', String(!visible));
  syncDatabaseManagerModalIsolation();
  if (!visible && wasVisible) {
    const focusOrigin = databaseModalFocusOrigins.get(modal);
    databaseModalFocusOrigins.delete(modal);
    requestAnimationFrame(() => {
      const anotherDatabaseModal = databaseManagerModalEntries().some(([candidate]) => !candidate.classList.contains('hidden'));
      if (!anotherDatabaseModal && focusOrigin?.isConnected && !focusOrigin.hasAttribute('disabled') && focusOrigin.offsetParent !== null) {
        focusOrigin.focus({ preventScroll: true });
      }
    });
  }
}

function databaseManagerModalEntries() {
  return [
    [els.databaseProfileModal, closeDatabaseProfileModal],
    [els.databaseQueryApprovalModal, () => closeDatabaseQueryApproval(null)],
    [els.databaseQueryInspectorModal, closeDatabaseQueryValueInspector],
    [els.databaseRowEditorModal, closeDatabaseRowEditor],
    [els.databaseSchemaActionModal, closeDatabaseSchemaAction],
    [els.databasePrincipalModal, closeDatabasePrincipalAdministration],
    [els.databaseSavedQueryModal, closeDatabaseSavedQueryModal]
  ];
}

function databaseModalFocusableElements(modal) {
  return [...modal.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')]
    .filter((element) => element.offsetParent !== null && element.getAttribute('aria-hidden') !== 'true');
}

document.addEventListener('keydown', (event) => {
  const entry = databaseManagerModalEntries().find(([modal]) => !modal.classList.contains('hidden'));
  if (!entry) return;
  const [modal, close] = entry;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) close();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = databaseModalFocusableElements(modal);
  if (!focusable.length) {
    event.preventDefault();
    return;
  }
  const first = focusable[0];
  const last = focusable.at(-1);
  if (!modal.contains(document.activeElement)) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

function showToast(message, { tone = 'default', duration = 2600 } = {}) {
  if (!els.toast) return;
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
    applyAppUpdateState(update, { toastOnDownloaded: true });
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

async function installAppUpdate() {
  if (!window.deployerx?.installUpdate || pendingActions.has('app:update:install')) return;
  pendingActions.add('app:update:install');
  setButtonLoading(els.appUpdateRestartButton, true);
  try {
    showToast('Restarting DeployerX to install the downloaded update.');
    await window.deployerx.installUpdate();
  } catch (error) {
    showAlert(error.message || 'Could not install the downloaded update.');
  } finally {
    pendingActions.delete('app:update:install');
    setButtonLoading(els.appUpdateRestartButton, false);
    renderAppUpdateCard();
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
  if (normalized.includes('operation not allowed')) return 'Email and password login is not enabled for this app.';
  if (normalized.includes('expired oob code') || normalized.includes('invalid oob code')) {
    return 'That link is no longer valid. Request a new one and try again.';
  }
  if (normalized.includes('token expired') || normalized.includes('invalid id token')) {
    return 'Your session expired. Please login again.';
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
  }
}

function closeConfirmModal(confirmed, { restoreFocus = true } = {}) {
  if (!confirmModalResolve) return;
  const resolve = confirmModalResolve;
  const focusOrigin = confirmModalFocusOrigin;
  confirmModalResolve = null;
  confirmModalFocusOrigin = null;
  moveFocusBeforeHide(els.confirmModal, restoreFocus ? focusOrigin : null);
  setModalVisible(false, els.confirmModal);
  els.confirmModal.setAttribute('aria-hidden', 'true');
  resolve(Boolean(confirmed));
  if (restoreFocus && focusOrigin?.isConnected) {
    requestAnimationFrame(() => focusOrigin.focus({ preventScroll: true }));
  }
}

function confirmDangerousAction(message, detail = '', confirmLabel = 'Confirm') {
  if (confirmModalResolve) closeConfirmModal(false, { restoreFocus: false });

  const normalizedLabel = confirmLabel.toLowerCase();
  const isLogout = /logout|sign out|signout/.test(normalizedLabel);
  els.confirmModalTitle.textContent = message;
  els.confirmModalDetail.textContent = detail;
  els.confirmModalDetail.classList.toggle('hidden', !detail);
  els.confirmModalConfirmLabel.textContent = confirmLabel;
  els.confirmModalEyebrow.textContent = isLogout ? 'Cloud account' : '';
  els.confirmModalEyebrow.classList.toggle('hidden', !isLogout);
  els.confirmModalAccountLabel.textContent = isLogout
    ? state.auth.session?.email || 'Current signed-in account'
    : '';
  els.confirmModalAccount.classList.toggle('hidden', !isLogout);
  els.confirmModal.classList.toggle('account-confirm', isLogout);
  const isDangerous = /delete|remove|prune|logout|sign out|signout|disconnect|revoke|stop/.test(normalizedLabel);
  const iconHref = isLogout
    ? '#icon-log-out'
    : normalizedLabel.includes('disconnect')
      ? '#icon-disconnect'
      : normalizedLabel.includes('delete') || normalizedLabel.includes('prune')
        ? '#icon-trash'
        : /stop|cancel|close terminal/.test(normalizedLabel)
          ? '#icon-stop'
          : isDangerous
            ? '#icon-alert'
            : '#icon-alert';
  els.confirmModal.dataset.tone = isDangerous ? 'danger' : 'default';
  els.confirmModalIconUse.setAttribute('href', iconHref);
  els.confirmModalConfirmIconUse.setAttribute('href', isDangerous ? iconHref : '#icon-check');
  els.confirmModalConfirmButton.classList.toggle('danger', isDangerous);
  els.confirmModalConfirmButton.classList.toggle('solid-danger', isDangerous);
  els.confirmModalConfirmButton.classList.toggle('solid', !isDangerous);
  confirmModalFocusOrigin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  setModalVisible(true, els.confirmModal);
  els.confirmModal.setAttribute('aria-hidden', 'false');
  (isDangerous ? els.confirmModalCancelButton : els.confirmModalConfirmButton).focus();

  return new Promise((resolve) => {
    confirmModalResolve = resolve;
  });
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

function promptForTerminalUser(project, terminalSession) {
  const users = Array.isArray(project?.ssh?.users) ? project.ssh.users.filter((user) => user?.id) : [];
  if (users.length <= 1) return Promise.resolve(users[0] || null);
  if (terminalUserPromptResolve) closeTerminalUserPrompt(null, { restoreFocus: false });

  const preferredId = terminalSession?.sshUserId || project.ssh.defaultUserId || users[0].id;
  state.terminalUserPrompt = { projectId: project.id, users: structuredClone(users) };
  els.terminalUserPromptTitle.textContent = `Choose SSH user for ${project.name || 'this server'}`;
  els.terminalUserPromptDetail.textContent = 'This server has multiple saved users. Choose which account to use for this terminal session.';
  els.terminalUserPromptList.replaceChildren(...users.map((user, index) => {
    const option = document.createElement('label');
    option.className = 'terminal-user-option';
    const authLabel = user.authType === 'key' ? 'SSH key authentication' : 'Password authentication';
    const defaultLabel = user.id === project.ssh.defaultUserId ? ' · Default' : '';
    option.innerHTML = `
      <input type="radio" name="terminal-user" value="${escapeHtml(user.id)}" ${user.id === preferredId ? 'checked' : ''} required />
      <span class="terminal-user-option-copy">
        <strong>${escapeHtml(user.username || `User ${index + 1}`)}</strong>
        <small>${escapeHtml(`${authLabel}${defaultLabel}`)}</small>
      </span>`;
    return option;
  }));

  terminalUserPromptFocusOrigin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  setModalVisible(true, els.terminalUserPromptModal);
  els.terminalUserPromptModal.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => els.terminalUserPromptList.querySelector('input:checked')?.focus());

  return new Promise((resolve) => {
    terminalUserPromptResolve = resolve;
  });
}

function promptForFtpUser(project) {
  const users = Array.isArray(project?.ftp?.users) ? project.ftp.users.filter((user) => user?.id) : [];
  if (users.length <= 1) return Promise.resolve(users[0] || null);
  if (terminalUserPromptResolve) closeTerminalUserPrompt(null, { restoreFocus: false });

  const hasSsh = Boolean(String(project?.ssh?.host || '').trim());
  const preferredId = project.ftp.defaultUserId || users[0].id;
  state.terminalUserPrompt = { projectId: project.id, users: structuredClone(users) };
  els.terminalUserPromptTitle.textContent = `Choose FTP user for ${project.name || 'this server'}`;
  els.terminalUserPromptDetail.textContent = 'This server has multiple saved FTP users. Choose which account to use for this file-transfer session.';
  els.terminalUserPromptList.replaceChildren(...users.map((user, index) => {
    const option = document.createElement('label');
    option.className = 'terminal-user-option';
    const authLabel = user.authType === 'key'
      ? 'Private key authentication'
      : user.authType === 'password'
        ? 'Password authentication'
        : hasSsh ? 'Reuse SSH authentication' : 'No FTP authentication';
    const defaultLabel = user.id === project.ftp.defaultUserId ? ' · Default' : '';
    option.innerHTML = `
      <input type="radio" name="terminal-user" value="${escapeHtml(user.id)}" ${user.id === preferredId ? 'checked' : ''} required />
      <span class="terminal-user-option-copy">
        <strong>${escapeHtml(user.username || (user.authType ? `FTP user ${index + 1}` : hasSsh ? 'Use SSH user' : `FTP user ${index + 1}`))}</strong>
        <small>${escapeHtml(`${authLabel}${defaultLabel}`)}</small>
      </span>`;
    return option;
  }));

  terminalUserPromptFocusOrigin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  setModalVisible(true, els.terminalUserPromptModal);
  els.terminalUserPromptModal.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => els.terminalUserPromptList.querySelector('input:checked')?.focus());

  return new Promise((resolve) => {
    terminalUserPromptResolve = resolve;
  });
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

function closeVariablePrompt(result = null) {
  if (!variablePromptResolve) {
    setModalVisible(false, els.variablePromptModal);
    els.variablePromptList.innerHTML = '';
    state.variablePrompt = null;
    return;
  }

  const resolve = variablePromptResolve;
  variablePromptResolve = null;
  state.variablePrompt = null;
  setModalVisible(false, els.variablePromptModal);
  els.variablePromptList.innerHTML = '';
  resolve(result);
}

function readVariablePromptValues() {
  const values = {};
  for (const input of els.variablePromptList.querySelectorAll('.variable-prompt-value')) {
    const key = normalizeVariableKey(input.dataset.variableName);
    if (!key) continue;
    values[key] = input.value;
  }
  return values;
}

function submitVariablePrompt(event) {
  if (event?.preventDefault) event.preventDefault();

  const inputs = Array.from(els.variablePromptList.querySelectorAll('.variable-prompt-value'));
  const emptyInput = inputs.find((input) => !String(input.value || '').trim());
  if (emptyInput) {
    emptyInput.reportValidity();
    emptyInput.focus();
    return;
  }

  closeVariablePrompt(readVariablePromptValues());
}

function renderVariablePromptFields(project, variableNames) {
  const existingVariables = normalizeVariables(project?.variables);
  els.variablePromptList.innerHTML = '';

  for (const name of variableNames) {
    const row = document.createElement('label');
    row.className = 'field variable-prompt-row';
    row.innerHTML = `
      <span class="variable-prompt-key">{{${escapeHtml(name)}}}</span>
      <input
        class="variable-prompt-value"
        type="text"
        data-variable-name="${escapeHtml(name)}"
        value="${escapeHtml(existingVariables[name] || '')}"
        placeholder="Enter ${escapeHtml(name)}"
        required
      />
    `;
    els.variablePromptList.appendChild(row);
  }
}

function promptForMissingVariables(
  project,
  variableNames,
  {
    title = 'Set script variables',
    detail = 'Enter the missing values to finish this script.',
    confirmLabel = 'Save and continue'
  } = {}
) {
  if (variablePromptResolve) closeVariablePrompt(null);

  const missingVariables = [...new Set((Array.isArray(variableNames) ? variableNames : []).map(String).filter(Boolean))];
  if (!missingVariables.length) return Promise.resolve({});

  state.variablePrompt = {
    projectId: project?.id || '',
    missingVariables
  };
  els.variablePromptTitle.textContent = title;
  els.variablePromptDetail.textContent = detail;
  els.variablePromptSaveLabel.textContent = confirmLabel;
  renderVariablePromptFields(project, missingVariables);
  setModalVisible(true, els.variablePromptModal);

  const firstInput = els.variablePromptList.querySelector('.variable-prompt-value');
  if (firstInput) {
    firstInput.focus();
    firstInput.select();
  }

  return new Promise((resolve) => {
    variablePromptResolve = resolve;
  });
}

async function ensureProjectVariables(
  project,
  commands,
  {
    persist = false,
    title = 'Set script variables',
    detail = 'Enter the missing values to finish this script.',
    confirmLabel = 'Save and continue'
  } = {}
) {
  const missingVariables = missingTemplateVariables(commands, project);
  if (!missingVariables.length) return normalizeProject(project);

  const values = await promptForMissingVariables(project, missingVariables, {
    title,
    detail,
    confirmLabel
  });
  if (!values) return null;

  const nextProject = normalizeProject({
    ...project,
    variables: {
      ...normalizeVariables(project?.variables),
      ...normalizeVariables(values)
    }
  });

  if (!persist) return nextProject;
  return saveProject(nextProject);
}

window.deployerx?.onConfirmationRequest?.(async ({ id, message, detail, confirmLabel }) => {
  const confirmed = await confirmDangerousAction(message, detail, confirmLabel);
  await window.deployerx.resolveConfirmation?.({ id, confirmed });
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

function closeModalAuthTypeMenu({ focusTrigger = false } = {}) {
  els.modalAuthTypeMenu.classList.add('hidden');
  els.modalAuthTypeButton.setAttribute('aria-expanded', 'false');
  if (focusTrigger) els.modalAuthTypeButton.focus();
}

function openModalAuthTypeMenu() {
  els.modalAuthTypeMenu.classList.remove('hidden');
  els.modalAuthTypeButton.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => {
    const selected = els.modalAuthTypeMenu.querySelector('[aria-selected="true"]');
    (selected || els.modalAuthTypeMenu.querySelector('.workspace-switcher-option'))?.focus();
  });
}

function renderModalAuthTypeSelect() {
  const options = Array.from(els.modalAuthType.options);
  const selected = options.find((option) => option.value === els.modalAuthType.value) || options[0];
  if (!selected) return;

  els.modalAuthType.value = selected.value;
  els.modalAuthTypeLabel.textContent = selected.textContent;
  els.modalAuthTypeButton.setAttribute('aria-label', `Authentication: ${selected.textContent}`);
  els.modalAuthTypeMenu.replaceChildren();

  for (const option of options) {
    const optionButton = document.createElement('button');
    const isSelected = option.value === selected.value;
    optionButton.type = 'button';
    optionButton.className = 'workspace-switcher-option';
    optionButton.dataset.authType = option.value;
    optionButton.setAttribute('role', 'option');
    optionButton.setAttribute('aria-selected', String(isSelected));
    optionButton.tabIndex = -1;
    optionButton.innerHTML = `<span>${escapeHtml(option.textContent)}</span>${isSelected ? icon('check') : ''}`;
    els.modalAuthTypeMenu.appendChild(optionButton);
  }

  closeModalAuthTypeMenu();
}

function sidebarCollapsedPreference() {
  try {
    return window.localStorage.getItem('deployerx.sidebarCollapsed') === 'true';
  } catch {
    return false;
  }
}

function renderSidebarToggle(collapsed, { forcedOpen = false } = {}) {
  if (!els.sidebarToggleButton) return;
  const isCollapsed = Boolean(collapsed);
  const label = forcedOpen && isCollapsed
    ? 'Keep sidebar open across views'
    : isCollapsed
      ? 'Expand sidebar'
      : 'Collapse sidebar';
  els.sidebarToggleButton.setAttribute('aria-expanded', String(forcedOpen || !isCollapsed));
  els.sidebarToggleButton.setAttribute('aria-label', label);
  els.sidebarToggleButton.title = label;
  els.sidebarToggleButton.classList.toggle('is-collapsed', isCollapsed);
}

function setSidebarCollapsed(collapsed, { persist = true } = {}) {
  const isCollapsed = Boolean(collapsed);
  els.appShell?.classList.toggle('sidebar-collapsed', isCollapsed);
  renderSidebarToggle(isCollapsed);
  try {
    if (persist) window.localStorage.setItem('deployerx.sidebarCollapsed', String(isCollapsed));
  } catch {}
}

function syncSidebarForView(view = state.currentView) {
  if (els.sidebarToggleButton) els.sidebarToggleButton.disabled = false;
  if (['profile', 'ssh-file', 'team'].includes(view)) {
    setSidebarCollapsed(true, { persist: false });
    return;
  }
  const prefersCollapsed = sidebarCollapsedPreference();
  setSidebarCollapsed(prefersCollapsed, { persist: false });
}

function updateFtpAuthFields() {
  const ftpConfigured = !isRdpModal() && modalHasFtpDetails();
  els.modalFtpPasswordField.classList.remove('hidden');
  els.modalFtpHost.required = false;
  els.modalFtpPort.required = false;
  els.modalFtpUsername.required = false;
  els.modalFtpPassword.required = ftpConfigured;
}

function renderTemplateSelect() {
  els.modalTemplateSelect.innerHTML = '<option value="">No template</option>';
  for (const template of state.templates) {
    const option = document.createElement('option');
    option.value = template.id;
    option.textContent = `${template.name || 'Untitled template'} [${isBuiltInTemplate(template) ? 'Default' : 'Own'}]`;
    els.modalTemplateSelect.appendChild(option);
  }
  renderModalTemplateDropdown();
  renderProjectTemplateSelect();
}

function closeModalTemplateMenu({ focusTrigger = false } = {}) {
  els.modalTemplateMenu.classList.add('hidden');
  els.modalTemplateMenu.classList.remove('opens-up');
  els.modalTemplateMenu.style.removeProperty('--template-menu-space');
  els.modalTemplateButton.setAttribute('aria-expanded', 'false');
  if (focusTrigger) els.modalTemplateButton.focus();
}

function openModalTemplateMenu() {
  const menuSpace = dropdownVerticalSpace(els.modalTemplateButton);
  const spaceBelow = menuSpace.spaceBelow;
  const spaceAbove = menuSpace.spaceAbove;
  const opensUp = spaceBelow < 260 && spaceAbove > spaceBelow;
  const availableSpace = Math.min(280, opensUp ? spaceAbove : spaceBelow);
  els.modalTemplateMenu.classList.toggle('opens-up', opensUp);
  els.modalTemplateMenu.style.setProperty('--template-menu-space', `${availableSpace}px`);
  els.modalTemplateMenu.classList.remove('hidden');
  els.modalTemplateButton.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => {
    const selected = els.modalTemplateMenu.querySelector('[aria-selected="true"]');
    (selected || els.modalTemplateMenu.querySelector('.workspace-switcher-option'))?.focus();
  });
}

function renderModalTemplateDropdown() {
  const options = Array.from(els.modalTemplateSelect.options);
  const selected = options.find((option) => option.value === els.modalTemplateSelect.value) || options[0];
  if (!selected) return;

  els.modalTemplateSelect.value = selected.value;
  els.modalTemplateLabel.textContent = selected.textContent;
  els.modalTemplateButton.title = selected.textContent;
  els.modalTemplateButton.setAttribute('aria-label', `Command template: ${selected.textContent}`);
  els.modalTemplateMenu.replaceChildren();

  for (const option of options) {
    const optionButton = document.createElement('button');
    const isSelected = option.value === selected.value;
    optionButton.type = 'button';
    optionButton.className = 'workspace-switcher-option';
    optionButton.dataset.templateId = option.value;
    optionButton.setAttribute('role', 'option');
    optionButton.setAttribute('aria-selected', String(isSelected));
    optionButton.tabIndex = -1;
    optionButton.innerHTML = `<span>${escapeHtml(option.textContent)}</span>${isSelected ? icon('check') : ''}`;
    els.modalTemplateMenu.appendChild(optionButton);
  }

  closeModalTemplateMenu();
}

function renderProjectTemplateSelect() {
  els.projectTemplateSelect.innerHTML = '<option value="">Server commands</option>';
  for (const template of state.templates) {
    const option = document.createElement('option');
    option.value = template.id;
    option.textContent = `${template.name || 'Untitled template'} [${isBuiltInTemplate(template) ? 'Default' : 'Own'}]`;
    els.projectTemplateSelect.appendChild(option);
  }
  renderProjectTemplateDropdown();
}

function closeProjectTemplateMenu({ focusTrigger = false } = {}) {
  els.projectTemplateMenu.classList.add('hidden');
  els.projectTemplateButton.setAttribute('aria-expanded', 'false');
  if (focusTrigger) els.projectTemplateButton.focus();
}

function openProjectTemplateMenu() {
  els.projectTemplateMenu.classList.remove('hidden');
  els.projectTemplateButton.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => {
    const selected = els.projectTemplateMenu.querySelector('[aria-selected="true"]');
    (selected || els.projectTemplateMenu.querySelector('.workspace-switcher-option'))?.focus();
  });
}

function renderProjectTemplateDropdown() {
  const options = Array.from(els.projectTemplateSelect.options);
  const selected = options.find((option) => option.value === els.projectTemplateSelect.value) || options[0];
  if (!selected) return;

  els.projectTemplateSelect.value = selected.value;
  els.projectTemplateLabel.textContent = selected.textContent;
  els.projectTemplateButton.title = selected.textContent;
  els.projectTemplateButton.setAttribute('aria-label', `Script template: ${selected.textContent}`);
  els.projectTemplateMenu.replaceChildren();

  for (const option of options) {
    const optionButton = document.createElement('button');
    const isSelected = option.value === selected.value;
    optionButton.type = 'button';
    optionButton.className = 'workspace-switcher-option';
    optionButton.dataset.templateId = option.value;
    optionButton.setAttribute('role', 'option');
    optionButton.setAttribute('aria-selected', String(isSelected));
    optionButton.tabIndex = -1;
    optionButton.innerHTML = `<span>${escapeHtml(option.textContent)}</span>${isSelected ? icon('check') : ''}`;
    els.projectTemplateMenu.appendChild(optionButton);
  }

  closeProjectTemplateMenu();
}

function renderTemplateEditorState(template = null) {
  const builtIn = isBuiltInTemplate(template);
  els.deleteTemplateButton.disabled = !template || builtIn;
  els.duplicateTemplateButton.disabled = !template;
  els.templateEditorNote.classList.toggle('hidden', !builtIn);
  els.templateEditorNote.textContent = builtIn
    ? 'Library template: saving your edits creates a custom copy for this workspace. Duplicate also works if you want to keep the original open.'
    : '';
}

function updateTerminalStatus(text, connected = state.terminalConnected) {
  const terminalSession = getTerminalSession();
  if (terminalSession) {
    terminalSession.sessionId = state.activeTerminalSessionId;
    terminalSession.connected = Boolean(connected);
    terminalSession.status = text;
    terminalSession.pendingInput = state.pendingTerminalInput || '';
    terminalSession.outputBuffer = state.terminalOutputBuffer || '';
    terminalSession.rawBuffer = state.terminalRawBuffer || '';
    if (terminalSession.sessionId) state.terminalSessionProjectIds[terminalSession.sessionId] = terminalSession.projectId;
  }
  state.terminalConnected = Boolean(connected);
  els.terminalStatus.textContent = text;
  els.projectView.classList.toggle('terminal-connected', connected);
  els.projectView.classList.toggle(
    'terminal-needs-connect',
    Boolean(state.activeProject && !state.activeTerminalSessionId && !connected)
  );
  els.disconnectTerminalButton.disabled = !state.activeTerminalSessionId;
  els.connectTerminalButton.disabled = Boolean(state.activeTerminalSessionId)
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
    state.terminalRawBuffer = session.rawBuffer || '';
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
  if (isVisibleTerminalSession(session)) writeTerminalOutput(data, session);
}

function fitTerminal() {
  if (els.appShell.classList.contains('hidden') || els.terminal.offsetParent === null) return;
  fitAddon.fit();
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
    if (focus && state.terminalConnected) terminal.focus();
  });
}

function resizeActiveTerminal() {
  if (!state.activeTerminalSessionId) return;
  window.deployerx.resizeTerminal({
    sessionId: state.activeTerminalSessionId,
    cols: terminal.cols,
    rows: terminal.rows
  });
}

async function applySelectedScriptTemplate() {
  if (!state.activeProject) return;

  const template = getTemplateById(els.projectTemplateSelect.value);
  if (!template) {
    els.commands.value = Array.isArray(state.activeProject.commands) ? state.activeProject.commands.join('\n') : '';
    renderProjectTemplateDropdown();
    return;
  }

  let project = state.activeProject;
  try {
    const nextProject = await ensureProjectVariables(project, template.commands || [], {
      persist: true,
      title: `Set variables for ${template.name || 'this template'}`,
      detail: 'This project is missing one or more template values. Enter them once and DeployerX will finish the script for you.',
      confirmLabel: 'Save and apply'
    });
    if (!nextProject) {
      els.projectTemplateSelect.value = '';
      els.commands.value = Array.isArray(state.activeProject.commands) ? state.activeProject.commands.join('\n') : '';
      renderProjectTemplateDropdown();
      return;
    }
    project = normalizeProject(nextProject);
    state.activeProject = structuredClone(project);
    renderDetailsSummary(project);
    renderProjects();
  } catch (error) {
    els.projectTemplateSelect.value = '';
    els.commands.value = Array.isArray(state.activeProject.commands) ? state.activeProject.commands.join('\n') : '';
    renderProjectTemplateDropdown();
    showAlert(error.message || 'Could not save project variables.');
    return;
  }

  const commands = resolveTemplateCommands(template.commands || [], project);
  els.commands.value = Array.isArray(commands) ? commands.join('\n') : '';
}

function renderTemplateVariableSummary(commands) {
  const variables = extractTemplateVariables(commands);
  if (!variables.length) {
    els.templateVariableSummary.innerHTML =
      '<span>No variables detected. Use {{name}} in commands to make a project variable.</span>';
    return;
  }

  els.templateVariableSummary.innerHTML = `
    <span>Server variables used by this template</span>
    <div class="template-variable-tags">
      ${variables.map((name) => `<code>{{${escapeHtml(name)}}}</code>`).join('')}
    </div>
  `;
}

function renderTemplateCategories() {
  const selectedCategory = els.templateCategory.value;
  const selectedDuplicateCategory = els.duplicateTemplateCategory.value;
  els.templateCategory.innerHTML = '<option value="">Select category</option>';
  els.duplicateTemplateCategory.innerHTML = '<option value="">Select category</option>';
  for (const category of templateCategories) {
    const option = document.createElement('option');
    option.value = category;
    option.textContent = category;
    els.templateCategory.appendChild(option);
    els.duplicateTemplateCategory.appendChild(option.cloneNode(true));
  }
  els.templateCategory.value = templateCategories.includes(selectedCategory) ? selectedCategory : '';
  els.duplicateTemplateCategory.value = templateCategories.includes(selectedDuplicateCategory) ? selectedDuplicateCategory : '';

  els.templateCategoryChips.innerHTML = '';
  for (const category of ['All', ...templateCategories]) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `template-category-chip ${state.activeTemplateCategory === category ? 'active' : ''}`;
    chip.textContent = category;
    chip.addEventListener('click', () => {
      state.activeTemplateCategory = category;
      renderTemplateCategories();
      renderTemplates();
    });
    els.templateCategoryChips.appendChild(chip);
  }
}

function setSetupVisibility(visible) {
  els.startupLoader.classList.add('hidden');
  els.setupModal.classList.toggle('hidden', !visible);
  els.appShell.classList.toggle('hidden', visible);
  if (!visible) els.setupModal.classList.remove('auth-mode');
}

function updateAuthMode(mode) {
  state.auth.authMode = mode === 'register' ? 'register' : 'login';
  const isRegister = state.auth.authMode === 'register';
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
  els.authSubmitButton.textContent = isRegister ? 'Create an account' : 'Login';
  els.authFooterText.textContent = isRegister ? 'Already have an account?' : 'Need an account?';
  els.authFooterSwitchButton.textContent = isRegister ? 'Login' : 'Sign Up';
  els.authPassword.autocomplete = isRegister ? 'new-password' : 'current-password';
  els.forgotPasswordButton.classList.toggle('hidden', isRegister);
  resetSecretVisibility(els.authPanel);
}

function applySetupState(setup = {}) {
  if (Object.prototype.hasOwnProperty.call(setup, 'setupComplete')) state.setup.complete = Boolean(setup.setupComplete);
  if (Object.prototype.hasOwnProperty.call(setup, 'mode')) state.setup.mode = setup.mode || '';
  if (Object.prototype.hasOwnProperty.call(setup, 'firebase')) state.setup.firebase = setup.firebase || null;
  if (Object.prototype.hasOwnProperty.call(setup, 'session')) state.auth.session = setup.session || null;
  if (Object.prototype.hasOwnProperty.call(setup, 'activeTeamId')) state.teams.activeTeamId = setup.activeTeamId || '';
  state.teams.unlocked = Boolean(state.teams.activeTeamId);
  renderSidebarWorkspace();
  els.teamButton.classList.remove('hidden');
  renderSettingsView();
}

function reconcileWorkspaceProjectAccess(previousWorkspace = null) {
  if (state.setup.mode !== 'cloud' || !state.teams.activeTeam) return;
  const workspace = state.teams.activeTeam;
  const canViewServers = workspaceAccessCan(workspace, 'server.view');
  const unauthorizedProjects = state.projects.filter((project) => (
    !canViewServers || !workspaceAccessCanServer(workspace, project.id)
  ));
  const lostRemoteAccess = workspaceAccessCan(previousWorkspace, 'server.terminal.open')
    && !workspaceAccessCan(workspace, 'server.terminal.open');
  const projectsToDisconnect = lostRemoteAccess ? [...state.projects] : unauthorizedProjects;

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
  state.teams.teams = Array.isArray(snapshot.teams) ? snapshot.teams : [];
  state.teams.activeTeamId = snapshot.activeTeamId || '';
  state.teams.activeTeam = snapshot.activeTeam || null;
  state.teams.members = Array.isArray(snapshot.members) ? snapshot.members : [];
  state.teams.teamInvites = Array.isArray(snapshot.teamInvites) ? snapshot.teamInvites : [];
  state.teams.invites = Array.isArray(snapshot.invites) ? snapshot.invites : [];
  state.teams.permissionCatalog = Array.isArray(snapshot.permissionCatalog) ? snapshot.permissionCatalog : [];
  state.teams.moduleCatalog = Array.isArray(snapshot.moduleCatalog) ? snapshot.moduleCatalog : [];
  state.teams.unlocked = Boolean(state.teams.activeTeamId);
  state.teams.cloudError = snapshot.cloudError || '';
  reconcileWorkspaceProjectAccess(previousWorkspace);
  renderTopNotificationsMenu();
  renderTeamView();
  applySetupState({ setupComplete: state.setup.complete, mode: state.setup.mode, activeTeamId: state.teams.activeTeamId, session: state.auth.session });
}

function signedInForSettings() {
  return Boolean(state.auth.session && state.setup.mode === 'cloud');
}

function renderBackupHistory() {
  if (!els.backupHistoryList) return;
  const history = state.backupHistory.slice(-6).reverse();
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
}

function setSettingsTab(tab) {
  const availableTabs = ['workspace', 'groups', 'members', 'backup', 'templates', 'integrations', 'theme', 'about'];
  if (databaseManagerEnabled()) availableTabs.push('database');
  state.settingsTab = availableTabs.includes(tab) ? tab : 'workspace';
  renderSettingsView();
}

function renderSettingsView() {
  if (!els.settingsPanels?.length) return;
  syncDatabaseManagerFeatureVisibility();
  const loggedIn = signedInForSettings();
  const session = state.auth.session || {};
  const activeTeam = state.teams.activeTeam;
  const displayName = session.displayName || session.email?.split('@')[0] || 'DeployerX user';
  const initial = (displayName || session.email || 'D').trim().charAt(0).toUpperCase();
  const verified = Boolean(session.emailVerified || session.provider === 'google.com');

  for (const item of els.settingsNavItems) {
    item.classList.toggle('active', item.dataset.settingsTab === state.settingsTab);
  }
  for (const panel of els.settingsPanels) {
    panel.classList.toggle('active', panel.dataset.settingsPanel === state.settingsTab);
  }

  document.querySelectorAll('.gated-settings-panel').forEach((panel) => {
    panel.classList.toggle('settings-locked', !loggedIn);
  });

  if (els.settingsProfileAvatar) els.settingsProfileAvatar.textContent = initial || 'D';
  if (els.topProfileInitial) els.topProfileInitial.textContent = initial || 'D';
  if (els.topProfileButton) els.topProfileButton.title = loggedIn ? displayName : 'Profile';
  if (els.settingsProfileName) els.settingsProfileName.textContent = displayName;
  if (els.settingsProfileEmail) els.settingsProfileEmail.textContent = session.email || 'Offline mode';
  if (els.settingsVerificationStatus) {
    els.settingsVerificationStatus.textContent = verified ? 'Verified' : 'Not verified';
    els.settingsVerificationStatus.classList.toggle('verified', verified);
    els.settingsVerificationStatus.classList.toggle('unverified', !verified);
  }
  if (els.settingsProfileNameInput) els.settingsProfileNameInput.value = displayName;
  if (els.settingsProfileEmailInput) els.settingsProfileEmailInput.value = session.email || '';
  if (els.settingsProfileLogoutButton) els.settingsProfileLogoutButton.disabled = !loggedIn;
  if (els.settingsWorkspaceName) els.settingsWorkspaceName.value = activeTeam?.name || 'DeployerX';
  if (els.aboutAppVersion) els.aboutAppVersion.textContent = `Version ${state.app.version}`;
  if (els.settingsWorkspaceName) els.settingsWorkspaceName.readOnly = Boolean(activeTeam && !activeWorkspaceCan('workspace.settings.update'));
  if (els.deleteWorkspaceButton) {
    els.deleteWorkspaceButton.disabled = !activeTeam || activeTeam.role !== 'owner';
    els.deleteWorkspaceButton.title = activeTeam?.role === 'owner' ? '' : 'Only the workspace owner can delete this workspace.';
  }

  renderAppUpdateCard();
  renderBackupHistory();
  renderServerGroupsSettings();
  renderProfileView();
  if (state.settingsTab === 'integrations') {
    loadMcpIntegration().catch((error) => showAlert(error.message || 'Could not load the MCP integration.'));
  }
  if (state.settingsTab === 'database') loadDatabasePlugins().catch((error) => showAlert(error.message || 'Could not load database plugins.'));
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
  els.mcpClientList.innerHTML = clients.length
    ? clients.map((client) => {
      const logo = client.icon
        ? `<img src="${escapeHtml(client.icon)}" alt="" />`
        : `<span aria-hidden="true">${escapeHtml(client.name.charAt(0).toUpperCase())}</span>`;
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
    els.mcpIntegrationError.textContent = config.lastError || '';
    els.mcpIntegrationError.hidden = !config.lastError;
  }
  els.mcpIntegrationPort.value = String(config.port || 43821);
  els.mcpIntegrationUrl.textContent = url;
  els.mcpIntegrationToken.textContent = token || 'Preparing secure token';
  els.mcpIntegrationToken.classList.toggle('mcp-secret-value', Boolean(token));
  els.mcpIntegrationServerCount.textContent = `${config.serverCount || 0} SSH/SFTP server${config.serverCount === 1 ? '' : 's'} available`;
  const tools = Array.isArray(config.tools) ? config.tools : [];
  els.mcpToolCount.textContent = tools.length ? `(${tools.length})` : '';
  els.mcpToolList.innerHTML = tools.length
    ? tools.map((tool) => `<div><code>${escapeHtml(tool.name)}</code><span>${escapeHtml(tool.description || tool.title || '')}</span></div>`).join('')
    : '<div class="mcp-tool-empty"><span>No tools reported by the MCP server.</span></div>';
  els.mcpIntegrationStartButton.querySelector('span').textContent = 'Apply port';
  els.mcpIntegrationTestButton.disabled = !config.running;
  els.mcpCopyTokenButton.disabled = !token;
  els.mcpRotateTokenButton.disabled = !config.configured;
  els.mcpDisconnectButton.disabled = !config.enabled && !config.configured && !config.running;
  els.mcpCodexConfig.textContent = mcpCodexConfiguration(url);
  els.mcpGenericConfig.textContent = mcpGenericConfiguration(url);
  renderMcpClients(config.clients || []);
}

async function loadMcpIntegration() {
  const clientsPromise = window.deployerx.listMcpClients().then((clients) => {
    state.mcpIntegration = { ...(state.mcpIntegration || {}), clients };
    renderMcpIntegration();
  }).catch(() => {});
  state.mcpIntegration = await window.deployerx.getMcpIntegration();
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
  const confirmed = await confirmDangerousAction(
    'Rotate the MCP token?',
    'Existing AI clients will stop working until you give them the new token.',
    'Rotate token'
  );
  if (!confirmed) return;
  state.mcpIntegration = await window.deployerx.rotateMcpToken();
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
  const nextThemeId = THEMES[themeId] ? themeId : DEFAULT_THEME_ID;
  activeThemeId = nextThemeId;
  document.documentElement.dataset.theme = nextThemeId;
  terminal.options.theme = THEMES[nextThemeId].terminal;
  if (window.monaco?.editor && (databaseQueryMonacoEditor || sshEditorMonacoEditor)) {
    window.monaco.editor.setTheme(databaseQueryMonacoTheme());
  }

  for (const option of els.themeOptions) {
    const selected = option.dataset.themeOption === nextThemeId;
    option.classList.toggle('active', selected);
    option.setAttribute('aria-pressed', String(selected));
  }
  if (els.activeThemeLabel) els.activeThemeLabel.textContent = THEMES[nextThemeId].label;

  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextThemeId);
    } catch {
      // Theme still applies for this session when local storage is unavailable.
    }
    try {
      const persistTheme = window.deployerx?.setTheme?.(nextThemeId);
      if (persistTheme && typeof persistTheme.catch === 'function') persistTheme.catch(() => {});
    } catch {
      // Theme still applies for this session when the main process is unavailable.
    }
  }
  if (announce) showToast(`${THEMES[nextThemeId].label} applied`);
}

function renderProfileView() {
  if (!els.profileView) return;
  const offline = state.setup.mode === 'offline';
  els.profileOfflineContent.classList.toggle('hidden', !offline);
  els.profileAccountContent.classList.toggle('hidden', offline);
  const loggedIn = signedInForSettings();
  const session = state.auth.session || {};
  const displayName = session.displayName || session.email?.split('@')[0] || 'DeployerX user';
  const initial = (displayName || session.email || 'D').trim().charAt(0).toUpperCase();
  const verified = Boolean(session.emailVerified || session.provider === 'google.com');

  if (els.profilePageAvatar) els.profilePageAvatar.textContent = initial || 'D';
  if (els.profilePageName) els.profilePageName.textContent = displayName;
  if (els.profilePageEmail) els.profilePageEmail.textContent = session.email || 'Offline mode';
  if (els.profilePageNameInput) els.profilePageNameInput.value = displayName;
  if (els.profilePageEmailInput) els.profilePageEmailInput.value = session.email || '';
  if (els.profilePageVerificationStatus) {
    els.profilePageVerificationStatus.textContent = verified ? 'Verified' : 'Not verified';
    els.profilePageVerificationStatus.classList.toggle('verified', verified);
    els.profilePageVerificationStatus.classList.toggle('unverified', !verified);
  }
  if (els.profilePageLogoutButton) els.profilePageLogoutButton.disabled = !loggedIn;
  if (els.profilePageSaveButton) els.profilePageSaveButton.disabled = !loggedIn;
  if (els.profilePageChangePasswordButton) els.profilePageChangePasswordButton.disabled = !loggedIn;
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
  if (newPassword.length < 6) {
    showAlert('Password must be at least 6 characters.');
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

function renderSidebarWorkspace() {
  if (!els.sidebarWorkspaceName || !els.sidebarWorkspaceMeta) return;

  const activeTeam = state.teams.activeTeam;
  let name = 'Local Workspace';
  let meta = 'Offline mode';

  if (state.setup.mode === 'cloud') {
    name = activeTeam?.name || 'No workspace selected';
    meta = activeTeam?.role ? `Cloud workspace - ${activeTeam.role}` : 'Cloud workspace';
  }

  els.sidebarWorkspaceName.textContent = name;
  els.sidebarWorkspaceMeta.textContent = meta;
}

function renderIncomingInvites() {
  if (!els.incomingInvitesLists?.length) return;
  const invites = state.teams.invites || [];

  for (const list of els.incomingInvitesLists) {
    list.innerHTML = '';

    if (!invites.length) {
      list.innerHTML = '<div class="team-muted">No invites sent to you.</div>';
      continue;
    }

    for (const invite of invites) {
      const canAccept = Boolean(invite.teamId && invite.emailLower);
      const row = document.createElement('div');
      row.className = 'team-row';
      row.innerHTML = `
        <span class="team-row-copy">
          <strong>${escapeHtml(invite.teamName || 'Workspace invite')}</strong>
          <span>${escapeHtml(invite.email || invite.emailLower || '')} - ${escapeHtml(workspaceRoleLabel(invite.role))}</span>
        </span>
        <span class="team-row-actions">
          <button class="button outline compact" type="button" data-accept-invite="${escapeHtml(invite.id)}" data-team-id="${escapeHtml(invite.teamId || '')}" ${canAccept ? '' : 'disabled'}>${canAccept ? 'Accept' : 'Unavailable'}</button>
        </span>
      `;
      row.querySelector('[data-accept-invite]')?.addEventListener('click', acceptInvite);
      list.appendChild(row);
    }
  }
}

function closeTopWorkspaceMenu({ focusTrigger = false } = {}) {
  els.topWorkspaceMenu.classList.add('hidden');
  els.topWorkspaceButton.setAttribute('aria-expanded', 'false');
  if (focusTrigger) els.topWorkspaceButton.focus();
}

function closeTopProfileMenu({ focusTrigger = false } = {}) {
  if (!els.topProfileMenu || !els.topProfileButton) return;
  els.topProfileMenu.classList.add('hidden');
  els.topProfileButton.setAttribute('aria-expanded', 'false');
  els.topProfileButton.classList.remove('active');
  if (focusTrigger) els.topProfileButton.focus();
}

function closeTopNotificationsMenu({ focusTrigger = false } = {}) {
  if (!els.topNotificationsMenu || !els.topNotificationsButton) return;
  els.topNotificationsMenu.classList.add('hidden');
  els.topNotificationsButton.setAttribute('aria-expanded', 'false');
  els.topNotificationsButton.classList.remove('active');
  if (focusTrigger) els.topNotificationsButton.focus();
}

function notificationItems() {
  const items = [];
  if (state.teams.cloudError) {
    items.push({ icon: 'cloud', title: 'Cloud sync needs attention', detail: state.teams.cloudError, action: 'settings' });
  }
  const update = normalizeAppUpdateState(state.app.updates);
  if (['available', 'downloading', 'downloaded', 'manual-update'].includes(update.status)) {
    const titles = {
      available: 'Update available',
      downloading: 'Update downloading',
      downloaded: 'Update ready to install',
      'manual-update': 'Update needs attention'
    };
    const progress = update.status === 'downloading' ? ` (${Math.round(update.downloadPercent)}%)` : '';
    items.push({
      icon: 'refresh',
      title: titles[update.status],
      detail: `${update.downloadedVersion || update.availableVersion || update.message || 'A new DeployerX release is available.'}${progress}`,
      action: update.status === 'downloaded' ? 'install-update' : 'updates'
    });
  }
  if (state.teams.invites?.length) {
    items.push({
      icon: 'users',
      title: `${state.teams.invites.length} workspace invite${state.teams.invites.length === 1 ? '' : 's'}`,
      detail: 'Open workspace settings to review invitations.',
      action: 'members'
    });
  }
  return items;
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
  setWorkspaceInvitesTab(state.teams.invites.length ? 'received' : 'sent');
  setModalVisible(true, els.workspaceInvitesModal);
  requestAnimationFrame(() => {
    const activeTab = els.workspaceInvitesModal.querySelector('[role="tab"][aria-selected="true"]');
    activeTab?.focus();
  });
}

function closeWorkspaceInvitesModal() {
  setModalVisible(false, els.workspaceInvitesModal);
  els.workspaceInvitesButton.focus();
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

function notificationFingerprint(item) {
  return [item.action, item.title, item.detail].join('\n');
}

function readNotificationFingerprints() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(NOTIFICATIONS_READ_STORAGE_KEY) || '[]');
    return new Set(Array.isArray(stored) ? stored.map(String) : []);
  } catch {
    return new Set();
  }
}

function unreadNotificationItems(items = notificationItems()) {
  const read = readNotificationFingerprints();
  const active = new Set(items.map(notificationFingerprint));
  const currentRead = [...read].filter((fingerprint) => active.has(fingerprint));
  if (currentRead.length !== read.size) {
    try {
      window.localStorage.setItem(NOTIFICATIONS_READ_STORAGE_KEY, JSON.stringify(currentRead));
    } catch {}
  }
  return items.filter((item) => !read.has(notificationFingerprint(item)));
}

function markAllNotificationsAsRead() {
  const fingerprints = notificationItems().map(notificationFingerprint);
  try {
    window.localStorage.setItem(NOTIFICATIONS_READ_STORAGE_KEY, JSON.stringify(fingerprints));
  } catch {}
  renderTopNotificationsMenu();
  requestAnimationFrame(() => els.topNotificationsMenu.querySelector('[data-notification-action]')?.focus());
}

function renderTopNotificationsMenu() {
  const items = notificationItems();
  const unreadItems = unreadNotificationItems(items);
  els.topNotificationsBadge.classList.toggle('hidden', !unreadItems.length);
  els.topNotificationsBadge.textContent = unreadItems.length > 9 ? '9+' : String(unreadItems.length || '');
  els.topNotificationsButton.setAttribute(
    'aria-label',
    unreadItems.length ? `Open notifications, ${unreadItems.length} new` : 'Open notifications, none new'
  );
  els.topNotificationsMenu.innerHTML = items.length
    ? `<div class="top-notifications-heading"><span>Notifications</span><button class="top-notifications-read-button" type="button" data-notifications-mark-read ${unreadItems.length ? '' : 'disabled'}>${icon('check')}<span>Mark all as read</span></button></div>${items.map((item) => `
        <button class="top-notification-item" type="button" role="menuitem" data-notification-action="${escapeHtml(item.action)}">
          <span class="top-notification-icon">${icon(item.icon)}</span>
          <span><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></span>
        </button>
      `).join('')}`
    : `<div class="top-notifications-empty">${icon('check')}<strong>You're all caught up</strong><span>No new notifications.</span></div>`;
}

function openTopNotificationsMenu() {
  renderTopNotificationsMenu();
  closeTopProfileMenu();
  closeTopWorkspaceMenu();
  els.topNotificationsMenu.classList.remove('hidden');
  els.topNotificationsButton.setAttribute('aria-expanded', 'true');
  els.topNotificationsButton.classList.add('active');
  requestAnimationFrame(() => els.topNotificationsMenu.querySelector('[role="menuitem"]')?.focus());
}

function openTopProfileMenu() {
  if (!els.topProfileMenu || !els.topProfileButton) return;
  els.topProfileMenu.classList.remove('hidden');
  els.topProfileButton.setAttribute('aria-expanded', 'true');
  els.topProfileButton.classList.add('active');
}

function openTopWorkspaceMenu() {
  if (els.topWorkspaceButton.disabled) return;
  els.topWorkspaceMenu.classList.remove('hidden');
  els.topWorkspaceButton.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => {
    const selected = els.topWorkspaceMenu.querySelector('[aria-selected="true"]');
    (selected || els.topWorkspaceMenu.querySelector('.workspace-switcher-option'))?.focus();
  });
}

function renderTopWorkspaceSwitcher() {
  const isLocal = state.setup.mode !== 'cloud';
  const hasWorkspaces = state.teams.teams.length > 0;
  const options = isLocal
    ? [{ id: '', name: 'Local Workspace' }]
    : hasWorkspaces
      ? state.teams.teams.map((team) => ({ id: team.id, name: team.name || 'Workspace' }))
      : [{ id: '', name: 'No workspace selected' }];
  const selected = options.find((option) => option.id === state.teams.activeTeamId) || options[0];
  const selectedLabel = !isLocal && selected.id && !/\bworkspace$/i.test(selected.name)
    ? `${selected.name} Workspace`
    : selected.name;

  els.topWorkspaceLabel.textContent = selectedLabel;
  els.topWorkspaceButton.title = selectedLabel;
  els.topWorkspaceButton.setAttribute('aria-label', `Active workspace: ${selectedLabel}`);
  els.topWorkspaceButton.disabled = isLocal || !hasWorkspaces;
  els.topWorkspaceMenu.replaceChildren();

  for (const option of options) {
    const optionButton = document.createElement('button');
    const isSelected = option.id === selected.id;
    optionButton.type = 'button';
    optionButton.className = 'workspace-switcher-option';
    optionButton.dataset.workspaceId = option.id;
    optionButton.setAttribute('role', 'option');
    optionButton.setAttribute('aria-selected', String(isSelected));
    optionButton.tabIndex = -1;
    optionButton.innerHTML = `<span>${escapeHtml(option.name)}</span>${isSelected ? icon('check') : ''}`;
    els.topWorkspaceMenu.appendChild(optionButton);
  }

  closeTopWorkspaceMenu();
}

function closeModalServerTypeMenu({ focusTrigger = false } = {}) {
  els.modalServerTypeMenu.classList.add('hidden');
  els.modalServerTypeMenu.classList.remove('opens-up');
  els.modalServerTypeMenu.style.removeProperty('--server-type-menu-space');
  els.modalServerTypeButton.setAttribute('aria-expanded', 'false');
  if (focusTrigger) els.modalServerTypeButton.focus();
}

function openModalServerTypeMenu() {
  const menuSpace = dropdownVerticalSpace(els.modalServerTypeButton);
  const spaceBelow = menuSpace.spaceBelow;
  const spaceAbove = menuSpace.spaceAbove;
  const opensUp = spaceBelow < 260 && spaceAbove > spaceBelow;
  const availableSpace = Math.min(280, opensUp ? spaceAbove : spaceBelow);
  els.modalServerTypeMenu.classList.toggle('opens-up', opensUp);
  els.modalServerTypeMenu.style.setProperty('--server-type-menu-space', `${availableSpace}px`);
  els.modalServerTypeMenu.classList.remove('hidden');
  els.modalServerTypeButton.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => {
    const selected = els.modalServerTypeMenu.querySelector('[aria-selected="true"]');
    (selected || els.modalServerTypeMenu.querySelector('.workspace-switcher-option'))?.focus();
  });
}

function renderModalServerTypeSelect() {
  const options = Array.from(els.modalServerType.options);
  const selected = options.find((option) => option.value === els.modalServerType.value) || options[0];
  if (!selected) return;

  els.modalServerType.value = selected.value;
  els.modalServerTypeLabel.textContent = selected.textContent;
  els.modalServerTypeButton.setAttribute('aria-label', `System Type: ${selected.textContent}`);
  const selectedType = SERVER_TYPE_ICONS[selected.value] || SERVER_TYPE_ICONS.custom;
  els.modalServerTypeButton.querySelector('use')?.setAttribute('href', `#icon-${selectedType.icon}`);
  els.modalServerTypeMenu.replaceChildren();

  for (const option of options) {
    const optionButton = document.createElement('button');
    const isSelected = option.value === selected.value;
    optionButton.type = 'button';
    optionButton.className = 'workspace-switcher-option';
    optionButton.dataset.serverType = option.value;
    optionButton.setAttribute('role', 'option');
    optionButton.setAttribute('aria-selected', String(isSelected));
    optionButton.tabIndex = -1;
    optionButton.innerHTML = `<span>${escapeHtml(option.textContent)}</span>${isSelected ? icon('check') : ''}`;
    els.modalServerTypeMenu.appendChild(optionButton);
  }

  closeModalServerTypeMenu();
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
  if (state.setup.mode !== 'cloud') return true;
  return workspaceAccessCanServer(state.teams.activeTeam, serverId);
}

function activeWorkspaceCanUseServer(permission, serverId = state.activeProject?.id) {
  if (state.setup.mode !== 'cloud') return true;
  return activeWorkspaceCan(permission) && activeWorkspaceCanServer(serverId);
}

function activeWorkspaceCanCreateServer() {
  if (state.setup.mode !== 'cloud') return true;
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
  const canRunCommands = Boolean(serverId && activeWorkspaceCanUseServer('server.command.execute', serverId));
  const remoteReason = 'Requires remote session permission for this server.';

  setPermissionControl(els.editProjectButton, canUpdate, 'Requires permission to change this server.', { hidden: true });
  setPermissionControl(els.deleteProjectButton, canDelete, 'Requires permission to delete this server.', { hidden: true });
  setPermissionControl(els.saveCommandsButton, canUpdate, 'Requires permission to change this server.', { hidden: true });
  setPermissionControl(els.runProjectButton, canRunCommands, 'Requires permission to run saved commands.', { hidden: true });
  setPermissionControl(els.projectTemplateButton, canUpdate, 'Requires permission to change this server.');
  if (els.commands) {
    els.commands.readOnly = !canUpdate;
    els.commands.title = canUpdate ? '' : 'Server commands are read only.';
  }

  setPermissionControl(els.connectTerminalButton, canConnect, remoteReason);
  setPermissionControl(els.connectFtpButton, canConnect, remoteReason);
  setPermissionControl(els.connectRdpButton, canConnect, remoteReason);
  setPermissionControl(els.terminalNewTabButton, canConnect, remoteReason);
  if (canConnect) {
    els.connectTerminalButton.disabled = Boolean(state.activeTerminalSessionId);
    els.connectFtpButton.disabled = Boolean(state.ftpConnected);
    els.connectRdpButton.disabled = ['connecting', 'connected'].includes(state.rdpStatus);
    els.terminalNewTabButton.disabled = !serverId || isRdpProject(project);
  }
}

function applyWorkspaceServerCreationVisibility() {
  const canCreate = activeWorkspaceCanCreateServer();
  const reason = 'Requires permission to create servers and access to all servers.';
  [els.dashboardCreateButton, els.dashboardQuickAddButton, els.sidebarAddServerButton, els.dashboardImportProjectsButton]
    .forEach((button) => setPermissionControl(button, canCreate, reason, { hidden: true }));
}

function defaultWorkspacePermissions(role) {
  const keys = state.teams.permissionCatalog.map(({ key }) => key);
  return role === 'admin' ? keys : keys.filter((key) => key === 'server.view');
}

function renderWorkspacePermissionInputs(container, selectedPermissions = [], { disabled = false, prefix = 'permission' } = {}) {
  if (!container) return;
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
        const inputId = `${prefix}-${permission.key.replace(/[^a-z0-9]+/gi, '-')}`;
        return `<label class="workspace-permission-option" for="${escapeHtml(inputId)}"><input id="${escapeHtml(inputId)}" type="checkbox" data-workspace-permission="${escapeHtml(permission.key)}" ${selected.has(permission.key) ? 'checked' : ''} ${disabled ? 'disabled' : ''} /><span>${escapeHtml(permission.label)}</span></label>`;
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
  if (state.setup.mode !== 'cloud') return true;
  const workspace = state.teams.activeTeam;
  if (workspace?.role === 'owner') return true;
  return !workspace?.suspended
    && (Array.isArray(workspace?.visibleModules)
      && (workspace.visibleModules.includes('*') || workspace.visibleModules.includes(moduleId)));
}

function applyWorkspaceModuleVisibility() {
  const scoped = state.setup.mode === 'cloud' && Boolean(state.teams.activeTeam);
  [
    [els.dashboardButton, 'overview'],
    [els.serversButton, 'hosts'],
    [els.topSshButton, 'ssh'],
    [els.serverMonitoringButton, 'monitoring'],
  ].forEach(([button, moduleId]) => button?.classList.toggle('hidden', scoped && !activeWorkspaceCanModule(moduleId)));
  applyWorkspaceServerCreationVisibility();
  applyWorkspaceProjectPermissionControls();
}

function renderWorkspaceScopeInputs(container, items, selectedIds, type) {
  if (!container) return;
  const selected = new Set(Array.isArray(selectedIds) ? selectedIds : ['*']);
  const catalog = new Map(items.map((item) => [String(item.key), item]));
  // Preserve explicit grants absent from the loaded catalog instead of silently dropping them on save.
  for (const id of selected) {
    if (id !== '*' && !catalog.has(id)) catalog.set(id, { key: id, label: `Unavailable ${type} · ${id}` });
  }
  container.dataset.scopeType = type;
  container.innerHTML = `
    ${type === 'server' ? '<input type="search" class="workspace-scope-search" data-scope-search aria-label="Search servers by name or ID" placeholder="Search servers by name or ID…" />' : ''}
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
  container.querySelector('[data-scope-summary]').textContent = `${all ? `All ${type}s allowed` : `${selected} selected`} · ${query ? `${matches} of ` : ''}${rows.length} listed`;
  container.querySelector('.workspace-scope-tools').classList.toggle('hidden', all);
  container.querySelector('[data-scope-select]').disabled = all || !matches;
  container.querySelector('[data-scope-clear]').disabled = all || !selected;
  const empty = container.querySelector('[data-scope-empty]');
  empty.classList.toggle('hidden', matches > 0);
  empty.textContent = rows.length ? `No ${type}s match your search.` : `No ${type}s available in your current workspace access.`;
  container.querySelector('[data-scope-help]').textContent = all
    ? `Includes future ${type}s. Uncheck All ${type}s to choose specific ones.`
    : `Only selected ${type}s are allowed. None selected means no access.${type === 'server' ? ' Search keeps selections; scroll for more results.' : ''}`;
}

function selectedWorkspaceScope(container, selector, allControl) {
  if (allControl?.checked) return ['*'];
  return [...(container?.querySelectorAll(`${selector}:checked`) || [])].map((input) => input.dataset.workspaceModule || input.dataset.workspaceServer || input.value).filter(Boolean);
}

function syncWorkspaceScopeAll(allControl, container) {
  if (!container) return;
  container.dataset.scopeAll = String(Boolean(allControl?.checked));
  container?.querySelectorAll('input[type="checkbox"]').forEach((input) => { input.disabled = Boolean(allControl?.checked); });
  refreshWorkspaceScopeInputs(container);
}

function workspaceScopeLabel(ids, catalog, singular) {
  if (!Array.isArray(ids) || ids.includes('*')) return `All ${singular}s`;
  if (!ids.length) return `No ${singular}s`;
  const labels = new Map(catalog.map((item) => [String(item.key), item.label]));
  return ids.length === 1 ? labels.get(String(ids[0])) || `1 ${singular}` : `${ids.length} ${singular}s`;
}

function renderTeamView() {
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
  const inviteCount = state.teams.invites.length + state.teams.teamInvites.length;
  els.workspaceInviteCount.textContent = String(inviteCount);
  els.workspaceInviteCount.setAttribute('aria-label', `${inviteCount} ${inviteCount === 1 ? 'invite' : 'invites'}`);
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
    ? `<span class="workspace-card-name">${escapeHtml(activeTeam.name)}</span><span class="team-status-pill unlocked">${escapeHtml(workspaceRoleLabel(activeRole))}</span>`
    : 'Create or accept a workspace invite to start cloud sync.';
  if (els.teamOwnershipSummary) {
    if (!activeTeam) {
      els.teamOwnershipSummary.classList.add('hidden');
      els.teamOwnershipSummary.innerHTML = '';
    } else {
      const ownerLabel = owner?.displayName || owner?.email || '';
      const ownerDetail = ownerLabel ? ` <span>Owner: ${escapeHtml(ownerLabel)}</span>` : '';
      els.teamOwnershipSummary.classList.remove('hidden');
      els.teamOwnershipSummary.className = `workspace-ownership-summary ${isWorkspaceOwner ? 'is-owner' : 'is-member'}`;
      els.teamOwnershipSummary.innerHTML = isWorkspaceOwner
        ? `<strong>You own this workspace.</strong><span>Owner access always includes every permission.</span>`
        : `<strong>Your role is ${escapeHtml(workspaceRoleLabel(activeRole))}.</strong>${ownerDetail}`;
    }
  }
  els.teamCloudWarning.classList.toggle('hidden', !state.teams.cloudError);
  els.teamCloudWarning.innerHTML = state.teams.cloudError
    ? `<strong>Firebase cloud data is blocked</strong><span>${escapeHtml(state.teams.cloudError)}</span>`
    : '';

  els.teamSelect.innerHTML = '';
  if (!state.teams.teams.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = 'No teams yet';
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

  els.teamMembersList.innerHTML = '';
  els.workspaceUserCount.textContent = `${state.teams.members.length} ${state.teams.members.length === 1 ? 'user' : 'users'}`;
  if (!state.teams.members.length) {
    els.teamMembersList.innerHTML = '<tr><td colspan="6" class="workspace-users-empty">No workspace users yet.</td></tr>';
  } else {
    for (const member of state.teams.members) {
      const isOwner = member.role === 'owner';
      const isSelf = member.uid === state.auth.session?.uid;
      const roleLabel = workspaceRoleLabel(member.role);
      const canManageTargetAdmin = member.role !== 'admin' || isWorkspaceOwner || canPromoteMembers;
      const removeButton = canRemoveMembers && canManageTargetAdmin && !isOwner && !isSelf
        ? `<button class="button outline danger compact" type="button" data-remove-member="${escapeHtml(member.uid)}">${icon('trash')}Delete</button>`
        : '';
      const resetButton = isWorkspaceOwner && !isOwner && !isSelf
        ? `<button class="button outline compact" type="button" data-reset-member-password="${escapeHtml(member.uid)}">${icon('lock')}Reset</button>`
        : '';
      const canEdit = canUpdateMembers && canManageTargetAdmin && !isOwner && !isSelf;
      const editButton = canEdit
        ? `<button class="button outline compact" type="button" data-edit-member="${escapeHtml(member.uid)}" aria-expanded="false">${icon('edit')}Edit</button>`
        : '';
      const suspendButton = canEdit
        ? `<button class="button outline compact ${member.suspended ? 'success' : 'warning'}" type="button" data-suspend-member="${escapeHtml(member.uid)}">${icon(member.suspended ? 'play' : 'pause')}${member.suspended ? 'Resume' : 'Suspend'}</button>`
        : '';
      const actionButtons = `${editButton}${suspendButton}${resetButton}${removeButton}`;
      const actionPlaceholder = isOwner ? 'Owner protected' : isSelf ? 'Your account' : 'No actions allowed';
      const moduleLabel = workspaceScopeLabel(member.visibleModules, state.teams.moduleCatalog, 'module');
      const serverCatalog = state.projects.map((project) => ({ key: String(project.id), label: project.name || 'Server' }));
      const serverLabel = workspaceScopeLabel(member.serverIds, serverCatalog, 'server');
      const statusLabel = member.suspended ? 'Suspended' : member.mustChangePassword ? 'Password change required' : 'Active';
      const statusClass = member.suspended ? 'suspended' : member.mustChangePassword ? 'pending' : '';
      const row = document.createElement('tr');
      row.innerHTML = `
        <td><span class="workspace-user-identity"><strong>${escapeHtml(member.displayName || member.email || 'Member')}</strong><small>${escapeHtml(member.email || '')}</small></span></td>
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
          ${[['permissions', 'Permissions'], ['visibility', 'Modules & servers'], ['commands', 'Command restrictions']].map(([key, title], index) => `<button type="button" role="tab" id="member-${escapeHtml(member.uid)}-tab-${key}" data-member-access-tab="${key}" aria-controls="member-${escapeHtml(member.uid)}-panel-${key}" aria-selected="${index === 0}" tabindex="${index === 0 ? '0' : '-1'}">${title}</button>`).join('')}
        </div>
        <div class="workspace-access-editor-body">
          <section class="workspace-user-access-panel" data-member-access-panel="permissions" id="member-${escapeHtml(member.uid)}-panel-permissions" role="tabpanel" aria-labelledby="member-${escapeHtml(member.uid)}-tab-permissions" tabindex="0">
            <p class="workspace-access-editor-hint">Choose what this user can do in the workspace.</p>
            <div class="workspace-permission-grid" data-member-permissions></div>
          </section>
          <section class="workspace-user-access-panel hidden" data-member-access-panel="visibility" id="member-${escapeHtml(member.uid)}-panel-visibility" role="tabpanel" aria-labelledby="member-${escapeHtml(member.uid)}-tab-visibility" tabindex="0">
            <p class="workspace-access-editor-hint">Allow all modules and servers, or select specific ones below.</p>
            <div class="workspace-access-scope-grid">
            <fieldset class="workspace-permission-fieldset"><legend>Visible modules</legend><label class="workspace-scope-all"><input type="checkbox" data-member-all-modules ${!Array.isArray(member.visibleModules) || member.visibleModules.includes('*') ? 'checked' : ''} />All modules</label><div class="workspace-scope-options" data-member-modules></div></fieldset>
            <fieldset class="workspace-permission-fieldset"><legend>Visible servers</legend><label class="workspace-scope-all"><input type="checkbox" data-member-all-servers ${!Array.isArray(member.serverIds) || member.serverIds.includes('*') ? 'checked' : ''} />All servers</label><div class="workspace-scope-options" data-member-servers></div></fieldset>
            </div>
          </section>
          <section class="workspace-user-access-panel hidden" data-member-access-panel="commands" id="member-${escapeHtml(member.uid)}-panel-commands" role="tabpanel" aria-labelledby="member-${escapeHtml(member.uid)}-tab-commands" tabindex="0">
            <label class="field"><span>Blocked saved commands</span><textarea rows="4" spellcheck="false" placeholder="One command per line, e.g. reboot" data-member-blocked-commands aria-describedby="member-${escapeHtml(member.uid)}-command-help">${escapeHtml((member.blockedCommands || []).join('\n'))}</textarea><small class="field-note" id="member-${escapeHtml(member.uid)}-command-help">Exact matches only. Disable interactive terminal access to prevent running these commands through a shell.</small></label>
          </section>
        </div>
        <footer class="workspace-user-access-actions"><span>Changes apply after saving.</span><button class="button outline compact" type="button" data-member-access-cancel>Cancel</button><button class="button solid compact" type="submit">Save changes</button></footer>
      </form></td>`;
      els.teamMembersList.appendChild(editorRow);
      const permissionContainer = editorRow.querySelector('[data-member-permissions]');
      const moduleContainer = editorRow.querySelector('[data-member-modules]');
      const serverContainer = editorRow.querySelector('[data-member-servers]');
      const allModules = editorRow.querySelector('[data-member-all-modules]');
      const allServers = editorRow.querySelector('[data-member-all-servers]');
      renderWorkspacePermissionInputs(permissionContainer, member.permissions || [], { prefix: `member-${member.uid}` });
      renderWorkspaceScopeInputs(moduleContainer, state.teams.moduleCatalog, member.visibleModules, 'module');
      renderWorkspaceScopeInputs(serverContainer, serverCatalog, member.serverIds, 'server');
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
    els.pendingInvitesList.innerHTML = '<div class="team-muted">No invites sent from this workspace.</div>';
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
          <span>${escapeHtml(invite.email || invite.emailLower || '')} - ${escapeHtml(workspaceRoleLabel(invite.role))} - ${(invite.permissions || []).length} permissions</span>
        </span>
        <span class="team-row-actions">
          ${actionButton}
        </span>
      `;
      row.querySelector('[data-accept-invite]')?.addEventListener('click', acceptInvite);
      row.querySelector('[data-revoke-invite]')?.addEventListener('click', revokeInvite);
      els.pendingInvitesList.appendChild(row);
    }
  }
}

function renderWorkspaceSetupPanel() {
  const teams = state.teams.teams || [];
  const hasTeams = teams.length > 0;
  const createWorkspaceValue = '__create_workspace__';

  els.workspaceSetupSelect.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = hasTeams ? 'Select a workspace' : 'No linked workspaces';
  placeholder.disabled = true;
  placeholder.selected = true;
  els.workspaceSetupSelect.appendChild(placeholder);

  for (const team of teams) {
    const option = document.createElement('option');
    option.value = team.id;
    option.textContent = team.name || 'Workspace';
    els.workspaceSetupSelect.appendChild(option);
  }
  const createOption = document.createElement('option');
  createOption.value = createWorkspaceValue;
  createOption.textContent = 'Create a new workspace';
  els.workspaceSetupSelect.appendChild(createOption);

  els.workspaceSetupSelect.value = '';
  els.workspaceSetupLabel.textContent = 'Select a workspace';
  els.workspaceSetupButton.setAttribute('aria-label', 'Select a workspace');
  els.workspaceSetupMenu.replaceChildren();
  for (const option of Array.from(els.workspaceSetupSelect.options).filter((item) => item.value)) {
    const optionButton = document.createElement('button');
    const optionLabel = document.createElement('span');
    optionButton.type = 'button';
    optionButton.className = 'workspace-switcher-option';
    optionButton.dataset.workspaceId = option.value;
    optionButton.setAttribute('role', 'option');
    optionButton.setAttribute('aria-selected', 'false');
    optionButton.tabIndex = -1;
    optionLabel.textContent = option.textContent;
    optionButton.appendChild(optionLabel);
    els.workspaceSetupMenu.appendChild(optionButton);
  }
  closeWorkspaceSetupMenu();

  els.workspaceSetupSelect.closest('.field').classList.remove('hidden');
  els.workspaceContinueButton.classList.add('hidden');
  els.workspaceSetupCopy.textContent = hasTeams
    ? 'Choose a linked workspace to continue, or create a new workspace.'
    : 'No linked workspaces were found for this account. You can create a new workspace.';
}

function closeWorkspaceSetupMenu({ focusTrigger = false } = {}) {
  els.workspaceSetupMenu.classList.add('hidden');
  els.workspaceSetupMenu.classList.remove('opens-up');
  els.workspaceSetupButton.setAttribute('aria-expanded', 'false');
  if (focusTrigger) els.workspaceSetupButton.focus();
}

function openWorkspaceSetupMenu() {
  els.workspaceSetupMenu.classList.remove('hidden');
  els.workspaceSetupButton.setAttribute('aria-expanded', 'true');
  const switcherBounds = els.workspaceSetupDropdown.getBoundingClientRect();
  const menuHeight = Math.min(els.workspaceSetupMenu.scrollHeight, 240);
  const spaceBelow = window.innerHeight - switcherBounds.bottom - 16;
  const spaceAbove = switcherBounds.top - 16;
  els.workspaceSetupMenu.classList.toggle('opens-up', spaceBelow < menuHeight && spaceAbove > spaceBelow);
  requestAnimationFrame(() => els.workspaceSetupMenu.querySelector('.workspace-switcher-option')?.focus());
}

async function chooseWorkspaceSetupOption(workspaceId) {
  closeWorkspaceSetupMenu();
  if (workspaceId === '__create_workspace__') {
    showWorkspaceCreatePanel();
    return;
  }
  if (!workspaceId) return;
  if (workspaceId === state.teams.activeTeamId) {
    await enterCloudWorkspace();
    return;
  }
  try {
    els.workspaceSetupButton.disabled = true;
    applyTeamSnapshot(await window.deployerx.switchTeam(workspaceId));
    resetWorkspaceData();
    await enterCloudWorkspace();
  } catch (error) {
    showAlert(error.message || 'Could not switch workspace.');
    renderWorkspaceSetupPanel();
  } finally {
    els.workspaceSetupButton.disabled = false;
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
    if (state.teams.teams.length) els.workspaceSetupButton.focus();
    else els.workspaceCreateName.focus();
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

function showAuthPanel() {
  els.setupModal.classList.add('auth-mode');
  els.setupModal.classList.remove('workspace-selection-mode');
  els.workspaceSetupPanel.classList.add('hidden');
  els.workspaceCreatePanel.classList.add('hidden');
  els.authPanel.classList.remove('hidden');
  const configured = Boolean(state.setup.firebase?.configured);
  const googleConfigured = Boolean(state.setup.firebase?.googleConfigured);
  const note = !configured
    ? '<strong>Firebase Web config needed</strong><span>Add firebase.config.json with apiKey, authDomain, and projectId beside the app or in the app data folder.</span>'
    : !googleConfigured
      ? '<strong>Google login needs one more value</strong><span>Add googleClientId to firebase.config.json. Email and password login can still be used.</span>'
      : '';
  els.firebaseConfigWarning.classList.toggle('hidden', !note);
  els.firebaseConfigWarning.innerHTML = note;
  els.emailVerificationNotice.classList.add('hidden');
  els.authSubmitButton.disabled = !configured;
  els.googleLoginButton.disabled = !configured || !googleConfigured;
  els.googleLoginButton.title = !configured
    ? 'Add firebase.config.json first.'
    : !googleConfigured
      ? 'Add googleClientId to firebase.config.json to enable Google login.'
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
    ? `We sent a verification link to ${email}. Open it, then login again.`
    : 'Open the verification link sent to your inbox, then login again.';
  els.emailVerificationNotice.classList.remove('hidden');
  els.firebaseConfigWarning.classList.add('hidden');
  els.authPassword.value = '';
  els.authSubmitButton.disabled = false;
}

function setAuthLoading(loading, label = '') {
  els.authSubmitButton.disabled = loading || !state.setup.firebase?.configured;
  els.googleLoginButton.disabled = loading || !state.setup.firebase?.configured || !state.setup.firebase?.googleConfigured;
  els.continueWithoutLoginButton.disabled = loading;
  els.forgotPasswordButton.disabled = loading;
  els.resendVerificationButton.disabled = loading;
  els.verificationLogoutButton.disabled = loading;
  els.authSubmitButton.textContent = loading ? label || 'Please wait...' : state.auth.authMode === 'register' ? 'Create an account' : 'Login';
  els.googleLoginButton.querySelector('span').textContent = loading && label === 'Opening Google...' ? 'Opening Google...' : 'Continue with Google';
}

function resetWorkspaceData() {
  state.projects = [];
  state.serverGroups = [];
  state.sidebarOrder = { groups: [], projects: [] };
  state.templates = [];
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
  state.terminalSessionProjectIds = {};
  state.activeTerminalTabIds = {};
  state.terminalTabCounters = {};
  state.terminalTabNames = {};
  state.ftpSessions = {};
  state.activeTerminalSessionId = null;
  state.terminalConnected = false;
  state.ftpSessionId = null;
  state.ftpConnected = false;
  state.pendingTerminalInput = '';
  state.terminalOutputBuffer = '';
  state.terminalRawBuffer = '';
  stopScriptQueue();
  closeTemplateEditor();
  renderTemplateSelect();
  renderProjects();
  renderServerGroupsSettings();
  renderTemplates();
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
  showView('dashboard');
  loadProjects().catch((error) => {
    showToast(error.message || 'Cloud data is temporarily unavailable.');
  });
}

async function initializeDatabaseAccessWindow() {
  if (!IS_DATABASE_ACCESS_WINDOW || !state.setup.complete || !state.setup.mode) return;
  setSetupVisibility(false);
  showView('database');
  await Promise.all([
    loadDatabasePlugins().catch(() => {}),
    loadDatabaseProfiles()
  ]);

  const profile = state.databaseManager.profiles.find((item) => item.id === DATABASE_ACCESS_WINDOW_PROFILE_ID);
  if (!profile) {
    showAlert('The connected database profile is no longer available.');
    return;
  }

  await setDatabaseManagerTab('query');
  syncDatabaseQueryProfiles(profile.id);
  const queryTab = activeDatabaseQueryTab();
  if (queryTab) {
    window.DatabaseQueryTabs.updateTab(state.databaseManager.queryTabs.session, queryTab.id, { profileId: profile.id });
    applyActiveDatabaseQueryTab();
  }
  els.databaseQueryProfile.value = profile.id;
  renderDatabaseQueryProfile();
  els.databaseQueryProfile.disabled = true;

  const heading = els.databaseManagerView.querySelector('.database-manager-view-header h1');
  const copy = els.databaseManagerView.querySelector('.database-manager-view-header .header-copy');
  if (heading) heading.textContent = 'DB Access Manager';
  if (copy) copy.textContent = `${profile.name} connection workspace`;
  document.title = `${profile.name} - DB Access Manager`;
}

async function continueCloudStartup() {
  if (state.teams.activeTeamId) {
    await enterCloudWorkspace();
    return;
  }

  resetWorkspaceData();
  showWorkspaceSetupPanel();
}

async function finishCloudAuth(result, isRegister = false) {
  state.auth.session = result.session || null;
  applySetupState({ setupComplete: true, mode: 'cloud', session: state.auth.session, firebase: state.setup.firebase });
  if (result.requiresEmailVerification || (state.auth.session && !state.auth.session.emailVerified && state.auth.session.provider !== 'google.com')) {
    resetWorkspaceData();
    showEmailVerificationNotice(state.auth.session?.email || '');
    if (isRegister) showToast('Verification email sent. Check your inbox before continuing.');
    return;
  }
  applyTeamSnapshot(result.teams || {});
  els.authPassword.value = '';
  els.authConfirmPassword.value = '';
  resetWorkspaceData();
  // A single linked workspace is unambiguous, so enter it immediately after
  // login. Keep the chooser for accounts with multiple workspaces.
  const linkedTeams = state.teams.teams || [];
  if (linkedTeams.length === 1 && state.teams.activeTeamId) {
    await enterCloudWorkspace();
  } else {
    showWorkspaceSetupPanel();
  }
  if (isRegister) showToast('Confirmation email sent. Check your inbox to verify this account.');
}

async function activateOfflineMode() {
  try {
    const setup = await window.deployerx.setSetupMode('offline');
    state.auth.session = null;
    state.teams = { teams: [], activeTeamId: '', activeTeam: null, members: [], teamInvites: [], invites: [], permissionCatalog: [], moduleCatalog: [], unlocked: false, cloudError: '' };
    applySetupState(setup);
    setSetupVisibility(false);
    showView('dashboard');
    await loadProjects();
  } catch (error) {
    showAlert(error.message || 'Could not switch to offline mode.');
  }
}

async function activateCloudMode() {
  try {
    const setup = await window.deployerx.setSetupMode('cloud');
    applySetupState(setup);
    updateAuthMode('login');
    setSetupVisibility(true);
    showAuthPanel();
  } catch (error) {
    setSetupVisibility(true);
    showAuthPanel();
  }
}

async function submitAuth(event) {
  event.preventDefault();
  if (pendingActions.has('auth:submit')) return;
  const isRegister = state.auth.authMode === 'register';
  if (isRegister && els.authPassword.value !== els.authConfirmPassword.value) {
    showAlert('Password and Confirm Password must match.');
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
    showAuthMessage(isRegister ? 'Could not create account' : 'Login failed', friendlyAuthError(error, 'Check your details and try again.'));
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
    if (!String(error?.message || error).toLowerCase().includes('google login cancelled')) {
      showAuthMessage('Google login failed', friendlyAuthError(error, 'Check your Google login and try again.'));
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
    showAuthMessage('Email required', 'Enter your email address first, then use Forgot password.');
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
    showAuthMessage('Could not resend verification', friendlyAuthError(error, 'Login again and try resending.'));
  } finally {
    setAuthLoading(false);
  }
}

async function logout(confirmFirst = true) {
  if (confirmFirst) {
    const ok = await confirmDangerousAction(
      'Sign out of your cloud account?',
      'Your cloud workspace data will stay available. Offline data on this device will not be deleted.',
      'Sign out'
    );
    if (!ok) return;
  }
  try {
    await disconnectAllProjectConnections();
    await window.deployerx.logout();
    state.auth.session = null;
    state.teams = { teams: [], activeTeamId: '', activeTeam: null, members: [], teamInvites: [], invites: [], permissionCatalog: [], moduleCatalog: [], unlocked: false, cloudError: '' };
    resetTerminalView();
    resetWorkspaceData();
    applySetupState({ setupComplete: true, mode: 'cloud', firebase: state.setup.firebase, session: null });
    setSetupVisibility(true);
    updateAuthMode('login');
    showAuthPanel();
  } catch (error) {
    showAlert(error.message || 'Could not logout.');
  }
}

async function refreshCloudSession() {
  const result = await window.deployerx.authSession();
  state.auth.session = result.session || null;
  if (result.teams) applyTeamSnapshot(result.teams);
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
        showToast('Login required');
        return;
      }
      if (sessionRequiresVerification(sessionResult)) {
        showEmailVerificationNotice(sessionResult.session.email || '');
        return;
      }
    }

    if (currentView === 'dashboard' || currentView === 'project' || (currentView === 'team' && state.settingsTab === 'templates')) {
      if (state.setup.mode === 'cloud' && !state.teams.activeTeamId) {
        resetWorkspaceData();
        showWorkspaceSetupPanel();
        showToast('Page refreshed');
        return;
      }

      const activeProjectId = state.activeProject?.id || '';
      await refreshProjectsAndTemplates();

      if (currentView === 'project') {
        const project = activeProjectId ? state.projects.find((item) => item.id === activeProjectId) : null;
        if (project) populateProjectView(project);
        else showView('dashboard');
      } else {
        showView(currentView);
      }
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
    const snapshot = await withButtonLoading('team:create', button, () =>
      window.deployerx.createTeam({
        name: els.createTeamName.value.trim()
      })
    );
    if (!snapshot) return;
    els.createTeamName.value = '';
    setModalVisible(false, els.createTeamModal);
    applyTeamSnapshot(snapshot);
    await loadProjects();
    showToast('Workspace created');
  } catch (error) {
    showAlert(error.message || 'Could not create team.');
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
    await enterCloudWorkspace();
    showToast('Workspace created');
  } catch (error) {
    showAlert(error.message || 'Could not create workspace.');
  } finally {
    els.workspaceCreateButton.disabled = false;
  }
}

async function switchWorkspace(teamId, loadingControl) {
  if (!teamId || teamId === state.teams.activeTeamId) return;
  const previousTeamId = state.teams.activeTeamId;
  try {
    if (state.databaseManager.queryTabs.session) {
      try { captureActiveDatabaseQueryTab(); } catch {}
      persistDatabaseQueryTabs();
    }
    setButtonLoading(loadingControl, true);
    await disconnectAllProjectConnections();
    const snapshot = await window.deployerx.switchTeam(teamId);
    if (!snapshot) return;
    if (!els.workspaceInvitesModal.classList.contains('hidden')) closeWorkspaceInvitesModal();
    applyTeamSnapshot(snapshot);
    resetWorkspaceData();
    await enterCloudWorkspace();
    window.deployerx.listTeams().then((freshSnapshot) => {
      if (state.teams.activeTeamId !== String(teamId)) return;
      applyTeamSnapshot(freshSnapshot);
      renderTeamView();
    }).catch(() => {});
    showToast('Workspace switched');
  } catch (error) {
    els.teamSelect.value = previousTeamId || '';
    showAlert(error.message || 'Could not switch team.');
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
  const serverCatalog = state.projects.map((project) => ({ key: String(project.id), label: project.name || 'Server' }));
  els.addWorkspaceUserReview.innerHTML = `
    <dl>
      <div><dt>Method</dt><dd>${method === 'create' ? 'Create User' : 'Invite User'}</dd></div>
      ${method === 'create' ? `<div><dt>Name</dt><dd>${escapeHtml(els.addWorkspaceUserName.value.trim())}</dd></div>` : ''}
      <div><dt>Email</dt><dd>${escapeHtml(els.addWorkspaceUserEmail.value.trim())}</dd></div>
      <div><dt>Role</dt><dd>${escapeHtml(workspaceRoleLabel(access.role))}</dd></div>
      <div><dt>Permissions</dt><dd>${access.permissions.length}</dd></div>
      <div><dt>Modules</dt><dd>${escapeHtml(workspaceScopeLabel(access.visibleModules, state.teams.moduleCatalog, 'module'))}</dd></div>
      <div><dt>Servers</dt><dd>${escapeHtml(workspaceScopeLabel(access.serverIds, serverCatalog, 'server'))}</dd></div>
    </dl>`;
}

function setAddWorkspaceUserStep(step) {
  addWorkspaceUserStep = Math.max(1, Math.min(4, step));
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
  els.addWorkspaceUserSubmitButton.textContent = addWorkspaceUserMethod() === 'create' ? 'Create User' : 'Send Invite';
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
    if (creating && els.addWorkspaceUserPassword.value.length < 6) throw new Error('Temporary password must be at least 6 characters.');
  }
}

function openAddWorkspaceUserModal() {
  const canInvite = activeWorkspaceCan('members.invite');
  const canCreate = activeWorkspaceCan('members.create');
  if (!state.teams.activeTeam) return;
  els.addWorkspaceUserForm.reset();
  els.addWorkspaceUserMethodInvite.disabled = !canInvite;
  els.addWorkspaceUserMethodCreate.disabled = !canCreate;
  els.addWorkspaceUserMethodInvite.checked = canInvite;
  els.addWorkspaceUserMethodCreate.checked = !canInvite && canCreate;
  els.addWorkspaceUserRole.value = 'member';
  const actor = state.teams.activeTeam;
  const allModules = actor?.role === 'owner' || !Array.isArray(actor?.visibleModules) || actor.visibleModules.includes('*');
  const allServers = actor?.role === 'owner' || !Array.isArray(actor?.serverIds) || actor.serverIds.includes('*');
  const availableModules = allModules ? state.teams.moduleCatalog : state.teams.moduleCatalog.filter((module) => actor.visibleModules.includes(module.key));
  const availableServers = state.projects.map((project) => ({ key: String(project.id), label: project.name || 'Server' }));
  els.addWorkspaceUserBlockedCommands.value = (actor.blockedCommands || []).join('\n');
  els.addWorkspaceUserAllModules.checked = allModules;
  els.addWorkspaceUserAllModules.disabled = !allModules;
  els.addWorkspaceUserAllServers.checked = allServers;
  els.addWorkspaceUserAllServers.disabled = !allServers;
  renderWorkspacePermissionInputs(els.addWorkspaceUserPermissions, defaultWorkspacePermissions('member'), { prefix: 'add-user' });
  renderWorkspaceScopeInputs(els.addWorkspaceUserModules, availableModules, allModules ? ['*'] : actor.visibleModules, 'module');
  renderWorkspaceScopeInputs(els.addWorkspaceUserServers, availableServers, allServers ? ['*'] : actor.serverIds, 'server');
  syncWorkspaceScopeAll(els.addWorkspaceUserAllModules, els.addWorkspaceUserModules);
  syncWorkspaceScopeAll(els.addWorkspaceUserAllServers, els.addWorkspaceUserServers);
  setAddWorkspaceUserStep(1);
  setModalVisible(true, els.addWorkspaceUserModal);
  if (!canInvite && !canCreate) showAddWorkspaceUserError('Your role cannot add users. Ask the workspace owner to grant access.');
  requestAnimationFrame(() => (canInvite ? els.addWorkspaceUserMethodInvite : canCreate ? els.addWorkspaceUserMethodCreate : els.addWorkspaceUserCloseButton).focus());
}

function closeAddWorkspaceUserModal() {
  setModalVisible(false, els.addWorkspaceUserModal);
  els.addWorkspaceUserButton.focus();
}

async function submitAddWorkspaceUser(event) {
  event.preventDefault();
  try {
    validateAddWorkspaceUserStep();
    const method = addWorkspaceUserMethod();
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
    showToast(method === 'create' ? 'User created' : 'Invite created');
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
  try {
    const snapshot = await withButtonLoading(`team:accept:${inviteId}`, button, () =>
      window.deployerx.acceptTeamInvite({
        inviteId,
        teamId: button.dataset.teamId
      })
    );
    if (!snapshot) return;
    closeWorkspaceInvitesModal();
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
    'They will lose access to this team workspace.',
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
  if (!team) return;
  const ok = await confirmDangerousAction(
    `Delete ${team.name || 'this workspace'}?`,
    'This permanently deletes the cloud workspace, members, invites, servers, and templates. This cannot be undone.',
    'Delete workspace'
  );
  if (!ok) return;
  try {
    const snapshot = await withButtonLoading('workspace:delete', els.deleteWorkspaceButton, () =>
      window.deployerx.deleteTeam({ teamId: state.teams.activeTeamId })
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
  const ok = await confirmDangerousAction(
    'Import local servers and templates to this cloud team?',
    'Items with the same id will be overwritten in the active cloud team.',
    'Import'
  );
  if (!ok) return;
  try {
    const result = await window.deployerx.importLocalToCloud();
    await refreshProjectsAndTemplates();
    showToast(`Imported ${result.projectCount} project${result.projectCount === 1 ? '' : 's'} and ${result.templateCount} template${result.templateCount === 1 ? '' : 's'}`);
  } catch (error) {
    showAlert(error.message || 'Could not import local data.');
  }
}

async function initializeApp() {
  if (IS_DATABASE_ACCESS_WINDOW) {
    // The access window has a deliberately narrow preload and does not boot the
    // account, project, or update surfaces used by the main DeployerX window.
    state.setup.complete = true;
    state.setup.mode = 'database-access';
    return;
  }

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
      setSetupVisibility(true);
      showAuthPanel();
      return;
    }

    if (state.setup.mode === 'offline') {
      setSetupVisibility(false);
      showView('dashboard');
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
  els.modalDefaultSshUserButton.textContent = isDefault ? 'Default user' : 'Use as default';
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
  renderModalAuthTypeSelect();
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
  els.modalDefaultFtpUserButton.textContent = isDefault ? 'Default user' : 'Use as default';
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
      return reportProjectConnectionValidity(3, els.modalFtpHost, 'Enter the FTP host for this FTP-only server.');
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
  'Set the server name, group, and template.',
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
      els.modalRefreshVpnProfilesButton.textContent = 'Refresh Windows VPN Profiles';
    }
  }
}

function renderModalProxyFields() {
  const mode = els.modalProxyMode?.value || 'none';
  const windowsVpn = proxyModeUsesWindowsVpn(mode);
  const manualProxy = proxyModeUsesManualEndpoint(mode);
  const rdp = isRdpModal();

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
  if (els.modalWindowsConnectionHeading) els.modalWindowsConnectionHeading.textContent = `${protocol.toUpperCase()} Connection`;
  if (els.modalWindowsConnectionDescription) {
    els.modalWindowsConnectionDescription.textContent = rdpProtocol
      ? 'Enter the Windows Remote Desktop endpoint and account credentials.'
      : 'Enter the VNC server endpoint and credentials for this Windows server.';
  }
  if (els.modalWindowsHostLabel) els.modalWindowsHostLabel.textContent = `${protocol.toUpperCase()} Server / IP`;
  if (els.modalWindowsUsernameLabel) {
    els.modalWindowsUsernameLabel.innerHTML = rdpProtocol ? 'Username' : 'Username <small class="field-optional">Optional</small>';
  }
  if (els.modalWindowsPasswordLabel) els.modalWindowsPasswordLabel.textContent = `${protocol.toUpperCase()} Password`;
  els.modalRdpDomainField?.classList.toggle('hidden', !rdpProtocol);
  els.modalRdpUsername.required = isRdpModal() && rdpProtocol;
  els.modalRdpDomain.disabled = !isRdpModal() || !rdpProtocol;
  const passwordToggle = els.modalRdpPassword.closest('.secret-input')?.querySelector('[data-secret-toggle]');
  passwordToggle?.setAttribute('data-show-label', `Show ${protocol.toUpperCase()} password`);
  passwordToggle?.setAttribute('data-hide-label', `Hide ${protocol.toUpperCase()} password`);
  els.projectConnectionStepLabel.textContent = isRdpModal() ? protocol.toUpperCase() : 'SSH';
}

function updateModalConnectionMode() {
  const rdp = isRdpModal();
  els.modalTemplateField?.classList.toggle('hidden', rdp);
  els.modalTemplateSelect.disabled = rdp;
  els.modalTemplateButton.disabled = rdp;
  els.modalSshFields?.classList.toggle('hidden', rdp);
  els.modalRdpFields?.classList.toggle('hidden', !rdp);
  [els.modalSshHost, els.modalSshPort, els.modalSshUsername, els.modalAuthType, els.modalSshPassword, els.modalPrivateKey, els.modalKeyPassphrase]
    .filter(Boolean)
    .forEach((field) => { field.disabled = rdp; });
  [els.modalRdpHost, els.modalRdpPort, els.modalRdpUsername, els.modalRdpPassword]
    .filter(Boolean)
    .forEach((field) => { field.disabled = !rdp; });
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
    button.classList.toggle('completed', index >= 0 && index < nextStep);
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
  if (isRdpModal() && step === 0) return 'Name the Windows server and choose its group.';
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
    els.modalProxyVpnProfile.setCustomValidity('Choose a Windows VPN profile for this server.');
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
  resetSecretVisibility(els.projectModal);
  els.modalProjectName.value = normalizedProject.name || '';
  renderProjectGroupOptions(normalizedProject.group || '');
  els.modalServerType.value = isVncServerType(normalizedProject.serverType) ? 'vnc' : normalizedProject.serverType || 'ubuntu';
  renderModalServerTypeSelect();
  renderTemplateSelect();
  els.modalTemplateSelect.value = '';
  renderModalTemplateDropdown();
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
  const selectedTemplate = state.templates.find((template) => template.id === els.modalTemplateSelect.value);
  const rdp = isRdpModal();
  const windowsProtocol = selectedWindowsProtocol();
  const emptyProject = blankProject();

  const project = {
    ...state.modalDraft,
    name: els.modalProjectName.value.trim(),
    group: els.modalProjectGroup.value.trim(),
    serverType: rdp ? windowsProtocol : els.modalServerType.value,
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
    }, emptyProject.ftp)
  };

  project.commands = rdp ? [] : selectedTemplate ? selectedTemplate.commands || [] : state.modalDraft.commands || [];

  return project;
}

function syncServerFilterSelect(select, options) {
  if (!select) return;
  const selectedValue = select.value;
  const currentSignature = Array.from(select.options).map((option) => `${option.value}:${option.textContent}`).join('|');
  const nextSignature = options.map((option) => `${option.value}:${option.label}`).join('|');
  if (currentSignature === nextSignature) return;
  select.replaceChildren(...options.map(({ value, label }) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }));
  select.value = options.some((option) => option.value === selectedValue) ? selectedValue : '';
}

function serverFilterDropdowns() {
  return [
    { name: 'Group', dropdown: els.serversFilterGroupDropdown, select: els.serversFilterGroup, button: els.serversFilterGroupButton, label: els.serversFilterGroupLabel, menu: els.serversFilterGroupMenu },
    { name: 'System', dropdown: els.serversFilterSystemDropdown, select: els.serversFilterSystem, button: els.serversFilterSystemButton, label: els.serversFilterSystemLabel, menu: els.serversFilterSystemMenu },
    { name: 'Connection', dropdown: els.serversFilterConnectionDropdown, select: els.serversFilterConnection, button: els.serversFilterConnectionButton, label: els.serversFilterConnectionLabel, menu: els.serversFilterConnectionMenu },
    { name: 'Commands', dropdown: els.serversFilterCommandsDropdown, select: els.serversFilterCommands, button: els.serversFilterCommandsButton, label: els.serversFilterCommandsLabel, menu: els.serversFilterCommandsMenu },
    { name: 'Sort by', dropdown: els.serversFilterSortDropdown, select: els.serversFilterSort, button: els.serversFilterSortButton, label: els.serversFilterSortLabel, menu: els.serversFilterSortMenu }
  ];
}

function closeServerFilterDropdown(config, { focusTrigger = false } = {}) {
  config.dropdown.classList.remove('is-open');
  config.menu.classList.add('hidden');
  config.button.setAttribute('aria-expanded', 'false');
  if (focusTrigger) config.button.focus();
}

function closeServerFilterDropdowns({ except = null } = {}) {
  for (const config of serverFilterDropdowns()) {
    if (config.dropdown !== except?.dropdown) closeServerFilterDropdown(config);
  }
}

function renderServerFilterDropdown(config) {
  const options = Array.from(config.select.options);
  const selected = options.find((option) => option.value === config.select.value) || options[0];
  if (!selected) return;
  config.select.value = selected.value;
  config.label.textContent = selected.textContent;
  config.button.setAttribute('aria-label', `${config.name}: ${selected.textContent}`);
  config.menu.replaceChildren();
  for (const option of options) {
    const optionButton = document.createElement('button');
    const isSelected = option.value === selected.value;
    optionButton.type = 'button';
    optionButton.className = 'workspace-switcher-option';
    optionButton.dataset.serverFilterValue = option.value;
    optionButton.setAttribute('role', 'option');
    optionButton.setAttribute('aria-selected', String(isSelected));
    optionButton.tabIndex = -1;
    optionButton.innerHTML = `<span>${escapeHtml(option.textContent)}</span>${isSelected ? icon('check') : ''}`;
    config.menu.appendChild(optionButton);
  }
  closeServerFilterDropdown(config);
}

function renderServerFilterDropdowns() {
  for (const config of serverFilterDropdowns()) renderServerFilterDropdown(config);
}

function openServerFilterDropdown(config) {
  closeServerFilterDropdowns({ except: config });
  config.dropdown.classList.add('is-open');
  config.menu.classList.remove('hidden');
  config.button.setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => {
    const selected = config.menu.querySelector('[aria-selected="true"]');
    (selected || config.menu.querySelector('.workspace-switcher-option'))?.focus();
  });
}

function positionServerFilterPanel() {
  const trigger = els.serversFilterButton.getBoundingClientRect();
  const header = els.serversFilterButton.closest('.servers-view-header')?.getBoundingClientRect();
  const viewportPadding = window.innerWidth <= 520 ? 18 : 24;
  const width = Math.min(360, window.innerWidth - (viewportPadding * 2));
  const left = Math.min(
    Math.max(viewportPadding, trigger.right - width),
    window.innerWidth - width - viewportPadding
  );
  els.serverFilterPanel.style.width = `${width}px`;
  els.serverFilterPanel.style.left = `${left}px`;
  els.serverFilterPanel.style.top = `${(header?.bottom || trigger.bottom) + 8}px`;
}

function setServerFilterPanel(open) {
  const visible = Boolean(open);
  els.serverFilterPanel.classList.toggle('hidden', !visible);
  els.serversFilterButton.setAttribute('aria-expanded', String(visible));
  if (visible) positionServerFilterPanel();
  if (!visible) closeServerFilterDropdowns();
}

function syncServerFilterOptions() {
  const groups = [...new Set(state.projects.map((project) => serverGroupName(project)))]
    .sort((first, second) => first.localeCompare(second));
  syncServerFilterSelect(els.serversFilterGroup, [
    { value: '', label: 'All groups' },
    ...groups.map((group) => ({ value: group === 'Ungrouped' ? '__ungrouped__' : group, label: group }))
  ]);

  const systems = [...new Set(state.projects.map((project) => String(project.serverType || 'custom').toLowerCase()))]
    .sort((first, second) => serverTypeLabel(first).localeCompare(serverTypeLabel(second)));
  syncServerFilterSelect(els.serversFilterSystem, [
    { value: '', label: 'All systems' },
    ...systems.map((system) => ({ value: system, label: serverTypeLabel(system) }))
  ]);
  renderServerFilterDropdowns();
}

function serverFilterCriteria() {
  return {
    query: els.serversFilterSearch?.value.trim().toLowerCase() || '',
    group: els.serversFilterGroup?.value || '',
    system: els.serversFilterSystem?.value || '',
    connection: els.serversFilterConnection?.value || '',
    commands: els.serversFilterCommands?.value || '',
    sort: els.serversFilterSort?.value || 'name',
    favorites: Boolean(els.serversFilterFavorites?.checked)
  };
}

function serverPrimaryConnectionActive(project) {
  const connection = projectConnectionState(project.id);
  return isVncServerType(project.serverType) ? connection.vnc : connection.ssh || connection.ftp;
}

function filteredServerProjects(projects = state.projects) {
  const filters = serverFilterCriteria();
  return projects.filter((project) => {
    const connection = projectConnectionState(project.id);
    const isConnected = isVncServerType(project.serverType) ? connection.vnc : connection.ssh || connection.ftp;
    const searchText = [
      project.name,
      serverGroupName(project),
      serverTypeLabel(project.serverType),
      serverHost(project),
      project.ssh?.username,
      project.vnc?.username,
      project.rdp?.username,
      ...(Array.isArray(project.commands) ? project.commands : [])
    ].filter(Boolean).join(' ').toLowerCase();
    if (filters.query && !searchText.includes(filters.query)) return false;
    if (filters.group === '__ungrouped__' && serverGroupName(project) !== 'Ungrouped') return false;
    if (filters.group && filters.group !== '__ungrouped__' && serverGroupName(project) !== filters.group) return false;
    if (filters.system && String(project.serverType || 'custom').toLowerCase() !== filters.system) return false;
    if (filters.connection === 'connected' && !isConnected) return false;
    if (filters.connection === 'disconnected' && isConnected) return false;
    if (filters.connection === 'ssh' && !connection.ssh) return false;
    if (filters.connection === 'ftp' && !connection.ftp) return false;
    if (filters.connection === 'vnc' && !connection.vnc) return false;
    if (filters.commands === 'with' && !project.commands?.length) return false;
    if (filters.commands === 'without' && project.commands?.length) return false;
    if (filters.favorites && !project.pinned) return false;
    return true;
  });
}

function sortServerProjects(projects, sort = serverFilterCriteria().sort) {
  const nameCompare = (first, second) => (first.name || '').localeCompare(second.name || '');
  return [...projects].sort((first, second) => {
    if (sort === 'name-desc') return -nameCompare(first, second);
    if (sort === 'recent') return String(second.updatedAt || '').localeCompare(String(first.updatedAt || '')) || nameCompare(first, second);
    if (sort === 'commands') return (second.commands?.length || 0) - (first.commands?.length || 0) || nameCompare(first, second);
    if (sort === 'connection') return Number(serverPrimaryConnectionActive(second)) - Number(serverPrimaryConnectionActive(first)) || nameCompare(first, second);
    return nameCompare(first, second);
  });
}

function activeServerFilterCount(filters = serverFilterCriteria()) {
  return Number(Boolean(filters.query))
    + Number(Boolean(filters.group))
    + Number(Boolean(filters.system))
    + Number(Boolean(filters.connection))
    + Number(Boolean(filters.commands))
    + Number(filters.favorites)
    + Number(filters.sort !== 'name');
}

function dashboardOperationEmpty(target, message, tone = 'neutral') {
  if (!target) return;
  target.innerHTML = `<div class="dashboard-operation-empty ${tone}"><span class="operation-status-dot"></span><span>${escapeHtml(message)}</span></div>`;
}

function dashboardShowsDatabaseManager() {
  return databaseManagerEnabled();
}

function databaseManagerEnabled() {
  return state.featureFlags.databaseManager === true;
}

function syncDatabaseManagerFeatureVisibility() {
  const visible = databaseManagerEnabled();
  if (els.topDatabasesButton) els.topDatabasesButton.hidden = !visible;
  const settingsItem = els.settingsNavItems?.find((item) => item.dataset.settingsTab === 'database');
  const settingsPanel = els.settingsPanels?.find((panel) => panel.dataset.settingsPanel === 'database');
  if (settingsItem) settingsItem.hidden = true;
  if (settingsPanel) settingsPanel.hidden = !visible;
  if (!visible && state.settingsTab === 'database') state.settingsTab = 'workspace';
  syncDashboardDatabaseVisibility();
}

function syncDashboardDatabaseVisibility() {
  const visible = dashboardShowsDatabaseManager();
  const panel = els.dashboardDatabaseStatus?.closest('.dashboard-database-panel');
  panel?.classList.toggle('hidden', !visible);
  panel?.parentElement?.classList.toggle('database-hidden', !visible);
  if (!visible && els.dashboardDatabaseStatus) els.dashboardDatabaseStatus.innerHTML = '';
  return visible;
}

function renderDashboardOperations() {
  const databaseTarget = els.dashboardDatabaseStatus;
  const showDatabaseManager = syncDashboardDatabaseVisibility();
  if (!dashboardOperationsLoaded) {
    if (showDatabaseManager) dashboardOperationEmpty(databaseTarget, 'Loading database estate...');
    return;
  }

  if (showDatabaseManager) {
    const profiles = state.databaseManager.profiles || [];
    const readyProfiles = profiles.filter((profile) => state.databaseManager.connectionStates.get(profile.id) === 'ready').length;
    const failedProfiles = profiles.filter((profile) => state.databaseManager.connectionStates.get(profile.id) === 'failed').length;
    if (!profiles.length) {
      dashboardOperationEmpty(databaseTarget, 'No database profiles configured.');
    } else {
      const attentionProfiles = profiles.filter((profile) => state.databaseManager.connectionStates.get(profile.id) === 'failed').slice(0, 3);
      databaseTarget.innerHTML = `
        <div class="dashboard-operation-summary"><strong>${readyProfiles} of ${profiles.length} profiles connected</strong><span class="operation-status ${failedProfiles ? 'is-danger' : 'is-good'}">${failedProfiles ? `${failedProfiles} failed` : 'No failures'}</span></div>
        <div class="dashboard-operation-metrics"><span><strong>${profiles.length}</strong><small>Saved profiles</small></span><span><strong>${readyProfiles}</strong><small>Live sessions</small></span></div>
        ${attentionProfiles.length ? attentionProfiles.map((profile) => `<button class="dashboard-operation-row" type="button" data-dashboard-database-profile="${escapeHtml(profile.id)}"><span class="operation-status-dot is-danger"></span><span class="dashboard-operation-copy"><strong>${escapeHtml(profile.name || 'Database profile')}</strong><small>Connection failed - review credentials or network access</small></span><span class="operation-status is-danger">Failed</span></button>`).join('') : `<div class="dashboard-operation-empty is-good"><span class="operation-status-dot is-good"></span><span>All saved database profiles are clear.</span></div>`}
      `;
    }
  }

  databaseTarget?.querySelectorAll('[data-dashboard-database-profile]').forEach((button) => button.addEventListener('click', () => {
    showView('database');
    state.databaseManager.editingProfileId = button.dataset.dashboardDatabaseProfile;
  }));
}

async function refreshDashboardOperations() {
  if (dashboardRefreshInFlight || !window.deployerx) return;
  dashboardRefreshInFlight = true;
  try {
    const read = (method, fallback, ...args) => typeof window.deployerx[method] === 'function'
      ? window.deployerx[method](...args).catch(() => fallback)
      : Promise.resolve(fallback);
    const showDatabaseManager = dashboardShowsDatabaseManager();
    const [profiles, statuses] = await Promise.all([
      showDatabaseManager ? read('listDatabaseProfiles', [], { limit: 100 }) : Promise.resolve([]),
      showDatabaseManager ? read('listDatabaseConnectionStatuses', []) : Promise.resolve([])
    ]);
    state.databaseManager.profiles = Array.isArray(profiles) ? profiles : [];
    state.databaseManager.connectionStates = new Map((Array.isArray(statuses) ? statuses : []).map((status) => [status.profileId, status.state]));
    dashboardOperationsLoaded = true;
    renderDashboardStats();
    renderDashboardOperations();
  } finally {
    dashboardRefreshInFlight = false;
  }
}

function startDashboardAutoRefresh() {
  clearInterval(dashboardRefreshTimer);
  if (!dashboardShowsDatabaseManager()) {
    refreshDashboardOperations().catch(() => {});
    return;
  }
  dashboardRefreshTimer = setInterval(() => {
    if (workspaceWindowVisible && !document.hidden && state.currentView === 'dashboard') refreshDashboardOperations().catch(() => {});
  }, 15000);
  refreshDashboardOperations().catch(() => {});
}

function stopDashboardAutoRefresh() {
  clearInterval(dashboardRefreshTimer);
  dashboardRefreshTimer = null;
}

function renderDashboardStats(stats = dashboardStats()) {
  if (!els.dashboardStatsGrid) return;
  els.dashboardStatsGrid.innerHTML = '';
  const showDatabaseManager = dashboardShowsDatabaseManager();
  els.dashboardStatsGrid.classList.toggle('database-hidden', !showDatabaseManager);
  const offline = Math.max(0, stats.total - stats.sshConnected);
  const statCards = [
    ['Fleet nodes', stats.total, 'Registered infrastructure', 'server', 'cyan'],
    ['SSH live', stats.sshConnected, 'Encrypted sessions active', 'play', 'green'],
    ['Nodes offline', offline, 'Awaiting secure link', 'unplug', offline ? 'red' : 'green'],
  ];
  if (showDatabaseManager) {
    const databaseProfiles = state.databaseManager.profiles || [];
    const liveDatabases = databaseProfiles.filter((profile) => state.databaseManager.connectionStates.get(profile.id) === 'ready').length;
    statCards.push(['Databases', databaseProfiles.length, `${liveDatabases} connected profiles`, 'database', 'blue']);
  }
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
  applyWorkspaceServerCreationVisibility();
  els.projectList.innerHTML = '';
  els.projectGrid.innerHTML = '';
  if (els.dashboardStatsGrid) els.dashboardStatsGrid.innerHTML = '';
  if (els.dashboardHealthSummary) els.dashboardHealthSummary.innerHTML = '';
  if (els.dashboardGroupSummary) els.dashboardGroupSummary.innerHTML = '';
  if (els.dashboardServerSections) els.dashboardServerSections.innerHTML = '';
  if (els.dashboardSystemOverview) els.dashboardSystemOverview.innerHTML = '';
  if (els.dashboardConnectionReadiness) els.dashboardConnectionReadiness.innerHTML = '';
  if (els.dashboardRecentActivity) els.dashboardRecentActivity.innerHTML = '';
  renderDashboardOperations();
  const sidebarQuery = els.serverSearch?.value.trim().toLowerCase() || '';
  const sidebarProjects = state.projects.filter((project) => {
    if (!sidebarQuery) return true;
    return [project.name, project.group, serverTypeLabel(project.serverType), serverHost(project), project.ssh?.username, project.vnc?.username, project.rdp?.username]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(sidebarQuery);
  });
  const sidebarProjectIds = new Set(sidebarProjects.map((project) => project.id));
  syncServerFilterOptions();
  const serverFilters = serverFilterCriteria();
  const visibleServerProjects = sortServerProjects(filteredServerProjects(), serverFilters.sort);
  const visibleServerIds = new Set(visibleServerProjects.map((project) => project.id));
  const visibleGroupCount = new Set(visibleServerProjects.map((project) => serverGroupName(project))).size;
  const totalConnectedCount = state.projects.filter(serverPrimaryConnectionActive).length;
  const totalFavoriteCount = state.projects.filter((project) => project.pinned).length;
  const totalCommandCount = state.projects.reduce((total, project) => total + (project.commands?.length || 0), 0);
  const filterCount = activeServerFilterCount(serverFilters);
  const hasFilterCriteria = filterCount > Number(serverFilters.sort !== 'name');
  if (els.serversOverviewTotal) els.serversOverviewTotal.textContent = String(state.projects.length);
  if (els.serversOverviewGroups) els.serversOverviewGroups.textContent = String(visibleGroupCount);
  if (els.serversOverviewConnected) els.serversOverviewConnected.textContent = String(totalConnectedCount);
  if (els.serversOverviewFavorites) els.serversOverviewFavorites.textContent = String(totalFavoriteCount);
  if (els.serversOverviewCommands) els.serversOverviewCommands.textContent = String(totalCommandCount);
  if (els.serversFilterResults) {
    els.serversFilterResults.textContent = hasFilterCriteria
      ? `Showing ${visibleServerProjects.length} of ${state.projects.length} servers`
      : `Showing all ${state.projects.length} servers`;
  }
  if (els.serversFilterBadge) {
    els.serversFilterBadge.textContent = String(filterCount);
    els.serversFilterBadge.classList.toggle('hidden', !filterCount);
  }
  els.serversFilterButton?.classList.toggle('active', Boolean(filterCount));
  renderProjectGroupOptions();

  const renderServerCard = (project) => {
    const connectionState = projectConnectionState(project.id);
    const windowsServer = isVncServerType(project.serverType);
    const remoteLabel = windowsConnectionProtocol(project).toUpperCase();
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'project-card';
    card.innerHTML = `
      <div class="project-card-top">
        <span class="project-card-icon" aria-hidden="true">${serverTypeIcon(project.serverType)}</span>
        <div class="project-card-meta">
          <strong>${escapeHtml(project.name || 'Untitled Server')}</strong>
          <span>${escapeHtml(serverTypeLabel(project.serverType))} · ${escapeHtml(serverHost(project) || 'no host')}</span>
        </div>
        <span class="project-card-action">${icon('chevron-right')}</span>
      </div>
      <div class="project-card-status-row">
        ${windowsServer
          ? `<span class="status-pill ${connectionState.vnc ? 'connected' : 'disconnected'}">${remoteLabel} ${connectionState.vnc ? 'online' : 'offline'}</span>`
          : `<span class="status-pill ${connectionState.ssh ? 'connected' : 'disconnected'}">SSH ${connectionState.ssh ? 'online' : 'offline'}</span>
             <span class="status-pill ${connectionState.ftp ? 'connected' : 'disconnected'}">FTP ${connectionState.ftp ? 'online' : 'offline'}</span>`}
      </div>
      <div class="project-card-footer">
        <span class="project-card-note">${windowsServer ? `Windows ${remoteLabel}` : `${project.commands?.length || 0} saved command${project.commands?.length === 1 ? '' : 's'}`}</span>
        ${project.pinned ? `<span class="project-card-favorite">${icon('heart')} Favorite</span>` : ''}
      </div>
    `;
    card.addEventListener('click', () => openProject(project.id));
    return card;
  };

  const renderServerInventoryRow = (project) => {
    const connection = projectConnectionState(project.id);
    const isRdp = isVncServerType(project.serverType);
    const remoteProtocol = windowsConnectionProtocol(project).toUpperCase();
    const remoteConnection = windowsConnection(project);
    const connected = isRdp ? connection.vnc : connection.ssh || connection.ftp;
    const projectName = project.name || 'Untitled Server';
    const endpointUser = isRdp ? remoteConnection.username : project.ssh?.username || project.ftp?.username;
    const services = isRdp
      ? [{ label: remoteProtocol, port: remoteConnection.port || (remoteProtocol === 'RDP' ? 3389 : 5900), active: connection.vnc }]
      : [
          { label: 'SSH', port: project.ssh?.port || 22, active: connection.ssh },
          { label: 'FTP', port: project.ftp?.port || project.ssh?.port || 22, active: connection.ftp }
        ];
    const pinLabel = project.pinned ? `Remove ${projectName} from favorites` : `Add ${projectName} to favorites`;
    const canUpdateProject = activeWorkspaceCanUseServer('server.update', project.id);
    const row = document.createElement('div');
    row.className = `server-inventory-row ${connected ? 'is-connected' : 'is-disconnected'}`;
    row.innerHTML = `
      <button class="server-inventory-open" type="button" aria-label="Open ${escapeHtml(projectName)}"></button>
      <span class="server-inventory-identity">
        <span class="server-inventory-os" aria-hidden="true">${serverTypeIcon(project.serverType)}</span>
        <span>
          <strong>${escapeHtml(projectName)}</strong>
          <small>${escapeHtml(serverTypeLabel(project.serverType))}</small>
        </span>
      </span>
      <span class="server-inventory-group"><span>${escapeHtml(serverGroupName(project))}</span></span>
      <span class="server-inventory-endpoint">
        <strong>${escapeHtml(serverHost(project) || 'No host')}</strong>
        <small>${escapeHtml(endpointUser || 'No username')}</small>
      </span>
      <span class="server-service-list">
        ${services.map((service) => `
          <span class="server-service-capsule ${service.active ? 'is-active' : ''}">
            <i></i><strong>${service.label}</strong><small>:${escapeHtml(service.port)}</small>
          </span>
        `).join('')}
      </span>
      <span class="server-inventory-commands"><strong>${project.commands?.length || 0}</strong><small>saved</small></span>
      <span class="server-inventory-state ${connected ? 'is-live' : ''}"><i></i>${connected ? 'Connected' : 'Offline'}</span>
      <button class="server-inventory-favorite ${project.pinned ? 'active' : ''} ${canUpdateProject ? '' : 'hidden'}" type="button" aria-label="${escapeHtml(pinLabel)}" aria-pressed="${project.pinned ? 'true' : 'false'}" title="${escapeHtml(pinLabel)}" ${canUpdateProject ? '' : 'disabled'}>${icon('heart')}</button>
      <span class="server-inventory-arrow" aria-hidden="true">${icon('chevron-right')}</span>
    `;
    row.querySelector('.server-inventory-open').addEventListener('click', () => openProject(project.id));
    const favoriteButton = row.querySelector('.server-inventory-favorite');
    favoriteButton.addEventListener('click', async () => {
      if (!activeWorkspaceCanUseServer('server.update', project.id)) return;
      const nextPinned = !project.pinned;
      try {
        const saved = await withButtonLoading(`project:pin:${project.id}`, favoriteButton, () => saveProject({
          ...project,
          pinned: nextPinned
        }));
        if (!saved) return;
        renderProjects();
        showToast(nextPinned ? 'Server added to favorites' : 'Server removed from favorites');
      } catch (error) {
        showAlert(error.message || 'Could not update this favorite.');
      }
    });
    return row;
  };

  const renderSidebarProjectItem = (project, { reorderable = false } = {}) => {
    const connectionState = projectConnectionState(project.id);
    const isRdp = isVncServerType(project.serverType);
    const connectedServices = isRdp
      ? (connectionState.vnc ? ['VNC'] : [])
      : [connectionState.ssh ? 'SSH' : '', connectionState.ftp ? 'FTP' : ''].filter(Boolean);
    const connectionActive = connectedServices.length > 0;
    const connectionLabel = connectionActive
      ? `${connectedServices.join(' and ')} connected`
      : `${isRdp ? 'VNC' : 'SSH and FTP'} disconnected`;
    const isActiveProject = state.currentView === 'project' && state.activeProject?.id === project.id;
    const projectName = project.name || 'Untitled Server';
    const pinLabel = project.pinned ? `Remove ${projectName} from favorites` : `Add ${projectName} to favorites`;
    const canUpdateProject = activeWorkspaceCanUseServer('server.update', project.id);
    const item = document.createElement('div');
    item.className = `project-item ${reorderable ? 'is-reorderable' : ''} ${isActiveProject ? 'active' : ''}`;
    if (reorderable) {
      item.draggable = true;
      item.dataset.sidebarProject = String(project.id);
      item.dataset.sidebarProjectDrag = String(project.id);
      item.dataset.sidebarGroup = serverGroupName(project);
      item.title = 'Drag to reorder server';
    }
    item.innerHTML = `
      <button class="project-item-open" type="button" aria-label="Open ${escapeHtml(projectName)}"${isActiveProject ? ' aria-current="page"' : ''}>
        <span class="project-server-icon">
          ${serverTypeIcon(project.serverType)}
          <span class="project-server-indicator ${connectionActive ? 'connected' : 'disconnected'}" title="${connectionLabel}" aria-label="${connectionLabel}"></span>
        </span>
        <span class="project-text">
          <strong>${escapeHtml(projectName)}</strong>
          <span class="project-host">${escapeHtml(serverHost(project) || 'no host')}</span>
        </span>
      </button>
      <button class="project-pin-button ${project.pinned ? 'active' : ''} ${canUpdateProject ? '' : 'hidden'}" type="button" aria-label="${escapeHtml(pinLabel)}" aria-pressed="${project.pinned ? 'true' : 'false'}" title="${escapeHtml(pinLabel)}" ${canUpdateProject ? '' : 'disabled'}>
        ${icon('heart')}
      </button>
    `;
    item.querySelector('.project-item-open').addEventListener('click', () => openSidebarProject(project.id));
    const pinButton = item.querySelector('.project-pin-button');
    pinButton.addEventListener('click', async () => {
      if (!activeWorkspaceCanUseServer('server.update', project.id)) return;
      const nextPinned = !project.pinned;
      try {
        const saved = await withButtonLoading(`project:pin:${project.id}`, pinButton, () => saveProject({
          ...project,
          pinned: nextPinned
        }));
        if (!saved) return;
        renderProjects();
        showToast(nextPinned ? 'Server added to favorites' : 'Server removed from favorites');
      } catch (error) {
        showAlert(error.message || 'Could not update this favorite.');
      }
    });
    return item;
  };

  if (!state.projects.length) {
    const canCreateServer = activeWorkspaceCanCreateServer();
    const emptyTitle = canCreateServer ? 'No Servers Yet' : 'No Servers Assigned';
    const emptyCopy = canCreateServer
      ? 'Use Add Server to save SSH details, groups, and commands.'
      : 'Ask a workspace admin to assign at least one server to your account.';
    const sidebarEmpty = document.createElement('div');
    sidebarEmpty.className = 'empty-project';
    sidebarEmpty.textContent = emptyTitle;
    els.projectList.appendChild(sidebarEmpty);

    const empty = document.createElement('div');
    empty.className = 'project-card';
    empty.innerHTML = `
      <div class="project-card-top">
        <span class="project-icon">DX</span>
        <div class="project-card-meta">
          <strong>${emptyTitle}</strong>
          <span>${canCreateServer ? 'Add one to start.' : 'Your account currently has no server access.'}</span>
        </div>
      </div>
      <div class="project-card-note">${emptyCopy}</div>
    `;
    els.projectGrid.appendChild(empty);
    renderDashboardStats({ total: 0, sshConnected: 0, ftpConnected: 0, groups: 0, commands: 0 });
    if (els.dashboardHealthSummary) els.dashboardHealthSummary.innerHTML = '<div class="dashboard-empty-inline">Save a server to see connection coverage.</div>';
    if (els.dashboardGroupSummary) els.dashboardGroupSummary.innerHTML = '<div class="dashboard-empty-inline">Groups appear here once servers are assigned.</div>';
    if (els.dashboardSystemOverview) els.dashboardSystemOverview.innerHTML = '<div class="dashboard-empty-inline">Add a server to start monitoring your workspace.</div>';
    if (els.dashboardConnectionReadiness) els.dashboardConnectionReadiness.innerHTML = '<div class="dashboard-empty-inline">No connection data yet.</div>';
    if (els.dashboardRecentActivity) els.dashboardRecentActivity.innerHTML = '<div class="dashboard-empty-inline">No recent workspace activity.</div>';
    return;
  }

  for (const project of state.projects) {
    const connectionState = projectConnectionState(project.id);
    const windowsServer = isVncServerType(project.serverType);
    const remoteLabel = windowsConnectionProtocol(project).toUpperCase();
    const sshStatus = connectionState.ssh ? 'SSH connected' : 'SSH disconnected';
    const ftpStatus = connectionState.ftp ? 'FTP connected' : 'FTP disconnected';
    const rdpStatus = connectionState.vnc ? `${remoteLabel} connected` : `${remoteLabel} disconnected`;
    const connectionDots = windowsServer ? `
      <span class="project-connection-dots" aria-label="${rdpStatus}.">
        <span class="project-status-dot ${connectionState.vnc ? 'connected' : 'disconnected'}" title="${rdpStatus}"></span>
      </span>
    ` : `
      <span class="project-connection-dots" aria-label="${sshStatus}. ${ftpStatus}.">
        <span class="project-status-dot ${connectionState.ssh ? 'connected' : 'disconnected'}" title="${sshStatus}"></span>
        <span class="project-status-dot ${connectionState.ftp ? 'connected' : 'disconnected'}" title="${ftpStatus}"></span>
      </span>
    `;
    const listItem = document.createElement('button');
    listItem.type = 'button';
    const isActiveProject = state.currentView === 'project' && state.activeProject?.id === project.id;
    listItem.className = `project-item ${isActiveProject ? 'active' : ''}`;
    if (isActiveProject) listItem.setAttribute('aria-current', 'page');
    listItem.innerHTML = `
      <span class="project-text">
        <strong>${escapeHtml(project.name || 'Untitled Server')}</strong>
        <span>${escapeHtml(serverTypeLabel(project.serverType))} · ${escapeHtml(serverHost(project) || 'no host')}</span>
      </span>
      ${connectionDots}
    `;
    listItem.addEventListener('click', () => openProject(project.id));
    els.projectList.appendChild(listItem);

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'project-card';
    card.innerHTML = `
      <div class="project-card-top">
        <span class="project-icon">${escapeHtml(projectBadge(project))}</span>
        <div class="project-card-meta">
          <strong>${escapeHtml(project.name || 'Untitled Server')}</strong>
          <span>${escapeHtml(serverTypeLabel(project.serverType))} · ${escapeHtml(serverHost(project) || 'no host')}</span>
        </div>
        <span class="project-card-action">${icon('chevron-right')}</span>
      </div>
      <div class="project-card-note">${project.commands?.length || 0} saved commands</div>
    `;
    card.addEventListener('click', () => openProject(project.id));
    els.projectGrid.appendChild(card);
  }

  const groups = groupProjects();
  const stats = dashboardStats();

  els.projectList.innerHTML = '';
  els.projectGrid.innerHTML = '';

  renderDashboardStats(stats);

  if (els.dashboardHealthSummary) {
    const online = stats.sshConnected;
    const offline = Math.max(0, stats.total - online);
    const onlinePercent = stats.total ? Math.round((online / stats.total) * 100) : 0;
    els.dashboardHealthSummary.innerHTML = `
      <div class="dashboard-status-primary">
        <span>Available now</span>
        <strong>${online}<small>of ${stats.total} servers</small></strong>
        <i><b style="width:${onlinePercent}%"></b></i>
      </div>
      <div class="dashboard-status-legend">
        <div><span><i class="status-key online"></i>Online</span><strong>${online} (${onlinePercent}%)</strong></div>
        <div><span><i class="status-key offline"></i>Offline</span><strong>${offline} (${100 - onlinePercent}%)</strong></div>
        <div><span><i class="status-key ftp"></i>FTP active</span><strong>${stats.ftpConnected}</strong></div>
      </div>
    `;
  }

  if (els.dashboardSystemOverview) {
    const sshPercent = stats.total ? Math.round((stats.sshConnected / stats.total) * 100) : 0;
    const ftpPercent = stats.total ? Math.round((stats.ftpConnected / stats.total) * 100) : 0;
    const commandCoverage = stats.total ? Math.min(100, Math.round((state.projects.filter((project) => project.commands?.length).length / stats.total) * 100)) : 0;
    els.dashboardSystemOverview.innerHTML = `
      <div class="system-overview-metric"><span>SSH sessions</span><strong>${sshPercent}%</strong><i><b style="width:${sshPercent}%"></b></i></div>
      <div class="system-overview-metric blue"><span>FTP sessions</span><strong>${ftpPercent}%</strong><i><b style="width:${ftpPercent}%"></b></i></div>
      <div class="system-overview-metric green"><span>Command coverage</span><strong>${commandCoverage}%</strong><i><b style="width:${commandCoverage}%"></b></i></div>
      <div class="system-overview-footer"><span>${stats.commands} saved command${stats.commands === 1 ? '' : 's'}</span><span>${stats.groups} server group${stats.groups === 1 ? '' : 's'}</span></div>
    `;
  }

  if (els.dashboardConnectionReadiness) {
    const readinessProjects = [...state.projects]
      .sort((first, second) => {
        const firstState = projectConnectionState(first.id);
        const secondState = projectConnectionState(second.id);
        return Number(secondState.ssh) + Number(secondState.ftp) - Number(firstState.ssh) - Number(firstState.ftp);
      })
      .slice(0, 5);
    els.dashboardConnectionReadiness.innerHTML = readinessProjects.map((project) => {
      const connection = projectConnectionState(project.id);
      const score = Number(connection.ssh) * 60 + Number(connection.ftp) * 40;
      return `
        <button class="readiness-row" type="button" data-dashboard-project="${escapeHtml(project.id)}">
          <span><strong>${escapeHtml(project.name || 'Untitled Server')}</strong><small>${connection.ssh ? 'SSH active' : 'SSH idle'}${connection.ftp ? ' / FTP active' : ''}</small></span>
          <span class="readiness-meter"><i style="width:${score}%"></i></span>
          <b>${score}%</b>
        </button>
      `;
    }).join('');
    els.dashboardConnectionReadiness.querySelectorAll('[data-dashboard-project]').forEach((button) => {
      button.addEventListener('click', () => openProject(button.dataset.dashboardProject));
    });
  }

  if (els.dashboardRecentActivity) {
    const activity = [];
    for (const project of state.projects) {
      const connection = projectConnectionState(project.id);
      if (connection.ssh) activity.push({ icon: 'play', label: `SSH connected to ${project.name || 'server'}`, meta: project.ssh?.host || '', tone: 'success' });
       if (connection.ftp) activity.push({ icon: 'folder-open', label: `FTP connected to ${project.name || 'server'}`, meta: serverHost(project), tone: 'info' });
    }
    for (const item of state.backupHistory.slice(-4).reverse()) {
      activity.push({ icon: 'save', label: item.label, meta: item.time, tone: 'backup' });
    }
    if (!activity.length) activity.push({ icon: 'server', label: `${stats.total} servers loaded`, meta: 'Workspace ready', tone: 'neutral' });
    els.dashboardRecentActivity.innerHTML = activity.slice(0, 6).map((item) => `
      <div class="dashboard-activity-row">
        <span class="activity-icon ${item.tone}">${icon(item.icon)}</span>
        <strong>${escapeHtml(item.label)}</strong>
        <small>${escapeHtml(item.meta)}</small>
      </div>
    `).join('');
  }

  let serverInventoryBody = null;
  if (visibleServerProjects.length) {
    const serverInventory = document.createElement('section');
    serverInventory.className = 'server-inventory';
    serverInventory.innerHTML = `
      <div class="server-inventory-header" aria-hidden="true">
        <span>Server</span>
        <span>Group</span>
        <span>Endpoint</span>
        <span>Services and ports</span>
        <span>Commands</span>
        <span>State</span>
        <span></span>
        <span></span>
      </div>
      <div class="server-inventory-body"></div>
    `;
    serverInventoryBody = serverInventory.querySelector('.server-inventory-body');
    els.projectGrid.appendChild(serverInventory);
  }

  const sidebarGroupElements = [];
  const connectedSidebarProjects = sidebarProjects
    .filter(serverPrimaryConnectionActive)
    .sort((first, second) => (first.name || '').localeCompare(second.name || ''));
  if (connectedSidebarProjects.length) {
    const connectedGroup = document.createElement('section');
    connectedGroup.className = 'sidebar-server-group sidebar-connected-group';
    connectedGroup.innerHTML = `
      <div class="sidebar-server-group-header">
        <div class="sidebar-server-group-title"><strong>Connected</strong></div>
        <span class="sidebar-connected-count" aria-label="${connectedSidebarProjects.length} connected server${connectedSidebarProjects.length === 1 ? '' : 's'}">${connectedSidebarProjects.length}</span>
      </div>
    `;
    for (const project of connectedSidebarProjects) connectedGroup.appendChild(renderSidebarProjectItem(project));
    sidebarGroupElements.push({ element: connectedGroup });
  }
  const pinnedSidebarProjects = sidebarProjects
    .filter((project) => project.pinned && !serverPrimaryConnectionActive(project))
    .sort((first, second) => (first.name || '').localeCompare(second.name || ''));
  if (pinnedSidebarProjects.length) {
    const pinnedGroup = document.createElement('section');
    pinnedGroup.className = 'sidebar-server-group sidebar-pinned-group';
    pinnedGroup.innerHTML = `
      <div class="sidebar-server-group-header">
        <div class="sidebar-server-group-title"><strong>Favorites</strong></div>
      </div>
    `;
    for (const project of pinnedSidebarProjects) pinnedGroup.appendChild(renderSidebarProjectItem(project));
    sidebarGroupElements.push({ element: pinnedGroup });
  }

  for (const group of groups) {
    const summary = document.createElement('div');
    summary.className = 'dashboard-group-chip';
    summary.innerHTML = `
      <strong>${escapeHtml(group.name)}</strong>
      <span>${group.items.length} server${group.items.length === 1 ? '' : 's'}</span>
    `;
    if (els.dashboardGroupSummary) els.dashboardGroupSummary.appendChild(summary);

    const sidebarItems = group.items
      .filter((project) => sidebarProjectIds.has(project.id) && !serverPrimaryConnectionActive(project));
    const serverItems = sortServerProjects(
      group.items.filter((project) => visibleServerIds.has(project.id)),
      serverFilters.sort
    );
    const sidebarGroup = document.createElement('section');
    sidebarGroup.className = 'sidebar-server-group';
    sidebarGroup.dataset.sidebarGroup = group.name;
    sidebarGroup.innerHTML = `
      <div class="sidebar-server-group-header${sidebarQuery ? '' : ' is-reorderable'}"${sidebarQuery ? '' : ` draggable="true" data-sidebar-group-drag="${escapeHtml(group.name)}" title="Drag to reorder group"`}>
        <div class="sidebar-server-group-title">
          <strong>${escapeHtml(group.name)}</strong>
        </div>
      </div>
    `;

    const dashboardSection = document.createElement('section');
    dashboardSection.className = 'server-group-section';
    dashboardSection.innerHTML = `
      <div class="server-group-header">
        <div>
          <h2>${escapeHtml(group.name)}</h2>
          <p>${group.items.length} server${group.items.length === 1 ? '' : 's'} in this group</p>
        </div>
      </div>
      <div class="server-group-grid"></div>
    `;
    const dashboardGrid = dashboardSection.querySelector('.server-group-grid');

    for (const project of sidebarItems) {
      sidebarGroup.appendChild(renderSidebarProjectItem(project, {
        reorderable: !sidebarQuery && activeWorkspaceCanUseServer('server.update', project.id)
      }));
    }
    for (const project of group.items) {
      dashboardGrid.appendChild(renderServerCard(project));
    }
    if (serverItems.length && serverInventoryBody) {
      const groupHeading = document.createElement('div');
      groupHeading.className = 'server-inventory-group-row';
      groupHeading.innerHTML = `
        <strong>${escapeHtml(group.name)}</strong>
        <span>${serverItems.length}${hasFilterCriteria && serverItems.length !== group.items.length ? ` of ${group.items.length}` : ''} server${serverItems.length === 1 ? '' : 's'}</span>
      `;
      serverInventoryBody.appendChild(groupHeading);
      for (const project of serverItems) serverInventoryBody.appendChild(renderServerInventoryRow(project));
    }

    if (sidebarItems.length) {
      sidebarGroupElements.push({ element: sidebarGroup });
    }
    if (els.dashboardServerSections) els.dashboardServerSections.appendChild(dashboardSection);
  }

  sidebarGroupElements.forEach(({ element }) => els.projectList.appendChild(element));

  if (!visibleServerProjects.length) {
    const emptyFilters = document.createElement('div');
    emptyFilters.className = 'server-filter-empty';
    emptyFilters.innerHTML = `
      <span aria-hidden="true">${icon('filter')}</span>
      <strong>No servers match these filters</strong>
      <small>Adjust or reset the active filters to restore the inventory.</small>
    `;
    els.projectGrid.appendChild(emptyFilters);
  }

  if (!sidebarProjects.length && sidebarQuery) {
    const emptySearch = document.createElement('div');
    emptySearch.className = 'empty-project';
    emptySearch.textContent = 'No matching servers';
    els.projectList.appendChild(emptySearch);
  }
}

let sidebarDragState = null;

function clearSidebarDropIndicators() {
  els.projectList.querySelectorAll('.drop-before, .drop-after').forEach((item) => {
    item.classList.remove('drop-before', 'drop-after');
  });
}

function sidebarDropAfter(event, element) {
  const bounds = element.getBoundingClientRect();
  return event.clientY > bounds.top + bounds.height / 2;
}

function reorderSidebarGroup(sourceName, targetName, placeAfter) {
  const groups = groupProjects().map((group) => group.name);
  const sourceIndex = groups.findIndex((name) => name.toLocaleLowerCase() === sourceName.toLocaleLowerCase());
  if (sourceIndex < 0) return;
  const [source] = groups.splice(sourceIndex, 1);
  const targetIndex = groups.findIndex((name) => name.toLocaleLowerCase() === targetName.toLocaleLowerCase());
  if (targetIndex < 0) return;
  groups.splice(targetIndex + (placeAfter ? 1 : 0), 0, source);
  state.sidebarOrder.groups = groups;
  persistSidebarOrder();
}

function reorderSidebarProject(sourceId, targetId, groupName, placeAfter) {
  const group = groupProjects().find((item) => item.name.toLocaleLowerCase() === groupName.toLocaleLowerCase());
  if (!group) return;
  const projectIds = group.items.map((project) => String(project.id));
  const sourceIndex = projectIds.indexOf(String(sourceId));
  if (sourceIndex < 0) return;
  const [source] = projectIds.splice(sourceIndex, 1);
  const targetIndex = projectIds.indexOf(String(targetId));
  if (targetIndex < 0) return;
  projectIds.splice(targetIndex + (placeAfter ? 1 : 0), 0, source);

  reconcileSidebarOrder();
  const groupProjectIds = new Set(projectIds);
  let nextProjectIndex = 0;
  state.sidebarOrder.projects = state.sidebarOrder.projects.map((projectId) => (
    groupProjectIds.has(String(projectId)) ? projectIds[nextProjectIndex++] : projectId
  ));
  persistSidebarOrder();
}

function beginSidebarDrag(event) {
  if (!(event.target instanceof Element) || els.serverSearch.value.trim()) return;
  const groupHandle = event.target.closest('[data-sidebar-group-drag]');
  const projectHandle = event.target.closest('[data-sidebar-project-drag]');
  if (!groupHandle && !projectHandle) return;

  if (groupHandle) {
    sidebarDragState = { type: 'group', group: groupHandle.dataset.sidebarGroupDrag };
    groupHandle.closest('.sidebar-server-group')?.classList.add('is-dragging');
  } else {
    const projectItem = projectHandle.closest('.project-item');
    sidebarDragState = {
      type: 'project',
      projectId: projectHandle.dataset.sidebarProjectDrag,
      group: projectItem?.dataset.sidebarGroup || ''
    };
    projectItem?.classList.add('is-dragging');
  }

  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', sidebarDragState.type);
}

function updateSidebarDragTarget(event) {
  if (!sidebarDragState || !(event.target instanceof Element)) return;
  const target = sidebarDragState.type === 'group'
    ? event.target.closest('.sidebar-server-group[data-sidebar-group]:not(.sidebar-pinned-group)')
    : event.target.closest('.project-item[data-sidebar-project]');
  if (!target) return;
  if (sidebarDragState.type === 'project' && target.dataset.sidebarGroup.toLocaleLowerCase() !== sidebarDragState.group.toLocaleLowerCase()) return;

  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  clearSidebarDropIndicators();
  target.classList.add(sidebarDropAfter(event, target) ? 'drop-after' : 'drop-before');
}

function finishSidebarDrop(event) {
  if (!sidebarDragState || !(event.target instanceof Element)) return;
  const target = sidebarDragState.type === 'group'
    ? event.target.closest('.sidebar-server-group[data-sidebar-group]:not(.sidebar-pinned-group)')
    : event.target.closest('.project-item[data-sidebar-project]');
  if (!target) return;
  if (sidebarDragState.type === 'project' && target.dataset.sidebarGroup.toLocaleLowerCase() !== sidebarDragState.group.toLocaleLowerCase()) return;

  event.preventDefault();
  const placeAfter = sidebarDropAfter(event, target);
  if (sidebarDragState.type === 'group') {
    reorderSidebarGroup(sidebarDragState.group, target.dataset.sidebarGroup, placeAfter);
  } else {
    reorderSidebarProject(sidebarDragState.projectId, target.dataset.sidebarProject, sidebarDragState.group, placeAfter);
  }
  sidebarDragState = null;
  renderProjects();
}

function endSidebarDrag() {
  sidebarDragState = null;
  clearSidebarDropIndicators();
  els.projectList.querySelectorAll('.is-dragging').forEach((item) => item.classList.remove('is-dragging'));
}

function renderTemplatesLegacy() {
  els.templateList.innerHTML = '';
  const query = els.templateSearch.value.trim().toLowerCase();
  const visibleTemplates = state.templates.filter((template) => {
    const category = normalizeTemplateCategory(template.category);
    const categoryMatches = state.activeTemplateCategory === 'All' || category === state.activeTemplateCategory;
    const commands = Array.isArray(template.commands) ? template.commands.join('\n') : '';
    const variables = extractTemplateVariables(template.commands || []).join('\n');
    const searchMatches = !query || `${template.name || ''}\n${category}\n${commands}\n${variables}`.toLowerCase().includes(query);
    return categoryMatches && searchMatches;
  });

  if (!state.templates.length) {
    const empty = document.createElement('div');
    empty.className = 'template-empty';
    empty.innerHTML = '<strong>No templates</strong><span>Create reusable command lists.</span>';
    els.templateList.appendChild(empty);
    return;
  }

  if (!visibleTemplates.length) {
    const empty = document.createElement('div');
    empty.className = 'template-empty';
    empty.innerHTML = '<strong>No matching templates</strong><span>Try another category or search.</span>';
    els.templateList.appendChild(empty);
    return;
  }

  for (const template of visibleTemplates) {
    const variableCount = extractTemplateVariables(template.commands || []).length;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `template-item ${state.activeTemplateId === template.id ? 'active' : ''}`;
    item.innerHTML = `
      <span class="template-item-icon">${icon('templates')}</span>
      <strong>${escapeHtml(template.name || 'Untitled template')}</strong>
      <span>${template.commands?.length || 0} commands${variableCount ? ` · ${variableCount} variables` : ''}</span>
      <span class="template-item-action">${icon('chevron-right')}</span>
    `;
    setTemplateMetaLine(item, template, variableCount);
    item.addEventListener('click', () => selectTemplate(template.id));
    els.templateList.appendChild(item);
  }
}

function setTemplateMetaLineLegacy(item, template, variableCount) {
  const meta = item.querySelector('span:not(.template-item-icon):not(.template-item-action)');
  if (!meta) return;
  const category = normalizeTemplateCategory(template.category);
  const variableText = variableCount ? ` - ${variableCount} variables` : '';
  const scopeText = isBuiltInTemplate(template) ? 'Library - ' : '';
  meta.textContent = `${scopeText}${category} - ${template.commands?.length || 0} commands${variableText}`;
}

function renderTemplates() {
  els.templateList.innerHTML = '';
  const query = els.templateSearch.value.trim().toLowerCase();
  const visibleTemplates = state.templates.filter((template) => {
    const category = normalizeTemplateCategory(template.category);
    const categoryMatches = state.activeTemplateCategory === 'All' || category === state.activeTemplateCategory;
    const commands = Array.isArray(template.commands) ? template.commands.join('\n') : '';
    const variables = extractTemplateVariables(template.commands || []).join('\n');
    const searchMatches = !query || `${template.name || ''}\n${category}\n${commands}\n${variables}`.toLowerCase().includes(query);
    return categoryMatches && searchMatches;
  });

  if (!state.templates.length) {
    const empty = document.createElement('div');
    empty.className = 'template-empty';
    empty.innerHTML = '<strong>No templates</strong><span>Create reusable command lists.</span>';
    els.templateList.appendChild(empty);
    return;
  }

  if (!visibleTemplates.length) {
    const empty = document.createElement('div');
    empty.className = 'template-empty';
    empty.innerHTML = '<strong>No matching templates</strong><span>Try another category or search.</span>';
    els.templateList.appendChild(empty);
    return;
  }

  for (const template of visibleTemplates) {
    const variableCount = extractTemplateVariables(template.commands || []).length;
    const sourceLabel = isBuiltInTemplate(template) ? 'Default' : 'Own';
    const badgeClass = isBuiltInTemplate(template) ? 'template-badge' : 'template-badge own';
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `template-item ${state.activeTemplateId === template.id ? 'active' : ''}`;
    item.innerHTML = `
      <span class="template-item-icon">${icon('templates')}</span>
      <strong>${escapeHtml(template.name || 'Untitled template')}</strong>
      <span class="template-item-meta">
        <span class="template-item-meta-text"></span>
        <span class="${badgeClass}">${sourceLabel}</span>
      </span>
      <span class="template-item-action">${icon('chevron-right')}</span>
    `;
    setTemplateMetaLine(item, template, variableCount);
    item.addEventListener('click', () => selectTemplate(template.id));
    els.templateList.appendChild(item);
  }
}

function setTemplateMetaLine(item, template, variableCount) {
  const meta = item.querySelector('.template-item-meta-text');
  if (!meta) return;
  const category = normalizeTemplateCategory(template.category);
  const variableText = variableCount ? ` - ${variableCount} variables` : '';
  meta.textContent = `${category} - ${template.commands?.length || 0} commands${variableText}`;
}

function selectTemplate(templateId) {
  const template = getTemplateById(templateId);
  if (!template) return;
  state.activeTemplateId = template.id;
  els.templateName.value = template.name || '';
  els.templateCategory.value = normalizeTemplateCategory(template.category);
  els.templateCommands.value = Array.isArray(template.commands) ? template.commands.join('\n') : '';
  renderTemplateVariableSummary(template.commands || []);
  renderTemplateEditorState(template);
  els.templateEditorEmptyState.classList.add('hidden');
  els.templatePageForm.classList.remove('hidden');
  renderTemplates();
}

function newTemplate() {
  state.activeTemplateId = '';
  els.templateName.value = '';
  els.templateCategory.value = '';
  els.templateCommands.value = '';
  renderTemplateVariableSummary([]);
  renderTemplateEditorState(null);
  els.templateEditorEmptyState.classList.add('hidden');
  els.templatePageForm.classList.remove('hidden');
  renderTemplates();
}

function closeTemplateEditor() {
  state.activeTemplateId = '';
  els.templateName.value = '';
  els.templateCategory.value = '';
  els.templateCommands.value = '';
  renderTemplateVariableSummary([]);
  renderTemplateEditorState(null);
  els.templatePageForm.classList.add('hidden');
  els.templateEditorEmptyState.classList.remove('hidden');
  renderTemplates();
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
      ['Server', `${serverGroupName(project)} - Windows`],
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
    ['Server', `${serverGroupName(project)} - ${project.serverType || '-'}`],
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
  els.ftpStatus.textContent = message;
  els.ftpWorkspace.classList.toggle('terminal-connected', state.ftpConnected);
  els.connectFtpButton.disabled = state.ftpConnected
    || !activeWorkspaceCanUseServer('server.terminal.open', state.activeProject?.id);
  els.disconnectFtpButton.disabled = !state.ftpSessionId;
  els.ftpPathInput.disabled = !state.ftpConnected;
  els.ftpBackButton.disabled = !state.ftpConnected || !state.ftpBackStack.length;
  els.ftpForwardButton.disabled = !state.ftpConnected || !state.ftpForwardStack.length;
  els.ftpRemoteFilter.disabled = !state.ftpConnected;
  if (!state.ftpConnected) resetFtpDropState();
  renderFtpActionState();
  renderProjects();
}

function updateLocalFtpStatus(message = 'Local files') {
  els.ftpLocalStatus.textContent = message;
  els.ftpLocalPathInput.disabled = !state.activeProject;
  els.ftpLocalPathPickerButton.disabled = !state.activeProject;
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
    <span class="ftp-name">${icon(entry.type === 'directory' ? 'folder-open' : 'templates')}<strong>${escapeHtml(entry.name)}</strong></span>
    <span>${escapeHtml(formatFtpDate(entry.modifiedAt))}</span>
    <span>${entry.type === 'directory' ? '-' : escapeHtml(formatBytes(entry.size))}</span>
    <span>${escapeHtml(entry.mode || (entry.type === 'directory' ? 'folder' : 'file'))}</span>
  `;
  row.addEventListener('click', onSelect);
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    onSelect();
    if (onContextMenu) onContextMenu(event);
  });
  row.addEventListener('dblclick', () => {
    if (entry.type === 'directory') onOpen();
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
  els.ftpLocalPathInput.value = state.ftpLocalCurrentPath || '';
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

  const entries = filteredEntries(state.ftpLocalEntries, state.ftpLocalFilter);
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
          renderFtpBrowser();
        },
        () => openLocalFtpPath(entry.path, { pushHistory: true }).catch((error) => showAlert(error.message || 'Could not open local folder.')),
        (event) => showFtpContextMenu(event, 'local', entry)
      )
    );
  }
}

function renderRemoteFtpBrowser() {
  els.ftpPathInput.value = state.ftpCurrentPath || '/';
  els.ftpRemoteFilter.value = state.ftpRemoteFilter;
  els.ftpFileList.innerHTML = '';

  if (!state.ftpConnected) {
    const empty = document.createElement('div');
    empty.className = 'ftp-empty';
    empty.textContent = 'Connect FTP to browse this server.';
    empty.addEventListener('contextmenu', (event) => showFtpContextMenu(event, 'remote'));
    els.ftpFileList.appendChild(empty);
    return;
  }

  const entries = filteredEntries(state.ftpEntries, state.ftpRemoteFilter);
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'ftp-empty';
    empty.textContent = state.ftpRemoteFilter ? 'No server matches.' : 'This server folder is empty. Drop files or folders here to upload.';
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
          renderFtpBrowser();
        },
        () => openFtpPath(entry.path, { pushHistory: true }).catch((error) => showAlert(error.message || 'Could not open server folder.')),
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
  const activeProjectId = String(projectId || '').trim();
  if (!activeProjectId) return;

  const ftpSession = getFtpSession(activeProjectId, true);
  if (ftpSession?.localLoaded && ftpSession.localCurrentPath) return;

  let targetPath = ftpSession?.localCurrentPath || '';
  if (!targetPath) {
    const localSettings = await window.deployerx.getProjectLocalSettings(activeProjectId);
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
    if (!targetPath) throw error;
    await window.deployerx.setProjectLocalSettings(activeProjectId, { ftpLocalPath: '' });
    await refreshLocalFtpList(undefined, { persist: false, projectId: activeProjectId });
    showAlert('Your saved local folder was not found, so the FTP pane opened your home folder instead.');
  }
}

async function refreshLocalFtpList(pathOverride = state.ftpLocalCurrentPath, options = {}) {
  const targetProjectId = String(options.projectId || state.activeProject?.id || '').trim();
  const previousPath = state.ftpLocalCurrentPath;
  const result = await withFileActivity('Loading local files...', () => window.deployerx.localList({ path: pathOverride || undefined }));
  if (targetProjectId && state.activeProject?.id !== targetProjectId) return;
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

async function refreshFtpList(pathOverride = state.ftpCurrentPath, options = {}) {
  if (!state.ftpSessionId) return;
  const previousPath = state.ftpCurrentPath;
  updateFtpStatus('Loading...', true);
  try {
    const result = await withFileActivity('Loading server files...', () =>
      window.deployerx.ftpList({
        sessionId: state.ftpSessionId,
        path: pathOverride || '/'
      })
    );
    state.ftpCurrentPath = result.path || pathOverride || '/';
    state.ftpParentPath = result.parentPath || parentFtpPath(state.ftpCurrentPath);
    state.ftpEntries = Array.isArray(result.items) ? result.items : [];
    state.ftpSelectedPath = '';
    if (options.pushHistory && previousPath && previousPath !== state.ftpCurrentPath) {
      state.ftpBackStack.push(previousPath);
      state.ftpForwardStack = [];
    }
    updateFtpStatus('Connected', true);
    renderFtpBrowser();
  } catch (error) {
    updateFtpStatus(state.ftpConnected ? 'Connected' : 'Not connected', state.ftpConnected);
    throw error;
  }
}

async function connectFtp() {
  if (!state.activeProject || state.ftpSessionId || pendingActions.has('ftp:connect')) return;
  if (!activeWorkspaceCanUseServer('server.terminal.open', state.activeProject.id)) {
    showAlert('You do not have permission to open a remote session for this server.');
    return;
  }
  const ftpUsers = Array.isArray(state.activeProject.ftp?.users) ? state.activeProject.ftp.users.filter((user) => user?.id) : [];
  const selectedUser = await promptForFtpUser(state.activeProject);
  if (ftpUsers.length > 1 && !selectedUser) return;
  const connectionProject = selectedUser ? {
    ...state.activeProject,
    ftp: {
      ...state.activeProject.ftp,
      username: selectedUser.username,
      authType: selectedUser.authType,
      password: selectedUser.password,
      privateKey: selectedUser.privateKey,
      passphrase: selectedUser.passphrase
    }
  } : state.activeProject;
  try {
    updateFtpStatus('Connecting...', false);
    const sessionId = `${Date.now()}`;
    const response = await withButtonLoading('ftp:connect', els.connectFtpButton, () =>
      window.deployerx.ftpConnect({
        sessionId,
        project: connectionProject
      })
    );
    if (!response) return;
    if (response.ok === false) {
      const failure = response.error || {};
      throw Object.assign(new Error(failure.message || 'Could not connect FTP.'), { code: failure.code || 'FTP_CONNECT_FAILED' });
    }
    state.ftpSessionId = response.sessionId || sessionId;
    state.ftpCurrentPath = response.path || '/';
    state.ftpEntries = [];
    state.ftpBackStack = [];
    state.ftpForwardStack = [];
    updateFtpStatus('Connected', true);
    if (!state.ftpLocalLoaded) await ensureActiveProjectLocalFtpReady();
    await refreshFtpList(state.ftpCurrentPath);
  } catch (error) {
  state.ftpSessionId = null;
  state.ftpConnected = false;
  state.ftpCurrentPath = '/';
  state.ftpParentPath = '/';
  state.ftpEntries = [];
  state.ftpSelectedPath = '';
  state.ftpBackStack = [];
  state.ftpForwardStack = [];
    updateFtpStatus('Connection failed', false);
    renderFtpBrowser();
    showAlert(error.message || 'Could not connect FTP.');
  }
}

async function disconnectFtp() {
  if (!state.ftpSessionId || pendingActions.has('ftp:disconnect')) return;
  await withButtonLoading('ftp:disconnect', els.disconnectFtpButton, () => window.deployerx.ftpDisconnect(state.ftpSessionId));
  state.ftpSessionId = null;
  state.ftpConnected = false;
  state.ftpCurrentPath = '/';
  state.ftpParentPath = '/';
  state.ftpEntries = [];
  state.ftpSelectedPath = '';
  state.ftpBackStack = [];
  state.ftpForwardStack = [];
  renderFtpBrowser();
}

async function openLocalFtpPath(localPath, options = {}) {
  await refreshLocalFtpList(localPath || els.ftpLocalPathInput.value, options);
}

async function chooseLocalFtpPath() {
  if (!state.activeProject) return;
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
  moveFocusBeforeHide(els.ftpContextMenu);
  els.ftpContextMenu.classList.add('hidden');
  els.ftpContextMenu.setAttribute('aria-hidden', 'true');
}

function promptFileName(title, currentName = '') {
  const value = window.prompt(title, currentName);
  if (value === null) return '';
  return value.trim();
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
  const name = promptFileName('Rename local item', entry.name);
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
  const name = promptFileName('Rename server item', entry.name);
  if (!name || name === entry.name) return;
  await window.deployerx.ftpRename({ sessionId: state.ftpSessionId, entry, name });
  await refreshFtpList();
  showToast('Server item renamed');
}

async function createFtpFolderFromMenu(pane) {
  const name = promptFileName('New folder name');
  if (!name) return;
  if (pane === 'local') await makeLocalFtpFolder(name);
  else await makeFtpFolder(name);
}

function getFtpContextItems(pane, entry) {
  const isLocal = pane === 'local';
  const hasEntry = Boolean(entry);
  const canUseLocalDirectory = Boolean(state.ftpLocalCurrentPath);
  const canUseRemoteDirectory = Boolean(state.ftpConnected && state.ftpSessionId);

  return [
    {
      label: 'Open',
      disabled: !hasEntry || (!isLocal && !canUseRemoteDirectory),
      action: () => (isLocal ? openLocalFtpEntry(entry) : openRemoteFtpEntry(entry))
    },
    {
      label: 'Open with...',
      disabled: !hasEntry || entry.type === 'directory' || (!isLocal && !canUseRemoteDirectory),
      action: () => (isLocal ? openLocalFtpEntryWith(entry) : openRemoteFtpEntryWith(entry))
    },
    {
      label: isLocal ? 'Upload' : 'Download',
      disabled: !hasEntry || (isLocal ? !canUseRemoteDirectory : !canUseLocalDirectory),
      action: () => (isLocal ? uploadFtpFile(entry) : downloadFtpFile(entry))
    },
    {
      label: 'Copy to target directory',
      disabled: !hasEntry || (isLocal ? !canUseRemoteDirectory : !canUseLocalDirectory),
      action: () => (isLocal ? uploadFtpFile(entry) : downloadFtpFile(entry))
    },
    {
      label: 'Rename',
      disabled: !hasEntry || (!isLocal && !canUseRemoteDirectory),
      action: () => (isLocal ? renameLocalFtpEntry(entry) : renameRemoteFtpEntry(entry))
    },
    {
      label: 'Delete',
      disabled: !hasEntry || (!isLocal && !canUseRemoteDirectory),
      action: () => (isLocal ? deleteLocalFtpEntry(entry) : deleteFtpEntry(entry))
    },
    {
      label: 'Refresh',
      disabled: isLocal ? !canUseLocalDirectory : !canUseRemoteDirectory,
      action: () => (isLocal ? refreshLocalFtpList() : refreshFtpList())
    },
    {
      label: 'New folder',
      disabled: isLocal ? !canUseLocalDirectory : !canUseRemoteDirectory,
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
    const button = document.createElement('button');
    button.type = 'button';
    button.role = 'menuitem';
    button.textContent = item.label;
    button.disabled = Boolean(item.disabled);
    button.addEventListener('click', () => {
      hideFtpContextMenu();
      Promise.resolve(item.action()).catch((error) => showAlert(error.message || 'Could not complete this action.'));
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
}

function recordFtpTransferUndo(action) {
  const ftpSession = getFtpSession(state.activeProject?.id, true);
  if (!ftpSession) return;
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
        throw new Error('Reconnect to the same FTP session before undoing this upload.');
      }
      await withFileActivity('Undoing upload...', async () => {
        for (const entry of [...action.entries].reverse()) {
          await window.deployerx.ftpDelete({ sessionId: state.ftpSessionId, entry });
        }
      });
      await refreshFtpList();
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
  if (!state.ftpSessionId || !paths.length || pendingActions.has('ftp:upload')) return;

  const label = paths.length === 1 ? fileNameFromPath(paths[0]) : `${paths.length} items`;
  const remoteDirectory = remoteDirectoryOverride || state.ftpCurrentPath;
  const canUndo = remoteDirectory === state.ftpCurrentPath;
  const existingRemoteNames = new Set(state.ftpEntries.map((entry) => entry.name));
  const localEntriesByPath = new Map(state.ftpLocalEntries.map((entry) => [entry.path, entry]));
  const uploadedEntries = [];
  try {
    await withFileActivity(`Uploading ${label}...`, () =>
      withButtonLoading('ftp:upload', null, async () => {
        for (const localPath of paths) {
          const result = await window.deployerx.ftpUpload({
            sessionId: state.ftpSessionId,
            localPath,
            remoteDirectory
          });
          const localEntry = localEntriesByPath.get(localPath);
          if (canUndo && localEntry && !existingRemoteNames.has(localEntry.name) && result?.remotePath) {
            uploadedEntries.push({ path: result.remotePath, type: localEntry.type });
          }
        }
      })
    );
    await refreshFtpList();
    if (uploadedEntries.length === paths.length) {
      recordFtpTransferUndo({ kind: 'upload', sessionId: state.ftpSessionId, entries: uploadedEntries });
    }
    showToast(paths.length === 1 ? `Uploaded ${label}` : `Uploaded ${paths.length} items`);
  } catch (error) {
    showAlert(error.message || 'Could not upload item.');
  }
}

function canDropOnFtpRemote(dataTransfer) {
  const hasLocalItems = hasFtpDragType(dataTransfer, FTP_LOCAL_DRAG_TYPE) || hasDraggedFiles(dataTransfer);
  return Boolean(hasLocalItems && state.ftpConnected && state.ftpSessionId && !pendingActions.has('ftp:upload'));
}

function canDropOnFtpLocal(dataTransfer) {
  return Boolean(
    hasFtpDragType(dataTransfer, FTP_REMOTE_DRAG_TYPE) &&
      state.ftpConnected &&
      state.ftpSessionId &&
      state.ftpLocalCurrentPath &&
      !pendingActions.has('ftp:download')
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
    showAlert('Connect FTP before dropping files to upload.');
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
  if (!state.ftpSessionId || !remoteEntries.length || pendingActions.has('ftp:download')) return;
  const localDirectory = localDirectoryOverride || state.ftpLocalCurrentPath;
  const label = remoteEntries.length === 1 ? remoteEntries[0].name : `${remoteEntries.length} items`;
  const canUndo = localDirectory === state.ftpLocalCurrentPath;
  const existingLocalNames = new Set(state.ftpLocalEntries.map((entry) => entry.name));
  const downloadedEntries = [];
  try {
    await withFileActivity(`Downloading ${label}...`, () =>
      withButtonLoading('ftp:download', null, async () => {
        for (const entry of remoteEntries) {
          const result = await window.deployerx.ftpDownloadToDirectory({
            sessionId: state.ftpSessionId,
            entry,
            localDirectory
          });
          if (canUndo && !existingLocalNames.has(entry.name) && result?.localPath) {
            downloadedEntries.push({ path: result.localPath, type: entry.type });
          }
        }
      })
    );
    await refreshLocalFtpList();
    if (downloadedEntries.length === remoteEntries.length) {
      recordFtpTransferUndo({ kind: 'download', entries: downloadedEntries });
    }
    showToast(remoteEntries.length === 1 ? `Downloaded ${label}` : `Downloaded ${remoteEntries.length} items`);
  } catch (error) {
    showAlert(error.message || 'Could not download item.');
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
    showAlert('Connect FTP before dropping server items to download.');
    return;
  }
  if (!state.ftpLocalCurrentPath) {
    showAlert('Choose a local folder before downloading server items.');
    return;
  }
  if (!dragData?.entry?.path) {
    showAlert('Could not read the dropped server item.');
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
  if (!state.ftpSessionId || pendingActions.has('ftp:mkdir')) return;
  const name = String(nameOverride || '').trim();
  if (!name) return;
  try {
    await withButtonLoading('ftp:mkdir', null, () =>
      window.deployerx.ftpMkdir({
        sessionId: state.ftpSessionId,
        remoteDirectory: state.ftpCurrentPath,
        name
      })
    );
    await refreshFtpList();
    showToast('Server folder created');
  } catch (error) {
    showAlert(error.message || 'Could not create server folder.');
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
  if (!state.ftpSessionId || !entry || pendingActions.has('ftp:delete')) return;
  const ok = await confirmDangerousAction(
    `Delete server "${entry.name}"?`,
    entry.type === 'directory' ? 'This deletes the server folder and its contents.' : 'This action cannot be undone.',
    'Delete'
  );
  if (!ok) return;
  try {
    await withButtonLoading('ftp:delete', null, () =>
      window.deployerx.ftpDelete({
        sessionId: state.ftpSessionId,
        entry
      })
    );
    await refreshFtpList();
    showToast('Server item deleted');
  } catch (error) {
    showAlert(error.message || 'Could not delete server item.');
  }
}

function populateProjectView(project) {
  const normalizedProject = normalizeProject(project);
  const projectChanged = Boolean(state.activeProject?.id && state.activeProject.id !== normalizedProject.id);
  if (projectChanged && state.sshEditor.dirty) saveSshEditorFile().catch(() => {});
  if (projectChanged) {
    clearTimeout(sshEditorAutosaveTimer);
    state.sshEditor = { sessionId: '', path: '', dirty: false, saving: false };
    setSshEditorValue('');
    setSshRailView('directory');
  }
  const windowsServer = isRdpProject(normalizedProject);
  state.activeProject = structuredClone(normalizedProject);
  applyWorkspaceProjectPermissionControls(state.activeProject);
  if (!windowsServer) {
    state.activeProjectTab = normalizedProject.ftp?.host && !normalizedProject.ssh?.host ? 'ftp' : 'ssh';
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
  els.rdpToolbarLabel.textContent = windowsServer
    ? `${remoteConnection.host || 'Windows'}:${remotePort}`
    : 'Windows Remote Desktop';
  els.rdpConnectTitle.textContent = remoteProtocol === 'rdp' ? 'Windows Remote Desktop' : 'Windows VNC';
  els.rdpCanvas.classList.toggle('hidden', remoteProtocol !== 'rdp');
  els.vncCanvas.classList.toggle('hidden', remoteProtocol !== 'vnc');
  els.activeProjectName.textContent = normalizedProject.name || 'Untitled Server';
  renderDetailsSummary(normalizedProject);
  updateVncDisplaySelector(vncDisplays, selectedVncDisplayId);

  if (windowsServer) {
    prepareRdpClient(remoteProtocol).catch(() => {});
    const currentSession = state.rdpSessionId && state.rdpProjectId === normalizedProject.id;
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

  const terminalSession = getTerminalSession(normalizedProject.id, true);
  getFtpSession(normalizedProject.id, true);
  applyTerminalSessionToState(normalizedProject.id);
  applyFtpSessionToState(normalizedProject.id);
  renderDetailsSummary(normalizedProject, terminalSession);
  renderVisibleTerminalSession(terminalSession);
  updateTerminalStatus(terminalSession.status || (terminalSession.connected ? 'Connected' : 'Not connected'), terminalSession.connected);
  updateFtpStatus(state.ftpConnected ? 'Connected' : 'Not connected', state.ftpConnected);
  els.projectTemplateSelect.value = '';
  renderProjectTemplateDropdown();
  els.commands.value = Array.isArray(normalizedProject.commands) ? normalizedProject.commands.join('\n') : '';
  showView('project');
  renderProjects();
  setProjectTab(state.activeProjectTab);
  if (terminalSession.connected && terminalSession.sessionId) {
    if (!terminalSession.homeDirectory) ensureTerminalHomeDirectory(terminalSession.sessionId).catch(() => {});
    else refreshSshDirectory(terminalSession).catch(() => {});
  }
  if (state.activeProjectTab === 'ftp' && !state.ftpLocalLoaded) {
    ensureActiveProjectLocalFtpReady(normalizedProject.id).catch((error) => showAlert(error.message || 'Could not load local files.'));
  }
  requestAnimationFrame(() => {
    if (state.activeProjectTab === 'ftp') {
      if (!state.ftpSessionId) els.connectFtpButton.focus();
      return;
    }
    fitTerminal();
    if (!state.activeTerminalSessionId) els.connectTerminalButton.focus();
  });
}

function activeProjectLoadWorkspaceId() {
  return state.setup.mode === 'cloud' ? String(state.teams.activeTeamId || '') : 'local';
}

async function refreshProjectsAndTemplates() {
  const requestedWorkspaceId = activeProjectLoadWorkspaceId();
  const data = await window.deployerx.listProjects();
  if (requestedWorkspaceId !== activeProjectLoadWorkspaceId()) return false;
  if (data.workspaceAccess) applyActiveWorkspaceAccess(data.workspaceAccess);
  if (data.cloudError) {
    if (cloudProjectsLastError !== data.cloudError) showToast(data.cloudError);
    cloudProjectsLastError = data.cloudError;
    scheduleCloudProjectsRetry(data.cloudRetryAt);
    return false;
  }

  clearCloudProjectsRetry();
  const activeProjectId = state.activeProject?.id || '';
  const nextProjects = (data.projects || []).map(normalizeProject);
  // A transient cloud response must not make an actively connected server
  // disappear from the workspace. Explicit deletes disconnect the project
  // first, so preserving only active connections does not resurrect deletes.
  const nextProjectIds = new Set(nextProjects.map((project) => String(project.id)));
  const activeMissingProjects = state.projects.filter((project) => (
    !nextProjectIds.has(String(project.id))
      && serverPrimaryConnectionActive(project)
      && activeWorkspaceCanUseServer('server.view', project.id)
  ));
  state.projects = [...nextProjects, ...activeMissingProjects];
  state.serverGroups = readStoredServerGroups();
  rememberServerGroups(...state.projects.map((project) => project.group));
  state.sidebarOrder = readStoredSidebarOrder();
  reconcileSidebarOrder();
  state.templates = (data.templates || []).map(normalizeTemplate);
  if (activeProjectId) {
    state.activeProject = state.projects.find((project) => project.id === activeProjectId) || null;
    if (!state.activeProject && state.currentView === 'project') showView('servers');
  }
  const monitoringProject = syncServerMonitoringProjectSelection();
  renderTemplateCategories();
  renderTemplates();
  renderTemplateSelect();
  renderProjects();
  renderServerGroupsSettings();
  if (state.currentView === 'server-monitoring' && monitoringProject) {
    await selectServerForMonitoring(monitoringProject.id);
  }
  return true;
}

function startWorkspaceAutoRefresh() {
  clearInterval(workspaceRefreshTimer);
  workspaceRefreshTimer = setInterval(() => {
    if (workspaceRefreshInFlight || state.setup.mode !== 'cloud' || !state.teams.activeTeamId || pendingActions.size) return;
    if (document.querySelector('.modal:not(.hidden)')) return;
    workspaceRefreshInFlight = true;
    refreshProjectsAndTemplates().catch(() => {}).finally(() => {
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
    refreshProjectsAndTemplates().catch(() => {});
  }, Math.max(2500, Math.min(2_147_483_647, Number(retryAt) - Date.now() || 0)));
}

async function loadProjects() {
  const workspaceId = activeProjectLoadWorkspaceId();
  if (projectLoadPromise && projectLoadWorkspaceId === workspaceId) return projectLoadPromise;
  const loadPromise = (async () => {
    try {
      const loaded = await refreshProjectsAndTemplates();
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
    ? 'You do not have permission to change this server.'
    : 'You do not have permission to create servers.');
  const saved = normalizeProject(await window.deployerx.saveProject(normalizeProject(project)));
  const index = state.projects.findIndex((item) => item.id === saved.id);
  if (index >= 0) state.projects[index] = saved;
  else state.projects.unshift(saved);
  if (state.activeProject?.id === saved.id) state.activeProject = structuredClone(saved);
  if (saved.group) rememberServerGroups(saved.group);
  return saved;
}

function exportPickerItems(type = state.exportPicker.type) {
  if (type === 'projects') {
    return state.projects.map((project) => ({
      id: String(project.id),
      title: project.name || 'Untitled Server',
      meta: `${serverGroupName(project)} - ${serverTypeLabel(project.serverType)} - ${serverHost(project) || 'no host'}`
    }));
  }

  return state.templates.filter((template) => !isBuiltInTemplate(template)).map((template) => {
    const variableCount = extractTemplateVariables(template.commands || []).length;
    return {
      id: String(template.id),
      title: template.name || 'Untitled template',
      meta: `${template.commands?.length || 0} commands${variableCount ? ` - ${variableCount} variables` : ''}`
    };
  });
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

function openExportPicker(type) {
  const items = exportPickerItems(type);
  if (!items.length) {
    showToast(type === 'projects' ? 'No servers to export' : 'No templates to export');
    return;
  }

  state.exportPicker = {
    type,
    selectedIds: new Set(items.map((item) => item.id))
  };
  els.exportPickerTitle.textContent = type === 'projects' ? 'Export servers' : 'Export templates';
  els.exportPickerSubtitle.textContent =
    type === 'projects' ? 'Choose the servers to include in this JSON export.' : 'Choose the templates to include in this JSON export.';
  els.exportPickerSearch.placeholder = type === 'projects' ? 'Search servers' : 'Search templates';
  els.exportPickerSearch.value = '';
  setModalVisible(true, els.exportPickerModal);
  renderExportPicker();
  els.exportPickerSearch.focus();
}

function closeExportPicker() {
  setModalVisible(false, els.exportPickerModal);
  state.exportPicker = {
    type: '',
    selectedIds: new Set()
  };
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
    const result =
      state.exportPicker.type === 'projects'
        ? await window.deployerx.exportProjects(selectedIds)
        : await window.deployerx.exportTemplates(selectedIds);
    if (result?.canceled) return;
    const itemName = state.exportPicker.type === 'projects' ? 'server' : 'template';
    closeExportPicker();
    showToast(`Exported ${result.count} ${itemName}${result.count === 1 ? '' : 's'}`);
  } catch (error) {
    showAlert(error.message || 'Could not export items.');
  }
}

function exportProjects() {
  openExportPicker('projects');
}

function importResultDetail(result, duplicateType = '') {
  const label = duplicateType ? `${duplicateType[0].toUpperCase()}${duplicateType.slice(1)}` : '';
  const skipped = Number(result?.[label ? `skipped${label}DuplicateCount` : 'skippedDuplicateCount'] || 0);
  const replaced = Number(result?.[label ? `replaced${label}DuplicateCount` : 'replacedDuplicateCount'] || 0);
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
    showToast(`Imported ${result.count} server${result.count === 1 ? '' : 's'}${importResultDetail(result)}`);
  } catch (error) {
    showAlert(error.message || 'Could not import servers.');
  }
}

async function exportAccount() {
  try {
    const result = await window.deployerx.exportAccount();
    if (result?.canceled) return;
    addBackupHistory('Account exported', `${result.projectCount} servers, ${result.templateCount} templates`);
    showToast(`Exported ${result.projectCount} server${result.projectCount === 1 ? '' : 's'} and ${result.templateCount} template${result.templateCount === 1 ? '' : 's'}`);
  } catch (error) {
    showAlert(error.message || 'Could not export account.');
  }
}

async function importAccount() {
  try {
    const result = await window.deployerx.importAccount();
    if (result?.canceled) return;
    await refreshProjectsAndTemplates();
    closeTemplateEditor();
    renderProjects();
    renderTemplates();
    renderTemplateSelect();
    const projectDetail = importResultDetail(result, 'server');
    const templateDetail = importResultDetail(result, 'template');
    addBackupHistory('Account imported', `${result.projectCount} servers, ${result.templateCount} templates`);
    showToast(
      `Imported ${result.projectCount} server${result.projectCount === 1 ? '' : 's'}${projectDetail} and ${result.templateCount} template${result.templateCount === 1 ? '' : 's'}${templateDetail}`
    );
  } catch (error) {
    showAlert(error.message || 'Could not import account.');
  }
}

async function saveTemplate(event) {
  event.preventDefault();
  if (pendingActions.has('template:save')) return;
  const activeTemplate = getTemplateById(state.activeTemplateId);
  const template = {
    id: isBuiltInTemplate(activeTemplate) ? '' : state.activeTemplateId,
    name: els.templateName.value.trim(),
    category: els.templateCategory.value,
    commands: normalizeCommands(els.templateCommands.value),
    variables: extractTemplateVariables(els.templateCommands.value)
  };

  if (!template.name || !template.category || !template.commands.length) {
    els.templatePageForm.reportValidity();
    return;
  }

  try {
    const result = await withButtonLoading('template:save', els.templatePageSaveButton, () =>
      window.deployerx.saveTemplate(template)
    );
    if (!result) return;
  } catch (error) {
    showAlert(error.message || 'Could not save template.');
    return;
  }

  await refreshProjectsAndTemplates();
  closeTemplateEditor();
  showToast(isBuiltInTemplate(activeTemplate) ? 'Library template saved as custom copy' : 'Template saved');
}

async function deleteTemplate() {
  if (!state.activeTemplateId || pendingActions.has('template:delete')) return;
  const templateId = state.activeTemplateId;
  const template = getTemplateById(templateId);
  if (isBuiltInTemplate(template)) {
    showAlert('Library templates cannot be deleted. Duplicate one to customize it.');
    return;
  }
  const ok = await confirmDangerousAction(
    `Delete template "${template?.name || 'Untitled template'}"?`,
    'This action cannot be undone.',
    'Delete'
  );
  if (!ok || pendingActions.has('template:delete')) return;
  try {
    await withButtonLoading('template:delete', els.deleteTemplateButton, () => window.deployerx.deleteTemplate(templateId));
  } catch (error) {
    showAlert(error.message || 'Could not delete template.');
    return;
  }

  await refreshProjectsAndTemplates();
  closeTemplateEditor();
}

function closeDuplicateTemplateModal() {
  state.duplicateTemplateDraft = null;
  els.duplicateTemplateName.value = '';
  els.duplicateTemplateCategory.value = '';
  setModalVisible(false, els.duplicateTemplateModal);
}

function openDuplicateTemplateModal() {
  if (!state.activeTemplateId) return;

  const commands = normalizeCommands(els.templateCommands.value);
  if (!commands.length) return;
  if (!els.templateCategory.value) {
    els.templatePageForm.reportValidity();
    return;
  }

  const currentName = els.templateName.value.trim() || 'Untitled template';
  state.duplicateTemplateDraft = {
    commands,
    variables: extractTemplateVariables(commands)
  };
  els.duplicateTemplateName.value = `${currentName} (copy)`;
  els.duplicateTemplateCategory.value = els.templateCategory.value;
  setModalVisible(true, els.duplicateTemplateModal);
  els.duplicateTemplateName.focus();
  els.duplicateTemplateName.select();
}

async function duplicateTemplate(event) {
  event.preventDefault();
  if (pendingActions.has('template:duplicate')) return;
  const name = els.duplicateTemplateName.value.trim();
  const category = els.duplicateTemplateCategory.value;
  const draft = state.duplicateTemplateDraft;
  if (!name || !category || !draft) {
    els.duplicateTemplateForm.reportValidity();
    return;
  }

  try {
    const result = await withButtonLoading('template:duplicate', els.duplicateTemplateSaveButton, () =>
      window.deployerx.saveTemplate({
        name,
        category,
        commands: draft.commands,
        variables: draft.variables
      })
    );
    if (!result) return;
    const saved = normalizeTemplate(result);
    await refreshProjectsAndTemplates();
    closeDuplicateTemplateModal();
    selectTemplate(saved.id);
    showToast('Template duplicated');
  } catch (error) {
    showAlert(error.message || 'Could not duplicate template.');
  }
}

function exportTemplates() {
  openExportPicker('templates');
}

async function importTemplates() {
  try {
    const result = await window.deployerx.importTemplates();
    if (result?.canceled) return;
    await refreshProjectsAndTemplates();
    closeTemplateEditor();
    showToast(`Imported ${result.count} template${result.count === 1 ? '' : 's'}${importResultDetail(result)}`);
  } catch (error) {
    showAlert(error.message || 'Could not import templates.');
  }
}

async function openProject(projectId) {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project || !activeWorkspaceCanUseServer('server.view', projectId)) return;
  populateProjectView(normalizeProject(project));
}

function openCreateModal() {
  if (!activeWorkspaceCanCreateServer()) {
    showAlert('You do not have permission to create servers.');
    return;
  }
  state.modalMode = 'create';
  state.modalDraft = blankProject();
  els.projectModalTitle.textContent = 'Add Server';
  fillModal(state.modalDraft);
  setProjectModalStep(0, { focus: false });
  setModalVisible(true, els.projectModal);
  requestAnimationFrame(() => els.modalProjectName.focus());
}

function openEditModal() {
  if (!state.activeProject) return;
  if (!activeWorkspaceCanUseServer('server.update', state.activeProject.id)) {
    showAlert('You do not have permission to change this server.');
    return;
  }
  state.modalMode = 'edit';
  els.projectModalTitle.textContent = 'Edit Server';
  fillModal(state.activeProject);
  setProjectModalStep(0, { focus: false });
  setModalVisible(true, els.projectModal);
  requestAnimationFrame(() => els.modalProjectName.focus());
}

async function commitModalProject(event) {
  event.preventDefault();
  if (pendingActions.has('project:save')) return;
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
  if (!isRdpModal() && !validateModalConnectionSettings()) return;

  let project = readModalProject();

  let saved;
  try {
    saved = await withButtonLoading('project:save', els.projectModalSaveButton, async () => {
      const hydratedProject = await ensureProjectVariables(project, project.commands, {
        title: 'Set server variables',
        detail: 'This template needs a few values before the server can be saved.',
        confirmLabel: 'Save server'
      });
      if (!hydratedProject) return null;

      project = normalizeProject(hydratedProject);
      project.commands = resolveTemplateCommands(project.commands, project);
      return saveProject(project);
    });
    if (!saved) return;
  } catch (error) {
    showAlert(error.message || 'Could not save server.');
    return;
  }

  const shouldOpenRdp = isVncServerType(saved.serverType);
  if (shouldOpenRdp && state.rdpSessionId && state.rdpProjectId === saved.id) {
    await disconnectRdp({ confirm: false });
  }
  state.activeProject = saved;
  renderProjects();
  populateProjectView(saved);
  setModalVisible(false, els.projectModal);
  if (shouldOpenRdp) requestAnimationFrame(() => connectRdp());
}

async function saveCommands() {
  if (!state.activeProject || pendingActions.has('project:commands')) return;
  const updated = {
    ...state.activeProject,
    commands: normalizeCommands(els.commands.value)
  };
  let saved;
  try {
    saved = await withButtonLoading('project:commands', els.saveCommandsButton, () => saveProject(updated));
    if (!saved) return;
  } catch (error) {
    showAlert(error.message || 'Could not save server commands.');
    return;
  }

  state.activeProject = saved;
  renderDetailsSummary(saved);
  renderProjects();
}

async function deleteCurrentProject() {
  if (!state.activeProject || pendingActions.has('project:delete')) return;
  if (!activeWorkspaceCanUseServer('server.delete', state.activeProject.id)) {
    showAlert('You do not have permission to delete this server.');
    return;
  }
  const projectId = state.activeProject.id;
  const projectName = state.activeProject.name;
  const ok = await confirmDangerousAction(
    `Delete server "${projectName}"?`,
    'This action cannot be undone.',
    'Delete'
  );
  if (!ok || pendingActions.has('project:delete')) return;
  try {
    await withButtonLoading('project:delete', els.deleteProjectButton, () => window.deployerx.deleteProject(projectId));
  } catch (error) {
    showAlert(error.message || 'Could not delete server.');
    return;
  }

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
    state.terminalRawBuffer = `${state.terminalRawBuffer}${rawText}`.slice(-4000);
    state.terminalOutputBuffer = `${state.terminalOutputBuffer}${visibleText}`.slice(-4000);
    return;
  }

  terminalSession.rawBuffer = `${terminalSession.rawBuffer || ''}${rawText}`.slice(-4000);
  terminalSession.outputBuffer = `${terminalSession.outputBuffer || ''}${visibleText}`.slice(-4000);
  const directoryMarkerConsumed = consumeTerminalDirectoryMarkers(rawText, terminalSession);
  if (!directoryMarkerConsumed) syncTerminalDirectoryFromOutput(terminalSession.outputBuffer, terminalSession);
  if (isVisibleTerminalSession(terminalSession)) {
    state.terminalRawBuffer = terminalSession.rawBuffer;
    state.terminalOutputBuffer = terminalSession.outputBuffer;
  }
}

function lastTerminalLine(terminalSession = getTerminalSessionById(state.scriptTerminalSessionId) || getTerminalSession()) {
  const lines = String(terminalSession?.outputBuffer || '').split('\n');
  return lines[lines.length - 1] || '';
}

function isShellPromptLine(line) {
  const prompt = String(line ?? '').trimEnd();
  if (!prompt || prompt.endsWith('?')) return false;

  return (
    /^\[[^\]\r\n]{1,160}\]\s*[#$]\s*$/.test(prompt) ||
    /^[A-Za-z0-9_.-]+@[\w.-]+:[^\r\n]{0,160}[#$]\s*$/.test(prompt) ||
    /^[A-Za-z0-9_.-]+@[\w.-]+\s+[^\r\n]{0,160}[#$]\s*$/.test(prompt)
  );
}

function clearScriptPromptTimer() {
  if (!state.scriptPromptTimer) return;
  clearTimeout(state.scriptPromptTimer);
  state.scriptPromptTimer = null;
}

function stopScriptQueue() {
  clearScriptPromptTimer();
  state.scriptCommandQueue = [];
  state.scriptRunnerActive = false;
  state.scriptWaitingForPrompt = false;
  state.scriptReadyMarker = '';
  state.scriptPromptMarkerActive = false;
  state.scriptTerminalSessionId = '';
}

function updateScriptStatus() {
  const terminalSession = getTerminalSessionById(state.scriptTerminalSessionId) || getTerminalSession();
  if (!state.scriptRunnerActive) {
    setTerminalSessionStatus(terminalSession, 'Connected', true);
    return;
  }

  setTerminalSessionStatus(terminalSession, `Running script (${state.scriptCommandQueue.length} queued)`, true);
}

async function runNextScriptCommand() {
  clearScriptPromptTimer();

  const terminalSession = getTerminalSessionById(state.scriptTerminalSessionId);
  if (!state.scriptRunnerActive || state.scriptWaitingForPrompt || !terminalSession?.connected) return;

  const command = state.scriptCommandQueue.shift();
  if (!command) {
    stopScriptQueue();
    setTerminalSessionStatus(terminalSession, 'Connected', true);
    return;
  }

  state.scriptWaitingForPrompt = true;
  terminalSession.outputBuffer = '';
  terminalSession.rawBuffer = '';
  if (isVisibleTerminalSession(terminalSession)) {
    state.terminalOutputBuffer = '';
    state.terminalRawBuffer = '';
  }
  updateScriptStatus();
  await sendTerminalInput(`${command}\n`, terminalSession.sessionId);
}

function createScriptPromptSetupCommand() {
  const marker = state.scriptReadyMarker;
  return `export PROMPT_COMMAND='printf "\\033]1337;${marker}\\007"'; if [ -n "$ZSH_VERSION" ]; then precmd() { printf "\\033]1337;${marker}\\007"; }; fi\n`;
}

async function prepareScriptQueue() {
  const terminalSession = getTerminalSessionById(state.scriptTerminalSessionId);
  if (!state.scriptRunnerActive || !terminalSession?.connected) return;

  state.scriptWaitingForPrompt = true;
  terminalSession.outputBuffer = '';
  terminalSession.rawBuffer = '';
  if (isVisibleTerminalSession(terminalSession)) {
    state.terminalOutputBuffer = '';
    state.terminalRawBuffer = '';
  }
  setTerminalSessionStatus(terminalSession, 'Preparing script runner', true);
  await sendTerminalInput(createScriptPromptSetupCommand(), terminalSession.sessionId);
}

function hasScriptReadyMarker(terminalSession = getTerminalSessionById(state.scriptTerminalSessionId) || getTerminalSession()) {
  if (!state.scriptReadyMarker) return false;

  return (
    String(terminalSession?.rawBuffer || '').includes(`\x1b]1337;${state.scriptReadyMarker}\x07`) ||
    String(terminalSession?.rawBuffer || '').includes(`\x1b]1337;${state.scriptReadyMarker}\x1b\\`)
  );
}

function maybeContinueScriptQueue(terminalSession = getTerminalSessionById(state.scriptTerminalSessionId)) {
  if (!state.scriptRunnerActive || !state.scriptWaitingForPrompt || !terminalSession || terminalSession.sessionId !== state.scriptTerminalSessionId) return;

  const markerSeen = hasScriptReadyMarker(terminalSession);
  if (markerSeen) state.scriptPromptMarkerActive = true;

  const promptSeen = !state.scriptPromptMarkerActive && isShellPromptLine(lastTerminalLine(terminalSession));
  if (!markerSeen && !promptSeen) return;

  clearScriptPromptTimer();
  state.scriptPromptTimer = setTimeout(() => {
    state.scriptPromptTimer = null;
    if (!state.scriptRunnerActive || !state.scriptWaitingForPrompt) return;
    if (!hasScriptReadyMarker(terminalSession) && !(!state.scriptPromptMarkerActive && isShellPromptLine(lastTerminalLine(terminalSession)))) return;

    state.scriptWaitingForPrompt = false;
    runNextScriptCommand().catch((error) => appendLog(error.message, 'error'));
  }, 150);
}

function handleTerminalData(data, terminalSession = getTerminalSession()) {
  appendTerminalSessionOutput(terminalSession, data);
  appendTerminalOutputBuffer(data, terminalSession);
  maybeContinueScriptQueue(terminalSession);
}

function resetTerminalView() {
  const terminalSession = getTerminalSession();
  if (terminalSession) {
    terminalSession.sessionId = null;
    terminalSession.connected = false;
    terminalSession.status = 'Not connected';
    terminalSession.pendingInput = '';
    terminalSession.outputBuffer = '';
    terminalSession.rawBuffer = '';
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
  state.terminalRawBuffer = '';
  stopScriptQueue();
  renderVisibleTerminalSession(terminalSession);
  updateTerminalStatus('Not connected', false);
}

async function startRun(event) {
  if (!state.activeProject) return;

  if (event?.preventDefault) event.preventDefault();
  if (!activeWorkspaceCanUseServer('server.command.execute', state.activeProject.id)) {
    showAlert('You do not have permission to run saved commands on this server.');
    return;
  }
  const rawCommands = normalizeCommands(els.commands.value);
  let hydratedProject;
  try {
    hydratedProject = await ensureProjectVariables(state.activeProject, rawCommands, {
      persist: true,
      title: 'Set script variables',
      detail: 'This script needs a few variable values before it can run in the SSH terminal.',
      confirmLabel: 'Save and run'
    });
  } catch (error) {
    showAlert(error.message || 'Could not save project variables.');
    return;
  }
  if (!hydratedProject) return;
  state.activeProject = structuredClone(normalizeProject(hydratedProject));
  renderDetailsSummary(state.activeProject);
  renderProjects();

  const commands = resolveTemplateCommands(rawCommands, state.activeProject);
  if (!commands.length) return;

  try {
    await window.deployerx.validateWorkspaceCommands({ projectId: state.activeProject.id, commands });
  } catch (error) {
    showAlert(error.message || 'You do not have permission to run these commands.');
    return;
  }

  if (!state.terminalConnected) {
    updateTerminalStatus('Connect SSH to run scripts', false);
    return;
  }

  stopScriptQueue();
  state.scriptCommandQueue = [...commands];
  state.scriptRunnerActive = true;
  state.scriptWaitingForPrompt = false;
  state.scriptReadyMarker = `__DEPLOYERX_READY_${Date.now()}_${Math.random().toString(36).slice(2)}__`;
  state.scriptPromptMarkerActive = false;
  state.scriptTerminalSessionId = state.activeTerminalSessionId || '';
  state.terminalOutputBuffer = '';
  state.terminalRawBuffer = '';

  await prepareScriptQueue();
}

async function ensureTerminal(terminalSession, project) {
  if (!project || !terminalSession) return false;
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
  terminalSession.output = 'Ready.\r\n';
  terminalSession.pendingInput = '';
  terminalSession.outputBuffer = '';
  terminalSession.rawBuffer = '';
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
    renderVisibleTerminalSession(terminalSession);
    updateTerminalStatus('Connecting...');
  } else {
    renderTerminalTabs(project.id);
    renderProjects();
  }
  appendLog(`Opening terminal: ${project.name}\n`);

  const response = await window.deployerx.startTerminal({
    sessionId,
    project,
    cols: terminal.cols,
    rows: terminal.rows,
    startupDirectory
  });
  const nextSessionId = response.sessionId || sessionId;
  if (nextSessionId !== sessionId) {
    removeTerminalSessionRegistration(sessionId);
    state.terminalSessionProjectIds[nextSessionId] = project.id;
  }
  terminalSession.sessionId = nextSessionId;
  if (isVisibleTerminalSession(terminalSession)) {
    state.activeTerminalSessionId = nextSessionId;
    updateTerminalStatus('Connecting...');
  } else {
    renderTerminalTabs(project.id);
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
  const terminalSession = getTerminalSessionById(sessionId) || getTerminalSession();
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
    'Disconnect the active terminal session?',
    'Running shell commands in this terminal session will be stopped.',
    'Disconnect'
  );
  if (!ok) return;
  stopScriptQueue();
  await window.deployerx.stopTerminal(sessionId);
}

async function connectTerminal(project = state.activeProject, terminalSession = getTerminalSession(project?.id, true), options = {}) {
  if (!project || !terminalSession || terminalSession.sessionId || terminalSession.connected) return;
  if (!activeWorkspaceCanUseServer('server.terminal.open', project.id)) {
    showAlert('You do not have permission to open a remote session for this server.');
    return;
  }
  try {
    const selectedUser = options.useDefaultUser
      ? defaultTerminalUser(project)
      : await promptForTerminalUser(project, terminalSession);
    if (!selectedUser) return;
    terminalSession.sshUserId = selectedUser.id;
    terminalSession.sshUsername = selectedUser.username;
    if (isVisibleTerminalSession(terminalSession)) renderDetailsSummary(project, terminalSession);
    const connectionProject = terminalConnectionProject(project, selectedUser);
    await ensureTerminal(terminalSession, connectionProject);
  } catch (error) {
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
    appendLog(`${error.message}\n`, 'error');
    showAlert(error.message || 'Could not connect SSH.');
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
    'Emergency stop active connections?',
    'Terminal sessions, file connections, and VNC sessions will be stopped immediately.',
    'Stop'
  );
  if (!ok) return;
  ++remoteConnectAttempt;
  const rdpClient = activeRdpClient;
  activeRdpClient = null;
  rdpClient?.disconnect();
  await window.deployerx.emergencyStop();
  const activeProjectId = state.activeProject?.id || '';
  state.terminalSessions = {};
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
  state.terminalRawBuffer = '';
  stopScriptQueue();
  if (activeProjectId) {
    const terminalSession = createTerminalTabSession(activeProjectId);
    state.terminalSessions[activeProjectId] = [terminalSession];
    state.activeTerminalTabIds[activeProjectId] = terminalSession.tabId;
    state.ftpSessions[activeProjectId] = blankFtpSession(activeProjectId);
    if (!isRdpProject()) {
      applyTerminalSessionToState(activeProjectId);
      renderVisibleTerminalSession(terminalSession);
      updateTerminalStatus('Not connected', false);
    }
  }
  appendLog('Emergency stop requested.\n', 'error');
  renderFtpBrowser();
  if (isRdpProject()) setRdpStatus('disconnected', 'Not connected');
}

els.dashboardButton.addEventListener('click', () => showView('dashboard'));
els.serversButton.addEventListener('click', () => showView('servers'));
els.topSshButton.addEventListener('click', openTopSshTerminal);
els.serverMonitoringButton.addEventListener('click', () => showView('server-monitoring'));

function isEditableShortcutTarget(target) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

document.addEventListener('keydown', (event) => {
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
  if (state.rdpProtocol === 'vnc' && state.rdpStatus === 'connected' && els.vncCanvas.contains(event.target)) return;
  if (event.key === 'Escape' && state.rdpFullscreen) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) toggleRdpFullscreen().catch((error) => showAlert(error.message || 'Could not exit full view.'));
    return;
  }
  if (els.terminal?.contains(event.target)) return;
  const primaryModifier = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (
    primaryModifier &&
    !event.shiftKey &&
    key === 'z' &&
    state.activeProjectTab === 'ftp' &&
    !els.ftpWorkspace.classList.contains('hidden') &&
    !isEditableShortcutTarget(event.target)
  ) {
    event.preventDefault();
    undoLastFtpTransfer().catch((error) => showAlert(error.message || 'Could not undo the file transfer.'));
    return;
  }
  if (primaryModifier && key === 'r') {
    event.preventDefault();
    refreshCurrentPage();
  }
});
els.loginTabButton.addEventListener('click', () => updateAuthMode('login'));
els.registerTabButton.addEventListener('click', () => updateAuthMode('register'));
els.authForm.addEventListener('submit', submitAuth);
els.googleLoginButton.addEventListener('click', submitGoogleAuth);
els.forgotPasswordButton.addEventListener('click', forgotPassword);
els.resendVerificationButton.addEventListener('click', resendVerification);
els.verificationLogoutButton.addEventListener('click', () => logout(false));
els.continueWithoutLoginButton.addEventListener('click', activateOfflineMode);
els.authFooterSwitchButton.addEventListener('click', () => updateAuthMode(state.auth.authMode === 'register' ? 'login' : 'register'));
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
      .catch((error) => showAlert(error.message || 'Could not delete the server group.'));
  }
});
document.querySelectorAll('[data-open-notification-settings]').forEach((button) => button.addEventListener('click', () => {
  setSettingsTab('notifications');
  showView('team');
}));
els.themeOptions.forEach((option) => {
  option.addEventListener('click', () => applyTheme(option.dataset.themeOption));
});
els.settingsLoginButtons.forEach((button) => button.addEventListener('click', activateCloudMode));
els.mcpIntegrationForm.addEventListener('submit', applyMcpPortConfiguration);
els.mcpIntegrationTestButton.addEventListener('click', testMcpIntegration);
els.mcpRotateTokenButton.addEventListener('click', () => rotateMcpToken().catch((error) => showAlert(error.message || 'Could not rotate the MCP token.')));
els.mcpDisconnectButton.addEventListener('click', () => disconnectMcpIntegration().catch((error) => showAlert(error.message || 'Could not disconnect DeployerX MCP.')));
els.mcpCopyUrlButton.addEventListener('click', () => copyMcpValue(state.mcpIntegration?.url || els.mcpIntegrationUrl.textContent, 'MCP URL copied'));
els.mcpCopyTokenButton.addEventListener('click', () => copyMcpValue(state.mcpIntegration?.token, 'MCP token copied'));
els.mcpCopyCodexConfigButton.addEventListener('click', () => copyMcpValue(els.mcpCodexConfig.textContent, 'Codex configuration copied'));
els.mcpCopyGenericConfigButton.addEventListener('click', () => copyMcpValue(els.mcpGenericConfig.textContent, 'MCP configuration copied'));
els.settingsProfileSaveButton?.addEventListener('click', () => showToast('Profile updates are synced through Firebase Auth.'));
els.settingsProfileLogoutButton?.addEventListener('click', logout);
els.appUpdateCheckButton?.addEventListener('click', checkForAppUpdates);
els.appUpdateRestartButton?.addEventListener('click', installAppUpdate);
els.appUpdateOpenReleasesButton?.addEventListener('click', openReleasesPage);
els.settingsImportAccountButton.addEventListener('click', importAccount);
els.settingsExportAccountButton.addEventListener('click', exportAccount);
els.deleteWorkspaceButton.addEventListener('click', deleteWorkspace);
els.workspaceCreateForm.addEventListener('submit', createWorkspace);
els.workspaceSetupButton.addEventListener('click', () => {
  if (els.workspaceSetupButton.getAttribute('aria-expanded') === 'true') closeWorkspaceSetupMenu();
  else openWorkspaceSetupMenu();
});
els.workspaceSetupButton.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  openWorkspaceSetupMenu();
});
els.workspaceSetupMenu.addEventListener('click', (event) => {
  const option = event.target.closest('.workspace-switcher-option');
  if (!option) return;
  chooseWorkspaceSetupOption(option.dataset.workspaceId || '').catch((error) => showAlert(error.message));
});
els.workspaceSetupMenu.addEventListener('keydown', (event) => {
  const options = Array.from(els.workspaceSetupMenu.querySelectorAll('.workspace-switcher-option'));
  if (!options.length) return;
  const currentIndex = options.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
  else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = options.length - 1;
  else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    document.activeElement?.click();
    return;
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault();
    closeWorkspaceSetupMenu({ focusTrigger: event.key === 'Escape' });
    return;
  } else return;
  event.preventDefault();
  options[nextIndex]?.focus();
});
document.addEventListener('click', (event) => {
  if (!els.workspaceSetupDropdown.contains(event.target)) closeWorkspaceSetupMenu();
});
els.workspaceContinueButton.addEventListener('click', enterCloudWorkspace);
els.workspaceLogoutButton.addEventListener('click', logout);
els.workspaceCreateBackButton.addEventListener('click', showWorkspaceSetupPanel);
els.workspaceCreateLogoutButton.addEventListener('click', logout);
els.dashboardCreateButton.addEventListener('click', openCreateModal);
els.dashboardQuickAddButton.addEventListener('click', openCreateModal);
els.sidebarAddServerButton.addEventListener('click', openCreateModal);
els.serverMonitoringConnectAllButton.addEventListener('click', () => {
  const disconnecting = els.serverMonitoringConnectAllButton.dataset.action === 'disconnect';
  const action = disconnecting ? disconnectAllServerMonitoring : connectAllServerMonitoring;
  action().catch((error) => showAlert(error.message || `Could not ${disconnecting ? 'disconnect' : 'connect'} all servers.`));
});
els.serverMonitoringAllButton.addEventListener('click', () => setServerMonitoringViewMode('all'));
els.serverMonitoringByGroupButton.addEventListener('click', () => setServerMonitoringViewMode('group'));
els.serverMonitoringFullscreenButton.addEventListener('click', () => {
  setServerMonitoringFullscreen(true).catch((error) => showAlert(error.message || 'Could not enter full screen monitoring.'));
});
els.dashboardImportAccountButton.addEventListener('click', importAccount);
els.dashboardExportAccountButton.addEventListener('click', exportAccount);
els.dashboardImportProjectsButton.addEventListener('click', importProjects);
els.dashboardExportProjectsButton.addEventListener('click', exportProjects);
els.serversFilterButton.addEventListener('click', () => {
  const opening = els.serversFilterButton.getAttribute('aria-expanded') !== 'true';
  setServerFilterPanel(opening);
  if (opening) requestAnimationFrame(() => els.serversFilterGroupButton.focus());
});
for (const config of serverFilterDropdowns()) {
  config.button.addEventListener('click', () => {
    if (config.button.getAttribute('aria-expanded') === 'true') closeServerFilterDropdown(config);
    else openServerFilterDropdown(config);
  });
  config.button.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    openServerFilterDropdown(config);
  });
  config.menu.addEventListener('click', (event) => {
    const option = event.target.closest('.workspace-switcher-option');
    if (!option) return;
    config.select.value = option.dataset.serverFilterValue ?? '';
    config.select.dispatchEvent(new Event('change', { bubbles: true }));
    config.button.focus();
  });
  config.menu.addEventListener('keydown', (event) => {
    const options = Array.from(config.menu.querySelectorAll('.workspace-switcher-option'));
    if (!options.length) return;
    const currentIndex = options.indexOf(document.activeElement);
    let nextIndex = currentIndex;
    if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
    else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = options.length - 1;
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      document.activeElement?.click();
      return;
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
      }
      closeServerFilterDropdown(config, { focusTrigger: event.key === 'Escape' });
      return;
    } else return;
    event.preventDefault();
    options[nextIndex]?.focus();
  });
}
document.addEventListener('click', (event) => {
  if (els.serversFilterButton.getAttribute('aria-expanded') !== 'true') return;
  if (els.serverFilterPopover.contains(event.target)) return;
  setServerFilterPanel(false);
});
document.addEventListener('click', (event) => {
  for (const config of serverFilterDropdowns()) {
    if (!config.dropdown.contains(event.target)) closeServerFilterDropdown(config);
  }
});
window.addEventListener('resize', () => {
  if (els.serversFilterButton.getAttribute('aria-expanded') === 'true') positionServerFilterPanel();
});
els.serverFilterPanel.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.target.closest('.workspace-switcher-menu:not(.hidden)')) return;
  event.preventDefault();
  setServerFilterPanel(false);
  els.serversFilterButton.focus();
});
els.serversFilterSearch.addEventListener('input', renderProjects);
[
  els.serversFilterGroup,
  els.serversFilterSystem,
  els.serversFilterConnection,
  els.serversFilterCommands,
  els.serversFilterSort,
  els.serversFilterFavorites
].forEach((control) => control.addEventListener('change', renderProjects));
els.serversFilterResetButton.addEventListener('click', () => {
  els.serversFilterSearch.value = '';
  els.serversFilterGroup.value = '';
  els.serversFilterSystem.value = '';
  els.serversFilterConnection.value = '';
  els.serversFilterCommands.value = '';
  els.serversFilterSort.value = 'name';
  els.serversFilterFavorites.checked = false;
  renderProjects();
  els.serversFilterSearch.focus();
});
els.goOnlineButton.addEventListener('click', activateCloudMode);
els.teamButton.addEventListener('click', () => {
  setSettingsTab(state.settingsTab || 'workspace');
  showView('team');
});
els.topDatabasesButton.addEventListener('click', () => showView('database'));
els.databasePluginSettingsButton?.addEventListener('click', () => {
  state.settingsTab = 'database';
  showView('team');
});
els.databaseConnectionsTab.addEventListener('click', () => setDatabaseManagerTab('connections'));
els.databaseQueryTab.addEventListener('click', () => setDatabaseManagerTab('query'));
els.databaseNotebooksTab.addEventListener('click', () => setDatabaseManagerTab('notebooks'));
els.databaseTasksTab.addEventListener('click', () => setDatabaseManagerTab('tasks'));
els.databaseLogsTab.addEventListener('click', () => setDatabaseManagerTab('logs'));
els.databaseConnectionsTab.closest('[role="tablist"]').addEventListener('keydown', (event) => {
  const names = ['connections', 'query', 'notebooks', 'tasks', 'logs'];
  const tabs = [els.databaseConnectionsTab, els.databaseQueryTab, els.databaseNotebooksTab, els.databaseTasksTab, els.databaseLogsTab];
  handleDatabaseTablistKeydown(event, tabs, (index) => setDatabaseManagerTab(names[index]));
});
async function handleDatabasePluginPanelClick(event) {
  const filterButton = event.target.closest('[data-database-plugin-filter]');
  if (filterButton) {
    state.databaseManager.plugins.filter = filterButton.dataset.databasePluginFilter;
    renderDatabasePlugins();
    return;
  }
  if (event.target.closest('[data-database-plugin-runtime-refresh]')) {
    state.databaseManager.plugins.loading = true;
    state.databaseManager.plugins.error = '';
    renderDatabasePlugins();
    try { setDatabasePluginItems(await window.deployerx.recheckDatabasePluginRequirements()); }
    catch (error) { state.databaseManager.plugins.error = error.message || 'Could not recheck device requirements.'; }
    finally { state.databaseManager.plugins.loading = false; syncDatabaseProfileDriverOptions(); renderDatabasePlugins(); }
    return;
  }
  if (event.target.closest('[data-database-plugin-refresh]')) {
    state.databaseManager.plugins.loading = true;
    renderDatabasePlugins();
    try { setDatabasePluginItems(await window.deployerx.refreshDatabasePlugins()); }
    catch (error) { state.databaseManager.plugins.error = error.message || 'Could not refresh the driver catalog.'; }
    finally { state.databaseManager.plugins.loading = false; syncDatabaseProfileDriverOptions(); renderDatabasePlugins(); }
    return;
  }
  const button = event.target.closest('[data-database-plugin-health],[data-database-plugin-install],[data-database-plugin-enable],[data-database-plugin-disable],[data-database-plugin-remove]');
  if (!button) return;
  const pluginId = button.dataset.databasePluginHealth || button.dataset.databasePluginInstall || button.dataset.databasePluginEnable || button.dataset.databasePluginDisable || button.dataset.databasePluginRemove;
  try {
    if (button.dataset.databasePluginHealth) await window.deployerx.checkDatabasePluginHealth(pluginId);
    else if (button.dataset.databasePluginInstall) await window.deployerx.installDatabasePlugin(pluginId);
    else if (button.dataset.databasePluginEnable) await window.deployerx.enableDatabasePlugin(pluginId);
    else if (button.dataset.databasePluginDisable) await window.deployerx.disableDatabasePlugin(pluginId);
    else await window.deployerx.removeDatabasePlugin(pluginId);
    await loadDatabasePlugins();
  } catch (error) { showAlert(error.message || 'Could not update the database plugin.'); }
}

function handleDatabasePluginPanelInput(event) {
  if (!event.target.matches('[data-database-plugin-search]')) return;
  state.databaseManager.plugins.search = event.target.value;
  renderDatabasePlugins();
  const search = els.databasePluginsPanel?.querySelector('[data-database-plugin-search]');
  search?.focus();
  search?.setSelectionRange(search.value.length, search.value.length);
}

els.databasePluginsPanel?.addEventListener('click', (event) => handleDatabasePluginPanelClick(event));
els.databasePluginsPanel?.addEventListener('input', handleDatabasePluginPanelInput);
els.databaseProfilesRefreshButton.addEventListener('click', () => loadDatabaseProfiles().catch((error) => showAlert(error.message || 'Could not refresh database profiles.')));
els.databaseProfileAddButton.addEventListener('click', () => openDatabaseProfileModal());
els.databaseProfileEmptyAddButton.addEventListener('click', () => openDatabaseProfileModal());
els.databaseProfileSearch.addEventListener('input', renderDatabaseProfiles);
els.databaseProfileDriver.addEventListener('change', () => syncDatabaseProfileDriver({ resetPort: true }));
els.databaseProfileNextButton?.addEventListener('click', () => {
  if (!els.databaseProfileDriver.value) return;
  setDatabaseProfileWizardStep('configure');
});
els.databaseProfileBackButton?.addEventListener('click', () => setDatabaseProfileWizardStep('choose'));
els.databaseProfileChangeDriverButton?.addEventListener('click', () => setDatabaseProfileWizardStep('choose'));
els.databaseProfileCatalogueSearch?.addEventListener('input', renderDatabaseProfileCatalogue);
els.databaseProfileConnectionString?.addEventListener('change', applyDatabaseProfileConnectionString);
els.databaseProfileCatalogueFilters?.addEventListener('click', (event) => {
  const filter = event.target.closest('[data-database-profile-filter]');
  if (!filter) return;
  els.databaseProfileCatalogueFilters.dataset.activeFilter = filter.dataset.databaseProfileFilter || 'All';
  renderDatabaseProfileCatalogue();
});
els.databaseProfileCatalogue?.addEventListener('click', (event) => {
  const card = event.target.closest('[data-database-profile-driver]');
  if (!card) return;
  syncDatabaseProfileDriverOptions(card.dataset.databaseProfileDriver);
  els.databaseProfileConnectionString.value = '';
  syncDatabaseProfileDriver({ resetPort: true });
  setDatabaseProfileWizardStep('configure');
});
els.databaseProfileConfigure?.querySelectorAll('[data-database-profile-tab]').forEach((button) => {
  button.addEventListener('click', () => setDatabaseProfileConfigTab(button.dataset.databaseProfileTab || 'general'));
});
els.databaseProfileCloseButton.addEventListener('click', closeDatabaseProfileModal);
els.databaseProfileCancelButton.addEventListener('click', closeDatabaseProfileModal);
els.databaseProfileModal.querySelector('[data-database-profile-close]').addEventListener('click', closeDatabaseProfileModal);
els.databaseProfileForm.addEventListener('submit', saveDatabaseProfile);
els.databaseQueryProfile.addEventListener('change', () => {
  state.databaseManager.query.lastRequest = null;
  state.databaseManager.query.tableContext = null;
  state.databaseManager.queryLibrary.activeSavedQueryId = '';
  renderDatabaseQueryExecution(null);
  captureActiveDatabaseQueryTab({ dirty: Boolean(databaseQueryEditorValue().trim()) });
  renderDatabaseQueryTabs();
  renderDatabaseQueryProfile();
});
els.databaseQueryPageSize.addEventListener('change', () => captureActiveDatabaseQueryTab());
els.databaseQueryEditor.addEventListener('input', handleDatabaseQueryEditorInput);
els.databaseQueryEditor.addEventListener('select', handleDatabaseQueryEditorSelection);
els.databaseQueryTabs.addEventListener('click', (event) => {
  const activate = event.target.closest('[data-database-query-tab-activate]');
  const close = event.target.closest('[data-database-query-tab-close]');
  if (close) closeDatabaseQueryTab(close.dataset.databaseQueryTabClose).catch((error) => showAlert(error.message || 'Could not close the query tab.'));
  else if (activate) activateDatabaseQueryTab(activate.dataset.databaseQueryTabActivate);
});
els.databaseQueryTabs.addEventListener('dblclick', (event) => {
  const activate = event.target.closest('[data-database-query-tab-activate]');
  if (activate) beginDatabaseQueryTabRename(activate.dataset.databaseQueryTabActivate);
});
els.databaseQueryTabs.addEventListener('keydown', (event) => {
  const rename = event.target.closest('.database-query-tab-rename');
  if (rename && event.key === 'Enter') {
    event.preventDefault();
    finishDatabaseQueryTabRename();
  } else if (rename && event.key === 'Escape') {
    event.preventDefault();
    finishDatabaseQueryTabRename({ cancel: true });
  } else if (event.key === 'F2') {
    const activate = event.target.closest('[data-database-query-tab-activate]');
    if (activate) {
      event.preventDefault();
      beginDatabaseQueryTabRename(activate.dataset.databaseQueryTabActivate);
    }
  } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    const tabs = [...els.databaseQueryTabs.querySelectorAll('[data-database-query-tab-activate]:not(:disabled)')];
    const current = event.target.closest('[data-database-query-tab-activate]');
    const currentIndex = tabs.indexOf(current);
    if (currentIndex < 0 || !tabs.length) return;
    event.preventDefault();
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : event.key === 'ArrowRight'
          ? (currentIndex + 1) % tabs.length
          : (currentIndex - 1 + tabs.length) % tabs.length;
    const tabId = tabs[nextIndex].dataset.databaseQueryTabActivate;
    activateDatabaseQueryTab(tabId);
    requestAnimationFrame(() => els.databaseQueryTabs.querySelector(`[data-database-query-tab-activate="${CSS.escape(tabId)}"]`)?.focus());
  }
});
els.databaseQueryTabs.addEventListener('focusout', (event) => {
  if (event.target.matches('.database-query-tab-rename')) finishDatabaseQueryTabRename();
});
els.databaseQueryNewTabButton.addEventListener('click', () => addDatabaseQueryTab());
window.addEventListener('beforeunload', () => {
  if (!state.databaseManager.queryTabs.session) return;
  try { captureActiveDatabaseQueryTab(); } catch {}
  persistDatabaseQueryTabs();
});
els.databaseSchemaLibraryTab.addEventListener('click', () => setDatabaseQueryLibraryView('schema'));
els.databaseSavedLibraryTab.addEventListener('click', () => setDatabaseQueryLibraryView('saved'));
els.databaseHistoryLibraryTab.addEventListener('click', () => setDatabaseQueryLibraryView('history'));
els.databaseSchemaLibraryTab.closest('[role="tablist"]').addEventListener('keydown', (event) => {
  const names = ['schema', 'saved', 'history'];
  const tabs = [els.databaseSchemaLibraryTab, els.databaseSavedLibraryTab, els.databaseHistoryLibraryTab];
  handleDatabaseTablistKeydown(event, tabs, (index) => setDatabaseQueryLibraryView(names[index]));
});
els.databaseSchemaRefreshButton.addEventListener('click', () => {
  const view = state.databaseManager.queryLibrary.activeView;
  const refresh = view === 'schema' ? loadDatabaseSchema({ force: true }) : view === 'saved' ? loadDatabaseSavedQueries() : loadDatabaseQueryHistory();
  refresh.catch((error) => showAlert(error.message || 'Could not refresh the query library.'));
});
els.databaseSchemaManageButton.addEventListener('click', openDatabaseSchemaAction);
els.databasePrincipalManageButton.addEventListener('click', () => openDatabasePrincipalAdministration().catch((error) => showAlert(error.message || 'Could not open database user administration.')));
els.databaseSchemaErButton.addEventListener('click', () => {
  state.databaseManager.schema.erOpen = !state.databaseManager.schema.erOpen;
  renderDatabaseSchema();
});
els.databaseSchemaAction.addEventListener('change', syncDatabaseSchemaActionFields);
els.databaseSchemaAddColumnButton.addEventListener('click', () => addDatabaseSchemaColumn());
els.databaseSchemaColumns.addEventListener('click', (event) => event.target.closest('[data-database-schema-column-remove]')?.closest('.database-schema-column-editor')?.remove());
els.databaseSchemaActionCloseButton.addEventListener('click', closeDatabaseSchemaAction);
els.databaseSchemaActionCancelButton.addEventListener('click', closeDatabaseSchemaAction);
els.databaseSchemaActionModal.querySelector('[data-database-schema-action-close]').addEventListener('click', closeDatabaseSchemaAction);
els.databaseSchemaActionForm.addEventListener('submit', saveDatabaseSchemaAction);
els.databasePrincipalAction.addEventListener('change', syncDatabasePrincipalFields);
els.databasePrincipalExisting.addEventListener('change', () => {
  const option = els.databasePrincipalExisting.selectedOptions[0];
  if (!option?.dataset.name) return;
  els.databasePrincipalName.value = option.dataset.name;
  if (option.dataset.host) els.databasePrincipalHost.value = option.dataset.host;
  inspectDatabasePrincipalGrants().catch(() => {});
});
els.databasePrincipalScope.addEventListener('change', syncDatabasePrincipalScopeFields);
els.databasePrincipalInspectButton.addEventListener('click', () => inspectDatabasePrincipalGrants().catch(() => {}));
els.databasePrincipalCloseButton.addEventListener('click', closeDatabasePrincipalAdministration);
els.databasePrincipalCancelButton.addEventListener('click', closeDatabasePrincipalAdministration);
els.databasePrincipalModal.querySelector('[data-database-principal-close]').addEventListener('click', closeDatabasePrincipalAdministration);
els.databasePrincipalForm.addEventListener('submit', saveDatabasePrincipalAction);
els.databaseSchemaCancelButton.addEventListener('click', () => cancelDatabaseSchema().catch((error) => showAlert(error.message || 'Could not cancel schema loading.')));
els.databaseSchemaSearch.addEventListener('input', renderDatabaseSchema);
els.databaseSavedQuerySearch.addEventListener('input', renderDatabaseSavedQueries);
els.databaseHistoryClearButton.addEventListener('click', () => clearDatabaseQueryHistory().catch((error) => showAlert(error.message || 'Could not clear query history.')));
els.databaseSavedQueryList.addEventListener('click', (event) => {
  const openButton = event.target.closest('[data-database-saved-query-open]');
  const editButton = event.target.closest('[data-database-saved-query-edit]');
  const deleteButton = event.target.closest('[data-database-saved-query-delete]');
  const id = openButton?.dataset.databaseSavedQueryOpen || editButton?.dataset.databaseSavedQueryEdit || deleteButton?.dataset.databaseSavedQueryDelete;
  const savedQuery = state.databaseManager.queryLibrary.savedQueries.find((entry) => entry.id === id);
  if (!savedQuery) return;
  if (openButton) openDatabaseQueryText(savedQuery.query, savedQuery.id);
  else if (editButton) openDatabaseSavedQueryModal(savedQuery);
  else deleteDatabaseSavedQuery(savedQuery).catch((error) => showAlert(error.message || 'Could not delete the saved query.'));
});
els.databaseQueryHistoryList.addEventListener('click', (event) => {
  const button = event.target.closest('[data-database-history-open]');
  const entry = state.databaseManager.queryLibrary.history.find((item) => item.id === button?.dataset.databaseHistoryOpen);
  if (entry) openDatabaseQueryText(entry.query);
});
els.databaseSchemaTree.addEventListener('click', (event) => {
  const schemaToggle = event.target.closest('[data-database-schema-toggle]');
  if (schemaToggle) {
    const key = schemaToggle.dataset.databaseSchemaToggle;
    if (state.databaseManager.schema.expandedSchemas.has(key)) state.databaseManager.schema.expandedSchemas.delete(key);
    else state.databaseManager.schema.expandedSchemas.add(key);
    renderDatabaseSchema();
    return;
  }
  const tableToggle = event.target.closest('[data-database-table-toggle]');
  if (tableToggle) {
    const key = tableToggle.dataset.databaseTableToggle;
    if (state.databaseManager.schema.expandedTables.has(key)) state.databaseManager.schema.expandedTables.delete(key);
    else state.databaseManager.schema.expandedTables.add(key);
    renderDatabaseSchema();
    return;
  }
  const browse = event.target.closest('[data-database-table-browse-name]');
  if (browse) {
    browseDatabaseTable(browse.dataset.databaseTableBrowseSchema, browse.dataset.databaseTableBrowseName).catch((error) => showAlert(error.message || 'Could not browse the database table.'));
    return;
  }
  const table = event.target.closest('[data-database-table-name]');
  if (table) {
    insertDatabaseIdentifier([table.dataset.databaseTableSchema, table.dataset.databaseTableName]);
    return;
  }
  const column = event.target.closest('[data-database-column-name]');
  if (column) insertDatabaseIdentifier([column.dataset.databaseColumnName]);
});
els.databaseQueryEditor.addEventListener('keydown', (event) => {
  if (event.shiftKey && event.altKey && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    try { formatDatabaseQueryEditor(); } catch (error) { showAlert(error.message || 'Could not format the SQL query.'); }
  } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    executeDatabaseQuery({ mode: event.shiftKey ? 'all' : 'selection-or-all' }).catch((error) => showAlert(error.message || 'Could not run the database query.'));
  }
});
els.databaseQueryRunButton.addEventListener('click', () => executeDatabaseQuery().catch((error) => showAlert(error.message || 'Could not run the database query.')));
els.databaseQueryExplainButton.addEventListener('click', () => explainDatabaseQuery().catch((error) => showAlert(error.message || 'Could not explain the database query.')));
els.databaseQueryImportButton.addEventListener('click', () => executeDatabaseTransfer('import'));
els.databaseQueryDumpButton.addEventListener('click', () => executeDatabaseTransfer('dump'));
els.databaseQueryFormatButton.addEventListener('click', () => {
  try { formatDatabaseQueryEditor(); } catch (error) { showAlert(error.message || 'Could not format the SQL query.'); }
});
els.databaseQueryRunAllButton.addEventListener('click', () => executeDatabaseQuery({ mode: 'all' }).catch((error) => showAlert(error.message || 'Could not run the complete database query.')));
els.databaseRowInsertButton.addEventListener('click', () => openDatabaseRowEditor('insert'));
els.databaseRowEditButton.addEventListener('click', () => openDatabaseRowEditor('update'));
els.databaseRowDeleteButton.addEventListener('click', () => deleteSelectedDatabaseRows().catch((error) => showAlert(error.message || 'Could not delete the selected rows.')));
els.databaseQueryCopyResultsButton.addEventListener('click', () => copyDatabaseQueryResults().catch((error) => showAlert(error.message || 'Could not copy database results.')));
els.databaseQueryInspectButton.addEventListener('click', openDatabaseQueryValueInspector);
els.databaseQueryExportResultsButton.addEventListener('click', () => exportDatabaseQueryResults().catch((error) => showAlert(error.message || 'Could not export database results.')));
els.databaseQueryResultSet.addEventListener('change', () => {
  state.databaseManager.query.resultIndex = Number(els.databaseQueryResultSet.value) || 0;
  renderDatabaseQueryExecution(state.databaseManager.query.execution);
  updateDatabaseQueryControls();
});
els.databaseQuerySaveButton.addEventListener('click', () => {
  const active = state.databaseManager.queryLibrary.savedQueries.find((savedQuery) => savedQuery.id === state.databaseManager.queryLibrary.activeSavedQueryId) || null;
  openDatabaseSavedQueryModal(active, databaseQueryEditorValue());
});
els.databaseQueryCancelButton.addEventListener('click', () => cancelDatabaseQuery().catch((error) => showAlert(error.message || 'Could not cancel the database query.')));
els.databaseQueryPreviousPage.addEventListener('click', () => executeDatabaseQuery({ page: Math.max(1, state.databaseManager.query.page - 1), reuseLast: true }).catch((error) => showAlert(error.message || 'Could not load the previous result page.')));
els.databaseQueryNextPage.addEventListener('click', () => executeDatabaseQuery({ page: state.databaseManager.query.page + 1, reuseLast: true }).catch((error) => showAlert(error.message || 'Could not load the next result page.')));
els.databaseQueryApprovalCloseButton.addEventListener('click', () => closeDatabaseQueryApproval(null));
els.databaseQueryApprovalCancelButton.addEventListener('click', () => closeDatabaseQueryApproval(null));
els.databaseQueryApprovalModal.querySelector('[data-database-query-approval-close]').addEventListener('click', () => closeDatabaseQueryApproval(null));
els.databaseQueryInspectorCloseButton.addEventListener('click', closeDatabaseQueryValueInspector);
els.databaseQueryInspectorModal.querySelector('[data-database-query-inspector-close]').addEventListener('click', closeDatabaseQueryValueInspector);
els.databaseQueryInspectorCopyButton.addEventListener('click', () => copyDatabaseQueryInspectedValue().catch((error) => showAlert(error.message || 'Could not copy the selected value.')));
els.databaseRowEditorCloseButton.addEventListener('click', closeDatabaseRowEditor);
els.databaseRowEditorCancelButton.addEventListener('click', closeDatabaseRowEditor);
els.databaseRowEditorModal.querySelector('[data-database-row-editor-close]').addEventListener('click', closeDatabaseRowEditor);
els.databaseRowEditorFields.addEventListener('change', (event) => {
  const field = event.target.closest('[data-database-row-column]');
  if (field) syncDatabaseRowEditorField(field);
});
els.databaseRowEditorForm.addEventListener('submit', saveDatabaseRow);
els.databaseQueryApprovalForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const typed = !els.databaseQueryApprovalTypedField.classList.contains('hidden');
  if (typed && els.databaseQueryApprovalTypedName.value !== els.databaseQueryApprovalProfile.textContent) {
    els.databaseQueryApprovalError.textContent = 'Enter the profile name exactly.';
    els.databaseQueryApprovalError.classList.remove('hidden');
    els.databaseQueryApprovalTypedName.focus();
    return;
  }
  closeDatabaseQueryApproval({ confirmed: true, typedProfileName: typed ? els.databaseQueryApprovalTypedName.value : null, batch: databaseQueryApprovalMode === 'batch' });
});
els.databaseSavedQueryCloseButton.addEventListener('click', closeDatabaseSavedQueryModal);
els.databaseSavedQueryCancelButton.addEventListener('click', closeDatabaseSavedQueryModal);
els.databaseSavedQueryModal.querySelector('[data-database-saved-query-close]').addEventListener('click', closeDatabaseSavedQueryModal);
els.databaseSavedQueryForm.addEventListener('submit', saveDatabaseSavedQuery);
els.databaseNotebookProfile.addEventListener('change', () => {
  requestDatabaseNotebookDiscard().then((allowed) => {
    if (!allowed) return;
    newDatabaseNotebook();
    loadDatabaseNotebooks().catch((error) => showAlert(error.message || 'Could not load notebooks.'));
  });
});
els.databaseNotebookSelect.addEventListener('change', () => {
  requestDatabaseNotebookDiscard().then((allowed) => {
    if (allowed) openDatabaseNotebook(els.databaseNotebookSelect.value).catch((error) => showAlert(error.message || 'Could not open the notebook.'));
    else renderDatabaseNotebook();
  });
});
els.databaseNotebookNewButton.addEventListener('click', () => requestDatabaseNotebookDiscard().then((allowed) => { if (allowed) newDatabaseNotebook(); }));
els.databaseNotebookDuplicateButton.addEventListener('click', () => duplicateDatabaseNotebook());
els.databaseNotebookRenameButton.addEventListener('click', () => { els.databaseNotebookName.focus(); els.databaseNotebookName.select(); });
els.databaseNotebookSaveButton.addEventListener('click', () => saveDatabaseNotebook().catch((error) => showAlert(error.message || 'Could not save the notebook.')));
els.databaseNotebookDeleteButton.addEventListener('click', () => deleteDatabaseNotebook().catch((error) => showAlert(error.message || 'Could not delete the notebook.')));
els.databaseNotebookName.addEventListener('input', () => { state.databaseManager.notebooks.dirty = true; renderDatabaseNotebook(); });
els.databaseNotebookDescription.addEventListener('input', () => { state.databaseManager.notebooks.dirty = true; });
els.databaseNotebookTags.addEventListener('input', () => {
  state.databaseManager.notebooks.tags = els.databaseNotebookTags.value.split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean).slice(0, 20);
  state.databaseManager.notebooks.dirty = true;
});
els.databaseNotebookAddSqlButton.addEventListener('click', () => { state.databaseManager.notebooks.cells.push(databaseNotebookCell('sql')); state.databaseManager.notebooks.dirty = true; renderDatabaseNotebook(); });
els.databaseNotebookAddMarkdownButton.addEventListener('click', () => { state.databaseManager.notebooks.cells.push(databaseNotebookCell('markdown')); state.databaseManager.notebooks.dirty = true; renderDatabaseNotebook(); });
els.databaseNotebookAddChartButton.addEventListener('click', () => {
  const sourceCell = state.databaseManager.notebooks.cells.find((cell) => cell.type === 'sql');
  if (!sourceCell) return;
  state.databaseManager.notebooks.cells.push(databaseNotebookCell('chart', '', { sourceCellId: sourceCell.id }));
  state.databaseManager.notebooks.dirty = true;
  renderDatabaseNotebook();
});
els.databaseNotebookCells.addEventListener('input', (event) => {
  const cell = state.databaseManager.notebooks.cells.find((item) => item.id === event.target.dataset.databaseNotebookContent);
  if (!cell) return;
  cell.content = event.target.value;
  state.databaseManager.notebooks.dirty = true;
  const preview = els.databaseNotebookCells.querySelector(`[data-database-notebook-preview="${CSS.escape(cell.id)}"]`);
  if (preview) preview.innerHTML = databaseNotebookMarkdown(cell.content);
});
els.databaseNotebookCells.addEventListener('change', (event) => {
  const control = event.target.closest('[data-database-notebook-chart]');
  if (!control) return;
  const cell = state.databaseManager.notebooks.cells.find((item) => item.id === control.dataset.databaseNotebookChart && item.type === 'chart');
  const field = control.dataset.chartField;
  if (!cell?.chart || !['sourceCellId', 'chartType', 'categoryColumn', 'valueColumn'].includes(field)) return;
  cell.chart[field] = control.value;
  if (field === 'sourceCellId') { cell.chart.categoryColumn = ''; cell.chart.valueColumn = ''; }
  state.databaseManager.notebooks.dirty = true;
  renderDatabaseNotebook();
});
els.databaseNotebookCells.addEventListener('click', (event) => {
  const run = event.target.closest('[data-database-notebook-run]');
  const cancel = event.target.closest('[data-database-notebook-cancel]');
  const format = event.target.closest('[data-database-notebook-format]');
  const remove = event.target.closest('[data-database-notebook-remove]');
  const move = event.target.closest('[data-database-notebook-move]');
  const collapse = event.target.closest('[data-database-notebook-collapse]');
  if (format) formatDatabaseNotebookCell(format.dataset.databaseNotebookFormat);
  else if (run) runDatabaseNotebookCell(run.dataset.databaseNotebookRun).catch((error) => showAlert(error.message || 'Could not run the notebook cell.'));
  else if (cancel) cancelDatabaseNotebookCell().catch((error) => showAlert(error.message || 'Could not cancel the notebook cell.'));
  else if (collapse) {
    const cell = state.databaseManager.notebooks.cells.find((item) => item.id === collapse.dataset.databaseNotebookCollapse);
    if (cell) { cell.collapsed = !cell.collapsed; state.databaseManager.notebooks.dirty = true; renderDatabaseNotebook(); }
  }
  else if (remove) {
    const cells = state.databaseManager.notebooks.cells;
    const index = cells.findIndex((item) => item.id === remove.dataset.databaseNotebookRemove);
    const removed = cells[index];
    if (index >= 0 && cells.length > 1) cells.splice(index, 1);
    if (removed?.type === 'sql') {
      const replacement = cells.find((item) => item.type === 'sql');
      for (const chartCell of cells.filter((item) => item.type === 'chart' && item.chart?.sourceCellId === removed.id)) chartCell.chart.sourceCellId = replacement?.id || '';
    }
    state.databaseManager.notebooks.dirty = true;
    renderDatabaseNotebook();
  } else if (move) {
    moveDatabaseNotebookCell(move.dataset.databaseNotebookMove, move.dataset.direction);
  }
});
els.databaseNotebookCells.addEventListener('keydown', (event) => {
  if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  const cell = event.target.closest('[data-database-notebook-cell]');
  if (!cell) return;
  event.preventDefault();
  moveDatabaseNotebookCell(cell.dataset.databaseNotebookCell, event.key === 'ArrowUp' ? -1 : 1);
});
window.addEventListener('database-query-monaco-ready', mountDatabaseNotebookMonacoEditors);
els.databaseTasksProfile.addEventListener('change', () => loadDatabaseTasks().catch((error) => showAlert(error.message || 'Could not load database tasks.')));
els.databaseTasksState.addEventListener('change', () => loadDatabaseTasks().catch((error) => showAlert(error.message || 'Could not load database tasks.')));
els.databaseTasksRefreshButton.addEventListener('click', () => loadDatabaseTasks().catch((error) => showAlert(error.message || 'Could not load database tasks.')));
els.databaseTasksList.addEventListener('click', (event) => {
  const button = event.target.closest('[data-database-task-cancel]');
  if (button) cancelDatabaseTask(button.dataset.databaseTaskCancel, button).catch((error) => showAlert(error.message || 'Could not cancel the database task.'));
});
els.databaseLogsProfile.addEventListener('change', () => loadDatabaseOperationalLogs());
els.databaseLogsCategory.addEventListener('change', () => loadDatabaseOperationalLogs());
els.databaseLogsSeverity.addEventListener('change', () => loadDatabaseOperationalLogs());
els.databaseLogsSearch.addEventListener('input', () => {
  clearTimeout(state.databaseManager.logs.searchTimer);
  state.databaseManager.logs.searchTimer = setTimeout(() => {
    state.databaseManager.logs.searchTimer = null;
    loadDatabaseOperationalLogs().catch(() => {});
  }, 180);
});
els.databaseLogsRefreshButton.addEventListener('click', () => loadDatabaseOperationalLogs());
els.databaseProfileList.addEventListener('click', (event) => {
  const keepLocalButton = event.target.closest('[data-database-profile-conflict-local]');
  const useCloudButton = event.target.closest('[data-database-profile-conflict-cloud]');
  const bindButton = event.target.closest('[data-database-profile-bind]');
  const connectionButton = event.target.closest('[data-database-profile-connection]');
  const accessButton = event.target.closest('[data-database-profile-access]');
  const testButton = event.target.closest('[data-database-profile-test]');
  const editButton = event.target.closest('[data-database-profile-edit]');
  const deleteButton = event.target.closest('[data-database-profile-delete]');
  if (keepLocalButton) {
    const profile = state.databaseManager.profiles.find((item) => item.id === keepLocalButton.dataset.databaseProfileConflictLocal);
    if (profile) resolveDatabaseProfileCloudConflict(profile, 'keep-local', keepLocalButton).catch((error) => showAlert(error.message || 'Could not keep this device metadata.'));
  }
  if (useCloudButton) {
    const profile = state.databaseManager.profiles.find((item) => item.id === useCloudButton.dataset.databaseProfileConflictCloud);
    if (profile) resolveDatabaseProfileCloudConflict(profile, 'use-cloud', useCloudButton).catch((error) => showAlert(error.message || 'Could not apply cloud metadata.'));
  }
  if (bindButton) {
    const profile = state.databaseManager.profiles.find((item) => item.id === bindButton.dataset.databaseProfileBind);
    if (profile) bindDatabaseProfileLocalResource(profile, bindButton).catch((error) => showAlert(error.message || 'Could not link the local database file.'));
  }
  if (connectionButton) {
    const profile = state.databaseManager.profiles.find((item) => item.id === connectionButton.dataset.databaseProfileConnection);
    if (profile) toggleDatabaseConnection(profile, connectionButton).catch((error) => showAlert(error.message || 'Could not change the database connection.'));
  }
  if (accessButton) {
    const profile = state.databaseManager.profiles.find((item) => item.id === accessButton.dataset.databaseProfileAccess);
    if (profile) openDatabaseAccess(profile).catch((error) => showAlert(error.message || 'Could not open DB Access Manager.'));
  }
  if (testButton) {
    const profile = state.databaseManager.profiles.find((item) => item.id === testButton.dataset.databaseProfileTest);
    if (profile) testDatabaseProfile(profile, testButton).catch((error) => showAlert(error.message || 'Could not test the database connection.'));
  }
  if (editButton) {
    const profile = state.databaseManager.profiles.find((item) => item.id === editButton.dataset.databaseProfileEdit);
    if (profile) openDatabaseProfileModal(profile);
  }
  if (deleteButton) {
    const profile = state.databaseManager.profiles.find((item) => item.id === deleteButton.dataset.databaseProfileDelete);
    if (profile) deleteDatabaseProfile(profile).catch((error) => showAlert(error.message || 'Could not delete the database profile.'));
  }
});
els.topProfileButton.addEventListener('click', () => {
  if (els.topProfileButton.getAttribute('aria-expanded') === 'true') closeTopProfileMenu();
  else openTopProfileMenu();
});
els.topProfileMenuButton.addEventListener('click', () => {
  closeTopProfileMenu();
  showView('profile');
});
els.topProfileLogoutButton.addEventListener('click', () => {
  closeTopProfileMenu();
  logout();
});
els.sidebarToggleButton.addEventListener('click', () => {
  const shouldCollapse = !els.appShell.classList.contains('sidebar-collapsed');
  // On compact screens the server list and scripts rail share the available
  // width. Opening one keeps the other closed so the terminal remains usable.
  if (window.innerWidth <= 1180 && !shouldCollapse) {
    setScriptRailCollapsed(true);
  }
  setSidebarCollapsed(shouldCollapse);
});
els.profileBackButton.addEventListener('click', () => showView('dashboard'));
els.profilePageSaveButton.addEventListener('click', () => showToast('Profile updates are synced through Firebase Auth.'));
els.profilePageChangePasswordButton.addEventListener('click', changeProfilePassword);
els.profilePageLogoutButton.addEventListener('click', logout);
els.topUpdateButton?.addEventListener('click', () => {
  const update = normalizeAppUpdateState(state.app.updates);
  if (update.status === 'downloaded') installAppUpdate();
  else {
    setSettingsTab('about');
    showView('team');
  }
});
els.topNotificationsButton.addEventListener('click', () => {
  if (els.topNotificationsButton.getAttribute('aria-expanded') === 'true') closeTopNotificationsMenu();
  else openTopNotificationsMenu();
});
els.topNotificationsMenu.addEventListener('click', (event) => {
  if (event.target.closest('[data-notifications-mark-read]')) {
    markAllNotificationsAsRead();
    return;
  }
  const button = event.target.closest('[data-notification-action]');
  if (!button) return;
  const action = button.dataset.notificationAction;
  closeTopNotificationsMenu();
  if (action === 'install-update') installAppUpdate();
  else {
    if (action === 'members') setSettingsTab('members');
    else if (action === 'updates') setSettingsTab('about');
    else setSettingsTab('workspace');
    showView('team');
  }
});
els.topNotificationsMenu.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  closeTopNotificationsMenu({ focusTrigger: true });
});
els.dashboardServersButton.addEventListener('click', () => showView('servers'));
els.dashboardTemplatesButton.addEventListener('click', () => showView('templates'));
els.dashboardDatabaseButton.addEventListener('click', () => showView('database'));
els.projectSshTab.addEventListener('click', () => setProjectTab('ssh'));
els.projectFtpTab.addEventListener('click', () => setProjectTab('ftp'));
els.editProjectButton.addEventListener('click', openEditModal);
els.deleteProjectButton.addEventListener('click', deleteCurrentProject);
els.saveCommandsButton.addEventListener('click', saveCommands);
els.runProjectButton.addEventListener('click', startRun);
els.projectTemplateSelect.addEventListener('change', applySelectedScriptTemplate);
els.projectTemplateButton.addEventListener('click', () => {
  if (els.projectTemplateButton.getAttribute('aria-expanded') === 'true') closeProjectTemplateMenu();
  else openProjectTemplateMenu();
});
els.projectTemplateButton.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  openProjectTemplateMenu();
});
els.projectTemplateMenu.addEventListener('click', (event) => {
  const option = event.target.closest('.workspace-switcher-option');
  if (!option) return;
  els.projectTemplateSelect.value = option.dataset.templateId || '';
  renderProjectTemplateDropdown();
  els.projectTemplateButton.focus();
  els.projectTemplateSelect.dispatchEvent(new Event('change', { bubbles: true }));
});
els.projectTemplateMenu.addEventListener('keydown', (event) => {
  const options = Array.from(els.projectTemplateMenu.querySelectorAll('.workspace-switcher-option'));
  const currentIndex = options.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
  else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = options.length - 1;
  else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    document.activeElement?.click();
    return;
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault();
    closeProjectTemplateMenu({ focusTrigger: event.key === 'Escape' });
    return;
  } else return;
  event.preventDefault();
  options[nextIndex]?.focus();
});
document.addEventListener('click', (event) => {
  if (!els.projectTemplateDropdown.contains(event.target)) closeProjectTemplateMenu();
});
els.emergencyStopButton.addEventListener('click', emergencyStop);
els.connectTerminalButton.addEventListener('click', () => {
  connectTerminal().catch((error) => showAlert(error.message || 'Could not connect SSH.'));
});
els.terminalNewTabButton.addEventListener('click', () => {
  openNewTerminalTab().catch((error) => showAlert(error.message || 'Could not open a new terminal.'));
});
els.terminalTabs.addEventListener('click', (event) => {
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
  const tabId = tabButton.dataset.terminalTabSelect;
  cancelTerminalTabClick();
  if (event.detail === 0) {
    activateTerminalTab(tabId);
    return;
  }
  terminalTabClickTimer = setTimeout(() => {
    terminalTabClickTimer = null;
    activateTerminalTab(tabId);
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
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = Array.from(els.terminalTabs.querySelectorAll('[data-terminal-tab-select]'));
  const currentTab = event.target.closest('.terminal-tab')?.querySelector('[data-terminal-tab-select]');
  const currentIndex = Math.max(0, tabs.indexOf(currentTab));
  let nextIndex = currentIndex;
  if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
  if (event.key === 'Home') nextIndex = 0;
  if (event.key === 'End') nextIndex = tabs.length - 1;
  const nextTabId = tabs[nextIndex]?.dataset.terminalTabSelect;
  if (!nextTabId) return;
  event.preventDefault();
  activateTerminalTab(nextTabId, { focus: false });
  requestAnimationFrame(() => els.terminalTabs.querySelector(`[data-terminal-tab-select="${CSS.escape(nextTabId)}"]`)?.focus());
});
els.terminalTabs.addEventListener('focusout', (event) => {
  const renameLabel = event.target.closest('[data-terminal-tab-rename-input]');
  if (renameLabel) finishTerminalTabRename(renameLabel.dataset.terminalTabRenameInput, renameLabel.textContent);
});
els.connectRdpButton.addEventListener('click', connectRdp);
els.vncDisplaySelector?.addEventListener('click', (event) => {
  const option = event.target.closest('[data-vnc-display-id]');
  if (!option || !activeRdpClient?.selectDisplay(option.dataset.vncDisplayId)) return;
});
els.rdpHeaderFullscreenButton.addEventListener('click', () => toggleRdpFullscreen().catch((error) => showAlert(error.message || 'Could not change full view.')));
els.rdpFullscreenButton.addEventListener('click', () => toggleRdpFullscreen().catch((error) => showAlert(error.message || 'Could not change full view.')));
els.disconnectTerminalButton.addEventListener('click', () => {
  if (isRdpProject()) disconnectRdp().catch((error) => showAlert(error.message || 'Could not disconnect VNC.'));
  else disconnectTerminal();
});

function setScriptRailCollapsed(collapsed, { persist = true } = {}) {
  els.sshWorkspace.classList.toggle('script-rail-collapsed', collapsed);
  els.sshWorkspace.classList.toggle('script-rail-expanded', !collapsed);
  els.scriptRailToggle.setAttribute('aria-expanded', String(!collapsed));
  els.scriptRailToggle.setAttribute('aria-label', collapsed ? 'Expand side panel' : 'Collapse side panel');
  els.scriptRailToggle.title = collapsed ? 'Expand side panel' : 'Collapse side panel';
  if (persist) localStorage.setItem('deployerx-script-rail-collapsed', String(collapsed));
}

let scriptRailWasCompact = window.innerWidth <= 1180;
let sidebarCollapsedBeforeScriptRailOpen = null;
function syncResponsivePanels({ initial = false } = {}) {
  const isCompact = window.innerWidth <= 1180;
  if (['profile', 'ssh-file', 'server-monitoring', 'team'].includes(state.currentView)) {
    syncSidebarForView(state.currentView);
    scriptRailWasCompact = isCompact;
    return;
  }
  const prefersSidebarCollapsed = sidebarCollapsedPreference();
  if (isCompact) {
    // Compact layouts keep the saved sidebar state and start with Scripts closed.
    if (initial || !scriptRailWasCompact) {
      sidebarCollapsedBeforeScriptRailOpen = null;
      setSidebarCollapsed(prefersSidebarCollapsed, { persist: false });
      setScriptRailCollapsed(true, { persist: false });
    }
  } else if (initial || scriptRailWasCompact) {
    // A wide window has room for both sections; restore them after resizing.
    sidebarCollapsedBeforeScriptRailOpen = null;
    setSidebarCollapsed(prefersSidebarCollapsed, { persist: false });
    setScriptRailCollapsed(false, { persist: false });
  }
  scriptRailWasCompact = isCompact;
}
syncResponsivePanels({ initial: true });
window.addEventListener('resize', () => {
  syncResponsivePanels();
  requestAnimationFrame(fitTerminal);
});
els.scriptRailToggle.addEventListener('click', () => {
  const shouldCollapse = !els.sshWorkspace.classList.contains('script-rail-collapsed');
  if (window.innerWidth <= 1180 && !shouldCollapse) {
    sidebarCollapsedBeforeScriptRailOpen = els.appShell.classList.contains('sidebar-collapsed');
    setSidebarCollapsed(true, { persist: false });
  }
  setScriptRailCollapsed(shouldCollapse);
  if (window.innerWidth <= 1180 && shouldCollapse && sidebarCollapsedBeforeScriptRailOpen !== null) {
    setSidebarCollapsed(sidebarCollapsedBeforeScriptRailOpen, { persist: false });
    sidebarCollapsedBeforeScriptRailOpen = null;
  }
  requestAnimationFrame(fitTerminal);
});
els.sshDirectoryTab.addEventListener('click', () => {
  if (state.sshEditor.dirty) saveSshEditorFile().catch(() => {});
  setSshRailView('directory');
  renderSshUploadPanel();
});
els.sshScriptTab.addEventListener('click', () => {
  if (state.sshEditor.dirty) saveSshEditorFile().catch(() => {});
  setSshRailView('scripts');
});
els.sshDirectoryPath.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  openSshDirectoryPath(els.sshDirectoryPath.value).catch((error) => showAlert(error.message || 'Could not open server directory.'));
});
els.sshDirectoryUpButton.addEventListener('click', () => {
  const session = getTerminalSession();
  const parentPath = session?.directoryParentPath || parentFtpPath(session?.currentDirectory || '/');
  openSshDirectoryPath(parentPath).catch((error) => showAlert(error.message || 'Could not open parent directory.'));
});
els.sshDirectoryRefreshButton.addEventListener('click', () => {
  refreshSshDirectory().catch((error) => showAlert(error.message || 'Could not refresh server directory.'));
});
els.sshDirectoryDownloadButton.addEventListener('click', () => {
  const session = getTerminalSession();
  const entry = selectedSshDirectoryEntry(session);
  if (!entry) return;
  downloadSshDirectoryEntry(entry).catch((error) => showAlert(error.message || 'Could not download server item.'));
});
els.sshDirectoryList.addEventListener('contextmenu', (event) => {
  if (event.target.closest('.ssh-directory-row')) return;
  showSshDirectoryContextMenu(event);
});
els.sshEditorBackButton.addEventListener('click', () => {
  if (state.sshEditor.dirty) saveSshEditorFile().catch(() => {});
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
  }).catch((error) => showAlert(error.message || 'Could not download server file.'));
});
els.sshEditorTextarea.addEventListener('input', markSshEditorDirty);
els.sshEditorTextarea.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
  event.preventDefault();
  saveSshEditorFile().catch(() => {});
});
els.sshUploadButton.addEventListener('click', () =>
  uploadFileToCurrentSshPath().catch((error) => showAlert(error.message || 'Could not upload file.'))
);
els.sshUploadCancelButton.addEventListener('click', () =>
  cancelCurrentSshUpload().catch((error) => showAlert(error.message || 'Could not cancel upload.'))
);
els.connectFtpButton.addEventListener('click', connectFtp);
els.disconnectFtpButton.addEventListener('click', disconnectFtp);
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
  if (variablePromptResolve) closeVariablePrompt(null);
});
els.logoutButton.addEventListener('click', logout);
els.teamSelect.addEventListener('change', () => {
  els.switchTeamButton.disabled = !els.teamSelect.value || els.teamSelect.value === state.teams.activeTeamId;
});
els.switchTeamButton.addEventListener('click', switchTeam);
els.topWorkspaceButton.addEventListener('click', () => {
  if (els.topWorkspaceButton.getAttribute('aria-expanded') === 'true') closeTopWorkspaceMenu();
  else openTopWorkspaceMenu();
});
els.topWorkspaceButton.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  openTopWorkspaceMenu();
});
els.topWorkspaceMenu.addEventListener('click', (event) => {
  const option = event.target.closest('.workspace-switcher-option');
  if (!option) return;
  const workspaceId = option.dataset.workspaceId || '';
  closeTopWorkspaceMenu({ focusTrigger: true });
  if (workspaceId && workspaceId !== state.teams.activeTeamId) {
    switchWorkspace(workspaceId, els.topWorkspaceButton);
  }
});
els.topWorkspaceMenu.addEventListener('keydown', (event) => {
  const options = Array.from(els.topWorkspaceMenu.querySelectorAll('.workspace-switcher-option'));
  const currentIndex = options.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
  else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = options.length - 1;
  else if (event.key === 'Escape') {
    event.preventDefault();
    closeTopWorkspaceMenu({ focusTrigger: true });
    return;
  } else return;
  event.preventDefault();
  options[nextIndex]?.focus();
});
document.addEventListener('click', (event) => {
  if (!els.topWorkspaceSwitcher.contains(event.target)) closeTopWorkspaceMenu();
  if (!els.topProfileDropdown.contains(event.target)) closeTopProfileMenu();
  if (!els.topNotificationsDropdown.contains(event.target)) closeTopNotificationsMenu();
});
els.serverSearch.addEventListener('input', renderProjects);
els.projectList.addEventListener('dragstart', beginSidebarDrag);
els.projectList.addEventListener('dragover', updateSidebarDragTarget);
els.projectList.addEventListener('drop', finishSidebarDrop);
els.projectList.addEventListener('dragend', endSidebarDrag);
els.openCreateTeamButton.addEventListener('click', () => {
  els.createTeamName.value = '';
  setModalVisible(true, els.createTeamModal);
  els.createTeamName.focus();
});
els.addWorkspaceUserButton.addEventListener('click', openAddWorkspaceUserModal);
els.workspaceInvitesButton.addEventListener('click', openWorkspaceInvitesModal);
els.workspaceInvitesCloseButton.addEventListener('click', closeWorkspaceInvitesModal);
els.workspaceInvitesDoneButton.addEventListener('click', closeWorkspaceInvitesModal);
els.workspaceInvitesReceivedTab.addEventListener('click', () => setWorkspaceInvitesTab('received'));
els.workspaceInvitesSentTab.addEventListener('click', () => setWorkspaceInvitesTab('sent'));
els.workspaceInvitesModal.addEventListener('click', (event) => {
  if (event.target === els.workspaceInvitesModal || event.target.classList.contains('modal-backdrop')) closeWorkspaceInvitesModal();
});
els.workspaceInvitesModal.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeWorkspaceInvitesModal();
    return;
  }
  if (event.key === 'Tab') {
    const focusable = databaseModalFocusableElements(els.workspaceInvitesModal);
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
    return;
  }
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
els.addWorkspaceUserModal.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeAddWorkspaceUserModal();
});
els.importLocalToCloudButton.addEventListener('click', importLocalToCloud);
els.createTeamForm.addEventListener('submit', createTeam);
els.createTeamCloseButton.addEventListener('click', () => setModalVisible(false, els.createTeamModal));
els.createTeamCancelButton.addEventListener('click', () => setModalVisible(false, els.createTeamModal));
els.createTeamModal.addEventListener('click', (event) => {
  if (event.target === els.createTeamModal || event.target.classList.contains('modal-backdrop')) setModalVisible(false, els.createTeamModal);
});

els.projectModalForm.addEventListener('submit', commitModalProject);
els.templatePageForm.addEventListener('submit', saveTemplate);
els.exportPickerForm.addEventListener('submit', confirmExportPicker);
els.duplicateTemplateForm.addEventListener('submit', duplicateTemplate);
els.variablePromptForm.addEventListener('submit', submitVariablePrompt);
els.projectModalCloseButton.addEventListener('click', () => setModalVisible(false, els.projectModal));
els.projectModalCancelButton.addEventListener('click', () => setModalVisible(false, els.projectModal));
els.projectModalBackButton.addEventListener('click', () => navigateProjectModalStep(state.modalStep - 1));
els.projectModalNextButton.addEventListener('click', () => navigateProjectModalStep(state.modalStep + 1));
els.projectModalStepButtons.forEach((button) => {
  button.addEventListener('click', () => navigateProjectModalStep(Number(button.dataset.projectStepButton)));
});
els.modalProjectGroupButton.addEventListener('click', () => {
  if (els.modalProjectGroupButton.getAttribute('aria-expanded') === 'true') {
    closeModalProjectGroupMenu();
  } else {
    openModalProjectGroupMenu();
  }
});
els.modalProjectGroupButton.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  openModalProjectGroupMenu();
});
els.modalProjectGroupMenu.addEventListener('click', (event) => {
  const createButton = event.target.closest('[data-create-project-group]');
  if (createButton) {
    openServerGroupModal({ selectOnSave: true });
    return;
  }
  const option = event.target.closest('.workspace-switcher-option');
  if (!option) return;
  els.modalProjectGroup.value = option.dataset.projectGroup || '';
  renderProjectGroupOptions(els.modalProjectGroup.value);
  els.modalProjectGroupButton.focus();
});
els.modalProjectGroupMenu.addEventListener('keydown', (event) => {
  const options = Array.from(els.modalProjectGroupMenu.querySelectorAll('.workspace-switcher-option'));
  if (!options.length) return;
  const currentIndex = options.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
  else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = options.length - 1;
  else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    document.activeElement?.click();
    return;
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault();
    closeModalProjectGroupMenu({ focusTrigger: event.key === 'Escape' });
    return;
  } else return;
  event.preventDefault();
  options[nextIndex]?.focus();
});
document.addEventListener('click', (event) => {
  if (!els.modalProjectGroupDropdown.contains(event.target)) closeModalProjectGroupMenu();
});
window.addEventListener('resize', () => {
  if (els.modalProjectGroupButton.getAttribute('aria-expanded') === 'true') positionModalProjectGroupMenu();
});
els.projectModal.querySelector('.project-modal-body')?.addEventListener('scroll', () => {
  if (els.modalProjectGroupButton.getAttribute('aria-expanded') === 'true') positionModalProjectGroupMenu();
});
els.modalTemplateButton.addEventListener('click', () => {
  if (els.modalTemplateButton.getAttribute('aria-expanded') === 'true') closeModalTemplateMenu();
  else openModalTemplateMenu();
});
els.modalTemplateButton.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  openModalTemplateMenu();
});
els.modalTemplateMenu.addEventListener('click', (event) => {
  const option = event.target.closest('.workspace-switcher-option');
  if (!option) return;
  els.modalTemplateSelect.value = option.dataset.templateId || '';
  renderModalTemplateDropdown();
  els.modalTemplateButton.focus();
});
els.modalTemplateMenu.addEventListener('keydown', (event) => {
  const options = Array.from(els.modalTemplateMenu.querySelectorAll('.workspace-switcher-option'));
  const currentIndex = options.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
  else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = options.length - 1;
  else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    document.activeElement?.click();
    return;
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault();
    closeModalTemplateMenu({ focusTrigger: event.key === 'Escape' });
    return;
  } else return;
  event.preventDefault();
  options[nextIndex]?.focus();
});
document.addEventListener('click', (event) => {
  if (!els.modalTemplateDropdown.contains(event.target)) closeModalTemplateMenu();
});
els.modalServerTypeButton.addEventListener('click', () => {
  if (els.modalServerTypeButton.getAttribute('aria-expanded') === 'true') closeModalServerTypeMenu();
  else openModalServerTypeMenu();
});
els.modalServerTypeButton.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  openModalServerTypeMenu();
});
els.modalServerTypeMenu.addEventListener('click', (event) => {
  const option = event.target.closest('.workspace-switcher-option');
  if (!option) return;
  els.modalServerType.value = option.dataset.serverType || 'ubuntu';
  els.modalServerType.dispatchEvent(new Event('change', { bubbles: true }));
  renderModalServerTypeSelect();
  els.modalServerTypeButton.focus();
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
els.modalServerTypeMenu.addEventListener('keydown', (event) => {
  const options = Array.from(els.modalServerTypeMenu.querySelectorAll('.workspace-switcher-option'));
  const currentIndex = options.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
  else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = options.length - 1;
  else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    document.activeElement?.click();
    return;
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault();
    closeModalServerTypeMenu({ focusTrigger: event.key === 'Escape' });
    return;
  } else return;
  event.preventDefault();
  options[nextIndex]?.focus();
});
document.addEventListener('click', (event) => {
  if (!els.modalServerTypeDropdown.contains(event.target)) closeModalServerTypeMenu();
});
els.newTemplateButton.addEventListener('click', newTemplate);
els.importTemplatesButton.addEventListener('click', importTemplates);
els.exportTemplatesButton.addEventListener('click', exportTemplates);
els.templateSearch.addEventListener('input', renderTemplates);
els.templatePageCancelButton.addEventListener('click', closeTemplateEditor);
els.deleteTemplateButton.addEventListener('click', deleteTemplate);
els.duplicateTemplateButton.addEventListener('click', openDuplicateTemplateModal);
els.duplicateTemplateCloseButton.addEventListener('click', closeDuplicateTemplateModal);
els.duplicateTemplateCancelButton.addEventListener('click', closeDuplicateTemplateModal);
els.duplicateTemplateModal.addEventListener('click', (event) => {
  if (event.target === els.duplicateTemplateModal || event.target.classList.contains('modal-backdrop')) closeDuplicateTemplateModal();
});
els.variablePromptCloseButton.addEventListener('click', () => closeVariablePrompt(null));
els.variablePromptCancelButton.addEventListener('click', () => closeVariablePrompt(null));
els.variablePromptModal.addEventListener('click', (event) => {
  if (event.target === els.variablePromptModal || event.target.classList.contains('modal-backdrop')) closeVariablePrompt(null);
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
els.confirmModalCancelButton.addEventListener('click', () => closeConfirmModal(false));
els.confirmModalConfirmButton.addEventListener('click', () => closeConfirmModal(true));
els.confirmModal.addEventListener('click', (event) => {
  if (event.target === els.confirmModal || event.target.classList.contains('modal-backdrop')) closeConfirmModal(false);
});
els.confirmModal.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeConfirmModal(false);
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
  saveServerGroupFromModal(event).catch((error) => showAlert(error.message || 'Could not save the server group.'));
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
els.modalAuthTypeButton.addEventListener('click', () => {
  if (els.modalAuthTypeButton.getAttribute('aria-expanded') === 'true') closeModalAuthTypeMenu();
  else openModalAuthTypeMenu();
});
els.modalAuthTypeButton.addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  openModalAuthTypeMenu();
});
els.modalAuthTypeMenu.addEventListener('click', (event) => {
  const option = event.target.closest('.workspace-switcher-option');
  if (!option) return;
  els.modalAuthType.value = option.dataset.authType || 'password';
  els.modalAuthType.dispatchEvent(new Event('change', { bubbles: true }));
  renderModalAuthTypeSelect();
  els.modalAuthTypeButton.focus();
});
els.modalAuthTypeMenu.addEventListener('keydown', (event) => {
  const options = Array.from(els.modalAuthTypeMenu.querySelectorAll('.workspace-switcher-option'));
  const currentIndex = options.indexOf(document.activeElement);
  let nextIndex = currentIndex;
  if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % options.length;
  else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + options.length) % options.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = options.length - 1;
  else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    document.activeElement?.click();
    return;
  } else if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault();
    closeModalAuthTypeMenu({ focusTrigger: event.key === 'Escape' });
    return;
  } else return;
  event.preventDefault();
  options[nextIndex]?.focus();
});
document.addEventListener('click', (event) => {
  if (!els.modalAuthTypeDropdown.contains(event.target)) closeModalAuthTypeMenu();
});
els.modalAuthType.addEventListener('change', () => {
  clearModalSshUserValidity();
  updateAuthFields();
  saveActiveModalSshUser();
});
els.templateCommands.addEventListener('input', () => renderTemplateVariableSummary(els.templateCommands.value));
els.modalSelectKeyButton.addEventListener('click', async () => {
  const privateKey = await window.deployerx.selectKey();
  if (privateKey) {
    els.modalPrivateKey.value = privateKey;
    els.modalPrivateKey.setCustomValidity('');
    saveActiveModalSshUser();
  }
});

window.deployerx?.onAppUpdateEvent?.((update) => {
  applyAppUpdateState(update, { toastOnDownloaded: true });
});

window.deployerx?.onVncEvent?.((event) => {
  if (event.type !== 'proxy-error' || state.rdpProtocol !== 'vnc' || state.rdpSessionId !== event.sessionId) return;
  const message = rdpMessage(event.message, 'The local VNC transport failed.');
  rdpTransportErrorMessage = message;
  if (isRdpProject() && state.activeProject?.id === event.projectId) {
    if (activeRdpClient) activeRdpClient.fail(message);
    else setRdpStatus('error', message);
  }
  else renderProjects();
  showAlert(message);
});

window.deployerx?.onRdpEvent?.((event) => {
  if (event.type !== 'proxy-error' || state.rdpProtocol !== 'rdp' || state.rdpSessionId !== event.sessionId) return;
  const message = rdpMessage(event.message, 'The local RDP transport failed.');
  rdpTransportErrorMessage = message;
  if (isRdpProject() && state.activeProject?.id === event.projectId && !activeRdpClient) setRdpStatus('error', message);
  else renderProjects();
  showAlert(message);
});

window.deployerx?.onVncFullscreenChanged?.((enabled) => applyRdpFullscreen(enabled));
window.deployerx?.onServerMonitoringFullscreenChanged?.((enabled) => applyServerMonitoringFullscreen(enabled));

function mcpTerminalSession(event) {
  const projectId = String(event.projectId || '');
  if (!projectId) return null;
  const tabs = getTerminalTabs(projectId, true);
  let session = tabs.find((item) => item.readOnly && item.label === 'MCP Agent');
  if (!session) {
    session = blankTerminalSession(projectId, {
      tabId: `mcp-terminal-${event.sessionId}`,
      label: 'MCP Agent',
      startupDirectory: ''
    });
    session.sessionId = event.sessionId;
    session.connected = true;
    session.status = 'MCP agent active';
    session.output = `MCP Agent activity on ${event.projectName || 'server'}\r\n`;
    session.readOnly = true;
    tabs.push(session);
  }
  if (session.sessionId && session.sessionId !== event.sessionId) delete state.terminalSessionProjectIds[session.sessionId];
  session.sessionId = event.sessionId;
  state.terminalSessionProjectIds[event.sessionId] = projectId;
  return session;
}

window.deployerx?.onMcpTerminalEvent?.((event) => {
  const session = mcpTerminalSession(event);
  if (!session) return;
  if (event.type === 'started') {
    session.connected = true;
    session.status = event.payload?.reusedConnection ? 'MCP agent using existing SSH' : 'MCP agent connected';
  }
  if (event.type === 'log' || event.type === 'error') {
    appendTerminalSessionOutput(session, String(event.payload || ''));
    return;
  }
  if (event.type === 'completed') {
    session.connected = false;
    session.status = `MCP command finished (${event.payload?.exitCode ?? 'unknown'})`;
  }
  if (event.type === 'failed') {
    session.connected = false;
    session.status = 'MCP command failed';
    appendTerminalSessionOutput(session, `\r\n${String(event.payload || 'MCP command failed.')}\r\n`);
  }
  renderTerminalTabs(session.projectId);
  if (isVisibleTerminalSession(session)) updateTerminalStatus(session.status, session.connected);
  renderProjects();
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
    if (state.scriptRunnerActive && state.scriptTerminalSessionId === event.sessionId) {
      prepareScriptQueue().catch((error) => appendLog(error.message, 'error'));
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
    setTerminalUploadState(terminalSession, blankTerminalUploadState());
    refreshSshDirectory(terminalSession).catch(() => {});
    showToast(`Uploaded ${event.payload?.fileName || 'file'} to ${event.payload?.remotePath || 'server path'}`);
  }
  if (event.type === 'log') handleTerminalData(event.payload, terminalSession);
  if (event.type === 'error') handleTerminalData(event.payload, terminalSession);
  if (event.type === 'failed' || event.type === 'closed') {
    const payloadMessage = typeof event.payload === 'object'
      ? event.payload?.message || event.payload?.error
      : event.payload;
    const detail = String(payloadMessage || (event.type === 'failed' ? 'SSH connection failed without a diagnostic message.' : 'Terminal closed.')).trim();
    const message = event.type === 'failed' ? `[SSH connection error] ${detail}\n` : `${detail}\n`;
    if (event.type === 'failed') showAlert(detail);
    appendTerminalSessionOutput(terminalSession, `\r\n${message.replace(/\n/g, '\r\n')}`);
    appendTerminalOutputBuffer(message, terminalSession);
    if (state.scriptTerminalSessionId === event.sessionId) stopScriptQueue();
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
      state.sshEditor.dirty = false;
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

terminal.open(els.terminal);
writeTerminalOutput('Ready.\r\n');
requestAnimationFrame(fitTerminal);

let terminalKeyboardSelection = null;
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

// Xterm's keyboard hook runs before its hidden textarea converts Ctrl+V to ^V.
terminal.attachCustomKeyEventHandler((event) => !handleTerminalKeyboardShortcut(event));
terminal.onData((data) => {
  const outputSession = terminalWriteQueue[0]?.session;
  if (isTerminalProtocolResponse(data) && outputSession) {
    if (!outputSession.readOnly && outputSession.connected && outputSession.sessionId) {
      sendTerminalInput(data, outputSession.sessionId).catch(() => {});
    }
    return;
  }
  if (getTerminalSession()?.readOnly) return;
  if (data === '\x03') stopScriptQueue();
  sendTerminalInput(data).catch((error) => appendLog(error.message, 'error'));
});
els.terminal.addEventListener('pointerdown', () => {
  terminalKeyboardSelection = null;
  terminal.focus();
});
terminal.onResize(({ cols, rows }) => {
  if (!state.activeTerminalSessionId) return;
  window.deployerx.resizeTerminal({
    sessionId: state.activeTerminalSessionId,
    cols,
    rows
  });
});
window.addEventListener('resize', () => {
  fitTerminal();
  syncRdpSize();
});
new ResizeObserver(() => fitTerminal()).observe(els.terminal);
new ResizeObserver(() => syncRdpSize()).observe(els.rdpViewport);

window.deployerx?.onDatabaseManagerEvent?.(handleDatabaseManagerEvent);

initializeSecretVisibilityToggles();
initializeProjectDropdowns();
applyTheme(activeThemeId, { persist: false, announce: false });
startWorkspaceAutoRefresh();
renderTemplateCategories();
syncDatabaseManagerFeatureVisibility();
showView('dashboard');
initializeApp().then(() => initializeDatabaseAccessWindow()).catch((error) => {
  showAlert(error.message || 'Could not initialize DeployerX.');
  setSetupVisibility(true);
  showAuthPanel();
});
