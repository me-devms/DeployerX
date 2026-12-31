const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const { Terminal } = require('@xterm/xterm');

const source = readFileSync(path.join(__dirname, 'terminal-colors.js'), 'utf8');
const theme = { green: '#93ce99', blue: '#89bfe9', yellow: '#efbb6d', white: '#f6f1e5', black: '#999c99' };

// Run the production xterm parser and marker lifecycle, substituting only browser
// frame timing and CSS tokens. Track decorations through the public registration API.
function fixture(t) {
  const terminal = new Terminal({ allowProposedApi: true, theme, cols: 80, rows: 5, scrollback: 10 });
  const ranges = new Set();
  const register = terminal.registerDecoration.bind(terminal);
  terminal.registerDecoration = options => {
    const decoration = register(options);
    if (options.foregroundColor) ranges.add(options);
    decoration.onDispose(() => ranges.delete(options));
    return decoration;
  };
  const tokens = {};
  let paint;
  const install = runInNewContext(source + '\ninstallTerminalColors', {
    getComputedStyle: () => ({ getPropertyValue: key => tokens[key] || '' }),
    requestAnimationFrame: callback => {
      paint = callback;
      return 1;
    },
    cancelAnimationFrame: () => { paint = undefined; }
  });
  const colors = install(terminal);
  t.after(() => {
    colors.dispose();
    terminal.dispose();
  });
  const flush = () => {
    const pending = paint;
    paint = undefined;
    pending?.();
  };
  const write = async text => {
    await new Promise(resolve => terminal.write(text, resolve));
    flush();
  };
  const read = y => [...ranges].filter(r => r.marker.line === y).map(r => [
    terminal.buffer.active.getLine(y).translateToString(false, r.x, r.x + r.width),
    r.foregroundColor
  ]);
  return { terminal, write, read, flush, colors, tokens };
}

test('plain SSH prompts follow the theme without modifying xterm text, cursor, or attributes', async t => {
  const { terminal, write, read, flush, colors, tokens } = fixture(t);
  await write('Ready.\r\nOpening terminal: Demo\r\nSSH connected.\r\n[root@');
  await write('srv1 ~]# ');
  assert.deepEqual(read(0), [['Ready.', theme.black]]);
  assert.deepEqual(read(1), [['Opening terminal:', theme.black], ['Demo', theme.blue]]);
  assert.deepEqual(read(2), [['SSH connected.', theme.green]]);
  assert.deepEqual(read(3), [['root@srv1', theme.green], ['~', theme.blue], ['#', theme.yellow]]);
  assert.equal(terminal.buffer.active.cursorX, '[root@srv1 ~]# '.length);
  assert.equal(terminal.buffer.active.getLine(3).getCell(1).isAttributeDefault(), true);
  await write('ls -la\r\nops@prod:~/例子$ pwd');
  assert.deepEqual(read(4), [['ops@prod', theme.green], ['~/例子', theme.blue], ['$', theme.yellow], ['pwd', theme.white]]);
  tokens['--success'] = '#56e0ad';
  tokens['--blue'] = '#79b7ff';
  colors.refresh();
  flush();
  assert.deepEqual(read(3), [['root@srv1', '#56e0ad'], ['~', '#79b7ff'], ['#', theme.yellow], ['ls -la', theme.white]]);
  assert.equal(terminal.buffer.active.getLine(3).translateToString(true), '[root@srv1 ~]# ls -la');
});

test('remote ANSI, redrawn lines and full-screen terminal programs override plain decorations', async t => {
  const { write, read, terminal } = fixture(t);
  await write('root@srv:~$ ');
  assert.equal(read(0).length, 3);
  await write('\r\x1b[31mroot@srv\x1b[0m:~$ ');
  assert.deepEqual(read(0), []);
  assert.equal(terminal.buffer.active.getLine(0).getCell(1).getFgColor(), 1);
  await write('\r\nops@srv:~$ ');
  await write('\x1b[?1049h\x1b[Hroot@alt:~$ ');
  assert.equal(terminal.markers.length, 0);
  assert.deepEqual(read(1), []);
  await write('\x1b[?1049l');
  assert.equal(read(1).length, 3);
  await write('\r\x1b[Kplain text');
  assert.deepEqual(read(1), []);
});

test('scrolling keeps decorations bounded to the visible viewport', async t => {
  const { terminal, write, flush, read } = fixture(t);
  await write('ops@prod:~$ command\r\n'.repeat(20));
  assert.equal(terminal.markers.length, 4);
  terminal.scrollToTop();
  flush();
  assert.equal(terminal.markers.length, 5);
  assert.equal(read(0).length, 4);
  terminal.scrollToBottom();
  flush();
  assert.deepEqual(read(0), []);
  assert.equal(terminal.markers.length, 4);
});
