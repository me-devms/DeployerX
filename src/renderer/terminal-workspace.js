// Remember proportions separately for each host, layout and responsive grid shape.
const paneRatios = new Map();
let paneObserver;
function resizePaneGrid(grid, host) {
  const count = Number(grid.dataset.panes);
  let lastWidth, lastHeight;
  function measure() {
    const { width, height } = grid.getBoundingClientRect();
    if (!width || !height || (width === lastWidth && height === lastHeight)) return;
    lastWidth = width;
    lastHeight = height;
    const style = getComputedStyle(grid);
    const columns = Number(style.getPropertyValue('--columns')) || 1,
      rows = Math.ceil(count / columns);
    const key = JSON.stringify([host.id, count, columns]);
    if (!paneRatios.has(key)) paneRatios.set(key, {});
    const ratios = paneRatios.get(key);
    grid.querySelectorAll('.paneDivider,.paneCross').forEach((el) => el.remove());
    const x = paneAxis(grid, ratios, 'columns', columns, width, parseFloat(style.columnGap));
    const y = paneAxis(grid, ratios, 'rows', rows, height, parseFloat(style.rowGap));
    for (const col of x)
      for (const row of y) {
        const cross = document.createElement('div');
        cross.className = 'paneCross';
        cross.style.gridColumnStart = col.line;
        cross.style.gridRowStart = row.line;
        cross.setAttribute('aria-hidden', 'true');
        bindPaneDrag(cross, [col, row]);
        grid.append(cross);
      }
  }
  measure();
  paneObserver = new ResizeObserver(measure);
  paneObserver.observe(grid);
}

function paneAxis(grid, ratios, axis, count, length, gap) {
  const vertical = axis === 'columns',
    total = Math.max(1, length - gap * (count - 1));
  const minimum = Math.min(vertical ? 176 : 104, total / (count + 1));
  const property = vertical ? 'gridTemplateColumns' : 'gridTemplateRows';
  const dividers = [],
    cuts = [0];
  // Each cut is measured from the start of the grid, excluding the gaps.
  for (let i = 1; i < count; i++) {
    const wanted = (ratios[axis]?.[i - 1] ?? i / count) * total;
    cuts.push(Math.max(cuts[i - 1] + minimum, Math.min(wanted, total - (count - i) * minimum)));
  }
  cuts.push(total);
  function paint() {
    grid.style[property] = cuts
      .slice(1)
      .map((end, i) => `minmax(0,${end - cuts[i]}fr)`)
      .join(' ');
    for (const { element, index: i } of dividers) {
      element.setAttribute('aria-valuemin', Math.round(((cuts[i - 1] + minimum) * 100) / total));
      element.setAttribute('aria-valuemax', Math.round(((cuts[i + 1] - minimum) * 100) / total));
      element.setAttribute('aria-valuenow', Math.round((cuts[i] * 100) / total));
    }
  }
  function reset() {
    delete ratios[axis];
    for (let i = 1; i < count; i++) cuts[i] = (total * i) / count;
    paint();
  }
  for (let i = 1; i < count; i++) {
    const element = document.createElement('div');
    element.className = 'paneDivider';
    element.tabIndex = 0;
    element.setAttribute('role', 'separator');
    element.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal');
    element.setAttribute('aria-label', `Resize terminal ${axis} ${i} and ${i + 1}`);
    element.style[vertical ? 'gridColumnStart' : 'gridRowStart'] = i + 1;
    const divider = {
      element,
      index: i,
      line: i + 1,
      coordinate: vertical ? 'clientX' : 'clientY',
      reset,
      get position() {
        return cuts[i];
      },
      move(position) {
        cuts[i] = Math.max(cuts[i - 1] + minimum, Math.min(position, cuts[i + 1] - minimum));
        ratios[axis] = cuts.slice(1, -1).map((value) => value / total);
        paint();
      }
    };
    element.onkeydown = (e) => {
      const keys = vertical ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
      if (keys.includes(e.key)) divider.move(cuts[i] + (e.key === keys[0] ? -1 : 1) * (e.shiftKey ? 40 : 10));
      else if (e.key === 'Home' || e.key === 'End') divider.move(e.key === 'Home' ? 0 : total);
      else if (e.key === 'Enter') reset();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    bindPaneDrag(element, [divider]);
    dividers.push(divider);
    grid.append(element);
  }
  paint();
  return dividers;
}

function bindPaneDrag(handle, dividers) {
  handle.title = 'Drag to resize · Double-click to reset';
  handle.ondblclick = () => dividers.forEach((d) => d.reset());
  handle.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    hideFtpContextMenu();
    const offsets = dividers.map((d) => e[d.coordinate] - d.position);
    handle.setPointerCapture(e.pointerId);
    const targets = new Set([handle, ...dividers.map((d) => d.element)]);
    targets.forEach((el) => el.classList.add('dragging'));
    handle.onpointermove = (move) => {
      if (move.pointerId === e.pointerId) dividers.forEach((d, i) => d.move(move[d.coordinate] - offsets[i]));
    };
    handle.onlostpointercapture = () => {
      handle.onpointermove = handle.onlostpointercapture = null;
      targets.forEach((el) => el.classList.remove('dragging'));
    };
  };
}

