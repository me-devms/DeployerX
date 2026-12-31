const {
  LOCAL_PERMISSION_CATALOG, WORKSPACE_MODULE_CATALOG, normalizeWorkspacePermissions,
  normalizeBlockedCommands, normalizeWorkspaceModules, normalizeWorkspaceServers,
  hasWorkspacePermission, hasWorkspaceServerAccess, hasWorkspaceModuleAccess, canAssignWorkspaceAccess,
  redactWorkspaceProjectSecrets
} = require('./workspace-permissions');

const keys = LOCAL_PERMISSION_CATALOG.map(item => item.key);
const management = key => key.startsWith('members.') && key !== 'members.view';
const unrestricted = ['server.terminal.open', 'server.desktop', 'server.manage', 'server.files.write', 'server.files.delete'];
const moduleFor = {
  'server.terminal.open': 'ssh', 'server.command.execute': 'ssh', 'server.monitor': 'monitoring'
};

function requireAccess(condition, message = 'You do not have permission to perform this action.') {
  if (!condition) throw new Error(message);
}

function accessFor(team, uid) {
  const row = team?.members.find(item => item.uid === uid);
  if (!row) return null;
  if (team.ownerUid === uid) return { uid, role: 'owner', permissions: keys, visibleModules: ['*'], serverIds: ['*'], blockedCommands: [] };
  return row;
}

function allowed(actor, permission, projectId) {
  if (!actor || actor.suspended || actor.mustChangePassword || !hasWorkspacePermission(actor, permission)) return false;
  if (management(permission) && actor.role === 'member') return false;
  if (!permission.startsWith('server.')) return true;
  if (projectId !== undefined && !hasWorkspaceServerAccess(actor, projectId)) return false;
  if (!hasWorkspaceModuleAccess(actor, 'hosts')) return false;
  if (moduleFor[permission] && !hasWorkspaceModuleAccess(actor, moduleFor[permission])) return false;
  return !actor.blockedCommands?.length || !unrestricted.includes(permission);
}

function grantable(actor, access) {
  return canAssignWorkspaceAccess(actor, access.role, access.permissions,
    access.visibleModules, access.serverIds, access.blockedCommands);
}

function canManage(actor, target) {
  if (!actor || actor.uid === target.uid || target.role === 'owner') return false;
  return actor.role === 'owner' || (actor.role === 'admin' && target.role === 'member' && grantable(actor, target));
}

function buildGrant(team, actor, input) {
  const role = input.role ?? 'member';
  requireAccess(['member', 'admin'].includes(role), 'Choose Member or Admin.');
  const chosen = input.permissions ?? (role === 'admin' ? keys : ['server.view']);
  requireAccess(Array.isArray(chosen) && chosen.every(key => keys.includes(key)), 'Invalid permission.');
  requireAccess(role !== 'member' || !chosen.some(management), 'Only admins can manage other users.');
  const permissions = normalizeWorkspacePermissions(role, chosen);
  if (permissions.includes('server.manage') && !permissions.includes('server.update')) permissions.push('server.update');
  if (permissions.some(key => ['server.files.write', 'server.files.delete'].includes(key)) &&
      !permissions.includes('server.files.read')) permissions.push('server.files.read');
  const ids = input.serverIds ?? (role === 'member' ? [] : ['*']);
  const modules = input.visibleModules ?? ['*'];
  requireAccess(Array.isArray(ids) && ids.every(id => id === '*' || team.projects.some(p => p.id === id)), 'Choose hosts in this workspace.');
  requireAccess(Array.isArray(modules) && modules.every(id => id === '*' || WORKSPACE_MODULE_CATALOG.some(m => m.key === id)), 'Invalid module.');
  const blockedCommands = normalizeBlockedCommands(input.blockedCommands);
  const access = {
    role, permissions: permissions.filter(key => !blockedCommands.length || !unrestricted.includes(key)),
    serverIds: normalizeWorkspaceServers(role, ids),
    visibleModules: normalizeWorkspaceModules(role, modules), blockedCommands
  };
  requireAccess(grantable(actor, access), 'You cannot grant this role, permission or scope.');
  return access;
}

// The member's serverIds are the single source of truth for both editors.
// Saving unrelated host fields never reapplies a stale member list.
function applyAssignments(team, actor, id, changes) {
  if (changes === undefined) return;
  requireAccess(allowed(actor, 'members.update') && Array.isArray(changes));
  for (const { uid, assigned } of changes) {
    const target = accessFor(team, uid);
    requireAccess(target && canManage(actor, target) && typeof assigned === 'boolean' && !target.suspended,
      'You cannot change access for this user.');
    const ids = target.serverIds.includes('*') ? team.projects.map(p => p.id) : target.serverIds;
    target.serverIds = assigned ? [...new Set([...ids, id])] : ids.filter(value => value !== id);
    requireAccess(grantable(actor, target));
  }
}

function publicProject(project, actor) {
  if (allowed(actor, 'server.manage', project.id)) return structuredClone(project);
  // Whitelist known metadata. Legacy records can carry unrelated credentials,
  // user-defined variables or old encryption payloads.
  const { id, name, group, pinned, serverType, ssh, ftp, rdp, vnc, proxy, updatedAt } = project;
  const result = redactWorkspaceProjectSecrets({ id, name, group, pinned, serverType, ssh, ftp, rdp, vnc, proxy, updatedAt });
  if (allowed(actor, 'server.command.execute', id)) {
    result.commands = project.commands.filter(cmd => !actor.blockedCommands.includes(cmd.trim()));
  }
  return result;
}

function connectionFor(project, section, selectedId) {
  const copy = structuredClone(project);
  if (selectedId) {
    const user = copy[section]?.users?.find(item => item.id === selectedId);
    requireAccess(user, 'Choose an account saved on this host.');
    Object.assign(copy[section], user, { defaultUserId: user.id });
  }
  return copy;
}

// Resolve the account against the host owner's record. Plain FTP must never
// inherit an SSH password, even when this host has both services configured.
function fileConnectionFor(project, { protocol, sshUserId, ftpUserId }) {
  const useSsh = protocol !== 'ftp' && project.ssh?.host;
  return connectionFor(project, useSsh ? 'ssh' : 'ftp', useSsh ? sshUserId : ftpUserId);
}

module.exports = { allowed, requireAccess, buildGrant, canManage, grantable, accessFor, applyAssignments, publicProject, connectionFor, fileConnectionFor };
