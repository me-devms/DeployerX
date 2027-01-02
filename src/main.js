const { app, BrowserWindow, Menu, Tray, dialog, ipcMain: nativeIpc, shell, Notification, safeStorage, clipboard, nativeTheme } = require('electron');
const { THEMES, isThemeId, themePreferenceId, resolveThemeId } = require('./renderer/themes');
const { LocalCollaboration } = require('./local-collaboration');
const { signInProvider, isGmail, verifiedGoogleEmail, googleGrantId, cloudInvitations, firestoreWrites } = require('./google-workspace-access');
const { WorkspaceSessions } = require('./workspace-sessions');
const { LocalIpc } = require('./local-ipc');
const { WorkspaceHost } = require('./workspace-sharing');
const { SharedDesktop } = require('./shared-workspace-client');
const { LanHost, LanWindow, sessionActions } = require('./lan-workspace');
const { connectionFor, fileConnectionFor, requireAccess } = require('./local-access');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs/promises');
const fsSync = require('fs');
const crypto = require('crypto');
const http = require('http');
const os = require('os');
const net = require('net');
const tls = require('tls');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);
const { autoUpdater } = require('electron-updater');
const { createAppUpdates } = require('./app-updates');

const { Client } = require('ssh2');
const { Client: FtpClient } = require('basic-ftp');
const { assertFirebaseConfig, sanitizeFirebaseConfigForRuntime, validateFirebaseConfig } = require('./firebase-config');
const { workspaceIdentity, emailAddress } = require('./local-workspaces');
const { createFirestoreQuotaGuard } = require('./firestore-quota');
const firestoreQuotaGuard = createFirestoreQuotaGuard();
const { ServerMonitoringSessionManager } = require('./server-monitoring/session-manager');
const { DeployerXMcpServer } = require('./mcp-server');
const { listMcpClients, connectMcpClient, disconnectMcpClient, readMcpClientToken } = require('./mcp-clients');
const {
  WORKSPACE_PERMISSION_CATALOG,
  WORKSPACE_MODULE_CATALOG,
  normalizeWorkspacePermissions,
  normalizeBlockedCommands,
  normalizeWorkspaceModules,
  normalizeWorkspaceServers,
  resolveWorkspaceAccess,
  hasWorkspacePermission,
  hasWorkspaceServerAccess,
  canReadWorkspaceProjectSecrets,
  redactWorkspaceProjectSecrets,
  canAssignWorkspaceAccess
} = require('./workspace-permissions');

const mcpClientLogos = require('./renderer/assets/agent-logos/manifest.json');
const { registerRdpClipboard } = require('./rdp-clipboard-files');
const { RdpSessionManager } = require('./rdp-session');
const { VncSessionManager } = require('./vnc-session');
const { createVncKeyboard } = require('./vnc-keyboard');
const { registerVncFileIpc } = require('./vnc-local-files');
const { selectDeployerXProcesses } = require('./process-lifecycle');
const appPackage = require('../package.json');

const STORE_FILE = 'projects.json';
const SETTINGS_FILE = 'settings.json';
const MCP_TOKEN_FILE = 'mcp-token.enc';
const MCP_AUTOSTART_ARGUMENT = '--mcp-autostart';
const MCP_LOGIN_ITEM_NAME = 'DeployerX MCP';
const APP_ICON = path.join(__dirname, '..', 'assets', process.platform === 'win32' ? 'deployerx-logo.ico' : 'deployerx-logo.png');
const AUTO_UPDATE_CHECK_DELAY_MS = 2000;
const AUTO_UPDATE_INTERVAL_MS = 60 * 1000;
let mainWindow;
let localService;
let localSessions;
let localIpc;
let sharedDesktop;
let lanHost;
const lanWindows = new Map();
const sessionHandlers = new Map();
let localMode = false;
let enablingLocal = false;
const collaboratorWindows = new Set();
const rendererPath = path.join(__dirname, 'renderer', 'index.html');
const ipcMain = {
  handle(channel, handler) {
    if (sessionActions.has(channel)) sessionHandlers.set(channel, handler);
    nativeIpc.handle(channel, (event, ...args) => dispatchWorkspaceIpc(channel, event, args, handler));
  },
  on(channel, handler) {
    if (sessionActions.has(channel)) sessionHandlers.set(channel, handler);
    nativeIpc.on(channel, (event, ...args) => {
      try {
        dispatchWorkspaceIpc(channel, event, args, handler);
      } catch {
        // sendSync must get a response even after sign-out. Drop stale input.
        if (channel.endsWith('-sync')) event.returnValue = '';
      }
    });
  }
};
let rdpSessionManager;
let desktopStartGeneration = 0;
let vncSessionManager;
let vncKeyboard;
const vncClipboard = registerRdpClipboard({ ipcMain, clipboard, protocol: 'vnc', dragIcon: APP_ICON,
  getCacheDirectory: () => path.join(app.getPath('sessionData'), 'vnc-clipboard'),
  getWindow: () => mainWindow, getSession: () => vncSessionManager?.session });
const rdpClipboard = registerRdpClipboard({ ipcMain, clipboard, dragIcon: APP_ICON,
  getCacheDirectory: () => path.join(app.getPath('sessionData'), 'rdp-clipboard'),
  getWindow: () => mainWindow, getSession: () => rdpSessionManager?.session });
const vncLocalFiles = registerVncFileIpc({ ipcMain, dialog, clipboard,
  getWindow: () => mainWindow, getSession: () => vncSessionManager?.session });
let vncRestoreWindowState = null;
let serverMonitoringRestoreWindowState = null;
let mainWindowFullscreenOwner = null;
let tray;
let isAppQuitting = false;
let pendingSecondInstanceArguments = null;
let desktopStartupReady = false;
let mainWindowLoadPromise = null;
let mcpServer;
let mcpWorkspaceGeneration = 0;
const mcpProjectScopes = new WeakMap();
let mcpRestartTimer = null;
let mcpRestorePromise = null;
let mcpHealthTimer = null;
let mcpClientRendererCache = null;
const activeTerminals = new Map();
const mcpSshConnections = new Map();
const activeFtpSessions = new Map();
const activeFileTransfers = new Map();
const activeVncNetworkSessions = new Map();
const activeTerminalUploads = new Map();
const activeWindowsVpnProfiles = new Map();
let vpnOperation = Promise.resolve();
function serializeVpnOperation(operation) {
  const result = vpnOperation.then(operation);
  vpnOperation = result.catch(() => {});
  return result;
}
const serverMonitoringSessionManager = new ServerMonitoringSessionManager({
  emit: (event) => {
    if (localMode) {
      const link = localSessions.links.get(event.sessionId);
      if (link?.kind === 'server-monitoring' && !link.client.isDestroyed()) link.client.send('server-monitoring:event', event);
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('server-monitoring:event', event);
  },
  connectionStarter: (connection, state) => connectClientWithProjectRoute(
    connection,
    state.project,
    state.connectionConfig,
    { protocol: 'ssh', isCurrent: () => !state.stopped && state.connection === connection }
  )
});
const FIREBASE_AUTH_URL = 'https://identitytoolkit.googleapis.com/v1';
const FIREBASE_TOKEN_URL = 'https://securetoken.googleapis.com/v1/token';
const APP_USER_DATA_PATH = path.join(app.getPath('appData'), 'deployerx');
// Electron stores its Windows credential encryption key in sessionData/Local State.
// Keep this directory across launches so saved credentials remain decryptable.
const SESSION_DATA_PATH = path.join(APP_USER_DATA_PATH, 'session');
app.setPath('userData', APP_USER_DATA_PATH);
app.setPath('sessionData', SESSION_DATA_PATH);
if (process.platform === 'win32') app.setAppUserModelId('com.everythingx.deployerx');
// All collaborating windows must share one authoritative session registry.
// Independent development launches remain available for solo profiles.
const retiredWorkerLaunch = process.argv.includes('--uptime-worker');
function protectedProfile() {
  if (!fsSync.existsSync(path.join(APP_USER_DATA_PATH, 'workspaces.sqlite'))) return false;
  try { return Boolean(JSON.parse(fsSync.readFileSync(path.join(APP_USER_DATA_PATH, STORE_FILE), 'utf8')).localWorkspaces); }
  catch { return true; }
}
const requiresSingleInstanceLock = !retiredWorkerLaunch && (app.isPackaged || protectedProfile());
const hasSingleInstanceLock = !requiresSingleInstanceLock || app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
if (hasSingleInstanceLock) {
  app.on('second-instance', (_event, argv) => openExistingMainWindow(argv));
}
function lockWorkspaceProfile() {
  requireAccess(app.hasSingleInstanceLock() || app.requestSingleInstanceLock(),
    'Use the open DeployerX window to sign in to this local workspace.');
}
let settingsCache = null;
let firebaseConfigCache = null;
let authRefreshPromise = null;
let cloudUnlock = { teamId: '', key: null };
const pendingConfirmations = new Map();
const githubReleaseSource = resolveGitHubReleaseSource();
const updateState = createDefaultUpdateState();
let updaterInitialized = false;
let appUpdates;
let autoUpdateTimer = null;
let updateInstallRequested = false;
let startupFailureHandled = false;

function resolveGitHubReleaseSource(repository = appPackage.repository) {
  const rawUrl = typeof repository === 'string' ? repository : repository?.url;
  const normalized = String(rawUrl || '')
    .trim()
    .replace(/^git\+/, '')
    .replace(/\.git$/i, '');
  const match = normalized.match(/github\.com[/:]([^/]+)\/([^/]+)$/i);
  if (!match) return null;
  const owner = match[1];
  const repo = match[2];
  return {
    owner,
    repo,
    releasesUrl: `https://github.com/${owner}/${repo}/releases`
  };
}

function createDefaultUpdateState() {
  return {
    enabled: false,
    status: 'idle',
    currentVersion: appPackage.version || '0.0.0',
    availableVersion: '',
    downloadedVersion: '',
    releaseName: '',
    releaseDate: '',
    downloadPercent: 0,
    lastCheckedAt: '',
    releasePageUrl: githubReleaseSource?.releasesUrl || '',
    downloadUrl: '',
    message: '',
    error: ''
  };
}

function publicUpdateState() {
  const status = updateState.status || 'idle';
  return {
    ...updateState,
    currentVersion: app.getVersion(),
    releasePageUrl: updateState.releasePageUrl || githubReleaseSource?.releasesUrl || '',
    canCheck: Boolean(updateState.enabled) && !['checking', 'downloading', 'downloaded'].includes(status),
    canInstall: status === 'downloaded'
  };
}

function sendUpdateStateToRenderer() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('app:update-event', publicUpdateState());
}

function syncUpdateState(nextState = {}, notify = true) {
  Object.assign(updateState, nextState, {
    currentVersion: app.getVersion(),
    releasePageUrl: nextState.releasePageUrl || updateState.releasePageUrl || githubReleaseSource?.releasesUrl || ''
  });
  if (notify) sendUpdateStateToRenderer();
  return publicUpdateState();
}

function isPortableWindowsBuild() {
  return process.platform === 'win32' && Boolean(process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR);
}

function parseWindowsProcessList(output) {
  const raw = String(output || '').trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return (Array.isArray(parsed) ? parsed : [parsed]).map((record) => ({
      pid: Number(record?.pid ?? record?.ProcessId ?? 0),
      parentPid: Number(record?.parentPid ?? record?.ParentProcessId ?? 0),
      name: String(record?.name ?? record?.Name ?? '').trim(),
      executablePath: String(record?.executablePath ?? record?.ExecutablePath ?? '').trim(),
      commandLine: String(record?.commandLine ?? record?.CommandLine ?? '').trim()
    }));
  } catch {
    return [];
  }
}

async function listWindowsDeployerXProcesses() {
  if (process.platform !== 'win32') return [];
  const script = [
    '$ErrorActionPreference = "Stop"',
    `$records = Get-CimInstance Win32_Process -Filter "Name = 'DeployerX.exe' OR Name = 'electron.exe'" | Select-Object ProcessId, ParentProcessId, Name, ExecutablePath, CommandLine`,
    '$records | ConvertTo-Json -Compress'
  ].join('; ');
  try {
    const { stdout } = await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      script
    ], { windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024 });
    return parseWindowsProcessList(stdout);
  } catch (error) {
    console.warn(`[process-lifecycle] Could not inspect running DeployerX processes: ${String(error?.message || error)}`);
    return [];
  }
}

async function terminateWindowsProcessTreeElevated(pid) {
  const processId = Number(pid || 0);
  const script = [
    `$result = Start-Process -FilePath "$env:SystemRoot\\System32\\taskkill.exe" -ArgumentList @('/PID','${processId}','/T','/F') -Verb RunAs -WindowStyle Hidden -Wait -PassThru`,
    'exit $result.ExitCode'
  ].join('; ');
  await execFileAsync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    script
  ], { windowsHide: true, timeout: 60000, maxBuffer: 1024 * 1024 });
  return true;
}

async function terminateProcessTree(pid, { allowElevation = false } = {}) {
  const processId = Number(pid || 0);
  if (!Number.isInteger(processId) || processId <= 0 || processId === process.pid) return false;
  if (process.platform === 'win32') {
    try {
      await execFileAsync('taskkill.exe', ['/PID', String(processId), '/T', '/F'], {
        windowsHide: true,
        timeout: 8000,
        maxBuffer: 1024 * 1024
      });
      return true;
    } catch (error) {
      const failure = String(error?.stderr || error?.message || error);
      // A process may have exited between inspection and taskkill. Treat that
      // race as successful cleanup so a stale PID cannot block startup.
      if (/not found|no running instance|does not exist|cannot find/i.test(failure)) return true;
      if (allowElevation && /access is denied/i.test(failure)) {
        try {
          return await terminateWindowsProcessTreeElevated(processId);
        } catch (elevatedError) {
          console.warn(`[process-lifecycle] Administrator cleanup was declined or failed for process ${processId}: ${String(elevatedError?.message || elevatedError)}`);
          return false;
        }
      }
      console.warn(`[process-lifecycle] Could not stop process ${processId}: ${String(error?.message || error)}`);
      return false;
    }
  }
  try {
    process.kill(processId, 'SIGTERM');
    return true;
  } catch {
    return false;
  }
}

async function cleanupDeployerXProcesses({ includeCurrentExecutable = false, allowElevation = false } = {}) {
  const records = await listWindowsDeployerXProcesses();
  const stale = selectDeployerXProcesses(records, {
    currentPid: process.pid,
    currentExecutablePath: process.execPath,
    includeCurrentExecutable
  });
  const stopped = [];
  for (const record of stale) {
    if (await terminateProcessTree(record.pid, { allowElevation })) stopped.push(record.pid);
  }
  if (stopped.length) console.info(`[process-lifecycle] Stopped ${stopped.length} stale DeployerX process(es).`);
  return stopped;
}

async function prepareForUpdateInstall() {
  await cleanupDeployerXProcesses({ includeCurrentExecutable: true, allowElevation: true }).catch(() => {});
}

async function handleApplicationStartupFailure(error) {
  if (startupFailureHandled) return;
  startupFailureHandled = true;
  isAppQuitting = true;
  console.error(`[startup] DeployerX could not start: ${String(error?.stack || error?.message || error)}`);
  await cleanupDeployerXProcesses({ includeCurrentExecutable: true, allowElevation: true }).catch(() => {});
  if (app.isReady()) app.quit();
}

function markUpdaterUnavailable(status, message) {
  return syncUpdateState({
    enabled: false,
    status,
    availableVersion: '',
    downloadedVersion: '',
    releaseName: '',
    releaseDate: '',
    downloadPercent: 0,
    downloadUrl: '',
    message,
    error: ''
  });
}

async function checkForAppUpdates({ manual = false } = {}) {
  if (!updaterInitialized) initializeAutoUpdater();
  await appUpdates?.check(manual);
  return publicUpdateState();
}

function scheduleAutoUpdateChecks() {
  const check = () => checkForAppUpdates().catch(error => console.warn('[updates]', error.message));
  autoUpdateTimer = setTimeout(() => {
    check();
    autoUpdateTimer = setInterval(check, AUTO_UPDATE_INTERVAL_MS);
  }, AUTO_UPDATE_CHECK_DELAY_MS);
  app.on('browser-window-focus', (_event, window) => {
    if (window === mainWindow && Date.now() - Date.parse(updateState.lastCheckedAt) > 30000) check();
  });
}

function initializeAutoUpdater() {
  if (updaterInitialized) {
    sendUpdateStateToRenderer();
    return;
  }
  updaterInitialized = true;

  if (!githubReleaseSource) {
    markUpdaterUnavailable('unconfigured', 'GitHub release tracking is not configured for this app yet.');
    return;
  }

  if (!app.isPackaged) {
    markUpdaterUnavailable('development', 'Auto updates are available in packaged builds. Use a packaged setup build to test release tracking.');
    return;
  }

  if (process.platform !== 'win32') {
    markUpdaterUnavailable('unsupported', 'Automatic updates are enabled for the Windows setup build only.');
    return;
  }

  if (isPortableWindowsBuild()) {
    markUpdaterUnavailable('portable', 'Portable builds cannot install updates automatically. Open GitHub releases to download the latest setup build.');
    return;
  }

  appUpdates = createAppUpdates({
    updater: autoUpdater,
    version: app.getVersion(),
    releasesUrl: githubReleaseSource.releasesUrl,
    pendingFile: path.join(app.getPath('userData'), 'pending-update.json'),
    publish: syncUpdateState
  });
  // Check/download failures reject their own promises. The Windows installer
  // reports launch errors via the event instead of returning a promise.
  autoUpdater.on('error', error => {
    if (updateInstallRequested) handleUpdateInstallFailure(error);
  });
  scheduleAutoUpdateChecks();
}

function requestInAppConfirmation({ message, detail = '', confirmLabel = 'Confirm', importPreview, identity }, signal) {
  if (!mainWindow || mainWindow.isDestroyed() || signal?.aborted) return Promise.resolve(false);

  const sender = mainWindow.webContents;
  const id = crypto.randomUUID();
  return new Promise((resolve) => {
    function finish(confirmed) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', expire);
      sender.off('destroyed', expire);
      pendingConfirmations.delete(id);
      resolve(confirmed);
    }
    function expire() {
      finish(false);
      if (!sender.isDestroyed()) sender.send('ui:confirm-expired', id);
    }
    const timer = setTimeout(expire, 120000);
    sender.once('destroyed', expire);
    signal?.addEventListener('abort', expire, { once: true });
    pendingConfirmations.set(id, { finish, sender, certificate: Boolean(identity) });

    try {
      sender.send('ui:confirm-request', { id, message, detail, confirmLabel, importPreview, identity });
    } catch {
      finish(false);
    }
  });
}

function finishConfirmation(event, payload = {}, certificate = false) {
  const pending = pendingConfirmations.get(payload.id);
  if (!pending || pending.sender !== event.sender || pending.certificate !== certificate) return false;

  pending.finish(payload.confirmed === true);
  return true;
}

ipcMain.handle('ui:confirm-response', (event, payload) => finishConfirmation(event, payload));
// Use the session-scoped RDP channel so a desktop user cannot answer owner-only import prompts.
ipcMain.handle('rdp:confirm-certificate', (event, payload) => finishConfirmation(event, payload, true));

function getStorePath() {
  return path.join(app.getPath('userData'), STORE_FILE);
}

function getSettingsPath() {
  return path.join(app.getPath('userData'), SETTINGS_FILE);
}

function getMcpTokenPath() {
  return path.join(app.getPath('userData'), MCP_TOKEN_FILE);
}

function getUserFirebaseConfigPath() {
  return path.join(app.getPath('userData'), 'firebase.config.json');
}

function isMcpAutostartMode() {
  return process.argv.includes(MCP_AUTOSTART_ARGUMENT);
}

function defaultSettings() {
  return {
    setupComplete: false,
    mode: '',
    themeId: '',
    activeTeamId: '',
    activeTeamName: '',
    activeTeamUid: '',
    auth: null,
    cloudWorkspaceCache: null,
    cloudWorkspaceCaches: {},
    mcpIntegration: null,
    projectLocalSettings: {},
  };
}

function readThemePreferenceSync() {
  try {
    const raw = fsSync.readFileSync(getSettingsPath(), 'utf8');
    const settings = JSON.parse(raw);
    return typeof settings?.themeId === 'string' ? settings.themeId : '';
  } catch {
    return '';
  }
}

function applyWindowTheme(themeId) {
  const preference = themePreferenceId(themeId);
  nativeTheme.themeSource = preference ? THEMES[preference].scheme : 'system';
  return THEMES[resolveThemeId(preference, nativeTheme.shouldUseDarkColors)];
}

function updateWindowColors(theme) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setBackgroundColor(theme.terminal.background);
  if (process.platform === 'win32') mainWindow.setTitleBarOverlay(theme.titleBar);
}

async function writeThemePreference(themeId) {
  if (!isThemeId(themeId)) return false;
  updateWindowColors(applyWindowTheme(themeId));
  const settings = await readSettings();
  await writeSettings({ ...settings, themeId });
  return true;
}

function normalizeProjectLocalSettings(projectLocalSettings = {}) {
  return {
    ftpLocalPath: String(projectLocalSettings?.ftpLocalPath || '').trim()
  };
}

function normalizeStoredProject(project = {}) {
  const normalized = normalizeProjectImport(project);
  delete normalized.uptimeMonitors;
  return normalized;
}

function projectLocalSettingsMap(settings = {}) {
  if (!settings?.projectLocalSettings || typeof settings.projectLocalSettings !== 'object') return {};

  return Object.fromEntries(
    Object.entries(settings.projectLocalSettings).map(([projectId, value]) => [
      String(projectId || '').trim(),
      normalizeProjectLocalSettings(value)
    ])
  );
}

async function projectPreferenceKey(settings, id) {
  if (settings.mode === 'offline' || localMode) return id;
  const member = await ensureActiveWorkspacePermission('server.view');
  ensureWorkspaceServerAllowed(member, id);
  return JSON.stringify([member.uid, settings.activeTeamId, id]);
}

async function getProjectLocalSettings(projectId) {
  const id = String(projectId || '').trim();
  if (!id) return normalizeProjectLocalSettings();
  const settings = await readSettings();
  return normalizeProjectLocalSettings(projectLocalSettingsMap(settings)[await projectPreferenceKey(settings, id)]);
}

async function setProjectLocalSettings(projectId, nextSettings = {}) {
  if (!projectId) return normalizeProjectLocalSettings();
  const settings = await readSettings();
  const normalized = normalizeProjectLocalSettings(nextSettings);
  const id = await projectPreferenceKey(settings, String(projectId).trim());
  const projectLocalSettings = projectLocalSettingsMap(settings);

  if (normalized.ftpLocalPath) projectLocalSettings[id] = normalized;
  else delete projectLocalSettings[id];

  await writeSettings({
    ...settings,
    projectLocalSettings
  });

  return normalizeProjectLocalSettings(projectLocalSettings[id]);
}

async function deleteProjectLocalSettings(projectId) {
  if (!projectId) return false;
  const settings = await readSettings();
  const id = await projectPreferenceKey(settings, String(projectId).trim());
  const projectLocalSettings = projectLocalSettingsMap(settings);
  if (!Object.prototype.hasOwnProperty.call(projectLocalSettings, id)) return false;
  delete projectLocalSettings[id];
  await writeSettings({
    ...settings,
    projectLocalSettings
  });
  return true;
}

async function readSettings() {

  const settingsPath = getSettingsPath();
  try {
    const raw = await fs.readFile(settingsPath, 'utf8');
    settingsCache = {
      ...defaultSettings(),
      ...JSON.parse(raw)
    };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    settingsCache = defaultSettings();
  }

  return structuredClone(settingsCache);
}

async function writeSettings(nextSettings) {

  settingsCache = {
    ...defaultSettings(),
    ...nextSettings
  };
  const next = settingsCache;
  const temporaryPath = getSettingsPath() + '.' + crypto.randomUUID() + '.tmp';
  try {
    await fs.writeFile(temporaryPath, JSON.stringify(next, null, 2), { mode: 0o600 });

    await fs.rename(temporaryPath, getSettingsPath());
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
  return structuredClone(next);
}

async function saveFirebaseConfig(config) {
  const normalized = assertFirebaseConfig(config);
  if (!normalized.authDomain) normalized.authDomain = `${normalized.projectId}.firebaseapp.com`;
  await fs.writeFile(getUserFirebaseConfigPath(), JSON.stringify(normalized, null, 2));
  firebaseConfigCache = null;
  return firebaseConfigStatus();
}

async function ensureStore() {
  const storePath = getStorePath();
  try {
    await fs.access(storePath);
  } catch {
    await fs.writeFile(storePath, JSON.stringify({ projects: [] }, null, 2));
  }
}

async function readStore({ migrating = false } = {}) {
  await ensureStore();
  const raw = await fs.readFile(getStorePath(), 'utf8');
  const data = JSON.parse(raw);
  if (data.localWorkspaces || localService?.enabled) throw new Error('Sign in to your local workspace to access these hosts.');
  // Preserve unrelated data from older stores when saving server changes.
  return {
    ...data,
    ...(migrating ? { migrationDigest: crypto.createHash('sha256').update(raw).digest('hex') } : {}),
    projects: Array.isArray(data.projects) ? data.projects.map(normalizeStoredProject) : []
  };
}

let offlineWrites = 0;
async function writeStore(data) {
  if (localService?.enabled || enablingLocal) throw new Error('Local access changed. Reopen the workspace.');
  offlineWrites++;
  try { await fs.writeFile(getStorePath(), JSON.stringify(data, null, 2)); }
  finally { offlineWrites--; }
}

// Only retire the exact plaintext file copied by the committed transaction.
// A crash before the rename leaves a receipt for the next launch to finish.
function finishLocalMigration() {
  const receipt = localService.db.prepare('SELECT digest FROM legacy_migration').get();
  if (!receipt) return;
  const file = getStorePath();
  const raw = fsSync.readFileSync(file, 'utf8');
  const original = JSON.parse(raw);
  if (!original.localWorkspaces) {
    requireAccess(crypto.createHash('sha256').update(raw).digest('hex') === receipt.digest,
      'The original host file changed during setup. It has been left untouched.');
    const pending = file + '.' + crypto.randomUUID() + '.tmp';
    try {
      fsSync.writeFileSync(pending, JSON.stringify({ ...original, projects: [], localWorkspaces: true }, null, 2),
        { flag: 'wx', mode: 0o600, flush: true });
      fsSync.renameSync(pending, file);
    } finally {
      fsSync.rmSync(pending, { force: true });
    }
  }
  localService.db.prepare('DELETE FROM legacy_migration WHERE digest=?').run(receipt.digest);
}

function nowIso() {
  return new Date().toISOString();
}

function createId(prefix = '') {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return prefix ? `${prefix}-${id}` : id;
}

function emailKey(email) {
  return String(email || '').trim().toLowerCase();
}

function publicSession(auth) {
  if (!auth) return null;
  return {
    uid: auth.uid,
    email: auth.email,
    displayName: auth.displayName || '',
    emailVerified: Boolean(auth.emailVerified),
    provider: auth.provider || ''
  };
}

function authSessionChanged(currentAuth, nextAuth) {
  const fields = ['uid', 'email', 'displayName', 'idToken', 'refreshToken', 'expiresAt', 'emailVerified', 'provider'];
  return fields.some((field) => currentAuth?.[field] !== nextAuth?.[field]);
}

async function loadFirebaseConfig({ refresh = false } = {}) {
  if (!refresh && firebaseConfigCache !== null) return firebaseConfigCache;

  const envConfig =
    process.env.FIREBASE_API_KEY && process.env.FIREBASE_PROJECT_ID
      ? sanitizeFirebaseConfigForRuntime({
          apiKey: process.env.FIREBASE_API_KEY,
          authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
          projectId: process.env.FIREBASE_PROJECT_ID,
          googleClientId: process.env.FIREBASE_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '',
          googleClientSecret: process.env.FIREBASE_GOOGLE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '',
          googleRedirectUri: process.env.FIREBASE_GOOGLE_REDIRECT_URI || ''
        })
      : null;
  if (envConfig) {
    firebaseConfigCache = { ...envConfig, source: 'environment' };
    return firebaseConfigCache;
  }

  const candidatePaths = [
    path.join(app.getAppPath(), 'firebase.config.json'),
    path.join(app.getAppPath(), '..', 'firebase.config.json'),
    path.join(__dirname, 'firebase.config.json'),
    path.join(path.dirname(app.getPath('exe')), 'firebase.config.json'),
    path.join(app.getPath('userData'), 'firebase.config.json')
  ];

  for (const configPath of candidatePaths) {
    try {
      const parsed = JSON.parse(await fs.readFile(configPath, 'utf8'));
      const config = sanitizeFirebaseConfigForRuntime(parsed);
      if (config) {
        firebaseConfigCache = {
          ...config,
          source: configPath
        };
        return firebaseConfigCache;
      }
    } catch {
      // Config is optional; setup UI will explain when it is missing.
    }
  }

  firebaseConfigCache = null;
  return firebaseConfigCache;
}

async function firebaseConfigStatus() {
  const config = await loadFirebaseConfig({ refresh: true });
  const validation = config ? validateFirebaseConfig(config, { requireGoogle: true }) : null;
  return {
    configured: Boolean(config?.apiKey && config?.projectId),
    googleConfigured: Boolean(validation?.valid),
    projectId: config?.projectId || '',
    source: config?.source || ''
  };
}

function requireFirebaseConfig(config) {
  if (!config?.apiKey || !config?.projectId) {
    throw new Error('Firebase Web config is missing. Add firebase.config.json with apiKey and projectId.');
  }
}

function firebaseErrorMessage(errorBody) {
  const firstArrayError = Array.isArray(errorBody)
    ? errorBody.find((item) => item?.error)?.error
    : null;
  const message =
    firstArrayError?.message ||
    firstArrayError?.status ||
    errorBody?.error_description ||
    errorBody?.error?.message ||
    errorBody?.error ||
    errorBody?.raw ||
    '';
  const normalized = String(message).replace(/_/g, ' ').toLowerCase();
  if (normalized.includes('email exists')) return 'An account already exists for this email.';
  if (normalized.includes('invalid login credentials') || normalized.includes('invalid password')) return 'Invalid email or password.';
  if (normalized.includes('email not found')) return 'No account was found for this email.';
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
  if (normalized.includes('operation not allowed')) {
    return 'Email and password sign-in is not enabled for this app.';
  }
  if (normalized.includes('expired oob code') || normalized.includes('invalid oob code')) {
    return 'That link is no longer valid. Request a new one and try again.';
  }
  if (normalized.includes('token expired') || normalized.includes('invalid id token')) {
    return 'Your session expired. Please sign in again.';
  }
  if (normalized.includes('api key')) return 'Firebase configuration is invalid. Check the app configuration and try again.';
  if (normalized.includes('client secret') || normalized.includes('client authentication')) {
    return 'Google rejected the token exchange. Add googleClientSecret to firebase.config.json for this Web OAuth client, or switch to a Desktop OAuth client.';
  }
  if (normalized.includes('cloud firestore api has not been used') || normalized.includes('firestore.googleapis.com')) {
    return 'Cloud Firestore is not enabled for this Firebase project. Open Firebase Console > Firestore Database, create a database, then retry after a few minutes.';
  }
  if (normalized.includes('permission denied') || normalized.includes('missing or insufficient permissions')) {
    return 'Firestore permissions are blocking cloud data. Deploy the included firestore.rules to this Firebase project, then try again.';
  }
  return message ? 'Firebase request failed. Please try again.' : 'Firebase request failed.';
}

function errorDetails(error) {
  const firstArrayError = Array.isArray(error?.body)
    ? error.body.find((item) => item?.error)?.error
    : null;

  return [
    error?.message,
    firstArrayError?.message,
    firstArrayError?.status,
    error?.body?.error_description,
    error?.body?.error?.message,
    error?.body?.error?.status,
    error?.body?.error,
    error?.body?.raw
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/_/g, ' ')
    .toLowerCase();
}

function isRecoverableCloudDataError(error) {
  const details = errorDetails(error);

  return (
    error?.status === 403 ||
    error?.status === 429 ||
    details.includes('missing or insufficient permissions') ||
    details.includes('permission denied') ||
    details.includes('cloud firestore api has not been used') ||
    details.includes('firestore.googleapis.com') ||
    details.includes('firebase web config is missing') ||
    details.includes('firebase web config must include') ||
    details.includes('resource exhausted') ||
    details.includes('quota exceeded') ||
    details.includes('too many requests')
  );
}

function normalizeWorkspaceRole(role, { allowOwner = false } = {}) {
  const normalized = String(role || '').trim().toLowerCase();
  if (allowOwner && normalized === 'owner') return 'owner';
  return normalized === 'admin' ? 'admin' : 'member';
}

async function readJsonResponse(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function fetchJson(url, options = {}) {
  return firestoreQuotaGuard.request(url, () => fetchJsonRequest(url, options));
}

async function fetchJsonRequest(url, options = {}) {
  const response = await fetch(url, options);
  const body = await readJsonResponse(response);
  if (!response.ok) {
    const error = new Error(firebaseErrorMessage(body));
    error.status = response.status;
    error.body = body;
    const retryAfter = response.headers?.get('retry-after');
    if (retryAfter) {
      const seconds = Number(retryAfter);
      error.retryAfterMs = Number.isFinite(seconds)
        ? Math.max(0, seconds * 1000)
        : Math.max(0, Date.parse(retryAfter) - Date.now()) || 0;
    }
    throw error;
  }
  return body;
}

async function firebaseAuthRequest(action, payload) {
  const config = await loadFirebaseConfig();
  requireFirebaseConfig(config);
  return fetchJson(`${FIREBASE_AUTH_URL}/${action}?key=${encodeURIComponent(config.apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

async function tryFirebaseHostingConfig(projectId) {
  if (!projectId) return null;
  const candidates = [
    `https://${projectId}.firebaseapp.com/__/firebase/init.json`,
    `https://${projectId}.web.app/__/firebase/init.json`
  ];
  for (const url of candidates) {
    try {
      const config = await fetchJson(url);
      if (config?.apiKey && config?.projectId) return config;
    } catch {
      // Hosting init config is optional and only works when Firebase Hosting is configured.
    }
  }
  return null;
}

function parseFirebaseConfigJson(parsed) {
  if (parsed?.apiKey && (parsed.projectId || parsed.project_id)) {
    return {
      apiKey: parsed.apiKey,
      authDomain: parsed.authDomain || '',
      projectId: parsed.projectId || parsed.project_id,
      googleClientId: parsed.googleClientId || parsed.googleOAuthClientId || '',
      googleClientSecret: parsed.googleClientSecret || parsed.googleOAuthClientSecret || '',
      googleRedirectUri: parsed.googleRedirectUri || ''
    };
  }

  if (parsed?.project_id && parsed?.client_email && parsed?.private_key) {
    return {
      adminProjectId: parsed.project_id
    };
  }

  return null;
}

function normalizeAuthSession(payload, displayName = '') {
  const expiresIn = Number(payload.expiresIn || 3600);
  return {
    uid: payload.localId || payload.user_id,
    email: payload.email || '',
    displayName,
    idToken: payload.idToken,
    refreshToken: payload.refreshToken,
    expiresAt: Date.now() + expiresIn * 1000 - 60000,
    emailVerified: Boolean(payload.emailVerified),
    provider: signInProvider(payload.idToken) || payload.providerId || payload.provider || ''
  };
}

function base64Url(buffer) {
  return Buffer.from(buffer)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();

  // Browsers retain the foreground after an external OAuth flow on Windows.
  // Briefly raising the window makes the completed sign-in visible immediately.
  if (process.platform === 'win32') mainWindow.setAlwaysOnTop(true);
  mainWindow.show();
  mainWindow.focus();

  if (process.platform === 'win32') {
    setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.setAlwaysOnTop(false);
      mainWindow.focus();
    }, 250);
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    if (isMcpAutostartMode()) createTray();
    return;
  }
  if (isMcpAutostartMode()) createTray();
  if (process.platform === 'darwin') app.dock?.show();
  focusMainWindow();
}

