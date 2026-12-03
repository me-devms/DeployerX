const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const initSqlJs = require('sql.js/dist/sql-asm.js');

const CONTROL_DATABASE_VERSION = 7;
const RECORD_SCHEMA_VERSION = 1;
const DATABASE_FILE_NAME = 'control.db';
const DATABASE_LOCK_FILE_NAME = 'control.db.lock';
const DEFAULT_LOCK_TIMEOUT_MS = 30000;
const DEFAULT_LOCK_RETRY_MS = 10;
const SQL = initSqlJs();


const ENTITY_SPECS = Object.freeze({
  connection: { table: 'connections', prefix: 'conn', named: true, mutable: true },
  databaseProfile: { table: 'database_profiles', prefix: 'dbp', named: true, mutable: true },
  databaseSavedQuery: { table: 'database_saved_queries', prefix: 'dbsq', named: true, mutable: true },
  databaseQueryHistory: { table: 'database_query_history', prefix: 'dbqh' },
  databaseNotebook: { table: 'database_notebooks', prefix: 'dbnb', named: true, mutable: true },
  databaseTask: { table: 'database_tasks', prefix: 'dbtask', mutable: true },
  secretRef: { table: 'secret_refs', prefix: 'sec', named: true, mutable: true },
});

const REQUIRED_INDEXES = Object.freeze([
  'idx_database_profiles_workspace_driver',
  'idx_database_profiles_shared_connection',
  'uq_database_profiles_active_name',
  'uq_database_saved_queries_active_name',
  'idx_database_saved_queries_workspace_profile_updated',
  'idx_database_query_history_workspace_profile_created',
  'uq_database_notebooks_active_name',
  'idx_database_notebooks_workspace_profile_updated',
  'idx_database_tasks_workspace_profile_state_updated',
]);

