const crypto = require('node:crypto');
const http = require('node:http');
const { WebSocketServer, createWebSocketStream } = require('ws');

function relayTransport(webSocket, socket, protocol, onError) {
  const stream = createWebSocketStream(webSocket);
  let closed = false;
  function close(message) {
    if (closed) return;
    closed = true;
    socket.destroy();
    if (message) onError(message);
    if (webSocket.readyState === webSocket.OPEN) {
      webSocket.close(message ? 1011 : 1000, message ? `The ${protocol} server closed the connection.` : '');
    }
  }
  socket.once('error', (error) => close(`${protocol} transport failed: ${error.message}`));
  socket.once('close', () => close(`The ${protocol} server closed the connection.`));
  webSocket.once('close', () => close());
  stream.once('error', () => close());
  socket.pipe(stream, { end: false });
  stream.pipe(socket, { end: false });
}

class RemoteSessionManager {
  constructor(protocol, onEvent) {
    this.protocol = protocol;
    this.onEvent = onEvent;
    this.session = null;
  }

  emit(session, event) {
    return this.onEvent({ sessionId: session.id, projectId: session.projectId, ...event });
  }

  async open(projectId, destination, prepare) {
    const previous = this.stop();
    const path = `/${this.protocol}/${crypto.randomBytes(24).toString('hex')}`;
    const server = http.createServer((_request, response) => {
      response.writeHead(404);
      response.end();
    });
    const clients = new WebSocketServer({ server, path, perMessageDeflate: false, maxPayload: 16 * 1024 * 1024 });
    const session = {
      id: `${this.protocol}-${crypto.randomUUID()}`, projectId: String(projectId || ''),
      controller: new AbortController(), server, clients
    };
    this.session = session;
    const signal = session.controller.signal;
    const onError = (message) => {
      if (!signal.aborted) this.emit(session, { type: 'proxy-error', message });
    };
    clients.on('error', (error) => onError(error.message));
    session.ready = (async () => {
      await previous;
      signal.throwIfAborted();
      const accept = await prepare(signal, onError);
      signal.throwIfAborted();
      clients.on('connection', client => {
        if (signal.aborted) return client.terminate();
        client.once('error', () => client.terminate());
        accept(client);
      });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      signal.throwIfAborted();
    })();
    try {
      await session.ready;
      signal.throwIfAborted();
      const proxyUrl = `ws://127.0.0.1:${server.address().port}${path}`;
      this.emit(session, { type: 'proxy-ready' });
      return { sessionId: session.id, proxyUrl, destination };
    } catch (error) {
      await this.stop(session.id);
      throw error;
    }
  }

  async stop(id) {
    const session = this.session;
    if (!session || (id && id !== session.id)) return false;
    this.session = null;
    session.controller.abort();
    for (const client of session.clients.clients) client.terminate();
    await session.ready.catch(() => {});
    await Promise.all([
      new Promise((resolve) => session.clients.close(resolve)),
      new Promise((resolve) => {
        session.server.close(resolve);
        session.server.closeAllConnections();
      })
    ]);
    await this.emit(session, { type: 'proxy-stopped' });
    return true;
  }

  closeAll() { return this.stop(); }
}

module.exports = { RemoteSessionManager, relayTransport };
