const net = require('net');
const { RemoteSessionManager, relayTransport } = require('./remote-session-manager');

const VNC_CONNECT_TIMEOUT_MS = 6000;

function normalizeHost(value) {
  return String(value || '').trim().replace(/^\[|\]$/g, '').toLocaleLowerCase('en-US');
}

function normalizeEndpoint(vnc = {}) {
  const host = normalizeHost(vnc.host);
  const port = Number(vnc.port || 5900);
  if (!host) throw new Error('VNC server or IP is required.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('VNC port must be between 1 and 65535.');
  return { host, port };
}

function endpointAddress(endpoint) {
  const host = endpoint.host.includes(':') ? `[${endpoint.host}]` : endpoint.host;
  return `${host}:${endpoint.port}`;
}

function connectVncSocket(endpoint, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: endpoint.host, port: endpoint.port, signal });
    let settled = false;
    const timeout = setTimeout(() => {
      const error = new Error(
        `VNC server at ${endpointAddress(endpoint)} did not respond within ${Math.ceil(timeoutMs / 1000)} seconds. ` +
        'Check the network route, firewall, and VNC listener on the remote computer.'
      );
      error.code = 'VNC_CONNECT_TIMEOUT';
      fail(error);
    }, timeoutMs);
    const fail = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.destroy();
      reject(error.code === 'VNC_CONNECT_TIMEOUT'
        ? error
        : new Error(`Could not reach VNC server at ${endpointAddress(endpoint)}: ${error.message}`));
    };
    socket.setKeepAlive(true, 30000);
    socket.setNoDelay(true);
    socket.once('error', fail);
    socket.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      socket.removeListener('error', fail);
      socket.pause();
      resolve(socket);
    });
  });
}

class VncSessionManager extends RemoteSessionManager {
  constructor({ onEvent = () => {}, connectTimeoutMs = VNC_CONNECT_TIMEOUT_MS } = {}) {
    super('vnc', onEvent);
    this.connectTimeoutMs = connectTimeoutMs;
  }

  async start({ projectId, vnc } = {}) {
    const endpoint = normalizeEndpoint(vnc);
    return this.open(projectId, endpointAddress(endpoint), async (signal, onError) => {
      const socket = await connectVncSocket(endpoint, this.connectTimeoutMs, signal);
      const pendingError = (error) => onError(`VNC connection failed: ${error.message}`);
      socket.on('error', pendingError);
      let claimed = false;
      return (client) => {
        if (claimed || socket.destroyed || signal.aborted) {
          client.close(1011, 'VNC endpoint is unavailable');
          return;
        }
        claimed = true;
        socket.removeListener('error', pendingError);
        relayTransport(client, socket, 'VNC', onError);
      };
    });
  }
}

module.exports = { VncSessionManager, endpointAddress, normalizeEndpoint };