// Key the layout by the host's tab array. Reconnecting or switching workspace creates a fresh array.
const terminalLayouts = new WeakMap();
const dockSettings = new WeakMap();
const terminalControl = (id) => document.getElementById(id);
let resizeTerminalScreens;
let gridOwner;

function createTerminalPane(session) {
  const pane = document.createElement('section');
  pane.className = 'pane';
  pane.innerHTML = `<header class="paneHead"><i></i><strong class="ellipsis"></strong><span class="ellipsis"></span>
      <button type="button" class="tool-button" title="Maximize terminal" aria-label="Maximize terminal">${icon('expand')}</button></header>
    <div class="terminal-screen"></div>`;
  const screen = pane.lastElementChild;
  const terminal = new Terminal({
    cols: 120,
    rows: 34,
    cursorStyle: 'bar',
    cursorInactiveStyle: 'bar',
    cursorWidth: 2,
    cursorBlink: !session?.readOnly,
    disableStdin: Boolean(session?.readOnly),
    // Cell decorations color plain prompts without changing the remote stream.
    allowProposedApi: true,
    convertEol: false,
    ...terminalFonts.options(),
    lineHeight: 1.45,
    scrollback: 5000,
    theme: THEMES[activeThemeId].terminal
  });
  const fitAddon = new FitAddon.FitAddon();
  terminal.loadAddon(fitAddon);
  const view = { pane, screen, session, terminal, fitAddon, terminalWriteQueue: [] };
  terminalPanes.set(session, view);
  pane.addEventListener(
    'pointerdown',
    (event) => {
      if (!session || event.target.closest('button')) return;
      terminalKeyboardSelection = null;
      activateTerminalTab(session.tabId, { focus: false });
      terminal.focus();
    },
    true
  );
  screen.addEventListener('focusin', () => {
    if (session && !isVisibleTerminalSession(session)) activateTerminalTab(session.tabId, { focus: false });
  });
  pane.querySelector('button').addEventListener('click', () => {
    activateTerminalTab(session.tabId);
    setPaneCount(1);
  });
  return view;
}

function disposeTerminalPane(session) {
  const view = terminalPanes.get(session);
  if (!view) return;
  resizeTerminalScreens?.unobserve(view.screen);
  view.colors?.dispose();
  view.terminal.dispose();
  view.pane.remove();
  terminalPanes.delete(session);
}

function clearTerminalPanes() {
  paneObserver?.disconnect();
  gridOwner = null;
  for (const session of terminalPanes.keys()) disposeTerminalPane(session);
  paneRatios.clear();
  syncTerminalPanes(null, null);
}

function setPaneCount(count) {
  const tabs = getTerminalTabs();
  const current = getTerminalSession();
  if (!current || count < 1 || count > Math.min(6, tabs.length)) return;
  const layout = terminalLayouts.get(tabs);
  const choices = [...new Set([...(layout?.panes || [current]), ...tabs])];
  const panes = choices.slice(0, count);
  if (!panes.includes(current)) panes[count - 1] = current;
  terminalLayouts.set(tabs, { panes, current });
  syncTerminalPanes(tabs, current);
  restoreTerminalInteraction();
}

