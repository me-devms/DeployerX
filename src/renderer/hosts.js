// Host navigation and inventory share the renderer's workspace and session state.
const hostLibrary = {
  scope: 'all',
  group: '',
  collapsed: new Set(),
  searchCollapsed: new Set(),
  sort: null,
  lastUsed: new Map(),
  menuTrigger: null
};

function initializeHostLibrary() {
  els.topProfileMenu.addEventListener('click', (event) => {
    if (event.target.closest('button')) closeTopProfileMenu();
  });
  bindHostOrdering(els.projectGrid);
  bindHostDivider();
  bindHostSearch('hostCollection', 'hostQuery', 'hostCards', '.cardAction', hostLibrary, renderHostLibrary);
  document.getElementById('hostNavigation').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button) selectHostScope(button.dataset.hostScope || 'group', button.dataset.hostGroup);
  });
  document.getElementById('hostSort').addEventListener('click', () => {
    const order = hostSortOrder();
    hostLibrary.sort = order === 'asc' ? 'desc' : order === 'desc' && state.hostOrder.custom ? 'custom' : 'asc';
    renderHostLibrary();
    document.getElementById('hostCards').scrollTop = 0;
  });
  document.getElementById('hostCards').addEventListener('click', handleHostAction);
  els.projectGrid.addEventListener('contextmenu', (event) => {
    const row = event.target.closest('[data-host-id]');
    if (!row) return;
    event.preventDefault();
    row.querySelector('[data-host-action="options"]').click();
  });
}

function bindHostDivider() {
  const explorer = document.getElementById('hostExplorer');
  const divider = document.getElementById('hostDivider');
  const key = 'deployerx.hostGroupWidth';
  const initial = Number(divider.getAttribute('aria-valuenow'));
  const min = Number(divider.getAttribute('aria-valuemin'));
  const max = Number(divider.getAttribute('aria-valuemax'));
  let preferred = initial;
  let drag;
  try {
    preferred = Number(localStorage.getItem(key)) || initial;
  } catch { /* Storage is optional. */ }

  function resize(width, userChange = false) {
    if (!explorer.clientWidth) return;
    // Leave enough space for at least one server card and the divider.
    const limit = Math.max(min, Math.min(max, explorer.clientWidth - 364));
    const value = Math.min(limit, Math.max(min, Math.round(width)));
    if (userChange) preferred = value;
    explorer.style.setProperty('--group-width', value + 'px');
    divider.setAttribute('aria-valuenow', value);
    divider.setAttribute('aria-valuemax', limit);
    divider.setAttribute('aria-valuetext', value + ' pixels');
  }
  function saveWidth() {
    try {
      localStorage.setItem(key, String(preferred));
    } catch { /* Keep the width for this session. */ }
  }
  const width = () => Number(divider.getAttribute('aria-valuenow'));
  new ResizeObserver(() => resize(preferred)).observe(explorer);
  divider.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    divider.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, width: width() };
    document.body.classList.add('resizing-hosts');
  });
  divider.addEventListener('pointermove', (event) => {
    if (drag?.id === event.pointerId) resize(drag.width + event.clientX - drag.x, true);
  });
  divider.addEventListener('lostpointercapture', () => {
    drag = null;
    document.body.classList.remove('resizing-hosts');
    saveWidth();
  });
  divider.addEventListener('dblclick', () => {
    resize(initial, true);
    saveWidth();
  });
  divider.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 32 : 8;
    const next = { ArrowLeft: width() - step, ArrowRight: width() + step, Home: min, End: max, Enter: initial };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    resize(next[event.key], true);
    saveWidth();
  });
}

