// The sharing address pins an ephemeral SSH server key and carries a separate
// transport secret. This listener has just one subsystem, no shell or forwarding.
const net = require('node:net');
const os = require('node:os');
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const { Server, Client, utils } = require('ssh2');
const { requireAccess } = require('./local-access');

const SUBSYSTEM = 'deployerx-workspace-v1';
const MAX_FRAME = 8 * 1024 * 1024;
const MAX_PENDING = 64;
const KEEPALIVE = { keepaliveInterval: 5000, keepaliveCountMax: 3 };
const fingerprint = key => createHash('sha256').update(key).digest('base64url');

function privateAddress(ip) {
  return net.isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip);
}

function lanInterfaces() {
  return Object.entries(os.networkInterfaces()).flatMap(([name, addresses]) =>
    (addresses || []).filter(n => !n.internal && privateAddress(n.address) && net.isIPv4(n.netmask))
      .map(({ address, netmask }) => ({ name, address, netmask })));
}

function onSubnet(ip, adapter) {
  if (!net.isIPv4(ip) || !net.isIPv4(adapter.address) || !net.isIPv4(adapter.netmask)) return false;
  const mask = adapter.netmask.split('.');
  const address = adapter.address.split('.');
  return adapter.netmask !== '0.0.0.0' && ip.split('.').every((part, i) => (part & mask[i]) === (address[i] & mask[i]));
}

function parseAddress(value, adapters = lanInterfaces()) {
  const match = /^dxlan:\/\/([\d.]+):(\d{1,5})\/([\w-]{43})\/([\w-]{43})$/.exec(String(value).trim());
  requireAccess(match && net.isIPv4(match[1]) && +match[2] >= 1024 && +match[2] <= 65535,
    'Paste the full LAN link from the workspace owner.');
  const [, host, port, pin, token] = match;
  const adapter = adapters.find(item => onSubnet(host, item));
  requireAccess(adapter && (privateAddress(host) || adapter.address === host),
    'Connect to the same private IPv4 network as the workspace owner.');
  return { host, port: +port, pin, token, localAddress: adapter.address };
}

// SSH channels are byte streams. Limit incomplete frames, queued output and
// concurrent calls on both ends, and never deserialize executable objects.
function frames(stream, receive, close) {
  const header = Buffer.alloc(4);
  let body, offset = 0;
  stream.on('error', close).once('end', close).once('close', close);
  stream.on('data', chunk => {
    try {
      let start = 0;
      while (start < chunk.length) {
        const target = body || header;
        const count = chunk.copy(target, offset, start, start + target.length - offset);
        offset += count;
        start += count;
        if (offset < target.length) break;
        offset = 0;
        if (!body) {
          const size = header.readUInt32BE();
          if (!size || size > MAX_FRAME) return close();
          body = Buffer.allocUnsafe(size);
        } else {
          const frame = JSON.parse(body.toString('utf8'));
          body = null;
          if (!frame || typeof frame !== 'object' || Array.isArray(frame)) return close();
          receive(frame);
        }
      }
    } catch { close(); }
  });
  return frame => {
    try {
      const payload = Buffer.from(JSON.stringify(frame));
      if (payload.length > MAX_FRAME || stream.writableLength > MAX_FRAME * 2 || !stream.writable) return close();
      const prefix = Buffer.allocUnsafe(4);
      prefix.writeUInt32BE(payload.length);
      stream.write(Buffer.concat([prefix, payload]));
    } catch { close(); }
  };
}

class LanListener {
  constructor(adapter, openPeer, failed) {
    this.adapter = adapter;
    this.openPeer = openPeer;
    this.failed = failed;
    this.token = randomBytes(32).toString('base64url');
    this.key = utils.generateKeyPairSync('ecdsa', { bits: 256 }).private;
    this.sockets = new Set();
    this.server = net.createServer(socket => this.accept(socket));
    this.server.maxConnections = 32;
    this.server.on('error', error => {
      if (this.link && !this.stopped) this.failed(error);
    });
  }

  async listen(port) {
    const { address } = this.adapter;
    await new Promise((resolve, reject) => {
      const canceled = () => reject(new Error('Sharing was canceled.'));
      this.server.once('close', canceled);
      this.server.once('error', reject);
      this.server.listen({ host: address, port, exclusive: true }, () => {
        this.server.off('error', reject);
        this.server.off('close', canceled);
        resolve();
      });
    });
    requireAccess(!this.stopped, 'Sharing was canceled.');
    const pin = fingerprint(utils.parseKey(this.key).getPublicSSH());
    this.link = 'dxlan://' + address + ':' + this.server.address().port + '/' + pin + '/' + this.token;
    return this.link;
  }

