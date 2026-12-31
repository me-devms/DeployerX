const { randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { allowed, requireAccess, connectionFor, fileConnectionFor } = require('./local-access');
const { filePermission } = require('./workspace-sessions');

const publicChannels = new Set(['theme:get-sync', 'app:metadata', 'app:update-state', 'app:open-external-url']);
const sessionKinds = ['terminal', 'ftp', 'server-monitoring'];
const interactive = new Set(['input', 'input:send', 'resize', 'stop', 'disconnect', 'pause', 'upload-cancel']);

// Guest file transfers stay inside a private directory. Local launchers, native
// pickers, clipboard files and arbitrary OS paths belong to the device owner.
function transferPath(root, value) {
  const target = path.resolve(value || root);
  const relative = path.relative(root, target);
  requireAccess(!path.isAbsolute(relative) && !relative.startsWith('..') && !relative.includes(':'),
    'Local files are limited to your transfer folder.');
  let current = root;
  for (const piece of ['', ...relative.split(path.sep)]) {
    current = path.join(current, piece);
    if (fs.existsSync(current)) requireAccess(!fs.lstatSync(current).isSymbolicLink());
  }
  return target;
}

function restrictTransfer(root, payload, action) {
  // Validate the exact field consumed by the corresponding transport.
  const key = action === 'download-to-directory' ? 'localDirectory' : 'localPath';
  requireAccess(typeof payload[key] === 'string' && payload[key]);
  payload[key] = transferPath(root, payload[key]);
  if (key === 'localDirectory') {
    requireAccess(typeof payload.entry?.path === 'string');
    const name = path.posix.basename(payload.entry.path);
    requireAccess(name && !/[\\:]/.test(name) && !/^[. ]+$/.test(name));
    transferPath(root, path.join(payload[key], name));
  } else {
    requireAccess(payload[key] !== root, 'Choose a file or folder inside your transfer folder.');
  }
}

class LocalIpc {
  constructor(service, registry, platform) {
    this.service = service;
    this.registry = registry;
    this.platform = platform;
  }

  logout(client) {
    this.service.busy.delete(client);
    this.registry.stopClient(client);
    this.service.sessions.get(client)?.logout();
    this.service.sessions.delete(client);
    this.platform.cleanup(client);
  }

  // Dispatch every channel here in protected mode, including send/sendSync.
  // A new legacy channel is inaccessible until explicitly classified.
  dispatch(client, channel, args, legacy) {
    const [input = {}] = args;
    const { service, registry, platform } = this;
    const primary = platform.primary(client);
    if (publicChannels.has(channel)) return legacy();
    if (channel === 'setup:get' || (channel === 'setup:setMode' && input === 'offline')) {
      return { setupComplete: true, mode: 'local', primary, ...service.auth(client) };
    }
    if (channel === 'auth:login' || channel === 'auth:register') {
      return service.authenticate(client, channel.split(':')[1], input);
    }
    if (channel === 'auth:session') return service.auth(client);
    if (channel === 'auth:logout') {
      this.logout(client);
      return true;
    }
    if (channel === 'auth:changePassword') return service.updateProfile(client, input, true);
    if (channel === 'teams:list') return service.snapshot(client);
    // xterm can finish a layout after a forced disconnect. Never forward it
    // to another window, including one using the same client-side identifier.
    if (channel === 'terminal:resize' && registry.links.get(input.sessionId)?.client !== client) return false;

    const { user, team, actor } = service.context(client);
    if (channel === 'auth:updateProfile') return service.updateProfile(client, input);
    if (channel === 'workspace:preferences:set') {
      requireAccess(actor && input.teamId === team.id);
      return service.sessions.get(client).savePreference(input);
    }
    if (channel === 'teams:incomingInvites') return { uid: user.uid, invites: service.snapshot(client).invites };
    if (channel === 'teams:composeInvite') {
      requireAccess(team && team.id === input.teamId && allowed(actor, 'members.invite'));
      const invite = service.snapshot(client).teamInvites.find(item => item.id === input.inviteId);
      requireAccess(invite && invite.canShare, 'This invitation is no longer available.');
      const subject = 'Invitation to ' + team.name + ' on DeployerX';
      const body = [
        'You have been invited to ' + team.name + ' as ' + invite.role + '.',
        'In DeployerX, sign in as ' + invite.email + ' on the sharing computer or choose Join on LAN and paste the private link from the owner.',
        invite.code ? 'Enter this one-time code under Workspace invitations or when creating your account: ' + invite.code
          : 'Choose Accept under Workspace invitations.'
      ].join('\r\n');
      const address = encodeURIComponent(invite.email).replace('%40', '@');
      return platform.composeEmail('mailto:' + address + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body));
    }
    if (channel.startsWith('teams:')) {
      const operation = service.manage(client, channel.slice(6), input);
      if (['teams:create', 'teams:switch', 'teams:delete', 'teams:acceptInvite'].includes(channel)) {
        return operation.then(snapshot => {
          platform.cleanup(client);
          return snapshot;
        });
      }
      return operation;
    }
    if (channel === 'local:window') return platform.newWindow();
    if (channel === 'local:presence') return registry.presence(client);
    if (channel === 'projects:list') return service.list(client);
    if (channel === 'projects:save') return service.save(client, input);
    if (channel === 'projects:delete') return service.remove(client, input);
    if (channel === 'emergency:stop') {
      registry.stopClient(client);
      if (primary && service.deviceOwner(client) && actor?.role === 'owner') platform.stopMcpSshSessions?.();
      return true;
    }
    if (channel === 'theme:set') return primary && service.deviceOwner(client) ? legacy() : true;
    if (channel === 'clipboard:read-sync' || channel === 'clipboard:write-sync') return legacy();

    const owner = primary && service.deviceOwner(client);
    if (owner && channel === 'setup:setMode' && input === 'cloud') return platform.cloud(client);
    if (owner && ['app:update-check', 'app:update-download', 'app:update-open-releases', 'app:update-install', 'ui:confirm-response'].includes(channel)) return legacy();
    requireAccess(actor, 'Choose a workspace.');
    if (owner && actor.role === 'owner') {
      if (['projects:export', 'projects:import', 'account:export', 'account:import'].includes(channel))
        return platform.backup(client, channel, args);
      if (channel.startsWith('mcp-integration:')) return legacy();
    }
    if (channel === 'workspace:commands:validate' || channel === 'workspace:commands:run') {
      const { project } = service.authorize(client, 'server.command.execute', input.projectId);
      const commands = channel.endsWith(':run') ? [input.command] : input.commands;
      requireAccess(Array.isArray(commands) && commands.length && commands.every(command =>
        typeof command === 'string' && project.commands.includes(command) && !actor.blockedCommands.includes(command.trim())),
        'Choose an allowed saved command on this host.');
      if (channel.endsWith(':validate')) return true;
      const { link } = registry.open(client, 'command', randomUUID(), project.id);
      link.command = input.command;
      return platform.command(link, project, input.command).finally(() => registry.release(link));
    }
    const [kind, action] = channel.split(':');
    if (['vnc', 'rdp'].includes(kind)) {
      requireAccess(primary, 'Open remote desktops in the main window.');
      if (action === 'start') {
        const { project } = service.authorize(client, 'server.desktop', input.projectId);
        requireAccess(project.serverType === kind && project[kind]?.host);
        return platform.desktop(client, kind, project);
      }
      const desktop = platform.desktopId(kind);
      registry.check(client, kind, desktop);
      if (action === 'stop') requireAccess(input === desktop);
      if (action.startsWith('file') || ['clipboard-files', 'download-open'].includes(action)) requireAccess(owner);
      return legacy();
    }
    if (channel === 'server-monitoring:fullscreen') {
      requireAccess(primary && allowed(actor, 'server.monitor'));
      return legacy();
    }
    if (['terminal:start', 'ftp:connect', 'server-monitoring:start'].includes(channel)) {
      const id = input.sessionId || randomUUID();
      const { project, link } = registry.open(client, kind, id, input.project?.id);
      try {
        const saved = kind === 'ftp' ? fileConnectionFor(project, input)
          : connectionFor(project, 'ssh', input.sshUserId || input.project?.ssh?.defaultUserId);
        return Promise.resolve(platform.start(link, saved, input)).then(result => {
          requireAccess(registry.links.get(id) === link, 'Connection was closed.');
          return result;
        }).catch(error => {
          registry.release(link);
          throw error;
        });
      } catch (error) {
        registry.release(link);
        throw error;
      }
    }
    if (channel === 'ftp:cancel-transfer') return legacy(); // transfer manager checks the sender
    if (sessionKinds.includes(kind)) {
      const id = typeof input === 'string' ? input : input.sessionId;
      if (['disconnect', 'stop'].includes(action) && !registry.links.has(id)) return false;
      const link = registry.check(client, kind, id, action);
      requireAccess(interactive.has(action) || filePermission(action));
      if (action === 'input') {
        requireAccess(typeof input.input === 'string');
        registry.input(link, input.input);
      }
      if (!owner) {
        requireAccess(!['open', 'open-with'].includes(action), 'Local applications are available only to the device owner.');
        if (['upload', 'download', 'download-to-directory'].includes(action))
          restrictTransfer(platform.folder(user.uid, team.id), input, action);
      }
      if (['disconnect', 'stop'].includes(action)) {
        registry.stop(link);
        return true;
      }
      return legacy();
    }
    if (kind === 'project-local-settings') {
      service.authorize(client, 'server.files.read', input);
      return service.sessions.get(client).preference(input, action === 'get' ? undefined
        : { ftpLocalPath: action === 'delete' ? '' : String(args[1]?.ftpLocalPath || '') });
    }
    if (channel === 'network:vpn-profiles:list') return owner ? legacy() : [];
    if (kind === 'dialog') {
      requireAccess(owner, 'Use your local transfer folder or enter the value directly.');
      return legacy();
    }
    if (kind === 'local') {
      requireAccess(allowed(actor, 'server.files.read'));
      if (owner) return legacy();
      const root = platform.folder(user.uid, team.id);
      if (action === 'list') {
        requireAccess(input && typeof input === 'object');
        input.path = transferPath(root, input.path);
        args[0] = input;
        return legacy().then(result => ({ ...result, parentPath: input.path === root ? root : result.parentPath }));
      }
      requireAccess(['mkdir', 'rename', 'delete'].includes(action), 'Only the device owner can open local applications.');
      const value = action === 'mkdir' ? input.directory : input.entry?.path;
      requireAccess(typeof value === 'string' && value);
      const itemPath = transferPath(root, value);
      if (action !== 'mkdir') requireAccess(itemPath !== root);
      if (input.name) requireAccess(!/[\\/:]/.test(input.name));
      return legacy();
    }
    throw new Error('This action is unavailable for your local account.');
  }
}

module.exports = { LocalIpc, transferPath };
