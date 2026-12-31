const { randomUUID } = require('node:crypto');
const { WebSocket } = require('ws');
const { requireAccess } = require('./local-access');
const { sharingOrigin } = require('./workspace-mail');
const { endpoint, maxPayload, actions, events, transportInput } = require('./workspace-sharing');

const unavailable = 'The workspace host is offline or unreachable. Check the address and try again.';

class Connection {
  constructor(origin, notify, disconnected) {
    this.origin = origin;
    this.notify = notify;
    this.disconnected = disconnected;
    this.pending = new Map();
    this.serial = 0;
  }

  async connect() {
    const address = new URL(endpoint, this.origin);
    address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = this.socket = new WebSocket(address, {
      maxPayload, perMessageDeflate: false, handshakeTimeout: 6500, followRedirects: false
    });
    socket.on('error', () => this.close());
    socket.on('close', () => this.close());
    socket.on('ping', () => this.watch());
    socket.on('message', raw => {
      try {
        const message = JSON.parse(raw);
        if (events.has(message.event)) return this.notify(message);
        const wait = this.pending.get(message.id);
        if (!wait) return;
        clearTimeout(wait.timer);
        this.pending.delete(message.id);
        if (message.error) wait.reject(new Error(String(message.error).slice(0, 400)));
        else wait.resolve(message.result);
      } catch { this.close(); }
    });
    await new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('close', () => reject(new Error(unavailable)));
    });
    this.watch();
  }

  watch() {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.close(), 50000);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.watchdog);
    this.socket?.terminate();
    for (const wait of this.pending.values()) {
      clearTimeout(wait.timer);
      wait.reject(new Error(unavailable));
    }
    this.pending.clear();
    this.disconnected();
  }

  call(action, input, teamId) {
    return new Promise((resolve, reject) => {
      requireAccess(this.socket.readyState === WebSocket.OPEN, unavailable);
      const id = ++this.serial;
      const message = JSON.stringify({ id, action, input, teamId });
      requireAccess(Buffer.byteLength(message) <= maxPayload, 'This request is too large for a shared workspace.');
      const timer = setTimeout(() => this.close(), action === 'resume' ? 7000 : 90000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(message);
    });
  }
}

// Each window owns its own sockets. The host never receives local credentials,
// uid, last workspace, or the names of the user's other workspace providers.
class SharedDesktop {
  constructor(ipc, host) {
    this.ipc = ipc;
    this.host = host;
    this.service = ipc.service;
    this.db = this.service.db;
    this.windows = new Map();
    this.db.exec('CREATE TABLE IF NOT EXISTS workspace_links (id TEXT PRIMARY KEY, uid TEXT REFERENCES accounts(uid),' +
      'origin TEXT, secret BLOB, UNIQUE(uid, origin))');
  }

  release(client) {
    const state = this.windows.get(client);
    this.windows.delete(client);
    if (!state) return;
    for (const link of state.links.values()) link.socket?.close();
    for (const socket of state.connecting) socket.close();
  }

  reconcile() {
    if (this.host.server && !this.host.configuring && !this.db.prepare('SELECT 1 FROM published_teams').get())
      this.host.close();
    for (const [client, state] of this.windows)
      if (this.service.sessions.get(client) !== state.session) this.release(client);
  }

  state(client) {
    const { session, user } = this.service.context(client);
    if (this.windows.get(client)?.session !== session) {
      this.release(client);
      this.windows.set(client, { client, user, session, links: new Map(), connecting: new Set() });
    }
    return this.windows.get(client);
  }

  current(state) {
    return this.windows.get(state.client) === state && state.session === this.service.sessions.get(state.client);
  }

  signal(state) {
    if (this.current(state) && !state.client.isDestroyed()) state.client.send('local:changed');
  }

  update(state, link, directory) {
    requireAccess(this.current(state) && state.links.get(link.origin) === link && !link.socket.closed);
    requireAccess(Array.isArray(directory?.teams) && Array.isArray(directory?.invites) &&
      [...directory.teams.map(t => t.id), ...directory.invites.map(i => i.teamId)]
        .every(id => typeof id === 'string' && /^[\w-]{1,128}$/.test(id)));
    link.directory = directory;
    if (state.active === link && !state.switching && link.selected !== directory.activeTeam?.id) {
      state.active = null;
      state.session.remoteId = '';
    }
  }

  event(state, link, message) {
    if (!this.current(state) || state.links.get(link.origin) !== link) return;
    if (message.event === 'local:changed') {
      link.socket.call('directory').then(directory => {
        this.update(state, link, directory);
        this.signal(state);
      }).catch(() => link.socket.close());
    } else if (state.active === link && link.selected === message.teamId && !state.switching &&
        !state.client.isDestroyed()) {
      state.client.send(message.event, message.event === 'local:presence'
        ? this.mapPeople(state, link, message.data) : message.data);
    }
  }

  mapPeople(state, link, people) {
    return people.map(item => item.uid === link.directory.uid ? { ...item, uid: state.user.uid } : item);
  }

