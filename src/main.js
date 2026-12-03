const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, shell, Notification, safeStorage, clipboard, nativeImage } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs/promises');
const fsSync = require('fs');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const os = require('os');
const net = require('net');
const tls = require('tls');
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);
const { autoUpdater } = require('electron-updater');

const { Client } = require('ssh2');
const { Client: FtpClient } = require('basic-ftp');
const { assertFirebaseConfig, sanitizeFirebaseConfigForRuntime, validateFirebaseConfig } = require('./firebase-config');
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

const CODEX_ICON_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACwAAAAsCAYAAAAehFoBAAAACXBIWXMAAAsTAAALEwEAmpwYAAAFSUlEQVR4nM2Ze4hVVRTG7x3TsqzUzIIym4wkdSytQDBnpmjSAqs/svorigR7KNlLykykZEroZSUjWT4qIiJEo6AosCgoreglvaR0pJE0x9IsJpvpFyvXdtasu8+558y9NH0wDOy91jrfOXvttb69b6FQAYDDgQuAm4D7gLnA1cCIwv8JwGjgGeB34vgb+Ai4Bij2JdF+wHzgANmxCajtC7KHAS8ZIl3AWuBaYBxwAjASuAR4EthnbH8GFgNvAtt1rk1X4RGgoeorAaxwX21sGfthwIYcK7ERaKwW2StN4NeAI8rYHwcsAzodqW/Vf43+/97Nd+nmLVaaCls04NfAoDK2c4B2R2IVMDHBZyywUu0CHq+E8BUm0OUpdk3AZvfF3gUmZHxOg3vRmb0l/KwGaIstFTAKWOeIbgNm9OJZZ5tS+YukVh7nqVoVOjTA6sjyN5t5wX5gATAwIeaxWkWGpDz3ZhNvSRaitcDblOJ+Z3eXaxTPAyel1O8bgd1qvweYLS8dse0P/GBWKnkDAudrzbREAm53ti3GpqFMbn5GHF9Ia4/4PGhsxhVSduuvxnA9MCUD4b0J8aSJvOwItmtL3+XGxe4U4ytpE3BZLPgA4CtjNF/HT8xLGDgSWAT8YXz/Ap4AhqrNYOBR1+Jlsy2U/AfGm/FZMcLzjMFSM56LMHAV0Oq+3nZgTIqIet3Zb1W9EnBDIbLbfzRJPjAvYeAs4B2S8V5S49BY09wKW1zsjS80k7e5uSyEu1wL3q3dTv5CVQh2TwPHJ5CW6nCrVhCLyd5Q8i3g1F4QDvhTldehGgsM0TGZwzQEEfr9U3SItHKbUidbAxEi0d2eg/ArwOkxAgKZUxsLSYGphQToSwV8CNSECdG0gh0Rp9xVIg0czHeP9Ukvaz6m4LowuFwHJA8HpBCeV0XCW7SNB3Ros+ihBIGjgZ1qI92vKIP3GsceohwYbuZEu06pEuEWaePazm03/fzQ0nf7PGTmz5WB88xAc+Qhn5p5Cf6ibIJKCRe6xyYB35hnjHQ+dWbuHhkoGrHxU2RZjgEedjt9vxH1FREWALeY2KcVSq8SgrhfHgavNw5rrINxPCPSlapFeFYSYZ3foXNrw0CNHgID5qY89FK3hL0pay05Cf9Wosk1L6VIB6xOUvzale5w6i5r48hFWE80AQs9kcn0xB5tl0ldabge/7sytOZOY5eHsHyYgMbYsSgG6UrTYqTV7xzgfZKxQQVSrhxWqRnUX2vJCUWknHFc7FIE3XSjE0iPidhvlTsNY5OX8NIkYRYM5NwVUGfEuL30O6Die7D6DFVxLiLdlj1pSD0uXPIQdg3ty2hayr2DMWoy4yP0BG270i497rTnOIzuzUC4SfWF3UdnxuIV3NFkUWReznifEIeUxUnRwIV/fRvNC6cRth9lZ1rM0PVazUaridhIzZ5pREmb3mBGj+Mc1AzPOSJ3Opu7Ix/gDd+mk0gvKZF0cbujgHrJ84R52eELIqqs2e92oxg7VKtcVJaoK/YhL+Uety6zc3eM6UafBLyVlIvGdkXeZ4UAsuQBsvT1Gf0m6AWgxWa7gRNafcD0XhHWQI+5LrUy5bg+MXJlKqs0J3YdZfwGmdOyXOX2q4RwUWuhJYEuX7iUlkbynZvv1Mvs1JtHqdHAq1mucvMSl1L2AdkhbXhYmZjjgY+Nz7KqkHUPqVchv1EvXvZpK5by84C7RJS5pzQ/a/VsWKe6e51btRcqSoUKXqjWaepy6NArspJa/1+SLuqPiZtco8BAxLjU3VF9RjQGPRDMUD0tvwxJ+5W06nGVkBf/APLOOieCuT2TAAAAAElFTkSuQmCC';
const { registerRdpClipboard } = require('./rdp-clipboard-files');
const { RdpSessionManager } = require('./rdp-session');
const { VncSessionManager } = require('./vnc-session');
const { createVncKeyboard } = require('./vnc-keyboard');
const { registerVncFileIpc } = require('./vnc-local-files');
const { StructuredLogStore } = require('./database-manager/log-store');
const { ControlDatabase } = require('./database-manager/control-database');
const { CredentialStore } = require('./database-manager/credential-store');
const {
  DatabaseAccessCompanionService,
  SUPPORTED_ACCESS_DRIVERS,
  resolveDatabaseAccessCompanionExecutablePath
} = require('./database-manager/access-companion-service');
const { releaseRuntimeConnection, resolveRuntimeConnection } = require('./database-manager/connection-context');
const { DatabaseConnectionService } = require('./database-manager/connection-service');
const { DirectDatabaseDriverRuntime } = require('./database-manager/direct-driver-runtime');
const { DatabaseDriverRuntimeRegistry, SidecarDriverRuntime, createInstalledPluginRuntime, resolveDatabaseDriverHostPath } = require('./database-manager/driver-runtime');
const { DatabaseDefinitionExecutor } = require('./database-manager/definition-executor');
const { DatabaseExplainService } = require('./database-manager/explain-service');
const { DatabaseTransferService } = require('./database-manager/transfer-service');
const { createDatabaseManagerEvent } = require('./database-manager/event-contract');
const { wrapDatabaseManagerIpc } = require('./database-manager/ipc-contract');
const { DatabaseLocalResourceStore } = require('./database-manager/local-resource-store');
const { DatabaseOperationalLogService } = require('./database-manager/operational-log');
const { DatabaseOperationalEvidenceStore } = require('./database-manager/operational-evidence-store');
const { DatabaseProfileService } = require('./database-manager/profile-service');
const { DatabaseProfileStore } = require('./database-manager/profile-store');
const { DatabasePrincipalAdministrationService } = require('./database-manager/principal-administration');
const { DatabaseQueryService } = require('./database-manager/query-service');
const { DatabaseQueryWorkspaceStore } = require('./database-manager/query-workspace-store');
const { DatabaseResultExportService } = require('./database-manager/result-export-service');
const { DatabaseRowCrudService } = require('./database-manager/row-crud');
const { DatabaseSchemaAdministrationService } = require('./database-manager/schema-administration');
const { DatabaseSchemaService } = require('./database-manager/schema-service');
const { DatabaseServerTunnelService } = require('./database-manager/server-tunnel');
const { DatabaseTaskService, DatabaseTaskStore } = require('./database-manager/task-service');
const { DatabasePluginRegistry, safeArchiveEntries } = require('./database-manager/plugin-registry');
const { DatabasePluginHealthStore } = require('./database-manager/plugin-health-store');
const { inspectPluginRuntimeRequirement, pluginRuntimeRequirement } = require('./database-manager/plugin-runtime-requirement');
const { TabulariumClient } = require('./database-manager/tabularium-client');
const { mergeCloudProfiles, normalizeCloudProfileDocument } = require('./database-manager/cloud-metadata');
const { DatabaseCloudSyncOutbox } = require('./database-manager/cloud-sync-outbox');
const { planCloudSyncOperation } = require('./database-manager/cloud-sync-policy');
const {
  SHARED_CONTROL_ENTITY_TYPES,
  compareWorkspaceControlRecords,
  mergeWorkspaceControlRecord,
  projectWorkspaceControlRecord,
  workspaceControlChangeIsShared,
  workspaceControlRecordsEquivalent,
  workspaceControlDocumentId
} = require('./workspace-control-sync');
const { selectDeployerXProcesses } = require('./process-lifecycle');
const appPackage = require('../package.json');

const STORE_FILE = 'projects.json';
const SETTINGS_FILE = 'settings.json';
const MCP_TOKEN_FILE = 'mcp-token.enc';
const MCP_AUTOSTART_ARGUMENT = '--mcp-autostart';
const MCP_LOGIN_ITEM_NAME = 'DeployerX MCP';
const APP_ICON = path.join(__dirname, '..', 'assets', process.platform === 'win32' ? 'deployerx-logo.ico' : 'deployerx-logo.png');
const DATABASE_MANAGER_PACKAGED_SMOKE_ARGUMENT = '--database-manager-packaged-smoke';
const DATABASE_MANAGER_PACKAGED_SMOKE_RELEASE_ARGUMENT = '--database-manager-packaged-smoke-release=';
const DATABASE_MANAGER_PACKAGED_SMOKE_SCHEMA_VERSION = 1;
const AUTO_UPDATE_CHECK_DELAY_MS = 12000;
const AUTO_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const GITHUB_API_BASE_URL = 'https://api.github.com';
const WINDOWS_UPDATE_MANIFEST = 'latest.yml';
let mainWindow;
const databaseAccessFallbackWindows = new Map();
let databaseManagerPackagedSmokePublished = false;
let rdpSessionManager;
let desktopStartGeneration = 0;
let vncSessionManager;
let vncKeyboard;
const rdpClipboard = registerRdpClipboard({ ipcMain, clipboard,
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
let mcpRestartTimer = null;
let mcpRestorePromise = null;
let mcpHealthTimer = null;
let mcpClientRendererCache = null;
const activeTerminals = new Map();
const mcpSshConnections = new Map();
const activeFtpSessions = new Map();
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
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('server-monitoring:event', event);
  },
  connectionStarter: (connection, state) => connectClientWithProjectRoute(
    connection,
    state.project,
    state.connectionConfig,
    { protocol: 'ssh', isCurrent: () => !state.stopped && state.connection === connection }
  )
});
const TEMPLATE_CATEGORIES = ['Server', 'Laravel', 'Node.js', 'Database', 'Docker', 'Maintenance', 'Security', 'Hosting', 'Web Server', 'Cache', 'Control Panel', 'PaaS'];
const FIREBASE_AUTH_URL = 'https://identitytoolkit.googleapis.com/v1';
const FIREBASE_TOKEN_URL = 'https://securetoken.googleapis.com/v1/token';
const DATABASE_CLOUD_SYNC_INTERVAL_MS = 60 * 1000;
const WORKSPACE_CONTROL_SYNC_INTERVAL_MS = 15 * 1000;
const APP_USER_DATA_PATH = path.join(app.getPath('appData'), 'deployerx');
// Electron stores its Windows credential encryption key in sessionData/Local State.
// Keep this directory across launches so saved credentials remain decryptable.
const SESSION_DATA_PATH = path.join(APP_USER_DATA_PATH, 'session');
app.setPath('userData', APP_USER_DATA_PATH);
app.setPath('sessionData', SESSION_DATA_PATH);
if (process.platform === 'win32') app.setAppUserModelId('com.everythingx.deployerx');
// Development launches should create a fresh window for the current source tree.
// Packaged app instances still retain their single-instance behavior.
const retiredWorkerLaunch = process.argv.includes('--uptime-worker');
const requiresSingleInstanceLock = !retiredWorkerLaunch && app.isPackaged && !isDatabaseManagerPackagedSmokeMode();
const hasSingleInstanceLock = !requiresSingleInstanceLock || app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
if (requiresSingleInstanceLock && hasSingleInstanceLock) {
  app.on('second-instance', (_event, argv) => openExistingMainWindow(argv));
}
let settingsCache = null;
let firebaseConfigCache = null;
let authRefreshPromise = null;
let cloudUnlock = { teamId: '', key: null };
const pendingConfirmations = new Map();
const BUILT_IN_TEMPLATE_PREFIX = 'builtin:';
const githubReleaseSource = resolveGitHubReleaseSource();
const updateState = createDefaultUpdateState();
let updaterInitialized = false;
let autoUpdateTimer = null;
let databaseCloudSyncTimer = null;
let workspaceControlSyncTimer = null;
let databaseManagerEventSequence = 0;
let workspaceSwitchMaintenancePromise = Promise.resolve();
let updateInstallRequested = false;
let startupFailureHandled = false;
let databaseCredentialStore = null;

let databaseLogStore = null;
let databaseControlStore = null;
let databaseControlStoreError = null;
let workspaceControlChangeHandlerEnabled = false;
let databaseProfileService = null;
let databaseAccessCompanionService = null;
let databaseAccessContextGeneration = 0;
let databaseAccessContextTransitions = 0;
let databaseConnectionService = null;
let databaseDriverRuntimeRegistry = null;
let databaseLocalResourceStore = null;
let databaseOperationalLogService = null;
let databaseOperationalEvidenceStore = null;
let databaseQueryService = null;
let databaseQueryWorkspaceStore = null;
let databaseResultExportService = null;
let databaseRowCrudService = null;
let databaseSchemaAdministrationService = null;
let databasePrincipalAdministrationService = null;
let databaseDefinitionExecutor = null;
let databaseExplainService = null;
let databaseTransferService = null;
let databaseSchemaService = null;
let databaseTaskService = null;
let databasePluginRegistry = null;
let databasePluginHealthStore = null;
let tabulariumClient = null;
let databaseCloudSyncOutbox = null;
const BUILT_IN_TEMPLATES = [
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}ubuntu-host-bootstrap`,
    name: 'Ubuntu Direct Host Bootstrap',
    category: 'Server',
    commands: [
      'export DEBIAN_FRONTEND=noninteractive',
      'sudo apt-get update -y',
      'sudo apt-get upgrade -y',
      'sudo apt-get install -y curl git unzip ufw fail2ban software-properties-common',
      'sudo timedatectl set-timezone {{timezone}}',
      'sudo adduser --disabled-password --gecos "" {{deploy_user}} || true',
      'sudo usermod -aG sudo {{deploy_user}}',
      'sudo mkdir -p /home/{{deploy_user}}/.ssh',
      'sudo cp /root/.ssh/authorized_keys /home/{{deploy_user}}/.ssh/authorized_keys || true',
      'sudo chown -R {{deploy_user}}:{{deploy_user}} /home/{{deploy_user}}/.ssh',
      'sudo chmod 700 /home/{{deploy_user}}/.ssh',
      'sudo chmod 600 /home/{{deploy_user}}/.ssh/authorized_keys || true',
      'sudo ufw allow OpenSSH',
      'sudo ufw allow {{app_port}}/tcp',
      'sudo ufw --force enable',
      'sudo systemctl enable fail2ban',
      'sudo systemctl restart fail2ban'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}nodejs-pm2-nginx`,
    name: 'Node.js 22 + PM2 Direct Deploy',
    category: 'Node.js',
    commands: [
      'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -',
      'sudo apt-get install -y nodejs',
      'sudo npm install -g pm2',
      'cd {{app_path}}',
      'git fetch --all --prune',
      'git checkout {{branch}}',
      'git pull origin {{branch}}',
      'npm ci --omit=dev || npm install --omit=dev',
      'npm run migrate || true',
      'pm2 describe {{pm2_name}} >/dev/null 2>&1 && pm2 reload {{pm2_name}} --update-env || pm2 start {{start_command}} --name {{pm2_name}}',
      'pm2 save'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}laravel-queue-nginx`,
    name: 'Laravel Deploy + Queue Restart',
    category: 'Laravel',
    commands: [
      'cd {{app_path}}',
      'git fetch --all --prune',
      'git checkout {{branch}}',
      'git pull origin {{branch}}',
      'composer install --no-interaction --prefer-dist --optimize-autoloader --no-dev',
      'php artisan down || true',
      'php artisan migrate --force',
      'php artisan config:cache',
      'php artisan route:cache',
      'php artisan view:cache',
      'php artisan queue:restart',
      'php artisan up',
      'sudo systemctl reload php{{php_version}}-fpm',
      'sudo systemctl reload nginx'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}docker-engine-compose-install`,
    name: 'Docker Engine + Compose Install (Ubuntu)',
    category: 'Docker',
    commands: [
      'sudo apt-get update -y',
      'sudo apt-get install -y ca-certificates curl',
      'sudo install -m 0755 -d /etc/apt/keyrings',
      'sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc',
      'sudo chmod a+r /etc/apt/keyrings/docker.asc',
      'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo ${UBUNTU_CODENAME:-$VERSION_CODENAME}) stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null',
      'sudo apt-get update -y',
      'sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin',
      'sudo usermod -aG docker {{ssh_username}}',
      'docker --version',
      'docker compose version'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}docker-compose-refresh`,
    name: 'Docker Compose Pull + Recreate',
    category: 'Docker',
    commands: [
      'cd {{app_path}}',
      'docker compose pull',
      'docker compose up -d --remove-orphans',
      'docker image prune -f'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}postgres-backup-rotate`,
    name: 'PostgreSQL Backup + Retention',
    category: 'Database',
    commands: [
      'mkdir -p {{backup_dir}}',
      'export PGPASSWORD="{{db_password}}"',
      'pg_dump -h {{db_host}} -p {{db_port}} -U {{db_user}} -d {{db_name}} -F c -b -v -f {{backup_dir}}/{{db_name}}-$(date +%F-%H%M).dump',
      'find {{backup_dir}} -type f -name "*.dump" -mtime +{{retention_days}} -delete'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}mysql-backup-rotate`,
    name: 'MySQL Backup + Retention',
    category: 'Database',
    commands: [
      'mkdir -p {{backup_dir}}',
      'mysqldump -u {{db_user}} -p\'{{db_password}}\' {{db_name}} > {{backup_dir}}/{{db_name}}-$(date +%F-%H%M).sql',
      'find {{backup_dir}} -type f -name "*.sql" -mtime +{{retention_days}} -delete'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}mysql-create-db-user`,
    name: 'MySQL Create Database + User',
    category: 'Database',
    commands: [
      'sudo mysql -e "CREATE DATABASE IF NOT EXISTS \\`{{db_name}}\\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"',
      'sudo mysql -e "CREATE USER IF NOT EXISTS \'{{db_user}}\'@\'localhost\' IDENTIFIED BY \'{{db_password}}\';"',
      'sudo mysql -e "GRANT ALL PRIVILEGES ON \\`{{db_name}}\\`.* TO \'{{db_user}}\'@\'localhost\'; FLUSH PRIVILEGES;"'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}postgres-create-db-user`,
    name: 'PostgreSQL Create Database + User',
    category: 'Database',
    commands: [
      'sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname = \'{{db_user}}\'" | grep -q 1 || sudo -u postgres psql -c "CREATE USER {{db_user}} WITH PASSWORD \'{{db_password}}\';"',
      'sudo -u postgres psql -lqt | cut -d \\| -f 1 | grep -qw {{db_name}} || sudo -u postgres createdb -O {{db_user}} {{db_name}}'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}caddy-install`,
    name: 'Caddy Install (Ubuntu/Debian)',
    category: 'Web Server',
    commands: [
      'sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl',
      'curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg',
      'curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list',
      'sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg',
      'sudo chmod o+r /etc/apt/sources.list.d/caddy-stable.list',
      'sudo apt update',
      'sudo apt install -y caddy'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}caddy-reverse-proxy`,
    name: 'Caddy Reverse Proxy App',
    category: 'Web Server',
    commands: [
      'echo "{{domain}} { reverse_proxy 127.0.0.1:{{upstream_port}} }" | sudo tee /etc/caddy/Caddyfile',
      'sudo systemctl reload caddy'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}redis-install`,
    name: 'Redis Install (Official Repo)',
    category: 'Cache',
    commands: [
      'sudo apt-get install -y lsb-release curl gpg',
      'curl -fsSL https://packages.redis.io/gpg | sudo gpg --dearmor -o /usr/share/keyrings/redis-archive-keyring.gpg',
      'sudo chmod 644 /usr/share/keyrings/redis-archive-keyring.gpg',
      'echo "deb [signed-by=/usr/share/keyrings/redis-archive-keyring.gpg] https://packages.redis.io/deb $(lsb_release -cs) main" | sudo tee /etc/apt/sources.list.d/redis.list',
      'sudo apt-get update',
      'sudo apt-get install -y redis',
      'sudo systemctl enable redis-server',
      'sudo systemctl start redis-server'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}redis-local-hardening`,
    name: 'Redis Local Hardening',
    category: 'Cache',
    commands: [
      'sudo sed -i "s/^bind .*/bind 127.0.0.1 ::1/" /etc/redis/redis.conf || true',
      'sudo sed -i "s/^protected-mode .*/protected-mode yes/" /etc/redis/redis.conf || true',
      'sudo systemctl restart redis-server'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}letsencrypt-nginx`,
    name: "Let's Encrypt SSL Install (Nginx)",
    category: 'Security',
    commands: [
      'sudo apt-get update -y',
      'sudo apt-get install -y certbot python3-certbot-nginx',
      'sudo certbot --nginx -d {{domain}} --non-interactive --agree-tos -m {{email}} --redirect',
      'sudo systemctl reload nginx'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}certbot-renew-dry-run`,
    name: "Let's Encrypt Renew Dry Run",
    category: 'Security',
    commands: ['sudo certbot renew --dry-run']
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}wordpress-softaculous-prep`,
    name: 'Softaculous / WordPress Host Prep',
    category: 'Hosting',
    commands: [
      'sudo apt-get update -y',
      'sudo apt-get install -y nginx mysql-server php-fpm php-mysql php-curl php-xml php-mbstring php-zip unzip rsync',
      'sudo mkdir -p {{site_root}}',
      'sudo chown -R {{ssh_username}}:{{ssh_username}} {{site_root}}',
      'curl -fsSL https://wordpress.org/latest.zip -o /tmp/wordpress.zip',
      'unzip -o /tmp/wordpress.zip -d /tmp',
      'rsync -av /tmp/wordpress/ {{site_root}}/',
      'sudo systemctl enable nginx',
      'sudo systemctl enable mysql',
      'sudo systemctl restart nginx',
      'sudo systemctl restart mysql'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}softaculous-wordpress-cli`,
    name: 'Softaculous CLI Install WordPress',
    category: 'Hosting',
    commands: [
      'php {{softaculous_php_bin}} {{softaculous_cli_path}} --install --panel_user=\'{{panel_user}}\' --panel_pass=\'{{panel_pass}}\' --soft=26 --softdirectory=\'{{soft_directory}}\' --admin_username=\'{{admin_username}}\' --admin_pass=\'{{admin_password}}\' --site_name=\'{{site_name}}\' --emailto=\'{{email}}\''
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}cloudpanel-install`,
    name: 'CloudPanel Install',
    category: 'Control Panel',
    commands: [
      'sudo apt update -y',
      'sudo apt -y upgrade',
      'sudo apt -y install curl wget sudo',
      'curl -sS https://installer.cloudpanel.io/ce/v2/install.sh -o install.sh',
      'echo "6eac061df80f08b75224fcd7fce2f115e201696d8a6122e31abf7259a813b462 install.sh" | sha256sum -c',
      'sudo DB_ENGINE={{cloudpanel_db_engine}} bash install.sh',
      'echo "Open https://$(hostname -I | awk \'{print $1}\'):8443 quickly to create the CloudPanel admin user."'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}hestiacp-install`,
    name: 'HestiaCP Install (Interactive)',
    category: 'Control Panel',
    commands: [
      'sudo apt-get update',
      'sudo apt-get install -y ca-certificates wget',
      'wget https://raw.githubusercontent.com/hestiacp/hestiacp/release/install/hst-install.sh',
      'sudo bash hst-install.sh'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}cwp-install-el9`,
    name: 'CWP Install (EL9 / AlmaLinux 9)',
    category: 'Control Panel',
    commands: [
      'sudo hostnamectl set-hostname {{server_hostname}}',
      'sudo dnf install epel-release -y',
      'sudo dnf -y install wget',
      'sudo dnf -y update',
      'echo "CWP official docs recommend a fresh OS and a reboot after update before installation. Continue only if this server is clean."',
      'cd /usr/local/src',
      'sudo wget http://centos-webpanel.com/cwp-el9-latest',
      'sudo sh cwp-el9-latest -r yes',
      'echo "After install, login at http://$(hostname -I | awk \'{print $1}\'):2030/ with root and the server root password."'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}coolify-install`,
    name: 'Coolify Install',
    category: 'PaaS',
    commands: [
      'curl -fsSL https://cdn.coollabs.io/coolify/install.sh | sudo bash',
      'echo "Open http://$(hostname -I | awk \'{print $1}\'):8000 and create the admin account immediately."'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}dokploy-install`,
    name: 'Dokploy Install',
    category: 'PaaS',
    commands: [
      'curl -sSL https://dokploy.com/install.sh | sh',
      'echo "Open http://$(hostname -I | awk \'{print $1}\'):3000 to finish Dokploy setup."'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}dokku-install`,
    name: 'Dokku Install',
    category: 'PaaS',
    commands: [
      'wget -NP . https://dokku.com/install/v0.38.5/bootstrap.sh',
      'sudo DOKKU_TAG=v0.38.5 bash bootstrap.sh',
      'cat ~/.ssh/authorized_keys | sudo dokku ssh-keys:add admin || true',
      'sudo dokku domains:set-global {{dokku_domain}}'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}caprover-install`,
    name: 'CapRover Install',
    category: 'PaaS',
    commands: [
      'command -v docker >/dev/null 2>&1 && docker run -d --restart unless-stopped --name captain-captain -p 80:80 -p 443:443 -p 3000:3000 -e ACCEPTED_TERMS=true -v /var/run/docker.sock:/var/run/docker.sock -v /captain:/captain caprover/caprover || echo "Install Docker first with the Docker Engine + Compose template."',
      'echo "Login at http://$(hostname -I | awk \'{print $1}\'):3000 with the default password captain42, then complete CapRover server setup."'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}server-hardening-basics`,
    name: 'Server Hardening Basics',
    category: 'Security',
    commands: [
      'sudo apt-get update -y',
      'sudo apt-get install -y fail2ban unattended-upgrades',
      'sudo sed -i \'s/^#*PasswordAuthentication .*/PasswordAuthentication no/\' /etc/ssh/sshd_config',
      'sudo sed -i \'s/^#*PermitRootLogin .*/PermitRootLogin prohibit-password/\' /etc/ssh/sshd_config',
      'sudo systemctl restart ssh || sudo systemctl restart sshd',
      'sudo dpkg-reconfigure -f noninteractive unattended-upgrades',
      'sudo systemctl enable fail2ban',
      'sudo systemctl restart fail2ban'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}ufw-web-profile`,
    name: 'UFW Web Profile',
    category: 'Security',
    commands: [
      'sudo ufw allow OpenSSH',
      'sudo ufw allow 80/tcp',
      'sudo ufw allow 443/tcp',
      'sudo ufw --force enable',
      'sudo ufw status'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}swapfile-setup`,
    name: 'Swapfile Setup',
    category: 'Server',
    commands: [
      'sudo fallocate -l {{swap_size}} /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count={{swap_size_mb}}',
      'sudo chmod 600 /swapfile',
      'sudo mkswap /swapfile',
      'sudo swapon /swapfile',
      'grep -q "^/swapfile " /etc/fstab || echo "/swapfile none swap sw 0 0" | sudo tee -a /etc/fstab',
      'swapon --show'
    ]
  },
  {
    id: `${BUILT_IN_TEMPLATE_PREFIX}maintenance-cleanup`,
    name: 'Maintenance Cleanup + Health Check',
    category: 'Maintenance',
    commands: [
      'df -h',
      'free -m',
      'sudo apt-get autoremove -y',
      'sudo apt-get autoclean -y',
      'sudo journalctl --vacuum-time={{journal_retention}}',
      'sudo systemctl --failed',
      'uptime'
    ]
  }
];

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
    releasesUrl: `https://github.com/${owner}/${repo}/releases`,
    latestReleaseApiUrl: `${GITHUB_API_BASE_URL}/repos/${owner}/${repo}/releases/latest`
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
    canCheck: Boolean(updateState.enabled) && !['checking', 'downloading'].includes(status),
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
  updateInstallRequested = true;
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

