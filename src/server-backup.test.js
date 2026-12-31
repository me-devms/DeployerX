const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const { accessHarness, mainFunction } = require('./workspace-access-test-helpers');

test('loading and editing local servers keeps legacy records private and unchanged', async () => {
  const legacy = [{ id: 'old', commands: ['private command'] }];
  const project = { id: 'a', name: 'API', commands: ['uptime'] };
  let contents = JSON.stringify({ projects: [project], templates: legacy });
  const { context, call } = accessHarness({
    readSettings: async () => ({ mode: 'offline' }),
    ensureStore: async () => {},
    getStorePath: () => 'local.json',
    normalizeStoredProject: item => item,
    fs: {
      readFile: async () => contents,
      writeFile: async (_path, next) => { contents = next; }
    }
  });
  for (const name of ['readStore', 'writeStore', 'readCurrentStore']) vm.runInContext(mainFunction(name), context);
  const listed = await call('projects:list');
  assert.deepEqual(structuredClone(listed), { projects: [project], workspaceAccess: null });
  await call('projects:save', { ...listed.projects[0], name: 'Renamed' });
  const store = JSON.parse(contents);
  assert.deepEqual(store.templates, legacy);
  assert.equal(store.projects[0].name, 'Renamed');
  assert.deepEqual(store.projects[0].commands, project.commands);
});

function backupFixture({ cloud = false, replace = false } = {}) {
  const server = { id: 'a', name: 'API', commands: ['uptime'], variables: { region: 'east' } };
  const local = { projects: [server, { id: 'b', name: 'Worker' }], templates: [{ id: 'keep', name: 'Existing' }] };
  const writes = [];
  const identity = value => value;
  const context = vm.createContext({
    ensureActiveWorkspacePermission: async () => cloud ? { role: 'owner' } : null,
    ensureWorkspaceServerAllowed: () => {},
    ensureActiveTeamUnlocked: async () => 'workspace',
    readStore: async () => structuredClone(local),
    writeStore: async data => Object.assign(local, structuredClone(data)),
    listCollection: async path => {
      assert.equal(path.join('/'), 'teams/workspace/projects');
      return [server];
    },
    patchDoc: async path => writes.push(['save', path.join('/')]),
    deleteDoc: async path => writes.push(['delete', path.join('/')]),
    prepareCloudProjectForSave: identity, prepareCloudProjectForRead: identity,
    canReadWorkspaceProjectSecrets: () => true,
    normalizeProjectProxy: identity, normalizeProjectSsh: identity, normalizeProjectFtp: identity,
    requestInAppConfirmation: async ({ message }) => {
      assert.match(message, /duplicate server name/);
      return replace;
    },
    mainWindow: null,
    path: require('node:path'),
    nowIso: () => '2026-01-01T00:00:00Z',
    dialog: {
      showSaveDialog: async () => ({ filePath: 'backup.json' }),
      showOpenDialog: async () => ({ filePaths: ['backup.json'] })
    },
    fs: {
      writeFile: async (_file, data) => { context.file = JSON.parse(data); },
      readFile: async () => JSON.stringify(context.file)
    }
  });
  for (const name of [
    'exportServerFile', 'importServerFile', 'importLocalServers', 'writeCloudProjects',
    'readCloudStoreForMember', 'readCloudStore', 'readProjectImportFile', 'normalizeProjectImport',
    'mergeImportsByName', 'importNameKey', 'duplicateNames', 'shouldReplaceDuplicateNames'
  ]) vm.runInContext(mainFunction(name), context);
  return { context, local, writes };
}

test('backups and selected server exports include server commands without template records', async () => {
  const { context, local } = backupFixture();
  const result = await context.exportServerFile('account');
  assert.equal(result.projectCount, 2);
  assert.equal('templateCount' in result, false);
  assert.deepEqual(context.file.projects, local.projects);
  assert.equal('templates' in context.file, false);
  await context.exportServerFile('projects', ['a']);
  assert.deepEqual(context.file.projects, [local.projects[0]]);
  assert.equal('templates' in context.file, false);
});

