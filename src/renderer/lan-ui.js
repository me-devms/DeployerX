const lanUI = (() => {
  const el = id => document.getElementById(id);
  const api = window.deployerx;
  const dialog = el('lanDialog');
  const indicator = el('lanIndicator');
  const panel = el('lanPanel');
  const clean = error => String(error?.message || error).replace(/^Error invoking remote method '[^']+':\s*(Error: )?/i, '');
  const canShare = () => state.setup.mode === 'local' && state.setup.primary &&
    state.auth.session?.deviceOwner && state.teams.activeTeam?.role === 'owner' && !state.teams.activeTeam.remote;
  let sharing = null;
  let revision = 0;

  function error(id, value) {
    const box = el(id);
    box.hidden = !value;
    box.textContent = value ? clean(value) : '';
  }

  function showJoin(info) {
    setSetupVisibility(true);
    els.setupModal.classList.add('auth-mode');
    els.setupModal.classList.remove('workspace-selection-mode');
    for (const other of els.setupModal.querySelectorAll('.auth-panel')) other.classList.toggle('hidden', other !== panel);
    el('lanConnectForm').reset();
    el('lanRetry').hidden = !info.retry;
    error('lanJoinError', info.message);
    el('lanLink').focus();
  }

  async function connect(retry) {
    const button = el('lanConnect');
    if (button.disabled) return;
    button.disabled = el('lanRetry').disabled = true;
    button.textContent = 'Connecting…';
    error('lanJoinError');
    try {
      const lan = await api.connectLan(retry ? '' : el('lanLink').value.trim());
      el('lanConnectForm').reset();
      await collaboration.enter({ lan, primary: false, session: null });
    } catch (reason) {
      error('lanJoinError', reason);
    } finally {
      button.disabled = el('lanRetry').disabled = false;
      button.textContent = 'Connect';
    }
  }

  function sync() {
    const lan = state.setup.lan;
    document.body.classList.toggle('lan-guest', Boolean(lan));
    if (!canShare() || sharing?.teamId !== state.teams.activeTeam?.id) {
      sharing = null;
      if (dialog.open) dialog.close();
    }
    el('lanShare').hidden = !canShare();
    el('lanShare').textContent = sharing?.link ? 'Manage LAN sharing' : 'Share on LAN';
    indicator.hidden = !sharing?.link && !lan?.online;
    if (indicator.hidden) return;
    indicator.textContent = lan ? 'LAN · Connected' : 'Sharing · ' + sharing.peers.length;
    indicator.title = lan ? lan.workspace + ' on ' + lan.address : 'Manage LAN sharing for ' + sharing.name;
  }

  function render(result) {
    if (!canShare() || state.teams.activeTeam.id !== result.teamId) return;
    if (sharing?.link !== result.link) el('lanCopy').textContent = 'Copy LAN link';
    sharing = result;
    sync();
    el('lanWorkspace').textContent = result.name;
    el('lanInstructions').textContent = state.teams.activeTeam.published
      ? 'Send the LAN link to a local member. For a new LAN member, use Add user → Create user and share their temporary password privately.'
      : 'Send the private LAN link to your teammate. For a new account, also share their one-time invitation code from Add user.';
    el('lanStartForm').hidden = Boolean(result.link);
    el('lanActive').hidden = !result.link;
    el('lanStart').hidden = Boolean(result.link);
    el('lanStop').hidden = !result.link;
    dialog.dataset.tone = result.link ? 'danger' : 'default';
    error('lanHostError');
    if (!result.link) {
      const select = el('lanAdapter');
      const previous = select.value;
      select.replaceChildren(...result.interfaces.map(item => new Option(item.name + ' · ' + item.address, item.address)));
      if (result.interfaces.some(item => item.address === previous)) select.value = previous;
      el('lanStart').disabled = !result.interfaces.length;
      if (!result.interfaces.length) error('lanHostError', 'Connect to a private IPv4 network, then reopen this dialog.');
      return;
    }
    el('lanAddress').textContent = result.link.split('/')[2];
    el('lanPeerCount').textContent = 'Connected devices · ' + result.peers.length;
    el('lanPeers').replaceChildren(...result.peers.map(peer => {
      const item = document.createElement('li');
      const address = document.createElement('small');
      item.textContent = peer.name;
      address.textContent = peer.address;
      item.append(address);
      return item;
    }));
  }

  async function refresh(open = false) {
    if (!canShare()) return sync();
    const request = ++revision;
    try {
      const result = await api.lanStatus();
      if (request !== revision) return;
      render(result);
      if (open && canShare() && !dialog.open) dialog.showModal();
    } catch (reason) {
      if (open) showAlert(clean(reason));
    }
  }

  async function toggle(start) {
    const button = el(start ? 'lanStart' : 'lanStop');
    if (!sharing || button.disabled) return;
    button.disabled = true;
    try {
      render(start ? await api.startLan({ teamId: sharing.teamId, address: el('lanAdapter').value, port: Number(el('lanPort').value) })
        : await api.stopLan());
    } catch (reason) {
      error('lanHostError', reason);
    } finally {
      button.disabled = false;
    }
  }

  function initialize() {
    for (const button of document.querySelectorAll('[data-join-lan]')) {
      button.addEventListener('click', async () => {
        closeTopProfileMenu();
        try { await api.openLanWindow(); } catch (reason) { showAlert(clean(reason)); }
      });
    }
    el('lanConnectForm').addEventListener('submit', event => { event.preventDefault(); connect(false); });
    el('lanRetry').onclick = () => connect(true);
    el('lanDisconnect').onclick = async () => { await api.logout(); collaboration.signOut(); };
    el('lanShare').onclick = () => refresh(true);
    indicator.onclick = () => {
      if (!state.setup.lan) return refresh(true);
      setSettingsTab('members');
      showView('team');
    };
    el('lanStartForm').addEventListener('submit', event => { event.preventDefault(); toggle(true); });
    el('lanStop').onclick = () => toggle(false);
    el('lanCopy').onclick = async () => {
      if (!sharing?.link) return;
      try {
        api.writeClipboard(sharing.link);
        el('lanCopy').textContent = 'Copied';
      } catch (reason) { error('lanHostError', reason); }
    };
    api?.onLanChange?.(() => refresh());
  }

  return { initialize, sync, showJoin, hosting: () => Boolean(sharing?.link) };
})();