function normalizeVersion(version) {
  return String(version || '')
    .trim()
    .replace(/^v/i, '')
    .replace(/\+.*$/, '');
}

function parseVersion(version) {
  const normalized = normalizeVersion(version);
  const [main = '', preRelease = ''] = normalized.split('-', 2);
  const parts = main
    .split('.')
    .map((part) => Number.parseInt(part, 10))
    .filter((part) => Number.isFinite(part));
  while (parts.length < 3) parts.push(0);
  return { parts, preRelease };
}

function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);

  for (let index = 0; index < 3; index += 1) {
    const difference = (a.parts[index] || 0) - (b.parts[index] || 0);
    if (difference !== 0) return difference > 0 ? 1 : -1;
  }

  if (!a.preRelease && !b.preRelease) return 0;
  if (!a.preRelease) return 1;
  if (!b.preRelease) return -1;
  return a.preRelease.localeCompare(b.preRelease, undefined, { numeric: true, sensitivity: 'base' });
}

function pickWindowsSetupAsset(assets = []) {
  const candidates = Array.isArray(assets) ? assets : [];
  return (
    candidates.find((asset) => /setup.*\.exe$/i.test(asset?.name || '')) ||
    candidates.find((asset) => /\.exe$/i.test(asset?.name || '') && !/portable/i.test(asset?.name || '')) ||
    null
  );
}

function friendlyUpdateError(error, fallback = 'Could not check GitHub releases.') {
  const raw = String(error?.message || error || '').trim();
  if (!raw) return fallback;

  if (/cannot find latest\.yml/i.test(raw) || (/404/i.test(raw) && /latest\.yml/i.test(raw))) {
    return 'This GitHub release is missing the latest.yml update manifest. Open Releases to download the latest setup build manually.';
  }

  let message = raw
    .replace(/^Error:\s*/i, '')
    .replace(/^HttpError:\s*/i, '')
    .replace(/\\n/g, '\n')
    .replace(/\s*Headers:\s*[\s\S]*$/i, '')
    .replace(/\s+at\s+[\s\S]*$/i, '')
    .replace(/\n+/g, ' ')
    .trim();

  if (/rate limit/i.test(message)) return 'GitHub rate limits prevented checking for updates right now. Please try again shortly.';
  if (/unauthorized|forbidden|authentication token/i.test(message)) {
    return 'GitHub release access is blocked for this build right now. Open Releases to download updates manually.';
  }

  return message || fallback;
}

async function fetchLatestGitHubRelease() {
  if (!githubReleaseSource?.latestReleaseApiUrl) return null;

  const response = await fetch(githubReleaseSource.latestReleaseApiUrl, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `${app.getName()}/${app.getVersion()}`
    }
  });

  if (response.status === 404) return null;

  if (!response.ok) {
    const body = await readJsonResponse(response);
    const error = new Error(body?.message || `GitHub release check failed with status ${response.status}.`);
    error.status = response.status;
    throw error;
  }

  const release = await readJsonResponse(response);
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const manifest = assets.find((asset) => String(asset?.name || '').toLowerCase() === WINDOWS_UPDATE_MANIFEST);
  const setupAsset = pickWindowsSetupAsset(assets);

  return {
    version: normalizeVersion(release?.tag_name || release?.name || ''),
    tagName: String(release?.tag_name || '').trim(),
    releaseName: String(release?.name || '').trim(),
    releaseDate: release?.published_at || release?.created_at || '',
    releasePageUrl: String(release?.html_url || githubReleaseSource.releasesUrl || '').trim(),
    downloadUrl: String(setupAsset?.browser_download_url || release?.html_url || githubReleaseSource.releasesUrl || '').trim(),
    hasManifest: Boolean(manifest?.browser_download_url)
  };
}

async function preflightGitHubReleaseCheck() {
  const release = await fetchLatestGitHubRelease();
  if (!release?.version) {
    return {
      mode: 'no-release',
      state: {
        enabled: true,
        status: 'idle',
        availableVersion: '',
        downloadedVersion: '',
        releaseName: '',
        releaseDate: '',
        downloadPercent: 0,
        lastCheckedAt: new Date().toISOString(),
        downloadUrl: '',
        message: 'No published GitHub release was found yet.',
        error: ''
      }
    };
  }

  const currentVersion = app.getVersion();
  const isNewerRelease = compareVersions(release.version, currentVersion) > 0;

  if (!release.hasManifest) {
    return {
      mode: 'manual',
      state: {
        enabled: true,
        status: isNewerRelease ? 'manual-update' : 'up-to-date',
        availableVersion: isNewerRelease ? release.version : '',
        downloadedVersion: '',
        releaseName: release.releaseName,
        releaseDate: release.releaseDate,
        downloadPercent: 0,
        lastCheckedAt: new Date().toISOString(),
        releasePageUrl: release.releasePageUrl,
        downloadUrl: release.downloadUrl,
        message: isNewerRelease
          ? `Version ${release.version} is available, but this release is missing the Windows update manifest. Download the latest setup build from Releases.`
          : 'This installed version matches the latest GitHub release. Automatic update metadata is missing for that release, so future updates may need to be downloaded from Releases.',
        error: ''
      }
    };
  }

  return { mode: 'auto', release };
}

async function checkForAppUpdates({ manual = false } = {}) {
  if (!updaterInitialized) initializeAutoUpdater();
  if (!updateState.enabled) return publicUpdateState();
  if (['checking', 'downloading'].includes(updateState.status)) return publicUpdateState();
  try {
    if (manual) {
      syncUpdateState({
        error: '',
        message: 'Checking GitHub releases for updates...'
      });
    }

    const preflight = await preflightGitHubReleaseCheck();
    if (preflight?.mode === 'manual' || preflight?.mode === 'no-release') {
      return syncUpdateState(preflight.state);
    }

    await autoUpdater.checkForUpdates();
  } catch (error) {
    syncUpdateState({
      status: 'error',
      lastCheckedAt: new Date().toISOString(),
      downloadPercent: 0,
      message: 'Could not check GitHub releases.',
      error: friendlyUpdateError(error)
    });
  }
  return publicUpdateState();
}

function scheduleAutoUpdateChecks() {
  clearTimeout(autoUpdateTimer);
  autoUpdateTimer = setTimeout(() => {
    checkForAppUpdates().catch(() => {});
    autoUpdateTimer = setInterval(() => {
      checkForAppUpdates().catch(() => {});
    }, AUTO_UPDATE_INTERVAL_MS);
  }, AUTO_UPDATE_CHECK_DELAY_MS);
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

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    syncUpdateState({
      enabled: true,
      status: 'checking',
      availableVersion: '',
      downloadedVersion: '',
      downloadPercent: 0,
      lastCheckedAt: new Date().toISOString(),
      message: 'Checking GitHub releases for updates...',
      error: ''
    });
  });

  autoUpdater.on('update-available', (info) => {
    syncUpdateState({
      enabled: true,
      status: 'available',
      availableVersion: info?.version || '',
      downloadedVersion: '',
      releaseName: info?.releaseName || '',
      releaseDate: info?.releaseDate || '',
      downloadPercent: 0,
      lastCheckedAt: new Date().toISOString(),
      message: `Update ${info?.version || 'available'} found. Downloading now...`,
      error: ''
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    syncUpdateState({
      enabled: true,
      status: 'downloading',
      downloadPercent: Number(progress?.percent || 0),
      message: `Downloading version ${updateState.availableVersion || 'update'}...`,
      error: ''
    });
  });

  autoUpdater.on('update-not-available', () => {
    syncUpdateState({
      enabled: true,
      status: 'up-to-date',
      availableVersion: '',
      downloadedVersion: '',
      releaseName: '',
      releaseDate: '',
      downloadPercent: 0,
      lastCheckedAt: new Date().toISOString(),
      message: 'You are already on the latest published release.',
      error: ''
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    syncUpdateState({
      enabled: true,
      status: 'downloaded',
      downloadedVersion: info?.version || updateState.availableVersion || '',
      releaseName: info?.releaseName || updateState.releaseName || '',
      releaseDate: info?.releaseDate || updateState.releaseDate || '',
      downloadPercent: 100,
      lastCheckedAt: new Date().toISOString(),
      message: `Version ${info?.version || updateState.availableVersion || 'update'} is ready. Restart DeployerX to install it.`,
      error: ''
    });
  });

  autoUpdater.on('error', (error) => {
    syncUpdateState({
      enabled: true,
      status: 'error',
      downloadPercent: 0,
      lastCheckedAt: new Date().toISOString(),
      message: 'Could not reach the GitHub release feed.',
      error: friendlyUpdateError(error, 'Could not reach the GitHub release feed.')
    });
  });

  syncUpdateState({
    enabled: true,
    status: 'idle',
    message: 'GitHub release tracking is enabled for this installed build.',
    error: ''
  });
  scheduleAutoUpdateChecks();
}

function requestInAppConfirmation({ message, detail = '', confirmLabel = 'Confirm' }) {
  if (!mainWindow || mainWindow.isDestroyed()) return Promise.resolve(false);

  const id = crypto.randomUUID();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingConfirmations.delete(id);
      resolve(false);
    }, 120000);

    pendingConfirmations.set(id, { resolve, timer });

    try {
      mainWindow.webContents.send('ui:confirm-request', { id, message, detail, confirmLabel });
    } catch {
      clearTimeout(timer);
      pendingConfirmations.delete(id);
      resolve(false);
    }
  });
}

ipcMain.handle('ui:confirm-response', async (_event, payload = {}) => {
  const pending = pendingConfirmations.get(payload.id);
  if (!pending) return false;

  clearTimeout(pending.timer);
  pendingConfirmations.delete(payload.id);
  pending.resolve(Boolean(payload.confirmed));
  return true;
});

function normalizeTemplateCategory(category) {
  const value = String(category || '').trim();
  return TEMPLATE_CATEGORIES.includes(value) ? value : 'Server';
}

function normalizeStoredTemplate(template = {}) {
  const commands = Array.isArray(template.commands)
    ? template.commands.map((command) => String(command)).filter((command) => command.trim())
    : [];
  const variables =
    Array.isArray(template.variables) && template.variables.length
      ? template.variables.map((variable) => String(variable))
      : extractTemplateVariables(commands);

  return {
    ...template,
    category: normalizeTemplateCategory(template.category),
    commands,
    variables,
    builtIn: Boolean(template.builtIn),
    readOnly: Boolean(template.readOnly),
    source: template.source ? String(template.source) : template.builtIn ? 'library' : 'user'
  };
}

function buildBuiltInTemplates() {
  return BUILT_IN_TEMPLATES.map((template) =>
    normalizeStoredTemplate({
      ...template,
      builtIn: true,
      readOnly: true,
      source: 'library',
      updatedAt: '2026-05-16T00:00:00.000Z'
    })
  );
}

function mergeBuiltInTemplates(templates = []) {
  const items = (Array.isArray(templates) ? templates : [])
    .map(normalizeStoredTemplate)
    .filter((template) => !template.builtIn && !String(template.id || '').startsWith(BUILT_IN_TEMPLATE_PREFIX));

  return [...buildBuiltInTemplates(), ...items];
}

function stripBuiltInTemplates(templates = []) {
  return (Array.isArray(templates) ? templates : [])
    .map(normalizeStoredTemplate)
    .filter((template) => !template.builtIn && !String(template.id || '').startsWith(BUILT_IN_TEMPLATE_PREFIX))
    .map((template) => {
      const copy = { ...template };
      delete copy.builtIn;
      delete copy.readOnly;
      if (copy.source === 'user') delete copy.source;
      return copy;
    });
}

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

function getDatabaseStorageRoot() {
  const legacyRoot = path.join(app.getPath('userData'), 'backup-manager');
  return fsSync.existsSync(path.join(legacyRoot, 'control.db')) ? legacyRoot : path.join(app.getPath('userData'), 'database-storage');
}

function getDatabasePluginRegistry() {
  if (!databasePluginRegistry) throw new Error('Database plugin registry is not initialized.');
  return databasePluginRegistry;
}

function getDatabasePluginHealthStore() {
  if (!databasePluginHealthStore) throw new Error('Database plugin health store is not initialized.');
  return databasePluginHealthStore;
}

async function listDatabasePluginsWithHealth() {
  const plugins = getDatabasePluginRegistry().list();
  const [healthRecords, runtimeRequirements] = await Promise.all([
    getDatabasePluginHealthStore().list(),
    Promise.all(plugins.map((plugin) => inspectCachedPluginRuntimeRequirement(plugin.runtimeRequirement)))
  ]);
  const health = new Map(healthRecords.map((record) => [record.pluginId, record]));
  return plugins.map((plugin, index) => ({ ...plugin, runtimeRequirement: runtimeRequirements[index], health: health.get(plugin.pluginId) || null }));
}

const databasePluginRuntimeRequirementCache = new Map();

async function inspectCachedPluginRuntimeRequirement(requirement) {
  if (!requirement) return null;
  const key = `${requirement.id}:${requirement.minimumVersion || ''}:${requirement.label || ''}`;
  const cached = databasePluginRuntimeRequirementCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = await inspectPluginRuntimeRequirement(requirement);
  databasePluginRuntimeRequirementCache.set(key, { value, expiresAt: Date.now() + 30000 });
  return value;
}

async function checkDatabasePluginHealth(pluginId) {
  const installed = getDatabasePluginRegistry().getInstalled(pluginId);
  if (!installed) throw Object.assign(new Error('Enable this plugin before checking its runtime health.'), { code: 'DATABASE_PLUGIN_NOT_ENABLED' });
  try {
    await databaseDriverRuntimeRegistry.get(pluginId).health({ timeoutMs: 5000 });
    const health = await getDatabasePluginHealthStore().recordHealth(pluginId, { ok: true });
    sendDatabaseManagerEvent('device', 'plugin-state', { pluginId, state: health.status });
    return health;
  } catch (error) {
    const health = await getDatabasePluginHealthStore().recordHealth(pluginId, { ok: false, errorCode: error.code });
    sendDatabaseManagerEvent('device', 'plugin-state', { pluginId, state: health.status, code: health.lastErrorCode });
    return health;
  }
}