const MIGRATIONS = Object.freeze([
  {
    version: 1,
    description: 'Create the Database Manager control-plane schema.',
    sql: `
      CREATE TABLE schema_migrations (
        version INTEGER PRIMARY KEY,
        description TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE connections (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('local','ssh','winrm','database','cloud','kubernetes','storage')),
        adapter_id TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        created_by TEXT NOT NULL, updated_by TEXT NOT NULL,
        deleted_at TEXT, data_json TEXT NOT NULL,
        UNIQUE (workspace_id, id)
      );
      CREATE UNIQUE INDEX uq_connections_active_name ON connections(workspace_id, name COLLATE NOCASE) WHERE deleted_at IS NULL;

      CREATE TABLE secret_refs (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        name TEXT NOT NULL,
        provider TEXT NOT NULL CHECK (provider IN ('electron-safe-storage','workspace-vault','external-vault')),
        scope TEXT NOT NULL CHECK (scope IN ('device','workspace')),
        provider_key TEXT NOT NULL,
        secret_type TEXT NOT NULL CHECK (secret_type IN ('password','private-key','token','access-key','encryption-key','certificate')),
        secret_version INTEGER NOT NULL CHECK (secret_version >= 1),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        created_by TEXT NOT NULL, updated_by TEXT NOT NULL,
        deleted_at TEXT, data_json TEXT NOT NULL,
        UNIQUE (workspace_id, id)
      );
      CREATE UNIQUE INDEX uq_secret_refs_active_name ON secret_refs(workspace_id, name COLLATE NOCASE) WHERE deleted_at IS NULL;

      CREATE TABLE connection_secret_refs (
        workspace_id TEXT NOT NULL, connection_id TEXT NOT NULL, secret_ref_id TEXT NOT NULL,
        PRIMARY KEY (workspace_id, connection_id, secret_ref_id),
        FOREIGN KEY (workspace_id, connection_id) REFERENCES connections(workspace_id, id) ON DELETE CASCADE,
        FOREIGN KEY (workspace_id, secret_ref_id) REFERENCES secret_refs(workspace_id, id) ON DELETE RESTRICT
      );
    `
  },
  {
    version: 4,
    description: 'Add shared Database Manager profiles and credential-slot bindings.',
    sql: `
      CREATE TABLE database_profiles (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        name TEXT NOT NULL,
        shared_connection_id TEXT NOT NULL,
        driver_id TEXT NOT NULL,
        environment TEXT NOT NULL CHECK (environment IN ('development','staging','production','unclassified')),
        access_mode TEXT NOT NULL CHECK (access_mode IN ('read-write','read-only')),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        created_by TEXT NOT NULL, updated_by TEXT NOT NULL,
        deleted_at TEXT, data_json TEXT NOT NULL,
        UNIQUE (workspace_id, id),
        FOREIGN KEY (workspace_id, shared_connection_id) REFERENCES connections(workspace_id, id) ON DELETE RESTRICT
      );
      CREATE UNIQUE INDEX uq_database_profiles_active_name ON database_profiles(workspace_id, name COLLATE NOCASE) WHERE deleted_at IS NULL;
      CREATE INDEX idx_database_profiles_workspace_driver ON database_profiles(workspace_id, driver_id, created_at);
      CREATE INDEX idx_database_profiles_shared_connection ON database_profiles(workspace_id, shared_connection_id);

      CREATE TABLE database_profile_secret_refs (
        workspace_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        secret_ref_id TEXT NOT NULL,
        PRIMARY KEY (workspace_id, profile_id, slot_id),
        FOREIGN KEY (workspace_id, profile_id) REFERENCES database_profiles(workspace_id, id) ON DELETE CASCADE,
        FOREIGN KEY (workspace_id, secret_ref_id) REFERENCES secret_refs(workspace_id, id) ON DELETE RESTRICT
      );
    `
  },
  {
    version: 5,
    description: 'Add device-local Database Manager saved queries and bounded query history.',
    sql: `
      CREATE TABLE database_saved_queries (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        name TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        created_by TEXT NOT NULL, updated_by TEXT NOT NULL,
        deleted_at TEXT, data_json TEXT NOT NULL,
        UNIQUE (workspace_id, id),
        FOREIGN KEY (workspace_id, profile_id) REFERENCES database_profiles(workspace_id, id) ON DELETE RESTRICT
      );
      CREATE UNIQUE INDEX uq_database_saved_queries_active_name ON database_saved_queries(workspace_id, profile_id, name COLLATE NOCASE) WHERE deleted_at IS NULL;
      CREATE INDEX idx_database_saved_queries_workspace_profile_updated ON database_saved_queries(workspace_id, profile_id, updated_at DESC);

      CREATE TABLE database_query_history (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('succeeded','failed','cancelled')),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        created_by TEXT NOT NULL, updated_by TEXT NOT NULL,
        deleted_at TEXT, data_json TEXT NOT NULL,
        UNIQUE (workspace_id, id),
        FOREIGN KEY (workspace_id, profile_id) REFERENCES database_profiles(workspace_id, id) ON DELETE RESTRICT
      );
      CREATE INDEX idx_database_query_history_workspace_profile_created ON database_query_history(workspace_id, profile_id, created_at DESC);
    `
  },
  {
    version: 6,
    description: 'Add revisioned device-local Database Manager notebooks.',
    sql: `
      CREATE TABLE database_notebooks (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        name TEXT NOT NULL,
        revision INTEGER NOT NULL CHECK (revision >= 1),
        schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        created_by TEXT NOT NULL, updated_by TEXT NOT NULL,
        deleted_at TEXT, data_json TEXT NOT NULL,
        UNIQUE (workspace_id, id),
        FOREIGN KEY (workspace_id, profile_id) REFERENCES database_profiles(workspace_id, id) ON DELETE RESTRICT
      );
      CREATE UNIQUE INDEX uq_database_notebooks_active_name ON database_notebooks(workspace_id, profile_id, name COLLATE NOCASE) WHERE deleted_at IS NULL;
      CREATE INDEX idx_database_notebooks_workspace_profile_updated ON database_notebooks(workspace_id, profile_id, updated_at DESC);
    `
  },
  {
    version: 7,
    description: 'Add persistent Database Manager task progress records.',
    sql: `
      CREATE TABLE database_tasks (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        task_type TEXT NOT NULL CHECK (task_type IN ('import','dump','explain','schema','administration')),
        state TEXT NOT NULL CHECK (state IN ('queued','running','succeeded','failed','canceled','interrupted')),
        revision INTEGER NOT NULL CHECK (revision >= 1),
        schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        created_by TEXT NOT NULL, updated_by TEXT NOT NULL,
        deleted_at TEXT, data_json TEXT NOT NULL,
        UNIQUE (workspace_id, id),
        FOREIGN KEY (workspace_id, profile_id) REFERENCES database_profiles(workspace_id, id) ON DELETE RESTRICT
      );
      CREATE INDEX idx_database_tasks_workspace_profile_state_updated ON database_tasks(workspace_id, profile_id, state, updated_at DESC);
    `
  }
]);

class ControlDatabaseError extends Error {
  constructor(message, code, options = {}) {
    super(message, options);
    this.name = this.constructor.name;
    this.code = code;
  }
}

class ControlDatabaseCorruptionError extends ControlDatabaseError {
  constructor(message, options) {
    super(message, 'DATABASE_CONTROL_DB_CORRUPT', options);
  }
}

class ControlDatabaseCompatibilityError extends ControlDatabaseError {
  constructor(message) {
    super(message, 'DATABASE_CONTROL_DB_NEWER_SCHEMA');
  }
}

function requiredText(value, label, maximumLength = 4096) {
  const normalized = String(value || '').trim();
  if (!normalized) throw new TypeError(`${label} is required.`);
  if (normalized.length > maximumLength) throw new TypeError(`${label} is too long.`);
  return normalized;
}

function optionalText(value, label, maximumLength = 4096) {
  if (value === null || value === undefined || value === '') return null;
  return requiredText(value, label, maximumLength);
}

function booleanInteger(value, fallback) {
  return (value === undefined ? fallback : Boolean(value)) ? 1 : 0;
}

