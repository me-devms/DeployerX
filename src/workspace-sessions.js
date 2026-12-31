const { allowed, requireAccess } = require('./local-access');

const starts = {
  terminal: 'server.terminal.open', ftp: 'server.files.read', 'server-monitoring': 'server.monitor',
  rdp: 'server.desktop', vnc: 'server.desktop', command: 'server.command.execute'
};
function filePermission(action) {
  if (action === 'delete') return 'server.files.delete';
  if (['upload', 'mkdir', 'rename', 'write-file'].includes(action)) return 'server.files.write';
  if (['home-directory', 'list-directory', 'read-file', 'download', 'download-to-directory', 'open-with', 'list', 'open'].includes(action))
    return 'server.files.read';
}

// The registry is also the presence source. No renderer can publish an identity,
// claim another window's session, or send terminal text to a peer.
class WorkspaceSessions {
  constructor(workspaces, close, now = Date.now) {
    this.workspaces = workspaces;
    this.close = close;
    this.now = now;
    this.links = new Map();
  }

  open(client, kind, id, projectId) {
    requireAccess(typeof id === 'string' && /^[\w-]{1,180}$/.test(id) && !this.links.has(id), 'Invalid or duplicate session.');
    requireAccess(typeof projectId === 'string' && projectId);
    const { team, actor, project } = this.workspaces.authorize(client, starts[kind], projectId);
    const link = { client, id, kind, projectId, teamId: team.id, uid: actor.uid, activity: '', connected: false };
    if (kind === 'terminal' || kind === 'ftp') {
      link.files = ['server.files.read', 'server.files.write', 'server.files.delete'].filter(key => allowed(actor, key, projectId));
    }
    this.links.set(id, link);
    return { project, link };
  }

  check(client, kind, id, action) {
    const link = this.links.get(id);
    requireAccess(link && client === link.client && link.kind === kind, 'This session is unavailable.');
    const { team, actor } = this.workspaces.context(client);
    requireAccess(team?.id === link.teamId && actor.uid === link.uid && allowed(actor, starts[kind], link.projectId));
    const permission = filePermission(action);
    if (permission) requireAccess(allowed(actor, permission, link.projectId));
    return link;
  }

  release(link) {
    if (!link || this.links.get(link.id) !== link) return;
    clearTimeout(link.timer);
    this.links.delete(link.id);
    if (link.connected) this.publish();
  }

  stop(link) {
    if (this.links.get(link.id) !== link) return;
    // Deliver the transport's final event to its owner before dropping the route.
    try { this.close(link); } finally { this.release(link); }
  }

  stopClient(client) {
    for (const link of this.links.values()) if (link.client === client) this.stop(link);
  }

  reconcile(from, affected) {
    for (const link of this.links.values()) {
      try {
        requireAccess(this.workspaces.canContinue(link));
        this.check(link.client, link.kind, link.id);
        if (link.files) {
          const { actor } = this.workspaces.context(link.client);
          requireAccess(link.files.every(key => allowed(actor, key, link.projectId)));
        }
        if (link.kind === 'command') {
          const { actor, project } = this.workspaces.authorize(link.client, starts.command, link.projectId);
          requireAccess(project.commands.includes(link.command) && !actor.blockedCommands.includes(link.command.trim()));
        }
      } catch {
        this.stop(link);
      }
    }
    for (const [client] of this.workspaces.sessions) {
      if (client !== from && !client.isDestroyed() && (!affected || affected.has(client))) client.send('local:changed');
    }
    this.publish();
  }

  connected(link) {
    if (this.links.get(link.id) !== link) return;
    link.connected = true;
    if (link.kind === 'command') link.activity = 'executing';
    this.publish();
  }

  input(link, text) {
    if (!link.connected || link.kind !== 'terminal' || typeof text !== 'string' || !text) return;
    const next = /[\r\n]/.test(text) ? 'executing' : 'typing';
    const changed = link.activity !== next;
    link.activity = next;
    link.until = this.now() + (next === 'typing' ? 1800 : link.tracksPrompt ? 120000 : 4500);
    clearTimeout(link.timer);
    link.timer = setTimeout(() => this.idle(link), link.until - this.now());
    link.timer.unref?.();
    if (changed) this.publish();
  }

  idle(link) {
    if (!link.activity || this.links.get(link.id) !== link || link.kind !== 'terminal') return;
    clearTimeout(link.timer);
    link.activity = '';
    this.publish();
  }

  presence(client) {
    const { session, actor } = this.workspaces.context(client, true);
    const people = new Map();
    for (const link of this.links.values()) {
      if (!link.connected || !['terminal', 'command'].includes(link.kind) ||
          link.teamId !== session.teamId || !allowed(actor, 'server.view', link.projectId)) continue;
      const key = JSON.stringify([link.projectId, link.uid]);
      const user = this.workspaces.profile(link.uid);
      const person = people.get(key) || { projectId: link.projectId, uid: user.uid, displayName: user.displayName,
        activity: '', connections: 0 };
      person.connections++;
      if (link.activity && person.activity !== 'executing') person.activity = link.activity;
      people.set(key, person);
    }
    return [...people.values()];
  }

  publish() {
    for (const [client, session] of this.workspaces.sessions) {
      if (client.lanTeamId && session.activeId !== client.lanTeamId) continue;
      if (!session.remoteId && !client.isDestroyed()) client.send('local:presence', this.presence(client));
    }
  }
}

module.exports = { WorkspaceSessions, filePermission };