async function registerDatabasePluginRuntime(pluginId) {
  const installed = getDatabasePluginRegistry().getInstalled(pluginId);
  if (!installed?.entrypoint || !installed.driverManifest) return false;
  const runtimeRequirement = await inspectCachedPluginRuntimeRequirement(pluginRuntimeRequirement(installed.entrypoint, installed.pluginId));
  if (runtimeRequirement?.status === 'unavailable') {
    throw Object.assign(new Error(runtimeRequirement.reason), { code: 'DATABASE_PLUGIN_RUNTIME_UNAVAILABLE' });
  }
  const closedSessions = await databaseConnectionService?.closeDriver(pluginId) || [];
  for (const session of closedSessions) {
    sendDatabaseManagerEvent(session.workspaceId, 'connection-status', { profileId: session.profileId, state: 'closed', operation: 'driver-reload' });
  }
  await databaseDriverRuntimeRegistry.unregister(pluginId);
  databaseDriverRuntimeRegistry.register(pluginId, createInstalledPluginRuntime({
    installed,
    beforeStart: () => getDatabasePluginRegistry().verifyInstalled(pluginId),
    onDiagnostic: (diagnostic) => {
      databasePluginHealthStore?.recordDiagnostic(pluginId, diagnostic.event, diagnostic.details).then((health) => {
        if (['ready', 'warning', 'crashed'].includes(health.status)) sendDatabaseManagerEvent('device', 'plugin-state', { pluginId, state: health.status, code: health.lastErrorCode });
      }).catch(() => {});
      getDatabaseLogStore().logger({ workspaceId: 'local', component: 'database-plugin-runtime' }).warn('Database plugin runtime diagnostic.', { pluginId, event: diagnostic.event, details: diagnostic.details }).catch(() => {});
    }
  }), installed.driverManifest);
  await databasePluginHealthStore?.recordDiagnostic(pluginId, 'registered').catch(() => {});
  return true;
}

async function refreshDatabasePluginCatalog() {
  if (!tabulariumClient) tabulariumClient = new TabulariumClient();
  const catalog = await tabulariumClient.loadCatalog();
  getDatabasePluginRegistry().setCatalog(catalog);
  databasePluginRuntimeRequirementCache.clear();
  sendDatabaseManagerEvent('device', 'plugin-state', { state: 'catalog-refreshed' });
  return listDatabasePluginsWithHealth();
}

async function recheckDatabasePluginRuntimeRequirements() {
  databasePluginRuntimeRequirementCache.clear();
  return listDatabasePluginsWithHealth();
}

