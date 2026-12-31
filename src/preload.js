const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('deployerx', {
  getAppMetadata: () => ipcRenderer.invoke('app:metadata'),
  readClipboard: () => ipcRenderer.sendSync('clipboard:read-sync'),
  writeClipboard: (text) => ipcRenderer.sendSync('clipboard:write-sync', String(text ?? '')),
  getUpdateState: () => ipcRenderer.invoke('app:update-state'),
  checkForUpdates: () => ipcRenderer.invoke('app:update-check'),
  downloadUpdate: () => ipcRenderer.invoke('app:update-download'),
  openReleasesPage: () => ipcRenderer.invoke('app:update-open-releases'),
  openExternalUrl: (url) => ipcRenderer.invoke('app:open-external-url', String(url || '')),
  installUpdate: () => ipcRenderer.invoke('app:update-install'),
  getSetup: () => ipcRenderer.invoke('setup:get'),
  enableLocalAccounts: payload => ipcRenderer.invoke('local:enable', payload),
  setWorkspacePreference: payload => ipcRenderer.invoke('workspace:preferences:set', payload),
  openLocalWindow: () => ipcRenderer.invoke('local:window'),
  setWorkspaceSharing: payload => ipcRenderer.invoke('sharing:toggle', payload),
  setMemberEmailAccess: payload => ipcRenderer.invoke('sharing:member', payload),
  requestWorkspaceCode: origin => ipcRenderer.invoke('sharing:code', { origin }),
  linkWorkspace: payload => ipcRenderer.invoke('sharing:link', payload),
  reconnectWorkspaces: () => ipcRenderer.invoke('sharing:retry'),
  forgetWorkspaceHost: origin => ipcRenderer.invoke('sharing:forget', { origin }),
  resendWorkspaceInvite: payload => ipcRenderer.invoke('sharing:resend', payload),
  openLanWindow: () => ipcRenderer.invoke('lan:open'),
  lanStatus: () => ipcRenderer.invoke('lan:status'),
  startLan: payload => ipcRenderer.invoke('lan:start', payload),
  stopLan: () => ipcRenderer.invoke('lan:stop'),
  connectLan: link => ipcRenderer.invoke('lan:connect', link),
  onLanChange: callback => { ipcRenderer.on('lan:changed', () => callback()); },
  localPresence: () => ipcRenderer.invoke('local:presence'),
  renameTeam: payload => ipcRenderer.invoke('teams:rename', payload),
  composeTeamInvite: payload => ipcRenderer.invoke('teams:composeInvite', payload),
  runSavedCommand: payload => ipcRenderer.invoke('workspace:commands:run', payload),
  onLocalPresence: callback => { ipcRenderer.on('local:presence', (_event, people) => callback(people)); },
  onLocalChange: callback => { ipcRenderer.on('local:changed', () => callback()); },
  onLocalSignOut: callback => { ipcRenderer.on('local:signed-out', () => callback()); },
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
  stopMcpSession: (sessionId) => ipcRenderer.invoke('mcp-integration:cancel-command', sessionId),
  setSetupMode: (mode) => ipcRenderer.invoke('setup:setMode', mode),
  selectFirebaseConfig: () => ipcRenderer.invoke('setup:select-firebase-config'),
  register: (payload) => ipcRenderer.invoke('auth:register', payload),
  login: (payload) => ipcRenderer.invoke('auth:login', payload),
  loginWithGoogle: () => ipcRenderer.invoke('auth:google'),
  cancelGoogleLogin: () => ipcRenderer.invoke('auth:google-cancel'),
  forgotPassword: (payload) => ipcRenderer.invoke('auth:forgotPassword', payload),
  updateProfile: (payload) => ipcRenderer.invoke('auth:updateProfile', payload),
  changePassword: (payload) => ipcRenderer.invoke('auth:changePassword', payload),
  resendVerification: () => ipcRenderer.invoke('auth:resendVerification'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  authSession: () => ipcRenderer.invoke('auth:session'),
  listTeams: () => ipcRenderer.invoke('teams:list'),
  listIncomingInvites: () => ipcRenderer.invoke('teams:incomingInvites'),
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
  exportProjects: (projectIds, includeGroups = true) => ipcRenderer.invoke('projects:export', projectIds, includeGroups),
  importProjects: () => ipcRenderer.invoke('projects:import'),
  listWindowsVpnProfiles: () => ipcRenderer.invoke('network:vpn-profiles:list'),
  startRdp: (payload) => ipcRenderer.invoke('rdp:start', payload),
  rdpFiles: Object.fromEntries(['local', 'content', 'write-content', 'drag', 'read', 'release', 'version', 'begin', 'append', 'publish', 'cancel'].map(name =>
    [name, (sessionId, ...args) => ipcRenderer.invoke('rdp:files-' + name, sessionId, ...args)])),
  stopRdp: (sessionId) => ipcRenderer.invoke('rdp:stop', sessionId),
  vncClipboard: Object.fromEntries(['version', 'begin', 'append', 'publish', 'cancel', 'drag'].map(name =>
    [name, (sessionId, ...args) => ipcRenderer.invoke('vnc:files-' + name, sessionId, ...args)])),
  startVnc: (payload) => ipcRenderer.invoke('vnc:start', payload),
  stopVnc: (sessionId) => ipcRenderer.invoke('vnc:stop', sessionId),
  setRdpKeyboardFocus: (enabled) => ipcRenderer.send('rdp:keyboard-focus', Boolean(enabled)),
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
  setVncFullscreen: (payload) => ipcRenderer.invoke(payload?.protocol === 'rdp' ? 'rdp:fullscreen' : 'vnc:fullscreen', payload),
  setServerMonitoringFullscreen: (payload) => ipcRenderer.invoke('server-monitoring:fullscreen', payload),
  exportAccount: () => ipcRenderer.invoke('account:export'),
  importAccount: () => ipcRenderer.invoke('account:import'),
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
  cancelFileTransfer: (transferId) => ipcRenderer.invoke('ftp:cancel-transfer', transferId),
  onFileTransferProgress: (callback) => {
    const handler = (_event, message) => callback(message);
    ipcRenderer.on('ftp:progress', handler);
    return () => ipcRenderer.removeListener('ftp:progress', handler);
  },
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
  resolveRdpCertificate: (payload) => ipcRenderer.invoke('rdp:confirm-certificate', payload),
  onConfirmationExpired: (callback) => {
    const handler = (_event, id) => callback(id);
    ipcRenderer.on('ui:confirm-expired', handler);
    return () => ipcRenderer.removeListener('ui:confirm-expired', handler);
  },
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
  }
});