function processIsRunning(pid) {
  const value = Number(pid);
  if (!Number.isInteger(value) || value < 1) return false;
  try {
    process.kill(value, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function generateUuidV7() {
  const bytes = crypto.randomBytes(16);
  let timestamp = BigInt(Date.now());
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(timestamp & 0xffn);
    timestamp >>= 8n;
  }
  bytes[6] = 0x70 | (bytes[6] & 0x0f);
  bytes[8] = 0x80 | (bytes[8] & 0x3f);
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parseJson(value, label) {
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed;
  } catch (error) {
    throw new ControlDatabaseCorruptionError(`Database Manager ${label} contains invalid JSON.`, { cause: error });
  }
}

function assertSafeRecord(value, trail = []) {
  if (!value || typeof value !== 'object') return;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    throw new TypeError(`Binary secret material is not allowed in Database Manager records (${trail.join('.') || 'record'}).`);
  }
  for (const [key, nested] of Object.entries(value)) {
    const compactKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    const isReference = compactKey.includes('secretref') || compactKey === 'providerkey' || compactKey === 'fingerprint';
    const forbidden = /^(password|passwd|passphrase|privatekey|secret|secretvalue|token|accesstoken|refreshtoken|apikey|authorization|credential|encryptionkey)$/.test(compactKey);
    if (forbidden && !isReference && nested !== null && nested !== '') {
      throw new TypeError(`Plaintext credential field "${[...trail, key].join('.')}" is not allowed; store a SecretRef ID instead.`);
    }
    assertSafeRecord(nested, [...trail, key]);
  }
}

function valuesFromRows(database, sql, parameters = []) {
  const statement = database.prepare(sql);
  try {
    statement.bind(parameters);
    const rows = [];
    while (statement.step()) rows.push(statement.getAsObject());
    return rows;
  } finally {
    statement.free();
  }
}

function oneValue(database, sql, parameters = []) {
  const rows = valuesFromRows(database, sql, parameters);
  if (!rows.length) return undefined;
  return Object.values(rows[0])[0];
}

function commonRecord(spec, input, clock) {
  const workspaceId = requiredText(input.workspaceId, 'Workspace ID', 200);
  const actorId = requiredText(input.actorId || input.createdBy || 'system', 'Actor ID', 200);
  const createdAt = clock();
  const record = {
    ...structuredClone(input),
    id: optionalText(input.id, 'Record ID', 200) || `${spec.prefix}_${generateUuidV7()}`,
    workspaceId,
    schemaVersion: RECORD_SCHEMA_VERSION,
    revision: 1,
    createdAt,
    updatedAt: createdAt,
    createdBy: actorId,
    updatedBy: actorId,
    deletedAt: null,
    labels: input.labels && typeof input.labels === 'object' && !Array.isArray(input.labels) ? structuredClone(input.labels) : {}
  };
  delete record.actorId;
  if (spec.named) record.name = requiredText(input.name, 'Name', 200);
  assertSafeRecord(record);
  return record;
}

function entityColumns(type, record) {
  const common = [
    record.id, record.workspaceId, record.revision, record.schemaVersion,
    record.createdAt, record.updatedAt, record.createdBy, record.updatedBy, record.deletedAt
  ];
  switch (type) {
    case 'connection':
      return { names: ['id','workspace_id','name','kind','adapter_id','revision','schema_version','created_at','updated_at','created_by','updated_by','deleted_at','data_json'], values: [record.id, record.workspaceId, record.name, requiredText(record.kind, 'Connection kind', 40), requiredText(record.adapterId, 'Adapter ID', 200), ...common.slice(2), JSON.stringify(record)] };
    case 'databaseProfile':
      return { names: ['id','workspace_id','name','shared_connection_id','driver_id','environment','access_mode','revision','schema_version','created_at','updated_at','created_by','updated_by','deleted_at','data_json'], values: [record.id, record.workspaceId, record.name, requiredText(record.sharedConnectionId, 'Shared connection ID', 200), requiredText(record.driverId, 'Database driver ID', 100), requiredText(record.environment, 'Database environment', 40), requiredText(record.accessMode, 'Database access mode', 40), ...common.slice(2), JSON.stringify(record)] };
    case 'databaseSavedQuery':
      return { names: ['id','workspace_id','profile_id','name','revision','schema_version','created_at','updated_at','created_by','updated_by','deleted_at','data_json'], values: [record.id, record.workspaceId, requiredText(record.profileId, 'Database profile ID', 200), record.name, ...common.slice(2), JSON.stringify(record)] };
    case 'databaseQueryHistory':
      return { names: ['id','workspace_id','profile_id','status','revision','schema_version','created_at','updated_at','created_by','updated_by','deleted_at','data_json'], values: [record.id, record.workspaceId, requiredText(record.profileId, 'Database profile ID', 200), requiredText(record.status, 'Database query status', 40), ...common.slice(2), JSON.stringify(record)] };
    case 'databaseNotebook':
      return { names: ['id','workspace_id','profile_id','name','revision','schema_version','created_at','updated_at','created_by','updated_by','deleted_at','data_json'], values: [record.id, record.workspaceId, requiredText(record.profileId, 'Database profile ID', 200), record.name, ...common.slice(2), JSON.stringify(record)] };
    case 'databaseTask':
      return { names: ['id','workspace_id','profile_id','task_type','state','revision','schema_version','created_at','updated_at','created_by','updated_by','deleted_at','data_json'], values: [record.id, record.workspaceId, requiredText(record.profileId, 'Database profile ID', 200), requiredText(record.type, 'Database task type', 40), requiredText(record.state, 'Database task state', 40), ...common.slice(2), JSON.stringify(record)] };
    case 'secretRef':
      return { names: ['id','workspace_id','name','provider','scope','provider_key','secret_type','secret_version','revision','schema_version','created_at','updated_at','created_by','updated_by','deleted_at','data_json'], values: [record.id, record.workspaceId, record.name, requiredText(record.provider, 'Secret provider', 80), requiredText(record.scope, 'Secret scope', 40), requiredText(record.providerKey, 'Provider key', 300), requiredText(record.secretType, 'Secret type', 40), Number(record.version), ...common.slice(2), JSON.stringify(record)] };
    default:
      throw new TypeError(`Unknown Database Manager entity type: ${type}`);
  }
}

class EntityRepository {
  constructor(controlDatabase, type) {
    this.controlDatabase = controlDatabase;
    this.type = type;
  }

  create(input) {
    return this.controlDatabase.transaction((transaction) => transaction.create(this.type, input));
  }

  get(workspaceId, id, options) {
    return this.controlDatabase.read((transaction) => transaction.get(this.type, workspaceId, id, options), { readOnly: true });
  }

  list(workspaceId, options) {
    return this.controlDatabase.read((transaction) => transaction.list(this.type, workspaceId, options), { readOnly: true });
  }

  update(workspaceId, id, changes, options) {
    return this.controlDatabase.transaction((transaction) => transaction.update(this.type, workspaceId, id, changes, options));
  }

  softDelete(workspaceId, id, options) {
    return this.controlDatabase.transaction((transaction) => transaction.softDelete(this.type, workspaceId, id, options));
  }
}

class ControlTransaction {
  constructor(database, clock) {
    this.database = database;
    this.clock = clock;
    this.changedRecords = [];
  }

  changes() {
    return this.changedRecords.map((change) => structuredClone(change));
  }

  upsertSnapshot(type, workspaceId, snapshot) {
    const spec = ENTITY_SPECS[type];
    if (!spec) throw new TypeError(`Unknown Database Manager entity type: ${type}`);
    const tenant = requiredText(workspaceId, 'Workspace ID', 200);
    const record = structuredClone(snapshot);
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw new TypeError('Database Manager snapshot is invalid.');
    if (requiredText(record.workspaceId, 'Workspace ID', 200) !== tenant) throw new TypeError('Database Manager snapshot workspace does not match.');
    requiredText(record.id, 'Record ID', 200);
    if (!Number.isInteger(Number(record.revision)) || Number(record.revision) < 1) throw new TypeError('Database Manager snapshot revision is invalid.');
    if (!Number.isInteger(Number(record.schemaVersion)) || Number(record.schemaVersion) < 1) throw new TypeError('Database Manager snapshot schema version is invalid.');
    requiredText(record.createdAt, 'Created time', 100);
    requiredText(record.updatedAt, 'Updated time', 100);
    requiredText(record.createdBy, 'Created by', 200);
    requiredText(record.updatedBy, 'Updated by', 200);
    if (record.deletedAt !== null && record.deletedAt !== undefined) requiredText(record.deletedAt, 'Deleted time', 100);
    if (spec.named) record.name = requiredText(record.name, 'Name', 200);
    assertSafeRecord(record);
    const existing = this.get(type, tenant, record.id, { includeDeleted: true });
    const { names, values } = entityColumns(type, record);
    if (!existing) {
      this.database.run(`INSERT INTO ${spec.table} (${names.join(',')}) VALUES (${names.map(() => '?').join(',')})`, values);
    } else {
      const assignments = names.filter((name) => !['id', 'workspace_id'].includes(name)).map((name) => `${name} = ?`);
      const updateValues = names.filter((name) => !['id', 'workspace_id'].includes(name)).map((name) => values[names.indexOf(name)]);
      this.database.run(`UPDATE ${spec.table} SET ${assignments.join(',')} WHERE workspace_id = ? AND id = ?`, [...updateValues, tenant, record.id]);
    }
    this.#syncRelations(type, record);
    return structuredClone(record);
  }

  create(type, input = {}) {
    const spec = ENTITY_SPECS[type];
    if (!spec) throw new TypeError(`Unknown Database Manager entity type: ${type}`);
    const record = commonRecord(spec, input, this.clock);
    const { names, values } = entityColumns(type, record);
    const placeholders = names.map(() => '?').join(',');
    this.database.run(`INSERT INTO ${spec.table} (${names.join(',')}) VALUES (${placeholders})`, values);
    this.#syncRelations(type, record);
    this.#recordChange(type, record, null);
    return structuredClone(record);
  }

  get(type, workspaceId, id, options = {}) {
    const spec = ENTITY_SPECS[type];
    if (!spec) throw new TypeError(`Unknown Database Manager entity type: ${type}`);
    const tenant = requiredText(workspaceId, 'Workspace ID', 200);
    const recordId = requiredText(id, 'Record ID', 200);
    const activeClause = options.includeDeleted ? '' : ' AND deleted_at IS NULL';
    const rows = valuesFromRows(this.database, `SELECT data_json FROM ${spec.table} WHERE workspace_id = ? AND id = ?${activeClause}`, [tenant, recordId]);
    return rows.length ? parseJson(rows[0].data_json, `${type} record`) : null;
  }

  list(type, workspaceId, options = {}) {
    const spec = ENTITY_SPECS[type];
    if (!spec) throw new TypeError(`Unknown Database Manager entity type: ${type}`);
    const tenant = requiredText(workspaceId, 'Workspace ID', 200);
    const activeClause = options.includeDeleted ? '' : ' AND deleted_at IS NULL';
    const maximumLimit = 1000;
    const limit = Math.min(Math.max(Number(options.limit) || 100, 1), maximumLimit);
    return valuesFromRows(this.database, `SELECT data_json FROM ${spec.table} WHERE workspace_id = ?${activeClause} ORDER BY created_at DESC, id DESC LIMIT ?`, [tenant, limit])
      .map((row) => parseJson(row.data_json, `${type} record`));
  }

  pruneDatabaseQueryHistory(workspaceId, keep = 500) {
    const tenant = requiredText(workspaceId, 'Workspace ID', 200);
    const retained = Number(keep);
    if (!Number.isInteger(retained) || retained < 1 || retained > 5000) throw new TypeError('Database query history retention is invalid.');
    const stale = valuesFromRows(this.database, 'SELECT id FROM database_query_history WHERE workspace_id = ? ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET ?', [tenant, retained]);
    for (const row of stale) this.database.run('DELETE FROM database_query_history WHERE workspace_id = ? AND id = ?', [tenant, row.id]);
    return stale.length;
  }

  clearDatabaseQueryHistory(workspaceId, profileId = null) {
    const tenant = requiredText(workspaceId, 'Workspace ID', 200);
    const profile = optionalText(profileId, 'Database profile ID', 200);
    const count = Number(oneValue(this.database, `SELECT COUNT(*) FROM database_query_history WHERE workspace_id = ?${profile ? ' AND profile_id = ?' : ''}`, profile ? [tenant, profile] : [tenant]) || 0);
    this.database.run(`DELETE FROM database_query_history WHERE workspace_id = ?${profile ? ' AND profile_id = ?' : ''}`, profile ? [tenant, profile] : [tenant]);
    return count;
  }

  update(type, workspaceId, id, changes = {}, options = {}) {
    const spec = ENTITY_SPECS[type];
    if (!spec?.mutable) throw new TypeError(`${type} records cannot be changed through ordinary CRUD.`);
    const current = this.get(type, workspaceId, id);
    if (!current) throw new ControlDatabaseError(`${type} record was not found.`, 'DATABASE_CONTROL_RECORD_NOT_FOUND');
    const expectedRevision = Number(options.expectedRevision ?? current.revision);
    if (current.revision !== expectedRevision) {
      throw new ControlDatabaseError(`${type} revision conflict.`, 'DATABASE_CONTROL_REVISION_CONFLICT');
    }
    const actorId = requiredText(options.actorId || changes.actorId || 'system', 'Actor ID', 200);
    const record = {
      ...current,
      ...structuredClone(changes),
      id: current.id,
      workspaceId: current.workspaceId,
      schemaVersion: current.schemaVersion,
      revision: current.revision + 1,
      createdAt: current.createdAt,
      createdBy: current.createdBy,
      updatedAt: this.clock(),
      updatedBy: actorId,
      deletedAt: current.deletedAt
    };
    delete record.actorId;
    if (spec.named) record.name = requiredText(record.name, 'Name', 200);
    assertSafeRecord(record);
    const { names, values } = entityColumns(type, record);
    const assignments = names.filter((name) => !['id', 'workspace_id'].includes(name)).map((name) => `${name} = ?`);
    const updateValues = names.filter((name) => !['id', 'workspace_id'].includes(name)).map((name) => values[names.indexOf(name)]);
    const result = this.database.run(`UPDATE ${spec.table} SET ${assignments.join(',')} WHERE workspace_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL`, [...updateValues, current.workspaceId, current.id, expectedRevision]);
    if (this.database.getRowsModified() !== 1) throw new ControlDatabaseError(`${type} revision conflict.`, 'DATABASE_CONTROL_REVISION_CONFLICT');
    this.#syncRelations(type, record);
    this.#recordChange(type, record, current);
    return structuredClone(record);
  }

  softDelete(type, workspaceId, id, options = {}) {
    const spec = ENTITY_SPECS[type];
    if (!spec?.mutable) throw new TypeError(`${type} records cannot be deleted through ordinary CRUD.`);
    const current = this.get(type, workspaceId, id);
    if (!current) throw new ControlDatabaseError(`${type} record was not found.`, 'DATABASE_CONTROL_RECORD_NOT_FOUND');
    const expectedRevision = Number(options.expectedRevision ?? current.revision);
    const deletedAt = this.clock();
    const actorId = requiredText(options.actorId || 'system', 'Actor ID', 200);
    this.#assertSoftDeleteAllowed(type, current);
    const record = { ...current, revision: current.revision + 1, updatedAt: deletedAt, updatedBy: actorId, deletedAt };
    const result = this.database.run(`UPDATE ${spec.table} SET revision = ?, updated_at = ?, updated_by = ?, deleted_at = ?, data_json = ? WHERE workspace_id = ? AND id = ? AND revision = ? AND deleted_at IS NULL`, [record.revision, record.updatedAt, record.updatedBy, record.deletedAt, JSON.stringify(record), current.workspaceId, current.id, expectedRevision]);
    if (this.database.getRowsModified() !== 1) throw new ControlDatabaseError(`${type} revision conflict.`, 'DATABASE_CONTROL_REVISION_CONFLICT');
    if (type === 'connection' || type === 'databaseProfile') this.#syncRelations(type, record);
    this.#recordChange(type, record, current);
    return structuredClone(record);
  }

  #recordChange(type, record, previous) {
    this.changedRecords.push({
      type,
      record: structuredClone(record),
      previous: previous ? structuredClone(previous) : null
    });
  }

  #assertSoftDeleteAllowed(type, record) {
    const checks = {
      connection: [
        ['SELECT COUNT(*) FROM database_profiles WHERE workspace_id = ? AND shared_connection_id = ? AND deleted_at IS NULL', 'Connection is referenced by an active database profile.']
      ],
      secretRef: [
        ['SELECT COUNT(*) FROM connection_secret_refs WHERE workspace_id = ? AND secret_ref_id = ?', 'SecretRef is referenced by a connection.'],
        ['SELECT COUNT(*) FROM database_profile_secret_refs WHERE workspace_id = ? AND secret_ref_id = ?', 'SecretRef is referenced by a database profile.'],
      ],
    };
    for (const [sql, message] of checks[type] || []) {
      const referenceId = record.id;
      if (Number(oneValue(this.database, sql, [record.workspaceId, referenceId])) > 0) {
        throw new ControlDatabaseError(message, 'DATABASE_CONTROL_RECORD_REFERENCED');
      }
    }
  }

  #syncRelations(type, record) {
    const workspaceId = record.workspaceId;
    const replaceList = (table, ownerColumn, values, insert) => {
      this.database.run(`DELETE FROM ${table} WHERE workspace_id = ? AND ${ownerColumn} = ?`, [workspaceId, record.id]);
      values.forEach(insert);
    };
    if (type === 'connection') {
      replaceList('connection_secret_refs', 'connection_id', record.deletedAt ? [] : record.secretRefIds || [], (secretRefId) => {
        this.database.run('INSERT INTO connection_secret_refs VALUES (?,?,?)', [workspaceId, record.id, requiredText(secretRefId, 'SecretRef ID', 200)]);
      });
    } else if (type === 'databaseProfile') {
      const bindings = record.deletedAt ? [] : record.credentialSecretRefs || [];
      replaceList('database_profile_secret_refs', 'profile_id', bindings, ({ slotId, secretRefId }) => {
        this.database.run('INSERT INTO database_profile_secret_refs VALUES (?,?,?,?)', [workspaceId, record.id, requiredText(slotId, 'Credential slot ID', 100), requiredText(secretRefId, 'SecretRef ID', 200)]);
      });
    }
  }
}