function bindHostOrdering(grid) {
  let source;
  let target;
  const reset = () => {
    source?.classList.remove('is-dragging');
    target?.classList.remove('drop-before', 'drop-after');
    source = target = null;
  };
  grid.addEventListener('dragstart', (event) => {
    const item = event.target.closest('[data-host-id], [data-host-group]');
    if (!item?.draggable) return;
    source = item;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', source.dataset.hostId || source.dataset.hostGroup);
    source.classList.add('is-dragging');
  });
  grid.addEventListener('dragover', (event) => {
    if (!source) return;
    const card = source.hasAttribute('data-host-id');
    target?.classList.remove('drop-before', 'drop-after');
    target = event.target.closest(card ? '[data-host-id]' : '[data-host-group]');
    if (!target || target === source || (card && source.parentElement !== target.parentElement)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = target.getBoundingClientRect();
    const after = card ? event.clientX > rect.left + rect.width / 2 : event.clientY > rect.top + rect.height / 2;
    target.classList.add(after ? 'drop-after' : 'drop-before');
  });
  grid.addEventListener('drop', (event) => {
    if (!source || !target?.contains(event.target) || !target.matches('.drop-before,.drop-after')) return;
    event.preventDefault();
    const after = target.classList.contains('drop-after');
    if (source.dataset.hostId) {
      const ids = [...source.parentElement.children].map((card) => card.dataset.hostId);
      reorderHostProject(source.dataset.hostId, target.dataset.hostId, ids, after);
    } else {
      reorderHostGroup(source.dataset.hostGroup, target.dataset.hostGroup, after);
    }
    reset();
    renderProjects();
  });
  grid.addEventListener('dragend', reset);
}

function openToolMenu(event, items) {
  const trigger = event.target.closest('button');
  const rect = trigger.getBoundingClientRect();
  const close = trigger.getAttribute('aria-expanded') === 'true';
  event.stopPropagation();
  if (close) return hideFtpContextMenu();
  closeTopProfileMenu();
  showContextMenuItems(event, items);
  hostLibrary.menuTrigger = trigger;
  trigger.setAttribute('aria-expanded', 'true');
  const menu = els.ftpContextMenu;
  menu.style.left = Math.max(8, rect.right - menu.offsetWidth) + 'px';
  menu.style.top = Math.max(8, Math.min(rect.bottom + 4, innerHeight - menu.offsetHeight - 8)) + 'px';
  (menu.querySelector('[aria-checked="true"]') || menu.querySelector('button:enabled'))?.focus({ preventScroll: true });
}

function connectionAddress({ host, port, username }, selectedUsername) {
  const user = selectedUsername || username;
  const address = host.includes(':') && !host.startsWith('[') ? '[' + host + ']' : host;
  return (user ? user + '@' : '') + address + ':' + (port || 22);
}

function desktopConnectionAddress(project, protocol = windowsConnectionProtocol(project)) {
  const desktop = project?.[protocol];
  const name = protocol.toUpperCase();
  const port = desktop?.port || (protocol === 'rdp' ? 3389 : 5900);
  return desktop?.host ? name + ' · ' + connectionAddress({ host: desktop.host, port }) : name;
}

function pendingConnection(project) {
  if (isRdpProject(project)) {
    if (state.rdpStatus !== 'connecting' || state.rdpProjectId !== project.id) return;
    const attempt = remoteConnectAttempt;
    return {
      address: desktopConnectionAddress(project),
      message: desktopProgressMessage,
      cancel() {
        if (attempt === remoteConnectAttempt && state.rdpStatus === 'connecting') return disconnectRdp({ confirm: false });
      }
    };
  }
  if (state.activeProjectTab === 'ftp') {
    const session = getFtpSession();
    const pending = session?.connectingId;
    if (!pending) return;
    return {
      address: session.connectingAddress,
      message: 'Opening a file transfer session',
      cancel() {
        if (session.connectingId !== pending) return;
        session.connectingId = '';
        renderFtpSession(session);
        return window.deployerx.ftpDisconnect(pending);
      }
    };
  }
  const session = getTerminalSession();
  const pending = session?.sessionId;
  if (!pending || session.connected) return;
  return {
    address: connectionAddress(project.ssh, session.sshUsername),
    cancel() {
      if (session.sessionId !== pending || session.connected) return;
      removeTerminalSessionRegistration(pending);
      session.sessionId = null;
      setTerminalSessionStatus(session, 'Canceled', false);
      return window.deployerx.stopTerminal(pending);
    }
  };
}

function syncConnectionProgress() {
  const panel = document.getElementById('connectionProgress');
  const project = state.activeProject;
  const pending = state.currentView === 'project' && project && pendingConnection(project);
  panel.hidden = !pending;
  const cancel = document.getElementById('cancelConnection');
  if (!pending) {
    cancel.onclick = null;
    return;
  }
  panel.querySelector('h2').textContent = 'Connecting to ' + project.name;
  panel.querySelector('.connection-address').textContent = pending.address;
  document.getElementById('connectionMessage').textContent = pending.message || 'Waiting for the server to respond';
  cancel.onclick = async () => {
    try { await pending.cancel(); } catch (error) { showAlert(error.message); }
  };
}

function syncWorkspaceHeader() {
  if (state.setup.mode === 'local') collaboration.renderLive();
  syncConnectionProgress();
  const project = state.activeProject;
  const isProject = state.currentView === 'project';
  const files = state.currentView === 'sftp' || (isProject && state.activeProjectTab === 'ftp');
  els.projectView.classList.toggle('file-transfer-view', files);
  const identity = document.getElementById('hostIdentity');
  identity.hidden = !isProject || files || !project || isRdpProject(project);
  if (!identity.hidden) {
    const username = getTerminalSession(project.id)?.sshUsername || project.ssh?.username;
    identity.firstElementChild.textContent = serverGroupName(project);
    identity.lastElementChild.textContent = (username ? username + '@' : '') + serverHost(project);
    identity.title = identity.innerText;
  }
}

function bindHostSearch(containerId, inputId, resultsId, selector, view, render) {
  const input = document.getElementById(inputId);
  const results = document.getElementById(resultsId);
  input.addEventListener('input', () => {
    // Reveal matches without losing the folders collapsed before the search.
    view.searchCollapsed.clear();
    render();
    results.scrollTop = 0;
  });
  document.getElementById(containerId).addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || !['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    if (event.target !== input && !event.target.matches(selector)) return;
    const hosts = [...results.querySelectorAll(selector)].filter((button) => !button.disabled && button.offsetWidth);
    if (event.key === 'Enter') {
      if (event.target !== input || event.repeat) return;
      event.preventDefault();
      if (input.value.trim()) hosts[0]?.click();
      return;
    }
    event.preventDefault();
    const items = [input, ...hosts];
    const next = items.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1);
    items[(next + items.length) % items.length].focus();
  });
}