async function extractDatabasePluginArchive(archive, destination, options = {}) {
  const temporaryPath = path.join(os.tmpdir(), `deployerx-plugin-${crypto.randomUUID()}.archive`);
  try {
    await fs.writeFile(temporaryPath, archive, { mode: 0o600 });
    const listing = await new Promise((resolve, reject) => {
      execFile('tar.exe', ['-tf', temporaryPath], { windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (error, stdout) => error ? reject(error) : resolve(String(stdout || '')));
    });
    const entries = listing.split(/\r?\n/).map((item) => item.trim()).filter(Boolean).map((entry) => ({ path: entry, size: 0, executable: entry.replaceAll('\\', '/') === String(options.entrypoint || '').replaceAll('\\', '/') }));
    safeArchiveEntries(entries, options.entrypoint);
    await fs.mkdir(destination, { recursive: true, mode: 0o700 });
    await new Promise((resolve, reject) => {
      execFile('tar.exe', ['-xf', temporaryPath, '-C', destination, '--no-same-owner', '--no-same-permissions'], { windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (error) => error ? reject(error) : resolve());
    });
    return entries;
  } catch (error) {
    throw Object.assign(new Error('The plugin archive could not be safely extracted.'), { code: 'DATABASE_PLUGIN_EXTRACTION_FAILED', category: 'database-plugin', retryable: false, cause: error });
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
}

function getCredentialStore() {
  if (!databaseCredentialStore) {
    databaseCredentialStore = new CredentialStore({
      rootPath: getDatabaseStorageRoot(),
      secureStorage: safeStorage,
      isReferenced: async ({ workspaceId, id }) => {
        if (!databaseControlStore) return true;
        const connections = await databaseControlStore.repository('connection').list(workspaceId, { includeDeleted: true, limit: 1000 });
        return connections.some((record) => !record.deletedAt && record.secretRefIds?.includes(id));
      }
    });
  }
  return databaseCredentialStore;
}

function getDatabaseLogStore() {
  if (!databaseLogStore) {
    databaseLogStore = new StructuredLogStore({ rootPath: path.join(getDatabaseStorageRoot(), 'logs') });
  }
  return databaseLogStore;
}

function configureCloudSyncTimers(settings) {
  if (!workspaceControlChangeHandlerEnabled || isAppQuitting ||
      settings.mode !== 'cloud' || !settings.activeTeamId) {
    clearInterval(databaseCloudSyncTimer);
    clearInterval(workspaceControlSyncTimer);
    databaseCloudSyncTimer = workspaceControlSyncTimer = null;
    return;
  }
  if (databaseCloudSyncTimer) return;
  let reconciling = false;
  databaseCloudSyncTimer = setInterval(async () => {
    if (reconciling) return;
    const workspaceId = settingsCache?.activeTeamId;
    if (!workspaceId || settingsCache.mode !== 'cloud') return;
    reconciling = true;
    try {
      const summary = await reconcileDatabaseProfileMetadata(workspaceId);
      if (summary.failed?.length) await logDatabaseCloudSyncFailure(workspaceId, summary.failed[0].code);
    } catch (error) {
      await logDatabaseCloudSyncFailure(workspaceId, error.code);
    } finally {
      reconciling = false;
    }
  }, DATABASE_CLOUD_SYNC_INTERVAL_MS);
  databaseCloudSyncTimer.unref?.();
  workspaceControlSyncTimer = setInterval(() => {
    const workspaceId = settingsCache?.activeTeamId;
    if (!workspaceId || settingsCache.mode !== 'cloud') return;
    syncWorkspaceControlFromCloud(workspaceId).catch(error => logWorkspaceControlSyncFailure(error, workspaceId));
  }, WORKSPACE_CONTROL_SYNC_INTERVAL_MS);
  workspaceControlSyncTimer.unref?.();
}

async function initializeControlDatabase() {
  const controlDatabase = new ControlDatabase({
    rootPath: getDatabaseStorageRoot(),
    onChange: (changes) => {
      if (!workspaceControlChangeHandlerEnabled) return;
      syncWorkspaceControlChangesToCloud(changes).catch(async (error) => {
        await logWorkspaceControlSyncFailure(error).catch(() => {});
      });
    }
  });
  try {
    await controlDatabase.initialize();
    databaseControlStore = controlDatabase;
    const databaseProfileStore = new DatabaseProfileStore({ controlDatabase });
    databaseProfileService = new DatabaseProfileService({
      profileStore: databaseProfileStore,
      controlDatabase,
      secretStore: getCredentialStore(),
      driverResolver: (driverId) => databasePluginRegistry?.getDriverManifest(driverId) || null
    });
    const databaseDriverHostPath = resolveDatabaseDriverHostPath({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      appPath: app.getAppPath()
    });
    const databaseDriverHostAvailable = await fs.stat(databaseDriverHostPath).then((stat) => stat.isFile()).catch(() => false);
    const databaseDriverHost = databaseDriverHostAvailable
      ? new SidecarDriverRuntime({ executablePath: databaseDriverHostPath })
      : new DirectDatabaseDriverRuntime();
    databaseDriverRuntimeRegistry = new DatabaseDriverRuntimeRegistry()
      .register('postgresql', databaseDriverHost)
      .register('mysql', databaseDriverHost)
      .register('sqlite', databaseDriverHost);
    databaseLocalResourceStore = new DatabaseLocalResourceStore({ rootPath: path.join(getDatabaseStorageRoot(), 'database-manager') });
    await databaseLocalResourceStore.initialize();
    databasePluginHealthStore = new DatabasePluginHealthStore({ rootPath: path.join(getDatabaseStorageRoot(), 'database-manager', 'plugins') });
    await databasePluginHealthStore.initialize();
    databaseOperationalEvidenceStore = new DatabaseOperationalEvidenceStore({ rootPath: path.join(getDatabaseStorageRoot(), 'database-manager') });
    await databaseOperationalEvidenceStore.initialize();
    try {
      databaseCloudSyncOutbox = new DatabaseCloudSyncOutbox({ rootPath: path.join(getDatabaseStorageRoot(), 'database-manager') });
      await databaseCloudSyncOutbox.initialize();
    } catch (error) {
      databaseCloudSyncOutbox = null;
      await getDatabaseLogStore().logger({ workspaceId: 'local', component: 'database-cloud-sync' }).warn(
        'Database profile cloud synchronization could not initialize.',
        { code: error.code || 'DATABASE_MANAGER_CLOUD_SYNC_INIT_FAILED' }
      ).catch(() => {});
    }
    tabulariumClient = new TabulariumClient();
    databasePluginRegistry = new DatabasePluginRegistry({
      rootPath: path.join(getDatabaseStorageRoot(), 'database-manager', 'plugins'),
      download: async (url, { maxBytes } = {}) => {
        const response = await fetch(url);
        if (!response.ok) throw Object.assign(new Error('The plugin archive could not be downloaded.'), { code: 'DATABASE_PLUGIN_DOWNLOAD_FAILED', retryable: true });
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.byteLength > Number(maxBytes || 0)) throw Object.assign(new Error('The plugin archive is larger than its manifest limit.'), { code: 'DATABASE_PLUGIN_RELEASE_TOO_LARGE' });
        return buffer;
      },
      extract: extractDatabasePluginArchive,
      verifySignature: ({ release }) => tabulariumClient.verifyRelease(release)
    });
    await databasePluginRegistry.initialize();
    for (const plugin of databasePluginRegistry.listInstalled()) {
      await registerDatabasePluginRuntime(plugin.pluginId).catch(() => {});
    }
    refreshDatabasePluginCatalog().catch(() => {});
    const databaseTunnelService = new DatabaseServerTunnelService({
      projectResolver: async ({ projectId }) => {
        const store = await readCurrentStore();
        return (store.projects || []).find((project) => String(project.id) === String(projectId)) || null;
      },
      sshConfigResolver: (project) => {
        const validationError = validateConnectionProject(project, { requireSsh: true });
        if (validationError) throw new Error(validationError);
        return toConnectionConfig(project);
      }
    });
    databaseConnectionService = new DatabaseConnectionService({
      profileService: databaseProfileService,
      secretStore: getCredentialStore(),
      runtimeRegistry: databaseDriverRuntimeRegistry,
      localResourceResolver: (input) => databaseLocalResourceStore.resolve(input),
      tunnelProvider: databaseTunnelService
    });
    databaseAccessCompanionService = new DatabaseAccessCompanionService({
      executablePath: resolveDatabaseAccessCompanionExecutablePath({
        isPackaged: app.isPackaged,
        resourcesPath: process.resourcesPath,
        appPath: app.getAppPath()
      }),
      prepareConnection: async ({ workspaceId, actorId, profileId }) => {
        const context = Object.freeze({ workspaceId, actorId });
        const profile = await requireReadyDatabaseAccessProfile(context, profileId);
        const connection = await resolveRuntimeConnection({
          workspaceId: context.workspaceId,
          profile,
          secretStore: getCredentialStore(),
          localResourceResolver: (input) => databaseLocalResourceStore.resolve(input),
          tunnelProvider: databaseTunnelService
        });
        return {
          profileName: profile.name,
          driverId: profile.driverId,
          readOnly: profile.accessMode === 'read-only',
          themeId: readThemePreferenceSync(),
          connection
        };
      },
      cleanupConnection: async (prepared) => releaseRuntimeConnection(prepared.connection),
      onStateChange: ({ workspaceId, profileId, state, reason }) => {
        sendDatabaseManagerEvent(workspaceId, 'access-manager-state', { profileId, state, reason });
      }
    });
    databaseQueryWorkspaceStore = new DatabaseQueryWorkspaceStore({ controlDatabase });
    databaseTaskService = new DatabaseTaskService({
      store: new DatabaseTaskStore({ controlDatabase }),
      onEvent: (workspaceId, task) => sendDatabaseManagerEvent(workspaceId, 'task-state', {
        taskId: task.id,
        profileId: task.profileId,
        state: task.state,
        phase: task.progress?.phase,
        percent: task.progress?.percent
      })
    });
    databaseOperationalLogService = new DatabaseOperationalLogService({
      profileService: databaseProfileService,
      queryWorkspaceStore: databaseQueryWorkspaceStore,
      taskService: databaseTaskService,
      pluginHealthStore: databasePluginHealthStore,
      operationalEvidenceStore: databaseOperationalEvidenceStore
    });
    databaseQueryService = new DatabaseQueryService({
      profileService: databaseProfileService,
      secretStore: getCredentialStore(),
      runtimeRegistry: databaseDriverRuntimeRegistry,
      connectionService: databaseConnectionService,
      localResourceResolver: (input) => databaseLocalResourceStore.resolve(input),
      tunnelProvider: databaseTunnelService,
      historyRecorder: (workspaceId, actorId, input) => databaseQueryWorkspaceStore.recordHistory(workspaceId, actorId, input)
    });
    databaseDefinitionExecutor = new DatabaseDefinitionExecutor({
      profileService: databaseProfileService,
      secretStore: getCredentialStore(),
      runtimeRegistry: databaseDriverRuntimeRegistry,
      localResourceResolver: (input) => databaseLocalResourceStore.resolve(input),
      tunnelProvider: databaseTunnelService
    });
    databaseExplainService = new DatabaseExplainService({
      profileService: databaseProfileService,
      queryService: databaseQueryService,
      taskService: databaseTaskService
    });
    databaseTransferService = new DatabaseTransferService({
      profileService: databaseProfileService,
      secretStore: getCredentialStore(),
      taskService: databaseTaskService,
      localResourceResolver: (input) => databaseLocalResourceStore.resolve(input),
      tunnelProvider: databaseTunnelService,
      showOpenDialog: (options) => dialog.showOpenDialog(mainWindow, options),
      showSaveDialog: (options) => dialog.showSaveDialog(mainWindow, options)
    });
    databaseSchemaService = new DatabaseSchemaService({
      profileService: databaseProfileService,
      secretStore: getCredentialStore(),
      runtimeRegistry: databaseDriverRuntimeRegistry,
      connectionService: databaseConnectionService,
      localResourceResolver: (input) => databaseLocalResourceStore.resolve(input),
      tunnelProvider: databaseTunnelService
    });
    databaseSchemaAdministrationService = new DatabaseSchemaAdministrationService({
      profileService: databaseProfileService,
      queryService: databaseQueryService,
      taskService: databaseTaskService,
      definitionExecutor: databaseDefinitionExecutor
    });
    databasePrincipalAdministrationService = new DatabasePrincipalAdministrationService({
      profileService: databaseProfileService,
      queryService: databaseQueryService,
      taskService: databaseTaskService,
      definitionExecutor: databaseDefinitionExecutor
    });
    databaseRowCrudService = new DatabaseRowCrudService({
      profileService: databaseProfileService,
      schemaService: databaseSchemaService,
      queryService: databaseQueryService
    });
    workspaceControlChangeHandlerEnabled = true;
    configureCloudSyncTimers(await readSettings());
    databaseControlStoreError = null;
  } catch (error) {
    if (databaseCloudSyncTimer) clearInterval(databaseCloudSyncTimer);
    databaseCloudSyncTimer = null;
    if (workspaceControlSyncTimer) clearInterval(workspaceControlSyncTimer);
    workspaceControlSyncTimer = null;
    workspaceControlChangeHandlerEnabled = false;
    await databaseAccessCompanionService?.dispose().catch(() => {});
    disposeDatabaseAccessFallbackWindows();
    databaseAccessCompanionService = null;
    await controlDatabase.close().catch(() => {});
    databaseControlStore = null;
    databaseProfileService = null;
    databaseConnectionService = null;
    databaseDriverRuntimeRegistry = null;
    databaseLocalResourceStore = null;
    databaseOperationalLogService = null;
    databaseOperationalEvidenceStore = null;
    databaseQueryService = null;
    databaseQueryWorkspaceStore = null;
    databaseResultExportService = null;
    databaseRowCrudService = null;
    databaseDefinitionExecutor = null;
    databaseExplainService = null;
    databaseTransferService = null;
    databaseSchemaAdministrationService = null;
    databasePrincipalAdministrationService = null;
    databaseSchemaService = null;
    databaseTaskService = null;
    databasePluginRegistry = null;
    databasePluginHealthStore = null;
    tabulariumClient = null;
    databaseCloudSyncOutbox = null;
    databaseControlStoreError = error;
    await getDatabaseLogStore().logger({ workspaceId: 'local', component: 'control-database' }).error(
      'Database Manager control database could not be opened.',
      { code: error.code || 'BACKUP_CONTROL_DB_OPEN_FAILED', error }
    );
  }
}

function getControlDatabase() {
  if (databaseControlStoreError) throw databaseControlStoreError;
  if (!databaseControlStore) throw new Error('Database Manager control database is not initialized.');
  return databaseControlStore;
}

function getDatabaseProfileService() {
  getControlDatabase();
  if (!databaseProfileService) throw new Error('Database Manager profiles are not initialized.');
  return databaseProfileService;
}

function getDatabaseAccessCompanionService() {
  getControlDatabase();
  if (!databaseAccessCompanionService) {
    throw Object.assign(new Error('DB Access Manager is not initialized.'), {
      code: 'DATABASE_ACCESS_NOT_INITIALIZED',
      safeMessage: 'DB Access Manager is not available on this device.',
      category: 'database-manager',
      retryable: true
    });
  }
  return databaseAccessCompanionService;
}

function databaseAccessContextChangedError() {
  return Object.assign(new Error('The database workspace changed while DB Access Manager was opening.'), {
    code: 'DATABASE_ACCESS_CONTEXT_CHANGED',
    safeMessage: 'The database workspace changed. Try Access again.',
    category: 'database-manager',
    retryable: true
  });
}

async function withDatabaseAccessContextTransition(action) {
  if (typeof action !== 'function') throw new TypeError('Database access context transition requires an action.');
  databaseAccessContextGeneration += 1;
  databaseAccessContextTransitions += 1;
  try {
    await databaseAccessCompanionService?.dispose().catch(() => {});
    disposeDatabaseAccessFallbackWindows();
    return await action();
  } finally {
    databaseAccessContextGeneration += 1;
    databaseAccessContextTransitions -= 1;
  }
}

async function requireReadyDatabaseAccessProfile(context, profileId) {
  const id = String(profileId || '').trim();
  if (!id || id.length > 200 || id.includes('\0')) {
    throw Object.assign(new Error('The database profile is invalid.'), {
      code: 'DATABASE_ACCESS_PROFILE_INVALID',
      safeMessage: 'The database profile is invalid.',
      category: 'database-manager',
      retryable: false
    });
  }
  const profile = await getDatabaseProfileService().get(context.workspaceId, id);
  if (!profile) {
    throw Object.assign(new Error('Database profile was not found.'), {
      code: 'DATABASE_ACCESS_PROFILE_NOT_FOUND',
      safeMessage: 'Database profile was not found.',
      category: 'database-manager',
      retryable: false
    });
  }
  if (!SUPPORTED_ACCESS_DRIVERS.includes(profile.driverId)) {
    throw Object.assign(new Error('DB Access Manager does not support this database driver yet.'), {
      code: 'DATABASE_ACCESS_DRIVER_UNSUPPORTED',
      safeMessage: 'DB Access Manager does not support this database driver yet.',
      category: 'database-manager',
      retryable: false
    });
  }
  if (profile.ssl?.clientCertificateRequired) {
    throw Object.assign(new Error('DB Access Manager does not support client-certificate database profiles yet.'), {
      code: 'DATABASE_ACCESS_CLIENT_CERTIFICATE_UNSUPPORTED',
      safeMessage: 'DB Access Manager does not support client-certificate database profiles yet.',
      category: 'database-manager',
      retryable: false
    });
  }
  const status = await getDatabaseConnectionService().status(context.workspaceId, context.actorId, id);
  if (status.state !== 'ready') {
    throw Object.assign(new Error('Connect this database profile before opening DB Access Manager.'), {
      code: 'DATABASE_ACCESS_CONNECTION_REQUIRED',
      safeMessage: 'Connect this database profile before opening DB Access Manager.',
      category: 'database-manager',
      retryable: true
    });
  }
  return profile;
}

function getDatabaseConnectionService() {
  getControlDatabase();
  if (!databaseConnectionService) throw new Error('Database Manager connections are not initialized.');
  return databaseConnectionService;
}

function getDatabaseLocalResourceStore() {
  getControlDatabase();
  if (!databaseLocalResourceStore) throw new Error('Database Manager local resources are not initialized.');
  return databaseLocalResourceStore;
}

function getDatabaseQueryService() {
  getControlDatabase();
  if (!databaseQueryService) throw new Error('Database Manager queries are not initialized.');
  return databaseQueryService;
}

function getDatabaseQueryWorkspaceStore() {
  getControlDatabase();
  if (!databaseQueryWorkspaceStore) throw new Error('Database Manager query workspace is not initialized.');
  return databaseQueryWorkspaceStore;
}

function getDatabaseTaskService() {
  getControlDatabase();
  if (!databaseTaskService) throw new Error('Database Manager tasks are not initialized.');
  return databaseTaskService;
}

function getDatabaseOperationalLogService() {
  getControlDatabase();
  if (!databaseOperationalLogService) throw new Error('Database Manager operational logs are not initialized.');
  return databaseOperationalLogService;
}

function getDatabaseExplainService() {
  getControlDatabase();
  if (!databaseExplainService) throw new Error('Database Manager EXPLAIN is not initialized.');
  return databaseExplainService;
}

function getDatabaseTransferService() {
  getControlDatabase();
  if (!databaseTransferService) throw new Error('Database Manager transfers are not initialized.');
  return databaseTransferService;
}

function getDatabaseResultExportService() {
  if (!databaseResultExportService) {
    databaseResultExportService = new DatabaseResultExportService({
      showSaveDialog: (options) => dialog.showSaveDialog(mainWindow, options),
      writeFile: (...args) => fs.writeFile(...args),
      openFile: (...args) => fs.open(...args),
      renameFile: (...args) => fs.rename(...args),
      removeFile: (filePath) => fs.rm(filePath, { force: true }),
      queryService: getDatabaseQueryService()
    });
  }
  return databaseResultExportService;
}

function getDatabaseSchemaService() {
  getControlDatabase();
  if (!databaseSchemaService) throw new Error('Database Manager schema discovery is not initialized.');
  return databaseSchemaService;
}

function getDatabaseSchemaAdministrationService() {
  getControlDatabase();
  if (!databaseSchemaAdministrationService) throw new Error('Database Manager schema administration is not initialized.');
  return databaseSchemaAdministrationService;
}

function getDatabasePrincipalAdministrationService() {
  getControlDatabase();
  if (!databasePrincipalAdministrationService) throw new Error('Database Manager user administration is not initialized.');
  return databasePrincipalAdministrationService;
}

function getDatabaseRowCrudService() {
  getControlDatabase();
  if (!databaseRowCrudService) throw new Error('Database Manager row editing is not initialized.');
  return databaseRowCrudService;
}

async function databaseManagerContext() {
  const settings = await readSettings();
  const workspaceId = settings.mode === 'cloud' ? String(settings.activeTeamId || '') : 'local';
  if (!workspaceId) throw Object.assign(new Error('Select a workspace before managing databases.'), { code: 'DATABASE_MANAGER_WORKSPACE_REQUIRED' });
  return {
    workspaceId,
    actorId: String(settings.auth?.uid || 'local-user')
  };
}

function databaseAccessFallbackWindowKey(context, profileId) {
  return JSON.stringify([
    String(context?.workspaceId || ''),
    String(context?.actorId || ''),
    String(profileId || '')
  ]);
}

async function openDatabaseAccessFallbackWindow(context, profile) {
  const profileId = String(profile?.id || '').trim();
  const key = databaseAccessFallbackWindowKey(context, profileId);
  const existing = databaseAccessFallbackWindows.get(key);
  if (existing) {
    try {
      await existing.readyPromise;
      if (existing.window && !existing.window.isDestroyed()) {
        existing.window.show();
        existing.window.focus();
        return { profileId, state: 'focused' };
      }
    } catch {
      // The stale entry is replaced below so Access remains retryable.
    }
    databaseAccessFallbackWindows.delete(key);
  }

  const accessWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1050,
    minHeight: 700,
    title: `${String(profile?.name || 'Database')} - DB Access Manager`,
    icon: APP_ICON,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f6f7fb',
    webPreferences: {
      preload: path.join(__dirname, 'database-manager', 'access-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });
  const entry = {
    window: accessWindow,
    workspaceId: String(context?.workspaceId || ''),
    actorId: String(context?.actorId || ''),
    profileId,
    requestIds: new Set(),
    readyPromise: null
  };
  databaseAccessFallbackWindows.set(key, entry);
  accessWindow.setMenu(null);
  accessWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  accessWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  accessWindow.webContents.on('console-message', (event) => {
    if (!['warning', 'error'].includes(event.level)) return;
    console.error(`[database-access-renderer] ${event.message} (${event.sourceId}:${event.lineNumber})`);
  });
  accessWindow.on('closed', () => {
    if (databaseAccessFallbackWindows.get(key) === entry) databaseAccessFallbackWindows.delete(key);
    sendDatabaseManagerEvent(context.workspaceId, 'access-manager-state', {
      profileId,
      state: 'closed',
      reason: 'window-closed'
    });
  });

  entry.readyPromise = accessWindow.loadFile(
    path.join(__dirname, 'renderer', 'index.html'),
    {
      query: {
        databaseAccessProfileId: profileId,
        databaseAccessWorkspaceId: String(context?.workspaceId || '')
      }
    }
  );
  try {
    await entry.readyPromise;
    if (accessWindow.isDestroyed()) throw new Error('DB Access Manager window closed during startup.');
    accessWindow.show();
    accessWindow.focus();
    sendDatabaseManagerEvent(context.workspaceId, 'access-manager-state', { profileId, state: 'active', reason: 'embedded-fallback' });
    return { profileId, state: 'active' };
  } catch {
    if (databaseAccessFallbackWindows.get(key) === entry) databaseAccessFallbackWindows.delete(key);
    if (!accessWindow.isDestroyed()) accessWindow.destroy();
    throw Object.assign(new Error('DB Access Manager could not be opened.'), {
      code: 'DATABASE_ACCESS_FALLBACK_FAILED',
      safeMessage: 'DB Access Manager could not be opened.',
      category: 'database-manager',
      retryable: true
    });
  }
}

function closeDatabaseAccessFallbackWindow(context, profileId) {
  const key = databaseAccessFallbackWindowKey(context, profileId);
  const entry = databaseAccessFallbackWindows.get(key);
  if (!entry) return;
  databaseAccessFallbackWindows.delete(key);
  if (entry.window && !entry.window.isDestroyed()) entry.window.close();
}

function disposeDatabaseAccessFallbackWindows() {
  for (const entry of databaseAccessFallbackWindows.values()) {
    if (entry.window && !entry.window.isDestroyed()) entry.window.close();
  }
  databaseAccessFallbackWindows.clear();
}

function databaseAccessFallbackEntryForSender(event) {
  const sender = event?.sender;
  if (!sender) return null;
  return [...databaseAccessFallbackWindows.values()].find((entry) => (
    entry.window && !entry.window.isDestroyed() && entry.window.webContents === sender
  )) || null;
}

function requireDatabaseAccessFallbackProfile(event, context, profileId) {
  const entry = databaseAccessFallbackEntryForSender(event);
  if (!entry) return null;
  const currentWorkspaceId = String(context?.workspaceId || '');
  const currentActorId = String(context?.actorId || '');
  const requestedProfileId = String(profileId || '');
  if (entry.workspaceId !== currentWorkspaceId || entry.actorId !== currentActorId) {
    throw Object.assign(new Error('The database workspace changed.'), {
      code: 'DATABASE_ACCESS_CONTEXT_CHANGED',
      safeMessage: 'The database workspace changed. Close DB Access Manager and open it again.',
      category: 'database-manager',
      retryable: true
    });
  }
  if (requestedProfileId !== entry.profileId) {
    throw Object.assign(new Error('DB Access Manager cannot use a different profile.'), {
      code: 'DATABASE_ACCESS_PROFILE_SCOPE_VIOLATION',
      safeMessage: 'DB Access Manager is limited to the database profile that opened this window.',
      category: 'database-manager',
      retryable: false
    });
  }
  return entry;
}

function requireDatabaseAccessFallbackRequest(event, context, requestId) {
  const entry = databaseAccessFallbackEntryForSender(event);
  if (!entry) return null;
  requireDatabaseAccessFallbackProfile(event, context, entry.profileId);
  if (!entry.requestIds.has(String(requestId || ''))) {
    throw Object.assign(new Error('DB Access Manager cannot control this request.'), {
      code: 'DATABASE_ACCESS_REQUEST_SCOPE_VIOLATION',
      safeMessage: 'DB Access Manager can only control operations started by this window.',
      category: 'database-manager',
      retryable: false
    });
  }
  return entry;
}

function sendDatabaseManagerEvent(workspaceId, type, payload) {
  recordDatabaseOperationalEvidence(workspaceId, type, payload);
  const eventProfileId = String(payload?.profileId || '');
  const targets = [
    mainWindow,
    ...[...databaseAccessFallbackWindows.values()]
      .filter((entry) => entry.workspaceId === String(workspaceId || '')
        && (!eventProfileId || entry.profileId === eventProfileId))
      .map((entry) => entry.window)
  ].filter((window, index, windows) => (
    window && !window.isDestroyed() && !window.webContents?.isDestroyed() && windows.indexOf(window) === index
  ));
  if (!targets.length) return null;
  try {
    if (databaseManagerEventSequence >= Number.MAX_SAFE_INTEGER) databaseManagerEventSequence = 0;
    const event = createDatabaseManagerEvent(type, workspaceId, payload, { sequence: databaseManagerEventSequence + 1 });
    databaseManagerEventSequence = event.sequence;
    for (const target of targets) target.webContents.send('database-manager:event', event);
    return event;
  } catch {
    return null;
  }
}

function recordDatabaseOperationalEvidence(workspaceId, type, payload = {}) {
  if (!databaseOperationalEvidenceStore || !workspaceId || !payload?.profileId) return;
  const category = type === 'connection-status' ? 'connection' : type === 'schema-change' ? 'schema' : null;
  if (!category) return;
  const state = String(payload.state || '').toLowerCase();
  if (category === 'connection' && !['tested', 'ready', 'closed', 'failed'].includes(state)) return;
  if (category === 'schema' && !['changed', 'failed', 'cancelled'].includes(state)) return;
  databaseOperationalEvidenceStore.append(workspaceId, {
    profileId: payload.profileId,
    category,
    operation: payload.operation,
    state,
    code: payload.code
  }).catch(() => {});
}

async function databaseProfileForRenderer(workspaceId, profile) {
  if (!profile || !['file', 'folder'].includes(profile.endpoint?.kind)) return profile;
  const localResource = await getDatabaseLocalResourceStore().metadata({ workspaceId, profileId: profile.id, kind: profile.endpoint.kind });
  return { ...profile, localResource };
}

function databaseInstalledDriverIds() {
  return new Set(['postgresql', 'mysql', 'sqlite', ...(databasePluginRegistry?.listInstalled().map((item) => item.pluginId) || [])]);
}

async function executeDatabaseCloudSyncOperation(operation) {
  await ensureActiveTeamUnlocked();
  const target = ['teams', operation.workspaceId, 'databaseProfiles', operation.profileId];
  const remote = await getDoc(target);
  const plan = planCloudSyncOperation(operation, remote);
  if (plan.action === 'noop') return { profileId: operation.profileId, deleted: true };
  try {
    if (plan.action === 'delete') return deleteDoc(target, { precondition: plan.precondition });
    return patchDoc(target, operation.document, { precondition: plan.precondition });
  } catch (error) {
    const firestoreStatus = String(error?.body?.error?.status || '').toUpperCase();
    if ([409, 412].includes(Number(error?.status)) || ['ABORTED', 'ALREADY_EXISTS', 'FAILED_PRECONDITION'].includes(firestoreStatus)) {
      throw Object.assign(new Error('Cloud database profile metadata changed on another device.'), {
        code: 'DATABASE_MANAGER_CLOUD_SYNC_CONFLICT', category: 'database-cloud-sync', retryable: false
      });
    }
    throw error;
  }
}

async function reconcileDatabaseProfileMetadata(workspaceId) {
  if (!databaseCloudSyncOutbox) return { attempted: 0, succeeded: 0, failed: [], pending: null, unavailable: true };
  return databaseCloudSyncOutbox.flush(workspaceId, executeDatabaseCloudSyncOperation, { limit: 100 });
}

async function logDatabaseCloudSyncFailure(workspaceId, code) {
  return getDatabaseLogStore().logger({ workspaceId, component: 'database-cloud-sync' }).warn(
    'Database profile cloud synchronization remains pending.',
    { code: code || 'DATABASE_MANAGER_CLOUD_SYNC_PENDING' }
  ).catch(() => {});
}

async function listDatabaseProfilesForRenderer(context, options = {}) {
  const localProfiles = await getDatabaseProfileService().list(context.workspaceId, options);
  const renderedLocal = await Promise.all(localProfiles.map((profile) => databaseProfileForRenderer(context.workspaceId, profile)));
  const settings = await readSettings();
  if (settings.mode !== 'cloud') return renderedLocal;
  const reconciliation = await reconcileDatabaseProfileMetadata(context.workspaceId).catch(async (error) => {
    await logDatabaseCloudSyncFailure(context.workspaceId, error.code);
    return { pending: null, unavailable: true };
  });
  let cloudProfiles;
  try {
    cloudProfiles = await listCollection(['teams', context.workspaceId, 'databaseProfiles']);
  } catch (error) {
    await logDatabaseCloudSyncFailure(context.workspaceId, error.code);
    return renderedLocal.map((profile) => ({ ...profile, cloudSyncState: 'offline' }));
  }
  const pending = databaseCloudSyncOutbox ? await databaseCloudSyncOutbox.listPending(context.workspaceId) : [];
  const pendingById = new Map(pending.map((operation) => [operation.profileId, operation]));
  return mergeCloudProfiles(renderedLocal, cloudProfiles, { installedDrivers: databaseInstalledDriverIds() })
    .map((profile) => {
      const pendingOperation = pendingById.get(profile.id);
      if (profile.cloudOnly && !pendingOperation) return profile;
      return { ...profile, cloudSyncState: pendingOperation?.lastErrorCode === 'DATABASE_MANAGER_CLOUD_SYNC_CONFLICT' ? 'conflict' : pendingOperation ? 'pending' : reconciliation.unavailable ? 'unavailable' : 'synced' };
    });
}

async function syncDatabaseProfileMetadata(context, profile, expectedCloudRevision = 0) {
  const settings = await readSettings();
  if (settings.mode !== 'cloud') return profile;
  if (!databaseCloudSyncOutbox) return { ...profile, cloudSyncState: 'unavailable' };
  try {
    await databaseCloudSyncOutbox.enqueueUpsert(context.workspaceId, profile, { expectedRevision: expectedCloudRevision });
    const result = await reconcileDatabaseProfileMetadata(context.workspaceId);
    const pending = await databaseCloudSyncOutbox.listPending(context.workspaceId);
    const pendingOperation = pending.find((operation) => operation.profileId === profile.id);
    const state = pendingOperation?.lastErrorCode === 'DATABASE_MANAGER_CLOUD_SYNC_CONFLICT' ? 'conflict' : pendingOperation ? 'pending' : 'synced';
    if (result.failed?.length) await logDatabaseCloudSyncFailure(context.workspaceId, result.failed[0].code);
    return { ...profile, cloudSyncState: state };
  } catch (error) {
    await logDatabaseCloudSyncFailure(context.workspaceId, error.code);
    return { ...profile, cloudSyncState: 'unavailable' };
  }
}

async function removeDatabaseProfileMetadata(context, profileId, expectedCloudRevision = null) {
  const settings = await readSettings();
  if (settings.mode !== 'cloud') return { cloudSyncState: 'local' };
  if (!databaseCloudSyncOutbox) return { cloudSyncState: 'unavailable' };
  try {
    await databaseCloudSyncOutbox.enqueueDelete(context.workspaceId, profileId, { expectedRevision: expectedCloudRevision });
    const result = await reconcileDatabaseProfileMetadata(context.workspaceId);
    const pending = await databaseCloudSyncOutbox.listPending(context.workspaceId);
    if (result.failed?.length) await logDatabaseCloudSyncFailure(context.workspaceId, result.failed[0].code);
    const pendingOperation = pending.find((operation) => operation.profileId === profileId);
    return { cloudSyncState: pendingOperation?.lastErrorCode === 'DATABASE_MANAGER_CLOUD_SYNC_CONFLICT' ? 'conflict' : pendingOperation ? 'pending' : 'synced' };
  } catch (error) {
    await logDatabaseCloudSyncFailure(context.workspaceId, error.code);
    return { cloudSyncState: 'unavailable' };
  }
}

async function resolveDatabaseProfileCloudConflict(context, profileIdValue, strategyValue) {
  if (!databaseCloudSyncOutbox) throw Object.assign(new Error('Cloud profile synchronization is unavailable.'), { code: 'DATABASE_MANAGER_CLOUD_SYNC_UNAVAILABLE' });
  const profileId = String(profileIdValue || '').trim();
  const strategy = String(strategyValue || '').trim().toLowerCase();
  if (!profileId || profileId.length > 200 || !['keep-local', 'use-cloud'].includes(strategy)) throw new TypeError('Database cloud conflict resolution is invalid.');
  const pending = await databaseCloudSyncOutbox.getOperation(context.workspaceId, profileId);
  if (!pending || pending.lastErrorCode !== 'DATABASE_MANAGER_CLOUD_SYNC_CONFLICT') {
    throw Object.assign(new Error('This database profile no longer has a cloud synchronization conflict.'), { code: 'DATABASE_MANAGER_CLOUD_SYNC_CONFLICT_NOT_FOUND' });
  }
  await ensureActiveTeamUnlocked();
  const target = ['teams', context.workspaceId, 'databaseProfiles', profileId];
  const remoteRaw = await getDoc(target);
  const remote = remoteRaw ? normalizeCloudProfileDocument(remoteRaw) : null;
  if (strategy === 'keep-local') {
    await databaseCloudSyncOutbox.rebase(context.workspaceId, profileId, remote?.revision || 0);
    const reconciliation = await reconcileDatabaseProfileMetadata(context.workspaceId);
    const remaining = await databaseCloudSyncOutbox.getOperation(context.workspaceId, profileId);
    return { profileId, strategy, cloudSyncState: remaining?.lastErrorCode === 'DATABASE_MANAGER_CLOUD_SYNC_CONFLICT' ? 'conflict' : remaining ? 'pending' : 'synced', reconciliation };
  }
  const local = await getDatabaseProfileService().get(context.workspaceId, profileId);
  if (local && remote && local.driverId !== remote.metadata.driverId) {
    throw Object.assign(new Error('The cloud profile uses a different driver. Remove the local profile before setting it up again.'), { code: 'DATABASE_MANAGER_CLOUD_DRIVER_CONFLICT' });
  }
  if (local && remote && !remote.deletedAt) {
    const cloudInput = { ...remote.metadata };
    delete cloudInput.settings;
    delete cloudInput.startupScript;
    delete cloudInput.queryTimeoutMs;
    await getDatabaseProfileService().update(context.workspaceId, context.actorId, profileId, cloudInput, local.revision);
  } else if (local) {
    await getDatabaseProfileService().delete(context.workspaceId, context.actorId, profileId, local.revision);
    await getDatabaseLocalResourceStore().remove({ workspaceId: context.workspaceId, profileId }).catch(() => {});
  }
  if (local) await getDatabaseConnectionService().closeProfile(context.workspaceId, profileId);
  await databaseCloudSyncOutbox.discard(context.workspaceId, profileId);
  return { profileId, strategy, cloudSyncState: 'synced' };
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

async function writeThemePreference(themeId) {
  const settings = await readSettings();
  await writeSettings({ ...settings, themeId: String(themeId || '') });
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

async function getProjectLocalSettings(projectId) {
  const id = String(projectId || '').trim();
  if (!id) return normalizeProjectLocalSettings();
  const settings = await readSettings();
  return normalizeProjectLocalSettings(projectLocalSettingsMap(settings)[id]);
}

async function setProjectLocalSettings(projectId, nextSettings = {}) {
  const id = String(projectId || '').trim();
  if (!id) return normalizeProjectLocalSettings();
  const settings = await readSettings();
  const projectLocalSettings = projectLocalSettingsMap(settings);
  const normalized = normalizeProjectLocalSettings(nextSettings);

  if (normalized.ftpLocalPath) projectLocalSettings[id] = normalized;
  else delete projectLocalSettings[id];

  await writeSettings({
    ...settings,
    projectLocalSettings
  });

  return normalizeProjectLocalSettings(projectLocalSettings[id]);
}

async function deleteProjectLocalSettings(projectId) {
  const id = String(projectId || '').trim();
  if (!id) return false;
  const settings = await readSettings();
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
  } catch {
    settingsCache = defaultSettings();
  }
  return structuredClone(settingsCache);
}

async function writeSettings(nextSettings) {
  settingsCache = {
    ...defaultSettings(),
    ...nextSettings
  };
  await fs.writeFile(getSettingsPath(), JSON.stringify(settingsCache, null, 2));
  configureCloudSyncTimers(settingsCache);
  return structuredClone(settingsCache);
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

async function readStore() {
  await ensureStore();
  const raw = await fs.readFile(getStorePath(), 'utf8');
  try {
    const data = JSON.parse(raw);
    return {
      projects: Array.isArray(data.projects) ? data.projects.map(normalizeStoredProject) : [],
      templates: Array.isArray(data.templates) ? data.templates.map(normalizeStoredTemplate) : []
    };
  } catch {
    return { projects: [], templates: [] };
  }
}

async function writeStore(data) {
  const payload = {
    ...data,
    templates: stripBuiltInTemplates(data.templates)
  };
  await fs.writeFile(getStorePath(), JSON.stringify(payload, null, 2));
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
    return 'Email and password login is not enabled for this app.';
  }
  if (normalized.includes('expired oob code') || normalized.includes('invalid oob code')) {
    return 'That link is no longer valid. Request a new one and try again.';
  }
  if (normalized.includes('token expired') || normalized.includes('invalid id token')) {
    return 'Your session expired. Please login again.';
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
    provider: payload.providerId || payload.providerUserInfo?.[0]?.providerId || ''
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
  const dmSansFontUrl = (fileName) => pathToFileURL(path.join(__dirname, 'assets', 'fonts', fileName)).href;
  const dmSansFontFaces = `
      @font-face {
        font-family: "DM Sans";
        font-style: normal;
        font-weight: 400;
        font-display: swap;
        src: url("${dmSansFontUrl('DMSans-Regular.ttf')}") format("truetype");
      }
      @font-face {
        font-family: "DM Sans";
        font-style: normal;
        font-weight: 500;
        font-display: swap;
        src: url("${dmSansFontUrl('DMSans-Medium.ttf')}") format("truetype");
      }
      @font-face {
        font-family: "DM Sans";
        font-style: normal;
        font-weight: 600;
        font-display: swap;
        src: url("${dmSansFontUrl('DMSans-SemiBold.ttf')}") format("truetype");
      }
      @font-face {
        font-family: "DM Sans";
        font-style: normal;
        font-weight: 700;
        font-display: swap;
        src: url("${dmSansFontUrl('DMSans-Bold.ttf')}") format("truetype");
      }
      @font-face {
        font-family: "DM Sans";
        font-style: normal;
        font-weight: 800;
        font-display: swap;
        src: url("${dmSansFontUrl('DMSans-ExtraBold.ttf')}") format("truetype");
      }`;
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
          --page: #101514;
          --surface: #18201f;
          --surface-muted: #1d2725;
          --ink: #edf4f2;
          --muted: #9cacaa;
          --line: #30403d;
          --brand: #42c6a5;
          --brand-strong: #70dabc;
          --brand-soft: #173d34;
          --accent: #72aef0;
          --shadow: 0 24px 70px rgba(0, 0, 0, 0.32);
        }
      }
      * { box-sizing: border-box; }
      ${dmSansFontFaces}
      body {
        margin: 0;
        min-height: 100vh;
        color: var(--ink);
        background-color: var(--page);
        background-image:
          linear-gradient(var(--line) 1px, transparent 1px),
          linear-gradient(90deg, var(--line) 1px, transparent 1px);
        background-size: 42px 42px;
        font-family: "DM Sans", sans-serif;
      }
      body::before {
        content: '';
        position: fixed;
        inset: 0;
        pointer-events: none;
        background: rgba(244, 246, 248, 0.82);
      }
      @media (prefers-color-scheme: dark) {
        body::before { background: rgba(16, 21, 20, 0.86); }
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
        color: #ffffff;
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
    throw new Error('Google redirect URI must use localhost or 127.0.0.1 for desktop login.');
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
        finish(new Error('Google login cancelled.'));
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
          title: 'Sign in could not be verified',
          message: 'DeployerX stopped this sign-in attempt because the security response did not match.',
          detail: 'Return to DeployerX and start Google sign in again. Nothing was changed in your workspace.'
        }));
        finish(new Error('Google login state did not match.'));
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
          title: 'Google sign in was cancelled',
          message: 'No account was connected, and your DeployerX workspace has not been changed.',
          detail: 'Close this tab to return to DeployerX. You can try again whenever you are ready.'
        }));
        finish(new Error(`Google login failed: ${error}`));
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
          title: 'Sign in was not completed',
          message: 'Google did not return the authorization needed to connect your account.',
          detail: 'Return to DeployerX and try again. If the issue continues, check the Google OAuth configuration.'
        }));
        finish(new Error('Google login did not return an authorization code.'));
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

      timeout = setTimeout(() => finish(new Error('Google login timed out. Please try again.')), 180000);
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
  const provider = user.providerUserInfo?.[0]?.providerId || auth.provider || '';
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
  if (!settings.auth?.refreshToken) throw new Error('Login is required.');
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
        if (!latestSettings.auth) throw new Error('Login is required.');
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
  if (!auth?.idToken || !auth.uid) throw new Error('Login is required.');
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