  accept(socket) {
    if (this.stopped || !onSubnet(socket.remoteAddress, this.adapter) ||
      (!privateAddress(socket.remoteAddress) && socket.remoteAddress !== this.adapter.address)) return socket.destroy();
    this.sockets.add(socket);
    socket.setNoDelay(true);
    const close = () => socket.destroy();
    const deadline = setTimeout(close, 12000);
    let peer;
    socket.on('error', close).once('close', () => {
      clearTimeout(deadline);
      this.sockets.delete(socket);
      peer?.close();
    });
    const ssh = new Server({ hostKeys: [this.key], ...KEEPALIVE }, connection => {
      let authenticated = false, used = false;
      connection.on('error', close);
      connection.on('authentication', auth => {
        if (auth.method !== 'password') return auth.reject(['password']);
        const password = Buffer.from(auth.password);
        if (auth.username !== 'workspace' || password.length !== this.token.length ||
            !timingSafeEqual(password, Buffer.from(this.token))) return close();
        authenticated = true;
        auth.accept();
      });
      connection.on('session', (accept, reject) => {
        if (!authenticated || used) return reject();
        used = true;
        accept().on('subsystem', (accept, reject, { name }) => {
          if (!accept || name !== SUBSYSTEM || peer || this.stopped) return close();
          clearTimeout(deadline);
          const stream = accept();
          let inFlight = 0;
          const send = frames(stream, frame => {
            const { id, channel, args } = frame;
            if (!Number.isSafeInteger(id) || id < 0 || typeof channel !== 'string' || channel.length > 64 || !Array.isArray(args) ||
              args.length > 2 || ++inFlight > MAX_PENDING || (!id && channel !== 'terminal:input:send')) return close();
            Promise.resolve().then(() => peer.call(channel, args)).then(
              result => { if (id) send({ id, result }); },
              error => { if (id) send({ id, error: String(error.message || 'Request failed.').slice(0, 512) }); }
            ).finally(() => { --inFlight; });
          }, close);
          try {
            peer = this.openPeer(socket.remoteAddress, (event, data) => send({ event, data }), close);
            send({ ready: true, workspace: peer.name });
          } catch { close(); }
        });
      });
    });
    ssh.on('error', close);
    ssh.injectSocket(socket);
  }

  stop() {
    this.stopped = true;
    this.server.close();
    for (const socket of this.sockets) socket.destroy();
  }
}

class LanConnection {
  constructor(onEvent, onClose) {
    this.onEvent = onEvent;
    this.onClose = onClose;
    this.sequence = 0;
    this.pending = new Map();
    this.socket = new net.Socket();
  }

  connect(link, adapters) {
    const { host, port, pin, token, localAddress } = parseAddress(link, adapters);
    this.address = host + ':' + port;
    return new Promise((resolve, reject) => {
      this.reject = reject;
      this.timer = setTimeout(() => this.close('Connection timed out. Check the LAN link and the host firewall.'), 12000);
      const failed = () => this.close('Could not connect. Check the current LAN link and make sure sharing is on.');
      const client = new Client();
      client.on('error', failed).once('close', () => this.close());
      this.socket.on('error', failed).once('close', () => this.close());
      this.socket.setNoDelay(true);
      client.once('ready', () => {
        client.subsys(SUBSYSTEM, (error, stream) => {
          if (error || this.closed) return failed();
          this.send = frames(stream, frame => {
            if (!this.online) {
              if (frame.ready !== true || typeof frame.workspace !== 'string') return failed();
              this.online = true;
              this.reject = null;
              clearTimeout(this.timer);
              return resolve({ online: true, address: this.address, workspace: frame.workspace });
            }
            if (frame.event) return this.onEvent(frame.event, frame.data);
            const pending = this.pending.get(frame.id);
            if (!pending) return;
            this.pending.delete(frame.id);
            clearTimeout(pending.timer);
            if (frame.error) pending.reject(new Error(frame.error));
            else pending.resolve(frame.result);
          }, () => this.close());
        });
      });
      this.socket.connect({ host, port, localAddress }, () => {
        try {
          client.connect({ sock: this.socket, username: 'workspace', password: token, ...KEEPALIVE,
            hostVerifier: raw => {
              if (fingerprint(raw) === pin) return true;
              this.close('The host key does not match. Ask the owner for a new link.');
              return false;
            } });
        } catch { failed(); }
      });
    });
  }

  call(channel, args = []) {
    requireAccess(this.online, 'Reconnect to the workspace.');
    if (channel === 'terminal:input:send') return this.send({ id: 0, channel, args });
    requireAccess(this.pending.size < MAX_PENDING, 'Wait for pending operations to finish.');
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.close('The workspace host stopped responding.'), 90000);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ id, channel, args });
    });
  }

  close(message = 'The LAN session ended. Reconnect with a current link.') {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.socket.destroy();
    this.reject?.(new Error(message));
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error(message));
    }
    this.pending.clear();
    if (this.online) {
      this.online = false;
      this.onClose(message);
    }
  }
}

module.exports = { lanInterfaces, onSubnet, parseAddress, LanListener, LanConnection };