function openExistingMainWindow(argv = []) {
  if (argv.includes(MCP_AUTOSTART_ARGUMENT)) return;
  if (!desktopStartupReady) {
    pendingSecondInstanceArguments = argv;
    return;
  }

  showMainWindow();
}

function createTray() {
  if (tray && !tray.isDestroyed()) return;

  tray = new Tray(APP_ICON);
  tray.setToolTip('DeployerX - running in the background');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open DeployerX', click: showMainWindow },
    { type: 'separator' },
    {
      label: 'Quit DeployerX',
      click: () => {
        isAppQuitting = true;
        app.quit();
      }
    }
  ]));
  tray.on('click', showMainWindow);
  tray.on('double-click', showMainWindow);
}

function googleLoginResultHtml({
  tone = 'success',
  eyebrow = 'Google sign in',
  title,
  message,
  detail,
  autoClose = false
}) {
  const logoDataUrl = `data:image/png;base64,${fsSync.readFileSync(path.join(__dirname, '..', 'assets', 'deployerx-logo.png')).toString('base64')}`;
  const fontDataUrl = `data:font/ttf;base64,${fsSync.readFileSync(path.join(__dirname, 'assets', 'fonts', 'Figtree-Variable.ttf')).toString('base64')}`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>${title} | DeployerX</title>
    <style>
      :root {
        color-scheme: light;
        --page: #f4f6f8;
        --surface: #ffffff;
        --surface-muted: #f7f9fa;
        --ink: #18201f;
        --muted: #687472;
        --line: #dce3e1;
        --brand: #167d68;
        --brand-strong: #0d6554;
        --brand-soft: #e6f4f0;
        --accent: #2874c6;
        --shadow: 0 24px 70px rgba(22, 43, 39, 0.12);
      }
      @media (prefers-color-scheme: dark) {
        :root {
          color-scheme: dark;
          --page: #1a1a1a;
          --surface: #202020;
          --surface-muted: #2a2a29;
          --ink: #fcfcfb;
          --muted: #b3b2ad;
          --line: #343432;
          --brand: #f5f4f0;
          --brand-strong: #f5f4f0;
          --brand-soft: #343432;
          --accent: #deddd7;
          --shadow: 0 24px 70px rgba(0, 0, 0, 0.32);
        }
      }
      * { box-sizing: border-box; }
      @font-face {
        font-family: "Figtree";
        font-weight: 300 900;
        font-display: swap;
        src: url("${fontDataUrl}") format("truetype");
      }
      body {
        margin: 0;
        min-height: 100vh;
        color: var(--ink);
        background-color: var(--page);
        background-image:
          linear-gradient(var(--line) 1px, transparent 1px),
          linear-gradient(90deg, var(--line) 1px, transparent 1px);
        background-size: 42px 42px;
        font-family: "Figtree", "Segoe UI", sans-serif;
      }
      body::before {
        content: '';
        position: fixed;
        inset: 0;
        pointer-events: none;
        background: rgba(244, 246, 248, 0.82);
      }
      @media (prefers-color-scheme: dark) {
        body::before { background: rgba(26, 26, 26, 0.86); }
      }
      .shell {
        position: relative;
        z-index: 1;
        min-height: 100vh;
        display: grid;
        grid-template-rows: auto 1fr auto;
        padding: 28px clamp(22px, 5vw, 72px);
      }
      .brand {
        display: inline-flex;
        align-items: center;
        gap: 11px;
        width: max-content;
        color: var(--ink);
        font-size: 16px;
        font-weight: 750;
      }
      .brand-mark {
        width: 34px;
        height: 34px;
        border-radius: 7px;
        object-fit: contain;
      }
      main {
        display: grid;
        place-items: center;
        padding: 48px 0;
      }
      .result {
        width: min(560px, 100%);
        overflow: hidden;
        border: 1px solid var(--line);
        border-radius: 8px;
        background: var(--surface);
        box-shadow: var(--shadow);
      }
      .result-bar { height: 4px; background: var(--brand); }
      .result[data-tone="cancelled"] .result-bar { background: #d99a2b; }
      .result[data-tone="error"] .result-bar { background: #d85f5f; }
      .content { padding: clamp(30px, 7vw, 48px); }
      .status-icon {
        position: relative;
        width: 52px;
        height: 52px;
        margin-bottom: 28px;
        border: 1px solid color-mix(in srgb, var(--brand) 35%, var(--line));
        border-radius: 50%;
        background: var(--brand-soft);
      }
      .status-icon::before,
      .status-icon::after {
        content: '';
        position: absolute;
        background: var(--brand);
        border-radius: 2px;
      }
      .status-icon::before {
        width: 10px;
        height: 3px;
        left: 14px;
        top: 27px;
        transform: rotate(45deg);
      }
      .status-icon::after {
        width: 22px;
        height: 3px;
        left: 21px;
        top: 23px;
        transform: rotate(-45deg);
      }
      [data-tone="cancelled"] .status-icon {
        border-color: #e7c783;
        background: #fff6df;
      }
      [data-tone="cancelled"] .status-icon::before,
      [data-tone="cancelled"] .status-icon::after {
        width: 20px;
        height: 3px;
        left: 15px;
        top: 24px;
        background: #a86800;
      }
      [data-tone="cancelled"] .status-icon::before { transform: rotate(45deg); }
      [data-tone="cancelled"] .status-icon::after { transform: rotate(-45deg); }
      [data-tone="error"] .status-icon {
        border-color: #e6aaaa;
        background: #fff0f0;
      }
      [data-tone="error"] .status-icon::before {
        width: 3px;
        height: 17px;
        left: 24px;
        top: 12px;
        background: #b53b3b;
        transform: none;
      }
      [data-tone="error"] .status-icon::after {
        width: 4px;
        height: 4px;
        left: 23.5px;
        top: 34px;
        background: #b53b3b;
        transform: none;
      }
      @media (prefers-color-scheme: dark) {
        [data-tone="cancelled"] .status-icon { border-color: #72591e; background: #382e16; }
        [data-tone="cancelled"] .status-icon::before,
        [data-tone="cancelled"] .status-icon::after { background: #efbd55; }
        [data-tone="error"] .status-icon { border-color: #713a3a; background: #3a2020; }
        [data-tone="error"] .status-icon::before,
        [data-tone="error"] .status-icon::after { background: #ef8585; }
      }
      .eyebrow {
        margin: 0 0 10px;
        color: var(--brand);
        font-size: 12px;
        font-weight: 750;
        letter-spacing: 0;
        text-transform: uppercase;
      }
      h1 {
        margin: 0;
        font-size: clamp(27px, 5vw, 36px);
        line-height: 1.18;
        letter-spacing: 0;
      }
      .message {
        margin: 16px 0 0;
        color: var(--muted);
        font-size: 16px;
        line-height: 1.65;
      }
      .detail {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        margin: 28px 0 0;
        padding: 14px 16px;
        border: 1px solid var(--line);
        border-radius: 6px;
        color: var(--muted);
        background: var(--surface-muted);
        font-size: 13px;
        line-height: 1.5;
      }
      .detail-dot {
        flex: 0 0 auto;
        width: 7px;
        height: 7px;
        margin-top: 6px;
        border-radius: 50%;
        background: var(--accent);
      }
      .actions {
        display: flex;
        align-items: center;
        gap: 14px;
        margin-top: 30px;
      }
      button {
        min-height: 42px;
        padding: 0 18px;
        border: 1px solid var(--brand-strong);
        border-radius: 6px;
        color: var(--surface);
        background: var(--brand-strong);
        font: inherit;
        font-size: 14px;
        font-weight: 700;
        cursor: pointer;
      }
      button:hover { filter: brightness(1.08); }
      button:focus-visible { outline: 3px solid color-mix(in srgb, var(--brand) 28%, transparent); outline-offset: 3px; }
      .hint { color: var(--muted); font-size: 12px; line-height: 1.4; }
      footer {
        display: flex;
        justify-content: space-between;
        gap: 20px;
        color: var(--muted);
        font-size: 12px;
      }
      footer strong { color: var(--ink); font-weight: 650; }
      @media (max-width: 560px) {
        .shell { padding: 20px; }
        main { padding: 34px 0; }
        .content { padding: 30px 24px; }
        .actions { align-items: stretch; flex-direction: column; }
        footer { flex-direction: column; gap: 6px; }
      }
      @media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto !important; } }
    </style>
  </head>
  <body>
    <div class="shell">
      <header class="brand"><img class="brand-mark" src="${logoDataUrl}" alt="DeployerX logo">DeployerX</header>
      <main>
        <section class="result" data-tone="${tone}" aria-labelledby="result-title">
          <div class="result-bar"></div>
          <div class="content">
            <div class="status-icon" aria-hidden="true"></div>
            <p class="eyebrow">${eyebrow}</p>
            <h1 id="result-title">${title}</h1>
            <p class="message">${message}</p>
            <div class="detail"><span class="detail-dot"></span><span>${detail}</span></div>
            <div class="actions">
              <button id="close-window" type="button">Close this tab</button>
              <span class="hint" id="close-hint">Your DeployerX window remains open.</span>
            </div>
          </div>
        </section>
      </main>
      <footer><span><strong>Local authentication callback</strong></span><span>No credentials are displayed on this page.</span></footer>
    </div>
    <script>
      const closeButton = document.getElementById('close-window');
      const closeHint = document.getElementById('close-hint');
      const closeWindow = () => {
        window.close();
        window.setTimeout(() => {
          closeHint.textContent = 'You can now close this browser tab manually.';
          closeButton.textContent = 'Ready to close';
          closeButton.disabled = true;
        }, 250);
      };
      closeButton.addEventListener('click', closeWindow);
      ${autoClose ? "window.setTimeout(closeWindow, 900);" : ''}
    </script>
  </body>
</html>`;
}

function listen(server, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => resolve(server.address()));
  });
}

let cancelPendingGoogleLogin = null;

async function requestGoogleTokens(config) {
  config = assertFirebaseConfig(config, { requireGoogle: true });

  const state = base64Url(crypto.randomBytes(18));
  const verifier = base64Url(crypto.randomBytes(48));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  let settled = false;

  const redirectUri = config.googleRedirectUri || 'http://127.0.0.1:42813/oauth/google';
  const redirectUrl = new URL(redirectUri);
  if (redirectUrl.hostname !== '127.0.0.1' && redirectUrl.hostname !== 'localhost') {
    throw new Error('Google redirect URI must use localhost or 127.0.0.1 for desktop sign-in.');
  }
  const server = http.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(redirectUrl.port || 80), redirectUrl.hostname, () => resolve());
  });

  let code;
  try {
    code = await new Promise((resolve, reject) => {
      let timeout = null;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        if (timeout) clearTimeout(timeout);
        server.close();
        if (error) reject(error);
        else resolve(value);
      };
      cancelPendingGoogleLogin = () => {
        if (settled) return false;
        finish(new Error('Google sign-in canceled.'));
        return true;
      };

    server.on('request', (request, response) => {
      const url = new URL(request.url || '/', redirectUri);
      if (url.pathname !== '/oauth/google') {
        response.writeHead(404);
        response.end('Not found');
        return;
      }

      if (url.searchParams.get('state') !== state) {
        response.writeHead(400, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        response.end(googleLoginResultHtml({
          tone: 'error',
          eyebrow: 'Security check',
          title: 'Sign-in could not be verified',
          message: 'DeployerX stopped this sign-in attempt because the security response did not match.',
          detail: 'Return to DeployerX and start Google sign in again. Nothing was changed in your workspace.'
        }));
        finish(new Error('Google sign-in state did not match.'));
        return;
      }

      const error = url.searchParams.get('error');
      if (error) {
        response.writeHead(400, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        response.end(googleLoginResultHtml({
          tone: 'cancelled',
          title: 'Google sign-in was canceled',
          message: 'No account was connected, and your DeployerX workspace has not been changed.',
          detail: 'Close this tab to return to DeployerX. You can try again whenever you are ready.'
        }));
        finish(new Error(`Google sign-in failed: ${error}`));
        return;
      }

      const authCode = url.searchParams.get('code');
      if (!authCode) {
        response.writeHead(400, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        response.end(googleLoginResultHtml({
          tone: 'error',
          title: 'Sign-in was not completed',
          message: 'Google did not return the authorization needed to connect your account.',
          detail: 'Return to DeployerX and try again. If the issue continues, check the Google OAuth configuration.'
        }));
        finish(new Error('Google sign-in did not return an authorization code.'));
        return;
      }
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      response.end(googleLoginResultHtml({
        title: 'You are signed in',
        message: 'Google authentication is complete. DeployerX is finishing the connection in your app.',
        detail: 'This tab will close automatically. You can also close it now and continue in DeployerX.',
        autoClose: true
      }));
      finish(null, authCode);
    });

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', config.googleClientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('prompt', 'select_account');

      timeout = setTimeout(() => finish(new Error('Google sign-in timed out. Please try again.')), 180000);
      shell.openExternal(authUrl.toString()).catch(finish);
    });
  } finally {
    cancelPendingGoogleLogin = null;
  }

  const tokenBody = new URLSearchParams({
    code,
    client_id: config.googleClientId,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  });
  if (config.googleClientSecret) {
    tokenBody.set('client_secret', config.googleClientSecret);
  }

  return fetchJson('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString()
  });
}

async function signInWithGoogle() {
  const config = await loadFirebaseConfig();
  requireFirebaseConfig(config);
  const googleTokens = await requestGoogleTokens(config);
  const credential =
    googleTokens.id_token
      ? `id_token=${encodeURIComponent(googleTokens.id_token)}&providerId=google.com`
      : `access_token=${encodeURIComponent(googleTokens.access_token)}&providerId=google.com`;

  const firebaseAuth = await firebaseAuthRequest('accounts:signInWithIdp', {
    postBody: credential,
    requestUri: 'http://localhost',
    returnIdpCredential: true,
    returnSecureToken: true
  });

  return normalizeAuthSession(firebaseAuth, firebaseAuth.displayName || '');
}

async function lookupAuthUser(auth) {
  if (!auth?.idToken) return auth;
  const lookup = await firebaseAuthRequest('accounts:lookup', { idToken: auth.idToken });
  const user = lookup?.users?.[0] || {};
  // Linked providers do not identify the method used for this sign-in.
  const provider = signInProvider(auth.idToken) || auth.provider || '';
  return {
    ...auth,
    email: user.email || auth.email || '',
    displayName: user.displayName || auth.displayName || '',
    emailVerified: Boolean(user.emailVerified),
    provider
  };
}

function needsEmailVerification(auth) {
  return Boolean(auth?.email && auth.provider !== 'google.com' && !auth.emailVerified);
}

async function refreshAuthSession(settings, options = {}) {
  const { forceLookup = false } = options;
  if (!settings.auth?.refreshToken) throw new Error('Sign in to continue.');
  if (settings.auth.idToken && settings.auth.expiresAt > Date.now()) {
    if (!forceLookup) return settings.auth;
    const checkedAuth = await lookupAuthUser(settings.auth);
    const latestSettings = await readSettings();
    if (
      latestSettings.auth?.refreshToken === settings.auth.refreshToken &&
      authSessionChanged(latestSettings.auth, checkedAuth)
    ) {
      await writeSettings({ ...latestSettings, auth: checkedAuth });
    }
    return checkedAuth;
  }

  if (!authRefreshPromise) {
    const refreshSource = structuredClone(settings.auth);
    authRefreshPromise = (async () => {
      const config = await loadFirebaseConfig();
      requireFirebaseConfig(config);
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshSource.refreshToken
      });
      const refreshed = await fetchJson(`${FIREBASE_TOKEN_URL}?key=${encodeURIComponent(config.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString()
      });
      const refreshedAuth = normalizeAuthSession(
        {
          ...refreshed,
          localId: refreshed.user_id,
          idToken: refreshed.id_token,
          refreshToken: refreshed.refresh_token,
          expiresIn: refreshed.expires_in,
          email: refreshSource.email,
          emailVerified: refreshSource.emailVerified,
          provider: refreshSource.provider
        },
        refreshSource.displayName || ''
      );
      const latestSettings = await readSettings();
      if (latestSettings.auth?.refreshToken !== refreshSource.refreshToken) {
        if (!latestSettings.auth) throw new Error('Sign in to continue.');
        return latestSettings.auth;
      }
      await writeSettings({ ...latestSettings, auth: refreshedAuth });
      return refreshedAuth;
    })();
  }

  let auth;
  try {
    auth = await authRefreshPromise;
  } finally {
    authRefreshPromise = null;
  }

  const nextAuth = forceLookup ? await lookupAuthUser(auth) : auth;
  if (forceLookup && authSessionChanged(auth, nextAuth)) {
    const latestSettings = await readSettings();
    if (latestSettings.auth?.refreshToken === auth.refreshToken) {
      await writeSettings({ ...latestSettings, auth: nextAuth });
    }
  }
  return nextAuth;
}

async function requireAuthSession() {
  const settings = await readSettings();
  if (settings.mode !== 'cloud') throw new Error('Cloud mode is not enabled.');
  const auth = await refreshAuthSession(settings);
  if (!auth?.idToken || !auth.uid) throw new Error('Sign in to continue.');
  if (needsEmailVerification(auth)) throw new Error('Verify your email to continue.');
  return auth;
}

async function firestoreBaseUrl() {
  const config = await loadFirebaseConfig();
  requireFirebaseConfig(config);
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/databases/(default)/documents`;
}

function encodePath(segments) {
  return segments.map((segment) => encodeURIComponent(String(segment))).join('/');
}

function displayFirestorePath(segments) {
  return segments.map((segment) => String(segment)).join('/');
}

function toFirestoreValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toFirestoreValue) } };
  }
  if (typeof value === 'object') {
    return {
      mapValue: {
        fields: Object.entries(value).reduce((fields, [key, childValue]) => {
          fields[key] = toFirestoreValue(childValue);
          return fields;
        }, {})
      }
    };
  }
  return { stringValue: String(value) };
}

function fromFirestoreValue(value) {
  if (!value || Object.prototype.hasOwnProperty.call(value, 'nullValue')) return null;
  if (Object.prototype.hasOwnProperty.call(value, 'stringValue')) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, 'booleanValue')) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value, 'integerValue')) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, 'doubleValue')) return Number(value.doubleValue);
  if (Object.prototype.hasOwnProperty.call(value, 'timestampValue')) return value.timestampValue;
  if (Object.prototype.hasOwnProperty.call(value, 'arrayValue')) {
    return (value.arrayValue.values || []).map(fromFirestoreValue);
  }
  if (Object.prototype.hasOwnProperty.call(value, 'mapValue')) {
    return Object.entries(value.mapValue.fields || {}).reduce((object, [key, childValue]) => {
      object[key] = fromFirestoreValue(childValue);
      return object;
    }, {});
  }
  return null;
}

function toFirestoreDocument(data) {
  return {
    fields: Object.entries(data || {}).reduce((fields, [key, value]) => {
      if (String(key).startsWith('__')) return fields;
      fields[key] = toFirestoreValue(value);
      return fields;
    }, {})
  };
}

function fromFirestoreDocument(document) {
  const data = Object.entries(document?.fields || {}).reduce((object, [key, value]) => {
    object[key] = fromFirestoreValue(value);
    return object;
  }, {});
  const id = String(document?.name || '').split('/').pop();
  return {
    ...data,
    id: data.id || id,
    __path: document?.name || '',
    __createTime: document?.createTime || '',
    __updateTime: document?.updateTime || ''
  };
}

async function firestoreFetch(segments, options = {}) {
  const auth = await requireAuthSession();
  const baseUrl = await firestoreBaseUrl();
  const query = options.query && typeof options.query === 'object' ? new URLSearchParams(Object.entries(options.query)
    .filter(([, value]) => value !== null && value !== undefined)
    .flatMap(([key, value]) => (Array.isArray(value) ? value : [value]).map((item) => [key, String(item)]))).toString() : '';
  const url = `${baseUrl}/${encodePath(segments)}${query ? `?${query}` : ''}`;
  const requestOptions = { ...options };
  delete requestOptions.query;
  try {
    return await fetchJson(url, {
      ...requestOptions,
      headers: {
        Authorization: `Bearer ${auth.idToken}`,
        ...(requestOptions.body ? { 'Content-Type': 'application/json' } : {}),
        ...(requestOptions.headers || {})
      }
    });
  } catch (error) {
    error.firestorePath = displayFirestorePath(segments);
    error.firestoreMethod = options.method || 'GET';
    if (error.status === 403 && !String(error.message || '').includes(error.firestorePath)) {
      error.message = `${error.message} Blocked ${error.firestoreMethod} ${error.firestorePath}.`;
    }
    throw error;
  }
}

async function getDoc(segments) {
  try {
    return fromFirestoreDocument(await firestoreFetch(segments));
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

function firestorePreconditionQuery(precondition = {}) {
  if (typeof precondition.exists === 'boolean') return { 'currentDocument.exists': precondition.exists };
  if (precondition.updateTime) return { 'currentDocument.updateTime': String(precondition.updateTime) };
  return {};
}

async function patchDoc(segments, data, { precondition = null, updateMask = null } = {}) {
  return fromFirestoreDocument(
    await firestoreFetch(segments, {
      method: 'PATCH',
      body: JSON.stringify(toFirestoreDocument(data)),
      query: {
        ...firestorePreconditionQuery(precondition || {}),
        ...(updateMask ? { 'updateMask.fieldPaths': updateMask } : {})
      }
    })
  );
}

async function deleteDoc(segments, { precondition = null } = {}) {
  try {
    await firestoreFetch(segments, { method: 'DELETE', query: firestorePreconditionQuery(precondition || {}) });
  } catch (error) {
    if (error.status !== 404) throw error;
  }
}

async function listCollection(segments, query = {}) {
  try {
    const documents = [];
    let pageToken = '';
    do {
      const body = await firestoreFetch(segments, {
        query: { pageSize: 1000, ...query, ...(pageToken ? { pageToken } : {}) }
      });
      documents.push(...(body.documents || []).map(fromFirestoreDocument));
      pageToken = String(body.nextPageToken || '');
    } while (pageToken);
    return documents;
  } catch (error) {
    if (error.status === 404) return [];
    throw error;
  }
}

function firestoreDocumentId(document) {
  return String(document?.__path || '').split('/').pop() || document?.id;
}

async function deleteCollectionDocuments(segments) {
  const documents = await listCollection(segments);
  for (const document of documents) {
    await deleteDoc([...segments, firestoreDocumentId(document)]);
  }
}

function inviteInboxPath(email, inviteId = '') {
  const segments = ['inviteInboxes', emailKey(email), 'items'];
  return inviteId ? [...segments, inviteId] : segments;
}

function normalizeInviteInboxDocument(invite = {}) {
  const email = emailKey(invite.emailLower || invite.email);
  return {
    id: String(invite.id || ''),
    teamId: String(invite.teamId || ''),
    teamName: String(invite.teamName || 'Team'),
    email,
    emailLower: email,
    role: normalizeWorkspaceRole(invite.role),
    ...(invite.accessMethod === 'google' ? { accessMethod: 'google' } : {}),
    status: invite.status || 'pending',
    createdAt: invite.createdAt || nowIso(),
    updatedAt: invite.updatedAt || nowIso()
  };
}

async function syncInviteInboxDocument(invite = {}) {
  const inboxInvite = normalizeInviteInboxDocument(invite);
  if (!inboxInvite.id || !inboxInvite.emailLower || !inboxInvite.teamId) return;
  await patchDoc(inviteInboxPath(inboxInvite.emailLower, inboxInvite.id), inboxInvite);
}

async function deleteInviteInboxDocument(invite = {}) {
  const email = emailKey(invite.emailLower || invite.email);
  const inviteId = String(invite.id || '');
  if (!email || !inviteId) return;
  await deleteDoc(inviteInboxPath(email, inviteId));
}

async function deleteTeamMemberDocuments(teamId, ownerUid) {
  const members = await listCollection(['teams', teamId, 'members']);
  members.sort((left, right) => {
    const leftIsOwner = firestoreDocumentId(left) === ownerUid;
    const rightIsOwner = firestoreDocumentId(right) === ownerUid;
    return Number(leftIsOwner) - Number(rightIsOwner);
  });
  for (const member of members) {
    await deleteDoc(['teams', teamId, 'members', firestoreDocumentId(member)]);
  }
}

async function runFirestoreQuery(structuredQuery) {
  const auth = await requireAuthSession();
  const baseUrl = await firestoreBaseUrl();
  const body = await fetchJson(`${baseUrl}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${auth.idToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ structuredQuery })
  });
  return body.filter((row) => row.document).map((row) => fromFirestoreDocument(row.document));
}

function deriveWorkspaceKey(team = {}) {
  const seed = String(team.secretSeed || team.secretSalt || team.id || '');
  if (!seed) throw new Error('This workspace cannot encrypt cloud secrets.');
  return crypto
    .createHash('sha256')
    .update(`deployerx-workspace-key-v2:${team.id || ''}:${seed}`)
    .digest();
}

function encryptWithKey(value, key) {
  if (!String(value || '')) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    version: 1,
    alg: 'AES-256-GCM',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: ciphertext.toString('base64')
  };
}

function decryptWithKey(payload, key) {
  if (!payload?.data || !payload?.iv || !payload?.tag) return '';
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(payload.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(payload.data, 'base64')), decipher.final()]).toString('utf8');
}

function encryptJsonWithKey(value, key) {
  return encryptWithKey(JSON.stringify(value || {}), key);
}

function decryptJsonWithKey(payload, key) {
  const raw = decryptWithKey(payload, key);
  return raw ? JSON.parse(raw) : {};
}

async function ensureActiveTeamUnlocked() {
  const settings = await readSettings();
  if (settings.mode !== 'cloud') return null;
  if (!settings.activeTeamId) throw new Error('Select or create a workspace before syncing data.');
  if (cloudUnlock.teamId === settings.activeTeamId && cloudUnlock.key) return settings.activeTeamId;
  const auth = await requireAuthSession();
  const [team, member] = await Promise.all([
    getDoc(['teams', settings.activeTeamId]),
    getDoc(['teams', settings.activeTeamId, 'members', auth.uid])
  ]);
  if (!team || !member || (team.ownerUid !== auth.uid && member.suspended)) throw new Error('You do not have access to this workspace.');
  cloudUnlock = { teamId: settings.activeTeamId, key: deriveWorkspaceKey(team) };
  return settings.activeTeamId;
}

async function readUserProfile(uid) {
  return (await getDoc(['users', uid])) || null;
}

async function writeUserProfile(auth, patch = {}) {
  const existing = (await readUserProfile(auth.uid)) || {};
  const profile = {
    ...existing,
    ...patch,
    uid: auth.uid,
    email: auth.email || existing.email || '',
    emailLower: emailKey(auth.email || existing.email),
    displayName: auth.displayName || existing.displayName || '',
    teams: Array.isArray(patch.teams) ? patch.teams : Array.isArray(existing.teams) ? existing.teams : [],
    createdAt: existing.createdAt || nowIso(),
    updatedAt: nowIso()
  };
  // A simultaneous sign-in may have appended a newly assigned workspace.
  // Updating profile details must not overwrite the other device's team list.
  const fields = ['uid', 'email', 'emailLower', 'displayName', 'createdAt', 'updatedAt', ...Object.keys(patch)];
  await patchDoc(['users', auth.uid], profile, { updateMask: [...new Set(fields)] });
  return profile;
}

