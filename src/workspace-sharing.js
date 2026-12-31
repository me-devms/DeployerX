const { randomBytes, randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');
const { requireAccess } = require('./local-access');
const { WorkspaceMail, hostConfig, smtpSender, sharingOrigin, digest, mailbox, day } = require('./workspace-mail');

const endpoint = '/deployerx/workspaces/v1';
const maxPayload = 4 * 1024 * 1024;
const events = new Set(['local:changed', 'local:presence', 'terminal:event', 'server-monitoring:event']);
const actions = new Set([
  'local:presence', 'emergency:stop', 'projects:list', 'projects:save', 'projects:delete',
  'teams:rename', 'teams:invite', 'teams:revokeInvite', 'teams:updateMember', 'teams:removeMember', 'sharing:resend',
  'workspace:preferences:set', 'workspace:commands:validate', 'workspace:commands:run',
  'terminal:start', 'terminal:stop', 'terminal:resize', 'terminal:input',
  'terminal:home-directory', 'terminal:list-directory', 'terminal:read-file', 'terminal:write-file',
  'terminal:mkdir', 'terminal:rename', 'terminal:delete',
  'ftp:connect', 'ftp:disconnect', 'ftp:list', 'ftp:mkdir', 'ftp:rename', 'ftp:delete',
  'server-monitoring:start', 'server-monitoring:pause', 'server-monitoring:stop'
]);

function transportInput(action, input) {
  if (action === 'projects:save') {
    const { id, name, group, pinned, assignmentChanges } = input;
    requireAccess(typeof id === 'string' && id, 'Create new hosts on the sharing computer.');
    return { id, name, group, pinned, assignmentChanges };
  }
  if (action === 'terminal:resize') {
    return { sessionId: input.sessionId, cols: size(input.cols), rows: size(input.rows) };
  }
  if (!['terminal:start', 'ftp:connect', 'server-monitoring:start'].includes(action)) return input;
  // Never accept or transmit a project configuration when opening a connection.
  const { sessionId, project, sshUserId, ftpUserId, cols, rows } = input;
  return { sessionId, project: { id: project?.id }, sshUserId: sshUserId || project?.ssh?.defaultUserId,
    ...(action === 'ftp:connect' && ['ftp', 'sftp'].includes(input.protocol) ? { protocol: input.protocol } : {}),
    ftpUserId, cols: size(cols || 80), rows: size(rows || 24) };
}
const size = value => Math.min(2000, Math.max(1, Math.trunc(Number(value)) || 1));

class WorkspaceHost extends WorkspaceMail {
  constructor(ipc, invoke, config = hostConfig(), sender) {
    super(ipc.service);
    this.service.sharing = this;
    this.ipc = ipc;
    this.invoke = invoke;
    this.config = config;
    this.sender = sender;
    this.peers = new Set();
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS shared_devices (hash TEXT PRIMARY KEY, uid TEXT REFERENCES shared_accounts(uid), expires INTEGER NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS sharing_settings (id INTEGER PRIMARY KEY CHECK(id=1), config BLOB NOT NULL);'
    );
    if (!config.origin) {
      const stored = this.db.prepare('SELECT config FROM sharing_settings').get();
      if (stored) {
        try { this.config = JSON.parse(this.service.store.vault.decryptString(Buffer.from(stored.config))); }
        catch { this.error = 'Re-enter the sharing configuration on this computer.'; }
      }
    }
  }

  async toggle(client, request) {
    requireAccess(!this.configuring, 'A sharing change is in progress.');
    this.configuring = true;
    const previous = this.config;
    try {
      return await this.configure(client, request);
    } catch (error) {
      this.config = previous;
      if (!this.db.prepare('SELECT 1 FROM published_teams').get()) this.close();
      throw error;
    } finally { this.configuring = false; }
  }

  async configure(client, { teamId, enabled, settings }) {
    const check = () => {
      const { actor, team } = this.service.context(client);
      requireAccess(team?.id === teamId && actor.role === 'owner');
    };
    check();
    if (enabled) {
      if (settings) {
        requireAccess(this.service.deviceOwner(client) && this.ipc.platform.primary(client) && !this.server &&
          !this.db.prepare('SELECT 1 FROM published_teams').get(), 'Only the device owner can configure this computer before sharing.');
        const { origin, port, host, smtpPort, user, password, from } = settings;
        this.config = { origin, port, host, smtpPort, user, password, from };
      }
      await this.open(true);
      check();
      if (settings) {
        const encrypted = this.service.store.vault.encryptString(JSON.stringify(this.config));
        this.db.prepare('INSERT OR REPLACE INTO sharing_settings VALUES(1,?)').run(encrypted);
      }
      this.db.prepare('INSERT OR IGNORE INTO published_teams VALUES(?)').run(teamId);
    } else {
      for (const peer of this.peers) if (peer.session?.activeId === teamId) this.deselect(peer);
      this.service.store.transaction(() => {
        this.db.prepare('DELETE FROM published_teams WHERE teamId=?').run(teamId);
        this.db.prepare('DELETE FROM mailbox_codes WHERE inviteId IN (SELECT id FROM invites WHERE teamId=?)').run(teamId);
        this.db.prepare("UPDATE invitation_mail SET status='unsent' WHERE id IN (SELECT id FROM invites WHERE teamId=?)").run(teamId);
      });
      if (!this.db.prepare('SELECT 1 FROM published_teams').get()) this.close();
    }
    const pending = this.db.prepare('SELECT email FROM invites WHERE teamId=?').all(teamId);
    this.service.notify(client, teamId, pending.map(item => item.email));
    return this.service.snapshot(client);
  }

  async resume() {
    if (!this.db.prepare('SELECT 1 FROM published_teams').get()) return;
    try { await this.open(); }
    catch (error) { this.error = error.message; }
  }

  async open(checkMail = false) {
    if (this.starting) return this.starting;
    if (this.server) return;
    const generation = this.generation || 0;
    const port = Number(this.config.port);
    requireAccess(this.config.origin && Number.isInteger(port) && port >= 1024 && port <= 65535,
      'Configure the public address and local port on the host first.');
    const origin = sharingOrigin(this.config.origin);
    const send = this.sender || smtpSender(this.config);
    if (checkMail && send.verify) {
      try { await send.verify(); }
      catch { throw new Error('Could not connect to SMTP. Check the server, port, credentials and TLS settings.'); }
    }
    requireAccess(generation === (this.generation || 0), 'Sharing was stopped.');
    const server = new WebSocketServer({
      host: '127.0.0.1', port, path: endpoint, maxPayload, perMessageDeflate: false,
      verifyClient: info => !info.origin && this.peers.size < 100
    });
    server.on('connection', socket => this.connect(socket));
    this.starting = new Promise((resolve, reject) => {
      server.once('listening', () => {
        if (generation !== (this.generation || 0)) {
          server.close();
          return reject(new Error('Sharing was stopped.'));
        }
        this.server = server;
        this.origin = origin;
        this.error = '';
        this.sendMail = send;
        this.flush();
        resolve();
      });
      server.on('error', () => {
        this.error = 'Could not listen on the sharing port. Check the host configuration.';
        reject(new Error(this.error));
      });
    });
    try { await this.starting; } finally { this.starting = null; }
  }

  close() {
    this.generation = (this.generation || 0) + 1;
    for (const peer of this.peers) peer.close();
    this.server?.close();
    this.server = null;
    this.sendMail = null;
    this.origin = '';
  }

  // Remote identities have no password login on the host. A locally registered
  // account with the same unverified email must never inherit remote grants.
  link(email, code, name) {
    return this.service.store.transaction(() => {
      requireAccess(typeof code === 'string' && code.length === 20 && this.eligible(email) &&
        this.db.prepare('DELETE FROM mailbox_codes WHERE email=? AND hash=? AND expires>?').run(email, digest(code), Date.now()).changes,
      'Check the invitation address, signed-in email and one-time code. The code may have expired.');
      let uid = this.db.prepare('SELECT uid FROM shared_accounts WHERE email=?').get(email)?.uid;
      if (!uid) {
        uid = randomUUID();
        this.service.insertUser({ uid, email: 'guest:' + uid,
          displayName: String(name || '').trim().slice(0, 128) || email, salt: randomBytes(16), hash: randomBytes(64) });
        this.db.prepare('INSERT INTO shared_accounts VALUES(?,?)').run(uid, email);
      }
      const token = randomBytes(32).toString('base64url');
      this.db.prepare('DELETE FROM shared_devices WHERE expires<=?').run(Date.now());
      this.db.prepare('INSERT INTO shared_devices VALUES(?,?,?)').run(digest(token), uid, Date.now() + 90 * day);
      return token;
    });
  }

  // Linking an existing local member requires an explicit owner grant for
  // that workspace. Never infer access to other memberships of the account.
  assignedUid(guestUid, teamId) {
    return this.db.prepare('SELECT a.uid FROM shared_accounts g JOIN accounts a ON a.email=g.email ' +
      'JOIN email_access e ON a.uid=e.uid WHERE g.uid=? AND e.teamId=?').get(guestUid, teamId)?.uid || guestUid;
  }

  teamsFor(guestUid) {
    const teams = this.service.store.teamsFor(guestUid);
    const local = this.db.prepare('SELECT a.uid FROM shared_accounts g JOIN accounts a ON a.email=g.email WHERE g.uid=?').get(guestUid);
    if (local && !this.service.temporary(local.uid)) {
      teams.push(...this.service.store.teamsFor(local.uid).filter(team => team.role !== 'owner' &&
        this.assignedUid(guestUid, team.id) === local.uid));
    }
    return teams.filter(team => this.published(team.id));
  }

  async memberAccess(client, { teamId, uid, enabled }) {
    const check = () => {
      const { session, actor, team } = this.service.context(client);
      requireAccess(team?.id === teamId && actor.role === 'owner' && this.published(teamId));
      const member = session.membership(teamId, uid);
      requireAccess(member && member.role !== 'owner' && !this.service.temporary(uid) &&
        !this.db.prepare('SELECT 1 FROM shared_accounts WHERE uid=?').get(uid));
      return { team, member };
    };
    const { team, member } = check();
    if (enabled) {
      requireAccess(!member.suspended && this.sendMail && !this.db.prepare('SELECT 1 FROM email_access WHERE teamId=? AND uid=?').get(teamId, uid));
      await this.deliver(mailbox(member.email), null, team.name);
      requireAccess(!check().member.suspended);
      this.db.prepare('INSERT OR IGNORE INTO email_access VALUES(?,?)').run(teamId, uid);
    } else {
      for (const peer of this.peers) {
        if (peer.session?.uid === uid && peer.session.activeId === teamId) this.deselect(peer);
      }
      this.db.prepare('DELETE FROM email_access WHERE teamId=? AND uid=?').run(teamId, uid);
    }
    this.service.notify(client, teamId, [member.email]);
  }

  verify(peer) {
    const device = this.db.prepare('SELECT uid FROM shared_devices WHERE hash=? AND expires>?').get(peer.hash, Date.now());
    requireAccess(device && device.uid === peer.guestUid, 'Link this computer again.');
  }

  deselect(peer) {
    this.ipc.registry.stopClient(peer);
    peer.session.activeId = '';
    peer.session.uid = peer.guestUid;
  }

  directory(peer) {
    const snapshot = this.service.snapshot(peer);
    const teams = snapshot.teams;
    const invites = this.incoming(peer.guestUid);
    const { activeTeam, members, people, teamInvites, preferences } = snapshot;
    if (activeTeam) requireAccess(this.published(activeTeam.id));
    return { uid: peer.session.uid, teams, invites, activeTeam, members, people, teamInvites, preferences,
      permissionKeys: snapshot.permissionCatalog.map(item => item.key) };
  }

  async request(peer, { action, input, teamId }) {
    if (!peer.session) {
      const email = mailbox(input?.email);
      if (action === 'code') return this.requestCode(email);
      requireAccess(action === 'link' || action === 'resume');
      const token = action === 'link' ? this.link(email, input.code, input.name) : input.token;
      requireAccess(typeof token === 'string' && token.length === 43);
      peer.hash = digest(token);
      const device = this.db.prepare('SELECT uid,expires FROM shared_devices JOIN shared_accounts USING(uid) WHERE hash=? AND expires>? AND email=?')
        .get(peer.hash, Date.now(), email);
      requireAccess(device, 'Link this computer again.');
      peer.expires = device.expires;
      peer.guestUid = device.uid;
      const session = this.service.store.newSession();
      session.uid = device.uid;
      peer.session = session;
      this.service.sessions.set(peer, session);
      return { token: action === 'link' ? token : undefined, directory: this.directory(peer) };
    }
    this.verify(peer);
    const session = peer.session;
    if (action === 'directory') return this.directory(peer);
    if (action === 'unlink') {
      this.db.prepare('DELETE FROM shared_devices WHERE hash=?').run(peer.hash);
      for (const other of this.peers) if (other.hash === peer.hash && other !== peer) other.close();
      this.deselect(peer);
      return true;
    }
    if (action === 'leave') {
      if (session.activeId === teamId) this.deselect(peer);
      return true;
    }
    requireAccess(typeof teamId === 'string' && this.published(teamId));
    if (action === 'select' || action === 'accept') {
      const uid = this.assignedUid(peer.guestUid, teamId);
      if (action === 'accept') {
        requireAccess(uid === peer.guestUid);
        const guest = this.service.store.newSession();
        guest.uid = uid;
        guest.transaction(() => this.service.accept(guest, { teamId, inviteId: input.inviteId }, true));
        this.service.notify(peer, teamId, [guest.account().email]);
      } else {
        const member = session.membership(teamId, uid);
        requireAccess(member && !member.suspended && member.role !== 'owner' && !this.service.temporary(uid), 'This workspace is unavailable.');
      }
      this.deselect(peer);
      session.uid = uid;
      session.activeId = teamId;
      return this.directory(peer);
    }
    requireAccess(actions.has(action) && session.activeId === teamId);
    session.authorize();
    if (action === 'sharing:resend') {
      this.resend(peer, { teamId, inviteId: input.inviteId });
      return this.directory(peer);
    }
    if (action.startsWith('teams:') || action === 'workspace:preferences:set') requireAccess(input.teamId === teamId);
    if (['terminal:start', 'ftp:connect', 'server-monitoring:start', 'workspace:commands:run'].includes(action))
      requireAccess([...this.ipc.registry.links.values()].filter(link => link.client === peer).length < 24);
    const payload = transportInput(action, input);
    const value = await this.ipc.dispatch(peer, action, [payload], () => this.invoke(action, peer, payload));
    requireAccess(!peer.dead && session.activeId === teamId && this.published(teamId));
    this.verify(peer);
    session.authorize();
    return action.startsWith('teams:') ? this.directory(peer) : value;
  }

  connect(socket) {
    const peer = { dead: false, sharedGuest: true, isDestroyed: () => peer.dead };
    const write = data => {
      if (socket.readyState !== WebSocket.OPEN || peer.dead) return;
      const message = JSON.stringify(data);
      if (socket.bufferedAmount > maxPayload * 2 || Buffer.byteLength(message) > maxPayload) return peer.close();
      socket.send(message);
    };
    peer.send = (event, data) => {
      if (event === 'local:signed-out') return peer.close();
      if (!events.has(event) || peer.dead) return;
      const teamId = peer.session?.activeId;
      if (event !== 'local:changed' && (!teamId || !this.published(teamId))) return;
      if (peer.session && peer.expires <= Date.now()) return peer.close();
      write({ event, data, teamId });
    };
    let alive = true;
    let requests = 0;
    let pending = 0;
    const heartbeat = setInterval(() => {
      if (!alive || !peer.session) return peer.close();
      try { this.verify(peer); } catch { return peer.close(); }
      alive = false;
      socket.ping();
    }, 20000);
    peer.close = () => {
      if (peer.dead) return;
      peer.dead = true;
      clearInterval(heartbeat);
      this.peers.delete(peer);
      this.ipc.logout(peer);
      socket.terminate();
    };
    this.peers.add(peer);
    socket.on('pong', () => { alive = true; });
    socket.on('error', peer.close);
    socket.on('close', peer.close);
    socket.on('message', async (raw, binary) => {
      if (binary || peer.dead || ++pending > 64 || (!peer.session && (++requests > 5 || raw.length > 2048))) return peer.close();
      let id;
      try {
        const request = JSON.parse(raw);
        if (!Number.isSafeInteger(request?.id)) return peer.close();
        id = request.id;
        const result = await this.request(peer, request);
        write({ id, result });
      } catch (error) {
        const message = error.constructor === Error && !error.code ? error.message : 'This action is unavailable.';
        write({ id, error: message });
      } finally { --pending; }
    });
  }
}

module.exports = { WorkspaceHost, endpoint, actions, events, maxPayload, transportInput };
