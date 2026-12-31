const { LanListener, LanConnection, lanInterfaces } = require('./lan-transport');
const { requireAccess } = require('./local-access');

// No network call can address native IPC directly. Even approved calls have
// to pass the same LocalIpc permission and session checks as a second window.
const operations = new Set([
  'auth:login', 'auth:register', 'auth:session', 'auth:updateProfile', 'auth:changePassword',
  'teams:list', 'teams:incomingInvites', 'teams:rename', 'teams:invite', 'teams:createUser',
  'teams:updateMember', 'teams:removeMember', 'teams:revokeInvite',
  'local:presence', 'projects:list', 'projects:save', 'projects:delete', 'workspace:preferences:set',
  'workspace:commands:validate', 'workspace:commands:run', 'emergency:stop',
  'terminal:start', 'server-monitoring:start', 'ftp:connect'
]);
const sessionActions = new Set([
  'terminal:input', 'terminal:input:send', 'terminal:resize', 'terminal:stop',
  'terminal:home-directory', 'terminal:list-directory', 'terminal:read-file', 'terminal:write-file',
  'terminal:mkdir', 'terminal:rename', 'terminal:delete',
  'server-monitoring:pause', 'server-monitoring:stop',
  'ftp:list', 'ftp:mkdir', 'ftp:rename', 'ftp:delete', 'ftp:disconnect'
]);
const events = new Set(['local:changed', 'local:presence', 'terminal:event', 'server-monitoring:event']);
const credentialCalls = new Set(['auth:login', 'auth:register', 'auth:changePassword', 'teams:createUser']);
const connectionStarts = new Set(['terminal:start', 'server-monitoring:start', 'ftp:connect', 'workspace:commands:run']);
const supported = channel => operations.has(channel) || sessionActions.has(channel);
const size = (value, fallback) => Math.min(2000, Math.max(1, Math.trunc(Number(value)) || fallback));

function requestArgs(channel, args) {
  const input = args[0];
  if (connectionStarts.has(channel) && channel !== 'workspace:commands:run') {
    // Never forward an endpoint, proxy or credential supplied by a laptop.
    return [{ sessionId: input.sessionId, project: { id: input.project?.id, ssh: { defaultUserId: input.project?.ssh?.defaultUserId } },
      sshUserId: input.sshUserId, ftpUserId: input.ftpUserId, cols: size(input.cols, 120), rows: size(input.rows, 34),
      ...(channel === 'ftp:connect' && ['ftp', 'sftp'].includes(input.protocol) ? { protocol: input.protocol } : {}),
      startupDirectory: typeof input.startupDirectory === 'string' ? input.startupDirectory : '' }];
  }
  if (channel === 'terminal:resize') {
    return [{ sessionId: input.sessionId, cols: size(input.cols, 120), rows: size(input.rows, 34) }];
  }
  if (channel === 'projects:save') {
    const { id, name, group, pinned, assignmentChanges } = input;
    requireAccess(typeof id === 'string' && id, 'Create new hosts on the sharing computer.');
    return [{ id, name, group, pinned, assignmentChanges }];
  }
  return args;
}

class LanHost {
  constructor(ipc, runSessionAction, interfaces = lanInterfaces) {
    this.ipc = ipc;
    this.runSessionAction = runSessionAction;
    this.interfaces = interfaces;
    this.peers = new Set();
    this.attempts = [];
    this.derivations = 0;
  }

  authorize(client) {
    const { actor, team } = this.ipc.service.context(client);
    requireAccess(this.ipc.platform.primary(client) && this.ipc.service.deviceOwner(client) && actor?.role === 'owner',
      'Share from the device owner’s primary window in a workspace they own.');
    return team;
  }

  status(client) {
    const team = this.authorize(client);
    const current = this.sharing;
    return {
      name: team.name, teamId: team.id, interfaces: this.interfaces().map(({ name, address }) => ({ name, address })),
      link: current?.teamId === team.id ? current.listener.link || '' : '',
      peers: [...this.peers].flatMap(peer => {
        const session = this.ipc.service.sessions.get(peer);
        if (!session || this.ipc.service.temporary(session.uid)) return [];
        return [{ name: session.account().displayName, address: peer.address }];
      })
    };
  }

  signal() {
    const owner = this.sharing?.owner;
    if (owner && !owner.isDestroyed()) owner.send('lan:changed');
  }

  async start(client, { teamId, address, port }) {
    const team = this.authorize(client);
    requireAccess(!this.sharing && team.id === teamId, 'Choose the active workspace and stop any previous share first.');
    const adapter = this.interfaces().find(entry => entry.address === address);
    requireAccess(adapter, 'Select a private network adapter on this computer.');
    requireAccess(Number.isInteger(port) && (port === 0 || (port >= 1024 && port <= 65535)), 'Choose a port from 1024 to 65535.');
    const listener = new LanListener(adapter, (...args) => {
      requireAccess(this.sharing?.listener === listener);
      return this.openPeer(...args);
    }, () => this.stop());
    this.sharing = { listener, owner: client, teamId };
    try {
      await listener.listen(port);
      requireAccess(this.sharing?.listener === listener && this.authorize(client).id === teamId);
      this.signal();
      return this.status(client);
    } catch (error) {
      if (this.sharing?.listener === listener) this.stop();
      if (error.code === 'EADDRINUSE') throw new Error('This port is already in use. Choose a different port.');
      throw error;
    }
  }