async function updateUserTeamRef(uid, teamRef) {
  const user = (await readUserProfile(uid)) || { uid, teams: [] };
  const teams = Array.isArray(user.teams) ? [...user.teams] : [];
  const index = teams.findIndex((item) => item.teamId === teamRef.teamId);
  if (index >= 0) teams[index] = { ...teams[index], ...teamRef };
  else teams.push(teamRef);
  await patchDoc(['users', uid], {
    ...user,
    teams,
    updatedAt: nowIso()
  });
}

async function removeUserTeamRef(uid, teamId) {
  const user = await readUserProfile(uid);
  if (!user) return;
  await patchDoc(['users', uid], {
    ...user,
    teams: (Array.isArray(user.teams) ? user.teams : []).filter((item) => item.teamId !== teamId),
    updatedAt: nowIso()
  });
}

async function currentMember(teamId) {
  const auth = await requireAuthSession();
  const [team, member] = await Promise.all([
    getDoc(['teams', teamId]),
    getDoc(['teams', teamId, 'members', auth.uid])
  ]);
  return resolveWorkspaceAccess(team, member, auth.uid);
}

async function ensureTeamPermission(teamId, permission) {
  const member = await currentMember(teamId);
  if (member?.role !== 'owner' && member?.suspended) throw new Error('Your workspace access is suspended.');
  if (member?.mustChangePassword) throw new Error('Change your temporary password before using this workspace.');
  if (!hasWorkspacePermission(member, permission)) throw new Error('You do not have permission to perform this action.');
  return member;
}

async function ensureActiveWorkspacePermission(permission) {
  const settings = await readSettings();
  if (settings.mode === 'offline') return null;
  if (settings.mode !== 'cloud') throw new Error('Choose a workspace first.');
  const teamId = String(settings.activeTeamId || '');
  if (!teamId) throw new Error('Select a workspace first.');
  return ensureTeamPermission(teamId, permission);
}

function workspaceAccessForStorage(role, permissions, blockedCommands = [], visibleModules, serverIds) {
  const normalizedRole = normalizeWorkspaceRole(role);
  return {
    role: normalizedRole,
    permissions: normalizeWorkspacePermissions(normalizedRole, permissions),
    blockedCommands: normalizeBlockedCommands(blockedCommands),
    visibleModules: normalizeWorkspaceModules(normalizedRole, visibleModules),
    serverIds: normalizeWorkspaceServers(normalizedRole, serverIds)
  };
}

function ensureWorkspaceServerAllowed(member, serverId, { creating = false } = {}) {
  if (!member || member.role === 'owner') return;
  if (creating && !member.serverIds?.includes('*')) {
    throw new Error('You need access to all hosts before creating a host.');
  }
  if (!creating && !hasWorkspaceServerAccess(member, serverId)) {
    throw new Error('You do not have access to this host.');
  }
}

async function ensureWorkspaceCommandsAllowed(commands) {
  const member = await ensureActiveWorkspacePermission('server.command.execute');
  if (!member || member.role === 'owner') return;
  const blocked = new Set(normalizeBlockedCommands(member.blockedCommands));
  const denied = (Array.isArray(commands) ? commands : [])
    .map((command) => String(command || '').trim())
    .find((command) => command && blocked.has(command));
  if (denied) throw new Error(`This command is blocked for your workspace access: ${denied}`);
}

async function ensureCanAssignWorkspaceAccess(teamId, role, permissions, visibleModules, serverIds, blockedCommands) {
  const actor = await currentMember(teamId);
  if (!canAssignWorkspaceAccess(actor, role, permissions, visibleModules, serverIds, blockedCommands)) {
    throw new Error('You cannot grant this role or these permissions.');
  }
  return actor;
}

async function recordWorkspaceAudit(teamId, action, target = {}, details = {}) {
  const auth = await requireAuthSession();
  const id = createId('audit');
  await patchDoc(['teams', teamId, 'auditLogs', id], {
    id,
    action,
    actorUid: auth.uid,
    actorEmail: auth.email || '',
    target,
    details,
    createdAt: nowIso()
  });
}

function prepareCloudProjectForSave(project) {
  const copy = JSON.parse(JSON.stringify(normalizeStoredProject(project) || {}));
  return {
    id: String(copy.id || ''),
    updatedAt: copy.updatedAt || nowIso(),
    encryptedPayload: encryptJsonWithKey(copy, cloudUnlock.key),
    secretStorage: 'workspace-auth-v2'
  };
}

function prepareCloudProjectForRead(project) {
  if (project?.encryptedPayload && cloudUnlock.key) {
    try {
      return normalizeStoredProject(decryptJsonWithKey(project.encryptedPayload, cloudUnlock.key));
    } catch {
      return normalizeStoredProject({ id: project.id, name: 'Encrypted project', commands: [] });
    }
  }

  const copy = JSON.parse(JSON.stringify(normalizeStoredProject(project) || {}));
  const ssh = { ...(copy.ssh || {}) };
  if (copy.encryptedSsh && cloudUnlock.key) {
    const defaultUser = Array.isArray(ssh.users)
      ? ssh.users.find((user) => user.id === ssh.defaultUserId) || ssh.users[0]
      : null;
    for (const field of ['password', 'privateKey', 'passphrase']) {
      try {
        ssh[field] = decryptWithKey(copy.encryptedSsh[field], cloudUnlock.key);
      } catch {
        ssh[field] = '';
      }
      if (defaultUser) defaultUser[field] = ssh[field];
    }
  }
  delete copy.encryptedSsh;
  delete copy.secretStorage;
  return {
    ...copy,
    ssh: normalizeProjectSsh(ssh)
  };
}

async function readCloudStore() {
  const teamId = await ensureActiveTeamUnlocked();
  const projects = await listCollection(['teams', teamId, 'projects']);
  return { projects: projects.map(prepareCloudProjectForRead) };
}

async function writeCloudProjects(teamId, projects) {
  for (const project of projects) {
    await patchDoc(['teams', teamId, 'projects', project.id], prepareCloudProjectForSave(project));
  }
}

async function readCurrentStore() {
  if (localMode) {
    const client = mainWindow?.webContents;
    const { actor, team } = localService.context(client);
    requireAccess(localService.deviceOwner(client) && actor?.role === 'owner', 'MCP requires the local device owner.');
    return localService.list(client);
  }
  const settings = await readSettings();
  if (settings.mode !== 'cloud') return readStore();
  const member = await ensureActiveWorkspacePermission('server.view');
  return readCloudStoreForMember(member);
}

function normalizeMcpIntegration(config = {}) {
  return {
    enabled: config.enabled !== false,
    port: Math.min(65535, Math.max(1024, Math.round(Number(config.port) || 43821))),
    // Credentials created before workspace scoping belong to the guest store.
    workspaceScope: String(config.workspaceScope || 'offline'),
    tokenEncrypted: String(config.tokenEncrypted || ''),
    lastError: String(config.lastError || ''),
    updatedAt: String(config.updatedAt || '')
  };
}

async function readCloudStoreForMember(member) {
  let data;
  if (!member || member.role === 'owner' || member.serverIds?.includes('*')) {
    data = await readCloudStore();
  } else {
    const teamId = await ensureActiveTeamUnlocked();
    const projects = await Promise.all(
      (member.serverIds || []).map((projectId) => getDoc(['teams', teamId, 'projects', projectId]))
    );
    data = { projects: projects.filter(Boolean).map(prepareCloudProjectForRead) };
  }

  if (canReadWorkspaceProjectSecrets(member)) return data;
  return {
    ...data,
    projects: data.projects.map(redactWorkspaceProjectSecrets)
  };
}

function buildMcpAutostartArgs() {
  if (process.defaultApp || !app.isPackaged) return [app.getAppPath(), MCP_AUTOSTART_ARGUMENT];
  return [MCP_AUTOSTART_ARGUMENT];
}

function mcpLinuxAutostartEntry() {
  const quote = (value) => `"${String(value || '').replace(/"/g, '\\"')}"`;
  const launch = [quote(process.execPath), ...buildMcpAutostartArgs().map(quote)].join(' ');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=DeployerX MCP',
    'Comment=Keep the DeployerX MCP server available after sign-in',
    `Exec=${launch}`,
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true'
  ].join('\n');
}

async function setMcpAutostartEnabled(enabled) {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    const loginItem = {
      openAtLogin: Boolean(enabled),
      openAsHidden: true,
      path: process.execPath,
      args: buildMcpAutostartArgs(),
      ...(process.platform === 'win32' ? { name: MCP_LOGIN_ITEM_NAME } : {})
    };
    app.setLoginItemSettings(loginItem);
    return Boolean(app.getLoginItemSettings({ path: loginItem.path, args: loginItem.args }).openAtLogin);
  }
  const autostartDir = path.join(os.homedir(), '.config', 'autostart');
  const autostartPath = path.join(autostartDir, 'deployerx-mcp.desktop');
  if (!enabled) {
    await fs.rm(autostartPath, { force: true });
    return false;
  }
  await fs.mkdir(autostartDir, { recursive: true });
  await fs.writeFile(autostartPath, `${mcpLinuxAutostartEntry()}\n`, 'utf8');
  return true;
}

async function enableMcpAutostartForConnectedClients(knownClients) {
  const clients = knownClients || await listMcpClients();
  if (!clients.some((client) => client.connected)) return false;
  return setMcpAutostartEnabled(true);
}

function encryptMcpToken(token) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this device.');
  return safeStorage.encryptString(String(token)).toString('base64');
}

function decryptMcpToken(tokenEncrypted) {
  if (!tokenEncrypted) return '';
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this device.');
  return safeStorage.decryptString(Buffer.from(tokenEncrypted, 'base64'));
}

function mcpTokenErrorMessage(error) {
  const message = String(error?.message || error || '');
  if (/decrypt|string.*ciphertext|ciphertext.*decrypt/i.test(message)) {
    return 'The saved MCP credential could not be unlocked on this device. Rotate the token to create a new credential.';
  }
  return message || 'The MCP credential could not be read.';
}

function createMcpToken() {
  return crypto.randomBytes(32).toString('base64url');
}

async function writeEncryptedMcpToken(tokenEncrypted) {
  const tokenPath = getMcpTokenPath();
  const temporaryPath = `${tokenPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, String(tokenEncrypted), { mode: 0o600 });
    await fs.rename(temporaryPath, tokenPath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function persistMcpToken(token) {
  const tokenEncrypted = encryptMcpToken(token);
  await writeEncryptedMcpToken(tokenEncrypted);
  return tokenEncrypted;
}

async function readPersistedMcpToken(config = {}) {
  let fileTokenEncrypted = '';
  try {
    fileTokenEncrypted = String(await fs.readFile(getMcpTokenPath(), 'utf8')).trim();
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  const settingsTokenEncrypted = String(config.tokenEncrypted || '');
  const candidates = [...new Set([fileTokenEncrypted, settingsTokenEncrypted].filter(Boolean))];
  let lastError;
  for (const tokenEncrypted of candidates) {
    try {
      const token = decryptMcpToken(tokenEncrypted);
      if (!fileTokenEncrypted || tokenEncrypted !== fileTokenEncrypted) {
        await writeEncryptedMcpToken(tokenEncrypted);
      }
      return { token, tokenEncrypted };
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  return { token: '', tokenEncrypted: '' };
}

async function readOrCreatePersistedMcpToken(config = {}) {
  try {
    const persisted = await readPersistedMcpToken(config);
    if (persisted.token) return { ...persisted, recovered: false };
  } catch (error) {
    const recoveredToken = await readMcpClientToken().catch(() => '');
    if (recoveredToken) {
      const tokenEncrypted = await persistMcpToken(recoveredToken);
      await writeMcpIntegrationSettings(normalizeMcpIntegration({ ...config, tokenEncrypted, lastError: '', updatedAt: nowIso() }));
      return { token: recoveredToken, tokenEncrypted, recovered: true };
    }
    throw error;
  }
  return createAndPersistMcpToken(config);
}

async function createAndPersistMcpToken(config = {}) {
  const token = createMcpToken();
  const tokenEncrypted = await persistMcpToken(token);
  await writeMcpIntegrationSettings(normalizeMcpIntegration({ ...config, tokenEncrypted, lastError: '', updatedAt: nowIso() }));
  return { token, tokenEncrypted, recovered: true };
}

async function writeMcpIntegrationSettings(config) {
  const latestSettings = await readSettings();
  const normalized = normalizeMcpIntegration(config);
  await writeSettings({ ...latestSettings, mcpIntegration: normalized });
  setMcpHealthWatchdogEnabled(normalized.enabled);
  return normalized;
}

// The loopback listener belongs to the device. A bearer token must not
// silently follow its owner to another company when the window switches.
function mcpWorkspaceScope(settings) {
  if (localMode) {
    const client = mainWindow?.webContents;
    const { actor, team } = localService.context(client);
    requireAccess(localService.deviceOwner(client) && actor?.role === 'owner', 'Select a workspace you own to use MCP.');
    return 'local:' + actor.uid + ':' + team.id;
  }
  if (settings.mode === 'offline') return 'offline';
  requireAccess(settings.mode === 'cloud' && settings.auth?.uid && settings.activeTeamId &&
    settings.activeTeamUid === settings.auth.uid, 'Select a workspace to use MCP.');
  return 'cloud:' + settings.auth.uid + ':' + settings.activeTeamId;
}

async function dispatchMcpIntegration(channel, run) {
  const generation = mcpWorkspaceGeneration;
  const settings = await readSettings();
  const scope = mcpWorkspaceScope(settings);
  const config = normalizeMcpIntegration(settings.mcpIntegration || {});
  if (scope !== config.workspaceScope) {
    if (channel === 'mcp-integration:clients') return [];
    if (channel === 'mcp-integration:get') {
      return { needsBinding: true, configured: false, enabled: false, running: false, port: config.port };
    }
    requireAccess(channel === 'mcp-integration:rotate-token', 'Rotate the MCP token to use this workspace.');
  }
  const result = await run(scope);
  requireAccess(generation === mcpWorkspaceGeneration, 'The active workspace changed.');
  return result;
}

async function currentMcpProjects() {
  const generation = mcpWorkspaceGeneration;
  const settings = await readSettings();
  const scope = mcpWorkspaceScope(settings);
  const config = normalizeMcpIntegration(settings.mcpIntegration || {});
  requireAccess(config.enabled && config.workspaceScope === scope, 'MCP is not connected to the active workspace.');
  if (!localMode && settings.mode === 'cloud') {
    const member = await ensureActiveWorkspacePermission('server.view');
    requireAccess(member?.role === 'owner', 'Only a workspace owner can use MCP.');
  }
  const { projects } = await readCurrentStore();
  requireAccess(generation === mcpWorkspaceGeneration && scope === mcpWorkspaceScope(await readSettings()),
    'The active workspace changed.');
  for (const project of projects) mcpProjectScopes.set(project, generation);
  return projects;
}

function ensureMcpServer() {
  if (!mcpServer) {
    mcpServer = new DeployerXMcpServer({
      getProjects: currentMcpProjects,
      onToolConnected: (project, protocol) => emitMcpTerminal(project, 'connected', { protocol }),
      sshOperations: {
        execute: executeManagedMcpSshCommand
      },
    });
  }
  return mcpServer;
}

function isMcpAddressInUseError(error) {
  return error?.code === 'EADDRINUSE' || /EADDRINUSE|address already in use/i.test(String(error?.message || error || ''));
}

async function startMcpServerWithPortFallback(preferredPort, token) {
  const normalizedPort = Math.min(65535, Math.max(1024, Math.round(Number(preferredPort) || 43821)));
  let lastError;
  for (let offset = 0; offset < 32; offset += 1) {
    const port = 1024 + ((normalizedPort - 1024 + offset) % (65535 - 1024 + 1));
    try {
      await ensureMcpServer().start({ port, token });
      return port;
    } catch (error) {
      if (!isMcpAddressInUseError(error)) throw error;
      lastError = error;
    }
  }
  throw new Error(`No available local port was found near ${normalizedPort}. ${lastError?.message || ''}`.trim());
}

async function publicMcpIntegration(config = null) {
  const normalized = normalizeMcpIntegration(config || {});
  const runtime = ensureMcpServer().status();
  const running = runtime.external ? await ensureMcpServer().isReachable() : runtime.running;
  let token = '';
  let serverCount = 0;
  try {
    ({ token } = await readPersistedMcpToken(normalized));
  } catch (error) {
    normalized.lastError = mcpTokenErrorMessage(error);
  }
  try {
    const data = await readCurrentStore();
    serverCount = (data.projects || []).filter((project) => !['vnc', 'rdp'].includes(project?.serverType) && project?.ssh?.host).length;
  } catch {
    serverCount = 0;
  }
  return {
    configured: Boolean(normalized.tokenEncrypted),
    enabled: normalized.enabled,
    running,
    port: normalized.port,
    url: `http://127.0.0.1:${normalized.port}/mcp`,
    token,
    serverCount,
    tools: ensureMcpServer().tools(),
    clients: await listMcpClientsForRenderer(),
    lastError: runtime.lastError || normalized.lastError,
    updatedAt: normalized.updatedAt
  };
}

async function startMcpIntegration(payload = {}) {
  if (mcpRestorePromise) await mcpRestorePromise.catch(() => {});
  if (mcpRestartTimer) clearTimeout(mcpRestartTimer);
  mcpRestartTimer = null;
  const settings = await readSettings();
  const current = normalizeMcpIntegration(settings.mcpIntegration || {});
  const port = Math.min(65535, Math.max(1024, Math.round(Number(payload.port) || current.port || 43821)));
  const persisted = await readOrCreatePersistedMcpToken(current);
  const token = persisted.token || createMcpToken();
  const tokenEncrypted = persisted.tokenEncrypted || await persistMcpToken(token);
  const next = normalizeMcpIntegration({
    ...current,
    enabled: true,
    port,
    tokenEncrypted,
    lastError: '',
    updatedAt: nowIso()
  });
  await writeMcpIntegrationSettings(next);
  await enableMcpAutostartForConnectedClients().catch(() => {});
  try {
    const actualPort = await startMcpServerWithPortFallback(port, token);
    if (actualPort !== next.port) {
      next.port = actualPort;
      await writeMcpIntegrationSettings(next);
    }
    await refreshConnectedMcpClientConfigurations(actualPort, token);
  } catch (error) {
    const failed = { ...next, lastError: String(error?.message || error), updatedAt: nowIso() };
    await writeMcpIntegrationSettings(failed);
    scheduleMcpRestoreRetry();
    throw new Error(`Could not start the DeployerX MCP server: ${error?.message || error}`);
  }
  return publicMcpIntegration(next);
}

async function listMcpClientsForRenderer() {
  if (mcpClientRendererCache) return mcpClientRendererCache;
  mcpClientRendererCache = Promise.resolve().then(async () => {
    const clients = await listMcpClients();
    return clients.map(({ id, name, description, installed, connected, commandPath }) => ({
      id, name, description, installed, connected,
      runnable: Boolean(commandPath && ['codex', 'claude-code', 'gemini', 'opencode'].includes(id)),
      icon: `assets/agent-logos/${mcpClientLogos[id]}`
    }));
  }).catch((error) => {
    mcpClientRendererCache = null;
    throw error;
  });
  return mcpClientRendererCache;
}

async function refreshConnectedMcpClientConfigurations(port, token, knownClients) {
  const clients = knownClients || await listMcpClients();
  const url = `http://127.0.0.1:${port}/mcp`;
  await Promise.all(
    clients
      .filter((client) => client.connected)
      .map((client) => connectMcpClient(client.id, { url, token }).catch(() => {}))
  );
  mcpClientRendererCache = null;
}

async function rotateMcpToken(workspaceScope) {
  if (mcpRestorePromise) await mcpRestorePromise.catch(() => {});
  const settings = await readSettings();
  const current = normalizeMcpIntegration(settings.mcpIntegration || {});
  requireAccess(workspaceScope && workspaceScope === mcpWorkspaceScope(settings), 'The active workspace changed.');
  const token = createMcpToken();
  if (current.workspaceScope !== workspaceScope) await ensureMcpServer().stop();
  const tokenEncrypted = await persistMcpToken(token);
  const next = normalizeMcpIntegration({
    ...current,
    workspaceScope,
    enabled: true,
    tokenEncrypted,
    lastError: '',
    updatedAt: nowIso()
  });
  await writeMcpIntegrationSettings(next);
  await enableMcpAutostartForConnectedClients().catch(() => {});
  try {
    next.port = await startMcpServerWithPortFallback(next.port, token);
    await refreshConnectedMcpClientConfigurations(next.port, token);
    await writeMcpIntegrationSettings(next);
  } catch (error) {
    const failed = { ...next, lastError: String(error?.message || error), updatedAt: nowIso() };
    await writeMcpIntegrationSettings(failed);
    scheduleMcpRestoreRetry();
    throw new Error(`The token was rotated, but the MCP server could not restart: ${error?.message || error}`);
  }
  return publicMcpIntegration(next);
}

async function testMcpIntegration() {
  const settings = await readSettings();
  const config = normalizeMcpIntegration(settings.mcpIntegration || {});
  if (!config.enabled) throw new Error('DeployerX MCP is disconnected. Connect an agent to start it again.');
  const persisted = await readOrCreatePersistedMcpToken(config);
  const server = ensureMcpServer();
  const reachable = server.status().external ? await server.isReachable() : server.status().running;
  if (persisted.recovered || !reachable) {
    const actualPort = await startMcpServerWithPortFallback(config.port, persisted.token);
    await refreshConnectedMcpClientConfigurations(actualPort, persisted.token);
    if (actualPort !== config.port) {
      config.port = actualPort;
      await writeMcpIntegrationSettings({ ...config, tokenEncrypted: persisted.tokenEncrypted, lastError: '', updatedAt: nowIso() });
    }
  }
  const { token } = persisted;
  const ready = server.status().external ? await server.isReachable() : server.status().running;
  if (!token || !ready) throw new Error('The DeployerX MCP server is still starting. Try again shortly.');
  const body = JSON.stringify({ jsonrpc: '2.0', id: 'deployerx-test', method: 'tools/list' });
  const result = await new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: '127.0.0.1',
        port: config.port,
        path: '/mcp',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: 5000
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => resolve({ statusCode: response.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    request.on('timeout', () => request.destroy(new Error('MCP connection test timed out.')));
    request.on('error', reject);
    request.end(body);
  });
  const parsed = JSON.parse(result.body || '{}');
  if (result.statusCode !== 200 || !Array.isArray(parsed?.result?.tools)) throw new Error('The MCP endpoint did not return a valid tool list.');
  return {
    ok: true,
    checkedAt: nowIso(),
    ...(await publicMcpIntegration(config)),
    tools: parsed.result.tools.map(({ name, title, description }) => ({ name, title, description }))
  };
}

async function connectMcpClientIntegration(clientId) {
  let config = normalizeMcpIntegration((await readSettings()).mcpIntegration || {});
  const server = ensureMcpServer();
  if (!(server.status().running && await server.isReachable())) {
    await startMcpIntegration({ port: config.port });
    config = normalizeMcpIntegration((await readSettings()).mcpIntegration || {});
  }
  const persisted = await readOrCreatePersistedMcpToken(config);
  if (persisted.recovered) {
    const actualPort = await startMcpServerWithPortFallback(config.port, persisted.token);
    await refreshConnectedMcpClientConfigurations(actualPort, persisted.token);
    if (actualPort !== config.port) {
      config.port = actualPort;
      await writeMcpIntegrationSettings({ ...config, tokenEncrypted: persisted.tokenEncrypted, lastError: '', updatedAt: nowIso() });
    }
  }
  const { token } = persisted;
  if (!token || !ensureMcpServer().status().running) throw new Error('The DeployerX MCP server could not be started.');
  const result = await connectMcpClient(clientId, { url: `http://127.0.0.1:${config.port}/mcp`, token });
  await setMcpAutostartEnabled(true).catch(() => {});
  mcpClientRendererCache = null;
  return result;
}

async function disconnectMcpClientIntegration(clientId) {
  const result = await disconnectMcpClient(clientId);
  const clients = await listMcpClients();
  if (!clients.some((client) => client.connected)) await setMcpAutostartEnabled(false).catch(() => {});
  mcpClientRendererCache = null;
  return result;
}

async function disconnectMcpIntegration() {
  const clients = await listMcpClients();
  const disconnected = [];
  const failures = [];
  for (const client of clients) {
    try {
      disconnected.push(await disconnectMcpClient(client.id));
    } catch (error) {
      failures.push(`${client.name}: ${String(error?.message || error)}`);
    }
  }
  if (failures.length) throw new Error(`Could not disconnect every MCP client. ${failures.join(' ')}`);
  await ensureMcpServer().stop();
  stopMcpSshSessions();
  const settings = await readSettings();
  const current = normalizeMcpIntegration(settings.mcpIntegration || {});
  const next = normalizeMcpIntegration({
    ...current,
    enabled: false,
    // Keep the credential so disconnect/reconnect does not invalidate clients.
    tokenEncrypted: current.tokenEncrypted,
    lastError: '',
    updatedAt: nowIso()
  });
  await writeMcpIntegrationSettings(next);
  await setMcpAutostartEnabled(false).catch(() => {});
  mcpClientRendererCache = null;
  return { ...await publicMcpIntegration(next), disconnected };
}

async function connectAllMcpClientsIntegration() {
  const clients = await listMcpClients();
  const results = [];
  for (const client of clients) {
    try { results.push(await connectMcpClientIntegration(client.id)); }
    catch (error) { results.push({ id: client.id, name: client.name, connected: false, error: String(error?.message || error) }); }
  }
  return results;
}

function scheduleMcpRestoreRetry(delayMs = 10000) {
  if (isAppQuitting || mcpRestartTimer) return;
  mcpRestartTimer = setTimeout(() => {
    mcpRestartTimer = null;
    restoreMcpIntegration().catch(() => {});
  }, delayMs);
  mcpRestartTimer.unref?.();
}

function setMcpHealthWatchdogEnabled(enabled) {
  if (!enabled || isAppQuitting) {
    clearInterval(mcpHealthTimer);
    mcpHealthTimer = null;
    clearTimeout(mcpRestartTimer);
    mcpRestartTimer = null;
    return;
  }
  if (mcpHealthTimer) return;
  mcpHealthTimer = setInterval(() => {
    if (isAppQuitting) return;
    const server = ensureMcpServer();
    const status = server.status();
    Promise.resolve(status.external ? server.isReachable() : status.running)
      .then((running) => { if (!running) return restoreMcpIntegration(); })
      .catch(() => {});
  }, 15000);
  mcpHealthTimer.unref?.();
}

async function restoreMcpIntegrationAttempt() {
  const settings = await readSettings();
  const current = normalizeMcpIntegration(settings.mcpIntegration || {});
  setMcpHealthWatchdogEnabled(current.enabled);
  if (!current.enabled) {
    await mcpServer?.stop().catch(() => {});
    return;
  }
  let token;
  let tokenEncrypted;
  try {
    ({ token, tokenEncrypted } = await readOrCreatePersistedMcpToken(current));
  } catch (error) {
    const failed = normalizeMcpIntegration({
      ...current,
      lastError: mcpTokenErrorMessage(error),
      updatedAt: nowIso()
    });
    await writeMcpIntegrationSettings(failed);
    scheduleMcpRestoreRetry();
    return;
  }
  const config = normalizeMcpIntegration({
    ...current,
    tokenEncrypted,
    lastError: '',
    updatedAt: current.updatedAt || nowIso()
  });
  await writeMcpIntegrationSettings(config);

  let lastError;
  // During an update/restart the previous Electron process may still be
  // releasing the loopback listener. Give it enough time to drain before
  // recording a startup failure; the health watchdog remains the fallback.
  for (const delayMs of [0, 300, 1000, 3000, 10000]) {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    try {
      const actualPort = await startMcpServerWithPortFallback(config.port, token);
      config.port = actualPort;
      config.lastError = '';
      config.updatedAt = nowIso();
      await writeMcpIntegrationSettings(config);
      const clients = await listMcpClients();
      await refreshConnectedMcpClientConfigurations(actualPort, token, clients);
      await enableMcpAutostartForConnectedClients(clients).catch(() => {});
      return;
    } catch (error) {
      lastError = error;
    }
  }
  config.lastError = String(lastError?.message || lastError || 'MCP startup failed.');
  config.updatedAt = nowIso();
  await writeMcpIntegrationSettings(config);
  scheduleMcpRestoreRetry();
}

async function restoreMcpIntegration() {
  if (mcpRestorePromise) return mcpRestorePromise;
  mcpRestorePromise = restoreMcpIntegrationAttempt().finally(() => {
    mcpRestorePromise = null;
  });
  return mcpRestorePromise;
}

async function deleteProjectFromCurrentStore(id) {
  const settings = await readSettings();
  if (settings.mode === 'cloud') {
    const teamId = await ensureActiveTeamUnlocked();
    await deleteDoc(['teams', teamId, 'projects', id]);
    await deleteProjectLocalSettings(id);
    return;
  }
  const data = await readStore();
  data.projects = data.projects.filter((project) => project.id !== id);
  await writeStore(data);
  await deleteProjectLocalSettings(id);
}

async function commitCloudInvitations(actor, operations) {
  const auth = await requireAuthSession();
  if (auth.uid !== actor.uid) throw new Error('The signed-in account has changed.');
  const base = await firestoreBaseUrl();
  const writes = firestoreWrites(base, operations, toFirestoreDocument, toFirestoreValue);
  await fetchJson(base + ':commit', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + auth.idToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes })
  });
}

function workspaceInvitations() {
  return cloudInvitations({
    getDoc, commit: commitCloudInvitations, accessForStorage: workspaceAccessForStorage,
    inboxDocument: normalizeInviteInboxDocument, now: nowIso
  });
}

async function queryPendingInvites(email) {
  const emailLower = emailKey(email);
  if (!emailLower) return [];
  let invites = [];
  let inboxAvailable = false;
  try {
    invites = await listCollection(inviteInboxPath(emailLower));
    inboxAvailable = true;
  } catch {
    // Try the collection group on installations without an inbox.
  }

  try {
    const collectionGroupInvites = await runFirestoreQuery({
      from: [{ collectionId: 'invites', allDescendants: true }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'emailLower' },
          op: 'EQUAL',
          value: { stringValue: emailLower }
        }
      }
    });
    invites.push(...collectionGroupInvites);
  } catch {
    // Older Firestore rules or missing collection-group permissions can block this path.
    if (!inboxAvailable) return null;
  }

  // A team document supersedes its inbox copy, including when it was accepted.
  const byId = new Map();
  for (const invite of invites) {
    if (!invite.id || emailKey(invite.emailLower || invite.email) !== emailLower) continue;
    const parts = String(invite.__path || '').split('/');
    const teamIndex = parts.indexOf('teams');
    const teamId = teamIndex >= 0 ? parts[teamIndex + 1] : invite.teamId;
    if (teamId) byId.set(`${teamId}:${invite.id}`, { ...invite, teamId });
  }
  return [...byId.values()].filter(invite => invite.status === 'pending');
}

async function queryUserMemberships(auth) {
  try {
    const memberships = await runFirestoreQuery({
      from: [{ collectionId: 'members', allDescendants: true }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'uid' },
          op: 'EQUAL',
          value: { stringValue: auth.uid }
        }
      }
    });

    return memberships
      .map((membership) => {
        const pathParts = String(membership.__path || '').split('/');
        const teamIndex = pathParts.lastIndexOf('teams');
        const memberUid = pathParts[pathParts.length - 1] || '';
        if (teamIndex < 0 || !pathParts[teamIndex + 1] || memberUid !== auth.uid) return null;
        const role = normalizeWorkspaceRole(membership.role, { allowOwner: true });
        return {
          teamId: pathParts[teamIndex + 1],
          role,
          suspended: role === 'owner' ? false : Boolean(membership.suspended),
          mustChangePassword: Boolean(membership.mustChangePassword),
          blockedCommands: normalizeBlockedCommands(membership.blockedCommands),
          permissions: normalizeWorkspacePermissions(role, membership.permissions),
          visibleModules: normalizeWorkspaceModules(role, membership.visibleModules),
          serverIds: normalizeWorkspaceServers(role, membership.serverIds)
        };
      })
      .filter(Boolean);
  } catch (error) {
    // Older deployed rules may not allow this collection-group lookup yet.
    if (isRecoverableCloudDataError(error) || error.body?.error?.status === 'FAILED_PRECONDITION') return null;
    throw error;
  }
}