function syncTerminalPanes(tabs, current) {
  const grid = terminalControl('terminalGrid');
  const split = terminalControl('terminalLayout');
  const menu = terminalControl('layoutMenu');
  const layout = (tabs && terminalLayouts.get(tabs)) || { panes: [current], current };
  if (tabs) {
    layout.panes = layout.panes.filter((tab) => tabs.includes(tab));
    if (!layout.panes.length) layout.panes = [current];
    if (!layout.panes.includes(current)) {
      layout.panes[Math.max(0, layout.panes.indexOf(layout.current))] = current;
    }
    layout.current = current;
    terminalLayouts.set(tabs, layout);
    disposeTerminalPane(null);
  }
  const count = layout.panes.length;
  split.hidden = (tabs?.length ?? 0) < 2;
  split.classList.toggle('active', count > 1);
  split.title = 'Split terminal · ' + count + (count === 1 ? ' pane' : ' panes');
  if (menu.matches(':popover-open')) menu.hidePopover();

  const views = layout.panes.map((session) => terminalPanes.get(session) || createTerminalPane(session));
  const changed =
    gridOwner !== tabs ||
    Number(grid.dataset.panes) !== count ||
    views.some(({ pane }, index) => grid.children[index] !== pane);
  if (changed) {
    paneObserver?.disconnect();
    gridOwner = tabs;
    grid.style.gridTemplateColumns = grid.style.gridTemplateRows = '';
    grid.dataset.panes = count;
    grid.replaceChildren(...views.map((view) => view.pane));
    if (count > 1) resizePaneGrid(grid, state.activeProject);
  }
  for (const view of views) {
    const { pane, screen, session } = view;
    if (!view.terminal.element) {
      view.terminal.open(screen);
      view.colors = installTerminalColors(view.terminal);
      bindTerminalPane(view);
      resizeTerminalScreens.observe(screen);
      writeTerminalOutput(session?.output || 'Ready.\r\n', session);
    }
    if (session === current && terminal !== view.terminal) {
      terminal = view.terminal;
      terminalKeyboardSelection = null;
      terminalControl('terminalFinder').hidden = true;
    }
    pane.classList.toggle('active', session === current);
    pane.classList.toggle('live', Boolean(session?.connected || session?.mcpSessionId));
    if (!session) continue;
    pane.dataset.tabId = session.tabId;
    pane.querySelector('strong').textContent = terminalTabDisplayLabel(session);
    pane.querySelector('span').textContent = session.connected
      ? [session.sshUsername, state.activeProject?.name].filter(Boolean).join('@')
      : session.status;
  }
  if (changed) requestAnimationFrame(fitTerminal);
}

function renderLayoutOptions() {
  const tabs = getTerminalTabs();
  const menu = terminalControl('layoutMenu');
  const selected = terminalLayouts.get(tabs)?.panes.length || 1;
  const count = Math.min(6, tabs?.length || 0);
  menu.style.setProperty('--choices', count === 2 || count === 4 ? 2 : 3);
  menu.innerHTML = Array.from(
    { length: count },
    (_, i) => `
    <button type="button" role="menuitemradio" aria-checked="${i + 1 === selected}" data-count="${i + 1}">
      <span class="paneGrid layoutIcon" data-panes="${i + 1}" aria-hidden="true">${'<i></i>'.repeat(i + 1)}</span>
      ${i + 1} ${i ? 'panes' : 'pane'}
    </button>`
  ).join('');
}

function toggleTerminalSearch(show) {
  terminalControl('terminalFinder').hidden = !show;
  if (show) {
    terminalControl('findText').select();
    searchTerminalOutput();
  } else {
    terminal.clearSelection();
    terminal.focus();
  }
}

function searchTerminalOutput(step = 0) {
  const input = terminalControl('findText');
  const query = input.value.toLowerCase();
  const buffer = terminal.buffer.active;
  const hits = [];
  // Translate string offsets to terminal cells, including wide and combining characters.
  for (let row = 0; query && row < buffer.length; row++) {
    const line = buffer.getLine(row);
    const text = line.translateToString(true).toLowerCase();
    let at = text.indexOf(query);
    if (at < 0) continue;
    const columns = [];
    for (let i = 0; i < line.length; i++) {
      const cell = line.getCell(i);
      if (!cell.getWidth()) continue;
      const length = (cell.getChars() || ' ').toLowerCase().length;
      for (let j = 0; j < length; j++) columns.push(i);
    }
    while (at >= 0) {
      hits.push({ row, start: columns[at], end: columns[at + query.length] ?? line.length });
      at = text.indexOf(query, at + query.length);
    }
  }
  const index = !step || !hits.length ? 0 : (Number(input.dataset.index) + step + hits.length) % hits.length;
  input.dataset.index = index;
  terminalControl('findCount').textContent = query ? (hits.length ? index + 1 : 0) + ' / ' + hits.length : '';
  terminal.clearSelection();
  if (hits.length) {
    const { row, start, end } = hits[index];
    terminal.scrollToLine(Math.max(0, row - Math.floor(terminal.rows / 2)));
    terminal.select(start, row, end - start);
  }
}

