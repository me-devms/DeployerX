// Match the preview's user, path, prompt and command colors on plain shell lines.
// Only inspect text already parsed by xterm. Never alter the SSH byte stream.
function terminalColorRanges(text) {
  const prompt = /^(?:\([^)]+\) )?(\[)?([\w.-]+@[\w.-]+)(?:[: ]([^\]]*?))?\]?([#$%])(?: +(.*))?$/d.exec(text);
  if (prompt && Boolean(prompt[1]) === (text[prompt.indices[4][0] - 1] === ']')) {
    return [
      [...prompt.indices[2], 'user'],
      ...(prompt[3] ? [[...prompt.indices[3], 'path']] : []),
      [...prompt.indices[4], 'symbol'],
      ...(prompt[5] ? [[...prompt.indices[5], 'command']] : [])
    ];
  }

  if (/^(?:Ready\.|Last login:.*)$/.test(text)) return [[0, text.length, 'message']];
  if (text.startsWith('Opening terminal: ')) return [[0, 17, 'message'], [18, text.length, 'path']];
  if (text === 'SSH connected.') return [[0, text.length, 'user']];
  if (text.startsWith('[SSH connection error]')) return [[0, text.length, 'error']];

  // Recognizable plain output examples from the reference. Leave other text alone.
  const commit = /^([a-f\d]{7,40}) (?:\((HEAD\b[^)]*)\))?/d.exec(text);
  if (commit) {
    const ranges = [[...commit.indices[1], 'symbol']];
    if (commit[2]) ranges.push([commit.indices[2][0] - 1, commit.indices[2][1] + 1, 'user']);
    return ranges;
  }
  const service = /^\s*Active: (active \(running\)|failed|inactive)(?= |$)/d.exec(text);
  if (service) return [[...service.indices[1], service[1].startsWith('active') ? 'user' : 'error']];
  const json = /^\s*("(?:[^"\\]|\\.)+"):\s*("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?|true|false|null|[{\[]),?\s*$/d.exec(text);
  if (json) {
    const ranges = [[...json.indices[1], 'path']];
    if (!['{', '['].includes(json[2])) ranges.push([...json.indices[2], json[2][0] === '"' ? 'user' : 'symbol']);
    return ranges;
  }
  const request = /^(\d\d:\d\d:\d\d)\s+(GET|POST|HEAD|PUT|DELETE|PATCH)\s+\S+\s+(\d{3})\b/d.exec(text);
  if (request) return [[...request.indices[1], 'message'], [...request.indices[2], 'path'],
    [...request.indices[3], Number(request[3]) < 400 ? 'user' : 'error']];
  return [];
}

function terminalCellColors(line, cell) {
  if (!line || line.isWrapped) return [];
  const text = line.translateToString(true);
  if (!text) return [];
  const ranges = terminalColorRanges(text);
  if (!ranges.length) return [];

  // Regex offsets count UTF-16 units. xterm addresses cells including wide and
  // combining glyphs. A shell-supplied attribute anywhere on the line wins.
  const columns = [];
  let offset = 0;
  for (let x = 0; offset < text.length && x < line.length; x++) {
    line.getCell(x, cell);
    if (!cell.isAttributeDefault()) return [];
    if (!cell.getWidth()) continue;
    columns[offset] = x;
    offset += cell.getChars().length || 1;
    columns[offset] = x + cell.getWidth();
  }
  return ranges.map(([start, end, tone]) => [columns[start], columns[end], tone]);
}

function installTerminalColors(terminal) {
  let visible = [];
  let frame;
  let palette;

  function clear() {
    for (const row of visible) row.marker.dispose();
    visible = [];
  }

  function paint() {
    frame = undefined;
    const buffer = terminal.buffer.active;
    if (buffer.type !== 'normal' || terminal.modes.mouseTrackingMode !== 'none') return clear();
    const previous = new Map(visible.map(row => [row.marker.line, row]));
    visible = [];
    const cell = buffer.getNullCell();
    const end = Math.min(buffer.length, buffer.viewportY + terminal.rows);
    for (let y = buffer.viewportY; y < end; y++) {
      const ranges = terminalCellColors(buffer.getLine(y), cell);
      if (!ranges.length) continue;
      const key = JSON.stringify(ranges);
      const old = previous.get(y);
      if (old?.key === key && !old.marker.isDisposed) {
        previous.delete(y);
        visible.push(old);
        continue;
      }
      // All ranges on a line share one marker and are disposed with it.
      const marker = terminal.registerMarker(y - buffer.baseY - buffer.cursorY);
      visible.push({ marker, key });
      for (const [x, right, tone] of ranges) {
        if (!(right > x)) continue;
        terminal.registerDecoration({ marker, x, width: right - x, foregroundColor: palette[tone] });
        // Keep xterm's DOM renderer from merging unstyled text into the last colored cell.
        if (right < terminal.cols) terminal.registerDecoration({ marker, x: right });
      }
    }
    for (const row of previous.values()) row.marker.dispose();
  }

  function schedule() {
    if (frame === undefined) frame = requestAnimationFrame(paint);
  }

  function refresh() {
    const css = getComputedStyle(terminal.element);
    const theme = terminal.options.theme;
    const color = (name, fallback) => {
      const value = css.getPropertyValue(name).trim();
      return /^#[\da-f]{6}$/i.test(value) ? value : fallback;
    };
    palette = {
      user: color('--success', theme.green),
      path: color('--blue', theme.blue),
      symbol: color('--gold', theme.yellow),
      command: color('--ink', theme.white),
      message: color('--soft', theme.black),
      error: color('--status-red', theme.red)
    };
    clear();
    schedule();
  }

  const events = [terminal.onWriteParsed(schedule), terminal.onScroll(schedule), terminal.onResize(schedule),
    terminal.buffer.onBufferChange(schedule)];
  refresh();
  return {
    refresh,
    dispose() {
      for (const event of events) event.dispose();
      cancelAnimationFrame(frame);
      clear();
    }
  };
}