async function teamSnapshot(options = {}) {
  const auth = options.auth || (await requireAuthSession());
  const settings = options.settings || (await readSettings());
  const lightweight = Boolean(options.lightweight);
  const pending = lightweight ? [] : options.pendingInvites || await queryPendingInvites(auth.email);
  const profile = options.profile || (await readUserProfile(auth.uid)) || (await writeUserProfile(auth));
  const grants = await workspaceInvitations().resolve(auth, pending || []);
  const profileTeamRefs = [...(Array.isArray(profile.teams) ? profile.teams : []), ...grants.refs];
  const discoveredMemberships = await queryUserMemberships(auth);
  const membershipByTeamId = new Map(
    (discoveredMemberships || []).map((membership) => [String(membership.teamId), membership])
  );
  const teamRefsById = new Map(
    profileTeamRefs
      .filter((teamRef) => teamRef?.teamId)
      .map((teamRef) => [String(teamRef.teamId), teamRef])
  );
  for (const membership of discoveredMemberships || []) {
    const existing = teamRefsById.get(String(membership.teamId)) || {};
    teamRefsById.set(String(membership.teamId), { ...existing, ...membership });
  }
  if (discoveredMemberships === null && settings.activeTeamId && !teamRefsById.has(String(settings.activeTeamId))) {
    const savedForCurrentAccount = String(settings.activeTeamUid || '') === String(auth.uid);
    teamRefsById.set(String(settings.activeTeamId), {
      teamId: settings.activeTeamId,
      name: savedForCurrentAccount ? settings.activeTeamName || '' : ''
    });
  }
  const teamRefs = [...teamRefsById.values()];
  const teamDocumentsById = new Map();
  const teams = (
    await Promise.all(
      teamRefs.map(async (teamRef) => {
        try {
          const discoveredMembership = membershipByTeamId.get(String(teamRef.teamId));
          const [team, member] = await Promise.all([
            getDoc(['teams', teamRef.teamId]),
            discoveredMembership
              ? Promise.resolve(discoveredMembership)
              : getDoc(['teams', teamRef.teamId, 'members', auth.uid])
          ]);
          if (!team || (!member && String(team.ownerUid || '') !== String(auth.uid))) return null;
          teamDocumentsById.set(String(team.id), team);
          const access = resolveWorkspaceAccess(team, member, auth.uid);
          if (access.suspended) return null;
          return {
            id: team.id,
            name: team.name || teamRef.name || 'Team',
            ownerUid: team.ownerUid || '',
            ownerEmail: team.ownerEmail || '',
            avatar: team.avatar || '',
            role: access.role,
            suspended: access.role === 'owner' ? false : Boolean(access.suspended),
            mustChangePassword: Boolean(access.mustChangePassword),
            blockedCommands: access.blockedCommands,
            permissions: access.permissions,
            visibleModules: access.visibleModules,
            serverIds: access.serverIds,
            createdAt: team.createdAt || ''
          };
        } catch (error) {
          if (error?.status === 403) return null;
          throw error;
        }
      })
    )
  ).filter(Boolean);

  if (discoveredMemberships) {
    const repairedTeamRefs = teams.map((team) => ({
      teamId: team.id,
      name: team.name,
      role: team.role
    }));
    const normalizeRefs = (refs) => (refs || [])
      .map((team) => ({ teamId: String(team.teamId || ''), name: String(team.name || ''), role: String(team.role || '') }))
      .sort((left, right) => left.teamId.localeCompare(right.teamId));
    if (JSON.stringify(normalizeRefs(profileTeamRefs)) !== JSON.stringify(normalizeRefs(repairedTeamRefs))) {
      await writeUserProfile(auth, { teams: repairedTeamRefs });
    }
  }

  const assigned = options.preferNewAccess && grants.refs.find(ref => teams.some(team => team.id === ref.teamId));
  let activeTeamId = assigned?.teamId || settings.activeTeamId;
  if (activeTeamId && !teams.some((team) => team.id === activeTeamId)) activeTeamId = '';
  if (!activeTeamId && teams.length) activeTeamId = teams[0].id;
  if (activeTeamId !== settings.activeTeamId) {
    const latest = await readSettings();
    if (latest.mode !== 'cloud' || latest.auth?.uid !== auth.uid || latest.activeTeamId !== settings.activeTeamId) {
      throw new Error('The signed-in account or workspace has changed.');
    }
    await writeSettings({
      ...latest,
      activeTeamId,
      activeTeamName: teams.find((team) => team.id === activeTeamId)?.name || '',
      activeTeamUid: activeTeamId ? auth.uid : ''
    });
  }

  const activeTeam = teams.find((team) => team.id === activeTeamId) || null;
  const canViewMembers = hasWorkspacePermission(activeTeam, 'members.view');
  const canManageInvites = hasWorkspacePermission(activeTeam, 'members.invite');
  const activeTeamDocument = activeTeamId ? teamDocumentsById.get(String(activeTeamId)) || null : null;
  const [activeTeamDoc, members, teamInvites] = await Promise.all([
    Promise.resolve(activeTeamDocument),
    !lightweight && activeTeamId && canViewMembers
      ? listCollection(['teams', activeTeamId, 'members']).then((items) =>
          items.map((member) => resolveWorkspaceAccess(activeTeamDocument, member, member.uid))
        )
      : Promise.resolve([]),
    !lightweight && activeTeamId && canManageInvites ? listCollection(['teams', activeTeamId, 'invites']) : Promise.resolve([])
  ]);
  if (activeTeamId && activeTeamDoc) {
    cloudUnlock = { teamId: activeTeamId, key: deriveWorkspaceKey(activeTeamDoc) };
  } else {
    cloudUnlock = { teamId: '', key: null };
  }
  const memberEmails = new Set(members.map((member) => emailKey(member.emailLower || member.email)));
  const pendingTeamInvites = teamInvites.filter((invite) =>
    invite.status === 'pending' && !memberEmails.has(emailKey(invite.emailLower || invite.email))
  );
  if (pendingTeamInvites.length) {
    await Promise.allSettled(pendingTeamInvites.filter(invite => invite.accessMethod !== 'google').map(syncInviteInboxDocument));
  }
  const joinedTeamIds = new Set(teams.map((team) => String(team.id || '')));
  const invites = grants.invites.filter((invite) => !joinedTeamIds.has(String(invite.teamId || '')));

  return {
    teams,
    activeTeamId,
    activeTeam,
    members,
    teamInvites: pendingTeamInvites,
    invites,
    cloudError: grants.cloudError || (pending === null && verifiedGoogleEmail(auth)
      ? 'Could not check Google workspace access. Check your connection and Firestore rules.' : ''),
    permissionCatalog: WORKSPACE_PERMISSION_CATALOG,
    moduleCatalog: WORKSPACE_MODULE_CATALOG,
    unlocked: Boolean(activeTeamId && activeTeamDoc)
  };
}

function emptyTeamSnapshot(cloudError = '') {
  return {
    teams: [],
    activeTeamId: '',
    activeTeam: null,
    members: [],
    teamInvites: [],
    invites: [],
    permissionCatalog: WORKSPACE_PERMISSION_CATALOG,
    moduleCatalog: WORKSPACE_MODULE_CATALOG,
    unlocked: false,
    cloudError
  };
}

function cachedTeamSnapshot(settings, auth, cloudError = '') {
  const authUid = String(auth?.uid || '');
  const accountCaches = settings?.cloudWorkspaceCaches && typeof settings.cloudWorkspaceCaches === 'object'
    ? settings.cloudWorkspaceCaches
    : {};
  const legacyCache = settings?.cloudWorkspaceCache;
  const cache = accountCaches[authUid] || (
    legacyCache && String(legacyCache.uid || '') === authUid ? legacyCache : null
  );
  let teams = cache && String(cache.uid || '') === authUid && Array.isArray(cache.teams)
    ? cache.teams
    : [];
  if (
    !teams.length &&
    settings?.activeTeamId &&
    settings?.activeTeamName &&
    String(settings.activeTeamUid || '') === authUid
  ) {
    teams = [{ id: settings.activeTeamId, name: settings.activeTeamName, role: 'member' }];
  }
  if (!teams.length) return emptyTeamSnapshot(cloudError);
  const cachedActiveTeamId = cache?.activeTeamId || '';
  const activeTeamId = teams.some((team) => team.id === cachedActiveTeamId)
    ? cachedActiveTeamId
    : teams.some((team) => team.id === settings.activeTeamId)
      ? settings.activeTeamId
    : teams[0]?.id || '';
  return {
    ...emptyTeamSnapshot(cloudError),
    teams,
    activeTeamId,
    activeTeam: teams.find((team) => team.id === activeTeamId) || null,
    unlocked: Boolean(activeTeamId)
  };
}

function switchedTeamSnapshot(settings, auth, team, member) {
  const cached = cachedTeamSnapshot(settings, auth);
  const access = resolveWorkspaceAccess(team, member, auth.uid);
  const activeTeam = {
    id: String(team.id || ''),
    name: team.name || 'Workspace',
    ownerUid: team.ownerUid || '',
    ownerEmail: team.ownerEmail || '',
    avatar: team.avatar || '',
    role: access.role,
    suspended: access.role === 'owner' ? false : Boolean(access.suspended),
    mustChangePassword: Boolean(access.mustChangePassword),
    blockedCommands: access.blockedCommands,
    permissions: access.permissions,
    visibleModules: access.visibleModules,
    serverIds: access.serverIds,
    createdAt: team.createdAt || ''
  };
  const existingIndex = cached.teams.findIndex((item) => String(item.id) === activeTeam.id);
  const teams = [...cached.teams];
  if (existingIndex >= 0) teams[existingIndex] = activeTeam;
  else teams.push(activeTeam);
  return {
    ...cached,
    teams,
    activeTeamId: activeTeam.id,
    activeTeam,
    unlocked: true,
    cloudError: ''
  };
}

async function cacheTeamSnapshot(auth, snapshot) {
  const latestSettings = await readSettings();
  const activeTeamName = snapshot.teams.find((team) => team.id === snapshot.activeTeamId)?.name || '';
  const snapshotContextStillCurrent = String(latestSettings.auth?.uid || '') === String(auth.uid || '')
    && String(latestSettings.activeTeamId || '') === String(snapshot.activeTeamId || '');
  const cloudWorkspaceCache = {
    uid: auth.uid,
    teams: snapshot.teams,
    activeTeamId: snapshot.activeTeamId,
    updatedAt: nowIso()
  };
  await writeSettings({
    ...latestSettings,
    ...(snapshotContextStillCurrent ? {
      activeTeamName,
      activeTeamUid: snapshot.activeTeamId ? auth.uid : ''
    } : {}),
    cloudWorkspaceCache,
    cloudWorkspaceCaches: {
      ...(latestSettings.cloudWorkspaceCaches || {}),
      [auth.uid]: cloudWorkspaceCache
    }
  });
}

async function safeTeamSnapshot(options = {}) {
  try {
    const auth = options.auth || (await requireAuthSession());
    const snapshot = await teamSnapshot({ ...options, auth });
    await cacheTeamSnapshot(auth, snapshot);
    return snapshot;
  } catch (error) {
    if (!isRecoverableCloudDataError(error)) throw error;
    // A cached role cannot establish current membership after a network failure.
    return emptyTeamSnapshot(error.message || 'Cloud data is temporarily unavailable.');
  }
}

async function finishCloudAuth(auth, profilePatch = {}) {
  auth = await lookupAuthUser(auth);
  const currentSettings = await readSettings();
  const savedWorkspaceBelongsToActor = Boolean(currentSettings.activeTeamId)
    && String(currentSettings.activeTeamUid || '') === String(auth.uid || '');
  if (!savedWorkspaceBelongsToActor) cloudUnlock = { teamId: '', key: null };
  const settings = await writeSettings({
    ...currentSettings,
    setupComplete: true,
    mode: 'cloud',
    auth,
    ...(savedWorkspaceBelongsToActor ? {} : {
      activeTeamId: '',
      activeTeamName: '',
      activeTeamUid: ''
    })
  });
  if (needsEmailVerification(auth)) {
    return { session: publicSession(auth), requiresEmailVerification: true };
  }
  try {
    const profile = Object.keys(profilePatch).length ? await writeUserProfile(auth, profilePatch) : null;
    const teams = await teamSnapshot({ auth, settings, profile, preferNewAccess: true });
    await cacheTeamSnapshot(auth, teams);
    return { session: publicSession(auth), teams };
  } catch (error) {
    if (!isRecoverableCloudDataError(error)) throw error;
    const fallbackTeams = emptyTeamSnapshot(error.message || 'Could not verify workspace membership.');
    return { session: publicSession(auth), teams: fallbackTeams, cloudError: error.message };
  }
}

function initializeLocalWorkspaces(settings) {
  localService = new LocalCollaboration(path.join(app.getPath('userData'), 'workspaces.sqlite'), safeStorage,
    normalizeStoredProject, (from, affected) => {
      lanHost?.reconcile();
      sharedDesktop?.reconcile();
      localSessions.reconcile(from, affected);
    });
  localMode = localService.enabled && settings.mode !== 'cloud';
  if (localService.enabled) {
    lockWorkspaceProfile();
    try { finishLocalMigration(); }
    catch (error) { console.warn('Original host file still needs attention.', error.message); }
  }
  localSessions = new WorkspaceSessions(localService, link => {
    switch (link.kind) {
      case 'terminal': stopTerminal(link.id); break;
      case 'command': link.cancel?.(); break;
      case 'ftp': disconnectFtp(link.id); break;
      case 'server-monitoring': serverMonitoringSessionManager.stop(link.id); break;
      case 'rdp': rdpSessionManager?.stop(link.id).catch(() => {}); break;
      case 'vnc': vncSessionManager?.stop(link.id).catch(() => {}); break;
    }
  });
  localIpc = new LocalIpc(localService, localSessions, {
    primary: client => client === mainWindow?.webContents,
    stopMcpSshSessions,
    newWindow: createCollaborationWindow,
    start: startLocalSession,
    desktop: startLocalDesktop,
    desktopId: kind => (kind === 'vnc' ? vncSessionManager : rdpSessionManager)?.session?.id,
    command: executeSavedCommand,
    backup: localBackup,
    composeEmail: url => shell.openExternal(url),
    cleanup: client => {
      if (!localService.sessions.has(client)) sharedDesktop?.release(client);
      if (client === mainWindow?.webContents) clearMcpConnections();
      if (lanHost?.sharing?.owner === client && !localService.sessions.has(client)) lanHost.stop();
    },
    folder(uid, teamId) {
      const folder = path.join(app.getPath('userData'), 'transfers', uid, teamId);
      fsSync.mkdirSync(folder, { recursive: true, mode: 0o700 });
      return folder;
    },
    async cloud(client) {
      requireAccess(!collaboratorWindows.size, 'Close other local windows first.');
      const settings = await readSettings();
      await writeSettings({ ...settings, mode: 'cloud', auth: null, activeTeamId: '', activeTeamUid: '', activeTeamName: '' });
      localIpc.logout(client);
      sharedDesktop.host.close();
      localMode = false;
      return { setupComplete: true, mode: 'cloud', session: null, activeTeamId: '', firebase: await firebaseConfigStatus() };
    }
  });
  lanHost = new LanHost(localIpc, (channel, args) => sessionHandlers.get(channel)(null, ...args));
  const host = new WorkspaceHost(localIpc, (channel, peer, input) => {
    requireAccess(sessionActions.has(channel));
    return sessionHandlers.get(channel)({ sender: peer }, input);
  });
  sharedDesktop = new SharedDesktop(localIpc, host);
  if (localMode) host.resume();
}

function clearMcpConnections() {
  ++mcpWorkspaceGeneration;
  stopMcpSshSessions();
}

function bindLocalLifecycle(window) {
  const client = window.webContents;
  // Local sign-out reloads this exact page to discard all in-memory credentials.
  client.on('will-navigate', (event, url) => {
    if (url !== pathToFileURL(rendererPath).href) event.preventDefault();
  });
  const release = () => {
    lanWindows.get(client)?.release();
    if (localService.sessions.has(client) || localService.busy.has(client)) localIpc.logout(client);
  };
  client.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
    if (mainFrame && !inPlace) release();
  });
  client.on('render-process-gone', release);
  client.once('destroyed', release);
}

async function createCollaborationWindow(lan = false) {
  const window = new BrowserWindow({
    width: 1180, height: 780, minWidth: 980, minHeight: 640, title: lan ? 'DeployerX · LAN workspace' : 'DeployerX · Local sign-in',
    icon: APP_ICON, autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, backgroundThrottling: false, partition: 'local-' + crypto.randomUUID() }
  });
  collaboratorWindows.add(window);
  const client = window.webContents;
  if (lan) lanWindows.set(client, new LanWindow(client));
  window.once('closed', () => {
    lanWindows.get(client)?.release();
    lanWindows.delete(client);
    collaboratorWindows.delete(window);
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  bindLocalLifecycle(window);
  try {
    await window.loadFile(rendererPath);
    window.show();
    return true;
  } catch (error) {
    if (!window.isDestroyed()) window.destroy();
    throw error;
  }
}

async function enableLocalAccounts(client, input) {
  requireAccess(!localService.enabled && !enablingLocal && client === mainWindow?.webContents);
  enablingLocal = true;
  try {
    requireAccess((await readSettings()).mode === 'offline', 'Select Local mode first.');
    requireAccess(safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text',
      'Unlock the system credential store before setting up local accounts.');
    requireAccess(!offlineWrites, 'A host is being saved. Please retry in a moment.');
    lockWorkspaceProfile();
    const result = await localService.authenticate(client, 'enable', input, () => readStore({ migrating: true }));
    localMode = true;
    try { finishLocalMigration(); }
    catch { result.migrationWarning = 'Accounts are enabled. The original host file could not be cleared. Keep projects.json private and retry by restarting.'; }
    emergencyStop();
    clearMcpConnections();
    await Promise.allSettled([rdpSessionManager?.closeAll(), vncSessionManager?.closeAll()]);
    return result;
  } finally {
    enablingLocal = false;
  }
}

// Validate the actual sending frame before choosing an adapter. Both invoke
// and the low-latency terminal send path pass through this boundary.
function dispatchWorkspaceIpc(channel, event, args, handler) {
  const client = event.sender;
  const primary = client === mainWindow?.webContents;
  requireAccess((primary || [...collaboratorWindows].some(w => w.webContents === client)) &&
    event.senderFrame && event.senderFrame === client.mainFrame &&
    event.senderFrame.url.split('#')[0] === pathToFileURL(rendererPath).href, 'Unknown application window.');
  const legacy = () => channel.startsWith('mcp-integration:')
    ? dispatchMcpIntegration(channel, scope => channel === 'mcp-integration:rotate-token' ? handler(event, scope) : handler(event, ...args))
    : handler(event, ...args);
  const guest = lanWindows.get(client);
  if (guest) return guest.dispatch(channel, args, legacy);
  if (channel === 'lan:open') return createCollaborationWindow(true);
  if (channel.startsWith('lan:')) {
    requireAccess(localMode && primary);
    if (channel === 'lan:status') return lanHost.status(client);
    if (channel === 'lan:start') return lanHost.start(client, args[0]);
    requireAccess(channel === 'lan:stop');
    lanHost.authorize(client);
    lanHost.stop();
    return lanHost.status(client);
  }
  if (localMode) return sharedDesktop.dispatch(client, channel, args, legacy);
  requireAccess(primary);
  if (channel === 'local:enable') return enableLocalAccounts(client, args[0]);
  if (enablingLocal && !channel.endsWith('-sync')) throw new Error('Local accounts are being set up.');
  if (channel === 'setup:setMode') {
    return legacy().then(result => {
      if (args[0] === 'offline' && localService.enabled) {
        localMode = true;
        sharedDesktop.host.resume();
      }
      return localMode ? { setupComplete: true, mode: 'local', primary: true, session: null }
        : { setupComplete: result.setupComplete, mode: result.mode, firebase: result.firebase, activeTeamId: result.activeTeamId };
    });
  }
  if (['teams:switch', 'teams:create', 'teams:delete', 'teams:acceptInvite', 'auth:logout'].includes(channel)) {
    return legacy().then(result => {
      stopPreviousWorkspace();
      return result;
    });
  }
  if (['terminal:start', 'ftp:connect', 'server-monitoring:start', 'rdp:start', 'vnc:start'].includes(channel)) {
    return startStoredSession(channel, args[0], legacy);
  }
  if (channel.startsWith('mcp-integration:') || channel === 'cloud:import-local' ||
      ['projects:import', 'account:import'].includes(channel)) {
    return (async () => {
      if ((await readSettings()).mode === 'cloud') {
        const actor = await ensureActiveWorkspacePermission('server.view');
        requireAccess(actor?.role === 'owner', 'Only a workspace owner can perform this action.');
      }
      return legacy();
    })();
  }
  return legacy();
}

function stopPreviousWorkspace() {
  emergencyStop();
  clearMcpConnections();
  rdpSessionManager?.closeAll().catch(() => {});
  vncSessionManager?.closeAll().catch(() => {});
}

async function startStoredSession(channel, input, legacy) {
  const { mode } = await readSettings();
  if (mode === 'cloud') {
    const id = input.projectId || input.project?.id;
    const actor = await ensureActiveWorkspacePermission('server.terminal.open');
    ensureWorkspaceServerAllowed(actor, id);
    const store = await readCloudStoreForMember(actor);
    const saved = store.projects.find(p => p.id === id);
    requireAccess(saved, 'This host is unavailable.');
    const kind = channel.split(':')[0];
    const module = kind === 'server-monitoring' ? 'monitoring' : kind === 'terminal' ? 'ssh' : 'hosts';
    requireAccess(actor.visibleModules.includes('*') || actor.visibleModules.includes(module));
    if (kind === 'rdp' || kind === 'vnc') {
      requireAccess(saved.serverType === kind);
      input[kind] = saved[kind];
    } else {
      input.project = kind === 'ftp' ? fileConnectionFor(saved, input) : connectionFor(saved, 'ssh', input.sshUserId);
    }
  }
  requireAccess(!localMode);
  return legacy();
}

async function startLocalSession(link, project, input) {
  const { kind, id: sessionId, projectId } = link;
  if (kind === 'terminal') {
    await startTerminal(project, sessionId, input, link);
    return { sessionId };
  }
  if (kind === 'ftp') {
    const result = await connectFtp(project, sessionId, input.protocol);
    return { ok: true, ...result };
  }
  const invalid = validateConnectionProject(project, { requireSsh: true });
  if (invalid) throw new Error(invalid);
  return serverMonitoringSessionManager.start({ sessionId, projectId, project, connectionConfig: toConnectionConfig(project) });
}

async function startLocalDesktop(client, kind, project) {
  const session = localService.sessions.get(client);
  const teamId = session.teamId;
  const result = await startDesktopSession({ sender: client }, kind, { projectId: project.id }, project);
  try {
    requireAccess(localService.sessions.get(client) === session && session.teamId === teamId);
    localSessions.open(client, kind, result.sessionId, project.id);
    return { ...result, password: project[kind].password, allowDesktopFiles: localService.deviceOwner(client) };
  } catch (error) {
    await (kind === 'vnc' ? vncSessionManager : rdpSessionManager).stop(result.sessionId);
    throw error;
  }
}

function executeSavedCommand(link, project, command) {
  const connection = new Client();
  return new Promise((resolve, reject) => {
    let network, finished = false;
    const finish = (error, result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      connection.end();
      network?.release().catch(() => {});
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error('Command timed out.')), 60000);
    link.cancel = () => finish(new Error('Command canceled.'));
    connection.once('error', finish);
    connection.once('close', () => finish(new Error('SSH connection closed.')));
    connection.once('ready', () => {
      if (finished) return;
      localSessions.connected(link);
      connection.exec(command, (error, stream) => {
        if (error) return finish(error);
        const chunks = [];
        let bytes = 0;
        const collect = data => { bytes = appendMcpCommandOutput(chunks, data, bytes); };
        stream.on('data', collect);
        stream.stderr?.on('data', collect);
        stream.once('error', finish);
        stream.once('close', code => finish(null, { code, output: Buffer.concat(chunks).toString('utf8'), truncated: bytes > 1048576 }));
      });
    });
    connectClientWithProjectRoute(connection, project, toConnectionConfig(project), { isCurrent: () => !finished })
      .then(resource => {
        network = resource;
        if (finished) resource.release().catch(() => {});
      }).catch(finish);
  });
}

function createWindow(options = {}) {
  Menu.setApplicationMenu(null);
  const theme = applyWindowTheme(readThemePreferenceSync());

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 980,
    minHeight: 640,
    title: 'DeployerX',
    icon: APP_ICON,
    show: options.show !== false,
    autoHideMenuBar: true,
    backgroundColor: theme.terminal.background,
    ...(process.platform === 'win32' && {
      titleBarStyle: 'hidden',
      titleBarOverlay: { ...theme.titleBar, height: 42 }
    }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      ...(localMode ? { partition: 'local-' + crypto.randomUUID() } : {}),
      backgroundThrottling: false
    }
  });

  vncSessionManager = new VncSessionManager({
    onEvent: (event) => {
      if (event.type === 'proxy-stopped') {
        localSessions?.release(localSessions.links.get(event.sessionId));
        if (!vncSessionManager?.session && !rdpSessionManager?.session && vncKeyboard) {
          if (mainWindow && !mainWindow.isDestroyed()) vncKeyboard.setEnabled(false);
          vncKeyboard.stopCapture();
        }
      }
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('vnc:event', event);
      if (event.type === 'proxy-stopped') {
        return Promise.allSettled([releaseDesktopNetworkSession(event.sessionId), vncLocalFiles.closeSession(event.sessionId), vncClipboard.closeSession(event.sessionId)]);
      }
    }
  });
  vncKeyboard = createVncKeyboard(mainWindow, {
    onKey: (key) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('vnc:key', key); },
    onError: (message) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('vnc:keyboard-error', message); }
  });
  mainWindow.on('blur', () => vncKeyboard?.setEnabled(false));
  mainWindow.webContents.on('render-process-gone', () => {
    desktopStartGeneration++;
    vncKeyboard?.setEnabled(false);
    vncSessionManager?.closeAll().catch(() => {});
    rdpSessionManager?.closeAll().catch(() => {});
  });
  rdpSessionManager = new RdpSessionManager({
    confirmCertificateChange: ({ destination, fingerprint }, signal) => {
      return requestInAppConfirmation({
        message: 'Remote Desktop certificate changed',
        detail: 'This server presented a different certificate since you last connected. Check this fingerprint with the server administrator before continuing. Trust lasts until DeployerX closes.',
        identity: { address: destination, fingerprint },
        confirmLabel: 'Trust certificate'
      }, signal);
    },
    onEvent: (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('rdp:event', event);
      if (event.type === 'proxy-stopped') {
        if (!rdpSessionManager?.session && !vncSessionManager?.session && vncKeyboard) {
          if (mainWindow && !mainWindow.isDestroyed()) vncKeyboard.setEnabled(false);
          vncKeyboard.stopCapture();
        }
        localSessions?.release(localSessions.links.get(event.sessionId));
        return Promise.allSettled([releaseDesktopNetworkSession(event.sessionId), rdpClipboard.closeSession(event.sessionId)]);
      }
    }
  });

  // SSH scripts and remote desktop transports keep their timing in the tray.
  // Tell presentation-only work when a window with unthrottled timers is hidden.
  const publishVisibility = () => {
    mainWindow.webContents.send('app:visibility', mainWindow.isVisible() && !mainWindow.isMinimized());
  };
  for (const event of ['hide', 'show', 'minimize', 'restore']) mainWindow.on(event, publishVisibility);
  mainWindow.webContents.once('did-finish-load', publishVisibility);
  mainWindow.setMenu(null);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  bindLocalLifecycle(mainWindow);
  mainWindow.on('close', (event) => {
    if (isAppQuitting) return;
    event.preventDefault();
    mainWindow.hide();
    if (process.platform === 'darwin') app.dock?.hide();
  });
  mainWindow.on('enter-full-screen', () => {
    if (mainWindowFullscreenOwner === 'vnc') mainWindow?.webContents.send('vnc:fullscreen-changed', true);
    if (mainWindowFullscreenOwner === 'server-monitoring') mainWindow?.webContents.send('server-monitoring:fullscreen-changed', true);
  });
  mainWindow.on('leave-full-screen', () => {
    const owner = mainWindowFullscreenOwner;
    mainWindowFullscreenOwner = null;
    if (owner === 'vnc') {
      mainWindow?.webContents.send('vnc:fullscreen-changed', false);
      restoreVncWindowState();
    }
    if (owner === 'server-monitoring') {
      mainWindow?.webContents.send('server-monitoring:fullscreen-changed', false);
      restoreServerMonitoringWindowState();
    }
  });
  mainWindow.on('closed', () => {
    desktopStartGeneration++;
    vncLocalFiles.closeSession();
    vncKeyboard?.close();
    vncKeyboard = null;
    emergencyStop();
    rdpSessionManager?.closeAll().catch(() => {});
    vncSessionManager?.closeAll().catch(() => {});
    releaseAllVncNetworkSessions().catch(() => {});
    releaseAllWindowsVpnProfiles().catch(() => {});
    rdpSessionManager = null;
    vncSessionManager = null;
    vncRestoreWindowState = null;
    mainWindow = null;
  });
  mainWindow.webContents.on('console-message', (event) => {
    if (!['warning', 'error'].includes(event.level)) return;
    console.error(`[renderer] ${event.message} (${event.sourceId}:${event.lineNumber})`);
  });
  mainWindow.webContents.once('did-finish-load', () => {
    sendUpdateStateToRenderer();
  });
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || isAppQuitting) return;
    handleApplicationStartupFailure(new Error(
      `The DeployerX window could not load (${errorCode}): ${errorDescription || validatedURL || 'unknown renderer error'}`
    ));
  });
  mainWindow.webContents.on('render-process-gone', (_event, details = {}) => {
    if (isAppQuitting) return;
    const reason = String(details.reason || 'unknown renderer failure');
    handleApplicationStartupFailure(new Error(`The DeployerX renderer stopped unexpectedly: ${reason}.`));
  });
  mainWindowLoadPromise = mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html')).catch((error) => {
    handleApplicationStartupFailure(error);
  });
}

function toConnectionConfig(project) {
  const ssh = project.ssh || {};
  const config = {
    host: ssh.host,
    port: Number(ssh.port || 22),
    username: ssh.username,
    readyTimeout: Number(ssh.timeout || 20000),
    keepaliveInterval: 15000,
    keepaliveCountMax: 4
  };

  if (ssh.authType === 'key') {
    config.privateKey = ssh.privateKey;
    if (ssh.passphrase) config.passphrase = ssh.passphrase;
  } else {
    config.password = ssh.password;
  }

  return config;
}

function normalizeProjectProxy(proxy = {}) {
  return {
    mode: ['none', 'windows-vpn', 'socks5', 'http-connect'].includes(String(proxy.mode || '')) ? String(proxy.mode) : 'none',
    windowsVpnProfile: String(proxy.windowsVpnProfile || '').trim(),
    host: String(proxy.host || '').trim(),
    port: proxy.port === '' || proxy.port == null ? '' : Number(proxy.port || ''),
    username: String(proxy.username || '').trim(),
    password: String(proxy.password || '')
  };
}