class ControlDatabase {
  constructor({ rootPath, clock = () => new Date().toISOString(), lockTimeoutMs = DEFAULT_LOCK_TIMEOUT_MS, lockRetryMs = DEFAULT_LOCK_RETRY_MS, onChange = null } = {}) {
    this.rootPath = requiredText(rootPath, 'Control database root path');
    this.databasePath = path.join(this.rootPath, DATABASE_FILE_NAME);
    this.lockPath = path.join(this.rootPath, DATABASE_LOCK_FILE_NAME);
    this.clock = clock;
    this.lockTimeoutMs = Number(lockTimeoutMs);
    this.lockRetryMs = Number(lockRetryMs);
    if (onChange !== null && typeof onChange !== 'function') throw new TypeError('Control database change handler is invalid.');
    this.onChange = onChange;
    if (!Number.isInteger(this.lockTimeoutMs) || this.lockTimeoutMs < 100 || this.lockTimeoutMs > 120000) throw new TypeError('Control database lock timeout is invalid.');
    if (!Number.isInteger(this.lockRetryMs) || this.lockRetryMs < 1 || this.lockRetryMs > 1000) throw new TypeError('Control database lock retry interval is invalid.');
    this.database = null;
    this.diskVersion = null;
    this.initialized = false;
    this.operationQueue = Promise.resolve();
    this.repositories = Object.fromEntries(Object.keys(ENTITY_SPECS).map((type) => [type, new EntityRepository(this, type)]));
  }