test('account exports respect workspace server access and redaction', async () => {
  const { context } = backupFixture({ cloud: true });
  context.ensureActiveWorkspacePermission = async permission => {
    assert.equal(permission, 'server.view');
    return { role: 'member', serverIds: ['b'] };
  };
  context.listCollection = () => assert.fail('A restricted backup must not list collections');
  context.getDoc = async path => ({ id: path.at(-1), name: 'Worker', secret: 'private' });
  context.canReadWorkspaceProjectSecrets = () => false;
  context.redactWorkspaceProjectSecrets = ({ id, name }) => ({ id, name });
  await context.exportServerFile('account');
  assert.deepEqual(context.file.projects, [{ id: 'b', name: 'Worker' }]);
});

test('restoring an older backup ignores embedded templates and keeps existing ones intact', async () => {
  const { context, local } = backupFixture();
  const original = structuredClone(local.templates);
  context.file = {
    projects: [{ id: 'old', name: 'API' }, { id: 'c', name: 'Cache', commands: ['uptime'] }],
    templates: [{ id: 'keep', name: 'Replacement', commands: ['ignored'] }]
  };
  const result = await context.importServerFile('account');
  assert.equal(result.projectCount, 1);
  assert.equal(result.skippedProjectDuplicateCount, 1);
  assert.deepEqual(local.projects[0].commands, ['uptime']);
  assert.deepEqual(local.templates, original);
  assert.doesNotMatch(JSON.stringify(result), /template/i);
});

test('host export can omit group names without changing stored hosts or account backups', async () => {
  const { context, local } = backupFixture();
  local.projects[0].group = 'Production';
  await context.exportServerFile('projects', ['a'], false);
  assert.equal(context.file.projects.length, 1);
  assert.equal('group' in context.file.projects[0], false);
  assert.equal(local.projects[0].group, 'Production');
  await context.exportServerFile('projects', ['a']);
  assert.equal(context.file.projects[0].group, 'Production');
  await context.exportServerFile('account', undefined, false);
  assert.equal(context.file.projects[0].group, 'Production');
});

test('host import reviews names and addresses before writing and does not preview credentials', async () => {
  const { context, local } = backupFixture();
  context.file = { projects: [{ id: 'x', name: 'Cache', group: 'Sandbox', ssh: { host: 'cache.test', password: 'secret' } }] };
  const original = structuredClone(local);
  let approve = false;
  context.requestInAppConfirmation = async ({ importPreview }) => {
    assert.deepEqual(local, original);
    assert.deepEqual(structuredClone(importPreview), {
      file: 'backup.json', groups: 1, hosts: [{ name: 'Cache', address: 'cache.test' }]
    });
    return approve;
  };
  assert.equal((await context.importServerFile('projects')).canceled, true);
  assert.deepEqual(local, original);
  approve = true;
  assert.equal((await context.importServerFile('projects')).count, 1);
  assert.equal(local.projects.find(item => item.id === 'x').ssh.password, 'secret');
});

test('changing workspaces during import review cancels the write', async () => {
  const { context, writes } = backupFixture({ cloud: true });
  context.file = { projects: [{ name: 'Cache' }] };
  context.requestInAppConfirmation = async () => {
    context.ensureActiveTeamUnlocked = async () => 'other';
    return true;
  };
  await assert.rejects(context.importServerFile('projects'), /workspace changed/);
  assert.deepEqual(writes, []);
});

test('files containing only templates do not change the server store', async () => {
  const { context, local } = backupFixture();
  const original = structuredClone(local);
  for (const type of ['account', 'projects']) {
    context.file = { type: 'command-templates', templates: [{ name: 'Legacy' }] };
    await assert.rejects(context.importServerFile(type), /No hosts were found in that file/);
    context.file.projects = [];
    await assert.rejects(context.importServerFile(type), /No hosts were found in that file/);
  }
  assert.deepEqual(local, original);
});

test('cloud backup, restore and local import touch only server records', async () => {
  const { context, writes } = backupFixture({ cloud: true, replace: true });
  await context.exportServerFile('account');
  assert.equal('templates' in context.file, false);
  context.file = { projects: [{ id: 'new', name: 'API' }], templates: [{ id: 'legacy' }] };
  const result = await context.importServerFile('account');
  assert.equal(result.replacedProjectDuplicateCount, 1);
  assert.deepEqual(writes, [['save', 'teams/workspace/projects/new'], ['delete', 'teams/workspace/projects/a']]);
  writes.length = 0;
  assert.equal((await context.importLocalServers()).projectCount, 2);
  assert.deepEqual(writes, [['save', 'teams/workspace/projects/a'], ['save', 'teams/workspace/projects/b']]);
});