function proxyModeUsesManualEndpoint(mode) {
  return mode === 'socks5' || mode === 'http-connect';
}

function projectProxyValidationError(project) {
  const proxy = normalizeProjectProxy(project?.proxy || {});
  if (['vnc', 'rdp'].includes(project?.serverType) && proxyModeUsesManualEndpoint(proxy.mode)) {
    return `${project.serverType.toUpperCase()} connections currently support only direct access or a Windows VPN profile.`;
  }
  if (proxy.mode === 'windows-vpn' && !proxy.windowsVpnProfile) return 'Windows VPN profile is required.';
  if (proxyModeUsesManualEndpoint(proxy.mode) && !proxy.host) return 'Proxy host is required.';
  if (proxyModeUsesManualEndpoint(proxy.mode) && !(Number(proxy.port || 0) > 0)) return 'Proxy port is required.';
  return null;
}

function normalizeWindowsVpnProfilesOutput(stdout = '') {
  const raw = String(stdout || '').trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list
    .map((profile) => ({
      name: String(profile?.Name || profile?.name || '').trim(),
      connected: String(profile?.ConnectionStatus || profile?.connectionStatus || '').trim().toLowerCase() === 'connected'
    }))
    .filter((profile) => profile.name);
}

async function listWindowsVpnProfiles() {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-Command', 'Get-VpnConnection | Select-Object Name, ConnectionStatus | ConvertTo-Json -Compress'],
      { windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 }
    );
    return normalizeWindowsVpnProfilesOutput(stdout);
  } catch (error) {
    const detail = String(error?.stderr || error?.stdout || error?.message || '').trim();
    if (/cannot find/i.test(detail) || /no msft_vpnconnection/i.test(detail)) return [];
    throw new Error(detail ? `Could not load Windows VPN profiles. ${detail}` : 'Could not load Windows VPN profiles.');
  }
}

async function connectWindowsVpnProfile(profileName) {
  const name = String(profileName || '').trim();
  if (!name) throw new Error('Windows VPN profile is required.');
  try {
    await execFileAsync('rasdial.exe', [name], { windowsHide: true, timeout: 60000, maxBuffer: 1024 * 1024 });
  } catch (error) {
    const detail = `${error?.stdout || ''}\n${error?.stderr || ''}\n${error?.message || ''}`.trim();
    if (/already connected/i.test(detail)) return;
    throw new Error(detail ? `Could not connect Windows VPN profile "${name}". ${detail}` : `Could not connect Windows VPN profile "${name}".`);
  }
}

async function disconnectWindowsVpnProfile(profileName) {
  const name = String(profileName || '').trim();
  if (!name) return;
  try {
    await execFileAsync('rasdial.exe', [name, '/disconnect'], { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
  } catch (error) {
    const detail = `${error?.stdout || ''}\n${error?.stderr || ''}\n${error?.message || ''}`.trim();
    if (/no connections/i.test(detail) || /could not find/i.test(detail)) return;
    throw new Error(detail ? `Could not disconnect Windows VPN profile "${name}". ${detail}` : `Could not disconnect Windows VPN profile "${name}".`);
  }
}

function acquireWindowsVpnProfile(profileName) {
  return serializeVpnOperation(() => acquireWindowsVpnProfileLease(profileName));
}

async function acquireWindowsVpnProfileLease(profileName) {
  const name = String(profileName || '').trim();
  if (!name) throw new Error('Windows VPN profile is required.');
  const key = name.toLowerCase();
  const active = activeWindowsVpnProfiles.get(key);
  if (active) {
    active.count += 1;
    return {
      profileName: active.profileName,
      async release() {
        await releaseWindowsVpnProfileLease(key);
      }
    };
  }

  const profiles = await listWindowsVpnProfiles();
  const profile = profiles.find((item) => item.name.toLowerCase() === key);
  if (!profile) throw new Error(`Windows VPN profile "${name}" was not found on this device.`);
  if (!profile.connected) await connectWindowsVpnProfile(profile.name);

  activeWindowsVpnProfiles.set(key, {
    profileName: profile.name,
    count: 1,
    connectedByApp: !profile.connected
  });

  return {
    profileName: profile.name,
    async release() {
      await releaseWindowsVpnProfileLease(key);
    }
  };
}

function releaseWindowsVpnProfileLease(key) {
  return serializeVpnOperation(() => releaseVpnLease(key));
}

async function releaseVpnLease(key) {
  const active = activeWindowsVpnProfiles.get(key);
  if (!active) return;
  active.count -= 1;
  if (active.count > 0) return;
  activeWindowsVpnProfiles.delete(key);
  if (active.connectedByApp) await disconnectWindowsVpnProfile(active.profileName).catch(() => {});
}

async function releaseDesktopNetworkSession(id) {
  const access = activeVncNetworkSessions.get(id);
  activeVncNetworkSessions.delete(id);
  await access?.release?.();
}

async function releaseAllVncNetworkSessions() {
  const sessions = [...activeVncNetworkSessions.values()];
  activeVncNetworkSessions.clear();
  await Promise.all(sessions.map((networkAccess) => networkAccess?.release?.().catch(() => {})));
}

function releaseAllWindowsVpnProfiles() {
  return serializeVpnOperation(disconnectManagedVpnProfiles);
}

async function disconnectManagedVpnProfiles() {
  const profiles = [...activeWindowsVpnProfiles.values()];
  activeWindowsVpnProfiles.clear();
  await Promise.all(
    profiles.map((profile) => (profile?.connectedByApp ? disconnectWindowsVpnProfile(profile.profileName).catch(() => {}) : Promise.resolve()))
  );
}

function onceAsync(fn) {
  let settled = false;
  return async () => {
    if (settled) return;
    settled = true;
    await fn();
  };
}

function createConnectedSocket(host, port) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port: Number(port || 0) });
    const cleanup = () => {
      socket.removeListener('connect', onConnect);
      socket.removeListener('error', onError);
      socket.removeListener('timeout', onTimeout);
    };
    const onConnect = () => {
      cleanup();
      socket.setTimeout(0);
      socket.setNoDelay(true);
      resolve(socket);
    };
    const onError = (error) => {
      cleanup();
      socket.destroy();
      reject(error);
    };
    const onTimeout = () => {
      cleanup();
      socket.destroy();
      reject(new Error(`Timed out connecting to ${host}:${port}.`));
    };
    socket.setTimeout(20000);
    socket.once('connect', onConnect);
    socket.once('error', onError);
    socket.once('timeout', onTimeout);
  });
}

function readSocketUntil(socket, matcher) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const cleanup = () => {
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
      socket.removeListener('end', onClose);
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('Proxy connection closed before the handshake completed.'));
    };
    const onData = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const match = matcher(buffer);
      if (!match) return;
      cleanup();
      if (buffer.length > match.consume) socket.unshift(buffer.subarray(match.consume));
      resolve(buffer.subarray(0, match.consume));
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
    socket.once('end', onClose);
  });
}

function socksReplyMessage(code) {
  return {
    0x01: 'general SOCKS failure',
    0x02: 'connection blocked by ruleset',
    0x03: 'network unreachable',
    0x04: 'host unreachable',
    0x05: 'connection refused',
    0x06: 'TTL expired',
    0x07: 'command not supported',
    0x08: 'address type not supported'
  }[code] || `SOCKS server replied with code ${code}`;
}