const WORKSPACE_CONTROL_CLOUD_COLLECTION = 'workspaceControlRecords';
const workspaceControlSyncPromises = new Map();
const workspaceControlLastSyncAt = new Map();

function workspaceControlCloudDocument(type, record) {
  const projected = projectWorkspaceControlRecord(type, record);
  if (!projected || !cloudUnlock.key) return null;
  return {
    entityType: type,
    entityId: String(projected.id),
    revision: Math.max(1, Number(projected.revision) || 1),
    updatedAt: String(projected.updatedAt || projected.createdAt || nowIso()),
    deletedAt: projected.deletedAt || null,
    encryptedPayload: encryptJsonWithKey(projected, cloudUnlock.key),
    secretStorage: 'workspace-auth-v2'
  };
}

function workspaceControlCloudRecord(document) {
  if (!document?.encryptedPayload || !cloudUnlock.key || !SHARED_CONTROL_ENTITY_TYPES.includes(document.entityType)) return null;
  try {
    const record = decryptJsonWithKey(document.encryptedPayload, cloudUnlock.key);
    if (!record?.id || String(record.id) !== String(document.entityId || '')) return null;
    const projected = projectWorkspaceControlRecord(document.entityType, record);
    return projected ? { type: document.entityType, record: projected } : null;
  } catch {
    return null;
  }
}

function workspaceControlContextIsCurrent(workspaceId, settings) {
  return settings.mode === 'cloud' && String(settings.activeTeamId || '') === String(workspaceId || '');
}

async function writeWorkspaceControlRecord(workspaceId, type, record) {
  const projected = projectWorkspaceControlRecord(type, record);
  if (!projected) return null;
  const settings = await readSettings();
  if (!workspaceControlContextIsCurrent(workspaceId, settings)) return null;
  await ensureActiveTeamUnlocked();
  const documentId = workspaceControlDocumentId(type, projected.id);
  const target = ['teams', workspaceId, WORKSPACE_CONTROL_CLOUD_COLLECTION, documentId];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const currentDocument = await getDoc(target);
    const currentCloud = workspaceControlCloudRecord(currentDocument);
    if (currentCloud && (workspaceControlRecordsEquivalent(type, currentCloud.record, projected) || compareWorkspaceControlRecords(currentCloud.record, projected) > 0)) return currentDocument;
    try {
      return await patchDoc(target, workspaceControlCloudDocument(type, projected), {
        precondition: currentDocument?.__updateTime ? { updateTime: currentDocument.__updateTime } : { exists: false }
      });
    } catch (error) {
      if (![409, 412].includes(Number(error?.status)) || attempt === 2) throw error;
    }
  }
  return null;
}

async function syncWorkspaceControlChangesToCloud(changes = []) {
  const settings = await readSettings();
  const workspaceId = settings.mode === 'cloud' ? String(settings.activeTeamId || '') : '';
  if (!workspaceId) return;
  const sharedChanges = changes.filter(({ type, previous, record }) => (
    String(record?.workspaceId || '') === workspaceId && workspaceControlChangeIsShared(type, previous, record)
  ));
  if (!sharedChanges.length) return;
  await ensureActiveTeamUnlocked();
  for (const { type, record } of sharedChanges) await writeWorkspaceControlRecord(workspaceId, type, record);
  workspaceControlLastSyncAt.set(workspaceId, Date.now());
}

async function syncWorkspaceControlFromCloud(workspaceId, { force = false } = {}) {
  const tenant = String(workspaceId || '');
  if (!tenant || !databaseControlStore) return;
  const settings = await readSettings();
  if (!workspaceControlContextIsCurrent(tenant, settings)) return;
  if (!force && Date.now() - Number(workspaceControlLastSyncAt.get(tenant) || 0) < 3000) return;
  if (workspaceControlSyncPromises.has(tenant)) return workspaceControlSyncPromises.get(tenant);
  const syncPromise = (async () => {
    await ensureActiveTeamUnlocked();
    const database = getControlDatabase();
    const remoteItems = (await listCollection(['teams', tenant, WORKSPACE_CONTROL_CLOUD_COLLECTION]))
      .map(workspaceControlCloudRecord)
      .filter(Boolean);
    const remoteByKey = new Map(remoteItems.map(({ type, record }) => [`${type}:${record.id}`, record]));
    for (const type of SHARED_CONTROL_ENTITY_TYPES) {
      const localRecords = await database.repository(type).list(tenant, { includeDeleted: true, limit: 1000 });
      const localById = new Map(localRecords.map((record) => [String(record.id), record]));
      for (const { type: remoteType, record: remote } of remoteItems.filter((item) => item.type === type)) {
        const local = localById.get(String(remote.id));
        if (!local || (!workspaceControlRecordsEquivalent(type, remote, local) && compareWorkspaceControlRecords(remote, projectWorkspaceControlRecord(type, local)) > 0)) {
          await database.upsertSnapshot(remoteType, tenant, mergeWorkspaceControlRecord(type, local, remote));
        }
      }
      for (const local of localRecords) {
        const remote = remoteByKey.get(`${type}:${local.id}`);
        if (!remote || (!workspaceControlRecordsEquivalent(type, local, remote) && compareWorkspaceControlRecords(projectWorkspaceControlRecord(type, local), remote) > 0)) {
          await writeWorkspaceControlRecord(tenant, type, local);
        }
      }
    }
    workspaceControlLastSyncAt.set(tenant, Date.now());
  })().finally(() => workspaceControlSyncPromises.delete(tenant));
  workspaceControlSyncPromises.set(tenant, syncPromise);
  return syncPromise;
}