function updateTerminalFooter(session) {
  const status = terminalControl('shellStatus');
  status.classList.toggle('live', Boolean(session?.connected || session?.mcpSessionId));
  status.innerHTML =
    icon(session?.connected ? 'lock' : 'terminal') +
    escapeHtml(session?.connected ? 'Connected' : session?.status || 'Not connected');
  const project = state.activeProject;
  const identity = terminalControl('hostIdentity');
  identity.hidden = !project || isRdpProject(project);
  if (!identity.hidden) {
    const username = session?.sshUsername || (project.ssh?.host ? project.ssh.username : project.ftp?.username);
    const address = [username, serverHost(project)].filter(Boolean).join('@');
    const group = serverGroupName(project);
    identity.querySelector('.shell-group').textContent = group;
    identity.querySelector('.shell-account').textContent = address;
    identity.title = [group, address].filter(Boolean).join(' · ');
  }
  const path = session?.currentDirectory || session?.homeDirectory;
  const directory = terminalControl('shellDirectory');
  directory.hidden = !session?.connected || !path;
  directory.lastElementChild.textContent = path || '';
}

function initializeTerminalWorkspace() {
  const control = terminalControl;
  resizeTerminalScreens = new ResizeObserver(() => fitTerminal());
  syncTerminalPanes(null, null);
  const menu = control('layoutMenu');
  menu.addEventListener('beforetoggle', (e) => {
    if (e.newState === 'open') renderLayoutOptions();
  });
  menu.addEventListener('toggle', () => {
    if (menu.matches(':popover-open')) menu.querySelector('[aria-checked="true"]')?.focus();
  });
  menu.addEventListener('keydown', (e) => {
    const buttons = [...menu.children];
    const offset = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -Number(menu.style.getPropertyValue('--choices')),
      ArrowDown: Number(menu.style.getPropertyValue('--choices'))
    }[e.key];
    if (!offset) return;
    e.preventDefault();
    buttons[(buttons.indexOf(e.target) + buttons.length + offset) % buttons.length].focus();
  });
  menu.addEventListener('click', (event) => {
    const choice = event.target.closest('button');
    if (!choice) return;
    menu.hidePopover();
    setPaneCount(Number(choice.dataset.count));
  });
  control('terminalSearch').onclick = () => toggleTerminalSearch(control('terminalFinder').hidden);
  control('findText').oninput = () => searchTerminalOutput();
  control('findText').onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      toggleTerminalSearch(false);
    }
    if (e.key === 'Enter') searchTerminalOutput(e.shiftKey ? -1 : 1);
  };
  control('previousMatch').onclick = () => searchTerminalOutput(-1);
  control('nextMatch').onclick = () => searchTerminalOutput(1);
  control('closeSearch').onclick = () => toggleTerminalSearch(false);
  control('shellDirectory').onclick = () => {
    if (els.sshWorkspace.classList.contains('directory-rail-collapsed')) els.directoryRailToggle.click();
    control('showFiles').click();
  };
  control('directorySearch').oninput = (event) => {
    const session = getTerminalSession();
    if (!session) return;
    session.fileSearch = event.target.value;
    renderSshDirectory(session);
  };
  control('directorySort').onclick = () => {
    const session = getTerminalSession();
    if (!session) return;
    session.sortDescending = !session.sortDescending;
    renderSshDirectory(session);
  };
  control('directoryOptions').onclick = (event) =>
    openToolMenu(event, getSshDirectoryContextItems(selectedSshDirectoryEntry()));
  control('expandDock').onclick = () => {
    els.sshWorkspace.classList.toggle('dock-full');
    syncTerminalTools();
  };
  control('showFiles').onclick = () => {
    currentDock().metrics = false;
    syncTerminalTools();
  };
  control('showMetrics').onclick = () => {
    currentDock().metrics = true;
    syncTerminalTools();
  };
  control('pauseMetrics').onclick = () => {
    const dock = currentDock();
    dock.paused = !dock.paused;
    renderLiveMetrics();
  };
  control('metricRange').onclick = (e) =>
    openToolMenu(
      e,
      [1, 3, 5].map((minutes) => ({
        label: 'Last ' + minutes + ' min',
        icon: 'clock',
        checked: currentDock().minutes === minutes,
        action() {
          currentDock().minutes = minutes;
          renderLiveMetrics();
        }
      }))
    );
  control('openMonitor').onclick = () => showView('server-monitoring');
}