async function openSocks5Socket(proxy, targetHost, targetPort) {
  const socket = await createConnectedSocket(proxy.host, proxy.port);
  try {
    const methods = proxy.username ? [0x00, 0x02] : [0x00];
    socket.write(Buffer.from([0x05, methods.length, ...methods]));
    const methodReply = await readSocketUntil(socket, (buffer) => (buffer.length >= 2 ? { consume: 2 } : null));
    if (methodReply[0] !== 0x05) throw new Error('SOCKS5 proxy returned an invalid handshake response.');
    if (methodReply[1] === 0xFF) throw new Error('SOCKS5 proxy rejected all authentication methods.');

    if (methodReply[1] === 0x02) {
      const username = Buffer.from(proxy.username || '', 'utf8');
      const password = Buffer.from(proxy.password || '', 'utf8');
      socket.write(Buffer.concat([
        Buffer.from([0x01, username.length]),
        username,
        Buffer.from([password.length]),
        password
      ]));
      const authReply = await readSocketUntil(socket, (buffer) => (buffer.length >= 2 ? { consume: 2 } : null));
      if (authReply[1] !== 0x00) throw new Error('SOCKS5 proxy authentication failed.');
    }

    const hostBytes = Buffer.from(String(targetHost || ''), 'utf8');
    const portBytes = Buffer.alloc(2);
    portBytes.writeUInt16BE(Number(targetPort || 0), 0);
    socket.write(Buffer.concat([
      Buffer.from([0x05, 0x01, 0x00, 0x03, hostBytes.length]),
      hostBytes,
      portBytes
    ]));

    const reply = await readSocketUntil(socket, (buffer) => {
      if (buffer.length < 5) return null;
      let replyLength = 0;
      if (buffer[3] === 0x01) replyLength = 10;
      else if (buffer[3] === 0x03) replyLength = 7 + buffer[4];
      else if (buffer[3] === 0x04) replyLength = 22;
      else return { consume: buffer.length };
      return buffer.length >= replyLength ? { consume: replyLength } : null;
    });
    if (reply[1] !== 0x00) throw new Error(`SOCKS5 proxy could not reach ${targetHost}:${targetPort} because ${socksReplyMessage(reply[1])}.`);
    return socket;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

async function openHttpConnectSocket(proxy, targetHost, targetPort) {
  const socket = await createConnectedSocket(proxy.host, proxy.port);
  try {
    const headers = [
      `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
      `Host: ${targetHost}:${targetPort}`
    ];
    if (proxy.username) {
      const credentials = Buffer.from(`${proxy.username}:${proxy.password || ''}`, 'utf8').toString('base64');
      headers.push(`Proxy-Authorization: Basic ${credentials}`);
    }
    headers.push('', '');
    socket.write(headers.join('\r\n'));
    const response = await readSocketUntil(socket, (buffer) => {
      const boundary = buffer.indexOf('\r\n\r\n');
      return boundary >= 0 ? { consume: boundary + 4 } : null;
    });
    const statusLine = response.toString('utf8').split('\r\n')[0] || '';
    const statusCode = Number(statusLine.split(' ')[1] || 0);
    if (statusCode !== 200) throw new Error(`HTTP proxy tunnel failed with ${statusLine || 'an unknown response'}.`);
    return socket;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

async function prepareProjectNetworkAccess(project, { targetHost, targetPort, protocol = 'ssh' } = {}) {
  const proxy = normalizeProjectProxy(project?.proxy || {});
  if (proxy.mode === 'none') return { sock: null, release: async () => {} };
  if (proxy.mode === 'windows-vpn') {
    const lease = await acquireWindowsVpnProfile(proxy.windowsVpnProfile);
    return {
      sock: null,
      release: onceAsync(async () => {
        await lease.release();
      })
    };
  }
  if (['rdp', 'vnc'].includes(protocol)) {
    throw new Error(`${protocol.toUpperCase()} currently supports only direct access or a Windows VPN profile.`);
  }

  const sock = proxy.mode === 'socks5'
    ? await openSocks5Socket(proxy, targetHost, targetPort)
    : await openHttpConnectSocket(proxy, targetHost, targetPort);

  return {
    sock,
    release: onceAsync(async () => {
      if (!sock.destroyed) sock.destroy();
    })
  };
}

async function connectClientWithProjectRoute(connection, project, config, { protocol = 'ssh', isCurrent } = {}) {
  const networkAccess = await prepareProjectNetworkAccess(project, {
    targetHost: config.host,
    targetPort: config.port,
    protocol
  });
  try {
    if (isCurrent && !isCurrent()) throw new Error('Connection request was cancelled.');
    connection.connect(networkAccess.sock ? { ...config, sock: networkAccess.sock } : config);
  } catch (error) {
    await networkAccess.release();
    throw error;
  }
  return networkAccess;
}

function normalizedConnectionPort(value, fallback = 0) {
  const port = Number(value || 0);
  if (!Number.isFinite(port) || port <= 0) return Number(fallback || 0);
  return port;
}

function isPlainFtpPort(value) {
  const port = normalizedConnectionPort(value, 0);
  return port === 21;
}

function toFtpConnectionConfig(project, protocol = 'auto') {
  const ssh = project.ssh || {};
  const ftp = project.ftp || {};
  const sshPort = normalizedConnectionPort(ssh.port, 22) || 22;
  const ftpPort = normalizedConnectionPort(ftp.port, 0);
  const useSsh = protocol !== 'ftp' && String(ssh.host || '').trim() !== '';
  const plainFtpEndpoint = protocol === 'ftp' || (protocol === 'auto' && !useSsh && isPlainFtpPort(ftpPort));

  if (plainFtpEndpoint) {
    return {
      protocol: 'ftp',
      host: String(ftp.host || '').trim(),
      port: ftpPort || 21,
      user: String(ftp.username || '').trim(),
      password: String(ftp.password || ''),
      secure: false
    };
  }

  const source = useSsh ? ssh : ftp;
  const authType = source.authType === 'key' || (!source.authType && source.privateKey) ? 'key' : 'password';

  const config = {
    protocol: 'sftp',
    host: source.host,
    port: useSsh ? sshPort : ftpPort || 22,
    username: source.username,
    readyTimeout: Number(ssh.timeout || 20000)
  };

  if (authType === 'key') {
    config.privateKey = source.privateKey;
    if (source.passphrase) config.passphrase = source.passphrase;
  } else {
    config.password = source.password;
  }

  return config;
}

function normalizeFtpConnectionError(error, project, config = {}) {
  const message = String(error?.message || '').trim();
  const handshakeTimeout = error?.level === 'client-timeout' || /timed out while waiting for handshake/i.test(message);
  if (!handshakeTimeout) return error;

  const host = String(config.host || project?.ssh?.host || project?.ftp?.host || '').trim();
  const port = normalizedConnectionPort(config.port, 22) || 22;
  return Object.assign(
    new Error(`Could not reach the SSH/SFTP service at ${host || 'the saved server'}:${port}. Check that SSH is reachable and that the saved file-transfer endpoint is an SFTP server.`),
    { code: 'SFTP_CONNECTION_TIMEOUT', cause: error }
  );
}

function normalizeTerminalConnectionError(error, project, config = {}) {
  const rawMessage = String(error?.message || error || '').trim();
  const message = rawMessage || 'The SSH connection failed without a diagnostic message.';
  const host = String(config.host || project?.ssh?.host || '').trim();
  const port = normalizedConnectionPort(config.port, 22) || 22;
  const username = String(config.username || project?.ssh?.username || '').trim();
  const endpoint = host ? `${host}:${port}` : 'the saved server';
  const lowerMessage = message.toLowerCase();
  let detail = message;

  if (
    error?.code === 'ETIMEDOUT'
    || error?.level === 'client-timeout'
    || /timed out|timeout|handshake/i.test(lowerMessage)
  ) {
    detail = `SSH connection timed out while connecting to ${endpoint}. Check that the server is online, the SSH service is running, and port ${port} is reachable.`;
  } else if (error?.code === 'ECONNREFUSED' || /econnrefused|connection refused/i.test(lowerMessage)) {
    detail = `SSH connection was refused by ${endpoint}. Check that the SSH service is running and listening on port ${port}.`;
  } else if (['ENOTFOUND', 'EAI_AGAIN'].includes(error?.code) || /enotfound|eai_again|getaddrinfo/i.test(lowerMessage)) {
    detail = `The SSH host "${host || 'saved server'}" could not be resolved. Check the hostname or IP address.`;
  } else if (
    /authentication|auth method|permission denied|password.*fail|all configured authentication methods failed/i.test(lowerMessage)
  ) {
    detail = `SSH authentication failed${username ? ` for user "${username}"` : ''} on ${endpoint}. Check the username, password, or private key.`;
  } else if (/enetunreach|ehostunreach|network is unreachable|host is unreachable/i.test(lowerMessage)) {
    detail = `The network could not reach SSH host ${endpoint}. Check the server address, VPN, proxy, and firewall rules.`;
  } else if (!/^ssh\s+connection\s+failed\b/i.test(message)) {
    detail = `SSH connection failed for ${endpoint}: ${message}`;
  }

  return Object.assign(new Error(detail), {
    code: error?.code || 'SSH_CONNECTION_FAILED',
    cause: error
  });
}

function projectHasSshDetails(project = {}) {
  const ssh = project.ssh || {};
  const users = Array.isArray(ssh.users) ? ssh.users : [];
  return Boolean(
    String(ssh.host || '').trim()
    || String(ssh.password || '').length
    || String(ssh.privateKey || '').trim()
    || String(ssh.passphrase || '').length
    || ssh.authType === 'key'
    || users.length > 1
    || !['', 'root'].includes(String(ssh.username || '').trim().toLowerCase())
  );
}

function projectHasFtpDetails(project = {}) {
  const ftp = project.ftp || {};
  return ['host', 'username', 'authType', 'password', 'privateKey', 'passphrase'].some(
    (field) => String(ftp[field] || '').trim() !== ''
  );
}

function validateConnectionProject(project, { requireSsh = false } = {}) {
  const proxyError = projectProxyValidationError(project);
  if (proxyError) return proxyError;
  if (['vnc', 'rdp'].includes(project?.serverType)) {
    const protocol = project.serverType === 'rdp' ? 'RDP' : 'VNC';
    const connection = protocol === 'RDP' ? project.rdp || {} : project.vnc || {};
    if (!project.name) return 'Host name is required.';
    if (!connection.host) return `Host or IP address is required.`;
    if (protocol === 'RDP' && !connection.username) return 'RDP username is required.';
    if (!connection.password) return `${protocol} password is required.`;
    return null;
  }
  const ssh = project.ssh || {};
  const ftp = project.ftp || {};
  const hasSsh = projectHasSshDetails(project);
  const hasFtp = projectHasFtpDetails(project);
  if (!project.name) return 'Host name is required.';
  if (requireSsh && !hasSsh) return 'This feature requires an SSH connection to the host.';
  if (!hasSsh && !hasFtp) return 'Configure an SSH or FTP connection for the host.';
  if (!hasSsh) {
    if (!ftp.host) return 'Enter the FTP host address.';
    if (!ftp.username) return 'Enter the FTP username.';
    const ftpAuthType = ftp.authType === 'key' ? 'key' : ftp.authType === 'password' ? 'password' : ftp.privateKey ? 'key' : ftp.password ? 'password' : '';
    if (!ftpAuthType) return 'Enter the FTP credentials.';
    if (isPlainFtpPort(ftp.port) && ftpAuthType !== 'password') return 'Plain FTP requires password authentication.';
    if (ftpAuthType === 'key' && !ftp.privateKey) return 'FTP private key is required.';
    if (ftpAuthType !== 'key' && !ftp.password) return 'FTP password is required.';
    return null;
  }
  if (!ssh.host) return 'Host or IP address is required.';
  if (!ssh.username) return 'SSH username is required.';
  if (ssh.authType === 'key' && !ssh.privateKey) return 'SSH private key is required.';
  if (ssh.authType !== 'key' && !ssh.password) return 'SSH password is required.';
  if (requireSsh) return null;
  if (hasFtp && ftp.authType === 'key' && !ftp.privateKey) return 'FTP private key is required.';
  if (hasFtp && isPlainFtpPort(ftp.port) && ftp.authType !== 'password') return 'Plain FTP requires password authentication.';
  if (hasFtp && ftp.authType === 'password' && !ftp.password) return 'FTP password is required.';
  return null;
}

function normalizeProjectSsh(ssh = {}) {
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
  return {
    host: String(ssh.host || '').trim(),
    port: Number(ssh.port || 22),
    username: defaultUser.username,
    authType: defaultUser.authType,
    password: defaultUser.password,
    privateKey: defaultUser.privateKey,
    passphrase: defaultUser.passphrase,
    timeout: Number(ssh.timeout || 20000),
    users,
    defaultUserId: defaultUser.id
  };
}

function normalizeProjectFtp(ftp = {}) {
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
    host: String(ftp.host || '').trim(),
    port: ftp.port === '' || ftp.port == null ? '' : Number(ftp.port || 22),
    username: defaultUser.username,
    authType: defaultUser.authType,
    password: defaultUser.password,
    privateKey: defaultUser.privateKey,
    passphrase: defaultUser.passphrase,
    users,
    defaultUserId: defaultUser.id
  };
}

function normalizeProjectImport(project) {
  const commands = Array.isArray(project?.commands)
    ? project.commands.map((command) => String(command)).filter((command) => command.trim())
    : typeof project?.commands === 'string'
      ? project.commands
          .split('\n')
          .map((command) => command.trim())
          .filter(Boolean)
      : [];
  const ssh = project?.ssh || {};
  const proxy = project?.proxy || {};
  const vnc = project?.vnc || {};
  const rdp = project?.rdp || {};
  const ftp = project?.ftp || {};

  return {
    ...project,
    id: project?.id ? String(project.id) : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name: String(project?.name || 'Imported server').trim() || 'Imported server',
    group: String(project?.group || '').trim(),
    pinned: Boolean(project?.pinned),
    serverType: ['rdp', 'vnc'].includes(project?.serverType) ? project.serverType : project?.serverType || 'ubuntu',
    commands,
    variables: project?.variables && typeof project.variables === 'object' ? project.variables : {},
    proxy: normalizeProjectProxy(proxy),
    ssh: normalizeProjectSsh(ssh),
    rdp: {
      host: rdp.host || '',
      port: Number(rdp.port || 3389),
      username: rdp.username || '',
      domain: rdp.domain || '',
      password: rdp.password || ''
    },
    vnc: {
      host: vnc.host || '',
      port: Number(vnc.port || 5900),
      username: vnc.username || '',
      password: vnc.password || ''
    },
    ftp: normalizeProjectFtp(ftp),
    updatedAt: new Date().toISOString()
  };
}

function readProjectImportFile(raw) {
  const parsed = JSON.parse(raw);
  const projects = Array.isArray(parsed) ? parsed : parsed?.projects;
  if (!Array.isArray(projects) || !projects.length) throw new Error('No hosts were found in that file.');
  return projects.map(normalizeProjectImport);
}

function importNameKey(item) {
  return String(item?.name || '').trim().toLowerCase();
}

function duplicateNames(existingItems, importedItems) {
  const existingNames = new Set(existingItems.map(importNameKey).filter(Boolean));
  const importedNameCounts = new Map();
  for (const item of importedItems) {
    const key = importNameKey(item);
    if (key) importedNameCounts.set(key, (importedNameCounts.get(key) || 0) + 1);
  }

  const names = importedItems
    .filter((item) => {
      const key = importNameKey(item);
      return key && (existingNames.has(key) || importedNameCounts.get(key) > 1);
    })
    .map((item) => String(item.name || '').trim())
    .filter(Boolean);

  return [...new Set(names)];
}

async function shouldReplaceDuplicateNames(itemLabel, names) {
  if (!names.length) return false;

  const preview = names.slice(0, 8).map((name) => `- ${name}`).join('\n');
  const overflow = names.length > 8 ? `\n- and ${names.length - 8} more` : '';
  return requestInAppConfirmation({
    message: `${names.length} duplicate ${itemLabel} name${names.length === 1 ? '' : 's'} found`,
    detail: `Replace will overwrite the duplicate ${itemLabel}${names.length === 1 ? '' : 's'}. Cancel will skip only these duplicates and import the rest.\n\n${preview}${overflow}`,
    confirmLabel: 'Replace'
  });
}

async function mergeImportsByName(existingItems, importedItems) {
  const items = [...existingItems];
  const duplicates = duplicateNames(items, importedItems);
  const replaceDuplicates = await shouldReplaceDuplicateNames('server', duplicates);
  const stats = { added: 0, replaced: 0, skipped: 0, duplicates: duplicates.length };

  for (const item of importedItems) {
    const name = importNameKey(item);
    const nameIndex = items.findIndex((existingItem) => importNameKey(existingItem) === name);

    if (nameIndex >= 0) {
      if (!replaceDuplicates) {
        stats.skipped += 1;
        continue;
      }
      items[nameIndex] = item;
      stats.replaced += 1;
      continue;
    }

    const idIndex = item.id ? items.findIndex((existingItem) => String(existingItem.id) === String(item.id)) : -1;
    if (idIndex >= 0) {
      items[idIndex] = item;
      stats.replaced += 1;
    } else {
      items.unshift(item);
      stats.added += 1;
    }
  }

  return { items, stats };
}

function emitTerminal(sessionId, type, payload) {
  if (localMode) {
    const link = localSessions.links.get(sessionId);
    if (link?.kind !== 'terminal') return;
    if (type === 'connected') localSessions.connected(link);
    if (type === 'log' && String(payload).includes(']1337;DeployerXPwd=')) {
      link.tracksPrompt = true;
      localSessions.idle(link);
    }
    if (!link.client.isDestroyed()) link.client.send('terminal:event', { sessionId, type, payload });
    if (type === 'failed' || type === 'closed') localSessions.release(link);
    return;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('terminal:event', { sessionId, type, payload });
  }
}

function emitMcpTerminal(project, type, payload, sessionId) {
  if (mcpProjectScopes.get(project) !== mcpWorkspaceGeneration) return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('mcp-terminal:event', {
    sessionId,
    projectId: String(project?.id || ''),
    projectName: String(project?.name || 'Server'),
    type,
    payload
  });
}

function mcpConnectionEntries(projectId, create = false) {
  const id = String(projectId || '');
  let entries = mcpSshConnections.get(id);
  if (!entries && create) {
    entries = new Set();
    mcpSshConnections.set(id, entries);
  }
  return entries || null;
}

function closeMcpConnection(entry, error = new Error('MCP session stopped.')) {
  if (entry.closed) return;
  entry.closed = true;
  clearTimeout(entry.idleTimer);
  const entries = mcpConnectionEntries(entry.projectId);
  entries?.delete(entry);
  if (!entries?.size) mcpSshConnections.delete(entry.projectId);
  entry.cancel?.(error);
  entry.connection.end();
  entry.networkAccess?.release().catch(() => {});
}

function stopMcpSshSessions(sessionId) {
  for (const entries of mcpSshConnections.values()) {
    for (const entry of entries) {
      if (sessionId !== undefined && entry.sessionId !== sessionId) continue;
      closeMcpConnection(entry);
      if (sessionId !== undefined) return true;
    }
  }
  return false;
}

function releaseMcpConnectionEntry(entry) {
  entry.cancel = null;
  entry.sessionId = null;
  if (entry.closed) return;
  entry.idleTimer = setTimeout(() => closeMcpConnection(entry), 60000);
  entry.idleTimer.unref?.();
}

async function managedMcpSshConnection(project) {
  const projectId = String(project.id || '');
  const sessionId = `mcp-${crypto.randomUUID()}`;
  const config = toConnectionConfig(project);
  const target = JSON.stringify([config.host, config.port, config.username]);
  const entries = mcpConnectionEntries(projectId, true);
  // Only an idle MCP transport can be reused. Interactive shells own their connections.
  const idle = [...entries].find(item => !item.sessionId && item.target === target);
  emitMcpTerminal(project, 'connecting', { username: config.username }, sessionId);
  if (idle) {
    clearTimeout(idle.idleTimer);
    idle.sessionId = sessionId;
    return { entry: idle, reused: true };
  }

  const connection = new Client();
  const entry = { projectId, sessionId, target, connection };
  entries.add(entry);
  try {
    await new Promise((resolve, reject) => {
      entry.cancel = reject;
      connection.once('ready', resolve);
      connection.on('error', error => closeMcpConnection(entry, error));
      connection.once('close', () => closeMcpConnection(entry, new Error('MCP SSH connection closed.')));
      connectClientWithProjectRoute(connection, project, config, {
        protocol: 'ssh',
        isCurrent: () => !entry.closed && mcpProjectScopes.get(project) === mcpWorkspaceGeneration
      }).then(access => {
        if (entry.closed) access.release().catch(() => {});
        else entry.networkAccess = access;
      }, reject);
    });
    return { entry, reused: false };
  } catch (error) {
    closeMcpConnection(entry, error);
    emitMcpTerminal(project, 'failed', String(error?.message || error), sessionId);
    throw error;
  }
}

function appendMcpCommandOutput(chunks, data, currentBytes) {
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const remaining = Math.max(0, 1024 * 1024 - currentBytes);
  if (remaining >= buffer.length) chunks.push(buffer);
  else if (remaining) chunks.push(Buffer.from(buffer.subarray(0, remaining)));
  return currentBytes + buffer.length;
}

async function executeManagedMcpSshCommand(project, command, timeoutMs, { onOutput } = {}) {
  await ensureWorkspaceCommandsAllowed([command]);
  const member = await ensureActiveWorkspacePermission('server.view');
  ensureWorkspaceServerAllowed(member, project.id);
  const validationError = validateConnectionProject(project, { requireSsh: true });
  if (validationError) throw new Error(validationError);
  // The first SSH command needs a renderer to retain its mirrored terminal transcript.
  if (isMcpAutostartMode()) {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow({ show: false });
    await mainWindowLoadPromise;
  }
  requireAccess(mcpProjectScopes.get(project) === mcpWorkspaceGeneration, 'The active workspace changed.');
  const { entry, reused } = await managedMcpSshConnection(project);
  requireAccess(mcpProjectScopes.get(project) === mcpWorkspaceGeneration, 'The active workspace changed.');
  const { connection, sessionId } = entry;
  let mirrorEndedWithCarriageReturn = false;
  const mirror = (type, payload) => {
    // Exec output has no PTY to translate LF into terminal CRLF; preserve CR across chunks.
    if (typeof payload === 'string' && payload.length) {
      const text = payload;
      payload = text.replace(/\n/g, (newline, offset) => {
        const hasCarriageReturn = offset === 0 ? mirrorEndedWithCarriageReturn : text[offset - 1] === '\r';
        return hasCarriageReturn ? newline : '\r\n';
      });
      mirrorEndedWithCarriageReturn = text.endsWith('\r');
    }
    emitMcpTerminal(project, type, payload, sessionId);
  };
  if (entry.closed) {
    mirror('failed', 'MCP SSH connection closed.');
    throw new Error('MCP SSH connection closed.');
  }
  mirror('started', { command, reusedConnection: reused });
  mirror('log', `\r\n\x1b[36m[MCP Agent]\x1b[0m $ ${command}\r\n`);

  return new Promise((resolve, reject) => {
    let settled = false;
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const stdout = [];
    const stderr = [];
    let stream;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      releaseMcpConnectionEntry(entry);
      if (error) {
        mirror('failed', String(error?.message || error));
        reject(error);
      } else {
        mirror('log', `\r\n\x1b[36m[MCP Agent]\x1b[0m command finished with exit code ${result.exit_code ?? 'unknown'}.\r\n`);
        mirror('completed', { exitCode: result.exit_code, signal: result.signal });
        resolve(result);
      }
    };
    entry.cancel = error => {
      finish(error);
      stream?.close?.();
    };
    const timer = setTimeout(() => {
      closeMcpConnection(entry, new Error(`SSH command timed out after ${timeoutMs} ms.`));
    }, timeoutMs);

    const onChannel = (error, channel) => {
      if (error) return finish(error);
      if (settled) { channel.close(); return; }
      stream = channel;
      channel.on('data', (data) => {
        if (settled) return;
        const text = data.toString();
        stdoutBytes = appendMcpCommandOutput(stdout, data, stdoutBytes);
        mirror('log', text);
        onOutput?.('stdout', text);
      });
      channel.stderr?.on('data', (data) => {
        if (settled) return;
        const text = data.toString();
        stderrBytes = appendMcpCommandOutput(stderr, data, stderrBytes);
        mirror('error', text);
        onOutput?.('stderr', text);
      });
      channel.on('close', (exitCode, signal) => finish(null, {
        exit_code: Number.isInteger(exitCode) ? exitCode : null,
        signal: signal || null,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
        stdout_truncated: stdoutBytes > 1024 * 1024,
        stderr_truncated: stderrBytes > 1024 * 1024,
        connection_reused: reused,
        live_session_id: sessionId
      }));
      channel.on('error', finish);
    };
    try { connection.exec(command, onChannel); }
    catch (error) { closeMcpConnection(entry, error); }
  });
}

function quoteTerminalShellPath(remotePath) {
  return `'${String(remotePath || '').replace(/'/g, `'\\''`)}'`;
}

function releaseTerminal(sessionId, terminal, { closeStream = false } = {}) {
  activeTerminals.delete(sessionId);
  clearTimeout(terminal.startupTimer);
  cancelTerminalUpload(sessionId);
  const { transport, connection } = terminal;
  transport.sessions.delete(sessionId);
  if (closeStream) terminal.stream?.close();
  if (transport.sessions.size) return;
  serverMonitoringSessionManager.stopByConnection(connection);
  connection.end();
  transport.networkAccess?.release().catch(() => {});
}

async function startTerminal(project, sessionId, size = {}, owner = {}, allowReuse = true) {
  const validationError = validateConnectionProject(project, { requireSsh: true });
  if (validationError) throw new Error(validationError);
  if (activeTerminals.has(sessionId)) throw new Error('Duplicate terminal session.');

  const connectionConfig = toConnectionConfig(project);
  // Match the authorized account and route, including changed credentials, without
  // keeping a second plaintext copy of the secrets in the lookup key.
  const key = crypto.createHash('sha256').update(JSON.stringify([
    owner.teamId, owner.uid, project.id, project.ssh.defaultUserId, connectionConfig, normalizeProjectProxy(project.proxy || {})
  ])).digest('hex');
  // Prefer the newest connection in case an older one already hit its shell limit.
  const existing = allowReuse && owner.client && project.id && [...activeTerminals.values()].findLast(tab =>
    tab.stream && !tab.stream.destroyed && tab.transport.client === owner.client && tab.transport.key === key);
  const transport = existing?.transport || { client: owner.client, key, connection: new Client(), sessions: new Set() };
  const { connection } = transport;
  const terminalState = { connection, transport, stream: null, projectId: String(project.id || ''), sftpUnavailable: false };
  const isCurrent = () => activeTerminals.get(sessionId) === terminalState;
  activeTerminals.set(sessionId, terminalState);
  transport.sessions.add(sessionId);

  const cols = Math.max(Number(size.cols || 120), 80);
  const rows = Math.max(Number(size.rows || 34), 24);
  const fail = error => emitTerminal(sessionId, 'failed', normalizeTerminalConnectionError(error, project, connectionConfig).message);
  const onShell = (error, stream) => {
    if (!isCurrent()) return stream?.close();
    if (error) {
      releaseTerminal(sessionId, terminalState);
      // Some servers limit the number of simultaneous shells per SSH connection.
      if (existing) return startTerminal(project, sessionId, size, owner, false).catch(fail);
      return fail(error);
    }
    terminalState.stream = stream;
    emitTerminal(sessionId, 'log', 'SSH connected.\r\n');
    attachTerminalStream(sessionId, terminalState, cols, rows, size.startupDirectory);
  };
  const openShell = () => {
    if (!isCurrent()) return;
    try {
      connection.shell({ term: 'xterm-256color', cols, rows, width: cols * 9, height: rows * 18 }, onShell);
    } catch (error) {
      onShell(error);
    }
  };
  if (existing) return openShell();

  // Each tab owns a PTY. Only a transport failure affects all of its tabs.
  const closeAll = error => {
    for (const id of transport.sessions) {
      releaseTerminal(id, activeTerminals.get(id));
      if (error) emitTerminal(id, 'failed', normalizeTerminalConnectionError(error, project, connectionConfig).message);
      else emitTerminal(id, 'closed', 'Terminal closed.');
    }
  };
  connection.once('ready', openShell);
  connection.on('error', closeAll);
  connection.once('close', () => closeAll());
  try {
    const access = await connectClientWithProjectRoute(connection, project, connectionConfig, { protocol: 'ssh', isCurrent });
    if (transport.sessions.size) transport.networkAccess = access;
    else await access.release();
  } catch (error) {
    if (!isCurrent()) return;
    releaseTerminal(sessionId, terminalState);
    throw normalizeTerminalConnectionError(error, project, connectionConfig);
  }
}

function attachTerminalStream(sessionId, terminalState, cols, rows, directory) {
  const { stream } = terminalState;
  const startupMarker = '\x1b]1337;DeployerXReady\x07';
  let startupOutput = '';
  let startupComplete = false;
  const emitStartupOutput = (type, data) => {
    if (activeTerminals.get(sessionId) !== terminalState) return;
    const text = data.toString();
    if (startupComplete) {
      emitTerminal(sessionId, type, text);
      return;
    }
    startupOutput += text;
    const markerIndex = startupOutput.indexOf(startupMarker);
    if (markerIndex < 0) return;
    startupComplete = true;
    clearTimeout(terminalState.startupTimer);
    const visibleOutput = startupOutput.slice(markerIndex + startupMarker.length);
    startupOutput = '';
    if (visibleOutput) emitTerminal(sessionId, type, visibleOutput);
  };
  terminalState.startupTimer = setTimeout(() => {
    if (startupComplete || activeTerminals.get(sessionId) !== terminalState) return;
    startupComplete = true;
    emitTerminal(sessionId, 'log', startupOutput);
    startupOutput = '';
  }, 5000);
  terminalState.startupTimer.unref?.();
  stream.on('data', (data) => emitStartupOutput('log', data));
  if (stream.stderr) {
    stream.stderr.on('data', (data) => emitStartupOutput('error', data));
  }
  stream.on('close', () => {
    if (activeTerminals.get(sessionId) !== terminalState) return;
    releaseTerminal(sessionId, terminalState);
    emitTerminal(sessionId, 'closed', 'Terminal closed.');
  });

  const promptDirectoryTracking = "if [ -n \"$BASH_VERSION\" ]; then PS1='\\[\\e]1337;DeployerXPwd=$PWD\\a\\]'\"$PS1\"; fi";
  const completionCaseHandling = "if [ -n \"$BASH_VERSION\" ]; then bind 'set completion-ignore-case on'; fi";
  const startupDirectory = String(directory || '').trim();
  const changeDirectory = startupDirectory ? `cd -- ${quoteTerminalShellPath(startupDirectory)}; ` : '';
  stream.write(`stty sane cols ${cols} rows ${rows}; ${promptDirectoryTracking}; ${completionCaseHandling}; ${changeDirectory}printf '\\r\\033[1A\\033[2K\\r'; printf '\\033]1337;DeployerXReady\\a'; stty echo echonl\n`);
  emitTerminal(sessionId, 'connected', 'Terminal connected.');
}

function resizeTerminal(sessionId, cols, rows) {
  const terminal = activeTerminals.get(sessionId);
  if (!terminal || !terminal.stream || !terminal.stream.setWindow) return false;
  const nextRows = Math.max(Number(rows || 34), 24);
  const nextCols = Math.max(Number(cols || 120), 80);
  terminal.stream.setWindow(nextRows, nextCols, nextRows * 18, nextCols * 9);
  return true;
}

function terminalSessionOrThrow(sessionId) {
  const terminal = activeTerminals.get(sessionId);
  if (!terminal?.connection) throw new Error('SSH session is not connected.');
  return terminal;
}

function execOnTerminalConnection(connection, command) {
  return new Promise((resolve, reject) => {
    connection.exec(command, (error, stream) => {
      if (error) {
        reject(error);
        return;
      }

      let stdout = '';
      let stderr = '';
      stream.on('data', (data) => {
        stdout += data.toString();
      });
      if (stream.stderr) {
        stream.stderr.on('data', (data) => {
          stderr += data.toString();
        });
      }
      stream.on('close', (code) => {
        if (code === 0) {
          resolve({ stdout, stderr });
          return;
        }

        reject(new Error(stderr.trim() || stdout.trim() || `Command exited with code ${code}.`));
      });
    });
  });
}

function normalizeRemotePath(remotePath = '.') {
  const value = String(remotePath || '.').trim().replace(/\\/g, '/').replace(/\/+/g, '/');
  return value || '.';
}

function remoteBaseName(remotePath = '') {
  const normalized = normalizeRemotePath(remotePath);
  if (normalized === '/' || normalized === '.') return '';
  return normalized.split('/').filter(Boolean).pop() || '';
}

function joinRemotePath(parentPath, childName) {
  const parent = normalizeRemotePath(parentPath);
  const child = String(childName || '').replace(/\\/g, '/').split('/').filter(Boolean).join('/');
  if (!child) return parent;
  if (parent === '.') return child;
  if (parent === '/') return `/${child}`;
  return `${parent.replace(/\/$/, '')}/${child}`;
}

function parentRemotePath(remotePath) {
  const normalized = normalizeRemotePath(remotePath);
  if (normalized === '/' || normalized === '.') return normalized;
  const absolute = normalized.startsWith('/');
  const parts = normalized.split('/').filter(Boolean);
  parts.pop();
  if (!parts.length) return absolute ? '/' : '.';
  return `${absolute ? '/' : ''}${parts.join('/')}`;
}

function normalizeLocalPath(localPath = '') {
  return path.resolve(String(localPath || app.getPath('home')));
}

function localKind(dirent, filePath) {
  if (dirent.isDirectory()) return 'folder';
  const extension = path.extname(filePath).replace('.', '').toLowerCase();
  return extension || 'file';
}

function assertPlainFileName(fileName, message = 'Enter a name.') {
  const name = String(fileName || '').trim();
  if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) throw new Error(message);
  return name;
}

async function listLocalDirectory(localPath = '') {
  const normalizedPath = normalizeLocalPath(localPath);
  const entries = await fs.readdir(normalizedPath, { withFileTypes: true });
  const items = await Promise.all(
    entries.map(async (entry) => {
      const itemPath = path.join(normalizedPath, entry.name);
      let stats = null;
      try {
        stats = await fs.stat(itemPath);
      } catch {
        stats = null;
      }

      const isDirectory = entry.isDirectory();
      return {
        name: entry.name,
        path: itemPath,
        type: isDirectory ? 'directory' : 'file',
        size: isDirectory ? 0 : Number(stats?.size || 0),
        modifiedAt: stats?.mtime ? stats.mtime.toISOString() : '',
        mode: localKind(entry, itemPath)
      };
    })
  );

  return {
    path: normalizedPath,
    parentPath: path.dirname(normalizedPath),
    items: items.sort((left, right) => {
      if (left.type !== right.type) return left.type === 'directory' ? -1 : 1;
      return left.name.localeCompare(right.name);
    })
  };
}

async function makeLocalDirectory(localDirectory, folderName) {
  const name = assertPlainFileName(folderName, 'Enter a folder name.');
  const folderPath = path.join(normalizeLocalPath(localDirectory), name);
  await fs.mkdir(folderPath);
  return { path: folderPath };
}

async function openLocalEntry(entry) {
  if (!entry?.path) throw new Error('Choose a local item to open.');
  const result = await shell.openPath(normalizeLocalPath(entry.path));
  if (result) throw new Error(result);
  return true;
}

async function openLocalEntryWith(entry) {
  if (!entry?.path) throw new Error('Choose a local item to open.');
  if (process.platform === 'win32') {
    const child = execFile('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', normalizeLocalPath(entry.path)], {
      detached: true,
      windowsHide: false
    });
    child.unref();
    return true;
  }
  return openLocalEntry(entry);
}

async function renameLocalEntry(entry, nextName) {
  if (!entry?.path) throw new Error('Choose a local item to rename.');
  const name = assertPlainFileName(nextName);
  const currentPath = normalizeLocalPath(entry.path);
  const nextPath = path.join(path.dirname(currentPath), name);
  await fs.rename(currentPath, nextPath);
  return { path: nextPath };
}

async function deleteLocalEntry(entry) {
  if (!entry?.path) throw new Error('Choose a local item to delete.');
  const targetPath = normalizeLocalPath(entry?.path);
  const stats = await fs.stat(targetPath);
  await fs.rm(targetPath, { recursive: stats.isDirectory(), force: false });
  return true;
}

function sftpReaddir(sftp, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.readdir(remotePath, (error, list) => {
      if (error) reject(error);
      else resolve(list || []);
    });
  });
}

function sftpFastPut(sftp, localPath, remotePath, options = {}) {
  return new Promise((resolve, reject) => {
    sftp.fastPut(localPath, remotePath, options, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function sftpFastGet(sftp, remotePath, localPath, options = {}) {
  return new Promise((resolve, reject) => {
    sftp.fastGet(remotePath, localPath, options, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function sftpMkdir(sftp, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.mkdir(remotePath, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function sftpUnlink(sftp, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.unlink(remotePath, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function sftpRmdir(sftp, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.rmdir(remotePath, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function sftpRename(sftp, oldPath, newPath) {
  return new Promise((resolve, reject) => {
    sftp.rename(oldPath, newPath, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function openSftpChannel(connection) {
  return new Promise((resolve, reject) => {
    connection.sftp((error, sftp) => {
      if (error) reject(error);
      else resolve(sftp);
    });
  });
}

function isSftpSubsystemUnavailableError(error) {
  const message = String(error?.message || error || '');
  return Number(error?.reason) === 2
    || Number(error?.code) === 127
    || /exit code 127.*establishing SFTP session/i.test(message)
    || /SFTP subsystem.*(?:unavailable|not found|failed)/i.test(message)
    || /channel open failure:\s*open failed/i.test(message);
}

function isTerminalChannelClosedError(error) {
  const message = String(error?.message || error || '');
  return /unable to exec|no response from server|channel.*(?:closed|close)|ssh session is not connected/i.test(message);
}

function unavailableTerminalDirectory(remotePath) {
  const normalizedPath = normalizeRemotePath(remotePath);
  return {
    path: normalizedPath,
    parentPath: parentRemotePath(normalizedPath),
    items: [],
    unavailable: true,
    message: 'SFTP file browsing is unavailable on this server. Enable the SSH SFTP subsystem, then reconnect.'
  };
}

async function withTerminalSftp(sessionId, operation) {
  const { connection } = terminalSessionOrThrow(sessionId);
  const sftp = await openSftpChannel(connection);
  try {
    return await operation(sftp);
  } finally {
    try {
      sftp.end();
    } catch {}
  }
}

function sftpReadTextFile(sftp, remotePath, maximumBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;
    const stream = sftp.createReadStream(remotePath);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };
    stream.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maximumBytes) {
        stream.destroy();
        finish(new Error('This file is larger than the 5 MB editor limit.'));
        return;
      }
      chunks.push(chunk);
    });
    stream.on('error', (error) => finish(error));
    stream.on('end', () => {
      const buffer = Buffer.concat(chunks);
      if (buffer.includes(0)) {
        finish(new Error('This file appears to be binary and cannot be opened in the text editor.'));
        return;
      }
      finish(null, buffer.toString('utf8'));
    });
  });
}

function sftpWriteTextFile(sftp, remotePath, content) {
  return new Promise((resolve, reject) => {
    const stream = sftp.createWriteStream(remotePath, { flags: 'w', encoding: 'utf8' });
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve();
    };
    stream.on('error', finish);
    stream.on('close', () => finish());
    stream.end(content);
  });
}

async function sftpEnsureMkdir(sftp, remotePath) {
  try {
    await sftpMkdir(sftp, remotePath);
  } catch (error) {
    try {
      await sftpReaddir(sftp, remotePath);
    } catch {
      throw error;
    }
  }
}

async function uploadLocalPath(sftp, localPath, remoteDirectory, transfer, nested = false) {
  transfer?.check();
  const stats = await fs.stat(localPath);
  const remotePath = joinRemotePath(remoteDirectory || '.', path.basename(localPath));

  if (stats.isDirectory()) {
    await sftpEnsureMkdir(sftp, remotePath);
    const entries = await fs.readdir(localPath, { withFileTypes: true });
    for (const entry of entries) {
      await uploadLocalPath(sftp, path.join(localPath, entry.name), remotePath, transfer, true);
    }
    return remotePath;
  }

  transfer?.check();
  await sftpFastPut(sftp, localPath, remotePath, transfer?.options(nested));
  return remotePath;
}

// A canceled download must not truncate a file that was already on disk.
async function saveDownload(target, transfer, download) {
  if (!transfer) return download(target);
  const staging = path.join(path.dirname(target), '.deployerx-' + crypto.randomUUID() + '.part');
  try {
    transfer.check();
    await download(staging);
    transfer.check();
    await fs.rename(staging, target);
  } finally {
    await fs.rm(staging, { force: true }).catch(() => {});
  }
}

async function downloadRemotePath(sftp, remotePath, entryType, localDirectory, transfer, nested = false) {
  transfer?.check();
  const localPath = path.join(normalizeLocalPath(localDirectory), remoteBaseName(remotePath) || 'download');

  if (entryType === 'directory') {
    await fs.mkdir(localPath, { recursive: true });
    const entries = await sftpReaddir(sftp, remotePath);
    for (const entry of entries) {
      const childPath = joinRemotePath(remotePath, entry.filename);
      const childType = entry.attrs?.isDirectory?.() ? 'directory' : 'file';
      await downloadRemotePath(sftp, childPath, childType, localPath, transfer, true);
    }
    return localPath;
  }

  await saveDownload(localPath, transfer, target => sftpFastGet(sftp, remotePath, target, transfer?.options(nested)));
  return localPath;
}

async function deleteRemotePath(sftp, remotePath, entryType) {
  if (entryType === 'directory') {
    const entries = await sftpReaddir(sftp, remotePath);
    for (const entry of entries) {
      const childPath = joinRemotePath(remotePath, entry.filename);
      const childType = entry.attrs?.isDirectory?.() ? 'directory' : 'file';
      await deleteRemotePath(sftp, childPath, childType);
    }
    await sftpRmdir(sftp, remotePath);
    return;
  }

  await sftpUnlink(sftp, remotePath);
}

function ftpSessionOrThrow(sessionId) {
  const session = activeFtpSessions.get(sessionId);
  if (!session || (!session.sftp && !session.ftp)) throw new Error('FTP session is not connected.');
  return session;
}

async function connectPlainFtp(project, sessionId) {
  const endpoint = { ...project.ftp, host: project.ftp?.host || project.ssh?.host };
  const validationError = validateConnectionProject({ ...project, ftp: endpoint, ssh: {} });
  if (validationError) throw new Error(validationError);
  if (!endpoint.password || endpoint.authType === 'key') throw new Error('Plain FTP requires password authentication.');
  const ftp = new FtpClient(20000);
  const config = toFtpConnectionConfig({ ...project, ftp: endpoint }, 'ftp');
  const session = { ftp, sftp: null, connection: null, networkAccess: null };
  activeFtpSessions.set(sessionId, session);
  try {
    await ftp.access(config);
    if (activeFtpSessions.get(sessionId) !== session) throw new Error('FTP connection was closed.');
    return { sessionId, path: '/', protocol: 'ftp' };
  } catch (error) {
    ftp.close();
    if (activeFtpSessions.get(sessionId) === session) activeFtpSessions.delete(sessionId);
    throw error;
  }
}

function connectSftp(project, sessionId) {
  const useSsh = Boolean(String(project?.ssh?.host || '').trim());
  const validationError = validateConnectionProject(project, { requireSsh: useSsh });
  if (validationError) throw new Error(validationError);

  const connection = new Client();
  const ftpState = { connection, sftp: null, networkAccess: null };
  activeFtpSessions.set(sessionId, ftpState);
  const config = toFtpConnectionConfig(project, 'sftp');

  return (async () => {
    try {
      ftpState.networkAccess = await connectClientWithProjectRoute(connection, project, config, {
        protocol: 'sftp', isCurrent: () => activeFtpSessions.get(sessionId) === ftpState
      });
    } catch (error) {
      if (activeFtpSessions.get(sessionId) === ftpState) activeFtpSessions.delete(sessionId);
      throw error;
    }
    return new Promise((resolve, reject) => {
      const fail = (error) => {
        if (activeFtpSessions.get(sessionId) === ftpState) activeFtpSessions.delete(sessionId);
        connection.end();
        ftpState.networkAccess?.release().catch(() => {});
        reject(normalizeFtpConnectionError(error, project, config));
      };

      connection.on('ready', () => {
        connection.sftp((error, sftp) => {
          if (error) {
            fail(error);
            return;
          }

          ftpState.sftp = sftp;
          resolve({ sessionId, path: '/', protocol: 'sftp' });
        });
      });

      connection.on('error', fail);
      connection.on('close', () => {
        reject(new Error('SFTP connection closed.'));
        if (activeFtpSessions.get(sessionId) === ftpState) {
          activeFtpSessions.delete(sessionId);
          localSessions?.release(localSessions.links.get(sessionId));
        }
        ftpState.networkAccess?.release().catch(() => {});
      });
    });
  })();
}

function connectFtp(project, sessionId, protocol = 'auto') {
  if (!['auto', 'ftp', 'sftp'].includes(protocol)) throw new Error('Unknown file transfer protocol.');
  const usePlainFtp = protocol === 'ftp' || (protocol === 'auto' && !projectHasSshDetails(project) && isPlainFtpPort(project?.ftp?.port));
  return usePlainFtp
    ? connectPlainFtp(project, sessionId)
    : connectSftp(project, sessionId);
}

async function listFtpDirectory(sessionId, remotePath = '/') {
  const session = ftpSessionOrThrow(sessionId);
  const normalizedPath = normalizeRemotePath(remotePath);
  if (session.ftp) {
    const items = await session.ftp.list(normalizedPath);
    return {
      path: normalizedPath,
      parentPath: parentRemotePath(normalizedPath),
      items: items.map((item) => ({
        name: item.name,
        path: joinRemotePath(normalizedPath, item.name),
        type: item.isDirectory ? 'directory' : 'file',
        size: Number(item.size || 0),
        modifiedAt: item.modifiedAt instanceof Date ? item.modifiedAt.toISOString() : '',
        mode: ''
      })).sort((left, right) => {
        if (left.type !== right.type) return left.type === 'directory' ? -1 : 1;
        return left.name.localeCompare(right.name);
      })
    };
  }
  const { sftp } = session;
  const items = await sftpReaddir(sftp, normalizedPath);
  return {
    path: normalizedPath,
    parentPath: parentRemotePath(normalizedPath),
    items: items
      .map((item) => {
        const attrs = item.attrs || {};
        const isDirectory = Boolean(attrs.isDirectory?.());
        return {
          name: item.filename,
          path: joinRemotePath(normalizedPath, item.filename),
          type: isDirectory ? 'directory' : 'file',
          size: Number(attrs.size || 0),
          modifiedAt: attrs.mtime ? new Date(attrs.mtime * 1000).toISOString() : '',
          mode: attrs.mode ? attrs.mode.toString(8) : ''
        };
      })
      .sort((left, right) => {
        if (left.type !== right.type) return left.type === 'directory' ? -1 : 1;
        return left.name.localeCompare(right.name);
      })
  };
}

// Give each file operation its own SFTP channel. Canceling it must not close
// the browser's channel or a concurrent transfer using the same SSH transport.
async function runFileTransfer(sender, { sessionId, transferId }, task) {
  const session = ftpSessionOrThrow(sessionId);
  if (!transferId) return task(session);
  if (activeFileTransfers.has(transferId)) throw new Error('Transfer already started.');
  const ftp = session.ftp;
  if (ftp && [...activeFileTransfers.values()].some(job => job.session === session)) {
    throw new Error('Wait for the current FTP transfer to finish.');
  }
  let channel;
  let borrowed = false;
  let bytes = 0;
  let lastSent = 0;
  let canceled = false;
  const report = (value, total) => {
    bytes = value;
    const now = Date.now();
    if (canceled || now - lastSent < 100 || sender.isDestroyed()) return;
    lastSent = now;
    sender.send('ftp:progress', { transferId, bytes, total });
  };
  const transfer = {
    session, sender,
    check() {
      if (canceled || activeFtpSessions.get(sessionId) !== session) throw new Error('Transfer interrupted.');
    },
    options(nested) {
      const offset = bytes;
      return { step: (done, _chunk, total) => report(offset + done, nested ? 0 : total) };
    },
    cancel() {
      if (canceled) return;
      canceled = true;
      // basic-ftp owns a single control connection. It has to be reconnected after an abort.
      if (ftp || borrowed) disconnectFtp(sessionId);
      else if (channel) {
        channel.end();
        channel = null;
      }
    }
  };
  activeFileTransfers.set(transferId, transfer);
  try {
    if (ftp) ftp.trackProgress(info => report(info.bytesOverall, 0));
    else {
      try {
        channel = await openSftpChannel(session.connection);
      } catch (error) {
        // Servers with a one-channel limit can still use their browsing channel.
        if (!isSftpSubsystemUnavailableError(error) || canceled) throw error;
        if ([...activeFileTransfers.values()].some(other => other !== transfer && other.session === session)) {
          throw new Error('This host supports one file transfer at a time.');
        }
        borrowed = true;
        channel = session.sftp;
      }
    }
    transfer.check();
    const result = await task(ftp ? session : { sftp: channel }, transfer);
    transfer.check();
    return { ...result, bytes: bytes || undefined };
  } catch (error) {
    if (canceled) return { canceled: true, disconnected: Boolean(ftp || borrowed) };
    throw error;
  } finally {
    activeFileTransfers.delete(transferId);
    if (ftp) ftp.trackProgress();
    if (channel && !borrowed && !channel.destroyed) channel.end();
  }
}

async function uploadFtpFile(session, localPath, remoteDirectory, transfer) {
  const fileName = path.basename(localPath || '');
  if (!fileName) throw new Error('Choose a local file to upload.');
  if (session.ftp) {
    const remotePath = joinRemotePath(remoteDirectory || '.', fileName);
    const stats = await fs.stat(localPath);
    if (stats.isDirectory()) await session.ftp.uploadFromDir(localPath, remotePath);
    else await session.ftp.uploadFrom(localPath, remotePath);
    return { remotePath };
  }
  const { sftp } = session;
  const remotePath = await uploadLocalPath(sftp, localPath, remoteDirectory || '.', transfer);
  return { remotePath };
}

async function readTerminalHomeDirectory(sessionId) {
  const { connection } = terminalSessionOrThrow(sessionId);
  let result;
  try {
    result = await execOnTerminalConnection(connection, 'pwd');
  } catch (error) {
    if (isTerminalChannelClosedError(error)) return { path: '' };
    throw error;
  }
  const currentPath = String(result.stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .pop();

  if (!currentPath) throw new Error('Could not determine the SSH home directory.');
  return { path: normalizeRemotePath(currentPath) };
}

async function listTerminalDirectory(sessionId, remotePath = '.') {
  const terminal = terminalSessionOrThrow(sessionId);
  const normalizedPath = normalizeRemotePath(remotePath);
  if (terminal.sftpUnavailable) return unavailableTerminalDirectory(normalizedPath);

  try {
    return await withTerminalSftp(sessionId, async (sftp) => {
      const items = await sftpReaddir(sftp, normalizedPath);
      return {
        path: normalizedPath,
        parentPath: parentRemotePath(normalizedPath),
        items: items
          .map((item) => {
            const attrs = item.attrs || {};
            const isDirectory = Boolean(attrs.isDirectory?.());
            return {
              name: item.filename,
              path: joinRemotePath(normalizedPath, item.filename),
              type: isDirectory ? 'directory' : 'file',
              size: Number(attrs.size || 0),
              modifiedAt: attrs.mtime ? new Date(attrs.mtime * 1000).toISOString() : '',
              mode: attrs.mode ? attrs.mode.toString(8) : ''
            };
          })
          .sort((left, right) => {
            if (left.type !== right.type) return left.type === 'directory' ? -1 : 1;
            return left.name.localeCompare(right.name);
          })
      };
    });
  } catch (error) {
    if (isTerminalChannelClosedError(error)) {
      return {
        path: normalizedPath,
        parentPath: parentRemotePath(normalizedPath),
        items: [],
        closed: true
      };
    }
    if (!isSftpSubsystemUnavailableError(error)) throw error;
    terminal.sftpUnavailable = true;
    return unavailableTerminalDirectory(normalizedPath);
  }
}

async function readTerminalFile(sessionId, remotePath) {
  const normalizedPath = normalizeRemotePath(remotePath);
  if (!normalizedPath || normalizedPath === '.' || normalizedPath === '/') throw new Error('Choose a file to edit.');
  const content = await withTerminalSftp(sessionId, (sftp) => sftpReadTextFile(sftp, normalizedPath));
  return { path: normalizedPath, content };
}

async function writeTerminalFile(sessionId, remotePath, content) {
  const normalizedPath = normalizeRemotePath(remotePath);
  if (!normalizedPath || normalizedPath === '.' || normalizedPath === '/') throw new Error('Choose a file to save.');
  const text = String(content ?? '');
  if (Buffer.byteLength(text, 'utf8') > 5 * 1024 * 1024) throw new Error('This file is larger than the 5 MB editor limit.');
  await withTerminalSftp(sessionId, (sftp) => sftpWriteTextFile(sftp, normalizedPath, text));
  return { path: normalizedPath, bytes: Buffer.byteLength(text, 'utf8') };
}

async function downloadTerminalFile(sessionId, remotePath, localPath) {
  const normalizedPath = normalizeRemotePath(remotePath);
  if (!normalizedPath || normalizedPath === '.' || normalizedPath === '/') throw new Error('Choose a file to download.');
  await withTerminalSftp(sessionId, (sftp) => sftpFastGet(sftp, normalizedPath, localPath));
  return { path: normalizedPath, localPath };
}

async function downloadTerminalEntryToDirectory(sessionId, entry, localDirectory) {
  const remotePath = normalizeRemotePath(entry?.path);
  if (!remotePath || remotePath === '.' || remotePath === '/') throw new Error('Choose a remote file or folder to download.');
  const localPath = await withTerminalSftp(sessionId, (sftp) =>
    downloadRemotePath(sftp, remotePath, entry?.type, localDirectory)
  );
  return { path: remotePath, localPath };
}

async function makeTerminalDirectory(sessionId, remoteDirectory, folderName) {
  const name = assertPlainFileName(folderName, 'Enter a folder name.');
  const remotePath = joinRemotePath(remoteDirectory || '.', name);
  await withTerminalSftp(sessionId, (sftp) => sftpMkdir(sftp, remotePath));
  return { remotePath };
}

async function renameTerminalEntry(sessionId, entry, nextName) {
  const remotePath = normalizeRemotePath(entry?.path);
  if (!remotePath || remotePath === '.' || remotePath === '/') throw new Error('Choose a file or folder to rename.');
  const name = assertPlainFileName(nextName);
  const nextPath = joinRemotePath(parentRemotePath(remotePath), name);
  await withTerminalSftp(sessionId, (sftp) => sftpRename(sftp, remotePath, nextPath));
  return { remotePath: nextPath };
}

async function openTerminalEntryWith(sessionId, entry) {
  const remotePath = normalizeRemotePath(entry?.path);
  if (!remotePath || remotePath === '.' || remotePath === '/' || entry?.type === 'directory') {
    throw new Error('Choose a remote file to open.');
  }
  const tempRoot = path.join(app.getPath('temp'), 'DeployerX', 'terminal-open', String(sessionId));
  await fs.mkdir(tempRoot, { recursive: true });
  const localPath = await withTerminalSftp(sessionId, (sftp) => downloadRemotePath(sftp, remotePath, 'file', tempRoot));
  if (process.platform === 'win32') {
    const child = execFile('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', localPath], {
      detached: true,
      windowsHide: false
    });
    child.unref();
    return { localPath };
  }
  const result = await shell.openPath(localPath);
  if (result) throw new Error(result);
  return { localPath };
}

async function deleteTerminalEntry(sessionId, entry) {
  const remotePath = normalizeRemotePath(entry?.path);
  if (!remotePath || remotePath === '.' || remotePath === '/') throw new Error('Choose a file or folder to delete.');
  await withTerminalSftp(sessionId, (sftp) => deleteRemotePath(sftp, remotePath, entry?.type));
  return true;
}

async function uploadTerminalFile(sessionId, localPath, remoteDirectory) {
  const terminal = terminalSessionOrThrow(sessionId);
  if (activeTerminalUploads.has(sessionId)) throw new Error('An upload is already in progress.');
  const normalizedLocalPath = path.resolve(String(localPath || ''));
  const fileName = path.basename(normalizedLocalPath);
  if (!fileName) throw new Error('Choose a local file to upload.');

  const stats = await fs.stat(normalizedLocalPath);
  if (!stats.isFile()) throw new Error('Choose a file to upload.');

  const remotePath = joinRemotePath(remoteDirectory || '.', fileName);
  const uploadState = {
    sessionId,
    fileName,
    remotePath,
    canceled: false,
    sftp: null
  };
  activeTerminalUploads.set(sessionId, uploadState);
  emitTerminal(sessionId, 'upload-started', {
    fileName,
    remotePath,
    totalBytes: stats.size
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      if (uploadState.sftp) {
        try {
          uploadState.sftp.end();
        } catch {}
      }
      activeTerminalUploads.delete(sessionId);
    };
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(result);
    };

    terminal.connection.sftp((error, sftp) => {
      if (error) {
        finish(error);
        return;
      }

      uploadState.sftp = sftp;
      if (uploadState.canceled) {
        finish(new Error('Upload canceled.'));
        return;
      }

      sftpFastPut(sftp, normalizedLocalPath, remotePath, {
        step: (transferredBytes, _chunk, totalBytes) => {
          const total = Number(totalBytes || stats.size || 0);
          const transferred = Number(transferredBytes || 0);
          emitTerminal(sessionId, 'upload-progress', {
            fileName,
            remotePath,
            transferredBytes: transferred,
            totalBytes: total,
            percent: total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 0
          });
        }
      })
        .then(() => {
          if (uploadState.canceled) {
            finish(new Error('Upload canceled.'));
            return;
          }
          emitTerminal(sessionId, 'upload-complete', {
            fileName,
            remotePath,
            totalBytes: stats.size
          });
          finish(null, { remotePath });
        })
        .catch((uploadError) => {
          finish(uploadState.canceled ? new Error('Upload canceled.') : uploadError);
        });
    });
  });
}

function cancelTerminalUpload(sessionId) {
  const upload = activeTerminalUploads.get(sessionId);
  if (!upload) return false;
  upload.canceled = true;
  if (upload.sftp) {
    try {
      upload.sftp.end();
    } catch {}
  }
  return true;
}

async function downloadFtpFile(sessionId, remotePath, localPath) {
  const session = ftpSessionOrThrow(sessionId);
  if (session.ftp) {
    await session.ftp.downloadTo(localPath, normalizeRemotePath(remotePath));
    return { localPath };
  }
  const { sftp } = session;
  await sftpFastGet(sftp, normalizeRemotePath(remotePath), localPath);
  return { localPath };
}

async function downloadFtpEntryToDirectory(session, entry, localDirectory, transfer) {
  if (!entry?.path) throw new Error('Choose a remote file or folder to download.');
  if (session.ftp) {
    const target = path.join(normalizeLocalPath(localDirectory), remoteBaseName(entry.path) || 'download');
    if (entry.type === 'directory') await session.ftp.downloadToDir(target, normalizeRemotePath(entry.path));
    else await saveDownload(target, transfer, file => session.ftp.downloadTo(file, normalizeRemotePath(entry.path)));
    return { localPath: target };
  }
  const { sftp } = session;
  const localPath = await downloadRemotePath(sftp, normalizeRemotePath(entry.path), entry.type, localDirectory, transfer);
  return { localPath };
}

async function makeFtpDirectory(sessionId, remoteDirectory, folderName) {
  const name = assertPlainFileName(folderName, 'Enter a folder name.');
  const remotePath = joinRemotePath(remoteDirectory || '.', name);
  const session = ftpSessionOrThrow(sessionId);
  if (session.ftp) {
    await session.ftp.ensureDir(remotePath);
    return { remotePath };
  }
  const { sftp } = session;
  await sftpMkdir(sftp, remotePath);
  return { remotePath };
}

async function renameFtpEntry(sessionId, entry, nextName) {
  const session = ftpSessionOrThrow(sessionId);
  const remotePath = normalizeRemotePath(entry?.path);
  if (!remotePath || remotePath === '.' || remotePath === '/') throw new Error('Choose a file or folder to rename.');
  const name = assertPlainFileName(nextName);
  const nextPath = joinRemotePath(parentRemotePath(remotePath), name);
  if (session.ftp) {
    await session.ftp.rename(remotePath, nextPath);
    return { remotePath: nextPath };
  }
  const { sftp } = session;
  await sftpRename(sftp, remotePath, nextPath);
  return { remotePath: nextPath };
}

async function openFtpEntry(sessionId, entry) {
  if (!entry?.path) throw new Error('Choose a remote file or folder to open.');
  const session = ftpSessionOrThrow(sessionId);
  const tempRoot = path.join(app.getPath('temp'), 'DeployerX', 'ftp-open', String(sessionId));
  await fs.mkdir(tempRoot, { recursive: true });
  if (session.ftp) {
    const localPath = path.join(tempRoot, remoteBaseName(entry.path) || 'download');
    if (entry.type === 'directory') await session.ftp.downloadToDir(localPath, normalizeRemotePath(entry.path));
    else await session.ftp.downloadTo(localPath, normalizeRemotePath(entry.path));
    const result = await shell.openPath(localPath);
    if (result) throw new Error(result);
    return { localPath };
  }
  const { sftp } = session;
  const localPath = await downloadRemotePath(sftp, normalizeRemotePath(entry.path), entry.type, tempRoot);
  const result = await shell.openPath(localPath);
  if (result) throw new Error(result);
  return { localPath };
}

async function openFtpEntryWith(sessionId, entry) {
  if (!entry?.path) throw new Error('Choose a remote file or folder to open.');
  const session = ftpSessionOrThrow(sessionId);
  const tempRoot = path.join(app.getPath('temp'), 'DeployerX', 'ftp-open', String(sessionId));
  await fs.mkdir(tempRoot, { recursive: true });
  if (session.ftp) {
    const localPath = path.join(tempRoot, remoteBaseName(entry.path) || 'download');
    if (entry.type === 'directory') await session.ftp.downloadToDir(localPath, normalizeRemotePath(entry.path));
    else await session.ftp.downloadTo(localPath, normalizeRemotePath(entry.path));
    if (process.platform === 'win32') {
      const child = execFile('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', localPath], { detached: true, windowsHide: false });
      child.unref();
      return { localPath };
    }
    const result = await shell.openPath(localPath);
    if (result) throw new Error(result);
    return { localPath };
  }
  const { sftp } = session;
  const localPath = await downloadRemotePath(sftp, normalizeRemotePath(entry.path), entry.type, tempRoot);
  if (process.platform === 'win32') {
    const child = execFile('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', localPath], {
      detached: true,
      windowsHide: false
    });
    child.unref();
    return { localPath };
  }
  const result = await shell.openPath(localPath);
  if (result) throw new Error(result);
  return { localPath };
}

async function deleteFtpEntry(sessionId, entry) {
  const session = ftpSessionOrThrow(sessionId);
  const remotePath = normalizeRemotePath(entry?.path);
  if (!remotePath || remotePath === '.' || remotePath === '/') throw new Error('Choose a file or folder to delete.');
  if (session.ftp) {
    if (entry?.type === 'directory') await session.ftp.removeDir(remotePath);
    else await session.ftp.remove(remotePath);
    return true;
  }
  const { sftp } = session;
  await deleteRemotePath(sftp, remotePath, entry?.type);
  return true;
}

function disconnectFtp(sessionId) {
  const session = activeFtpSessions.get(sessionId);
  if (!session) return false;
  if (session.ftp) session.ftp.close();
  else session.connection?.end();
  activeFtpSessions.delete(sessionId);
  session.networkAccess?.release().catch(() => {});
  return true;
}

function stopTerminal(sessionId) {
  const terminal = activeTerminals.get(sessionId);
  if (!terminal) return false;
  releaseTerminal(sessionId, terminal, { closeStream: true });
  emitTerminal(sessionId, 'closed', 'Terminal stopped.');
  return true;
}

function emergencyStop() {
  desktopStartGeneration++;
  stopMcpSshSessions();
  for (const sessionId of [...activeTerminals.keys()]) {
    stopTerminal(sessionId);
  }
  for (const sessionId of [...activeTerminalUploads.keys()]) {
    cancelTerminalUpload(sessionId);
  }
  for (const sessionId of [...activeFtpSessions.keys()]) {
    disconnectFtp(sessionId);
  }
  serverMonitoringSessionManager.stopAll();
}

app.whenReady().then(async () => {
  if (retiredWorkerLaunch) {
    app.quit();
    return;
  }
  if (!hasSingleInstanceLock) return;
  nativeTheme.on('updated', () => {
    if (nativeTheme.themeSource === 'system') {
      updateWindowColors(THEMES[resolveThemeId('', nativeTheme.shouldUseDarkColors)]);
    }
  });
  // Remove the dedicated startup entry installed by earlier versions.
  if (process.platform === 'win32') {
    const args = app.isPackaged ? ['--uptime-worker'] : [app.getAppPath(), '--uptime-worker'];
    app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args, name: 'DeployerX Uptime Worker' });
  } else if (process.platform === 'linux') {
    await fs.rm(path.join(os.homedir(), '.config', 'autostart', 'deployerx-uptime-worker.desktop'), { force: true }).catch(() => {});
  }
  await cleanupDeployerXProcesses({ allowElevation: true }).catch(() => {});
  await ensureStore();

  initializeLocalWorkspaces(await readSettings());
  await restoreMcpIntegration().catch(() => {});
  desktopStartupReady = true;
  if (!isMcpAutostartMode()) createWindow();
  if (pendingSecondInstanceArguments) {
    const argv = pendingSecondInstanceArguments;
    pendingSecondInstanceArguments = null;
    openExistingMainWindow(argv);
  }
  if (!isMcpAutostartMode()) createTray();
  initializeAutoUpdater();

  app.on('activate', () => {
    showMainWindow();
  });
}).catch(handleApplicationStartupFailure);

app.on('window-all-closed', () => {
  // The tray owns the application lifetime. Quit is explicit from its menu.
});

app.on('before-quit', () => {
  isAppQuitting = true;
  lanHost?.stop();
  sharedDesktop?.host.close();
  for (const client of sharedDesktop?.windows.keys() || []) sharedDesktop.release(client);
  for (const guest of lanWindows.values()) guest.release();
  if (updateInstallRequested || startupFailureHandled) {
    cleanupDeployerXProcesses({ includeCurrentExecutable: true }).catch(() => {});
  }
  emergencyStop();
  rdpSessionManager?.closeAll().catch(() => {});
  vncSessionManager?.closeAll().catch(() => {});
  releaseAllVncNetworkSessions().catch(() => {});
  releaseAllWindowsVpnProfiles().catch(() => {});
  if (tray && !tray.isDestroyed()) tray.destroy();
  tray = null;
  if (mcpServer) mcpServer.stop().catch(() => {});
  if (mcpRestartTimer) clearTimeout(mcpRestartTimer);
  mcpRestartTimer = null;
  if (mcpHealthTimer) clearInterval(mcpHealthTimer);
  mcpHealthTimer = null;
  if (autoUpdateTimer) clearInterval(autoUpdateTimer);
});

ipcMain.handle('app:metadata', async () => ({
  name: app.getName(),
  version: app.getVersion(),
  updates: publicUpdateState()
}));

async function startDesktopSession(event, protocol, payload = {}, stored = null) {
  const manager = protocol === 'vnc' ? vncSessionManager : rdpSessionManager;
  if (!manager || event.sender !== mainWindow?.webContents) throw new Error('Remote desktop is not ready.');
  const generation = ++desktopStartGeneration;
  const projectId = String(payload.projectId || '');
  const member = stored ? null : await ensureActiveWorkspacePermission('server.terminal.open');
  ensureWorkspaceServerAllowed(member, projectId);
  const store = projectId && !stored ? await readCurrentStore() : null;
  const project = stored || store?.projects?.find(item => String(item.id || '') === projectId);
  const connection = payload[protocol] || {};
  const endpoint = {
    host: connection.host || project?.[protocol]?.host,
    port: connection.port || project?.[protocol]?.port || (protocol === 'rdp' ? 3389 : 5900)
  };
  if (generation !== desktopStartGeneration) throw new Error('Remote desktop connection cancelled.');
  const networkAccess = project && await prepareProjectNetworkAccess(project, {
    targetHost: endpoint.host, targetPort: endpoint.port, protocol
  });
  try {
    if (generation !== desktopStartGeneration) throw new Error('Remote desktop connection cancelled.');
    const session = await manager.start({ projectId, [protocol]: endpoint });
    if (generation !== desktopStartGeneration) {
      await manager.stop(session.sessionId);
      throw new Error('Remote desktop connection cancelled.');
    }
    activeVncNetworkSessions.set(session.sessionId, networkAccess);
    return session;
  } catch (error) {
    await networkAccess?.release?.().catch(() => {});
    throw error;
  }
}

ipcMain.handle('vnc:start', (event, payload) => {
  vncKeyboard?.setEnabled(false);
  return startDesktopSession(event, 'vnc', payload);
});
ipcMain.handle('rdp:start', (event, payload) => startDesktopSession(event, 'rdp', payload));

ipcMain.handle('rdp:stop', async (_event, sessionId) => {
  return await rdpSessionManager?.stop(sessionId) || false;
});

ipcMain.handle('vnc:stop', async (_event, sessionId) => {
  if (vncSessionManager?.session?.id === sessionId) vncKeyboard?.setEnabled(false);
  return await vncSessionManager?.stop(sessionId) || false;
});

ipcMain.on('rdp:keyboard-focus', (event, enabled) => {
  if (event.sender !== mainWindow?.webContents || !rdpSessionManager?.session) return;
  vncKeyboard?.setEnabled(Boolean(enabled && mainWindow.isFocused()));
});

ipcMain.on('vnc:keyboard-focus', (event, enabled) => {
  if (event.sender !== mainWindow?.webContents) return;
  vncKeyboard?.setEnabled(Boolean(enabled && vncSessionManager?.session && mainWindow.isFocused()));
});

function transitionMainWindowFullscreen(enabled) {
  if (!mainWindow || mainWindow.isDestroyed()) return Promise.resolve(false);
  if (mainWindow.isFullScreen() === enabled) return Promise.resolve(enabled);
  const window = mainWindow;
  const eventName = enabled ? 'enter-full-screen' : 'leave-full-screen';
  return new Promise((resolve) => {
    let settled = false;
    const retryTimers = [];
    const finish = (transitionCompleted = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(fallbackTimer);
      retryTimers.forEach(clearTimeout);
      window.removeListener(eventName, handleTransition);
      resolve(transitionCompleted ? enabled : !window.isDestroyed() && window.isFullScreen());
    };
    const handleTransition = () => finish(true);
    const requestTransition = () => {
      if (window.isDestroyed() || window.isFullScreen() === enabled) {
        finish(true);
        return;
      }
      window.setFullScreen(enabled);
    };
    const fallbackTimer = setTimeout(() => finish(false), 2200);
    window.once(eventName, handleTransition);
    [0, 220, 650].forEach((delay) => retryTimers.push(setTimeout(requestTransition, delay)));
  });
}

function restoreVncWindowState() {
  if (!vncRestoreWindowState) return;
  const restoreState = vncRestoreWindowState;
  vncRestoreWindowState = null;
  setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFullScreen()) return;
    if (restoreState.maximized) mainWindow.maximize();
    else mainWindow.setBounds(restoreState.bounds);
  }, 120);
}

function restoreServerMonitoringWindowState() {
  if (!serverMonitoringRestoreWindowState) return;
  const restoreState = serverMonitoringRestoreWindowState;
  serverMonitoringRestoreWindowState = null;
  setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFullScreen()) return;
    if (restoreState.maximized) mainWindow.maximize();
    else mainWindow.setBounds(restoreState.bounds);
  }, 120);
}

async function setDesktopFullscreen(_event, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const request = payload && typeof payload === 'object' ? payload : { enabled: payload };
  const enabled = Boolean(request.enabled);
  if (!enabled) {
    const fullscreen = await transitionMainWindowFullscreen(false);
    restoreVncWindowState();
    return fullscreen;
  }

  if (mainWindow.isFullScreen() && mainWindowFullscreenOwner !== 'vnc') return false;
  mainWindowFullscreenOwner = 'vnc';

  if (!vncRestoreWindowState) {
    vncRestoreWindowState = {
      bounds: mainWindow.getBounds(),
      maximized: mainWindow.isMaximized()
    };
  }
  const fullscreen = await transitionMainWindowFullscreen(true);
  if (!fullscreen) {
    mainWindowFullscreenOwner = null;
    restoreVncWindowState();
  }
  return fullscreen;
}
ipcMain.handle('vnc:fullscreen', setDesktopFullscreen);
ipcMain.handle('rdp:fullscreen', setDesktopFullscreen);

ipcMain.handle('server-monitoring:fullscreen', async (_event, payload) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const enabled = Boolean(payload && typeof payload === 'object' ? payload.enabled : payload);
  if (!enabled) {
    if (mainWindowFullscreenOwner !== 'server-monitoring') return false;
    const fullscreen = await transitionMainWindowFullscreen(false);
    restoreServerMonitoringWindowState();
    return fullscreen;
  }
  if (mainWindow.isFullScreen() && mainWindowFullscreenOwner !== 'server-monitoring') return false;
  mainWindowFullscreenOwner = 'server-monitoring';
  if (!serverMonitoringRestoreWindowState) {
    serverMonitoringRestoreWindowState = {
      bounds: mainWindow.getBounds(),
      maximized: mainWindow.isMaximized()
    };
  }
  const fullscreen = await transitionMainWindowFullscreen(true);
  if (!fullscreen) {
    mainWindowFullscreenOwner = null;
    restoreServerMonitoringWindowState();
  }
  return fullscreen;
});

