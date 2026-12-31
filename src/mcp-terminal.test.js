const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const vm = require('node:vm');
const { mainFunction } = require('./workspace-access-test-helpers');

const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture({ ready = true } = {}) {
  const project = { id: 'host', ssh: { host: 'host.test', username: 'deploy' } };
  const events = [];
  const clients = [];
  const shell = { projectId: project.id, stream: {}, connection: {
    exec() { assert.fail('MCP must not execute on a user connection'); },
    end() { assert.fail('MCP must not close a user connection'); }
  } };
  class Client extends EventEmitter {
    constructor() {
      super();
      clients.push(this);
    }
    exec(command, callback) {
      this.command = command;
      this.channel = new EventEmitter();
      this.channel.stderr = new EventEmitter();
      this.channel.close = () => this.channel.emit('close');
      callback(null, this.channel);
    }
    end() { this.ended = true; }
  }
  const context = vm.createContext({
    Buffer, setTimeout, clearTimeout, crypto: require('node:crypto'), Client,
    localMode: false, activeTerminals: new Map([['user-shell', shell]]),
    emitTerminal() { assert.fail('MCP must not write to a user terminal'); },
    mainWindow: { isDestroyed: () => false, webContents: {
      send(channel, event) {
        assert.equal(channel, 'mcp-terminal:event');
        events.push(event);
      }
    } },
    isMcpAutostartMode: () => false,
    mcpSshConnections: new Map(), mcpWorkspaceGeneration: 1, mcpProjectScopes: new WeakMap([[project, 1]]),
    ensureWorkspaceCommandsAllowed() {}, ensureActiveWorkspacePermission() {},
    ensureWorkspaceServerAllowed() {}, validateConnectionProject() {},
    requireAccess(value, message) { assert.ok(value, message); },
    async connectClientWithProjectRoute(client, target, config, options) {
      assert.equal(target, project);
      assert.equal(config.username, project.ssh.username);
      assert.ok(options.isCurrent());
      if (ready) client.emit('ready');
      return { async release() { client.released = true; } };
    }
  });
  for (const fn of ['emitMcpTerminal', 'toConnectionConfig', 'mcpConnectionEntries', 'closeMcpConnection',
    'stopMcpSshSessions', 'clearMcpConnections', 'releaseMcpConnectionEntry', 'managedMcpSshConnection',
    'appendMcpCommandOutput', 'executeManagedMcpSshCommand']) {
    vm.runInContext(mainFunction(fn), context);
  }
  return { project, context, events, clients, shell,
    run: command => context.executeManagedMcpSshCommand(project, command, 3000) };
}

test('MCP never borrows an open interactive connection and reuses only matching idle agent connections', async t => {
  const { project, context, events, clients, shell, run } = fixture();
  t.after(() => context.stopMcpSshSessions());
  const first = run('first');
  await tick();
  context.activeTerminals.set('another-shell', { ...shell });
  clients[0].channel.emit('data', Buffer.from('hello\n'));
  clients[0].channel.emit('close', 0);
  const result = await first;
  assert.equal(result.connection_reused, false);
  assert.equal(result.stdout, 'hello\n');
  assert.ok(events.every(e => e.sessionId === result.live_session_id));
  assert.deepEqual(events.map(e => e.type), ['connecting', 'started', 'log', 'log', 'log', 'completed']);
  assert.equal(events[3].payload, 'hello\r\n');
  const next = run('next');
  await tick();
  assert.equal(clients.length, 1);
  assert.equal(clients[0].command, 'next');
  clients[0].channel.emit('close', 0);
  const second = await next;
  assert.equal(second.connection_reused, true);
  assert.notEqual(result.live_session_id, second.live_session_id);
  project.ssh.username = 'different';
  const changed = run('changed');
  await tick();
  clients[1].channel.emit('close', 0);
  assert.equal((await changed).connection_reused, false);
  assert.equal(context.activeTerminals.size, 2);
});

