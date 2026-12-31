const { DatabaseSync } = require('node:sqlite');
const { randomBytes, randomUUID, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const {
  WORKSPACE_MODULE_CATALOG, hasWorkspacePermission,
  hasWorkspaceModuleAccess, hasWorkspaceServerAccess, resolveWorkspaceAccess,
  normalizeWorkspacePermissions, normalizeWorkspaceModules, normalizeWorkspaceServers,
  normalizeBlockedCommands, canAssignWorkspaceAccess
} = require('./workspace-permissions');

const derivePassword = promisify(scrypt);
const timestamp = () => new Date().toISOString();

function emailAddress(input) {
  const email = String(input || '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
  return email;
}

function workspaceIdentity({ name, avatar = '' }) {
  name = String(name || '').trim();
  avatar = String(avatar).trim();
  if (!name || name.length > 80 || /[\r\n]/.test(name)) throw new Error('Enter a workspace name of 1–80 characters.');
  if (Array.from(avatar).length > 3) throw new Error('Use up to three characters for the avatar.');
  return { name, avatar };
}

async function passwordHash(password, salt) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
    throw new Error('Use a password of 8–1024 characters.');
  }
  return derivePassword(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
}

function requireGrant(actor, input) {
  const role = input.role || 'member';
  const grant = {
    role,
    permissions: normalizeWorkspacePermissions(role, input.permissions),
    visibleModules: normalizeWorkspaceModules(role, input.visibleModules),
    serverIds: normalizeWorkspaceServers(role, input.serverIds),
    blockedCommands: normalizeBlockedCommands(input.blockedCommands)
  };
  if (!canAssignWorkspaceAccess(actor, role, grant.permissions, grant.visibleModules, grant.serverIds, grant.blockedCommands)) {
    throw new Error('You cannot grant this role or these permissions.');
  }
  return grant;
}

function requireHost(member, id) {
  if (!hasWorkspaceServerAccess(member, id)) throw new Error('You do not have access to this host.');
}

// One instance per desktop session. Only the main process holds the authenticated
// principal. The remembered workspace is a preference, never a session credential.
class LocalWorkspaces {
  constructor(filename, vault) {
    this.vault = vault;
    this.db = new DatabaseSync(filename);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000; PRAGMA secure_delete = ON;');
    this.db.exec([
      'CREATE TABLE IF NOT EXISTS accounts (uid TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, displayName TEXT NOT NULL, salt BLOB NOT NULL, passwordHash BLOB NOT NULL, lastTeamId TEXT)',
      'CREATE TABLE IF NOT EXISTS shared_accounts (uid TEXT PRIMARY KEY REFERENCES accounts(uid), email TEXT UNIQUE NOT NULL)',
      'CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar TEXT NOT NULL, ownerUid TEXT NOT NULL REFERENCES accounts(uid), createdAt TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS members (teamId TEXT REFERENCES workspaces(id) ON DELETE CASCADE, uid TEXT REFERENCES accounts(uid), access TEXT NOT NULL, suspended INTEGER NOT NULL DEFAULT 0, createdAt TEXT NOT NULL, PRIMARY KEY (teamId,uid))',
      'CREATE INDEX IF NOT EXISTS by_user ON members(uid)',
      'CREATE TABLE IF NOT EXISTS invites (id TEXT PRIMARY KEY, teamId TEXT REFERENCES workspaces(id) ON DELETE CASCADE, email TEXT NOT NULL, recipientUid TEXT REFERENCES accounts(uid), code BLOB, access TEXT NOT NULL, createdAt TEXT NOT NULL, UNIQUE(teamId,email))',
      'CREATE INDEX IF NOT EXISTS by_recipient ON invites(email)',
      'CREATE TABLE IF NOT EXISTS projects (teamId TEXT REFERENCES workspaces(id) ON DELETE CASCADE, id TEXT NOT NULL, payload BLOB NOT NULL, PRIMARY KEY(teamId,id))',
      'CREATE TABLE IF NOT EXISTS workspace_preferences (teamId TEXT, uid TEXT, name TEXT, value TEXT NOT NULL, PRIMARY KEY(teamId,uid,name), FOREIGN KEY(teamId,uid) REFERENCES members(teamId,uid) ON DELETE CASCADE)',
      'CREATE TABLE IF NOT EXISTS preferences (teamId TEXT, uid TEXT, projectId TEXT, localPath TEXT NOT NULL, PRIMARY KEY(teamId,uid,projectId), FOREIGN KEY(teamId,uid) REFERENCES members(teamId,uid) ON DELETE CASCADE, FOREIGN KEY(teamId,projectId) REFERENCES projects(teamId,id) ON DELETE CASCADE)'
    ].join(';\n'));
    this.logout();
  }

  transaction(action) {
    if (this.db.isTransaction) return action();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  logout() {
    this.uid = '';
    this.activeId = '';
  }

  newSession() {
    const session = Object.create(LocalWorkspaces.prototype);
    session.db = this.db;
    session.vault = this.vault;
    session.logout();
    return session;
  }

  get teamId() { return this.activeId; }

  account() {
    const row = this.db.prepare('SELECT uid, COALESCE(g.email,a.email) AS email, displayName, lastTeamId FROM accounts a LEFT JOIN shared_accounts g USING(uid) WHERE uid=?').get(this.uid);
    if (!row) throw new Error('Sign in to continue.');
    return row;
  }

  session() {
    if (!this.uid) return null;
    const { uid, displayName, email } = this.account();
    return { uid, displayName, email, provider: 'local', emailVerified: false };
  }

  async authenticate(payload) {
    const email = emailAddress(payload.email);
    const row = this.db.prepare('SELECT uid, salt, passwordHash FROM accounts WHERE email=?').get(email);
    const salt = row?.salt || randomBytes(16);
    const hash = await passwordHash(payload.password, salt);
    if (!row || !timingSafeEqual(hash, row.passwordHash) ||
        !this.db.prepare('SELECT 1 FROM accounts WHERE uid=? AND salt=?').get(row.uid, row.salt)) {
      throw new Error('Invalid email or password.');
    }
    this.uid = row.uid;
    this.activeId = '';
  }

  updateProfile(uid, displayName) {
    if (this.account().uid !== uid) throw new Error('The signed-in account has changed.');
    this.db.prepare('UPDATE accounts SET displayName=? WHERE uid=?').run(displayName, uid);
    return { session: this.session() };
  }

  async changePassword({ currentPassword, newPassword }) {
    const { uid } = this.account();
    const row = this.db.prepare('SELECT salt, passwordHash FROM accounts WHERE uid=?').get(uid);
    if (!timingSafeEqual(await passwordHash(currentPassword, row.salt), row.passwordHash)) throw new Error('Current password is incorrect.');
    const salt = randomBytes(16);
    const hash = await passwordHash(newPassword, salt);
    if (uid !== this.uid || !this.db.prepare('UPDATE accounts SET salt=?, passwordHash=? WHERE uid=? AND salt=?').run(salt, hash, uid, row.salt).changes) {
      throw new Error('The signed-in account has changed.');
    }
    return true;
  }

  membership(teamId, uid) {
    const row = this.db.prepare('SELECT m.access,m.suspended,m.createdAt,a.uid,a.displayName,COALESCE(g.email,a.email) AS email,w.ownerUid FROM members m JOIN accounts a USING(uid) LEFT JOIN shared_accounts g USING(uid) JOIN workspaces w ON w.id=m.teamId WHERE m.teamId=? AND m.uid=?').get(teamId, uid);
    if (!row) return null;
    const { access, ownerUid, ...member } = row;
    return resolveWorkspaceAccess({ ownerUid }, { ...member, ...JSON.parse(access) }, uid);
  }

  authorize(permission, teamId = this.activeId) {
    if (!this.uid || !teamId || teamId !== this.activeId) throw new Error('Select a workspace first.');
    const member = this.membership(teamId, this.uid);
    if (!member || member.suspended) throw new Error('You do not have access to this workspace.');
    if (permission && !hasWorkspacePermission(member, permission)) throw new Error('You do not have permission to perform this action.');
    return { ...member, localTeamId: teamId };
  }

  incoming() {
    const { email, uid } = this.account();
    // Pending recipients get only invitation metadata, never host IDs or the join code.
    const invites = this.db.prepare('SELECT i.id,i.teamId,w.name AS teamName,w.avatar,i.email,i.access,i.createdAt,i.code IS NOT NULL AS requiresCode FROM invites i JOIN workspaces w ON i.teamId=w.id WHERE i.email=? AND (i.recipientUid IS NULL OR i.recipientUid=?) AND NOT EXISTS (SELECT 1 FROM members WHERE teamId=i.teamId AND uid=?)')
      .all(email, uid, uid).map(({ access, ...row }) => ({ ...row, role: JSON.parse(access).role, status: 'pending' }));
    return { uid, invites };
  }

  teamsFor(uid, lastTeamId = '') {
    return this.db.prepare('SELECT w.*,a.email AS ownerEmail,a.displayName AS ownerName FROM workspaces w JOIN members m ON w.id=m.teamId JOIN accounts a ON a.uid=w.ownerUid WHERE m.uid=? AND m.suspended=0 ORDER BY w.id=? DESC,w.name COLLATE NOCASE')
      .all(uid, lastTeamId).map(team => ({ ...this.membership(team.id, uid), ...team }));
  }

  snapshot() {
    const { uid, lastTeamId } = this.account();
    const teams = this.teamsFor(uid, lastTeamId);
    const activeTeam = teams.find(team => team.id === this.activeId) || null;
    const members = hasWorkspacePermission(activeTeam, 'members.view')
      ? this.db.prepare('SELECT uid FROM members WHERE teamId=? ORDER BY createdAt').all(this.activeId)
        .map(row => this.membership(this.activeId, row.uid)) : [];
    const teamInvites = hasWorkspacePermission(activeTeam, 'members.invite')
      ? this.db.prepare('SELECT id,teamId,email,access,createdAt,code FROM invites WHERE teamId=?').all(this.activeId)
        .map(({ access, code, ...row }) => ({
          ...row, ...JSON.parse(access), status: 'pending', teamName: activeTeam.name,
          code: code ? this.vault.decryptString(Buffer.from(code)) : ''
        })) : [];
    return {
      teams, activeTeam, activeTeamId: activeTeam?.id || '', members, teamInvites,
      lastTeamId: teams.some(team => team.id === lastTeamId) ? lastTeamId : '',
      invites: this.incoming().invites, unlocked: Boolean(activeTeam),
      preferences: activeTeam ? Object.fromEntries(this.db.prepare(
        'SELECT name,value FROM workspace_preferences WHERE teamId=? AND uid=?'
      ).all(activeTeam.id, uid).map(row => [row.name, row.value])) : {},
      moduleCatalog: WORKSPACE_MODULE_CATALOG
    };
  }

  select(teamId, prepare = () => {}) {
    const { uid } = this.account();
    this.transaction(() => {
      prepare();
      const access = this.membership(teamId, uid);
      if (!access || access.suspended) throw new Error('You do not have access to this workspace.');
      this.db.prepare('UPDATE accounts SET lastTeamId=? WHERE uid=?').run(teamId, uid);
    });
    this.activeId = teamId;
  }

  create(input) {
    const { name, avatar } = workspaceIdentity(input);
    const id = randomUUID();
    const now = timestamp();
    this.select(id, () => {
      this.db.prepare('INSERT INTO workspaces VALUES (?,?,?,?,?)').run(id, name, avatar, this.uid, now);
      this.db.prepare('INSERT INTO members(teamId,uid,access,createdAt) VALUES (?,?,?,?)').run(id, this.uid, '{}', now);
    });
  }

  update(input) {
    const { name, avatar } = workspaceIdentity(input);
    this.transaction(() => {
      this.authorize('workspace.settings.update', input.teamId);
      this.db.prepare('UPDATE workspaces SET name=?,avatar=? WHERE id=?').run(name, avatar, this.activeId);
    });
  }

  deleteWorkspace({ teamId, confirmName }) {
    this.transaction(() => {
      const actor = this.authorize(null, teamId);
      if (actor.role !== 'owner') throw new Error('Only the workspace owner can delete this workspace.');
      if (!this.db.prepare('DELETE FROM workspaces WHERE id=? AND ownerUid=? AND name=?').run(teamId, actor.uid, String(confirmName || '')).changes) {
        throw new Error('Confirm the current workspace name before deleting.');
      }
      this.db.prepare('UPDATE accounts SET lastTeamId=NULL WHERE lastTeamId=?').run(teamId);
    });
    this.activeId = '';
  }

  revoke({ teamId, inviteId }) {
    this.transaction(() => {
      this.authorize('members.invite', teamId);
      if (!this.db.prepare('DELETE FROM invites WHERE id=? AND teamId=?').run(inviteId, teamId).changes) {
        throw new Error('Invite is no longer pending.');
      }
    });
  }

  manageMember(input, remove = false) {
    const { teamId, uid } = input;
    this.transaction(() => {
      const actor = this.authorize(remove ? 'members.remove' : 'members.update', teamId);
      const target = this.membership(teamId, uid);
      if (!target || actor.uid === uid || target.role === 'owner') throw new Error('You cannot change this member.');
      if (target.role === 'admin' && !hasWorkspacePermission(actor, 'members.promote')) throw new Error('You cannot change an admin.');
      if (remove) {
        this.db.prepare('DELETE FROM members WHERE teamId=? AND uid=?').run(teamId, uid);
      } else {
        const grant = requireGrant(actor, { ...target, ...input });
        this.db.prepare('UPDATE members SET access=?,suspended=? WHERE teamId=? AND uid=?')
          .run(JSON.stringify(grant), Number(Boolean(input.suspended ?? target.suspended)), teamId, uid);
      }
    });
  }

  project(id, permission, moduleId) {
    const member = this.authorize(permission);
    requireHost(member, id);
    if (moduleId && !hasWorkspaceModuleAccess(member, moduleId)) throw new Error('You do not have access to this module.');
    const row = this.db.prepare('SELECT payload FROM projects WHERE teamId=? AND id=?').get(this.activeId, id);
    if (!row) throw new Error('Host was not found in this workspace.');
    return JSON.parse(this.vault.decryptString(Buffer.from(row.payload)));
  }

  putProject(project, { allowScopedCreate = false } = {}) {
    const { id } = project;
    if (typeof id !== 'string' || !id || id === '*' || id.length > 256 || id in Object.prototype) throw new Error('Invalid host ID.');
    const exists = this.db.prepare('SELECT 1 FROM projects WHERE teamId=? AND id=?').get(this.activeId, id);
    const member = this.authorize(exists ? 'server.update' : 'server.create');
    if (exists) requireHost(member, id);
    else if (!allowScopedCreate && !member.serverIds.includes('*')) throw new Error('You need access to all hosts before creating a host.');
    const sealed = this.vault.encryptString(JSON.stringify(project));
    this.db.prepare('INSERT INTO projects VALUES (?,?,?) ON CONFLICT(teamId,id) DO UPDATE SET payload=excluded.payload')
      .run(this.activeId, id, sealed);
  }

  removeProject(id) {
    return this.transaction(() => {
      requireHost(this.authorize('server.delete'), id);
      return Boolean(this.db.prepare('DELETE FROM projects WHERE teamId=? AND id=?').run(this.activeId, id).changes);
    });
  }

  importProjects(member, existing, merged) {
    this.transaction(() => {
      if (member.uid !== this.uid) throw new Error('Account changed during import.');
      const actor = this.authorize('server.create', member.localTeamId);
      if (!actor.serverIds.includes('*')) throw new Error('Import requires access to all hosts.');
      const originals = new Set(existing);
      const next = new Set(merged.map(project => project.id));
      for (const project of merged) if (!originals.has(project)) this.putProject(project);
      for (const project of existing) {
        if (next.has(project.id)) continue;
        this.authorize('server.delete');
        this.db.prepare('DELETE FROM projects WHERE teamId=? AND id=?').run(this.activeId, project.id);
      }
    });
  }

  // Renderer partitions are temporary. Persist only these display preferences
  // under the authenticated account and the membership's foreign key.
  savePreference({ teamId, name, value }) {
    this.authorize(null, teamId);
    if (!['groups', 'order', 'monitoring', 'terminalNames'].includes(name) ||
        typeof value !== 'string' || value.length > 512 * 1024) throw new Error('Invalid workspace preference.');
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object') throw new Error('Expected a JSON object or array.');
    this.db.prepare('INSERT INTO workspace_preferences VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET value=excluded.value')
      .run(this.activeId, this.uid, name, value);
    return true;
  }

  preference(projectId, settings) {
    this.project(projectId, 'server.view');
    const args = [this.activeId, this.uid, projectId];
    if (settings !== undefined) {
      this.db.prepare('INSERT INTO preferences VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET localPath=excluded.localPath')
        .run(...args, settings.ftpLocalPath);
    }
    const row = this.db.prepare('SELECT localPath FROM preferences WHERE teamId=? AND uid=? AND projectId=?').get(...args);
    return { ftpLocalPath: row?.localPath || '' };
  }
}

module.exports = { LocalWorkspaces, workspaceIdentity, emailAddress, passwordHash };
