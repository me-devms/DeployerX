const net = require('net');
const tls = require('tls');
const { RemoteSessionManager, relayTransport } = require('./remote-session-manager');

const RDCLEANPATH_VERSION = 3390;
const TAG_SEQUENCE = 0x30;
const TAG_INTEGER = 0x02;
const TAG_OCTET_STRING = 0x04;
const TAG_UTF8STRING = 0x0c;
const TAG_CONTEXT = (value) => 0xa0 + value;

function encodeLength(length) {
  if (length < 0x80) return Buffer.from([length]);
  const bytes = [];
  for (let value = length; value > 0; value >>= 8) bytes.unshift(value & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function wrapDer(tag, content) {
  return Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content]);
}

function encodeInteger(value) {
  if (value === 0) return wrapDer(TAG_INTEGER, Buffer.from([0]));
  const bytes = [];
  for (let remaining = value; remaining > 0; remaining >>= 8) bytes.unshift(remaining & 0xff);
  if (bytes[0] & 0x80) bytes.unshift(0);
  return wrapDer(TAG_INTEGER, Buffer.from(bytes));
}

function wrapContext(tag, content) {
  return wrapDer(TAG_CONTEXT(tag), content);
}

function decodeLength(buffer, offset) {
  const first = buffer[offset];
  if (first === undefined) throw new Error('Invalid RDCleanPath length.');
  if (first < 0x80) return { length: first, bytesRead: 1 };
  const count = first & 0x7f;
  if (!count || count > 4 || offset + count >= buffer.length) throw new Error('Invalid RDCleanPath length.');
  let length = 0;
  for (let index = 0; index < count; index += 1) length = length * 256 + buffer[offset + 1 + index];
  return { length, bytesRead: count + 1 };
}

function decodeTlv(buffer, offset = 0) {
  if (offset >= buffer.length) throw new Error('Incomplete RDCleanPath message.');
  const tag = buffer[offset];
  const decodedLength = decodeLength(buffer, offset + 1);
  const headerLength = 1 + decodedLength.bytesRead;
  const end = offset + headerLength + decodedLength.length;
  if (end > buffer.length) throw new Error('Incomplete RDCleanPath value.');
  return {
    tag,
    value: buffer.subarray(offset + headerLength, end),
    totalLength: headerLength + decodedLength.length
  };
}

function decodeChildren(buffer) {
  const children = [];
  for (let offset = 0; offset < buffer.length;) {
    const child = decodeTlv(buffer, offset);
    children.push(child);
    offset += child.totalLength;
  }
  return children;
}

function decodeInteger(buffer) {
  let value = 0;
  for (const byte of buffer) value = (value << 8) | byte;
  return value;
}

function parseRdcCleanPathRequest(data) {
  const outer = decodeTlv(Buffer.isBuffer(data) ? data : Buffer.from(data));
  if (outer.tag !== TAG_SEQUENCE) throw new Error('Invalid RDCleanPath request.');
  let version;
  let destination;
  let x224Request;
  for (const child of decodeChildren(outer.value)) {
    const inner = decodeTlv(child.value);
    const contextTag = child.tag & 0x1f;
    if (contextTag === 0) version = decodeInteger(inner.value);
    if (contextTag === 2) destination = inner.value.toString('utf8');
    if (contextTag === 6) x224Request = Buffer.from(inner.value);
  }
  if (version !== RDCLEANPATH_VERSION) throw new Error('Unsupported RDCleanPath version.');
  if (!destination || !x224Request?.length) throw new Error('Incomplete RDCleanPath request.');
  return { destination, x224Request };
}

function buildRdcCleanPathResponse(serverAddress, x224Response, certificates) {
  const certificateSequence = wrapDer(
    TAG_SEQUENCE,
    Buffer.concat(certificates.map((certificate) => wrapDer(TAG_OCTET_STRING, certificate)))
  );
  return wrapDer(TAG_SEQUENCE, Buffer.concat([
    wrapContext(0, encodeInteger(RDCLEANPATH_VERSION)),
    wrapContext(6, wrapDer(TAG_OCTET_STRING, x224Response)),
    wrapContext(7, certificateSequence),
    wrapContext(9, wrapDer(TAG_UTF8STRING, Buffer.from(serverAddress, 'utf8')))
  ]));
}

