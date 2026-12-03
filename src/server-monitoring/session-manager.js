const { Client } = require('ssh2');
const { buildCollectorCommand, executeCollectorCommand, parseCollectorOutput } = require('./linux-collector');

class ServerMonitoringSessionManager {
  constructor({ emit = () => {}, clientFactory = () => new Client(), connectionStarter = (connection, { connectionConfig }) => connection.connect(connectionConfig), pollIntervalMs = 2000, startupRetryMs = 250, startupGraceMs = 8000, processIntervalMs = 5000, storageIntervalMs = 10000 } = {}) {
    this.emit = emit;
    this.clientFactory = clientFactory;
    this.connectionStarter = connectionStarter;
    this.pollIntervalMs = pollIntervalMs;
    this.startupRetryMs = startupRetryMs;
    this.startupGraceMs = startupGraceMs;
    this.processIntervalMs = processIntervalMs;
    this.storageIntervalMs = storageIntervalMs;
    this.sessions = new Map();
  }

  start({ sessionId, projectId, project = null, connectionConfig, connection = null }) {
    if (!sessionId || !projectId || (!connection && (!connectionConfig?.host || !connectionConfig?.username))) throw new Error('A valid monitoring session and SSH server are required.');
    this.stop(sessionId, { emit: false });
    const state = {
      sessionId,
      projectId,
      project,
      connectionConfig,
      connection,
      connectionResource: null,
      ownsConnection: !connection,
      timer: null,
      startupRetryTimer: null,
      startedAt: Date.now(),
      reconnectTimer: null,
      reconnectAttempt: 0,
      pollController: null,
      paused: false,
      stopped: false,
      staticLoaded: false,
      lastStorageAt: 0,
      lastProcessesAt: 0,
      consecutivePollFailures: 0,
      previousCounters: {},
      lastSample: null
    };
    this.sessions.set(sessionId, state);
    if (connection) {
      this.#emit(state, 'status', { status: 'connecting' });
      this.#startPolling(state);
    } else this.#connect(state);
    return { sessionId, projectId };
  }

  setPaused(sessionId, paused) {
    const state = this.sessions.get(sessionId);
    if (!state) return false;
    if (state.paused === Boolean(paused)) return true;
    state.paused = Boolean(paused);
    clearTimeout(state.reconnectTimer);
    if (state.paused) state.pollController?.abort();
    clearInterval(state.timer);
    clearTimeout(state.startupRetryTimer);
    state.timer = null;
    if (state.paused) this.#emit(state, 'status', { status: 'paused' });
    else if (state.connection) {
      this.#emit(state, 'status', { status: 'live' });
      this.#startPolling(state);
    } else this.#connect(state);
    return true;
  }

  stop(sessionId, options = {}) {
    const state = this.sessions.get(sessionId);
    if (!state) return false;
    state.stopped = true;
    state.pollController?.abort();
    clearInterval(state.timer);
    clearTimeout(state.startupRetryTimer);
    clearTimeout(state.reconnectTimer);
    if (state.ownsConnection) {
      state.connection?.end();
      state.connectionResource?.release?.().catch(() => {});
    }
    this.sessions.delete(sessionId);
    if (options.emit !== false) this.#emit(state, 'status', { status: 'stopped' });
    return true;
  }

  stopAll() {
    for (const sessionId of [...this.sessions.keys()]) this.stop(sessionId, { emit: false });
  }

  stopByConnection(connection) {
    for (const [sessionId, state] of this.sessions) {
      if (state.connection === connection) this.stop(sessionId);
    }
  }