  async connect(state, record, mode, code) {
    const { origin, id } = record;
    const link = { origin, id };
    const socket = link.socket = new Connection(origin, message => this.event(state, link, message), () => {
      if (!this.current(state) || state.links.get(origin) !== link) return;
      link.directory = null;
      if (state.active === link) {
        state.active = null;
        state.session.remoteId = '';
      }
      this.signal(state);
    });
    state.connecting.add(socket);
    try {
      await socket.connect();
      const { email, displayName } = state.session.account();
      const input = mode === 'resume' ? { email, token: state.session.vault.decryptString(Buffer.from(record.secret)) }
        : mode === 'code' ? { email } : { email, code, name: displayName };
      const result = await socket.call(mode, input);
      requireAccess(this.current(state) && !socket.closed);
      if (mode === 'code') return true;
      const old = state.links.get(origin);
      requireAccess(!old || state.active !== old, 'Switch to a local workspace before relinking.');
      if (mode === 'link') {
        requireAccess(typeof result.token === 'string' && result.token.length === 43);
        const encrypted = state.session.vault.encryptString(result.token);
        this.db.prepare('INSERT INTO workspace_links VALUES(?,?,?,?) ON CONFLICT(uid, origin) DO UPDATE SET secret=excluded.secret')
          .run(id, state.user.uid, origin, encrypted);
      }
      state.links.set(origin, link);
      old?.socket?.close();
      this.update(state, link, result.directory);
      return true;
    } finally {
      state.connecting.delete(socket);
      if (state.links.get(origin) !== link) socket.close();
    }
  }

  async restore(client) {
    const state = this.state(client);
    const records = this.db.prepare('SELECT * FROM workspace_links WHERE uid=?').all(state.user.uid);
    await Promise.all(records.map(async record => {
      if (state.links.get(record.origin)?.directory) return;
      state.links.set(record.origin, { origin: record.origin, id: record.id });
      try { await this.connect(state, record, 'resume'); }
      catch (error) {
        const link = state.links.get(record.origin);
        if (!link?.directory) link.error = error.message === 'Link this computer again.' ? error.message : unavailable;
      }
    }));
    requireAccess(this.current(state));
    return this.merge(state);
  }

  merge(state, local = this.service.snapshot(state.client)) {
    const teams = [...local.teams];
    const invites = [...local.invites];
    const linkedHosts = [];
    for (const link of state.links.values()) {
      const { directory, origin } = link;
      linkedHosts.push({ origin, online: Boolean(directory), error: link.error });
      if (!directory) continue;
      for (const t of directory.teams) {
        teams.push({ ...t, id: link.id + '/' + t.id, uid: state.user.uid, remote: true, origin });
      }
      for (const i of directory.invites) {
        invites.push({ ...i, id: link.id + '/' + i.id, teamId: link.id + '/' + i.teamId,
          remote: true, origin, requiresCode: false });
      }
    }
    const last = state.session.account().lastTeamId;
    const lastTeamId = teams.some(team => team.id === last) ? last : '';
    if (lastTeamId) teams.sort((a, b) => Number(b.id === lastTeamId) - Number(a.id === lastTeamId));
    const result = { ...local, teams, invites, lastTeamId, linkedHosts };
    if (!state.active) return result;
    const { directory, selected } = state.active;
    const activeTeamId = state.session.remoteId;
    const activeTeam = teams.find(team => team.id === activeTeamId);
    requireAccess(activeTeam && selected === directory.activeTeam.id, 'Choose an available workspace.');
    return { ...result, activeTeam, activeTeamId, unlocked: true,
      people: this.mapPeople(state, state.active, directory.people), members: this.mapPeople(state, state.active, directory.members),
      permissionCatalog: local.permissionCatalog.filter(item => directory.permissionKeys.includes(item.key)),
      teamInvites: directory.teamInvites.map(i => ({ ...i, teamId: activeTeamId, code: '', canShare: false })),
      preferences: directory.preferences };
  }

  async select(state, channel, input, local) {
    requireAccess(!state.switching, 'A workspace switch is already in progress.');
    state.switching = true;
    const previous = state.active;
    try {
      const id = channel === 'teams:switch' ? input : channel === 'teams:acceptInvite' ? input.teamId : '';
      const [prefix, remoteId] = String(id).split('/');
      const link = remoteId && [...state.links.values()].find(item => item.id === prefix);
      if (link) {
        requireAccess(link.directory && id === prefix + '/' + remoteId, unavailable);
        const accept = channel === 'teams:acceptInvite';
        const invitation = accept && link.directory.invites.find(i => i.teamId === remoteId && prefix + '/' + i.id === input.inviteId);
        if (accept) requireAccess(invitation);
        const directory = await link.socket.call(accept ? 'accept' : 'select', { inviteId: invitation?.id }, remoteId);
        this.update(state, link, directory);
        requireAccess(directory.activeTeam?.id === remoteId && directory.teams.some(team => team.id === remoteId));
        this.ipc.registry.stopClient(state.client);
        this.ipc.platform.cleanup(state.client);
        state.session.activeId = '';
        state.session.remoteId = id;
        state.active = link;
        link.selected = remoteId;
        this.db.prepare('UPDATE accounts SET lastTeamId=? WHERE uid=?').run(id, state.user.uid);
        this.service.notify(state.client, '');
      } else {
        await local();
        requireAccess(this.current(state));
        this.ipc.registry.stopClient(state.client);
        state.session.remoteId = '';
        state.active = null;
      }
      if (previous && previous !== link) {
        const old = previous.selected;
        previous.selected = '';
        previous.socket.call('leave', null, old).catch(() => previous.socket.close());
      }
      return this.merge(state);
    } finally { state.switching = false; }
  }