function hostGroupSection(name, index, items, collapsed, gridClass = 'hostGrid') {
  const group = document.createElement('section');
  group.className = 'hostGroup';
  group.innerHTML = `<h2 class="groupHeading"><button type="button">
    ${icon('chevron-right')}<span class="groupFolder tone${index % 4}">${icon('folderOpen')}</span>
    <span class="ellipsis">${escapeHtml(name)}</span><span class="count">${items.length}</span>
  </button></h2><div></div>`;
  const button = group.querySelector('button');
  const grid = group.lastElementChild;
  grid.className = gridClass;
  grid.append(...items);
  const update = () => {
    grid.hidden = collapsed.has(name);
    button.setAttribute('aria-expanded', String(!grid.hidden));
    group.querySelector('.groupFolder').innerHTML = icon(grid.hidden ? 'folder' : 'folderOpen');
  };
  button.addEventListener('click', () => {
    if (collapsed.has(name)) collapsed.delete(name);
    else collapsed.add(name);
    update();
  });
  update();
  return group;
}

function selectHostScope(scope, group = '') {
  hostLibrary.scope = scope;
  hostLibrary.group = group;
  renderHostLibrary();
  document.getElementById('hostCards').scrollTop = 0;
  document.querySelector('#hostNavigation [aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function hostSortOrder() {
  return hostLibrary.sort || (state.hostOrder.custom ? 'custom' : 'asc');
}

function renderHostNavigation(groups, total, favorites) {
  const navigation = document.getElementById('hostNavigation');
  const folders = document.getElementById('hostFolderList');
  const focused = folders.contains(document.activeElement) && document.activeElement.dataset.hostGroup;
  for (const button of navigation.querySelectorAll('[data-host-scope]')) {
    const scope = button.dataset.hostScope;
    button.setAttribute('aria-current', String(hostLibrary.scope === scope));
    button.querySelector('.hostCount').textContent = scope === 'all' ? total : favorites;
  }
  folders.replaceChildren(...groups.map(({ name, items }, index) => {
    const selected = hostLibrary.scope === 'group' && name === hostLibrary.group;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.hostGroup = name;
    button.draggable = true;
    button.className = 'tone' + index % 4;
    button.title = name;
    button.setAttribute('aria-current', String(selected));
    button.innerHTML = icon(selected ? 'folderOpen' : 'folder') +
      '<span class="ellipsis">' + escapeHtml(name) + '</span><span class="hostCount">' + items.length + '</span>';
    return button;
  }));
  if (focused) {
    const target = [...folders.children].find((button) => button.dataset.hostGroup === focused);
    (target || navigation.querySelector('[aria-current="true"]'))?.focus({ preventScroll: true });
  }
}

function renderHostLibrary() {
  const projects = state.projects.filter((project) => activeWorkspaceCanUseServer('server.view', project.id));
  const cards = document.getElementById('hostCards');
  const empty = document.getElementById('hostsEmpty');
  document.getElementById('hostExplorer').hidden = !projects.length;
  empty.hidden = Boolean(projects.length);
  if (!projects.length) {
    hostLibrary.scope = 'all';
    hostLibrary.group = '';
    cards.replaceChildren();
    document.getElementById('hostFolderList').replaceChildren();
    const canCreate = activeWorkspaceCanCreateServer();
    const title = canCreate ? 'No hosts yet' : 'No hosts assigned';
    const copy = canCreate ? 'Use + beside Hosts to add your first host.'
      : 'Ask a workspace admin to assign at least one host to your account.';
    empty.innerHTML = icon('server') + '<h2>' + title + '</h2><p>' + copy + '</p>';
    return;
  }

  const groups = groupProjects(projects);
  const favorites = projects.filter((project) => project.pinned);
  const group = groups.find((item) => item.name === hostLibrary.group);
  if (hostLibrary.scope === 'group' && !group) {
    hostLibrary.scope = 'all';
    hostLibrary.group = '';
    cards.scrollTop = 0;
  }
  renderHostNavigation(groups, projects.length, favorites.length);
  const starred = hostLibrary.scope === 'favorites';
  const query = document.getElementById('hostQuery').value.trim().toLowerCase();
  const scoped = group ? group.items : starred ? favorites : projects;
  const visible = query ? scoped.filter((project) => matchesHostQuery(project, query)) : scoped;
  const mark = document.getElementById('hostCollectionIcon');
  mark.className = group ? 'tone' + groups.indexOf(group) % 4 : hostLibrary.scope;
  mark.innerHTML = icon(group ? 'folderOpen' : starred ? 'star' : 'server');
  document.getElementById('hostCollectionTitle').textContent = group ? group.name : starred ? 'Favorites' : 'All hosts';
  document.getElementById('hostQuantity').textContent = serverCountLabel(visible.length);

  const order = hostSortOrder();
  const sort = document.getElementById('hostSort');
  sort.dataset.order = order;
  sort.querySelector('span').textContent = order === 'custom' ? 'Custom' : 'Name';
  sort.title = order === 'asc' ? 'Sort by name, descending'
    : order === 'desc' && state.hostOrder.custom ? 'Restore custom order' : 'Sort by name, ascending';
  sort.setAttribute('aria-label', sort.title);
  sort.disabled = visible.length < 2;
  if (!visible.length) {
    cards.innerHTML = query ? '<p class="hostNoFavorites">No matching hosts</p>'
      : '<p class="hostNoFavorites">No favorites yet. Star a host to see it here.</p>';
    return;
  }

  if (hostLibrary.scope === 'all') {
    const collapsed = query ? hostLibrary.searchCollapsed : hostLibrary.collapsed;
    const matches = query ? new Set(visible) : null;
    const sections = [];
    for (const [index, folder] of groups.entries()) {
      const items = matches ? folder.items.filter((project) => matches.has(project)) : folder.items;
      if (!items.length) continue;
      // groupProjects already applied the saved drag order.
      const ordered = order === 'custom' ? items : sortServerProjects(items);
      const rows = ordered.map((project) => hostLibraryItem(project, false));
      sections.push(hostGroupSection(folder.name, index, rows, collapsed, 'hostResults'));
    }
    cards.replaceChildren(...sections);
    return;
  }

  const sorted = sortServerProjects(visible);
  const pinned = sorted.filter((project) => project.pinned);
  const split = pinned.length > 0 && pinned.length < sorted.length;
  const section = (items, featured) => {
    const grid = document.createElement('div');
    grid.className = featured ? 'hostPinned' : 'hostResults';
    grid.append(...items.map((project) => hostLibraryItem(project, featured)));
    return grid;
  };
  const grids = [];
  if (split) grids.push(section(pinned, true));
  grids.push(section(split ? sorted.filter((project) => !project.pinned) : sorted, false));
  cards.replaceChildren(...grids);
}

function hostLastUsed(id) {
  const used = hostLibrary.lastUsed.get(id);
  if (!used) return '—';
  const minutes = Math.floor((Date.now() - used) / 60000);
  if (!minutes) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? hours + (hours === 1 ? ' hour ago' : ' hours ago') : new Date(used).toLocaleDateString();
}

function hostLibraryItem(project, featured) {
  const live = serverPrimaryConnectionActive(project);
  const name = escapeHtml(project.name || 'Untitled host');
  const address = escapeHtml(serverHost(project));
  const unavailable = hostConnectionUnavailable(project, live);
  const limited = state.setup.mode === 'local' && !live && unavailable && serverHost(project)
    && !activeWorkspaceCanUseServer(isRdpProject(project) ? 'server.desktop' : project.ssh?.host ? 'server.terminal.open' : 'server.files.read', project.id);
  const files = limited && !isRdpProject(project) && activeWorkspaceCanUseServer('server.files.read', project.id);
  const action = limited ? files ? 'Files' : 'Access' : live ? 'Resume' : 'Connect';
  const primaryAction = limited ? files ? 'files' : 'access' : 'launch';
  const count = getTerminalTabs(project.id)?.filter(tab => tab.connected || tab.mcpSessionId).length || 0;
  const sessions = count
    ? `<button type="button" data-host-action="sessions" aria-haspopup="menu" class="sessionPick" title="Choose a terminal">${count} ${count === 1 ? 'terminal' : 'terminals'}${icon('down')}</button>`
    : `<span class="cardTime">${live ? connectedServicesForProject(project).join(' + ') : '—'}</span>`;
  const status = `<span class="cardStatus"><i class="dot${live ? ' on' : ''}"></i>${live ? 'Connected' : 'Offline'}</span>`;
  const protocol = isRdpProject(project) ? windowsConnectionProtocol(project).toUpperCase()
    : project.ssh?.host ? 'SSH' : fileProtocolLabel(project);
  const glyph = isRdpProject(project) ? 'monitor' : project.ssh?.host ? 'terminal' : 'folder';
  const lastUsed = hostLibrary.lastUsed.has(project.id) ? ` title="Last used ${hostLastUsed(project.id)}"` : '';
  const service = `<span class="cardTime"${lastUsed}>${featured ? '' : icon(glyph)}${escapeHtml(protocol)}</span>`;
  const details = `${status}<span class="cardDivider"></span>${live ? sessions : service}`;
  const access = state.setup.mode === 'local' ? collaboration.hostBadge(project.id) : '';
  const canEdit = activeWorkspaceCanUseServer('server.update', project.id);
  const star = canEdit
    ? `<button type="button" class="ico server-inventory-favorite fav ${project.pinned ? 'isFav' : ''}"
        data-host-action="favorite" aria-pressed="${Boolean(project.pinned)}" title="${project.pinned ? 'Remove from favorites' : 'Add to favorites'}" aria-label="Favorite ${name}">${icon('star')}</button>`
    : project.pinned ? `<span role="img" class="hostStar isFav" aria-label="Favorite">${icon('star')}</span>` : '';
  const options = `<button type="button" data-host-action="options" class="ico dots" aria-haspopup="menu" aria-label="Options for ${name}" title="Options for ${name}">${icon('more')}</button>`;
  const addressButton = `<button type="button" data-host-action="copy" class="copyAddress" title="Copy IP address" aria-label="Copy ${address}" ${address ? '' : 'disabled'}><span class="ellipsis">${address || 'No address'}</span>${icon('copy')}</button>`;
  const launch = `<button type="button" class="cardAction" data-host-action="${primaryAction}" aria-label="${action} ${name}" title="${escapeHtml(limited ? action : unavailable || action)}" ${unavailable && !limited ? 'disabled' : ''}>${action}${icon(limited ? files ? 'folder' : 'shield' : live ? 'cardArrow' : 'cardLaunch')}</button>`;
  const tile = `<div class="systemTile ${isRdpProject(project) ? 'windows' : escapeHtml(project.serverType)}">${serverTypeIcon(project.serverType)}</div>`;
  const title = `<h3 class="ellipsis" title="${name}">${name}</h3>`;
  const row = document.createElement('article');
  row.className = 'card' + (live ? ' joined' : '');
  row.dataset.hostId = project.id;
  row.draggable = canEdit;
  row.setAttribute('aria-label', project.name || 'Untitled host');
  row.innerHTML = featured ? `<div class="hostFeaturedRow">
      ${tile}
      <div class="cardIdentity">
        <div class="hostFeaturedName">${title}${star}</div>
        ${addressButton}
        <div class="hostFeaturedStatus">${details}</div>
      </div>
      <div class="hostFeaturedTools">${access}${launch}${options}</div>
    </div>` : `<div class="cardHead">
      ${tile}
      <div class="cardIdentity">${title}${addressButton}</div>
      <div class="cardTools">${access}${star}${options}</div>
    </div>
    <div class="cardFoot">${details}<span class="stretch"></span>${launch}</div>`;
  return row;
}

async function openHostShell(project, tab) {
  await openProject(project.id);
  if (state.activeProject?.id !== project.id || state.currentView !== 'project') return;
  setProjectTab('ssh');
  if (tab) activateTerminalTab(tab.tabId);
  else if (getTerminalSession()?.sessionId || getTerminalSession()?.readOnly) await openNewTerminalTab();
  else await connectTerminal();
}

async function handleHostAction(event) {
  const row = event.target.closest('[data-host-id]');
  const project = state.projects.find((item) => String(item.id) === row?.dataset.hostId);
  if (!project || !activeWorkspaceCanUseServer('server.view', project.id)) return;
  const button = event.target.closest('button');
  const live = serverPrimaryConnectionActive(project);
  const canConnect = activeWorkspaceCanUseServer('server.terminal.open', project.id);
  const canEdit = activeWorkspaceCanUseServer('server.update', project.id);
  const launch = () => connectPickedHost(String(project.id));
  const create = { label: 'New terminal', icon: 'plus', action: () => openHostShell(project), disabled: !canConnect };
  try {
    switch (button?.dataset.hostAction) {
      case 'access':
        return collaboration.showAccess(project);
      case 'files':
        return openFileHost(project);
      case 'favorite': {
        if (!canEdit) return;
        const pinned = !project.pinned;
        const focused = document.activeElement === button;
        const saved = await withButtonLoading('project:pin:' + project.id, button,
          () => saveProject({ ...project, pinned }));
        if (!saved) return;
        const restoreFocus = focused && (document.activeElement === document.body || document.activeElement === button);
        renderProjects();
        if (restoreFocus) {
          const favorite = els.projectGrid.querySelector('[data-host-id="' + CSS.escape(String(project.id)) + '"] .fav');
          (favorite || document.querySelector('#hostNavigation [aria-current="true"]'))?.focus({ preventScroll: true });
        }
        showToast(pinned ? 'Host added to favorites' : 'Host removed from favorites');
        return;
      }
      case 'copy':
        await navigator.clipboard.writeText(serverHost(project));
        showToast('Address copied');
        return;
      case 'sessions':
        return openToolMenu(event, [
          ...getTerminalTabs(project.id)
            .filter(tab => tab.connected || tab.mcpSessionId)
            .map((tab) => ({
              label: terminalTabDisplayLabel(tab),
              icon: tab.readOnly ? 'cpu' : 'terminal',
              checked: getTerminalSession(project.id) === tab,
              action: () => openHostShell(project, tab)
            })),
          { ...create, separator: true }
        ]);
      case 'options': {
        const items = [
          {
            label: live ? 'Resume' : 'Connect',
            icon: 'terminal',
            disabled: Boolean(hostConnectionUnavailable(project, live)),
            action: launch
          },
          { label: 'Open host', icon: 'server', action: () => openProject(project.id) }
        ];
        if (!isRdpProject(project)) {
          if (project.ssh?.host) items.push({ ...create, label: live ? create.label : 'Connect as…' });
          items.push({
            label: 'Open ' + fileProtocolLabel(project),
            icon: 'folder',
            action: () => openFileHost(project),
            disabled: !activeWorkspaceCanUseServer('server.files.read', project.id)
          });
        }
        if (state.setup.mode === 'local') {
          items.push({ label: 'Host access', icon: 'users', action: () => collaboration.showAccess(project) });
          if (activeWorkspaceCanUseServer('server.command.execute', project.id)) {
            for (const command of project.commands) {
              items.push({ label: 'Run · ' + command, icon: 'terminal', action: () => collaboration.runCommand(project, command) });
            }
          }
        }
        if (canEdit)
          items.push({
            label: project.pinned ? 'Remove favorite' : 'Add favorite',
            icon: 'star',
            action: () => row.querySelector('.fav').click()
          });
        if (canEdit || activeWorkspaceCanUseServer('server.delete', project.id))
          items.push({
            label: canEdit ? 'Edit host' : 'Host details',
            icon: 'edit',
            separator: true,
            action: async () => {
              await openProject(project.id);
              if (state.activeProject?.id === project.id) openEditModal();
            }
          });
        if (activeWorkspaceCanCreateServer() && canEdit)
          items.push({
            label: 'Duplicate host',
            icon: 'copy',
            action() {
              openCreateModal();
              if (state.modalMode === 'create')
                fillModal({ ...structuredClone(project), id: '', name: project.name + ' copy', pinned: false });
            }
          });
        if (live)
          items.push({
            label: 'Disconnect',
            icon: 'disconnect',
            action: () => {
              const tab = [...els.connectedServerTabs.children].find(
                (el) => el.dataset.serverId === String(project.id)
              );
              if (tab) return closeConnectedServerTab(tab);
            }
          });
        return openToolMenu(event, items);
      }
      default:
        if (!button && window.getSelection()?.toString()) return;
        await launch();
    }
  } catch (error) {
    showAlert(error.message);
  }
}