test('overlapping MCP sessions have independent channels, output and cancellation', async t => {
  const { context, events, clients, run } = fixture();
  t.after(() => context.stopMcpSshSessions());
  const a = run('a');
  const b = run('b');
  await tick();
  const [one, two] = events.filter(e => e.type === 'started');
  assert.notEqual(one.sessionId, two.sessionId);
  assert.equal(context.stopMcpSshSessions(one.sessionId), true);
  await assert.rejects(a, /stopped/);
  assert.ok(clients[0].ended && clients[0].released);
  assert.equal(context.stopMcpSshSessions(one.sessionId), false);
  clients[0].channel.emit('data', Buffer.from('late'));
  assert.equal(events.filter(e => e.sessionId === one.sessionId).at(-1).type, 'failed');
  assert.ok(!clients[1].ended);
  clients[1].channel.stderr.emit('data', Buffer.from('other'));
  clients[1].channel.emit('close', 0);
  assert.equal((await b).stderr, 'other');
  assert.equal(events.find(e => e.payload === 'other').sessionId, two.sessionId);
});

test('MCP sessions can be stopped during SSH setup and stale workspace events are dropped', async () => {
  const { context, events, clients, run } = fixture({ ready: false });
  const pending = run('never starts');
  await tick();
  context.stopMcpSshSessions(events[0].sessionId);
  await assert.rejects(pending, /stopped/);
  assert.deepEqual(events.map(e => e.type), ['connecting', 'failed']);
  assert.equal(clients[0].command, undefined);
  const next = run('workspace switch');
  await tick();
  context.clearMcpConnections();
  await assert.rejects(next, /stopped/);
  assert.equal(events.at(-1).type, 'connecting');
  assert.equal(context.mcpSshConnections.size, 0);
  assert.ok(clients.every(client => client.ended && client.released));
});

test('a real SSH shell remains usable while MCP executes on a separate loopback connection', { timeout: 10000 }, async t => {
  const { Client, Server } = require('ssh2');
  const key = require('node:crypto').generateKeyPairSync('rsa', { modulusLength: 2048 })
    .privateKey.export({ type: 'pkcs1', format: 'pem' });
  const { context, shell, project, run } = fixture();
  const peers = new Set();
  const commands = [];
  const server = new Server({ hostKeys: [key] }, peer => {
    peers.add(peer);
    peer.on('error', () => {});
    peer.on('authentication', request => {
      if (request.method !== 'password' || request.password !== 'test-only') return request.reject();
      const user = request.username;
      peer.on('session', accept => {
        const session = accept();
        session.on('pty', acceptPty => acceptPty());
        session.on('shell', acceptShell => {
          const stream = acceptShell();
          stream.on('data', data => stream.write(data));
        });
        session.on('exec', (acceptExec, reject, info) => {
          commands.push([user, info.command]);
          const channel = acceptExec();
          channel.write('agent output');
          channel.exit(0);
          channel.end();
        });
      });
      request.accept();
    });
  });
  shell.connection = new Client();
  t.after(() => {
    context.stopMcpSshSessions();
    shell.connection.destroy();
    for (const peer of peers) peer.end();
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  Object.assign(project.ssh, { host: '127.0.0.1', port: server.address().port, password: 'test-only' });
  shell.connection.connect({ ...project.ssh, username: 'human' });
  await once(shell.connection, 'ready');
  shell.stream = await new Promise((resolve, reject) =>
    shell.connection.shell((error, channel) => error ? reject(error) : resolve(channel)));
  context.Client = Client;
  context.prepareProjectNetworkAccess = async () => ({ async release() {} });
  vm.runInContext(mainFunction('connectClientWithProjectRoute'), context);
  const output = [];
  shell.stream.on('data', data => output.push(data.toString()));
  const result = await run('test-command');
  assert.equal(peers.size, 2);
  assert.deepEqual(commands, [['deploy', 'test-command']]);
  assert.equal(result.stdout, 'agent output');
  context.stopMcpSshSessions();
  shell.stream.write('still typing');
  await once(shell.stream, 'data');
  assert.deepEqual(output, ['still typing']);
});
