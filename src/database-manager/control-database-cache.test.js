const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { ControlDatabase } = require('./control-database');

test('repeated reads reuse the verified database and see writes from another instance', async (t) => {
  const rootPath = await fs.mkdtemp(path.join(os.tmpdir(), 'deployerx-control-cache-'));
  const reader = new ControlDatabase({ rootPath });
  const writer = new ControlDatabase({ rootPath });
  t.after(async () => {
    await reader.close();
    await writer.close();
    await fs.rm(rootPath, { recursive: true, force: true });
  });
  await reader.initialize();
  await writer.initialize();
  const profiles = reader.repository('connection');
  await profiles.list('local');
  const database = reader.database;
  await profiles.list('local');
  assert.equal(reader.database, database);
  const record = await writer.repository('connection').create({ workspaceId: 'local', name: 'Saved host', kind: 'ssh', adapterId: 'ssh' });
  assert.equal((await profiles.get('local', record.id)).name, 'Saved host');
  await reader.read(tx => tx.database.run('DELETE FROM connections'));
  assert.equal((await profiles.list('local')).length, 1);
});