async function logWorkspaceControlSyncFailure(error, workspaceId = '') {
  return getDatabaseLogStore().logger({ workspaceId: workspaceId || 'local', component: 'workspace-control-sync' }).warn(
    'Workspace configuration synchronization remains pending.',
    { code: error?.code || 'WORKSPACE_CONTROL_SYNC_PENDING' }
  ).catch(() => {});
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
  if (!team || !member) throw new Error('You do not have access to this workspace.');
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
  await patchDoc(['users', auth.uid], profile);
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
  if (settings.mode !== 'cloud') return null;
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
    throw new Error('You need access to all servers before creating a server.');
  }
  if (!creating && !hasWorkspaceServerAccess(member, serverId)) {
    throw new Error('You do not have access to this server.');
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

function prepareCloudTemplateForSave(template) {
  const normalized = normalizeStoredTemplate(template);
  return {
    id: String(normalized.id || ''),
    updatedAt: normalized.updatedAt || nowIso(),
    encryptedPayload: encryptJsonWithKey(normalized, cloudUnlock.key),
    secretStorage: 'workspace-auth-v2'
  };
}

function prepareCloudTemplateForRead(template) {
  if (template?.encryptedPayload && cloudUnlock.key) {
    try {
      return normalizeStoredTemplate(decryptJsonWithKey(template.encryptedPayload, cloudUnlock.key));
    } catch {
      return normalizeStoredTemplate({ id: template.id, name: 'Encrypted template', commands: [] });
    }
  }
  return normalizeStoredTemplate(template);
}

async function readCloudStore() {
  const teamId = await ensureActiveTeamUnlocked();
  const [projects, templates] = await Promise.all([
    listCollection(['teams', teamId, 'projects']),
    listCollection(['teams', teamId, 'templates'])
  ]);
  return {
    projects: projects.map(prepareCloudProjectForRead),
    templates: templates.map(prepareCloudTemplateForRead)
  };
}

async function writeCloudStore(data) {
  const teamId = await ensureActiveTeamUnlocked();
  const projects = Array.isArray(data.projects) ? data.projects : [];
  const templates = stripBuiltInTemplates(Array.isArray(data.templates) ? data.templates : []);
  const existingProjects = await listCollection(['teams', teamId, 'projects']);
  const existingTemplates = await listCollection(['teams', teamId, 'templates']);
  const nextProjectIds = new Set(projects.map((project) => String(project.id)));
  const nextTemplateIds = new Set(templates.map((template) => String(template.id)));

  for (const project of existingProjects) {
    if (!nextProjectIds.has(String(project.id))) {
      await deleteDoc(['teams', teamId, 'projects', project.id]);
    }
  }
  for (const template of existingTemplates) {
    if (!nextTemplateIds.has(String(template.id))) {
      await deleteDoc(['teams', teamId, 'templates', template.id]);
    }
  }

  for (const project of projects) {
    await patchDoc(['teams', teamId, 'projects', project.id], prepareCloudProjectForSave(project));
  }
  for (const template of templates) {
    await patchDoc(['teams', teamId, 'templates', template.id], prepareCloudTemplateForSave(template));
  }
}

async function mergeLocalStoreIntoCloud(localData) {
  const teamId = await ensureActiveTeamUnlocked();
  const projects = Array.isArray(localData.projects) ? localData.projects : [];
  const templates = Array.isArray(localData.templates) ? localData.templates : [];

  for (const project of projects) {
    await patchDoc(['teams', teamId, 'projects', project.id], prepareCloudProjectForSave(project));
  }
  for (const template of templates) {
    await patchDoc(['teams', teamId, 'templates', template.id], prepareCloudTemplateForSave(template));
  }
}

async function readCurrentStore() {
  const settings = await readSettings();
  return settings.mode === 'cloud' ? readCloudStore() : readStore();
}

async function writeCurrentStore(data) {
  const settings = await readSettings();
  if (settings.mode === 'cloud') return writeCloudStore(data);
  return writeStore(data);
}

function normalizeMcpIntegration(config = {}) {
  return {
    enabled: config.enabled !== false,
    port: Math.min(65535, Math.max(1024, Math.round(Number(config.port) || 43821))),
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
    const [projects, templates] = await Promise.all([
      Promise.all((member.serverIds || []).map((projectId) => getDoc(['teams', teamId, 'projects', projectId]))),
      listCollection(['teams', teamId, 'templates'])
    ]);
    data = {
      projects: projects.filter(Boolean).map(prepareCloudProjectForRead),
      templates: templates.map(prepareCloudTemplateForRead)
    };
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

function ensureMcpServer() {
  if (!mcpServer) {
    mcpServer = new DeployerXMcpServer({
      getProjects: async () => {
        const data = await readCurrentStore();
        return data.projects || [];
      },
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
    return Promise.all(clients.map(async ({ configPath, iconPath, commandPath, commandArgs, format, installed, ...client }) => {
      let icon = client.id === 'codex'
        ? CODEX_ICON_DATA_URL
        : client.id === 'opencode'
        ? 'assets/agent-logos/opencode.svg'
        : client.id.startsWith('claude') ? 'assets/agent-logos/claude-code.svg' : '';
      if (iconPath && !icon) {
        try {
          const image = ['.png', '.jpg', '.jpeg', '.ico'].includes(path.extname(iconPath).toLowerCase())
            ? nativeImage.createFromPath(iconPath)
            : await app.getFileIcon(iconPath, { size: 'normal' });
          if (image && !image.isEmpty()) icon = image.toDataURL();
        } catch { /* Keep the bundled fallback logo when file icon extraction fails. */ }
      }
      return { ...client, installed, runnable: Boolean(commandPath && ['codex', 'claude-code', 'gemini', 'opencode'].includes(client.id)), icon };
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

async function rotateMcpToken() {
  if (mcpRestorePromise) await mcpRestorePromise.catch(() => {});
  const settings = await readSettings();
  const current = normalizeMcpIntegration(settings.mcpIntegration || {});
  const token = createMcpToken();
  const tokenEncrypted = await persistMcpToken(token);
  const next = normalizeMcpIntegration({
    ...current,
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

function queueWorkspaceSwitchMaintenance(workspaceId) {
  workspaceSwitchMaintenancePromise = workspaceSwitchMaintenancePromise.catch(() => {}).then(async () => {
    const settings = await readSettings().catch(() => null);
    if (String(settings?.activeTeamId || '') !== String(workspaceId || '')) return;
    await syncWorkspaceControlFromCloud(workspaceId, { force: true })
      .catch(error => logWorkspaceControlSyncFailure(error, workspaceId));
  }).catch(() => {});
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

async function deleteTemplateFromCurrentStore(id) {
  const settings = await readSettings();
  if (settings.mode === 'cloud') {
    const teamId = await ensureActiveTeamUnlocked();
    await deleteDoc(['teams', teamId, 'templates', id]);
    return;
  }
  const data = await readStore();
  data.templates = data.templates.filter((template) => template.id !== id);
  await writeStore(data);
}

async function queryPendingInvites(email) {
  const emailLower = emailKey(email);
  if (!emailLower) return [];
  let invites = [];
  try {
    invites = await listCollection(inviteInboxPath(emailLower));
  } catch {
    invites = [];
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
  }

  const seen = new Set();
  return invites
    .filter((invite) => invite.status === 'pending')
    .map((invite) => {
      const parts = String(invite.__path || '').split('/');
      const teamIndex = parts.indexOf('teams');
      return {
        ...invite,
        teamId: teamIndex >= 0 ? parts[teamIndex + 1] : invite.teamId
      };
    })
    .filter((invite) => {
      const key = `${invite.teamId || ''}:${invite.id || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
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
    if (isRecoverableCloudDataError(error)) return null;
    throw error;
  }
}

async function teamSnapshot(options = {}) {
  const auth = options.auth || (await requireAuthSession());
  const settings = options.settings || (await readSettings());
  const lightweight = Boolean(options.lightweight);
  const profile = options.profile || (await readUserProfile(auth.uid)) || (await writeUserProfile(auth));
  const profileTeamRefs = Array.isArray(profile.teams) ? profile.teams : [];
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
          return {
            id: team.id,
            name: team.name || teamRef.name || 'Team',
            ownerUid: team.ownerUid || '',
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

  let activeTeamId = settings.activeTeamId;
  if (activeTeamId && !teams.some((team) => team.id === activeTeamId)) activeTeamId = '';
  if (!activeTeamId && teams.length) activeTeamId = teams[0].id;
  if (activeTeamId !== settings.activeTeamId) {
    await withDatabaseAccessContextTransition(async () => {
      await writeSettings({
        ...settings,
        activeTeamId,
        activeTeamName: teams.find((team) => team.id === activeTeamId)?.name || '',
        activeTeamUid: activeTeamId ? auth.uid : ''
      });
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
    await Promise.allSettled(pendingTeamInvites.map(syncInviteInboxDocument));
  }
  const joinedTeamIds = new Set(teams.map((team) => String(team.id || '')));
  const invites = lightweight
    ? []
    : (await queryPendingInvites(auth.email)).filter((invite) => !joinedTeamIds.has(String(invite.teamId || '')));

  return {
    teams,
    activeTeamId,
    activeTeam,
    members,
    teamInvites: pendingTeamInvites,
    invites,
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
    const settings = options.settings || (await readSettings());
    const auth = options.auth || settings.auth;
    return cachedTeamSnapshot(settings, auth, error.message || 'Cloud data is temporarily unavailable.');
  }
}

async function finishCloudAuth(auth, profilePatch = {}) {
  auth = await lookupAuthUser(auth);
  return withDatabaseAccessContextTransition(async () => {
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
      let profile = await readUserProfile(auth.uid);
      if (!profile || Object.keys(profilePatch).length) {
        profile = await writeUserProfile(auth, profilePatch);
      }
      const teams = await teamSnapshot({ auth, settings, profile, lightweight: true });
      await cacheTeamSnapshot(auth, teams);
      return { session: publicSession(auth), teams };
    } catch (error) {
      if (!isRecoverableCloudDataError(error)) throw error;
      const latestSettings = await readSettings();
      const fallbackTeams = cachedTeamSnapshot(latestSettings, auth, error.message);
      return { session: publicSession(auth), teams: fallbackTeams, cloudError: error.message };
    }
  });
}

function isDatabaseManagerPackagedSmokeMode(argv = process.argv) {
  return argv.includes(DATABASE_MANAGER_PACKAGED_SMOKE_ARGUMENT);
}

function databaseManagerPackagedSmokeFailure(code) {
  return {
    schemaVersion: DATABASE_MANAGER_PACKAGED_SMOKE_SCHEMA_VERSION,
    passed: false,
    checks: [],
    error: { code }
  };
}

function databaseManagerPackagedSmokeReleasePath(argv = process.argv) {
  const argument = argv.find((value) => String(value).startsWith(DATABASE_MANAGER_PACKAGED_SMOKE_RELEASE_ARGUMENT));
  const candidate = path.resolve(String(argument || '').slice(DATABASE_MANAGER_PACKAGED_SMOKE_RELEASE_ARGUMENT.length));
  const userDataPath = path.resolve(app.getPath('userData'));
  const relative = path.relative(userDataPath.toLowerCase(), candidate.toLowerCase());
  if (!argument || !relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
  return candidate;
}

function publishDatabaseManagerPackagedSmoke(report) {
  if (databaseManagerPackagedSmokePublished) return;
  databaseManagerPackagedSmokePublished = true;
  process.stdout.write(`DEPLOYERX_DATABASE_MANAGER_SMOKE_PROCESS_ID=${process.pid}\n`);
  process.stdout.write(`${JSON.stringify(report)}\n`);
  if (!report.passed) process.exitCode = 1;
  let released = false;
  let releasePoll = null;
  const release = () => {
    if (released) return;
    released = true;
    clearTimeout(releaseTimeout);
    if (releasePoll) clearInterval(releasePoll);
    setImmediate(() => app.quit());
  };
  const releaseTimeout = setTimeout(release, 40000);
  const releasePath = databaseManagerPackagedSmokeReleasePath();
  releasePoll = setInterval(async () => {
    if (!releasePath || released) return;
    try {
      const entry = await fs.lstat(releasePath);
      if (entry.isFile()) release();
    } catch (error) {
      if (error?.code !== 'ENOENT') release();
    }
  }, 100);
  releasePoll.unref();
}

async function runDatabaseManagerPackagedSmoke(window) {
  const preferences = window.webContents.getLastWebPreferences();
  const evidence = await window.webContents.executeJavaScript(`(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const navigation = document.getElementById('topDatabasesButton');
    const view = document.getElementById('databaseManagerView');
    const tabs = [...document.querySelectorAll('.database-manager-tabs [role="tab"]')].map((tab) => String(tab.textContent || '').trim());
    const bridge = window.deployerx;
    return {
      rendererLoaded: document.readyState === 'complete' && document.title === 'DeployerX',
      preloadBridge: Boolean(bridge && ['listDatabaseProfiles', 'testDatabaseProfile', 'executeDatabaseQuery', 'listDatabasePlugins'].every((name) => typeof bridge[name] === 'function')),
      routeLaunch: Boolean(navigation && typeof bridge?.listDatabaseProfiles === 'function'),
      tabs,
      addControl: String(document.getElementById('databaseProfileAddButton')?.textContent || '').trim(),
      nodeRequireUnavailable: typeof require === 'undefined'
        || (typeof require.resolve !== 'function' && typeof require.cache === 'undefined' && typeof require.main === 'undefined'),
      nodeBufferUnavailable: typeof Buffer === 'undefined',
      privilegedProcessUnavailable: typeof process === 'undefined' || (typeof process.cwd !== 'function' && typeof process.binding !== 'function'),
      rawIpcUnavailable: !Object.hasOwn(bridge || {}, 'ipcRenderer')
    };
  })()`);
  const checks = [
    { name: 'renderer-loaded', passed: evidence?.rendererLoaded === true },
    { name: 'window-policy', passed: preferences.contextIsolation === true && preferences.nodeIntegration === false && preferences.sandbox === true },
    { name: 'preload-bridge', passed: evidence?.preloadBridge === true },
    { name: 'database-route', passed: evidence?.routeLaunch === true },
    { name: 'database-tabs', passed: JSON.stringify(evidence?.tabs) === JSON.stringify(['Connections', 'Query', 'Notebooks', 'Tasks', 'Logs', 'Drivers']) },
    { name: 'database-add-control', passed: evidence?.addControl === 'Add database' },
    { name: 'renderer-node-require', passed: evidence?.nodeRequireUnavailable === true },
    { name: 'renderer-node-buffer', passed: evidence?.nodeBufferUnavailable === true },
    { name: 'renderer-process-isolation', passed: evidence?.privilegedProcessUnavailable === true },
    { name: 'renderer-ipc-isolation', passed: evidence?.rawIpcUnavailable === true }
  ].map((check) => Object.freeze({ name: check.name, status: check.passed ? 'passed' : 'failed' }));
  return Object.freeze({
    schemaVersion: DATABASE_MANAGER_PACKAGED_SMOKE_SCHEMA_VERSION,
    passed: checks.every((check) => check.status === 'passed'),
    checks: Object.freeze(checks)
  });
}

function createWindow(options = {}) {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 980,
    minHeight: 640,
    title: 'DeployerX',
    icon: APP_ICON,
    show: options.show !== false,
    autoHideMenuBar: true,
    backgroundColor: '#f6f7fb',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  vncSessionManager = new VncSessionManager({
    onEvent: (event) => {
      if (event.type === 'proxy-stopped') {
        if (!vncSessionManager?.session && vncKeyboard) {
          if (mainWindow && !mainWindow.isDestroyed()) vncKeyboard.setEnabled(false);
          vncKeyboard.stopCapture();
        }
      }
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('vnc:event', event);
      if (event.type === 'proxy-stopped') {
        return Promise.allSettled([releaseDesktopNetworkSession(event.sessionId), vncLocalFiles.closeSession(event.sessionId)]);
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
    onEvent: (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('rdp:event', event);
      if (event.type === 'proxy-stopped') {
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
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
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
    if (typeof options.onReady === 'function') {
      Promise.resolve(options.onReady(mainWindow)).catch(() => options.onFailure?.('DATABASE_MANAGER_PACKAGED_SMOKE_EXECUTION_FAILED'));
    }
  });
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || isAppQuitting) return;
    const failureCode = options.onFailure ? 'DATABASE_MANAGER_PACKAGED_SMOKE_LOAD_FAILED' : 'RENDERER_LOAD_FAILED';
    options.onFailure?.(failureCode);
    if (!options.onFailure) {
      handleApplicationStartupFailure(new Error(
        `The DeployerX window could not load (${errorCode}): ${errorDescription || validatedURL || 'unknown renderer error'}`
      ));
    }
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
  const plainFtpEndpoint = protocol === 'ftp' || (!useSsh && isPlainFtpPort(ftpPort));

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
    if (!project.name) return 'Server Name is required.';
    if (!connection.host) return `${protocol} server or IP is required.`;
    if (protocol === 'RDP' && !connection.username) return 'RDP username is required.';
    if (!connection.password) return `${protocol} password is required.`;
    return null;
  }
  const ssh = project.ssh || {};
  const ftp = project.ftp || {};
  const hasSsh = projectHasSshDetails(project);
  const hasFtp = projectHasFtpDetails(project);
  if (!project.name) return 'Server Name is required.';
  if (requireSsh && !hasSsh) return 'This feature requires an SSH connection for the server.';
  if (!hasSsh && !hasFtp) return 'Configure an SSH or FTP connection for the server.';
  if (!hasSsh) {
    if (!ftp.host) return 'FTP host is required for an FTP-only server.';
    if (!ftp.username) return 'FTP username is required for an FTP-only server.';
    const ftpAuthType = ftp.authType === 'key' ? 'key' : ftp.authType === 'password' ? 'password' : ftp.privateKey ? 'key' : ftp.password ? 'password' : '';
    if (!ftpAuthType) return 'FTP authentication is required for an FTP-only server.';
    if (isPlainFtpPort(ftp.port) && ftpAuthType !== 'password') return 'Plain FTP requires password authentication.';
    if (ftpAuthType === 'key' && !ftp.privateKey) return 'FTP private key is required.';
    if (ftpAuthType !== 'key' && !ftp.password) return 'FTP password is required.';
    return null;
  }
  if (!ssh.host) return 'Server host is required.';
  if (!ssh.username) return 'SSH username is required.';
  if (ssh.authType === 'key' && !ssh.privateKey) return 'SSH private key is required.';
  if (ssh.authType !== 'key' && !ssh.password) return 'SSH password is required.';
  if (requireSsh) return null;
  if (hasFtp && ftp.authType === 'key' && !ftp.privateKey) return 'FTP private key is required.';
  if (hasFtp && isPlainFtpPort(ftp.port) && ftp.authType !== 'password') return 'Plain FTP requires password authentication.';
  if (hasFtp && ftp.authType === 'password' && !ftp.password) return 'FTP password is required.';
  return null;
}

function extractTemplateVariables(commands = []) {
  const variables = new Set();
  for (const command of commands) {
    const matches = String(command).matchAll(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g);
    for (const match of matches) variables.add(match[1]);
  }
  return [...variables];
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
  const projects = Array.isArray(parsed) ? parsed : parsed.projects;
  if (!Array.isArray(projects)) throw new Error('Import file must contain servers.');
  return projects.map(normalizeProjectImport).filter((project) => project.name);
}

function normalizeTemplateImport(template) {
  const commands = Array.isArray(template?.commands)
    ? template.commands.map((command) => String(command)).filter((command) => command.trim())
    : typeof template?.commands === 'string'
      ? template.commands
          .split('\n')
          .map((command) => command.trim())
          .filter(Boolean)
    : [];
  const variables =
    Array.isArray(template?.variables) && template.variables.length
      ? template.variables.map((variable) => String(variable))
      : extractTemplateVariables(commands);

  return {
    ...template,
    id: template?.id ? String(template.id) : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name: String(template?.name || 'Imported template').trim() || 'Imported template',
    category: normalizeTemplateCategory(template?.category),
    commands,
    variables,
    updatedAt: new Date().toISOString()
  };
}

function readTemplateImportFile(raw) {
  const parsed = JSON.parse(raw);
  const templates = Array.isArray(parsed) ? parsed : parsed.templates;
  if (!Array.isArray(templates)) throw new Error('Import file must contain templates.');
  return templates.map(normalizeTemplateImport).filter((template) => template.commands.length).map(normalizeStoredTemplate);
}

function readAccountImportFile(raw) {
  const parsed = JSON.parse(raw);
  const projects = Array.isArray(parsed?.projects) ? parsed.projects.map(normalizeProjectImport) : [];
  const templates = Array.isArray(parsed?.templates) ? parsed.templates.map(normalizeTemplateImport) : [];

  if (!projects.length && !templates.length) {
    throw new Error('Import file must contain servers or templates.');
  }

  return {
    projects: projects.filter((project) => project.name),
    templates: templates.filter((template) => template.commands.length).map(normalizeStoredTemplate)
  };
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

async function mergeImportsByName(existingItems, importedItems, itemLabel, normalizeItem = (item) => item) {
  const items = [...existingItems];
  const duplicates = duplicateNames(items, importedItems);
  const replaceDuplicates = await shouldReplaceDuplicateNames(itemLabel, duplicates);
  const stats = { added: 0, replaced: 0, skipped: 0, duplicates: duplicates.length };

  for (const importedItem of importedItems) {
    const item = normalizeItem(importedItem);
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
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('terminal:event', { sessionId, type, payload });
  }
}

function emitMcpTerminal(project, type, payload, sessionId = '') {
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

function removeMcpConnectionEntry(projectId, entry) {
  clearTimeout(entry.idleTimer);
  entry.ready = false;
  const entries = mcpConnectionEntries(projectId);
  if (!entries) return;
  entries.delete(entry);
  if (!entries.size) mcpSshConnections.delete(String(projectId || ''));
}

function releaseMcpConnectionEntry(entry) {
  if (!entry || entry.busy < 1) return;
  entry.busy -= 1;
  if (!entry.busy && entry.ready) {
    entry.idleTimer = setTimeout(() => {
      entry.ready = false;
      entry.connection.end();
    }, 60000);
    entry.idleTimer.unref?.();
  }
}

function reusableSshConnection(projectId) {
  const id = String(projectId || '');
  const terminal = [...activeTerminals.entries()].find(([, entry]) => entry.projectId === id && entry.connection && entry.stream && !entry.mcpBusy);
  if (terminal) {
    terminal[1].mcpBusy = 1;
    return { connection: terminal[1].connection, reused: true, terminalSessionId: terminal[0], terminalEntry: terminal[1] };
  }
  const managed = [...(mcpConnectionEntries(id) || [])].find((entry) => entry.ready && entry.connection && entry.busy === 0);
  if (managed) {
    clearTimeout(managed.idleTimer);
    managed.busy = 1;
    return { connection: managed.connection, reused: true, terminalSessionId: '', entry: managed };
  }
  return null;
}

async function managedMcpSshConnection(project) {
  const projectId = String(project.id || '');
  const reusable = reusableSshConnection(projectId);
  if (reusable) return reusable;

  const connection = new Client();
  const entry = { connection, networkAccess: null, ready: false, promise: null, busy: 1 };
  const entries = mcpConnectionEntries(projectId, true);
  entries.add(entry);
  const promise = new Promise(async (resolve, reject) => {
    let opening = true;
    const fail = (error) => {
      removeMcpConnectionEntry(projectId, entry);
      entry.networkAccess?.release().catch(() => {});
      connection.end();
      if (opening) reject(error);
      else emitMcpTerminal(project, 'connection-error', String(error?.message || error));
    };
    connection.once('ready', () => {
      opening = false;
      entry.ready = true;
      resolve({ connection, reused: false, terminalSessionId: '', entry });
    });
    connection.on('error', fail);
    connection.on('close', () => {
      if (opening) reject(new Error('SSH connection closed before it was ready.'));
      removeMcpConnectionEntry(projectId, entry);
      entry.networkAccess?.release().catch(() => {});
    });
    try {
      entry.networkAccess = await connectClientWithProjectRoute(connection, project, toConnectionConfig(project), { protocol: 'ssh' });
    } catch (error) {
      fail(error);
    }
  });
  entry.promise = promise;
  return promise;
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
  const { connection, reused, terminalSessionId, entry, terminalEntry } = await managedMcpSshConnection(project);
  const sessionId = `mcp-${Date.now()}-${crypto.randomUUID()}`;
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
    if (terminalSessionId) emitTerminal(terminalSessionId, type, payload);
    else emitMcpTerminal(project, type, payload, sessionId);
  };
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
      if (terminalEntry) terminalEntry.mcpBusy = Math.max(0, Number(terminalEntry.mcpBusy || 0) - 1);
      if (error) {
        if (terminalSessionId) {
          mirror('error', `\r\n\x1b[31m[MCP Agent]\x1b[0m ${String(error?.message || error)}\r\n`);
        } else {
          mirror('failed', String(error?.message || error));
        }
        reject(error);
      } else {
        mirror('completed', { exitCode: result.exit_code, signal: result.signal });
        mirror('log', `\r\n\x1b[36m[MCP Agent]\x1b[0m command finished with exit code ${result.exit_code ?? 'unknown'}.\r\n`);
        resolve(result);
      }
    };
    const timer = setTimeout(() => {
      stream?.close?.();
      finish(new Error(`SSH command timed out after ${timeoutMs} ms.`));
    }, timeoutMs);

    connection.exec(command, (error, channel) => {
      if (error) return finish(error);
      if (settled) { channel.close(); return; }
      stream = channel;
      channel.on('data', (data) => {
        const text = data.toString();
        stdoutBytes = appendMcpCommandOutput(stdout, data, stdoutBytes);
        mirror('log', text);
        onOutput?.('stdout', text);
      });
      channel.stderr?.on('data', (data) => {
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
    });
  });
}

function quoteTerminalShellPath(remotePath) {
  return `'${String(remotePath || '').replace(/'/g, `'\\''`)}'`;
}

async function startTerminal(project, sessionId, size = {}) {
  const validationError = validateConnectionProject(project, { requireSsh: true });
  if (validationError) throw new Error(validationError);

  const connection = new Client();
  const connectionConfig = toConnectionConfig(project);
  const terminalState = { connection, stream: null, projectId: String(project.id || ''), networkAccess: null, sftpUnavailable: false };
  activeTerminals.set(sessionId, terminalState);

  try {
    terminalState.networkAccess = await connectClientWithProjectRoute(connection, project, connectionConfig, {
      protocol: 'ssh', isCurrent: () => activeTerminals.get(sessionId) === terminalState
    });
  } catch (error) {
    if (activeTerminals.get(sessionId) !== terminalState) return;
    activeTerminals.delete(sessionId);
    throw normalizeTerminalConnectionError(error, project, connectionConfig);
  }

  connection.on('ready', () => {
    emitTerminal(sessionId, 'log', 'SSH connected.\r\n');
    const cols = Math.max(Number(size.cols || 120), 80);
    const rows = Math.max(Number(size.rows || 34), 24);
    const width = cols * 9;
    const height = rows * 18;
    connection.shell(
      {
        term: 'xterm-256color',
        cols,
        rows,
        width,
        height
      },
      (error, stream) => {
        if (error) {
          emitTerminal(sessionId, 'failed', normalizeTerminalConnectionError(error, project, connectionConfig).message);
          activeTerminals.delete(sessionId);
          connection.end();
          return;
        }

        terminalState.stream = stream;
        const startupMarker = '\x1b]1337;DeployerXReady\x07';
        let startupOutput = '';
        let startupComplete = false;
        let startupTimer;
        const emitStartupOutput = (type, data) => {
          const text = data.toString();
          if (startupComplete) {
            emitTerminal(sessionId, type, text);
            return;
          }
          startupOutput += text;
          const markerIndex = startupOutput.indexOf(startupMarker);
          if (markerIndex < 0) return;
          startupComplete = true;
          clearTimeout(startupTimer);
          const visibleOutput = startupOutput.slice(markerIndex + startupMarker.length);
          startupOutput = '';
          if (visibleOutput) emitTerminal(sessionId, type, visibleOutput);
        };
        startupTimer = setTimeout(() => {
          if (startupComplete) return;
          startupComplete = true;
          emitTerminal(sessionId, 'log', startupOutput);
          startupOutput = '';
        }, 5000);
        startupTimer.unref?.();
        stream.on('data', (data) => emitStartupOutput('log', data));
        if (stream.stderr) {
          stream.stderr.on('data', (data) => emitStartupOutput('error', data));
        }
        stream.on('close', () => {
          clearTimeout(startupTimer);
          emitTerminal(sessionId, 'closed', 'Terminal closed.');
          serverMonitoringSessionManager.stopByConnection(connection);
          activeTerminals.delete(sessionId);
          connection.end();
        });

        const promptDirectoryTracking = "if [ -n \"$BASH_VERSION\" ]; then PS1='\\[\\e]1337;DeployerXPwd=$PWD\\a\\]'\"$PS1\"; fi";
        const completionCaseHandling = "if [ -n \"$BASH_VERSION\" ]; then bind 'set completion-ignore-case on'; fi";
        const startupDirectory = String(size.startupDirectory || '').trim();
        const changeDirectory = startupDirectory ? `cd -- ${quoteTerminalShellPath(startupDirectory)}; ` : '';
        stream.write(`stty sane cols ${cols} rows ${rows}; ${promptDirectoryTracking}; ${completionCaseHandling}; ${changeDirectory}printf '\\r\\033[1A\\033[2K\\r'; printf '\\033]1337;DeployerXReady\\a'; stty echo echonl\n`);
        emitTerminal(sessionId, 'connected', 'Terminal connected.');
      }
    );
  });

  connection.on('error', (error) => {
    emitTerminal(sessionId, 'failed', normalizeTerminalConnectionError(error, project, connectionConfig).message);
    serverMonitoringSessionManager.stopByConnection(connection);
    activeTerminals.delete(sessionId);
    terminalState.networkAccess?.release().catch(() => {});
  });

  connection.on('close', () => {
    if (activeTerminals.has(sessionId)) {
      emitTerminal(sessionId, 'closed', 'Terminal closed.');
      serverMonitoringSessionManager.stopByConnection(connection);
      activeTerminals.delete(sessionId);
    }
    terminalState.networkAccess?.release().catch(() => {});
  });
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

function sftpFastGet(sftp, remotePath, localPath) {
  return new Promise((resolve, reject) => {
    sftp.fastGet(remotePath, localPath, (error) => {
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

async function uploadLocalPath(sftp, localPath, remoteDirectory) {
  const stats = await fs.stat(localPath);
  const remotePath = joinRemotePath(remoteDirectory || '.', path.basename(localPath));

  if (stats.isDirectory()) {
    await sftpEnsureMkdir(sftp, remotePath);
    const entries = await fs.readdir(localPath, { withFileTypes: true });
    for (const entry of entries) {
      await uploadLocalPath(sftp, path.join(localPath, entry.name), remotePath);
    }
    return remotePath;
  }

  await sftpFastPut(sftp, localPath, remotePath);
  return remotePath;
}

async function downloadRemotePath(sftp, remotePath, entryType, localDirectory) {
  const localPath = path.join(normalizeLocalPath(localDirectory), remoteBaseName(remotePath) || 'download');

  if (entryType === 'directory') {
    await fs.mkdir(localPath, { recursive: true });
    const entries = await sftpReaddir(sftp, remotePath);
    for (const entry of entries) {
      const childPath = joinRemotePath(remotePath, entry.filename);
      const childType = entry.attrs?.isDirectory?.() ? 'directory' : 'file';
      await downloadRemotePath(sftp, childPath, childType, localPath);
    }
    return localPath;
  }

  await sftpFastGet(sftp, remotePath, localPath);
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
  const validationError = validateConnectionProject({ ...project, ssh: {} });
  if (validationError) throw new Error(validationError);
  const ftp = new FtpClient(20000);
  const config = toFtpConnectionConfig(project, 'ftp');
  activeFtpSessions.set(sessionId, { ftp, sftp: null, connection: null, networkAccess: null });
  try {
    await ftp.access(config);
    return { sessionId, path: '/' };
  } catch (error) {
    ftp.close();
    activeFtpSessions.delete(sessionId);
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
          resolve({ sessionId, path: '/' });
        });
      });

      connection.on('error', fail);
      connection.on('close', () => {
        reject(new Error('SFTP connection closed.'));
        if (activeFtpSessions.get(sessionId) === ftpState) activeFtpSessions.delete(sessionId);
        ftpState.networkAccess?.release().catch(() => {});
      });
    });
  })();
}

function connectFtp(project, sessionId, protocol = 'auto') {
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

async function uploadFtpFile(sessionId, localPath, remoteDirectory) {
  const session = ftpSessionOrThrow(sessionId);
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
  const remotePath = await uploadLocalPath(sftp, localPath, remoteDirectory || '.');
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
  if (!remotePath || remotePath === '.' || remotePath === '/') throw new Error('Choose a server item to download.');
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
    throw new Error('Choose a server file to open.');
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

async function downloadFtpEntryToDirectory(sessionId, entry, localDirectory) {
  if (!entry?.path) throw new Error('Choose a server item to download.');
  const session = ftpSessionOrThrow(sessionId);
  if (session.ftp) {
    const target = path.join(normalizeLocalPath(localDirectory), remoteBaseName(entry.path) || 'download');
    if (entry.type === 'directory') await session.ftp.downloadToDir(target, normalizeRemotePath(entry.path));
    else await session.ftp.downloadTo(target, normalizeRemotePath(entry.path));
    return { localPath: target };
  }
  const { sftp } = session;
  const localPath = await downloadRemotePath(sftp, normalizeRemotePath(entry.path), entry.type, localDirectory);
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
  if (!entry?.path) throw new Error('Choose a server item to open.');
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
  if (!entry?.path) throw new Error('Choose a server item to open.');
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
  cancelTerminalUpload(sessionId);
  const terminal = activeTerminals.get(sessionId);
  if (!terminal) return false;
  serverMonitoringSessionManager.stopByConnection(terminal.connection);
  if (terminal.stream) terminal.stream.close();
  terminal.connection.end();
  activeTerminals.delete(sessionId);
  terminal.networkAccess?.release().catch(() => {});
  emitTerminal(sessionId, 'closed', 'Terminal stopped.');
  return true;
}

function emergencyStop() {
  desktopStartGeneration++;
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
  // Remove the dedicated startup entry installed by earlier versions.
  if (process.platform === 'win32') {
    const args = app.isPackaged ? ['--uptime-worker'] : [app.getAppPath(), '--uptime-worker'];
    app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args, name: 'DeployerX Uptime Worker' });
  } else if (process.platform === 'linux') {
    await fs.rm(path.join(os.homedir(), '.config', 'autostart', 'deployerx-uptime-worker.desktop'), { force: true }).catch(() => {});
  }
  await cleanupDeployerXProcesses({ allowElevation: true }).catch(() => {});
  await ensureStore();

  if (isDatabaseManagerPackagedSmokeMode()) {
    try {
      await initializeControlDatabase();
      createWindow({
        show: false,
        onReady: async (window) => publishDatabaseManagerPackagedSmoke(await runDatabaseManagerPackagedSmoke(window)),
        onFailure: (code) => publishDatabaseManagerPackagedSmoke(databaseManagerPackagedSmokeFailure(code))
      });
    } catch {
      publishDatabaseManagerPackagedSmoke(databaseManagerPackagedSmokeFailure('DATABASE_MANAGER_PACKAGED_SMOKE_START_FAILED'));
    }
    return;
  }

  await initializeControlDatabase();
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
  if (updateInstallRequested || startupFailureHandled || updateState.status === 'downloaded') {
    cleanupDeployerXProcesses({ includeCurrentExecutable: true }).catch(() => {});
  }
  emergencyStop();
  rdpSessionManager?.closeAll().catch(() => {});
  vncSessionManager?.closeAll().catch(() => {});
  releaseAllVncNetworkSessions().catch(() => {});
  releaseAllWindowsVpnProfiles().catch(() => {});
  databaseQueryService?.closeAll();
  databaseResultExportService?.closeAll();
  databaseDefinitionExecutor?.closeAll();
  databaseTransferService?.closeAll();
  databaseSchemaService?.closeAll();
  databaseAccessCompanionService?.dispose().catch(() => {});
  disposeDatabaseAccessFallbackWindows();
  databaseConnectionService?.closeAll().catch(() => {});
  databaseDriverRuntimeRegistry?.stopAll().catch(() => {});
  for (const entries of mcpSshConnections.values()) {
    for (const entry of entries) {
      clearTimeout(entry.idleTimer);
      entry.connection?.end();
    }
  }
  mcpSshConnections.clear();
  if (tray && !tray.isDestroyed()) tray.destroy();
  tray = null;
  if (mcpServer) mcpServer.stop().catch(() => {});
  if (mcpRestartTimer) clearTimeout(mcpRestartTimer);
  mcpRestartTimer = null;
  if (mcpHealthTimer) clearInterval(mcpHealthTimer);
  mcpHealthTimer = null;
  if (databaseControlStore) databaseControlStore.close().catch(() => {});
  if (autoUpdateTimer) clearInterval(autoUpdateTimer);
  if (databaseCloudSyncTimer) clearInterval(databaseCloudSyncTimer);
  if (workspaceControlSyncTimer) clearInterval(workspaceControlSyncTimer);
});

ipcMain.handle('app:metadata', async () => ({
  name: app.getName(),
  version: app.getVersion(),
  updates: publicUpdateState()
}));

ipcMain.handle('database-manager:credentials:list', wrapDatabaseManagerIpc(async () => {
  const { workspaceId } = await databaseManagerContext();
  return getCredentialStore().list(workspaceId);
}));

ipcMain.handle('database-manager:profiles:list', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const accessEntry = databaseAccessFallbackEntryForSender(_event);
  if (accessEntry) {
    requireDatabaseAccessFallbackProfile(_event, context, accessEntry.profileId);
    const profile = await getDatabaseProfileService().get(context.workspaceId, accessEntry.profileId);
    return profile ? [await databaseProfileForRenderer(context.workspaceId, profile)] : [];
  }
  return listDatabaseProfilesForRenderer(context, { limit: Math.min(1000, Math.max(1, Number(payload.limit) || 500)) });
}));

ipcMain.handle('database-manager:plugins:list', wrapDatabaseManagerIpc(async () => listDatabasePluginsWithHealth()));
ipcMain.handle('database-manager:plugins:refresh', wrapDatabaseManagerIpc(async () => refreshDatabasePluginCatalog()));
ipcMain.handle('database-manager:plugins:requirements:refresh', wrapDatabaseManagerIpc(async () => recheckDatabasePluginRuntimeRequirements()));

ipcMain.handle('database-manager:plugins:install', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const installed = await getDatabasePluginRegistry().install(payload.pluginId, payload.version);
  if (!installed.enabled) return installed;
  try { await registerDatabasePluginRuntime(installed.pluginId); }
  catch (error) { await getDatabasePluginRegistry().setEnabled(installed.pluginId, false).catch(() => {}); throw error; }
  sendDatabaseManagerEvent('device', 'plugin-state', { pluginId: installed.pluginId, state: 'installed' });
  await checkDatabasePluginHealth(installed.pluginId);
  return installed;
}));
ipcMain.handle('database-manager:plugins:enable', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const enabled = await getDatabasePluginRegistry().setEnabled(payload.pluginId, true);
  try { await registerDatabasePluginRuntime(enabled.pluginId); }
  catch (error) { await getDatabasePluginRegistry().setEnabled(enabled.pluginId, false).catch(() => {}); throw error; }
  sendDatabaseManagerEvent('device', 'plugin-state', { pluginId: enabled.pluginId, state: 'enabled' });
  await checkDatabasePluginHealth(enabled.pluginId);
  return enabled;
}));
ipcMain.handle('database-manager:plugins:disable', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const closedSessions = await getDatabaseConnectionService().closeDriver(payload.pluginId);
  for (const session of closedSessions) {
    sendDatabaseManagerEvent(session.workspaceId, 'connection-status', { profileId: session.profileId, state: 'closed', operation: 'driver-disable' });
  }
  await databaseDriverRuntimeRegistry.unregister(payload.pluginId);
  const disabled = await getDatabasePluginRegistry().setEnabled(payload.pluginId, false);
  await getDatabasePluginHealthStore().setDisabled(payload.pluginId);
  sendDatabaseManagerEvent('device', 'plugin-state', { pluginId: disabled.pluginId, state: 'disabled' });
  return disabled;
}));
ipcMain.handle('database-manager:plugins:remove', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const closedSessions = await getDatabaseConnectionService().closeDriver(payload.pluginId);
  for (const session of closedSessions) {
    sendDatabaseManagerEvent(session.workspaceId, 'connection-status', { profileId: session.profileId, state: 'closed', operation: 'driver-remove' });
  }
  await databaseDriverRuntimeRegistry.unregister(payload.pluginId);
  const removed = await getDatabasePluginRegistry().remove(payload.pluginId);
  await getDatabasePluginHealthStore().remove(payload.pluginId);
  sendDatabaseManagerEvent('device', 'plugin-state', { pluginId: payload.pluginId, state: 'removed' });
  return removed;
}));
ipcMain.handle('database-manager:plugins:health', wrapDatabaseManagerIpc(async (_event, payload = {}) => checkDatabasePluginHealth(payload.pluginId)));

ipcMain.handle('database-manager:profiles:get', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const profile = await getDatabaseProfileService().get(context.workspaceId, payload.id);
  return databaseProfileForRenderer(context.workspaceId, profile);
}));

ipcMain.handle('database-manager:profiles:create', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const created = await getDatabaseProfileService().create(context.workspaceId, context.actorId, payload);
  return syncDatabaseProfileMetadata(context, created, payload.cloudRevision ?? 0);
}));

ipcMain.handle('database-manager:profiles:update', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  closeDatabaseAccessFallbackWindow(context, payload.id);
  await databaseAccessCompanionService?.close({ ...context, profileId: payload.id }).catch(() => {});
  const updated = await getDatabaseProfileService().update(context.workspaceId, context.actorId, payload.id, payload.profile || {}, payload.revision);
  await getDatabaseConnectionService().closeProfile(context.workspaceId, payload.id);
  return syncDatabaseProfileMetadata(context, updated, payload.cloudRevision ?? null);
}));