  async manage(state, channel, input) {
    if (channel === 'sharing:member') {
      await this.host.memberAccess(state.client, input);
      return this.merge(state);
    }
    if (channel === 'sharing:toggle') {
      await this.host.toggle(state.client, input);
      return this.merge(state);
    }
    if (channel === 'sharing:retry') return this.restore(state.client);
    if (channel === 'sharing:resend') return this.merge(state, this.host.resend(state.client, input));
    const origin = sharingOrigin(input.origin);
    const known = state.links.get(origin);
    if (channel === 'sharing:forget') {
      requireAccess(known && known !== state.active, 'Switch to another workspace first.');
      if (known.directory) await known.socket.call('unlink');
      known.socket?.close();
      state.links.delete(origin);
      this.db.prepare('DELETE FROM workspace_links WHERE uid=? AND origin=?').run(state.user.uid, origin);
    } else {
      requireAccess(channel === 'sharing:code' || channel === 'sharing:link');
      requireAccess(!known?.directory, 'This computer is already linked. Check your pending invitations.');
      requireAccess(known || state.links.size < 30, 'Remove an unused workspace address first.');
      await this.connect(state, { id: known?.id || randomUUID(), origin }, channel.slice(8), String(input.code || '').trim());
      if (channel === 'sharing:code') return true;
    }
    return this.merge(state);
  }

  async remote(state, action, input) {
    const link = state.active;
    const remoteId = link.selected;
    if (action.startsWith('teams:') || action === 'workspace:preferences:set' || action === 'sharing:resend') {
      requireAccess(input.teamId === state.session.remoteId);
      input = { ...input, teamId: remoteId };
      delete input.password;
    }
    const result = await link.socket.call(action, transportInput(action, input), remoteId);
    requireAccess(state.active === link && link.selected === remoteId && this.current(state), 'Workspace changed.');
    if (action.startsWith('teams:') || action === 'sharing:resend') {
      this.update(state, link, result);
      return this.merge(state);
    }
    if (action === 'projects:list') result.workspaceAccess = { ...result.workspaceAccess, uid: state.user.uid };
    if (action === 'local:presence') return this.mapPeople(state, link, result);
    return result;
  }

  dispatch(client, channel, args, legacy) {
    const local = () => this.ipc.dispatch(client, channel, args, legacy);
    const [input] = args;
    if (channel === 'auth:logout') this.release(client);
    if (['auth:login', 'auth:register', 'auth:changePassword', 'auth:updateProfile'].includes(channel)) {
      return local().then(async result => {
        if (!result.session.mustChangePassword) result.teams = await this.restore(client);
        return result;
      });
    }
    if (['setup:get', 'auth:session'].includes(channel)) {
      const result = local();
      if (result.session && !result.session.mustChangePassword) result.teams = this.merge(this.state(client), result.teams);
      return result;
    }
    if (!this.service.sessions.has(client) || channel.endsWith('-sync') || channel === 'auth:logout') return local();
    const state = this.state(client);
    if (channel === 'teams:list') return this.merge(state);
    if (channel === 'teams:incomingInvites') return { uid: state.user.uid, invites: this.merge(state).invites };
    if (['teams:switch', 'teams:create', 'teams:acceptInvite'].includes(channel))
      return this.select(state, channel, input, local);
    if (channel.startsWith('sharing:') && !(state.active && channel === 'sharing:resend'))
      return this.manage(state, channel, input);
    if (!state.active) {
      const result = local();
      if (channel.startsWith('teams:') && channel !== 'teams:composeInvite')
        return Promise.resolve(result).then(snapshot => this.merge(state, snapshot));
      return result;
    }
    if (channel === 'terminal:input:send') {
      if (!state.switching) this.remote(state, 'terminal:input', input).catch(() => {});
      return;
    }
    if (actions.has(channel)) {
      requireAccess(!state.switching, 'Workspace changed.');
      return this.remote(state, channel, input);
    }
    if (channel === 'local:list') return { path: '', parentPath: '', items: [] };
    if (channel === 'project-local-settings:get') return { ftpLocalPath: '' };
    if (channel === 'project-local-settings:set') return true;
    if (channel === 'network:vpn-profiles:list') return [];
    if (['theme:set', 'local:window', 'app:metadata', 'app:update-state',
      'app:open-external-url', 'ui:confirm-response', 'setup:setMode'].includes(channel)) return local();
    throw new Error('This operation requires the hosting computer.');
  }
}

module.exports = { SharedDesktop };