  stop() {
    if (!this.sharing) return;
    const { owner, listener } = this.sharing;
    this.sharing = null;
    for (const peer of this.peers) peer.close();
    listener.stop();
    if (!owner.isDestroyed()) owner.send('lan:changed');
  }

  reconcile() {
    if (!this.sharing) return;
    const { owner, teamId } = this.sharing;
    const sessions = this.ipc.service.sessions;
    if (owner.isDestroyed() || sessions.get(owner)?.activeId !== teamId) return this.stop();
    for (const peer of this.peers) {
      const session = sessions.get(peer);
      if (session && session.activeId !== teamId) peer.close();
    }
    this.signal();
  }

  openPeer(address, emit, disconnect) {
    const { owner, teamId } = this.sharing;
    const team = this.authorize(owner);
    requireAccess(team.id === teamId);
    const peer = {
      address, name: team.name, lanTeamId: teamId,
      isDestroyed: () => !this.peers.has(peer),
      send: (event, data) => {
        if (event === 'local:signed-out') return peer.close();
        if (!peer.isDestroyed() && events.has(event)) emit(event, data);
      },
      call: (channel, args) => this.call(peer, channel, args),
      close: () => {
        if (!this.peers.delete(peer)) return;
        clearTimeout(deadline);
        disconnect();
        this.ipc.logout(peer);
        this.signal();
      }
    };
    const deadline = setTimeout(() => {
      if (!this.ipc.service.sessions.has(peer)) peer.close();
    }, 5 * 60000);
    deadline.unref();
    this.peers.add(peer);
    return peer;
  }

  async call(peer, channel, raw) {
    const { service, registry } = this.ipc;
    requireAccess(!peer.isDestroyed() && peer.lanTeamId === this.sharing?.teamId && supported(channel));
    const signingIn = channel === 'auth:login' || channel === 'auth:register';
    if (signingIn) {
      const input = raw[0];
      requireAccess(input && typeof input.email === 'string' && typeof input.password === 'string' &&
        input.email.length <= 254 && input.password.length <= 1024 && JSON.stringify(input).length <= 8192,
        'Enter a valid account and password.');
    }
    if (!signingIn) service.context(peer, channel === 'auth:changePassword' || channel === 'auth:session');
    const args = requestArgs(channel, raw);
    if (connectionStarts.has(channel)) {
      requireAccess([...registry.links.values()].filter(l => l.client === peer).length < 24, 'Close a session before starting another.');
    }
    // Bound scrypt work across peers, including reconnects with a valid link.
    const expensive = credentialCalls.has(channel);
    if (expensive) {
      const now = Date.now();
      this.attempts = this.attempts.filter(item => now - item.time < 60000);
      requireAccess(this.derivations < 3 && this.attempts.length < 60 &&
        this.attempts.filter(item => item.address === peer.address).length < 12,
        'Too many sign-in attempts. Wait a minute and try again.');
      this.attempts.push({ address: peer.address, time: now });
      this.derivations++;
    }
    try {
      const result = await this.ipc.dispatch(peer, channel, args, () => {
        requireAccess(sessionActions.has(channel));
        return this.runSessionAction(channel, args);
      });
      if (expensive) this.signal();
      return result;
    } finally {
      if (expensive) this.derivations--;
    }
  }
}

// A guest window always stays on this adapter, even between connections.
// No failed or disconnected request can fall back to the laptop's own data.
class LanWindow {
  constructor(client, interfaces = lanInterfaces) {
    this.client = client;
    this.interfaces = interfaces;
    this.state = { online: false };
  }

  release() {
    const old = this.connection;
    this.connection = null;
    this.state = { online: false, retry: Boolean(this.link), message: this.state.message };
    old?.close();
  }

  async connect(link) {
    requireAccess(!this.connection, 'Already connecting to a workspace.');
    requireAccess(typeof link === 'string' && link.length <= 200, 'Enter a LAN link.');
    const client = this.client;
    const connection = new LanConnection((event, data) => {
      if (this.connection === connection && !client.isDestroyed() && events.has(event)) client.send(event, data);
    }, message => {
      if (this.connection !== connection) return;
      this.release();
      this.state.message = message;
      if (!client.isDestroyed()) client.send('local:signed-out');
    });
    this.connection = connection;
    try {
      const address = link || this.link;
      const state = await connection.connect(address, this.interfaces());
      requireAccess(this.connection === connection && connection.online, 'Connection closed.');
      this.link = address;
      this.state = state;
      return state;
    } catch (error) {
      if (this.connection === connection) this.release();
      throw error;
    }
  }

  dispatch(channel, args, local) {
    if (channel === 'setup:get') return { setupComplete: true, mode: 'local', primary: false, session: null, lan: this.state };
    if (channel === 'lan:connect') return this.connect(args[0]);
    if (channel === 'auth:logout') {
      this.link = '';
      this.release();
      return true;
    }
    if (['theme:get-sync', 'app:metadata', 'app:update-state', 'clipboard:read-sync', 'clipboard:write-sync'].includes(channel)) return local();
    if (channel === 'theme:set') return true;
    if (channel === 'network:vpn-profiles:list') return [];
    if (channel === 'local:list') return { path: '', parentPath: '', items: [] };
    if (channel === 'project-local-settings:get') return { ftpLocalPath: '' };
    if (channel === 'project-local-settings:set') return true;
    requireAccess(supported(channel), 'This action is available only on the sharing computer.');
    requireAccess(this.connection?.online, 'Reconnect to the LAN workspace.');
    return this.connection.call(channel, requestArgs(channel, args));
  }
}

module.exports = { LanHost, LanWindow, sessionActions };