ipcMain.handle('app:update-state', async () => publicUpdateState());

ipcMain.handle('app:update-check', async () => checkForAppUpdates({ manual: true }));

ipcMain.handle('app:update-download', async () => {
  await appUpdates?.download();
  return publicUpdateState();
});

ipcMain.handle('app:update-open-releases', async () => {
  const targetUrl = updateState.releasePageUrl || githubReleaseSource?.releasesUrl || '';
  if (!targetUrl) return false;
  await shell.openExternal(targetUrl);
  return true;
});

const ABOUT_EXTERNAL_URLS = new Set([
  'https://everythingx.in/',
  'mailto:info@everythingx.in',
  'https://wa.me/917897892129'
]);

ipcMain.handle('app:open-external-url', async (_event, targetUrl) => {
  const safeUrl = String(targetUrl || '');
  if (!ABOUT_EXTERNAL_URLS.has(safeUrl)) throw new Error('This external destination is not allowed.');
  await shell.openExternal(safeUrl);
  return true;
});

function handleUpdateInstallFailure(error) {
  updateInstallRequested = false;
  console.warn('[updates] Installer failed:', error.message);
  syncUpdateState({ error: 'Could not start the installer. Select Install Now to retry.' });
}

ipcMain.handle('app:update-install', async () => {
  if (updateState.status !== 'downloaded') {
    throw new Error('There is no downloaded update ready to install yet.');
  }
  if (updateInstallRequested) return false;
  updateInstallRequested = true;
  setImmediate(() => {
    prepareForUpdateInstall()
      .then(() => autoUpdater.quitAndInstall(false, true))
      .catch(handleUpdateInstallFailure);
  });
  return true;
});
ipcMain.handle('local:enable', () => false);
for (const operation of ['toggle', 'code', 'link', 'retry', 'forget', 'resend', 'member'])
  ipcMain.handle('sharing:' + operation, () => { throw new Error('Sign in with a local account first.'); });
for (const operation of ['open', 'status', 'start', 'stop', 'connect']) ipcMain.handle('lan:' + operation, () => false);
ipcMain.handle('workspace:preferences:set', () => false);
ipcMain.handle('teams:composeInvite', () => { throw new Error('Select a local workspace to compose an invitation.'); });
ipcMain.handle('local:window', () => false);
ipcMain.handle('local:presence', () => []);
ipcMain.handle('workspace:commands:run', () => { throw new Error('Choose a local workspace.'); });

ipcMain.handle('setup:get', async () => {
  const settings = await readSettings();
  return {
    setupComplete: settings.setupComplete,
    mode: settings.mode,
    activeTeamId: '',
    firebase: await firebaseConfigStatus(),
    session: publicSession(settings.auth),
    unlocked: false
  };
});

ipcMain.handle('setup:setMode', async (_event, mode) => {
  if (!['offline', 'cloud'].includes(mode)) throw new Error('Choose Cloud or Offline mode.');
  stopPreviousWorkspace();
  const current = await readSettings();
  if (mode === 'offline') {
    cloudUnlock = { teamId: '', key: null };
    const settings = await writeSettings({
      ...current,
      setupComplete: true,
      mode: 'offline',
      activeTeamId: '',
      activeTeamName: '',
      activeTeamUid: '',
      auth: null
    });
    return { ...settings, firebase: await firebaseConfigStatus() };
  }
  const settings = await writeSettings({ ...current, setupComplete: true, mode: 'cloud' });
  return { ...settings, firebase: await firebaseConfigStatus() };
});

ipcMain.handle('setup:select-firebase-config', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Firebase web configuration',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePaths.length) return { canceled: true, firebase: await firebaseConfigStatus() };

  const parsed = parseFirebaseConfigJson(JSON.parse(await fs.readFile(result.filePaths[0], 'utf8')));
  if (!parsed) throw new Error('Selected JSON is not a Firebase Web config.');

  if (parsed.adminProjectId) {
    const discovered = await tryFirebaseHostingConfig(parsed.adminProjectId);
    if (!discovered) {
      throw new Error(
        'That file is a Firebase Admin SDK service account. It does not include the Web API key needed for Firebase Auth. Download the Firebase Web App config from Firebase Console > Project settings > Your apps, or enable Firebase Hosting init config.'
      );
    }
    return { canceled: false, firebase: await saveFirebaseConfig(discovered) };
  }

  return { canceled: false, firebase: await saveFirebaseConfig(parsed) };
});

ipcMain.handle('auth:register', async (_event, payload = {}) => {
  const email = emailKey(payload.email);
  const password = String(payload.password || '');
  const firstName = String(payload.firstName || '').trim();
  const lastName = String(payload.lastName || '').trim();
  const displayName = String(payload.displayName || `${firstName} ${lastName}`.trim()).trim();
  if (!email || !password) throw new Error('Email and password are required.');

  const registered = await firebaseAuthRequest('accounts:signUp', {
    email,
    password,
    returnSecureToken: true
  });
  let auth = normalizeAuthSession(registered, displayName);
  if (displayName) {
    const updated = await firebaseAuthRequest('accounts:update', {
      idToken: auth.idToken,
      displayName,
      returnSecureToken: false
    });
    auth = {
      ...auth,
      displayName: updated.displayName || displayName
    };
  }

  await firebaseAuthRequest('accounts:sendOobCode', {
    requestType: 'VERIFY_EMAIL',
    idToken: auth.idToken
  });

  return finishCloudAuth(auth, { displayName, firstName, lastName, emailVerified: false });
});

ipcMain.handle('auth:login', async (_event, payload = {}) => {
  const email = emailKey(payload.email);
  const password = String(payload.password || '');
  if (!email || !password) throw new Error('Email and password are required.');

  const signedIn = await firebaseAuthRequest('accounts:signInWithPassword', {
    email,
    password,
    returnSecureToken: true
  });
  const auth = normalizeAuthSession(signedIn, signedIn.displayName || '');
  return finishCloudAuth(auth);
});

ipcMain.handle('auth:forgotPassword', async (_event, payload = {}) => {
  const email = emailKey(payload.email);
  if (!email) throw new Error('Enter your email address first.');
  await firebaseAuthRequest('accounts:sendOobCode', {
    requestType: 'PASSWORD_RESET',
    email
  });
  return true;
});

ipcMain.handle('auth:resendVerification', async () => {
  const auth = await refreshAuthSession(await readSettings());
  await firebaseAuthRequest('accounts:sendOobCode', {
    requestType: 'VERIFY_EMAIL',
    idToken: auth.idToken
  });
  return true;
});

ipcMain.handle('auth:google', async () => {
  try {
    const auth = await signInWithGoogle();
    const result = await finishCloudAuth(auth);
    setImmediate(focusMainWindow);
    return result;
  } catch (error) {
    setImmediate(focusMainWindow);
    throw error;
  }
});

ipcMain.handle('auth:google-cancel', () => cancelPendingGoogleLogin?.() || false);

ipcMain.handle('auth:logout', async () => {
  const settings = await readSettings();
  cloudUnlock = { teamId: '', key: null };
  await writeSettings({ ...settings, auth: null });
  return true;
});

ipcMain.handle('mcp-integration:get', async () => {
  const settings = await readSettings();
  return publicMcpIntegration(settings.mcpIntegration);
});
ipcMain.handle('mcp-integration:start', async (_event, payload = {}) => startMcpIntegration(payload));
ipcMain.handle('mcp-integration:rotate-token', (_event, scope) => rotateMcpToken(scope));
ipcMain.handle('mcp-integration:test', async () => testMcpIntegration());
ipcMain.handle('mcp-integration:clients', async () => listMcpClientsForRenderer());
ipcMain.handle('mcp-integration:connect-client', async (_event, clientId) => connectMcpClientIntegration(clientId));
ipcMain.handle('mcp-integration:disconnect-client', async (_event, clientId) => disconnectMcpClientIntegration(clientId));
ipcMain.handle('mcp-integration:connect-all', async () => connectAllMcpClientsIntegration());
ipcMain.handle('mcp-integration:disconnect', async () => disconnectMcpIntegration());
ipcMain.handle('mcp-integration:cancel-command', (_event, id) =>
  typeof id === 'string' && id.startsWith('mcp-') && stopMcpSshSessions(id));
ipcMain.handle('auth:updateProfile', async (_event, { uid, firstName, lastName } = {}) => {
  firstName = String(firstName || '').trim();
  lastName = String(lastName || '').trim();
  if (!firstName || firstName.length > 128 || lastName.length > 128) throw new Error('Enter a valid name.');
  const displayName = [firstName, lastName].filter(Boolean).join(' ');
  const auth = await requireAuthSession();
  if (!uid || auth.uid !== uid) throw new Error('The signed-in account has changed.');
  const updated = await firebaseAuthRequest('accounts:update', {
    idToken: auth.idToken, displayName, returnSecureToken: false
  });
  const settings = await readSettings();
  if (settings.mode !== 'cloud' || settings.auth?.uid !== uid) throw new Error('The signed-in account has changed.');
  const nextAuth = { ...settings.auth, displayName: updated.displayName || displayName };
  await writeSettings({ ...settings, auth: nextAuth });
  // Update just the name fields so a concurrent workspace or invite change is preserved.
  try {
    await patchDoc(['users', uid], { firstName, lastName, displayName: nextAuth.displayName, updatedAt: nowIso() },
      { updateMask: ['firstName', 'lastName', 'displayName', 'updatedAt'] });
  } catch {
    return { session: publicSession(nextAuth), warning: 'Your account name was saved. Save again to sync your workspace profile.' };
  }
  return { session: publicSession(nextAuth) };
});

ipcMain.handle('auth:changePassword', async (_event, payload = {}) => {
  const currentPassword = String(payload.currentPassword || '');
  const newPassword = String(payload.newPassword || '');
  if (!currentPassword || !newPassword) throw new Error('Current and new passwords are required.');
  if (newPassword.length < 6) throw new Error('Password must be at least 6 characters.');

  const auth = await requireAuthSession();
  // Reauthenticate before changing the credential so a stale session cannot update it.
  const reauthenticated = await firebaseAuthRequest('accounts:signInWithPassword', {
    email: auth.email,
    password: currentPassword,
    returnSecureToken: true
  });
  const updated = await firebaseAuthRequest('accounts:update', {
    idToken: reauthenticated.idToken,
    password: newPassword,
    returnSecureToken: true
  });
  const nextAuth = normalizeAuthSession(
    { ...updated, email: auth.email, emailVerified: auth.emailVerified, provider: auth.provider },
    auth.displayName || ''
  );
  const settings = await readSettings();
  await writeSettings({ ...settings, auth: nextAuth });
  if (settings.mode === 'cloud' && settings.activeTeamId) {
    const memberPath = ['teams', settings.activeTeamId, 'members', auth.uid];
    const member = await getDoc(memberPath);
    if (member?.mustChangePassword) {
      await patchDoc(memberPath, { mustChangePassword: false, updatedAt: nowIso() }, {
        updateMask: ['mustChangePassword', 'updatedAt'],
        precondition: { exists: true }
      });
    }
  }
  return true;
});

ipcMain.handle('auth:session', async () => {
  const settings = await readSettings();
  if (settings.mode !== 'cloud' || !settings.auth) return { session: null };
  let auth;
  try {
    auth = await refreshAuthSession(settings);
  } catch (error) {
    return {
      session: publicSession(settings.auth),
      teams: emptyTeamSnapshot(error.message || 'Could not refresh your cloud session right now.'),
      cloudError: error.message || 'Could not refresh your cloud session right now.',
      stale: true
    };
  }

  if (needsEmailVerification(auth)) {
    return { session: publicSession(auth), requiresEmailVerification: true };
  }
  return { session: publicSession(auth), teams: await safeTeamSnapshot() };
});

ipcMain.handle('teams:list', async () => safeTeamSnapshot());

// Keep ordinary inbox checks lightweight. Reconcile the full workspace list
// only when a Google assignment arrives for the current verified account.
ipcMain.handle('teams:incomingInvites', async () => {
  const auth = await requireAuthSession();
  if (needsEmailVerification(auth)) return null;
  const invites = await queryPendingInvites(auth.email);
  if (!invites) return null;
  if (verifiedGoogleEmail(auth) && invites.some(invite => invite.accessMethod === 'google')) {
    const teams = await teamSnapshot({ auth, pendingInvites: invites });
    return { uid: auth.uid, invites: teams.invites, teams };
  }
  return { uid: auth.uid, invites: invites.map(normalizeInviteInboxDocument) };
});