function buildRdcCleanPathError(errorCode = 1, httpStatus = 502) {
  const details = wrapDer(TAG_SEQUENCE, Buffer.concat([
    wrapContext(0, encodeInteger(errorCode)),
    wrapContext(1, encodeInteger(httpStatus))
  ]));
  return wrapDer(TAG_SEQUENCE, Buffer.concat([
    wrapContext(0, encodeInteger(RDCLEANPATH_VERSION)),
    wrapContext(1, details)
  ]));
}

function normalizeHost(value) {
  return String(value || '').trim().replace(/^\[|\]$/g, '').toLocaleLowerCase('en-US');
}

function normalizeEndpoint(rdp = {}) {
  const host = normalizeHost(rdp.host);
  const port = Number(rdp.port || 3389);
  if (!host) throw new Error('Windows computer or IP is required.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Windows RDP port must be between 1 and 65535.');
  return { host, port };
}

function parseDestination(value) {
  const destination = String(value || '').trim();
  if (destination.startsWith('[')) {
    const closingBracket = destination.indexOf(']');
    if (closingBracket < 0) throw new Error('Invalid IPv6 RDP destination.');
    const host = destination.slice(1, closingBracket);
    const portText = destination.slice(closingBracket + 1).replace(/^:/, '');
    return { host: normalizeHost(host), port: portText ? Number(portText) : 3389 };
  }
  const separator = destination.lastIndexOf(':');
  if (separator < 0) return { host: normalizeHost(destination), port: 3389 };
  const port = Number(destination.slice(separator + 1));
  if (!Number.isInteger(port)) return { host: normalizeHost(destination), port: 3389 };
  return { host: normalizeHost(destination.slice(0, separator)), port };
}

function endpointAddress(endpoint) {
  const host = endpoint.host.includes(':') ? `[${endpoint.host}]` : endpoint.host;
  return `${host}:${endpoint.port}`;
}

function certificateChain(peerCertificate) {
  const certificates = [];
  const seen = new Set();
  let current = peerCertificate;
  while (current?.raw) {
    const fingerprint = current.fingerprint256 || current.raw.toString('hex');
    if (seen.has(fingerprint)) break;
    seen.add(fingerprint);
    certificates.push(Buffer.from(current.raw));
    current = current.issuerCertificate && current.issuerCertificate !== current ? current.issuerCertificate : null;
  }
  return certificates;
}

