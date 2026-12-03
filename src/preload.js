const { contextBridge, ipcRenderer, webUtils } = require('electron');

const DATABASE_MANAGER_IPC_VERSION = 1;
const DATABASE_MANAGER_EVENT_VERSION = 1;

// Sandboxed Electron preloads cannot require local application modules.

function unwrapDatabaseManagerIpc(response) {
  if (!response || response.databaseManagerIpcVersion !== DATABASE_MANAGER_IPC_VERSION || typeof response.ok !== 'boolean') {
    const error = new Error('The Database Manager returned an unsupported response.');
    error.code = 'DATABASE_MANAGER_IPC_RESPONSE_INVALID';
    throw error;
  }
  if (response.ok) return response.value;
  const error = new Error(String(response.error?.safeMessage || 'The Database Manager operation failed.'));
  error.code = String(response.error?.code || 'DATABASE_MANAGER_OPERATION_FAILED');
  error.category = String(response.error?.category || 'database-manager');
  error.retryable = Boolean(response.error?.retryable);
  error.details = response.error?.details && typeof response.error.details === 'object' ? response.error.details : {};
  throw error;
}

async function invokeDatabaseManager(channel, ...args) {
  return unwrapDatabaseManagerIpc(await ipcRenderer.invoke(channel, ...args));
}