ipcMain.handle('teams:create', async (_event, payload = {}) => {
  const auth = await requireAuthSession();
  const { name, avatar } = workspaceIdentity(payload);

  const teamId = createId('team');
  const team = {
    id: teamId,
    name,
    ownerUid: auth.uid,
    ownerEmail: auth.email,
    avatar,
    secretSeed: crypto.randomBytes(32).toString('base64'),
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  const member = {
    uid: auth.uid,
    email: auth.email,
    emailLower: emailKey(auth.email),
    displayName: auth.displayName || '',
    role: 'owner',
    permissions: normalizeWorkspacePermissions('owner'),
    blockedCommands: [],
    visibleModules: ['*'],
    serverIds: ['*'],
    createdAt: nowIso(),
    updatedAt: nowIso()
  };

  await patchDoc(['teams', teamId], team);
  await patchDoc(['teams', teamId, 'members', auth.uid], member);
  await updateUserTeamRef(auth.uid, { teamId, name, role: 'owner' });

  const settings = await readSettings();
  cloudUnlock = { teamId, key: deriveWorkspaceKey(team) };
  await writeSettings({ ...settings, activeTeamId: teamId, activeTeamName: name, activeTeamUid: auth.uid });
  return teamSnapshot();
});

ipcMain.handle('teams:rename', async (_event, payload = {}) => {
  const settings = await readSettings();
  if (!payload.teamId || settings.activeTeamId !== payload.teamId) throw new Error('Select this workspace first.');
  await ensureTeamPermission(payload.teamId, 'workspace.settings.update');
  const fields = { ...workspaceIdentity(payload), updatedAt: nowIso() };
  await patchDoc(['teams', payload.teamId], fields, { updateMask: Object.keys(fields), precondition: { exists: true } });
  return safeTeamSnapshot();
});

ipcMain.handle('teams:switch', async (_event, teamId) => {
  const auth = await requireAuthSession();
  const [team, member] = await Promise.all([
    getDoc(['teams', teamId]),
    getDoc(['teams', teamId, 'members', auth.uid])
  ]);
  if (!team || !member || (team.ownerUid !== auth.uid && member.suspended)) throw new Error('You do not have access to this workspace.');
  const settings = await readSettings();
  if (settings.mode !== 'cloud' || settings.auth?.uid !== auth.uid) throw new Error('The signed-in account has changed.');
  cloudUnlock = { teamId, key: deriveWorkspaceKey(team) };
  const nextSettings = await writeSettings({
    ...settings,
    activeTeamId: teamId,
    activeTeamName: team.name || 'Workspace',
    activeTeamUid: auth.uid
  });
  return switchedTeamSnapshot(nextSettings, auth, team, member);
});

ipcMain.handle('teams:invite', async (_event, payload = {}) => {
  const settings = await readSettings();
  const teamId = String(payload.teamId || settings.activeTeamId || '');
  const email = emailAddress(payload.email);
  if (!teamId) throw new Error('Select a workspace first.');
  const auth = await requireAuthSession();
  const actor = await ensureTeamPermission(teamId, 'members.invite');
  if (email === emailKey(auth.email)) throw new Error('You already have access to this workspace.');
  if (payload.role && !['member', 'admin'].includes(payload.role)) throw new Error('Select Member or Admin.');
  const google = isGmail(email);
  if (google && (!Array.isArray(payload.serverIds) || !Array.isArray(payload.permissions))) {
    throw new Error('Choose the permissions and hosts for this Google account.');
  }
  const access = workspaceAccessForStorage(payload.role, payload.permissions, payload.blockedCommands, payload.visibleModules, payload.serverIds);
  await ensureCanAssignWorkspaceAccess(teamId, access.role, access.permissions, access.visibleModules, access.serverIds, access.blockedCommands);
  const team = await getDoc(['teams', teamId]);
  if (google && hasWorkspacePermission(actor, 'members.view')) {
    const [members, existing] = await Promise.all([
      listCollection(['teams', teamId, 'members']), listCollection(['teams', teamId, 'invites'])
    ]);
    if (members.some(member => emailKey(member.emailLower || member.email) === email)) {
      throw new Error('This account is already a member. Edit their existing access instead.');
    }
    if (existing.some(item => item.status === 'pending' && item.emailLower === email)) {
      throw new Error('An invitation is already pending for this address. Revoke it before changing access.');
    }
  }
  const inviteId = google ? googleGrantId(teamId, email) : createId('invite');
  const invite = {
    id: inviteId,
    ...(google ? { accessMethod: 'google', invitedBy: auth.uid } : {}),
    teamId,
    teamName: team?.name || 'Team',
    email,
    emailLower: email,
    ...access,
    status: 'pending',
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  await workspaceInvitations().save(auth, invite);
  await recordWorkspaceAudit(teamId, 'member.invited', { email }, access).catch(() => {});
  return teamSnapshot();
});

ipcMain.handle('teams:createUser', async (_event, payload = {}) => {
  const settings = await readSettings();
  const teamId = String(payload.teamId || settings.activeTeamId || '');
  const email = emailKey(payload.email);
  const password = String(payload.password || '');
  const displayName = String(payload.displayName || '').trim();
  if (!teamId) throw new Error('Select a workspace first.');
  if (!email || !password) throw new Error('Email and temporary password are required.');
  if (password.length < 6) throw new Error('Temporary password must be at least 6 characters.');
  await ensureTeamPermission(teamId, 'members.create');
  const access = workspaceAccessForStorage(payload.role, payload.permissions, payload.blockedCommands, payload.visibleModules, payload.serverIds);
  await ensureCanAssignWorkspaceAccess(teamId, access.role, access.permissions, access.visibleModules, access.serverIds, access.blockedCommands);

  const registered = await firebaseAuthRequest('accounts:signUp', { email, password, returnSecureToken: true });
  const uid = String(registered.localId || '');
  if (!uid) {
    await firebaseAuthRequest('accounts:delete', { idToken: registered.idToken }).catch(() => {});
    throw new Error('Firebase did not return a user ID.');
  }
  try {
    if (displayName) {
      await firebaseAuthRequest('accounts:update', {
        idToken: registered.idToken,
        displayName,
        returnSecureToken: false
      });
    }
    const createdAt = nowIso();
    await patchDoc(['teams', teamId, 'members', uid], {
      uid,
      email,
      emailLower: email,
      displayName,
      ...access,
      mustChangePassword: true,
      createdAt,
      updatedAt: createdAt
    });
    await firebaseAuthRequest('accounts:sendOobCode', {
      requestType: 'VERIFY_EMAIL',
      idToken: registered.idToken
    }).catch(() => {});
  } catch (error) {
    await firebaseAuthRequest('accounts:delete', { idToken: registered.idToken }).catch(() => {});
    throw error;
  }
  await recordWorkspaceAudit(teamId, 'member.created', { uid, email }, access).catch(() => {});
  return teamSnapshot();
});

ipcMain.handle('teams:revokeInvite', async (_event, payload = {}) => {
  const settings = await readSettings();
  const teamId = String(payload.teamId || settings.activeTeamId || '');
  const inviteId = String(payload.inviteId || payload.id || '');
  if (!teamId || !inviteId) throw new Error('Invite is missing.');
  await ensureTeamPermission(teamId, 'members.invite');
  const invite = await getDoc(['teams', teamId, 'invites', inviteId]);
  if (!invite || invite.status !== 'pending') throw new Error('Invite is no longer pending.');
  if (invite.accessMethod === 'google') {
    await commitCloudInvitations(await requireAuthSession(), [
      { path: ['teams', teamId, 'invites', inviteId], remove: true, condition: { updateTime: invite.__updateTime } },
      { path: inviteInboxPath(invite.emailLower, inviteId), remove: true }
    ]);
  } else {
    await deleteDoc(['teams', teamId, 'invites', inviteId], { precondition: { updateTime: invite.__updateTime } });
    await deleteInviteInboxDocument(invite).catch(() => {});
  }
  await recordWorkspaceAudit(teamId, 'member.invite_revoked', { email: invite.emailLower || invite.email || '' }).catch(() => {});
  return teamSnapshot();
});

ipcMain.handle('teams:acceptInvite', async (_event, payload = {}) => {
  const auth = await requireAuthSession();
  const teamId = String(payload.teamId || '');
  const inviteId = String(payload.inviteId || payload.id || '');
  if (!teamId || !inviteId) throw new Error('Invite is missing.');
  const ref = await workspaceInvitations().claim(auth, teamId, inviteId);
  const previousSettings = await readSettings();
  if (previousSettings.mode !== 'cloud' || previousSettings.auth?.uid !== auth.uid) throw new Error('The signed-in account has changed.');
  await writeSettings({
    ...previousSettings, activeTeamId: teamId, activeTeamName: ref.name, activeTeamUid: auth.uid
  });
  return teamSnapshot();
});

ipcMain.handle('teams:updateMember', async (_event, payload = {}) => {
  const settings = await readSettings();
  const teamId = String(payload.teamId || settings.activeTeamId || '');
  const uid = String(payload.uid || '');
  if (!teamId || !uid) throw new Error('Member is required.');
  const actor = await ensureTeamPermission(teamId, 'members.update');
  if (actor.uid === uid) throw new Error('You cannot change your own workspace access.');
  const member = await getDoc(['teams', teamId, 'members', uid]);
  if (!member) throw new Error('Member was not found.');
  const team = await getDoc(['teams', teamId]);
  if (member.role === 'owner' || team?.ownerUid === uid) throw new Error('Owner permissions cannot be changed.');
  if (member.role === 'admin' && !hasWorkspacePermission(actor, 'members.promote')) {
    throw new Error('You cannot change an admin.');
  }
  const access = workspaceAccessForStorage(payload.role, payload.permissions, payload.blockedCommands, payload.visibleModules, payload.serverIds);
  if (!canAssignWorkspaceAccess(actor, access.role, access.permissions, access.visibleModules, access.serverIds, access.blockedCommands)) {
    throw new Error('You cannot grant this role or these permissions.');
  }
  const suspended = payload.suspended === undefined ? Boolean(member.suspended) : Boolean(payload.suspended);
  const changes = { ...access, suspended, updatedAt: nowIso() };
  await patchDoc(['teams', teamId, 'members', uid], changes, {
    updateMask: Object.keys(changes),
    precondition: { exists: true }
  });
  const auditAction = suspended !== Boolean(member.suspended)
    ? suspended ? 'member.suspended' : 'member.resumed'
    : 'member.access_updated';
  await recordWorkspaceAudit(teamId, auditAction, { uid, email: member.email || '' }, { ...access, suspended }).catch(() => {});
  return teamSnapshot();
});

ipcMain.handle('teams:resetMemberPassword', async (_event, payload = {}) => {
  const settings = await readSettings();
  const teamId = String(payload.teamId || settings.activeTeamId || '');
  const uid = String(payload.uid || '');
  if (!teamId || !uid) throw new Error('Member is required.');
  const actor = await currentMember(teamId);
  if (actor?.role !== 'owner') throw new Error('Only the workspace owner can reset a user password.');
  const member = await getDoc(['teams', teamId, 'members', uid]);
  if (!member?.email) throw new Error('This user does not have an email address.');
  if (member.accessMethod === 'google') throw new Error('This member signs in with Google.');
  await firebaseAuthRequest('accounts:sendOobCode', {
    requestType: 'PASSWORD_RESET',
    email: member.email
  });
  await recordWorkspaceAudit(teamId, 'member.password_reset_requested', { uid, email: member.email }).catch(() => {});
  return true;
});

ipcMain.handle('teams:removeMember', async (_event, payload = {}) => {
  const settings = await readSettings();
  const teamId = String(payload.teamId || settings.activeTeamId || '');
  const uid = String(payload.uid || '');
  if (!teamId || !uid) throw new Error('Member is required.');
  const actor = await ensureTeamPermission(teamId, 'members.remove');
  const member = await getDoc(['teams', teamId, 'members', uid]);
  const team = await getDoc(['teams', teamId]);
  if (member?.role === 'owner' || team?.ownerUid === uid) throw new Error('Owner cannot be removed.');
  if (member?.role === 'admin' && actor.role !== 'owner' && !hasWorkspacePermission(actor, 'members.promote')) {
    throw new Error('You cannot remove an admin.');
  }
  await deleteDoc(['teams', teamId, 'members', uid]);
  await removeUserTeamRef(uid, teamId).catch(() => {});
  await recordWorkspaceAudit(teamId, 'member.removed', { uid, email: member?.email || '' }).catch(() => {});
  return teamSnapshot();
});

ipcMain.handle('teams:delete', async (_event, payload = {}) => {
  const auth = await requireAuthSession();
  const settings = await readSettings();
  const teamId = String(payload.teamId || settings.activeTeamId || '');
  if (!teamId) throw new Error('Select a workspace first.');

  const team = await getDoc(['teams', teamId]);
  if (!team) throw new Error('Workspace was not found.');
  const member = await getDoc(['teams', teamId, 'members', auth.uid]);
  if (team.ownerUid !== auth.uid || member?.role !== 'owner') {
    throw new Error('Only the workspace owner can delete this workspace.');
  }

  if (settings.activeTeamId !== teamId || payload.confirmName !== team.name) throw new Error('Confirm the current workspace name before deleting.');
  await deleteCollectionDocuments(['teams', teamId, 'projects']);
  // Remove legacy records only when the owner deletes the entire workspace.
  await deleteCollectionDocuments(['teams', teamId, 'templates']);
  await deleteCollectionDocuments(['teams', teamId, 'workspaceControlRecords']);
  await deleteCollectionDocuments(['teams', teamId, 'invites']);
  await deleteTeamMemberDocuments(teamId, auth.uid);
  await deleteDoc(['teams', teamId]);
  try {
    await removeUserTeamRef(auth.uid, teamId);
  } catch (error) {
    if (!isRecoverableCloudDataError(error)) throw error;
  }

  if (settings.activeTeamId === teamId) {
    cloudUnlock = { teamId: '', key: null };
    await writeSettings({
      ...settings,
      activeTeamId: '',
      activeTeamName: '',
      activeTeamUid: ''
    });
  }
  return safeTeamSnapshot();
});

async function importLocalServers() {
  const teamId = await ensureActiveTeamUnlocked();
  const { projects } = await readStore();
  await writeCloudProjects(teamId, projects);
  return { projectCount: projects.length };
}

ipcMain.handle('cloud:import-local', importLocalServers);

ipcMain.handle('projects:list', async () => {
  let data;
  let workspaceAccess = null;
  try {
    const settings = await readSettings();
    if (settings.mode === 'cloud') {
      const teamId = String(settings.activeTeamId || '');
      if (!teamId) throw new Error('Select a workspace first.');
      workspaceAccess = await currentMember(teamId);
      if (workspaceAccess?.mustChangePassword) throw new Error('Change your temporary password before using this workspace.');
      data = hasWorkspacePermission(workspaceAccess, 'server.view')
        ? await readCloudStoreForMember(workspaceAccess)
        : { projects: [] };
    } else {
      data = await readCurrentStore();
    }
  } catch (error) {
    // Login and the dashboard should remain usable when Firestore is briefly
    // rate-limited or unavailable. Reads can be retried from the dashboard.
    if (!isRecoverableCloudDataError(error)) throw error;
    return {
      projects: [],
      workspaceAccess,
      cloudError: error.message || 'Cloud data is temporarily unavailable.',
      cloudRetryAt: Number(error.retryAt) || 0
    };
  }
  return { projects: data.projects, workspaceAccess };
});

ipcMain.handle('projects:save', async (_event, project) => {
  const settings = await readSettings();
  const currentStore = settings.mode === 'cloud'
    ? await readCloudStoreForMember(await ensureActiveWorkspacePermission('server.view'))
    : await readCurrentStore();
  const id = project.id || `${Date.now()}`;
  const normalized = {
    ...normalizeStoredProject(project),
    id,
    updatedAt: nowIso()
  };
  const previousProject = Array.isArray(currentStore.projects)
    ? currentStore.projects.find((item) => String(item.id) === String(id)) || null
    : null;
  if (settings.mode === 'cloud') {
    const member = await ensureActiveWorkspacePermission(previousProject ? 'server.update' : 'server.create');
    ensureWorkspaceServerAllowed(member, id, { creating: !previousProject });
    const teamId = await ensureActiveTeamUnlocked();
    await patchDoc(['teams', teamId, 'projects', id], prepareCloudProjectForSave(normalized));
    return normalized;
  }
  const data = await readStore();
  const index = data.projects.findIndex((item) => item.id === id);
  if (index >= 0) data.projects[index] = normalized;
  else data.projects.unshift(normalized);
  await writeStore(data);
  return normalized;
});

ipcMain.handle('network:vpn-profiles:list', async () => listWindowsVpnProfiles());

ipcMain.handle('projects:delete', async (_event, id) => {
  const member = await ensureActiveWorkspacePermission('server.delete');
  ensureWorkspaceServerAllowed(member, id);
  await deleteProjectFromCurrentStore(id);
  return true;
});

async function localBackup(client, channel, [ids, groups]) {
  const version = localService.version;
  const { session, team } = localService.context(client);
  team.projects = localService.list(client).projects;
  const current = () => {
    const context = localService.context(client);
    requireAccess(localMode && localService.version === version && context.session === session && context.team?.id === team.id &&
      context.actor?.role === 'owner' && localService.deviceOwner(client), 'Workspace changed. Restart the backup operation.');
  };
  const account = channel.startsWith('account:');
  const filters = [{ name: 'JSON', extensions: ['json'] }];
  if (channel.endsWith(':export')) {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: account ? 'Export backup' : 'Export hosts', filters,
      defaultPath: account ? 'deployerx-account.json' : 'deployerx-servers.json'
    });
    if (!result.filePath || result.canceled) return { canceled: true };
    current();
    requireAccess(path.resolve(result.filePath).toLowerCase() !== getStorePath().toLowerCase());
    const projects = team.projects.filter(p => account || !Array.isArray(ids) || ids.includes(p.id))
      .map(({ group, ...host }) => account || groups !== false ? { ...host, group } : host);
    await fs.writeFile(result.filePath, JSON.stringify({
      app: 'DeployerX', type: account ? 'account' : 'projects', exportedAt: nowIso(), projects
    }, null, 2));
    return { canceled: false, count: projects.length, projectCount: projects.length };
  }
  const result = await dialog.showOpenDialog(mainWindow, {
    title: account ? 'Restore backup' : 'Import hosts', properties: ['openFile'], filters
  });
  if (result.canceled || !result.filePaths.length) return { canceled: true };
  const imported = readProjectImportFile(await fs.readFile(result.filePaths[0], 'utf8'));
  current();
  if (!account && !await requestInAppConfirmation({
    message: 'Import hosts', detail: 'Review these hosts before adding them.', confirmLabel: 'Import hosts',
    importPreview: { file: path.basename(result.filePaths[0]), groups: new Set(imported.map(p => p.group).filter(Boolean)).size,
      hosts: imported.map(p => ({ name: p.name, address: p.ssh.host || p.rdp.host || p.vnc.host || p.ftp.host })) }
  })) return { canceled: true };
  current();
  // Never let a file choose an existing host ID. Preserve assignments on a
  // confirmed replacement by name; generate a fresh ID for each new host.
  const prepared = imported.map(item => ({ ...item, id: team.projects.find(p => importNameKey(p) === importNameKey(item))?.id || crypto.randomUUID() }));
  const { items, stats } = await mergeImportsByName(team.projects, prepared);
  current();
  session.importProjects(session.authorize('server.create'), team.projects, items);
  localService.notify(client);
  const count = stats.added + stats.replaced;
  return { canceled: false, count, projectCount: count, projects: items,
    skippedDuplicateCount: stats.skipped, replacedDuplicateCount: stats.replaced,
    skippedProjectDuplicateCount: stats.skipped, replacedProjectDuplicateCount: stats.replaced };
}

async function exportServerFile(type, projectIds, includeGroups = true) {
  const member = await ensureActiveWorkspacePermission('server.view');
  const data = member ? await readCloudStoreForMember(member) : await readStore();
  const selectedIds = Array.isArray(projectIds) ? new Set(projectIds.map(String)) : null;
  const projects = selectedIds ? data.projects.filter((project) => selectedIds.has(String(project.id))) : data.projects;
  const account = type === 'account';
  const result = await dialog.showSaveDialog(mainWindow, {
    title: account ? 'Export backup' : 'Export hosts',
    defaultPath: account ? 'deployerx-account.json' : 'deployerx-servers.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePath) return { canceled: true };

  const payload = {
    app: 'DeployerX',
    type,
    exportedAt: nowIso(),
    projects: account || includeGroups !== false ? projects : projects.map(({ group, ...host }) => host)
  };
  await fs.writeFile(result.filePath, JSON.stringify(payload, null, 2));
  return account ? { canceled: false, projectCount: projects.length } : { canceled: false, count: projects.length };
}

async function importServerFile(type) {
  const member = await ensureActiveWorkspacePermission('server.create');
  ensureWorkspaceServerAllowed(member, '', { creating: true });
  const account = type === 'account';
  const result = await dialog.showOpenDialog(mainWindow, {
    title: account ? 'Restore backup' : 'Import hosts',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePaths.length) return { canceled: true };

  const imported = readProjectImportFile(await fs.readFile(result.filePaths[0], 'utf8'));
  const teamId = member ? await ensureActiveTeamUnlocked() : null;
  if (!account) {
    // Only display metadata crosses IPC before confirmation. Secrets stay with the original import.
    const confirmed = await requestInAppConfirmation({
      message: 'Import hosts',
      detail: 'Review these hosts before adding them.',
      confirmLabel: 'Import hosts',
      importPreview: {
        file: path.basename(result.filePaths[0]),
        groups: new Set(imported.map(item => item.group).filter(Boolean)).size,
        hosts: imported.map(item => ({
          name: item.name,
          address: String(item.ssh?.host || item.rdp?.host || item.vnc?.host || item.ftp?.host || '')
        }))
      }
    });
    if (!confirmed) return { canceled: true };
    const currentMember = await ensureActiveWorkspacePermission('server.create');
    ensureWorkspaceServerAllowed(currentMember, '', { creating: true });
    if (teamId !== (currentMember ? await ensureActiveTeamUnlocked() : null)) {
      throw new Error('The workspace changed. Select the file again to import it here.');
    }
  }
  const localData = teamId ? null : await readStore();
  const existing = teamId
    ? (await listCollection(['teams', teamId, 'projects'])).map(prepareCloudProjectForRead)
    : localData.projects;
  const { items: projects, stats } = await mergeImportsByName(existing, imported);
  const count = stats.added + stats.replaced;
  if (count && teamId) {
    const originals = new Set(existing);
    await writeCloudProjects(teamId, projects.filter((project) => !originals.has(project)));
    const nextIds = new Set(projects.map((project) => String(project.id)));
    for (const project of existing) {
      if (!nextIds.has(String(project.id))) await deleteDoc(['teams', teamId, 'projects', project.id]);
    }
  } else if (count) {
    await writeStore({ ...localData, projects });
  }

  if (account) {
    return {
      canceled: false,
      projectCount: count,
      skippedProjectDuplicateCount: stats.skipped,
      replacedProjectDuplicateCount: stats.replaced,
      projects
    };
  }
  return { canceled: false, count, skippedDuplicateCount: stats.skipped, replacedDuplicateCount: stats.replaced, projects };
}

ipcMain.handle('projects:export', (_event, projectIds, includeGroups) => exportServerFile('projects', projectIds, includeGroups));
ipcMain.handle('projects:import', () => importServerFile('projects'));
ipcMain.handle('account:export', () => exportServerFile('account'));
ipcMain.handle('account:import', () => importServerFile('account'));

ipcMain.handle('dialog:select-key', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select SSH private key',
    properties: ['openFile']
  });

  if (result.canceled || !result.filePaths.length) return null;
  return fs.readFile(result.filePaths[0], 'utf8');
});

ipcMain.handle('dialog:select-upload', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select file to upload',
    properties: ['openFile']
  });

  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('dialog:select-ftp-upload', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select file to upload',
    properties: ['openFile']
  });

  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('dialog:select-local-folder', async (_event, defaultPath = '') => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose local folder',
    defaultPath: String(defaultPath || '').trim() || undefined,
    properties: ['openDirectory', 'createDirectory']
  });

  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('dialog:select-ftp-download', async (_event, defaultName = 'download') => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save download',
    defaultPath: String(defaultName || 'download')
  });

  if (result.canceled || !result.filePath) return null;
  return result.filePath;
});

ipcMain.handle('dialog:select-terminal-download', async (_event, defaultName = 'download') => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save remote file',
    defaultPath: String(defaultName || 'download')
  });

  if (result.canceled || !result.filePath) return null;
  return result.filePath;
});

ipcMain.handle('workspace:commands:validate', async (_event, payload = {}) => {
  await ensureWorkspaceCommandsAllowed(payload.commands || []);
  const member = await ensureActiveWorkspacePermission('server.view');
  ensureWorkspaceServerAllowed(member, payload.projectId);
  return true;
});

ipcMain.handle('terminal:start', async (event, payload) => {
  const member = await ensureActiveWorkspacePermission('server.terminal.open');
  ensureWorkspaceServerAllowed(member, payload.project?.id);
  const sessionId = payload.sessionId || `${Date.now()}`;
  const owner = event?.sender && { client: event.sender, uid: member?.uid, teamId: member && cloudUnlock.teamId };
  startTerminal(payload.project, sessionId, {
    cols: payload.cols,
    rows: payload.rows,
    startupDirectory: payload.startupDirectory
  }, owner).catch((error) => {
    emitTerminal(sessionId, 'failed', normalizeTerminalConnectionError(error, payload.project).message);
  });
  return { sessionId };
});

ipcMain.handle('server-monitoring:start', async (_event, payload = {}) => {
  const member = await ensureActiveWorkspacePermission('server.view');
  const project = payload.project || {};
  ensureWorkspaceServerAllowed(member, project.id);
  if (['vnc', 'rdp'].includes(project.serverType)) throw new Error('Live metrics require a host with SSH access.');
  const validationError = validateConnectionProject(project, { requireSsh: true });
  if (validationError) throw new Error(validationError);
  const sessionId = String(payload.sessionId || `${Date.now()}-${crypto.randomUUID()}`);
  return serverMonitoringSessionManager.start({
    sessionId,
    projectId: String(project.id || ''),
    project,
    connectionConfig: toConnectionConfig(project)
  });
});

ipcMain.handle('server-monitoring:pause', async (_event, payload = {}) =>
  serverMonitoringSessionManager.setPaused(String(payload.sessionId || ''), Boolean(payload.paused))
);

ipcMain.handle('server-monitoring:stop', async (_event, sessionId) =>
  serverMonitoringSessionManager.stop(String(sessionId || ''))
);

ipcMain.handle('terminal:home-directory', async (_event, sessionId) => readTerminalHomeDirectory(sessionId));

ipcMain.handle('terminal:list-directory', async (_event, payload) =>
  listTerminalDirectory(payload.sessionId, payload.path)
);

ipcMain.handle('terminal:read-file', async (_event, payload) =>
  readTerminalFile(payload.sessionId, payload.path)
);

ipcMain.handle('terminal:write-file', async (_event, payload) =>
  writeTerminalFile(payload.sessionId, payload.path, payload.content)
);

ipcMain.handle('terminal:download', async (_event, payload) =>
  downloadTerminalFile(payload.sessionId, payload.path, payload.localPath)
);

ipcMain.handle('terminal:download-to-directory', async (_event, payload) =>
  downloadTerminalEntryToDirectory(payload.sessionId, payload.entry, payload.localDirectory)
);

ipcMain.handle('terminal:mkdir', async (_event, payload) =>
  makeTerminalDirectory(payload.sessionId, payload.remoteDirectory, payload.name)
);

ipcMain.handle('terminal:rename', async (_event, payload) =>
  renameTerminalEntry(payload.sessionId, payload.entry, payload.name)
);

ipcMain.handle('terminal:open-with', async (_event, payload) =>
  openTerminalEntryWith(payload.sessionId, payload.entry)
);

ipcMain.handle('terminal:delete', async (_event, payload) =>
  deleteTerminalEntry(payload.sessionId, payload.entry)
);

ipcMain.handle('terminal:upload', async (_event, payload) =>
  uploadTerminalFile(payload.sessionId, payload.localPath, payload.remoteDirectory)
);

ipcMain.handle('terminal:upload-cancel', async (_event, sessionId) => cancelTerminalUpload(sessionId));

ipcMain.handle('terminal:input', async (_event, payload) => {
  const terminal = activeTerminals.get(payload.sessionId);
  if (!terminal || !terminal.stream) return false;
  terminal.stream.write(payload.input);
  return true;
});

ipcMain.on('terminal:input:send', (_event, payload) => {
  const terminal = activeTerminals.get(payload.sessionId);
  if (!terminal || !terminal.stream) return;
  terminal.stream.write(payload.input);
});

ipcMain.handle('terminal:resize', async (_event, payload) => resizeTerminal(payload.sessionId, payload.cols, payload.rows));

ipcMain.handle('terminal:stop', async (_event, sessionId) => stopTerminal(sessionId));

ipcMain.handle('local:list', async (_event, payload = {}) => listLocalDirectory(payload.path || app.getPath('home')));

ipcMain.handle('project-local-settings:get', async (_event, projectId) => getProjectLocalSettings(projectId));

ipcMain.handle('project-local-settings:set', async (_event, projectId, payload = {}) =>
  setProjectLocalSettings(projectId, payload)
);

ipcMain.handle('project-local-settings:delete', async (_event, projectId) => deleteProjectLocalSettings(projectId));

ipcMain.on('clipboard:read-sync', (event) => {
  event.returnValue = clipboard.readText();
});

ipcMain.on('clipboard:write-sync', (event, text) => {
  clipboard.writeText(String(text ?? ''));
  event.returnValue = true;
});

ipcMain.on('theme:get-sync', (event) => {
  event.returnValue = readThemePreferenceSync();
});

ipcMain.handle('theme:set', async (_event, themeId) => writeThemePreference(themeId));

ipcMain.handle('local:open', async (_event, payload = {}) => openLocalEntry(payload.entry));

ipcMain.handle('local:open-with', async (_event, payload = {}) => openLocalEntryWith(payload.entry));

ipcMain.handle('local:mkdir', async (_event, payload = {}) => makeLocalDirectory(payload.directory, payload.name));

ipcMain.handle('local:rename', async (_event, payload = {}) => renameLocalEntry(payload.entry, payload.name));

ipcMain.handle('local:delete', async (_event, payload = {}) => deleteLocalEntry(payload.entry));

ipcMain.handle('ftp:connect', async (_event, payload) => {
  const sessionId = payload.sessionId || `${Date.now()}`;
  try {
    const member = await ensureActiveWorkspacePermission('server.terminal.open');
    ensureWorkspaceServerAllowed(member, payload.project?.id);
    const result = await connectFtp(payload.project, sessionId, payload.protocol);
    return { ok: true, ...result };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: String(error?.code || 'FTP_CONNECT_FAILED'),
        message: String(error?.message || 'Could not connect the file browser.')
      }
    };
  }
});

ipcMain.handle('ftp:list', async (_event, payload) => listFtpDirectory(payload.sessionId, payload.path));

ipcMain.handle('ftp:upload', (event, payload) => runFileTransfer(event.sender, payload,
  (session, transfer) => uploadFtpFile(session, payload.localPath, payload.remoteDirectory, transfer)));

ipcMain.handle('ftp:cancel-transfer', (event, transferId) => {
  const job = activeFileTransfers.get(transferId);
  if (!job || job.sender !== event.sender) return false;
  job.cancel();
  return true;
});

ipcMain.handle('ftp:download', async (_event, payload) => downloadFtpFile(payload.sessionId, payload.remotePath, payload.localPath));

ipcMain.handle('ftp:download-to-directory', (event, payload) => runFileTransfer(event.sender, payload,
  (session, transfer) => downloadFtpEntryToDirectory(session, payload.entry, payload.localDirectory, transfer)));

ipcMain.handle('ftp:open', async (_event, payload) => openFtpEntry(payload.sessionId, payload.entry));

ipcMain.handle('ftp:open-with', async (_event, payload) => openFtpEntryWith(payload.sessionId, payload.entry));

ipcMain.handle('ftp:mkdir', async (_event, payload) => makeFtpDirectory(payload.sessionId, payload.remoteDirectory, payload.name));

ipcMain.handle('ftp:rename', async (_event, payload) => renameFtpEntry(payload.sessionId, payload.entry, payload.name));

ipcMain.handle('ftp:delete', async (_event, payload) => deleteFtpEntry(payload.sessionId, payload.entry));

ipcMain.handle('ftp:disconnect', async (_event, sessionId) => disconnectFtp(sessionId));

ipcMain.handle('emergency:stop', async () => {
  emergencyStop();
  await rdpSessionManager?.closeAll();
  await vncSessionManager?.closeAll();
  await releaseAllVncNetworkSessions();
  await releaseAllWindowsVpnProfiles();
  return true;
});