ipcMain.handle('database-manager:profiles:delete', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  closeDatabaseAccessFallbackWindow(context, payload.id);
  await databaseAccessCompanionService?.close({ ...context, profileId: payload.id }).catch(() => {});
  const existing = await getDatabaseProfileService().get(context.workspaceId, payload.id);
  if (!existing) {
    const sync = await removeDatabaseProfileMetadata(context, payload.id, payload.cloudRevision ?? payload.revision ?? null);
    return { id: payload.id, cloudOnly: true, deleted: true, ...sync };
  }
  const deleted = await getDatabaseProfileService().delete(context.workspaceId, context.actorId, payload.id, payload.revision);
  await getDatabaseConnectionService().closeProfile(context.workspaceId, payload.id);
  await getDatabaseLocalResourceStore().remove({ workspaceId: context.workspaceId, profileId: payload.id }).catch(() => {});
  const sync = await removeDatabaseProfileMetadata(context, payload.id, payload.cloudRevision ?? null);
  return { ...deleted, ...sync };
}));

ipcMain.handle('database-manager:profiles:resolve-cloud-conflict', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return resolveDatabaseProfileCloudConflict(context, payload.id, payload.strategy);
}));

ipcMain.handle('database-manager:connections:test', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.id, state: 'testing', operation: 'test' });
  try {
    const result = await getDatabaseConnectionService().test(context.workspaceId, context.actorId, payload.id);
    sendDatabaseManagerEvent(context.workspaceId, 'connection-status', {
      profileId: payload.id,
      state: result.status === 'success' ? 'tested' : 'failed',
      operation: 'test',
      code: result.error?.code
    });
    return result;
  } catch (error) {
    sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.id, state: 'failed', operation: 'test', code: error?.code });
    throw error;
  }
}));

ipcMain.handle('database-manager:connections:open', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.id, state: 'opening', operation: 'open' });
  try {
    closeDatabaseAccessFallbackWindow(context, payload.id);
    await databaseAccessCompanionService?.close({ ...context, profileId: payload.id }).catch(() => {});
    const result = await getDatabaseConnectionService().open(context.workspaceId, context.actorId, payload.id);
    sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.id, state: result.state === 'ready' ? 'ready' : 'failed', operation: 'open', code: result.error?.code });
    return result;
  } catch (error) {
    sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.id, state: 'failed', operation: 'open', code: error?.code });
    throw error;
  }
}));

ipcMain.handle('database-manager:connections:close', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.id, state: 'closing', operation: 'close' });
  closeDatabaseAccessFallbackWindow(context, payload.id);
  await databaseAccessCompanionService?.close({ ...context, profileId: payload.id }).catch(() => {});
  const result = await getDatabaseConnectionService().close(context.workspaceId, context.actorId, payload.id);
  sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.id, state: 'closed', operation: 'close' });
  return result;
}));

ipcMain.handle('database-manager:connections:status', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const result = await getDatabaseConnectionService().status(context.workspaceId, context.actorId, payload.id);
  sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.id, state: result.state, operation: 'status', code: result.code });
  return result;
}));

ipcMain.handle('database-manager:connections:list-status', wrapDatabaseManagerIpc(async (_event) => {
  const context = await databaseManagerContext();
  const accessEntry = databaseAccessFallbackEntryForSender(_event);
  if (accessEntry) {
    requireDatabaseAccessFallbackProfile(_event, context, accessEntry.profileId);
    return [await getDatabaseConnectionService().status(context.workspaceId, context.actorId, accessEntry.profileId)];
  }
  return getDatabaseConnectionService().listStatus(context.workspaceId, context.actorId);
}));

ipcMain.handle('database-manager:access:open', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  if (databaseAccessContextTransitions > 0) throw databaseAccessContextChangedError();
  const contextGeneration = databaseAccessContextGeneration;
  const context = await databaseManagerContext();
  const profile = await requireReadyDatabaseAccessProfile(context, payload.profileId);
  if (databaseAccessContextTransitions > 0 || contextGeneration !== databaseAccessContextGeneration) {
    throw databaseAccessContextChangedError();
  }
  const companion = getDatabaseAccessCompanionService();
  if (companion.isAvailable()) {
    return companion.open({ ...context, profileId: profile.id });
  }
  sendDatabaseManagerEvent(context.workspaceId, 'access-manager-state', {
    profileId: profile.id,
    state: 'launching',
    reason: 'embedded-fallback'
  });
  try {
    return await openDatabaseAccessFallbackWindow(context, profile);
  } catch (error) {
    sendDatabaseManagerEvent(context.workspaceId, 'access-manager-state', {
      profileId: profile.id,
      state: 'failed',
      reason: error?.code || 'fallback-open-failed'
    });
    throw error;
  }
}));

ipcMain.handle('database-manager:queries:execute', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const accessEntry = requireDatabaseAccessFallbackProfile(_event, context, payload.profileId);
  if (accessEntry) accessEntry.requestIds.add(String(payload.requestId || ''));
  sendDatabaseManagerEvent(context.workspaceId, 'query-progress', { requestId: payload.requestId, profileId: payload.profileId, state: 'running' });
  try {
    const execution = await getDatabaseQueryService().execute(context.workspaceId, context.actorId, payload);
    const results = [execution.result, ...(execution.result.additionalResults || [])];
    const rowCount = results.reduce((total, result) => total + result.rows.length, 0);
    const completed = { requestId: execution.requestId, profileId: execution.profileId, state: 'succeeded', statementCount: execution.statementCount, rowCount };
    sendDatabaseManagerEvent(context.workspaceId, 'query-progress', completed);
    if (execution.statementCount > 1) sendDatabaseManagerEvent(context.workspaceId, 'batch-completion', completed);
    if (execution.classification !== 'read') {
      sendDatabaseManagerEvent(context.workspaceId, 'schema-change', {
        requestId: execution.requestId,
        profileId: execution.profileId,
        state: 'changed',
        operation: 'query'
      });
    }
    return execution;
  } catch (error) {
    const state = error?.code === 'DATABASE_MANAGER_DRIVER_REQUEST_CANCELLED' ? 'cancelled' : 'failed';
    const failed = { requestId: payload.requestId, profileId: payload.profileId, state, code: error?.code };
    sendDatabaseManagerEvent(context.workspaceId, 'query-progress', failed);
    if (error?.code === 'DATABASE_MANAGER_CONNECTION_SESSION_CLOSED') {
      await getDatabaseConnectionService().close(context.workspaceId, context.actorId, payload.profileId);
      sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.profileId, state: 'closed', operation: 'expire' });
    }
    if (payload.batch === true) sendDatabaseManagerEvent(context.workspaceId, 'batch-completion', failed);
    throw error;
  } finally {
    if (accessEntry) accessEntry.requestIds.delete(String(payload.requestId || ''));
  }
}));

ipcMain.handle('database-manager:queries:cancel', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  requireDatabaseAccessFallbackRequest(_event, context, payload.requestId);
  return getDatabaseQueryService().cancel(context.workspaceId, context.actorId, payload.requestId);
}));

ipcMain.handle('database-manager:explain:execute', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const accessEntry = requireDatabaseAccessFallbackProfile(_event, context, payload.profileId);
  if (accessEntry) accessEntry.requestIds.add(String(payload.requestId || ''));
  try {
    return await getDatabaseExplainService().execute(context.workspaceId, context.actorId, payload);
  } finally {
    if (accessEntry) accessEntry.requestIds.delete(String(payload.requestId || ''));
  }
}));

ipcMain.handle('database-manager:explain:cancel', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  requireDatabaseAccessFallbackRequest(_event, context, payload.requestId);
  return getDatabaseExplainService().cancel(context.workspaceId, context.actorId, payload.requestId);
}));

ipcMain.handle('database-manager:transfer:execute', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseTransferService().execute(context.workspaceId, context.actorId, payload);
}));

ipcMain.handle('database-manager:rows:mutate', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  requireDatabaseAccessFallbackProfile(_event, context, payload.profileId);
  return getDatabaseRowCrudService().execute(context.workspaceId, context.actorId, payload);
}));

ipcMain.handle('database-manager:schema:load', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const accessEntry = requireDatabaseAccessFallbackProfile(_event, context, payload.profileId);
  if (accessEntry) accessEntry.requestIds.add(String(payload.requestId || ''));
  sendDatabaseManagerEvent(context.workspaceId, 'schema-change', { requestId: payload.requestId, profileId: payload.profileId, state: 'loading', operation: 'load' });
  try {
    const schema = await getDatabaseSchemaService().load(context.workspaceId, context.actorId, payload);
    sendDatabaseManagerEvent(context.workspaceId, 'schema-change', { requestId: payload.requestId, profileId: payload.profileId, state: 'loaded', operation: 'load' });
    return schema;
  } catch (error) {
    sendDatabaseManagerEvent(context.workspaceId, 'schema-change', {
      requestId: payload.requestId,
      profileId: payload.profileId,
      state: error?.code === 'DATABASE_MANAGER_DRIVER_REQUEST_CANCELLED' ? 'cancelled' : 'failed',
      operation: 'load',
      code: error?.code
    });
    if (error?.code === 'DATABASE_MANAGER_CONNECTION_SESSION_CLOSED') {
      await getDatabaseConnectionService().close(context.workspaceId, context.actorId, payload.profileId);
      sendDatabaseManagerEvent(context.workspaceId, 'connection-status', { profileId: payload.profileId, state: 'closed', operation: 'expire' });
    }
    throw error;
  } finally {
    if (accessEntry) accessEntry.requestIds.delete(String(payload.requestId || ''));
  }
}));

ipcMain.handle('database-manager:schema:cancel', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  requireDatabaseAccessFallbackRequest(_event, context, payload.requestId);
  return getDatabaseSchemaService().cancel(context.workspaceId, context.actorId, payload.requestId);
}));

ipcMain.handle('database-manager:schema:capabilities', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseSchemaAdministrationService().capabilities(context.workspaceId, payload.profileId);
}));

ipcMain.handle('database-manager:schema:execute', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  try {
    const result = await getDatabaseSchemaAdministrationService().execute(context.workspaceId, context.actorId, payload);
    sendDatabaseManagerEvent(context.workspaceId, 'schema-change', {
      requestId: payload.requestId,
      profileId: payload.profileId,
      taskId: result.task?.id,
      state: 'changed',
      operation: result.action?.action || payload.action
    });
    return result;
  } catch (error) {
    sendDatabaseManagerEvent(context.workspaceId, 'schema-change', {
      requestId: payload.requestId,
      profileId: payload.profileId,
      state: error?.code === 'DATABASE_MANAGER_DRIVER_REQUEST_CANCELLED' ? 'cancelled' : 'failed',
      operation: payload.action,
      code: error?.code
    });
    throw error;
  }
}));

ipcMain.handle('database-manager:principals:capabilities', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabasePrincipalAdministrationService().capabilities(context.workspaceId, payload.profileId);
}));

ipcMain.handle('database-manager:principals:list', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabasePrincipalAdministrationService().list(context.workspaceId, context.actorId, payload.profileId);
}));

ipcMain.handle('database-manager:principals:inspect', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabasePrincipalAdministrationService().inspect(context.workspaceId, context.actorId, payload);
}));

ipcMain.handle('database-manager:principals:execute', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const safeOperation = /^[a-z0-9-]{1,60}$/.test(String(payload.action || '')) ? String(payload.action) : 'principal-action';
  const safeRequestId = /^[A-Za-z0-9_.:-]{1,200}$/.test(String(payload.requestId || '')) ? String(payload.requestId) : null;
  const safeProfileId = /^[A-Za-z0-9_.:-]{1,200}$/.test(String(payload.profileId || '')) ? String(payload.profileId) : 'unknown-profile';
  try {
    const result = await getDatabasePrincipalAdministrationService().execute(context.workspaceId, context.actorId, payload);
    sendDatabaseManagerEvent(context.workspaceId, 'schema-change', {
      requestId: safeRequestId,
      profileId: safeProfileId,
      taskId: result.task?.id,
      state: 'changed',
      operation: result.action?.action || payload.action
    });
    return result;
  } catch (error) {
    sendDatabaseManagerEvent(context.workspaceId, 'schema-change', {
      requestId: safeRequestId,
      profileId: safeProfileId,
      state: error?.code === 'DATABASE_MANAGER_DRIVER_REQUEST_CANCELLED' ? 'cancelled' : 'failed',
      operation: safeOperation,
      code: error?.code
    });
    throw error;
  }
}));

ipcMain.handle('database-manager:saved-queries:list', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().listSavedQueries(context.workspaceId, payload);
}));

ipcMain.handle('database-manager:saved-queries:create', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().createSavedQuery(context.workspaceId, context.actorId, payload);
}));

ipcMain.handle('database-manager:saved-queries:update', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().updateSavedQuery(context.workspaceId, context.actorId, payload.id, payload.savedQuery || {}, payload.revision);
}));

ipcMain.handle('database-manager:saved-queries:delete', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().deleteSavedQuery(context.workspaceId, context.actorId, payload.id, payload.revision);
}));

ipcMain.handle('database-manager:history:list', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().listHistory(context.workspaceId, payload);
}));

ipcMain.handle('database-manager:history:clear', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().clearHistory(context.workspaceId, payload);
}));

ipcMain.handle('database-manager:notebooks:list', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().listNotebooks(context.workspaceId, payload);
}));

ipcMain.handle('database-manager:notebooks:get', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().getNotebook(context.workspaceId, payload.id);
}));

ipcMain.handle('database-manager:notebooks:create', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().createNotebook(context.workspaceId, context.actorId, payload);
}));

ipcMain.handle('database-manager:notebooks:update', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().updateNotebook(context.workspaceId, context.actorId, payload.id, payload.notebook || {}, payload.revision);
}));

ipcMain.handle('database-manager:notebooks:delete', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseQueryWorkspaceStore().deleteNotebook(context.workspaceId, context.actorId, payload.id, payload.revision);
}));

ipcMain.handle('database-manager:tasks:list', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseTaskService().list(context.workspaceId, payload);
}));

ipcMain.handle('database-manager:tasks:get', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseTaskService().get(context.workspaceId, payload.id);
}));

ipcMain.handle('database-manager:tasks:cancel', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseTaskService().cancel(context.workspaceId, context.actorId, payload.id);
}));

ipcMain.handle('database-manager:logs:list', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  return getDatabaseOperationalLogService().list(context.workspaceId, payload);
}));

ipcMain.handle('database-manager:results:serialize', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  return getDatabaseResultExportService().serialize(payload);
}));

ipcMain.handle('database-manager:results:export', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  return getDatabaseResultExportService().export(payload);
}));

ipcMain.handle('database-manager:results:export-query', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const accessEntry = requireDatabaseAccessFallbackProfile(_event, context, payload.profileId);
  if (accessEntry) accessEntry.requestIds.add(String(payload.requestId || ''));
  try {
    return await getDatabaseResultExportService().exportQuery(context.workspaceId, context.actorId, payload);
  } finally {
    if (accessEntry) accessEntry.requestIds.delete(String(payload.requestId || ''));
  }
}));

ipcMain.handle('database-manager:results:cancel-export', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  requireDatabaseAccessFallbackRequest(_event, context, payload.requestId);
  return getDatabaseResultExportService().cancel(context.workspaceId, context.actorId, payload.requestId);
}));