  async initialize() {
    if (this.initialized) return this;
    await fs.mkdir(this.rootPath, { recursive: true, mode: 0o700 });
    return this.#withFileLock(async () => {
      const SqlJs = await SQL;
      let existingBytes = null;
      try { existingBytes = await fs.readFile(this.databasePath); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      try { this.database = existingBytes ? new SqlJs.Database(existingBytes) : new SqlJs.Database(); }
      catch (error) { throw new ControlDatabaseCorruptionError('Database Manager control.db is not a readable SQLite database.', { cause: error }); }
      this.database.run('PRAGMA foreign_keys = ON');
      try {
        this.#verifyIntegrity();
        const currentVersion = Number(oneValue(this.database, 'PRAGMA user_version') || 0);
        if (currentVersion > CONTROL_DATABASE_VERSION) throw new ControlDatabaseCompatibilityError(`Database Manager control.db schema ${currentVersion} is newer than supported schema ${CONTROL_DATABASE_VERSION}.`);
        if (currentVersion < CONTROL_DATABASE_VERSION) {
          if (existingBytes) await this.#createMigrationBackup(currentVersion);
          await this.#migrate(currentVersion);
        } else this.#verifySchema();
        this.initialized = true;
        return this;
      } catch (error) {
        this.database.close();
        this.database = null;
        if (error instanceof ControlDatabaseError) throw error;
        if (/malformed|not a database|file is encrypted|disk image/i.test(error.message)) throw new ControlDatabaseCorruptionError('Database Manager control.db failed its integrity checks.', { cause: error });
        throw error;
      }
    });
  }

  repository(type) {
    if (!this.repositories[type]) throw new TypeError(`Unknown Database Manager entity type: ${type}`);
    return this.repositories[type];
  }

  read(operation, { readOnly = false } = {}) {
    return this.#enqueue(async () => {
      this.#assertInitialized();
      return this.#withFileLock(async () => {
        await this.#reload();
        // Custom callbacks can mutate the in-memory database. Only repository
        // lookups are known to be read-only and safe to reuse on the next call.
        if (!readOnly) this.diskVersion = null;
        return operation(new ControlTransaction(this.database, this.clock));
      });
    });
  }

  transaction(operation) {
    return this.#enqueue(async () => {
      this.#assertInitialized();
      const outcome = await this.#withFileLock(async () => {
        await this.#reload();
        const SqlJs = await SQL;
        const before = this.database.export();
        this.database.run('PRAGMA foreign_keys = ON');
        this.database.run('BEGIN IMMEDIATE');
        try {
          const transaction = new ControlTransaction(this.database, this.clock);
          const result = await operation(transaction);
          this.#assertForeignKeys();
          this.database.run('COMMIT');
          await this.#persist();
          return { result, changes: transaction.changes() };
        } catch (error) {
          try { this.database.run('ROLLBACK'); } catch {}
          try { this.database.close(); } catch {}
          this.database = new SqlJs.Database(before);
          this.database.run('PRAGMA foreign_keys = ON');
          throw error;
        }
      });
      if (outcome.changes.length && this.onChange) {
        Promise.resolve().then(() => this.onChange(outcome.changes)).catch(() => {});
      }
      return outcome.result;
    });
  }

  upsertSnapshot(type, workspaceId, snapshot) {
    return this.transaction((transaction) => transaction.upsertSnapshot(type, workspaceId, snapshot));
  }

  async close() {
    await this.operationQueue;
    if (this.database) this.database.close();
    this.database = null;
    this.diskVersion = null;
    this.initialized = false;
  }

  #enqueue(operation) {
    const pending = this.operationQueue.then(operation, operation);
    this.operationQueue = pending.then(() => {}, () => {});
    return pending;
  }

  async #migrate(currentVersion) {
    const before = this.database.export();
    this.database.run('BEGIN IMMEDIATE');
    try {
      for (const migration of MIGRATIONS) {
        if (migration.version <= currentVersion) continue;
        const idempotentSql = migration.sql
          .replace(/\bCREATE TABLE (?!IF NOT EXISTS)/g, 'CREATE TABLE IF NOT EXISTS ')
          .replace(/\bCREATE UNIQUE INDEX (?!IF NOT EXISTS)/g, 'CREATE UNIQUE INDEX IF NOT EXISTS ')
          .replace(/\bCREATE INDEX (?!IF NOT EXISTS)/g, 'CREATE INDEX IF NOT EXISTS ');
        this.database.run(idempotentSql);
        this.database.run('INSERT OR REPLACE INTO schema_migrations(version, description, applied_at) VALUES (?,?,?)', [migration.version, migration.description, this.clock()]);
        this.database.run(`PRAGMA user_version = ${migration.version}`);
      }
      this.#verifySchema();
      this.database.run('COMMIT');
      await this.#persist();
    } catch (error) {
      try { this.database.run('ROLLBACK'); } catch {}
      const SqlJs = await SQL;
      try { this.database.close(); } catch {}
      this.database = new SqlJs.Database(before);
      this.database.run('PRAGMA foreign_keys = ON');
      throw error;
    }
  }

  #verifyIntegrity() {
    const result = oneValue(this.database, 'PRAGMA integrity_check');
    if (result !== 'ok') throw new ControlDatabaseCorruptionError(`Database Manager control.db integrity check failed: ${result || 'unknown error'}.`);
  }

  #assertForeignKeys() {
    const violation = valuesFromRows(this.database, 'PRAGMA foreign_key_check')[0];
    if (violation) throw new ControlDatabaseCorruptionError(`Database Manager control.db contains an invalid foreign key in ${violation.table}.`);
  }

  #verifySchema() {
    this.#assertForeignKeys();
    const indexes = new Set(valuesFromRows(this.database, "SELECT name FROM sqlite_master WHERE type = 'index'").map((row) => row.name));
    for (const indexName of REQUIRED_INDEXES) {
      if (!indexes.has(indexName)) throw new ControlDatabaseCorruptionError(`Database Manager control.db is missing required index ${indexName}.`);
    }
    const sample = valuesFromRows(this.database, `
      SELECT data_json FROM connections UNION ALL SELECT data_json FROM database_profiles
      UNION ALL SELECT data_json FROM database_saved_queries UNION ALL SELECT data_json FROM database_query_history
      UNION ALL SELECT data_json FROM database_notebooks UNION ALL SELECT data_json FROM database_tasks
      LIMIT 1
    `)[0];
    if (sample) parseJson(sample.data_json, 'configuration record');
  }

  async #createMigrationBackup(version) {
    const stamp = this.clock().replace(/[^0-9]/g, '').slice(0, 17);
    const backupName = `${DATABASE_FILE_NAME}.pre-migration-v${version}-${stamp}-${crypto.randomBytes(3).toString('hex')}.bak`;
    await fs.copyFile(this.databasePath, path.join(this.rootPath, backupName), fs.constants.COPYFILE_EXCL);
  }

  async #persist() {
    const temporaryPath = path.join(this.rootPath, `.${DATABASE_FILE_NAME}.${process.pid}.${crypto.randomUUID()}.tmp`);
    try {
      const handle = await fs.open(temporaryPath, 'wx', 0o600);
      try {
        await handle.writeFile(this.database.export());
        this.database.run('PRAGMA foreign_keys = ON');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(temporaryPath, this.databasePath);
      this.diskVersion = null;
    } catch (error) {
      await fs.rm(temporaryPath, { force: true });
      throw error;
    }
  }

  async #reload() {
    let bytes;
    let version;
    try {
      // All cooperating writers hold the same lock and replace the file atomically.
      const stat = await fs.stat(this.databasePath, { bigint: true });
      version = [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
      if (this.diskVersion === version) return;
      bytes = await fs.readFile(this.databasePath);
    }
    catch (error) {
      if (error.code === 'ENOENT') throw new ControlDatabaseCorruptionError('Database Manager control.db disappeared after initialization.');
      throw error;
    }
    const SqlJs = await SQL;
    let next;
    try { next = new SqlJs.Database(bytes); }
    catch (error) { throw new ControlDatabaseCorruptionError('Database Manager control.db is not a readable SQLite database.', { cause: error }); }
    next.run('PRAGMA foreign_keys = ON');
    const previous = this.database;
    this.database = next;
    try {
      this.#verifyIntegrity();
      const version = Number(oneValue(this.database, 'PRAGMA user_version') || 0);
      if (version !== CONTROL_DATABASE_VERSION) throw new ControlDatabaseCompatibilityError(`Database Manager control.db schema ${version} does not match supported schema ${CONTROL_DATABASE_VERSION}.`);
      this.#verifySchema();
    } catch (error) {
      this.database = previous;
      next.close();
      throw error;
    }
    if (previous) previous.close();
    this.diskVersion = version;
  }

  async #withFileLock(operation) {
    const token = crypto.randomUUID();
    const startedAt = Date.now();
    while (true) {
      try {
        const handle = await fs.open(this.lockPath, 'wx', 0o600);
        try { await handle.writeFile(JSON.stringify({ token, pid: process.pid, acquiredAt: new Date().toISOString() })); }
        finally { await handle.close(); }
        break;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        let owner = null;
        try { owner = JSON.parse(await fs.readFile(this.lockPath, 'utf8')); } catch {}
        if (!processIsRunning(owner?.pid)) {
          await fs.rm(this.lockPath, { force: true }).catch(() => {});
          continue;
        }
        if (Date.now() - startedAt >= this.lockTimeoutMs) throw new ControlDatabaseError('Timed out waiting for the Database Manager control database lock.', 'DATABASE_CONTROL_DB_LOCK_TIMEOUT');
        await delay(this.lockRetryMs);
      }
    }
    try { return await operation(); }
    finally {
      try {
        const owner = JSON.parse(await fs.readFile(this.lockPath, 'utf8'));
        if (owner.token === token) await fs.rm(this.lockPath, { force: true });
      } catch {}
    }
  }

  #assertInitialized() {
    if (!this.initialized || !this.database) throw new ControlDatabaseError('Database Manager control database is not initialized.', 'DATABASE_CONTROL_DB_NOT_INITIALIZED');
  }
}

module.exports = {
  ControlDatabase,
  CONTROL_DATABASE_VERSION,
  DATABASE_LOCK_FILE_NAME,
  ControlDatabaseCompatibilityError,
  ControlDatabaseCorruptionError,
  ControlDatabaseError,
  ENTITY_TYPES: Object.freeze(Object.keys(ENTITY_SPECS)),
  generateUuidV7
};