function currentDock() {
  const tabs = getTerminalTabs();
  if (!tabs) return {};
  if (!dockSettings.has(tabs)) dockSettings.set(tabs, { minutes: 5 });
  return dockSettings.get(tabs);
}

function syncTerminalTools() {
  const dock = currentDock();
  const canMonitor =
    activeWorkspaceCanModule('monitoring') &&
    activeWorkspaceCanUseServer('server.monitor', state.activeProject?.id);
  const canRead = state.setup.mode !== 'local' || activeWorkspaceCanUseServer('server.files.read');
  const metrics = Boolean((dock.metrics || !canRead) && canMonitor);
  const full = els.sshWorkspace.classList.contains('dock-full');
  const expand = terminalControl('expandDock');
  expand.innerHTML = icon(full ? 'shrink' : 'expand');
  const toggle = els.directoryRailToggle;
  const collapsed = els.sshWorkspace.classList.contains('directory-rail-collapsed');
  toggle.title = collapsed ? (!canRead ? 'Open Live metrics' : canMonitor ? 'Open Files or Live metrics' : 'Open Files') : 'Hide right panel';
  toggle.setAttribute('aria-label', toggle.title);
  expand.title = full ? 'Dock right panel' : 'Expand across terminal workspace';
  expand.setAttribute('aria-label', expand.title);
  terminalControl('showMetrics').hidden = !canMonitor;
  terminalControl('showFiles').hidden = !canRead;
  terminalControl('showMetrics').setAttribute('aria-pressed', String(metrics));
  terminalControl('showFiles').setAttribute('aria-pressed', String(!metrics));
  terminalControl('metricsDock').hidden = !metrics;
  terminalControl('sshDirectoryPanel').hidden = metrics;
  if (!metrics || !state.terminalConnected) {
    terminalControl('metricCards').textContent = metrics ? 'Connect SSH to view live metrics.' : '';
    terminalControl('openMonitor').textContent = '';
    terminalControl('metricsState').textContent = '';
    terminalControl('metricTimestamp').textContent = '';
    if (!canMonitor || !state.terminalConnected) {
      dock.snapshot = null;
      dock.paused = false;
    }
    return;
  }
  if (els.sshWorkspace.classList.contains('directory-rail-collapsed')) return;
  const project = state.activeProject;
  if (!project || !activeWorkspaceCanUseServer('server.monitor', project.id)) return;
  const entry = state.serverMonitoring.entries[project.id];
  if (!entry?.sessionId && entry?.status !== 'error') {
    startServerMonitoringForProject(project, getTerminalSession())
      .then(renderLiveMetrics)
      .catch((error) => showToast(error.message));
  }
  renderLiveMetrics();
}