ipcMain.handle('database-manager:local-resources:bind', wrapDatabaseManagerIpc(async (_event, payload = {}) => {
  const context = await databaseManagerContext();
  const profile = await getDatabaseProfileService().get(context.workspaceId, payload.id);
  if (!profile) throw Object.assign(new Error('Database profile was not found.'), { code: 'DATABASE_MANAGER_PROFILE_NOT_FOUND' });
  const kind = profile.endpoint?.kind;
  if (!['file', 'folder'].includes(kind)) throw Object.assign(new Error('This database profile does not use a local resource.'), { code: 'DATABASE_MANAGER_LOCAL_RESOURCE_UNSUPPORTED' });
  const selection = await dialog.showOpenDialog({
    title: kind === 'file' ? 'Choose database file' : 'Choose database folder',
    properties: [kind === 'file' ? 'openFile' : 'openDirectory'],
    filters: profile.driverId === 'sqlite' ? [
      { name: 'SQLite databases', extensions: ['sqlite', 'sqlite3', 'db', 'db3'] },
      { name: 'All files', extensions: ['*'] }
    ] : undefined
  });
  if (selection.canceled || !selection.filePaths[0]) return { profileId: profile.id, kind, displayName: null, bound: false, cancelled: true };
  return getDatabaseLocalResourceStore().bind({ workspaceId: context.workspaceId, profileId: profile.id, kind, path: selection.filePaths[0] });
}));

async function startDesktopSession(event, protocol, payload = {}) {
  const manager = protocol === 'vnc' ? vncSessionManager : rdpSessionManager;
  if (!manager || event.sender !== mainWindow?.webContents) throw new Error('Remote desktop is not ready.');
  const generation = ++desktopStartGeneration;
  const projectId = String(payload.projectId || '');
  const member = await ensureActiveWorkspacePermission('server.terminal.open');
  ensureWorkspaceServerAllowed(member, projectId);
  const store = projectId ? await readCurrentStore() : null;
  const project = store?.projects?.find(item => String(item.id || '') === projectId);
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

ipcMain.handle('vnc:fullscreen', async (_event, payload) => {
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
});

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

ipcMain.handle('app:update-open-releases', async () => {
  const targetUrl = updateState.releasePageUrl || githubReleaseSource?.releasesUrl || '';
  if (!targetUrl) return false;
  await shell.openExternal(targetUrl);
  return true;
});

const ABOUT_EXTERNAL_URLS = new Set([
  'https://everythingx.in/',
  'mailto:info@everythingx.in',
  'https://wa.me/917897892129',
  'https://dev.mysql.com/downloads/installer/',
  'https://www.postgresql.org/download/windows/',
  'https://mariadb.com/downloads/community/community-server/',
  'https://learn.microsoft.com/en-us/sql/tools/sqlcmd/sqlcmd-download-install',
  'https://www.oracle.com/database/technologies/instant-client/downloads.html',
  'https://www.mongodb.com/try/download/database-tools',
  'https://redis.io/docs/latest/operate/oss_and_stack/install/',
  'https://clickhouse.com/docs/en/install',
  'https://docs.influxdata.com/influxdb/v2/tools/influx-cli/',
  'https://www.cockroachlabs.com/docs/stable/install-cockroachdb-windows',
  'https://neo4j.com/download-center/',
  'https://www.sqlite.org/download.html',
  'https://cassandra.apache.org/_/download.html'
]);

ipcMain.handle('app:open-external-url', async (_event, targetUrl) => {
  const safeUrl = String(targetUrl || '');
  if (!ABOUT_EXTERNAL_URLS.has(safeUrl)) throw new Error('This external destination is not allowed.');
  await shell.openExternal(safeUrl);
  return true;
});

ipcMain.handle('app:update-install', async () => {
  if (updateState.status !== 'downloaded') {
    throw new Error('There is no downloaded update ready to install yet.');
  }
  setImmediate(() => {
    prepareForUpdateInstall()
      .then(() => autoUpdater.quitAndInstall(false, true))
      .catch(handleApplicationStartupFailure);
  });
  return true;
});

ipcMain.handle('setup:get', async () => {
  const settings = await readSettings();
  return {
    setupComplete: settings.setupComplete,
    mode: settings.mode,
    activeTeamId: settings.activeTeamId,
    firebase: await firebaseConfigStatus(),
    session: publicSession(settings.auth),
    unlocked: Boolean(settings.activeTeamId)
  };
});

ipcMain.handle('setup:setMode', async (_event, mode) => {
  if (!['offline', 'cloud'].includes(mode)) throw new Error('Choose Cloud or Offline mode.');
  return withDatabaseAccessContextTransition(async () => {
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
});

ipcMain.handle('setup:select-firebase-config', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Firebase Web Config',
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
  const auth = await requireAuthSession();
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
  return withDatabaseAccessContextTransition(async () => {
    const settings = await readSettings();
    cloudUnlock = { teamId: '', key: null };
    await writeSettings({ ...settings, auth: null });
    return true;
  });
});

ipcMain.handle('mcp-integration:get', async () => {
  const settings = await readSettings();
  return publicMcpIntegration(settings.mcpIntegration);
});
ipcMain.handle('mcp-integration:start', async (_event, payload = {}) => startMcpIntegration(payload));
ipcMain.handle('mcp-integration:rotate-token', async () => rotateMcpToken());
ipcMain.handle('mcp-integration:test', async () => testMcpIntegration());
ipcMain.handle('mcp-integration:clients', async () => listMcpClientsForRenderer());
ipcMain.handle('mcp-integration:connect-client', async (_event, clientId) => connectMcpClientIntegration(clientId));
ipcMain.handle('mcp-integration:disconnect-client', async (_event, clientId) => disconnectMcpClientIntegration(clientId));
ipcMain.handle('mcp-integration:connect-all', async () => connectAllMcpClientsIntegration());
ipcMain.handle('mcp-integration:disconnect', async () => disconnectMcpIntegration());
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

ipcMain.handle('teams:create', async (_event, payload = {}) => {
  const auth = await requireAuthSession();
  const name = String(payload.name || '').trim();
  if (!name) throw new Error('Team name is required.');

  const teamId = createId('team');
  const team = {
    id: teamId,
    name,
    ownerUid: auth.uid,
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

  return withDatabaseAccessContextTransition(async () => {
    const settings = await readSettings();
    cloudUnlock = { teamId, key: deriveWorkspaceKey(team) };
    await writeSettings({ ...settings, activeTeamId: teamId, activeTeamName: name, activeTeamUid: auth.uid });
    await syncWorkspaceControlFromCloud(teamId, { force: true }).catch(async (error) => logWorkspaceControlSyncFailure(error, teamId));
    return teamSnapshot();
  });
});

ipcMain.handle('teams:switch', async (_event, teamId) => {
  const auth = await requireAuthSession();
  const [team, member] = await Promise.all([
    getDoc(['teams', teamId]),
    getDoc(['teams', teamId, 'members', auth.uid])
  ]);
  if (!team || !member) throw new Error('You do not have access to this team.');
  return withDatabaseAccessContextTransition(async () => {
    const settings = await readSettings();
    cloudUnlock = { teamId, key: deriveWorkspaceKey(team) };
    const nextSettings = await writeSettings({
      ...settings,
      activeTeamId: teamId,
      activeTeamName: team.name || 'Workspace',
      activeTeamUid: auth.uid
    });
    queueWorkspaceSwitchMaintenance(String(teamId));
    return switchedTeamSnapshot(nextSettings, auth, team, member);
  });
});

ipcMain.handle('teams:invite', async (_event, payload = {}) => {
  const settings = await readSettings();
  const teamId = String(payload.teamId || settings.activeTeamId || '');
  const email = emailKey(payload.email);
  if (!teamId) throw new Error('Select a team first.');
  if (!email) throw new Error('Invite email is required.');
  await ensureTeamPermission(teamId, 'members.invite');
  const access = workspaceAccessForStorage(payload.role, payload.permissions, payload.blockedCommands, payload.visibleModules, payload.serverIds);
  await ensureCanAssignWorkspaceAccess(teamId, access.role, access.permissions, access.visibleModules, access.serverIds, access.blockedCommands);
  const team = await getDoc(['teams', teamId]);
  const inviteId = createId('invite');
  const invite = {
    id: inviteId,
    teamId,
    teamName: team?.name || 'Team',
    email,
    emailLower: email,
    ...access,
    status: 'pending',
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  await patchDoc(['teams', teamId, 'invites', inviteId], invite);
  await syncInviteInboxDocument(invite).catch(() => {});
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
  await deleteDoc(['teams', teamId, 'invites', inviteId]);
  await deleteInviteInboxDocument(invite).catch(() => {});
  await recordWorkspaceAudit(teamId, 'member.invite_revoked', { email: invite.emailLower || invite.email || '' }).catch(() => {});
  return teamSnapshot();
});

ipcMain.handle('teams:acceptInvite', async (_event, payload = {}) => {
  const auth = await requireAuthSession();
  const teamId = String(payload.teamId || '');
  const inviteId = String(payload.inviteId || payload.id || '');
  if (!teamId || !inviteId) throw new Error('Invite is missing.');
  const invite = await getDoc(['teams', teamId, 'invites', inviteId]);
  if (!invite || invite.status !== 'pending') throw new Error('Invite is no longer available.');
  if (emailKey(invite.emailLower || invite.email) !== emailKey(auth.email)) throw new Error('This invite belongs to another email.');

  const acceptedAt = nowIso();
  const access = workspaceAccessForStorage(invite.role, invite.permissions, invite.blockedCommands, invite.visibleModules, invite.serverIds);
  const member = {
    uid: auth.uid,
    email: auth.email,
    emailLower: emailKey(auth.email),
    displayName: auth.displayName || '',
    ...access,
    acceptedInviteId: inviteId,
    createdAt: acceptedAt,
    updatedAt: acceptedAt
  };
  await patchDoc(['teams', teamId, 'members', auth.uid], member);
  const team = await getDoc(['teams', teamId]).catch(() => null);
  await updateUserTeamRef(auth.uid, { teamId, name: team?.name || invite.teamName || 'Team', role: member.role });
  return withDatabaseAccessContextTransition(async () => {
    const previousSettings = await readSettings();
    await writeSettings({
      ...previousSettings,
      activeTeamId: teamId,
      activeTeamName: team?.name || invite.teamName || 'Team',
      activeTeamUid: auth.uid
    });
    if (team) cloudUnlock = { teamId, key: deriveWorkspaceKey(team) };
    const acceptedInvite = { ...invite, ...access, status: 'accepted', acceptedBy: auth.uid, updatedAt: acceptedAt };
    await patchDoc(['teams', teamId, 'invites', inviteId], acceptedInvite).catch(() => {});
    await deleteInviteInboxDocument(acceptedInvite).catch(() => {});
    return teamSnapshot();
  });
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

  const deleteTeam = async () => {
    await deleteCollectionDocuments(['teams', teamId, 'projects']);
    await deleteCollectionDocuments(['teams', teamId, 'templates']);
    await deleteCollectionDocuments(['teams', teamId, WORKSPACE_CONTROL_CLOUD_COLLECTION]);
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
  };

  return settings.activeTeamId === teamId
    ? withDatabaseAccessContextTransition(deleteTeam)
    : deleteTeam();
});

ipcMain.handle('cloud:import-local', async () => {
  await ensureActiveTeamUnlocked();
  const localData = await readStore();
  if (!localData.projects.length && !localData.templates.length) {
    return { projectCount: 0, templateCount: 0, projects: [], templates: buildBuiltInTemplates() };
  }
  await mergeLocalStoreIntoCloud(localData);
  const cloudData = await readCloudStore();
  return {
    projectCount: localData.projects.length,
    templateCount: localData.templates.length,
    projects: cloudData.projects,
    templates: mergeBuiltInTemplates(cloudData.templates)
  };
});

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
        : { projects: [], templates: [] };
    } else {
      data = await readCurrentStore();
    }
  } catch (error) {
    // Login and the dashboard should remain usable when Firestore is briefly
    // rate-limited or unavailable. Reads can be retried from the dashboard.
    if (!isRecoverableCloudDataError(error)) throw error;
    return {
      projects: [],
      templates: mergeBuiltInTemplates([]),
      workspaceAccess,
      cloudError: error.message || 'Cloud data is temporarily unavailable.',
      cloudRetryAt: Number(error.retryAt) || 0
    };
  }
  return {
    ...data,
    workspaceAccess,
    templates: mergeBuiltInTemplates(data.templates)
  };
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

ipcMain.handle('projects:export', async (_event, projectIds) => {
  const member = await ensureActiveWorkspacePermission('server.view');
  const settings = await readSettings();
  const data = settings.mode === 'cloud' ? await readCloudStoreForMember(member) : await readCurrentStore();
  const selectedIds = Array.isArray(projectIds) ? new Set(projectIds.map(String)) : null;
  const projects = selectedIds ? (data.projects || []).filter((project) => selectedIds.has(String(project.id))) : data.projects || [];
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Servers',
    defaultPath: 'deployerx-servers.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });

  if (result.canceled || !result.filePath) return { canceled: true };

  const payload = {
    app: 'DeployerX',
    type: 'projects',
    exportedAt: nowIso(),
    projects
  };

  await fs.writeFile(result.filePath, JSON.stringify(payload, null, 2));
  return { canceled: false, count: payload.projects.length };
});

ipcMain.handle('projects:import', async () => {
  const member = await ensureActiveWorkspacePermission('server.create');
  ensureWorkspaceServerAllowed(member, '', { creating: true });
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Servers',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });

  if (result.canceled || !result.filePaths.length) return { canceled: true };

  const importedProjects = readProjectImportFile(await fs.readFile(result.filePaths[0], 'utf8'));
  if (!importedProjects.length) throw new Error('No servers were found in that file.');

  const data = await readCurrentStore();
  const mergedProjects = await mergeImportsByName(
    Array.isArray(data.projects) ? [...data.projects] : [],
    importedProjects,
    'project'
  );
  const projects = mergedProjects.items;

  data.projects = projects;
  await writeCurrentStore(data);
  return {
    canceled: false,
    count: mergedProjects.stats.added + mergedProjects.stats.replaced,
    skippedDuplicateCount: mergedProjects.stats.skipped,
    replacedDuplicateCount: mergedProjects.stats.replaced,
    projects
  };
});

ipcMain.handle('account:export', async () => {
  const data = await readCurrentStore();
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Account',
    defaultPath: 'deployerx-account.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });

  if (result.canceled || !result.filePath) return { canceled: true };

  const payload = {
    app: 'DeployerX',
    type: 'account',
    exportedAt: nowIso(),
    projects: data.projects || [],
    templates: stripBuiltInTemplates(data.templates || []).map(normalizeStoredTemplate)
  };

  await fs.writeFile(result.filePath, JSON.stringify(payload, null, 2));
  return {
    canceled: false,
    projectCount: payload.projects.length,
    templateCount: payload.templates.length
  };
});

ipcMain.handle('account:import', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Account',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });

  if (result.canceled || !result.filePaths.length) return { canceled: true };

  const imported = readAccountImportFile(await fs.readFile(result.filePaths[0], 'utf8'));
  const data = await readCurrentStore();
  const mergedProjects = await mergeImportsByName(
    Array.isArray(data.projects) ? [...data.projects] : [],
    imported.projects,
    'project'
  );
  const mergedTemplates = await mergeImportsByName(
    stripBuiltInTemplates(Array.isArray(data.templates) ? data.templates.map(normalizeStoredTemplate) : []),
    imported.templates,
    'template',
    normalizeStoredTemplate
  );
  const projects = mergedProjects.items;
  const templates = mergedTemplates.items;

  data.projects = projects;
  data.templates = templates;
  await writeCurrentStore(data);

  return {
    canceled: false,
    projectCount: mergedProjects.stats.added + mergedProjects.stats.replaced,
    templateCount: mergedTemplates.stats.added + mergedTemplates.stats.replaced,
    skippedProjectDuplicateCount: mergedProjects.stats.skipped,
    skippedTemplateDuplicateCount: mergedTemplates.stats.skipped,
    replacedProjectDuplicateCount: mergedProjects.stats.replaced,
    replacedTemplateDuplicateCount: mergedTemplates.stats.replaced,
    projects,
    templates
  };
});

ipcMain.handle('templates:save', async (_event, template) => {
  const settings = await readSettings();
  const incomingId = String(template.id || '');
  const id = !incomingId || incomingId.startsWith(BUILT_IN_TEMPLATE_PREFIX) ? `${Date.now()}` : incomingId;
  const category = TEMPLATE_CATEGORIES.includes(String(template.category || '').trim()) ? String(template.category).trim() : '';
  if (!category) throw new Error('Template category is required.');
  const normalized = normalizeStoredTemplate({
    ...template,
    id,
    category,
    builtIn: false,
    readOnly: false,
    source: 'user',
    updatedAt: new Date().toISOString()
  });
  if (settings.mode === 'cloud') {
    const teamId = await ensureActiveTeamUnlocked();
    await patchDoc(['teams', teamId, 'templates', id], prepareCloudTemplateForSave(normalized));
    return normalized;
  }
  const data = await readStore();
  const index = data.templates.findIndex((item) => item.id === id);
  if (index >= 0) data.templates[index] = normalized;
  else data.templates.unshift(normalized);
  await writeStore(data);
  return normalized;
});

ipcMain.handle('templates:delete', async (_event, id) => {
  if (String(id || '').startsWith(BUILT_IN_TEMPLATE_PREFIX)) {
    throw new Error('Built-in library templates cannot be deleted. Duplicate one to customize it.');
  }
  await deleteTemplateFromCurrentStore(id);
  return true;
});

ipcMain.handle('templates:export', async (_event, templateIds) => {
  const data = await readCurrentStore();
  const selectedIds = Array.isArray(templateIds) ? new Set(templateIds.map(String)) : null;
  const templates = selectedIds
    ? stripBuiltInTemplates((data.templates || []).filter((template) => selectedIds.has(String(template.id))))
    : stripBuiltInTemplates(data.templates || []);
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export Command Templates',
    defaultPath: 'deployerx-command-templates.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });

  if (result.canceled || !result.filePath) return { canceled: true };

  const payload = {
    app: 'DeployerX',
    type: 'command-templates',
    exportedAt: nowIso(),
    templates: templates.map(normalizeStoredTemplate)
  };

  await fs.writeFile(result.filePath, JSON.stringify(payload, null, 2));
  return { canceled: false, count: payload.templates.length };
});

ipcMain.handle('templates:import', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Import Command Templates',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });

  if (result.canceled || !result.filePaths.length) return { canceled: true };

  const importedTemplates = readTemplateImportFile(await fs.readFile(result.filePaths[0], 'utf8'));
  if (!importedTemplates.length) throw new Error('No command templates were found in that file.');

  const data = await readCurrentStore();
  const mergedTemplates = await mergeImportsByName(
    stripBuiltInTemplates(Array.isArray(data.templates) ? data.templates.map(normalizeStoredTemplate) : []),
    importedTemplates,
    'template',
    normalizeStoredTemplate
  );
  const templates = mergedTemplates.items;

  data.templates = templates;
  await writeCurrentStore(data);
  return {
    canceled: false,
    count: mergedTemplates.stats.added + mergedTemplates.stats.replaced,
    skippedDuplicateCount: mergedTemplates.stats.skipped,
    replacedDuplicateCount: mergedTemplates.stats.replaced,
    templates
  };
});

ipcMain.handle('dialog:select-key', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select SSH Private Key',
    properties: ['openFile']
  });

  if (result.canceled || !result.filePaths.length) return null;
  return fs.readFile(result.filePaths[0], 'utf8');
});

ipcMain.handle('dialog:select-upload', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select File to Upload',
    properties: ['openFile']
  });

  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('dialog:select-ftp-upload', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select FTP Upload File',
    properties: ['openFile']
  });

  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('dialog:select-local-folder', async (_event, defaultPath = '') => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Local Folder',
    defaultPath: String(defaultPath || '').trim() || undefined,
    properties: ['openDirectory', 'createDirectory']
  });

  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('dialog:select-ftp-download', async (_event, defaultName = 'download') => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save FTP Download',
    defaultPath: String(defaultName || 'download')
  });

  if (result.canceled || !result.filePath) return null;
  return result.filePath;
});

ipcMain.handle('dialog:select-terminal-download', async (_event, defaultName = 'download') => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Server File',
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

ipcMain.handle('terminal:start', async (_event, payload) => {
  const member = await ensureActiveWorkspacePermission('server.terminal.open');
  ensureWorkspaceServerAllowed(member, payload.project?.id);
  const sessionId = payload.sessionId || `${Date.now()}`;
  startTerminal(payload.project, sessionId, {
    cols: payload.cols,
    rows: payload.rows,
    startupDirectory: payload.startupDirectory
  }).catch((error) => {
    emitTerminal(sessionId, 'failed', normalizeTerminalConnectionError(error, payload.project).message);
  });
  return { sessionId };
});

ipcMain.handle('server-monitoring:start', async (_event, payload = {}) => {
  const member = await ensureActiveWorkspacePermission('server.view');
  const project = payload.project || {};
  ensureWorkspaceServerAllowed(member, project.id);
  if (['vnc', 'rdp'].includes(project.serverType)) throw new Error('Real-time monitoring currently requires an SSH-capable server.');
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

ipcMain.handle('ftp:upload', async (_event, payload) => uploadFtpFile(payload.sessionId, payload.localPath, payload.remoteDirectory));

ipcMain.handle('ftp:download', async (_event, payload) => downloadFtpFile(payload.sessionId, payload.remotePath, payload.localPath));

ipcMain.handle('ftp:download-to-directory', async (_event, payload) =>
  downloadFtpEntryToDirectory(payload.sessionId, payload.entry, payload.localDirectory)
);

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
