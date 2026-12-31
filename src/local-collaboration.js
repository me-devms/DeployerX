const { randomUUID, randomBytes } = require('node:crypto');
const { LocalWorkspaces, passwordHash, emailAddress, workspaceIdentity } = require('./local-workspaces');
const { LOCAL_PERMISSION_CATALOG } = require('./workspace-permissions');
const { allowed, requireAccess, buildGrant, canManage, grantable, applyAssignments, publicProject } = require('./local-access');

const now = () => new Date().toISOString();
// Network clients operate stored hosts. Provisioning an endpoint or obtaining a
// credential (including a desktop password) requires an on-device session.
const deviceGrants = new Set(['server.create', 'server.manage', 'server.desktop']);
const fullName = input => {
  const name = [input.firstName, input.lastName].filter(Boolean).join(' ').trim() || String(input.displayName || '').trim();
  requireAccess(name && name.length <= 128, 'Enter a name of up to 128 characters.');
  return name;
};
async function account(input) {
  const uid = randomUUID();
  const email = emailAddress(input.email);
  const displayName = fullName(input);
  const salt = randomBytes(16);
  const hash = await passwordHash(input.password, salt);
  return { uid, email, displayName, salt, hash };
}

// One SQLite connection, separate authenticated session objects for each
// webContents. All transactions are synchronous after password derivation.
class LocalCollaboration {
  constructor(filename, vault, normalize, changed) {
    this.store = new LocalWorkspaces(filename, vault);
    this.db = this.store.db;
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS local_owner (uid TEXT PRIMARY KEY REFERENCES accounts(uid));' +
      'CREATE TABLE IF NOT EXISTS legacy_migration (digest TEXT PRIMARY KEY);' +
      'CREATE TABLE IF NOT EXISTS temporary_passwords (uid TEXT PRIMARY KEY REFERENCES accounts(uid));' +
      'CREATE TABLE IF NOT EXISTS invitation_issuers (id TEXT PRIMARY KEY REFERENCES invites(id) ON DELETE CASCADE, uid TEXT NOT NULL REFERENCES accounts(uid));'
    );
    this.normalize = normalize;
    this.changed = changed;
    this.sessions = new Map();
    this.busy = new Map();
    this.failures = new Map();
    this.version = 0;
  }

  get enabled() { return Boolean(this.db.prepare('SELECT uid FROM local_owner').get()); }
  deviceOwner(client) {
    return !client.lanTeamId && !client.sharedGuest && this.sessions.get(client)?.uid === this.db.prepare('SELECT uid FROM local_owner').get()?.uid && this.enabled;
  }

  temporary(uid) { return Boolean(this.db.prepare('SELECT 1 FROM temporary_passwords WHERE uid=?').get(uid)); }

  notify(client, teamId = this.sessions.get(client)?.activeId, recipients = []) {
    this.version++;
    const emails = new Set(recipients);
    const affected = new Set();
    for (const [window, session] of this.sessions) {
      const uid = window.sharedGuest && teamId ? this.sharing.assignedUid(window.guestUid, teamId) : session.uid;
      if (teamId === null || teamId && (session.activeId === teamId || session.membership(teamId, uid))
          || emails.size && emails.has(session.account().email)) affected.add(window);
      const member = session.membership(session.activeId, session.uid);
      if (session.activeId && (!member || member.suspended)) {
        session.activeId = '';
        affected.add(window);
      }
    }
    this.changed(client, affected);
  }

  context(client, allowTemporary = false) {
    const session = this.sessions.get(client);
    requireAccess(session, 'Sign in to your local account.');
    const user = { ...session.session(), deviceOwner: this.deviceOwner(client), mustChangePassword: this.temporary(session.uid) };
    requireAccess(allowTemporary || !user.mustChangePassword, 'Change your temporary password first.');
    const team = session.activeId ? this.db.prepare('SELECT * FROM workspaces WHERE id=?').get(session.activeId) : null;
    const actor = team && session.authorize();
    if (client.lanTeamId) {
      requireAccess(team?.id === client.lanTeamId && actor.role !== 'owner', 'LAN membership ended.');
      actor.permissions = actor.permissions.filter(key => !deviceGrants.has(key));
    }
    if (client.sharedGuest && actor) {
      requireAccess(this.sharing.published(team.id) && actor.role !== 'owner' &&
        this.sharing.assignedUid(client.guestUid, team.id) === actor.uid);
      actor.permissions = actor.permissions.filter(key => !deviceGrants.has(key) && key !== 'members.create');
    }
    if (actor) actor.mustChangePassword = user.mustChangePassword;
    return { session, team, actor, user };
  }

  authorize(client, permission, projectId) {
    const { actor, team, session } = this.context(client);
    requireAccess(typeof projectId === 'string' && allowed(actor, permission, projectId));
    return { actor, team, project: session.project(projectId, permission) };
  }

  canContinue(link) {
    const { team, actor } = this.context(link.client);
    return team?.id === link.teamId && actor.uid === link.uid &&
      Boolean(this.db.prepare('SELECT id FROM projects WHERE teamId=? AND id=?').get(team.id, link.projectId));
  }

  profile(uid) {
    return this.db.prepare('SELECT uid, displayName FROM accounts WHERE uid=?').get(uid);
  }

  teamData(session) {
    const id = session.activeId;
    const team = this.db.prepare('SELECT * FROM workspaces WHERE id=?').get(id);
    requireAccess(team, 'Select a workspace first.');
    team.members = this.db.prepare('SELECT uid FROM members WHERE teamId=?').all(id).map(m => session.membership(id, m.uid));
    team.projects = this.db.prepare('SELECT id FROM projects WHERE teamId=?').all(id);
    return team;
  }

  snapshot(client) {
    const { user, session, actor } = this.context(client, true);
    if (user.mustChangePassword) {
      return { teams: [], activeTeamId: '', activeTeam: null, members: [], teamInvites: [], invites: [], people: [], unlocked: false };
    }
    const result = session.snapshot();
    if (this.sharing && !client.sharedGuest)
      result.invites = result.invites.filter(invite => !this.sharing.emailed(invite.id));
    result.permissionCatalog = LOCAL_PERMISSION_CATALOG;
    if (client.sharedGuest) {
      result.teams = this.sharing.teamsFor(client.guestUid);
      result.activeTeam = result.teams.find(team => team.id === session.activeId) || null;
      for (const item of result.teams) item.permissions = item.permissions.filter(key => !deviceGrants.has(key) && key !== 'members.create');
      result.permissionCatalog = LOCAL_PERMISSION_CATALOG.filter(item => !deviceGrants.has(item.key) && item.key !== 'members.create');
    }
    if (client.lanTeamId) {
      result.activeTeam.permissions = actor.permissions;
      result.teams = [result.activeTeam];
      result.lastTeamId = client.lanTeamId;
      result.invites = [];
      result.permissionCatalog = LOCAL_PERMISSION_CATALOG.filter(item => !deviceGrants.has(item.key));
    }
    result.people = [];
    if (!actor) return result;
    const team = this.teamData(session);
    const visible = team.projects.filter(p => allowed(actor, 'server.view', p.id));
    if (!result.members.length) result.members = [actor];
    for (const member of result.members) {
      if (member.uid === actor.uid) member.permissions = actor.permissions;
      member.mustChangePassword = this.temporary(member.uid);
      member.manageable = canManage(actor, member) && (allowed(actor, 'members.update') || allowed(actor, 'members.remove'));
      if (member.uid !== actor.uid && !member.manageable) {
        member.serverIds = visible.filter(p => allowed(member, 'server.view', p.id)).map(p => p.id);
        delete member.blockedCommands;
      }
    }
    for (const m of team.members) {
      if (this.temporary(m.uid)) continue;
      const serverIds = visible.filter(p => allowed(m, 'server.view', p.id)).map(p => p.id);
      if (serverIds.length) result.people.push({ uid: m.uid, displayName: m.displayName, serverIds });
    }
    result.teamInvites = result.teamInvites.filter(invite => grantable(actor, invite))
      .map(invite => ({ ...invite, canShare: true }));
    this.sharing?.decorate(result);
    return result;
  }

  auth(client) {
    if (!this.sessions.has(client)) return { session: null };
    return { session: this.context(client, true).user, teams: this.snapshot(client) };
  }

  insertUser(user, temporary = false) {
    const { uid, email, displayName, salt, hash } = user;
    const result = this.db.prepare('INSERT OR IGNORE INTO accounts(uid,email,displayName,salt,passwordHash) VALUES(?,?,?,?,?)')
      .run(uid, email, displayName, salt, hash);
    requireAccess(result.changes, 'This account already exists. Invite the user instead.');
    if (temporary) this.db.prepare('INSERT INTO temporary_passwords VALUES(?)').run(uid);
  }

  async authenticate(client, method, input, legacy) {
    requireAccess(!this.busy.has(client) && !this.sessions.has(client), 'Sign out before changing accounts.');
    const session = this.store.newSession();
    this.busy.set(client, session);
    const stillActive = () => requireAccess(!client.isDestroyed?.() && this.busy.get(client) === session, 'Window closed during sign-in.');
    try {
      if (method === 'enable') {
        const user = await account(input);
        const original = await legacy();
        stillActive();
        session.transaction(() => {
          requireAccess(!this.enabled, 'Local accounts are already enabled.');
          this.insertUser(user);
          this.db.prepare('INSERT INTO local_owner VALUES(?)').run(user.uid);
          if (original.migrationDigest) this.db.prepare('INSERT INTO legacy_migration VALUES(?)').run(original.migrationDigest);
          session.uid = user.uid;
          session.activeId = randomUUID();
          const { name, avatar } = workspaceIdentity({ name: input.workspaceName || 'Local workspace', avatar: input.avatar });
          this.db.prepare('INSERT INTO workspaces VALUES(?,?,?,?,?)').run(session.activeId, name, avatar, user.uid, now());
          this.db.prepare('INSERT INTO members(teamId,uid,access,createdAt) VALUES(?,?,?,?)').run(session.activeId, user.uid, '{}', now());
          const seen = new Set();
          for (const item of original.projects) {
            requireAccess(!seen.has(item.id), 'Duplicate host ID. Resolve the duplicate before enabling accounts.');
            session.putProject(item);
            seen.add(item.id);
          }
          this.db.prepare('UPDATE accounts SET lastTeamId=? WHERE uid=?').run(session.activeId, user.uid);
        });
      } else {
        const email = emailAddress(input.email);
        const scope = client.lanTeamId;
        const failureKey = scope ? 'lan:' + scope + ':' + email : email;
        const previous = this.failures.get(failureKey);
        requireAccess(!previous || previous.until <= Date.now(), 'Too many attempts. Wait one minute.');
        const acceptCode = code => {
          const invite = this.db.prepare('SELECT * FROM invites WHERE email=? AND code IS NOT NULL').all(email)
            .find(i => (!scope || i.teamId === scope) && session.vault.decryptString(Buffer.from(i.code)) === code);
          requireAccess(invite, 'This invitation code is invalid for your email or workspace.');
          this.accept(session, { teamId: invite.teamId, inviteId: invite.id, code });
        };
        if (method === 'register') {
          requireAccess(this.enabled, 'Set up local accounts first.');
          const user = await account(input);
          stillActive();
          const code = String(input.code || '').trim();
          requireAccess(!scope || code, 'Enter the invitation code from the workspace owner.');
          session.transaction(() => {
            this.insertUser(user);
            session.uid = user.uid;
            // Self-registration creates an independent account. A code can also
            // redeem one invitation, never every invitation for a claimed email.
            if (code) acceptCode(code);
          });
        } else {
          requireAccess(method === 'login' && this.enabled);
          try {
            await session.authenticate(input);
            stillActive();
            if (scope) {
              const member = session.membership(scope, session.uid);
              if (!member && input.code) session.transaction(() => acceptCode(String(input.code).trim()));
              else {
                requireAccess(member && !member.suspended && member.role !== 'owner',
                  'Sign in with an active member account or enter your invitation code.');
                session.activeId = scope;
              }
            }
            this.failures.delete(failureKey);
          } catch (error) {
            const count = (this.failures.get(failureKey)?.count || 0) + 1;
            this.failures.set(failureKey, { count, until: count >= 5 ? Date.now() + 60000 : 0 });
            throw error;
          }
        }
      }
      stillActive();
      this.sessions.set(client, session);
      if ((method === 'register' || client.lanTeamId && input.code) && session.activeId) this.notify(client);
      return this.auth(client);
    } finally {
      if (this.busy.get(client) === session) this.busy.delete(client);
    }
  }

  async updateProfile(client, input, password = false) {
    const { session, user } = this.context(client, password);
    if (password) {
      requireAccess(input.currentPassword !== input.newPassword, 'Use a different password.');
      await session.changePassword(input);
      requireAccess(this.sessions.get(client) === session);
      this.db.prepare('DELETE FROM temporary_passwords WHERE uid=?').run(user.uid);
      for (const [other, active] of this.sessions) {
        if (other === client || active.uid !== user.uid) continue;
        this.sessions.delete(other);
        active.logout();
        if (!other.isDestroyed()) other.send('local:signed-out');
      }
    } else session.updateProfile(input.uid, fullName(input));
    this.notify(client, null);
    return this.auth(client);
  }

  accept(session, { teamId, inviteId, code }, verifiedGuest = false) {
    const row = this.db.prepare('SELECT i.*, a.uid AS issuer FROM invites i JOIN invitation_issuers a ON i.id=a.id WHERE i.id=? AND i.teamId=?')
      .get(inviteId, teamId);
    requireAccess(row && row.email === session.account().email && (verifiedGuest || !row.recipientUid || row.recipientUid === session.uid) &&
      !session.membership(teamId, session.uid), 'This invitation is unavailable.');
    if (verifiedGuest) {
      requireAccess(this.sharing?.pending(session.uid, teamId, inviteId));
    } else {
      requireAccess(!this.sharing?.emailed(row.id), 'Use Join shared workspace with the code sent by email.');
      if (row.code) requireAccess(session.vault.decryptString(Buffer.from(row.code)) === String(code || '').trim(), 'Invalid invitation code.');
    }
    const issuer = session.membership(teamId, row.issuer);
    requireAccess(allowed(issuer, 'members.invite') && grantable(issuer, JSON.parse(row.access)), 'Ask an admin for a new invitation.');
    this.db.prepare('INSERT INTO members(teamId,uid,access,createdAt) VALUES(?,?,?,?)').run(teamId, session.uid, row.access, now());
    this.db.prepare('DELETE FROM invites WHERE id=?').run(inviteId);
    this.db.prepare('UPDATE accounts SET lastTeamId=? WHERE uid=?').run(teamId, session.uid);
    session.activeId = teamId;
  }

  async manage(client, method, input = {}) {
    const { session, actor, team } = this.context(client);
    if (client.lanTeamId) requireAccess(!['create', 'switch', 'delete', 'acceptInvite'].includes(method));
    const recipients = [];
    if (method === 'create') session.create(input);
    else if (method === 'switch') session.select(input);
    else if (method === 'acceptInvite') session.transaction(() => this.accept(session, input));
    else {
      requireAccess(actor && input.teamId === team.id, 'Select this workspace first.');
      // Keep choosers in other windows current even after a cascading delete
      // has removed the rows that identified the former recipients.
      if (['delete', 'rename', 'update', 'removeMember', 'updateMember'].includes(method)) {
        const pending = this.db.prepare('SELECT email FROM invites WHERE teamId=?').all(team.id);
        recipients.push(...pending.map(item => item.email));
      }
      if (method === 'delete') {
        recipients.push(...this.teamData(session).members.map(member => member.email));
        session.deleteWorkspace(input);
      }
      else if (method === 'rename' || method === 'update') session.update(input);
      else if (method === 'invite' || method === 'createUser') {
        const temporary = method === 'createUser';
        const permission = temporary ? 'members.create' : 'members.invite';
        requireAccess(allowed(actor, permission));
        const created = temporary && await account(input);
        const current = this.context(client);
        requireAccess(session === current.session && current.team?.id === team.id && allowed(current.actor, permission));
        session.transaction(() => {
          const grant = buildGrant(this.teamData(session), current.actor, input);
          const email = emailAddress(input.email);
          recipients.push(email);
          requireAccess(!this.db.prepare('SELECT 1 FROM shared_accounts JOIN members USING(uid) WHERE teamId=? AND email=?')
            .get(team.id, email), 'This user is already a member.');
          requireAccess(!this.db.prepare('SELECT 1 FROM invites WHERE teamId=? AND email=?').get(team.id, email), 'An invitation is already pending.');
          if (created) {
            this.insertUser(created, true);
            this.db.prepare('INSERT INTO members(teamId,uid,access,createdAt) VALUES(?,?,?,?)')
              .run(team.id, created.uid, JSON.stringify(grant), now());
          } else {
            const recipient = this.db.prepare('SELECT uid FROM accounts WHERE email=?').get(email);
            requireAccess(!recipient || !session.membership(team.id, recipient.uid), 'This user is already a member.');
            const id = randomUUID();
            // Local registration cannot verify mailbox ownership. Proof for one
            // company must never authorize a different company's invitation.
            const code = session.vault.encryptString(randomBytes(18).toString('base64url'));
            this.db.prepare('INSERT INTO invites VALUES(?,?,?,?,?,?,?)')
              .run(id, team.id, email, recipient?.uid || null, code, JSON.stringify(grant), now());
            this.db.prepare('INSERT INTO invitation_issuers VALUES(?,?)').run(id, actor.uid);
            this.sharing?.enqueue(team.id, id, email);
          }
        });
      } else if (method === 'revokeInvite') {
        const row = this.db.prepare('SELECT email,access FROM invites WHERE id=? AND teamId=?').get(input.inviteId, team.id);
        requireAccess(row && allowed(actor, 'members.invite') && grantable(actor, JSON.parse(row.access)));
        recipients.push(row.email);
        session.revoke(input);
      } else if (method === 'updateMember' || method === 'removeMember') {
        const remove = method === 'removeMember';
        const target = session.membership(team.id, input.uid);
        requireAccess(target && canManage(actor, target) && allowed(actor, remove ? 'members.remove' : 'members.update'),
          'You cannot change this account.');
        recipients.push(target.email);
        const grant = !remove && buildGrant(this.teamData(session), actor, { ...target, ...input });
        session.transaction(() => {
          session.manageMember({ ...input, ...grant }, remove);
          this.db.prepare('DELETE FROM invites WHERE teamId=? AND id IN (SELECT id FROM invitation_issuers WHERE uid=?)').run(team.id, target.uid);
        });
      } else throw new Error('This operation is unavailable in local mode.');
    }
    this.notify(client, method === 'delete' ? team.id : method === 'switch' ? '' : session.activeId, recipients);
    const result = this.snapshot(client);
    if (method === 'invite') result.invitationCode = result.teamInvites.find(i => i.email === emailAddress(input.email))?.code;
    return result;
  }

  list(client) {
    const { session, actor } = this.context(client);
    requireAccess(actor, 'Choose a workspace.');
    const projects = this.db.prepare('SELECT id FROM projects WHERE teamId=? ORDER BY rowid DESC').all(session.activeId)
      .filter(p => allowed(actor, 'server.view', p.id)).map(p => publicProject(session.project(p.id, 'server.view'), actor));
    return { projects, workspaceAccess: actor };
  }

  save(client, input) {
    const { session, actor } = this.context(client);
    const project = session.transaction(() => {
      const team = this.teamData(session);
      const previous = input.id && this.authorize(client, 'server.update', input.id).project;
      if (!previous) requireAccess(allowed(actor, 'server.create'));
      const id = previous?.id || randomUUID();
      const metadata = { name: String(input.name || '').trim(), group: String(input.group || '').trim(), pinned: Boolean(input.pinned) };
      requireAccess(metadata.name, 'Enter a host name.');
      const project = previous && !allowed(actor, 'server.manage', id)
        ? { ...previous, ...metadata, updatedAt: now() }
        : this.normalize({ ...metadata, id, ...Object.fromEntries(['serverType', 'ssh', 'ftp', 'rdp', 'vnc', 'proxy', 'commands', 'variables']
          .map(key => [key, input[key]])) });
      if (!previous && !allowed(actor, 'server.manage')) project.commands = [];
      session.putProject(project, { allowScopedCreate: true });
      if (!previous) {
        team.projects.push({ id });
        if (!actor.serverIds.includes('*')) {
          team.members.find(m => m.uid === actor.uid).serverIds.push(id);
          actor.serverIds.push(id);
        }
      }
      applyAssignments(team, actor, id, input.assignmentChanges);
      for (const member of team.members) {
        if (member.role === 'owner') continue;
        const row = this.db.prepare('SELECT access FROM members WHERE teamId=? AND uid=?').get(team.id, member.uid);
        const access = JSON.parse(row.access);
        if (JSON.stringify(access.serverIds) === JSON.stringify(member.serverIds)) continue;
        this.db.prepare('UPDATE members SET access=? WHERE teamId=? AND uid=?')
          .run(JSON.stringify({ ...access, serverIds: member.serverIds }), team.id, member.uid);
      }
      return project;
    });
    this.notify(client);
    return publicProject(project, actor);
  }

  remove(client, id) {
    this.authorize(client, 'server.delete', id);
    const { session, team } = this.context(client);
    session.transaction(() => {
      requireAccess(session.removeProject(id));
      for (const table of ['members', 'invites']) {
        for (const row of this.db.prepare('SELECT rowid,access FROM ' + table + ' WHERE teamId=?').all(team.id)) {
          const access = JSON.parse(row.access);
          if (!access.serverIds?.includes(id)) continue;
          access.serverIds = access.serverIds.filter(value => value !== id);
          this.db.prepare('UPDATE ' + table + ' SET access=? WHERE rowid=?').run(JSON.stringify(access), row.rowid);
        }
      }
    });
    this.notify(client);
    return true;
  }
}

module.exports = { LocalCollaboration };