function renderLiveMetrics() {
  const project = state.activeProject;
  if (
    !project ||
    !state.terminalConnected ||
    terminalControl('metricsDock').hidden ||
    !activeWorkspaceCanModule('monitoring') ||
    !activeWorkspaceCanUseServer('server.monitor', project.id)
  )
    return;
  const dock = currentDock();
  const entry = state.serverMonitoring.entries[project.id];
  const host = terminalControl('openMonitor');
  host.innerHTML = serverTypeIcon(project.serverType) + '<span class="ellipsis">' + escapeHtml(project.name) + '</span>';
  host.setAttribute('aria-label', project.name + ' · All hosts');
  terminalControl('metricsState').textContent = dock.paused ? 'Paused' : monitoringStatusLabel(entry?.status);
  const pause = terminalControl('pauseMetrics');
  pause.title = dock.paused ? 'Resume updates' : 'Pause updates';
  pause.setAttribute('aria-label', pause.title);
  pause.innerHTML = icon(dock.paused ? 'play' : 'pause');
  const range = terminalControl('metricRange');
  const rangeLabel = 'Last ' + dock.minutes + ' min';
  range.innerHTML = rangeLabel + ' ' + icon('down');
  range.setAttribute('aria-label', 'Time range, ' + rangeLabel);
  const body = terminalControl('metricCards');
  if (!dock.paused) dock.snapshot = entry && { ...entry, history: [...(entry.history || [])] };
  const { sample, history = [], error } = dock.snapshot || {};
  const timestamp = terminalControl('metricTimestamp');
  timestamp.innerHTML = sample ? icon('clock') + 'Uptime ' + monitoringDuration(sample.system?.uptimeSeconds) : '';
  timestamp.title = sample
    ? [sample.system?.os, sample.system?.kernel, 'Updated ' + new Date(sample.sampledAt).toLocaleTimeString()]
        .filter(Boolean).join(' · ')
    : '';
  if (error || !sample) {
    body.textContent = error || 'Waiting for the first sample…';
    if (error) {
      const retry = document.createElement('button');
      retry.className = 'button outline';
      retry.textContent = 'Retry';
      retry.onclick = async () => {
        await stopServerMonitoring(project.id);
        if (
          project.id !== state.activeProject?.id ||
          !activeWorkspaceCanModule('monitoring') ||
          !activeWorkspaceCanUseServer('server.monitor', project.id)
        )
          return;
        dock.paused = false;
        await startServerMonitoringForProject(project, getTerminalSession());
        renderLiveMetrics();
      };
      body.append(retry);
    }
    return;
  }
  const percent = (n) => (n == null ? '—' : Number(n).toFixed(1) + '%');
  const points = history.filter((point) => !point.at || point.at >= Date.parse(sample.sampledAt) - dock.minutes * 60000);
  const spark = (keys, scale = 100) => {
    if (points.length < 2) return '';
    const max = scale || Math.max(1, ...points.flatMap(point => keys.map(key => point[key] || 0)));
    const lines = keys.map((key) => {
      const path = points.map((point, i) => {
        const value = Math.max(0, Math.min(1, (point[key] || 0) / max));
        return (i * 300) / (points.length - 1) + ',' + (99 - value * 98);
      }).join(' ');
      return `<g class="series-${key}">
        <polygon points="0,100 ${path} 300,100" fill="currentColor" opacity=".1"/>
        <polyline points="${path}" stroke="currentColor" fill="none" stroke-width="1.6"
          stroke-linejoin="round" vector-effect="non-scaling-stroke"/></g>`;
    });
    return `<svg class="metric-chart" viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>`;
  };
  const card = (tone, glyph, title, value, plot, left, right = '') => `<section class="metric-${glyph}" style="--tone:var(--${tone})">
    <div><b>${icon(glyph)}${title}</b><strong>${value}</strong></div>
    ${plot}
    <div><small>${left}</small><small>${right}</small></div>
  </section>`;
  const usage = (volume) => [
    monitoringBytes(volume?.usedBytes) + ' of ' + monitoringBytes(volume?.totalBytes) + ' used',
    Number.isFinite(volume?.totalBytes) && Number.isFinite(volume.usedBytes)
      ? monitoringBytes(Math.max(0,volume.totalBytes - volume.usedBytes)) + ' free' : ''
  ];
  const { cpu, memory, storage = [], processes = [], network } = sample;
  const load = cpu?.['load' + (dock.minutes === 5 ? 5 : 1)];
  const networkRate = (glyph, label, rate) => `<span title="${label}" aria-label="${label} ${monitoringRate(rate)}">${icon(glyph)}${monitoringRate(rate)}</span>`;
  const elapsed = Math.round((Date.parse(sample.sampledAt) - points[0]?.at) / 1000);
  body.innerHTML = [
    card('blue', 'cpu', 'CPU usage', percent(cpu?.usagePercent), spark(['cpu']), escapeHtml(String(cpu?.cores || '—')) + ' vCPUs',
      Number.isFinite(load) ? 'Load avg ' + load.toFixed(2) : ''),
    card('primary', 'memory', 'Memory', percent(memory?.usagePercent), spark(['memory']), ...usage(memory)),
    ...storage.map((volume) =>
      card('gold', 'disk', 'Storage' + (volume.mount === '/' ? '' : ' · ' + escapeHtml(volume.mount)),
        percent(volume.usagePercent),
        `<progress aria-label="Storage used" value="${Number(volume.usagePercent)}" max="100"></progress>`,
        ...usage(volume))
    ),
    card('purple', 'network', 'Network',
      networkRate('incoming','Download',network?.receiveBytesPerSecond) + networkRate('outgoing','Upload',network?.transmitBytesPerSecond),
      spark(['receive','transmit'], 0), elapsed > 0 ? (elapsed < 60 ? elapsed + 's' : Math.round(elapsed / 60) + ' min') + ' ago' : '',
      dock.paused ? 'Paused' : 'Now'),
    processes.length
      ? `<section><div><b>Top processes</b><small>CPU / RAM</small></div>${processes
          .map(
            (p) =>
              `<div><span class="ellipsis">${escapeHtml(p.name)}</span><small>${percent(p.cpuPercent)} / ${percent(p.memoryPercent)}</small></div>`
          )
          .join('')}</section>`
      : ''
  ].join('');
}