  #emit(state, type, payload = {}) {
    this.emit({ sessionId: state.sessionId, projectId: state.projectId, type, ...payload });
  }

  async #connect(state) {
    if (state.stopped || state.paused || !this.sessions.has(state.sessionId)) return;
    clearTimeout(state.reconnectTimer);
    this.#emit(state, 'status', { status: state.reconnectAttempt ? 'reconnecting' : 'connecting', attempt: state.reconnectAttempt });
    const connection = this.clientFactory();
    state.connection = connection;
    connection.on('ready', () => {
      if (state.stopped || state.connection !== connection) return connection.end();
      state.reconnectAttempt = 0;
      this.#emit(state, 'status', { status: state.paused ? 'paused' : 'live' });
      if (!state.paused) this.#startPolling(state);
    });
    connection.on('error', (error) => {
      if (!state.stopped && state.connection === connection) this.#emit(state, 'error', { message: error.message || 'The monitoring SSH connection failed.' });
    });
    connection.on('close', () => {
      if (state.stopped || state.connection !== connection) return;
      state.pollController?.abort();
      state.connection = null;
      const connectionResource = state.connectionResource;
      state.connectionResource = null;
      connectionResource?.release?.().catch(() => {});
      clearInterval(state.timer);
      state.timer = null;
      this.#scheduleReconnect(state);
    });
    try {
      const connectionResource = await this.connectionStarter(connection, state);
      if (state.stopped || state.connection !== connection) {
        connection.end();
        await connectionResource?.release?.();
        return;
      }
      state.connectionResource = connectionResource || null;
    } catch (error) {
      if (state.stopped || state.connection !== connection) return;
      state.connection = null;
      this.#emit(state, 'error', { message: error.message || 'The monitoring SSH connection failed.' });
      this.#scheduleReconnect(state);
    }
  }

  #scheduleReconnect(state) {
    if (state.stopped || state.paused || !this.sessions.has(state.sessionId)) return;
    state.reconnectAttempt += 1;
    const delayMs = Math.min(30000, 1000 * (2 ** Math.min(state.reconnectAttempt - 1, 5)));
    this.#emit(state, 'status', { status: 'reconnecting', attempt: state.reconnectAttempt, retryInMs: delayMs });
    state.reconnectTimer = setTimeout(() => this.#connect(state), delayMs);
  }

  #startPolling(state) {
    clearInterval(state.timer);
    clearTimeout(state.startupRetryTimer);
    this.#poll(state);
    state.timer = setInterval(() => this.#poll(state), this.pollIntervalMs);
  }

  async #poll(state) {
    if (state.stopped || state.paused || (state.pollController && !state.pollController.signal.aborted) || !state.connection) return;
    const controller = new AbortController();
    state.pollController = controller;
    let retryStartup = false;
    const now = Date.now();
    const includeStatic = !state.staticLoaded;
    const includeStorage = !state.lastStorageAt || now - state.lastStorageAt >= this.storageIntervalMs;
    const includeProcesses = !state.lastProcessesAt || now - state.lastProcessesAt >= this.processIntervalMs;
    try {
      const output = await executeCollectorCommand(state.connection, buildCollectorCommand({ includeStatic, includeStorage, includeProcesses }), { signal: controller.signal });
      if (controller.signal.aborted || state.stopped || !this.sessions.has(state.sessionId)) return;
      const parsed = parseCollectorOutput(output, { previousCounters: state.previousCounters, previousSample: state.lastSample, sampledAt: Date.now() });
      state.previousCounters = parsed.counters;
      state.lastSample = parsed.sample;
      state.consecutivePollFailures = 0;
      clearTimeout(state.startupRetryTimer);
      if (includeStatic) state.staticLoaded = true;
      if (includeStorage) state.lastStorageAt = now;
      if (includeProcesses) state.lastProcessesAt = now;
      this.#emit(state, 'sample', { sample: parsed.sample });
    } catch (error) {
      if (!controller.signal.aborted && !state.stopped) {
        state.consecutivePollFailures += 1;
        const inStartupGrace = !state.lastSample && Date.now() - state.startedAt < this.startupGraceMs;
        retryStartup = inStartupGrace;
        if (!inStartupGrace && state.consecutivePollFailures >= 3) {
          this.#emit(state, 'error', { message: error.message || 'Could not collect server metrics.' });
          if (state.ownsConnection && state.connection) {
            clearInterval(state.timer);
            state.timer = null;
            state.connection.end();
          }
        }
      }
    } finally {
      if (state.pollController === controller) state.pollController = null;
      if (retryStartup && !state.stopped && !state.paused && this.sessions.has(state.sessionId)) {
        clearTimeout(state.startupRetryTimer);
        state.startupRetryTimer = setTimeout(() => this.#poll(state), this.startupRetryMs);
      }
    }
  }
}

module.exports = { ServerMonitoringSessionManager };