contextBridge.exposeInMainWorld('deployerx', {
  listDatabaseCredentials: () => invokeDatabaseManager('database-manager:credentials:list'),
  getAppMetadata: () => ipcRenderer.invoke('app:metadata'),
  readClipboard: () => ipcRenderer.sendSync('clipboard:read-sync'),
  writeClipboard: (text) => ipcRenderer.sendSync('clipboard:write-sync', String(text ?? '')),
  getUpdateState: () => ipcRenderer.invoke('app:update-state'),
  checkForUpdates: () => ipcRenderer.invoke('app:update-check'),
  openReleasesPage: () => ipcRenderer.invoke('app:update-open-releases'),
  openExternalUrl: (url) => ipcRenderer.invoke('app:open-external-url', String(url || '')),
  installUpdate: () => ipcRenderer.invoke('app:update-install'),
  getSetup: () => ipcRenderer.invoke('setup:get'),
  getTheme: () => ipcRenderer.sendSync('theme:get-sync'),
  setTheme: (themeId) => ipcRenderer.invoke('theme:set', themeId),
  getMcpIntegration: () => ipcRenderer.invoke('mcp-integration:get'),
  startMcpIntegration: (payload) => ipcRenderer.invoke('mcp-integration:start', payload),
  rotateMcpToken: () => ipcRenderer.invoke('mcp-integration:rotate-token'),
  testMcpIntegration: () => ipcRenderer.invoke('mcp-integration:test'),
  listMcpClients: () => ipcRenderer.invoke('mcp-integration:clients'),
  connectMcpClient: (clientId) => ipcRenderer.invoke('mcp-integration:connect-client', String(clientId || '')),
  disconnectMcpClient: (clientId) => ipcRenderer.invoke('mcp-integration:disconnect-client', String(clientId || '')),
  connectAllMcpClients: () => ipcRenderer.invoke('mcp-integration:connect-all'),
  disconnectMcpIntegration: () => ipcRenderer.invoke('mcp-integration:disconnect'),
  setSetupMode: (mode) => ipcRenderer.invoke('setup:setMode', mode),
  selectFirebaseConfig: () => ipcRenderer.invoke('setup:select-firebase-config'),
  register: (payload) => ipcRenderer.invoke('auth:register', payload),
  login: (payload) => ipcRenderer.invoke('auth:login', payload),
  loginWithGoogle: () => ipcRenderer.invoke('auth:google'),
  cancelGoogleLogin: () => ipcRenderer.invoke('auth:google-cancel'),
  forgotPassword: (payload) => ipcRenderer.invoke('auth:forgotPassword', payload),
  changePassword: (payload) => ipcRenderer.invoke('auth:changePassword', payload),
  resendVerification: () => ipcRenderer.invoke('auth:resendVerification'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  authSession: () => ipcRenderer.invoke('auth:session'),
  listTeams: () => ipcRenderer.invoke('teams:list'),
  createTeam: (payload) => ipcRenderer.invoke('teams:create', payload),
  switchTeam: (teamId) => ipcRenderer.invoke('teams:switch', teamId),
  inviteTeamMember: (payload) => ipcRenderer.invoke('teams:invite', payload),
  createTeamUser: (payload) => ipcRenderer.invoke('teams:createUser', payload),
  revokeTeamInvite: (payload) => ipcRenderer.invoke('teams:revokeInvite', payload),
  acceptTeamInvite: (payload) => ipcRenderer.invoke('teams:acceptInvite', payload),
  updateTeamMember: (payload) => ipcRenderer.invoke('teams:updateMember', payload),
  resetTeamMemberPassword: (payload) => ipcRenderer.invoke('teams:resetMemberPassword', payload),
  removeTeamMember: (payload) => ipcRenderer.invoke('teams:removeMember', payload),
  deleteTeam: (payload) => ipcRenderer.invoke('teams:delete', payload),
  importLocalToCloud: () => ipcRenderer.invoke('cloud:import-local'),
  listProjects: () => ipcRenderer.invoke('projects:list'),
  saveProject: (project) => ipcRenderer.invoke('projects:save', project),
  deleteProject: (id) => ipcRenderer.invoke('projects:delete', id),
  exportProjects: (projectIds) => ipcRenderer.invoke('projects:export', projectIds),
  importProjects: () => ipcRenderer.invoke('projects:import'),
  listWindowsVpnProfiles: () => ipcRenderer.invoke('network:vpn-profiles:list'),
  startRdp: (payload) => ipcRenderer.invoke('rdp:start', payload),
  rdpFiles: Object.fromEntries(['local', 'read', 'release', 'version', 'begin', 'append', 'publish', 'cancel'].map(name =>
    [name, (sessionId, ...args) => ipcRenderer.invoke('rdp:files-' + name, sessionId, ...args)])),
  stopRdp: (sessionId) => ipcRenderer.invoke('rdp:stop', sessionId),
  startVnc: (payload) => ipcRenderer.invoke('vnc:start', payload),
  stopVnc: (sessionId) => ipcRenderer.invoke('vnc:stop', sessionId),
  setVncKeyboardFocus: (enabled) => ipcRenderer.send('vnc:keyboard-focus', Boolean(enabled)),
  openVncDownload: (name) => ipcRenderer.invoke('vnc:download-open', name),
  readVncFile: (id, offset, length) => ipcRenderer.invoke('vnc:file-read', id, offset, length),
  writeVncFile: (id, bytes) => ipcRenderer.invoke('vnc:file-write', id, bytes),
  finishVncFile: (id, commit = false) => ipcRenderer.invoke('vnc:file-finish', id, commit),
  readVncClipboardFiles: () => ipcRenderer.invoke('vnc:clipboard-files'),
  onVncKey: (callback) => {
    const handler = (_event, key) => callback(key);
    ipcRenderer.on('vnc:key', handler);
    return () => ipcRenderer.removeListener('vnc:key', handler);
  },
  onVncKeyboardError: (callback) => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('vnc:keyboard-error', handler);
    return () => ipcRenderer.removeListener('vnc:keyboard-error', handler);
  },
  setVncFullscreen: (payload) => ipcRenderer.invoke('vnc:fullscreen', payload),
  setServerMonitoringFullscreen: (payload) => ipcRenderer.invoke('server-monitoring:fullscreen', payload),
  exportAccount: () => ipcRenderer.invoke('account:export'),
  importAccount: () => ipcRenderer.invoke('account:import'),
  listDatabaseProfiles: (options = {}) => invokeDatabaseManager('database-manager:profiles:list', options),
  getDatabaseProfile: (id) => invokeDatabaseManager('database-manager:profiles:get', { id }),
  createDatabaseProfile: (payload) => invokeDatabaseManager('database-manager:profiles:create', payload),
  updateDatabaseProfile: (id, revision, profile, cloudRevision = null) => invokeDatabaseManager('database-manager:profiles:update', { id, revision, profile, cloudRevision }),
  deleteDatabaseProfile: (id, revision, cloudRevision = null) => invokeDatabaseManager('database-manager:profiles:delete', { id, revision, cloudRevision }),
  resolveDatabaseProfileCloudConflict: (id, strategy) => invokeDatabaseManager('database-manager:profiles:resolve-cloud-conflict', { id, strategy }),
  testDatabaseProfile: (id) => invokeDatabaseManager('database-manager:connections:test', { id }),
  openDatabaseConnection: (id) => invokeDatabaseManager('database-manager:connections:open', { id }),
  closeDatabaseConnection: (id) => invokeDatabaseManager('database-manager:connections:close', { id }),
  openDatabaseAccess: (profileId) => invokeDatabaseManager('database-manager:access:open', { profileId }),
  getDatabaseConnectionStatus: (id) => invokeDatabaseManager('database-manager:connections:status', { id }),
  listDatabaseConnectionStatuses: () => invokeDatabaseManager('database-manager:connections:list-status'),
  bindDatabaseProfileLocalResource: (id) => invokeDatabaseManager('database-manager:local-resources:bind', { id }),
  executeDatabaseQuery: (payload) => invokeDatabaseManager('database-manager:queries:execute', payload),
  cancelDatabaseQuery: (requestId) => invokeDatabaseManager('database-manager:queries:cancel', { requestId }),
  explainDatabaseQuery: (payload) => invokeDatabaseManager('database-manager:explain:execute', payload),
  cancelDatabaseExplain: (requestId) => invokeDatabaseManager('database-manager:explain:cancel', { requestId }),
  executeDatabaseTransfer: (payload) => invokeDatabaseManager('database-manager:transfer:execute', payload),
  mutateDatabaseRows: (payload) => invokeDatabaseManager('database-manager:rows:mutate', payload),
  loadDatabaseSchema: (payload) => invokeDatabaseManager('database-manager:schema:load', payload),
  cancelDatabaseSchema: (requestId) => invokeDatabaseManager('database-manager:schema:cancel', { requestId }),
  getDatabaseSchemaCapabilities: (profileId) => invokeDatabaseManager('database-manager:schema:capabilities', { profileId }),
  executeDatabaseSchemaAction: (payload) => invokeDatabaseManager('database-manager:schema:execute', payload),
  getDatabasePrincipalCapabilities: (profileId) => invokeDatabaseManager('database-manager:principals:capabilities', { profileId }),
  listDatabasePrincipals: (profileId) => invokeDatabaseManager('database-manager:principals:list', { profileId }),
  inspectDatabasePrincipal: (payload) => invokeDatabaseManager('database-manager:principals:inspect', payload),
  executeDatabasePrincipalAction: (payload) => invokeDatabaseManager('database-manager:principals:execute', payload),
  listDatabaseSavedQueries: (options = {}) => invokeDatabaseManager('database-manager:saved-queries:list', options),
  createDatabaseSavedQuery: (payload) => invokeDatabaseManager('database-manager:saved-queries:create', payload),
  updateDatabaseSavedQuery: (id, revision, savedQuery) => invokeDatabaseManager('database-manager:saved-queries:update', { id, revision, savedQuery }),
  deleteDatabaseSavedQuery: (id, revision) => invokeDatabaseManager('database-manager:saved-queries:delete', { id, revision }),
  listDatabaseQueryHistory: (options = {}) => invokeDatabaseManager('database-manager:history:list', options),
  clearDatabaseQueryHistory: (options = {}) => invokeDatabaseManager('database-manager:history:clear', options),
  listDatabaseNotebooks: (options = {}) => invokeDatabaseManager('database-manager:notebooks:list', options),
  getDatabaseNotebook: (id) => invokeDatabaseManager('database-manager:notebooks:get', { id }),
  createDatabaseNotebook: (payload) => invokeDatabaseManager('database-manager:notebooks:create', payload),
  updateDatabaseNotebook: (id, revision, notebook) => invokeDatabaseManager('database-manager:notebooks:update', { id, revision, notebook }),
  deleteDatabaseNotebook: (id, revision) => invokeDatabaseManager('database-manager:notebooks:delete', { id, revision }),
  listDatabaseTasks: (options = {}) => invokeDatabaseManager('database-manager:tasks:list', options),
  getDatabaseTask: (id) => invokeDatabaseManager('database-manager:tasks:get', { id }),
  cancelDatabaseTask: (id) => invokeDatabaseManager('database-manager:tasks:cancel', { id }),
  listDatabaseOperationalLogs: (options = {}) => invokeDatabaseManager('database-manager:logs:list', options),
  serializeDatabaseQueryResults: (payload) => invokeDatabaseManager('database-manager:results:serialize', payload),
  exportDatabaseQueryResults: (payload) => invokeDatabaseManager('database-manager:results:export', payload),
  exportDatabaseQuery: (payload) => invokeDatabaseManager('database-manager:results:export-query', payload),
  cancelDatabaseQueryExport: (requestId) => invokeDatabaseManager('database-manager:results:cancel-export', { requestId }),
  listDatabasePlugins: () => invokeDatabaseManager('database-manager:plugins:list'),
  refreshDatabasePlugins: () => invokeDatabaseManager('database-manager:plugins:refresh'),
  recheckDatabasePluginRequirements: () => invokeDatabaseManager('database-manager:plugins:requirements:refresh'),
  installDatabasePlugin: (pluginId, version) => invokeDatabaseManager('database-manager:plugins:install', { pluginId, version }),
  checkDatabasePluginHealth: (pluginId) => invokeDatabaseManager('database-manager:plugins:health', { pluginId }),
  enableDatabasePlugin: (pluginId) => invokeDatabaseManager('database-manager:plugins:enable', { pluginId }),
  disableDatabasePlugin: (pluginId) => invokeDatabaseManager('database-manager:plugins:disable', { pluginId }),
  removeDatabasePlugin: (pluginId) => invokeDatabaseManager('database-manager:plugins:remove', { pluginId }),
  saveTemplate: (template) => ipcRenderer.invoke('templates:save', template),
  deleteTemplate: (id) => ipcRenderer.invoke('templates:delete', id),
  exportTemplates: (templateIds) => ipcRenderer.invoke('templates:export', templateIds),
  importTemplates: () => ipcRenderer.invoke('templates:import'),
  selectKey: () => ipcRenderer.invoke('dialog:select-key'),
  selectUpload: () => ipcRenderer.invoke('dialog:select-upload'),
  selectFtpUpload: () => ipcRenderer.invoke('dialog:select-ftp-upload'),
  selectFtpDownload: (defaultName) => ipcRenderer.invoke('dialog:select-ftp-download', defaultName),
  selectTerminalDownload: (defaultName) => ipcRenderer.invoke('dialog:select-terminal-download', defaultName),
  selectLocalFolder: (defaultPath) => ipcRenderer.invoke('dialog:select-local-folder', defaultPath),
  getPathForDroppedFile: (file) => {
    try {
      return file?.path || webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  validateWorkspaceCommands: (payload) => ipcRenderer.invoke('workspace:commands:validate', payload),
  startTerminal: (payload) => ipcRenderer.invoke('terminal:start', payload),
  startServerMonitoring: (payload) => ipcRenderer.invoke('server-monitoring:start', payload),
  pauseServerMonitoring: (sessionId, paused) => ipcRenderer.invoke('server-monitoring:pause', { sessionId, paused }),
  stopServerMonitoring: (sessionId) => ipcRenderer.invoke('server-monitoring:stop', sessionId),
  getTerminalHomeDirectory: (sessionId) => ipcRenderer.invoke('terminal:home-directory', sessionId),
  listTerminalDirectory: (payload) => ipcRenderer.invoke('terminal:list-directory', payload),
  readTerminalFile: (payload) => ipcRenderer.invoke('terminal:read-file', payload),
  writeTerminalFile: (payload) => ipcRenderer.invoke('terminal:write-file', payload),
  downloadTerminalFile: (payload) => ipcRenderer.invoke('terminal:download', payload),
  downloadTerminalEntryToDirectory: (payload) => ipcRenderer.invoke('terminal:download-to-directory', payload),
  makeTerminalDirectory: (payload) => ipcRenderer.invoke('terminal:mkdir', payload),
  renameTerminalEntry: (payload) => ipcRenderer.invoke('terminal:rename', payload),
  openTerminalEntryWith: (payload) => ipcRenderer.invoke('terminal:open-with', payload),
  deleteTerminalEntry: (payload) => ipcRenderer.invoke('terminal:delete', payload),
  uploadTerminalFile: (payload) => ipcRenderer.invoke('terminal:upload', payload),
  cancelTerminalUpload: (sessionId) => ipcRenderer.invoke('terminal:upload-cancel', sessionId),
  sendTerminalInput: (payload) => ipcRenderer.send('terminal:input:send', payload),
  resizeTerminal: (payload) => ipcRenderer.invoke('terminal:resize', payload),
  stopTerminal: (sessionId) => ipcRenderer.invoke('terminal:stop', sessionId),
  localList: (payload) => ipcRenderer.invoke('local:list', payload),
  getProjectLocalSettings: (projectId) => ipcRenderer.invoke('project-local-settings:get', projectId),
  setProjectLocalSettings: (projectId, settings) => ipcRenderer.invoke('project-local-settings:set', projectId, settings),
  deleteProjectLocalSettings: (projectId) => ipcRenderer.invoke('project-local-settings:delete', projectId),
  localOpen: (payload) => ipcRenderer.invoke('local:open', payload),
  localOpenWith: (payload) => ipcRenderer.invoke('local:open-with', payload),
  localMkdir: (payload) => ipcRenderer.invoke('local:mkdir', payload),
  localRename: (payload) => ipcRenderer.invoke('local:rename', payload),
  localDelete: (payload) => ipcRenderer.invoke('local:delete', payload),
  ftpConnect: (payload) => ipcRenderer.invoke('ftp:connect', payload),
  ftpList: (payload) => ipcRenderer.invoke('ftp:list', payload),
  ftpUpload: (payload) => ipcRenderer.invoke('ftp:upload', payload),
  ftpDownload: (payload) => ipcRenderer.invoke('ftp:download', payload),
  ftpDownloadToDirectory: (payload) => ipcRenderer.invoke('ftp:download-to-directory', payload),
  ftpOpen: (payload) => ipcRenderer.invoke('ftp:open', payload),
  ftpOpenWith: (payload) => ipcRenderer.invoke('ftp:open-with', payload),
  ftpMkdir: (payload) => ipcRenderer.invoke('ftp:mkdir', payload),
  ftpRename: (payload) => ipcRenderer.invoke('ftp:rename', payload),
  ftpDelete: (payload) => ipcRenderer.invoke('ftp:delete', payload),
  ftpDisconnect: (sessionId) => ipcRenderer.invoke('ftp:disconnect', sessionId),
  emergencyStop: () => ipcRenderer.invoke('emergency:stop'),
  resolveConfirmation: (payload) => ipcRenderer.invoke('ui:confirm-response', payload),
  onConfirmationRequest: (callback) => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('ui:confirm-request', handler);
    return () => ipcRenderer.removeListener('ui:confirm-request', handler);
  },
  onAppUpdateEvent: (callback) => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('app:update-event', handler);
    return () => ipcRenderer.removeListener('app:update-event', handler);
  },
  onTerminalEvent: (callback) => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('terminal:event', handler);
    return () => ipcRenderer.removeListener('terminal:event', handler);
  },
  onMcpTerminalEvent: (callback) => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('mcp-terminal:event', handler);
    return () => ipcRenderer.removeListener('mcp-terminal:event', handler);
  },
  onWindowVisibility: (callback) => {
    const handler = (_event, visible) => callback(visible);
    ipcRenderer.on('app:visibility', handler);
    return () => ipcRenderer.removeListener('app:visibility', handler);
  },
  onServerMonitoringEvent: (callback) => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('server-monitoring:event', handler);
    return () => ipcRenderer.removeListener('server-monitoring:event', handler);
  },
  onRdpEvent: (callback) => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('rdp:event', handler);
    return () => ipcRenderer.removeListener('rdp:event', handler);
  },
  onVncEvent: (callback) => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('vnc:event', handler);
    return () => ipcRenderer.removeListener('vnc:event', handler);
  },
  onVncFullscreenChanged: (callback) => {
    const handler = (_event, enabled) => callback(Boolean(enabled));
    ipcRenderer.on('vnc:fullscreen-changed', handler);
    return () => ipcRenderer.removeListener('vnc:fullscreen-changed', handler);
  },
  onServerMonitoringFullscreenChanged: (callback) => {
    const handler = (_event, enabled) => callback(Boolean(enabled));
    ipcRenderer.on('server-monitoring:fullscreen-changed', handler);
    return () => ipcRenderer.removeListener('server-monitoring:fullscreen-changed', handler);
  },
  onDatabaseManagerEvent: (callback) => {
    if (typeof callback !== 'function') throw new TypeError('Database Manager event callback is invalid.');
    const handler = (_event, message) => {
      if (message?.databaseManagerEventVersion === DATABASE_MANAGER_EVENT_VERSION) callback(message);
    };
    ipcRenderer.on('database-manager:event', handler);
    return () => ipcRenderer.removeListener('database-manager:event', handler);
  },
});