async function connectRdpTransportAttempt(endpoint, x224Request, timeoutMs, signal, tlsOptions = {}) {
  const tcp = net.createConnection({ ...endpoint, signal });
  tcp.setKeepAlive(true, 30000);
  tcp.setNoDelay(true);
  let socket = tcp;
  const timer = setTimeout(() => socket.destroy(new Error('The RDP handshake timed out.')), timeoutMs);
  try {
    const x224Response = await new Promise((resolve, reject) => {
      let reply = Buffer.alloc(0);
      const closed = () => reject(new Error('The RDP server closed during X.224 negotiation.'));
      tcp.once('error', reject);
      tcp.once('close', closed);
      tcp.once('connect', () => tcp.write(x224Request));
      tcp.on('data', function read(chunk) {
        reply = Buffer.concat([reply, chunk]);
        if (reply.length < 4) return;
        const length = reply.readUInt16BE(2);
        if (reply[0] !== 3 || reply[1] !== 0 || length < 11) {
          reject(new Error('Invalid RDP negotiation reply. Verify the RDP host and port.'));
          return;
        }
        if (reply.length < length) return;
        tcp.pause();
        tcp.removeListener('data', read);
        tcp.removeListener('close', closed);
        if (reply.length > length) tcp.unshift(reply.subarray(length));
        resolve(reply.subarray(0, length));
      });
    });
    if (x224Response.length >= 19 && x224Response[11] === 3) {
      throw new Error(`The RDP server rejected protocol negotiation (code ${x224Response.readUInt32LE(15)}).`);
    }
    socket = tls.connect({
      socket: tcp, servername: net.isIP(endpoint.host) ? undefined : endpoint.host,
      // Allow a private CA only after explicit verification in verifyPeer, before CredSSP.
      rejectUnauthorized: false, ...tlsOptions
    });
    await new Promise((resolve, reject) => {
      socket.once('secureConnect', resolve);
      socket.once('error', reject);
      socket.once('close', () => reject(new Error('The RDP server closed during TLS negotiation.')));
    });
    const certificates = certificateChain(socket.getPeerCertificate(true));
    if (!certificates.length) throw new Error('The RDP server did not provide a TLS certificate.');
    return { tlsSocket: socket, x224Response, certificates };
  } catch (error) {
    socket.destroy();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function connectRdpTransport(endpoint, x224Request, timeoutMs, signal) {
  try {
    return await connectRdpTransportAttempt(endpoint, x224Request, timeoutMs, signal);
  } catch (error) {
    if (error.code !== 'ERR_SSL_KEY_USAGE_BIT_INCORRECT' || signal.aborted) throw error;
    return connectRdpTransportAttempt(endpoint, x224Request, timeoutMs, signal, {
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.2',
      ciphers: 'AES128-GCM-SHA256:AES256-GCM-SHA384:AES128-SHA:AES256-SHA'
    });
  }
}

class RdpSessionManager extends RemoteSessionManager {
  constructor({ onEvent = () => {}, connectTimeoutMs = 20000, verifyCertificate } = {}) {
    super('rdp', onEvent);
    this.connectTimeoutMs = connectTimeoutMs;
    this.verifyCertificate = verifyCertificate;
    this.trusted = new Map();
  }

  async verifyPeer(socket, endpoint, destination, signal) {
    const cert = socket.getPeerCertificate();
    const fingerprint = cert.fingerprint256;
    if (!fingerprint) throw new Error('Missing RDP certificate fingerprint.');
    const previous = this.trusted.get(destination);
    if (previous === fingerprint) return;
    const identityError = tls.checkServerIdentity(endpoint.host, cert);
    if (!previous && socket.authorized && !identityError) return;
    const reason = identityError?.message || socket.authorizationError || 'The previously trusted certificate has changed.';
    if (!await this.verifyCertificate?.({ destination, fingerprint, reason, changed: Boolean(previous) }, signal)) {
      throw new Error('RDP certificate was not trusted.');
    }
    signal.throwIfAborted();
    if (socket.destroyed) throw new Error('RDP disconnected during certificate verification.');
    this.trusted.set(destination, fingerprint);
  }

  async start({ projectId, rdp } = {}) {
    const endpoint = normalizeEndpoint(rdp);
    const destination = endpointAddress(endpoint);
    return this.open(projectId, destination, (sessionSignal, onError) => (client) => {
      const controller = new AbortController();
      const signal = AbortSignal.any([sessionSignal, controller.signal]);
      client.once('error', () => controller.abort());
      client.once('close', () => controller.abort());
      client.once('message', async (data) => {
        let transport;
        try {
          const request = parseRdcCleanPathRequest(data);
          const target = parseDestination(request.destination);
          if (target.host !== endpoint.host || target.port !== endpoint.port) {
            throw new Error('The RDP proxy rejected an unexpected destination.');
          }
          transport = await connectRdpTransport(endpoint, request.x224Request, this.connectTimeoutMs, signal);
          await this.verifyPeer(transport.tlsSocket, endpoint, destination, signal);
          signal.throwIfAborted();
          client.send(buildRdcCleanPathResponse(destination, transport.x224Response, transport.certificates));
          relayTransport(client, transport.tlsSocket, 'RDP', onError);
        } catch (error) {
          transport?.tlsSocket.destroy();
          if (signal.aborted) return;
          onError(error.message);
          if (client.readyState === client.OPEN) {
            client.send(buildRdcCleanPathError());
            client.close();
          }
        }
      });
    });
  }
}

module.exports = {
  RdpSessionManager,
  buildRdcCleanPathError,
  buildRdcCleanPathResponse,
  endpointAddress,
  normalizeEndpoint,
  parseDestination,
  parseRdcCleanPathRequest
};
