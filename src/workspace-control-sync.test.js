const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SHARED_CONTROL_ENTITY_TYPES,
  compareWorkspaceControlRecords,
  mergeWorkspaceControlRecord,
  projectWorkspaceControlRecord,
  workspaceControlChangeIsShared,
  workspaceControlRecordsEquivalent,
  workspaceControlDocumentId
} = require('./workspace-control-sync');

test('shares collaborative control records but excludes runtime entity types', () => {
  assert.deepEqual(SHARED_CONTROL_ENTITY_TYPES, [
    'connection'
  ]);
  assert.equal(projectWorkspaceControlRecord('run', { id: 'run-a' }), null);
  assert.equal(projectWorkspaceControlRecord('databaseTask', { id: 'task-a' }), null);
  assert.equal(projectWorkspaceControlRecord('databaseSavedQuery', { id: 'query-a' }), null);
  assert.equal(projectWorkspaceControlRecord('databaseNotebook', { id: 'notebook-a' }), null);
});

test('cloud projections remove device credentials, local paths, and runtime state', () => {
  const connection = projectWorkspaceControlRecord('connection', {
    id: 'connection-a', scope: 'device', adapterId: 'deployerx.database-manager.sqlite', endpoint: { path: 'C:\\private', host: 'server.test' },
    secretRefIds: ['secret-a'], lastTest: { state: 'ready' }
  });
  assert.deepEqual(connection.secretRefIds, []);
  assert.deepEqual(connection.endpoint, { host: 'server.test' });
  assert.equal(connection.lastTest, undefined);

  assert.equal(projectWorkspaceControlRecord('backupJob', { id: 'job-a' }), null);
});

test('remote merges retain device-local bindings already configured on this device', () => {
  const merged = mergeWorkspaceControlRecord('connection', {
    id: 'connection-a', scope: 'device', adapterId: 'deployerx.database-manager.sqlite', endpoint: { path: 'C:\\data' },
    secretRefIds: ['secret-local'], lastTest: { state: 'ready' }
  }, {
    id: 'connection-a', scope: 'device', adapterId: 'deployerx.database-manager.sqlite', endpoint: { host: 'server.test' },
    secretRefIds: [], revision: 3
  });
  assert.deepEqual(merged.secretRefIds, ['secret-local']);
  assert.deepEqual(merged.endpoint, { host: 'server.test', path: 'C:\\data' });
  assert.deepEqual(merged.lastTest, { state: 'ready' });
  assert.equal(merged.revision, 3);
});

test('record comparison and document identities are deterministic', () => {
  assert.ok(compareWorkspaceControlRecords({ updatedAt: '2026-08-12T10:00:00.000Z', revision: 1 }, { updatedAt: '2026-08-12T09:00:00.000Z', revision: 9 }) > 0);
  assert.ok(compareWorkspaceControlRecords({ updatedAt: '2026-08-12T10:00:00.000Z', revision: 2 }, { updatedAt: '2026-08-12T10:00:00.000Z', revision: 1 }) > 0);
  assert.equal(workspaceControlDocumentId('connection', 'same-id'), workspaceControlDocumentId('connection', 'same-id'));
  assert.notEqual(workspaceControlDocumentId('connection', 'same-id'), workspaceControlDocumentId('repository', 'same-id'));
});

test('runtime-only record updates do not trigger workspace writes', () => {
  const previous = { id: 'connection-a', adapterId: 'deployerx.database-manager.postgresql', name: 'Reporting', revision: 1 };
  const tested = { ...previous, revision: 2, lastTest: { state: 'ready' } };
  assert.equal(workspaceControlChangeIsShared('connection', previous, tested), false);
  assert.equal(workspaceControlRecordsEquivalent('connection', previous, tested), true);
  assert.equal(workspaceControlChangeIsShared('connection', previous, { ...tested, name: 'Accounting' }), true);
});
