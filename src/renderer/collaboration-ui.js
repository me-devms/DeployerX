// The main process supplies scoped snapshots and SSH activity. Keep these
// transient and separate from the saved SSH/FTP login accounts in a host.
const collaboration = (() => {
  const byId = id => document.getElementById(id);
  const enabled = () => state.setup.mode === 'local';
  const isDeviceOwner = () => state.setup.primary && state.auth.session?.deviceOwner;
  const peopleFor = id => (state.teams.people || []).filter(m => m.serverIds.includes(id));
  const activeFor = id => presence.filter(m => m.projectId === id);
  const panel = byId('localAccountPanel');
  const form = byId('localAccountForm');
  const dialog = byId('collaborationDialog');
  const content = byId('collaborationDetail');
  let presence = [];
  let revision = 0;

  function signIn(mode = 'login') {
    const lan = state.setup.lan;
    const setup = mode === 'enable';
    const joining = mode === 'register';
    const temporary = mode === 'temporary';
    const login = mode === 'login';
    setSetupVisibility(true);
    els.setupModal.classList.add('auth-mode');
    els.setupModal.classList.remove('workspace-selection-mode');
    for (const other of els.setupModal.querySelectorAll('.auth-panel')) other.classList.toggle('hidden', other !== panel);
    form.reset();
    form.dataset.mode = mode;
    byId('localAccountTitle').textContent = setup ? 'Set up local users' : joining ? 'Create a local account' : temporary ? 'Set your password' : 'Local sign-in';
    byId('localAccountDescription').textContent = setup
      ? 'Your existing local hosts will move into this workspace. You’ll need your password to sign in on this device. Email recovery is unavailable.'
      : joining ? 'Use your email to create an account. If your invitation includes a workspace address, choose Join shared workspace after sign-in.'
      : temporary ? 'Replace your temporary password to access your workspace.'
      : 'Sign in to a workspace on this device.';
    byId('loginJoinLan').hidden = Boolean(lan) || !login;
    byId('lanDisconnect').hidden = !lan || temporary;
    byId('localJoinCode').previousElementSibling.textContent = lan && joining ? 'Invitation code' : 'Local invitation code (optional)';
    if (lan && !temporary) {
      byId('localAccountTitle').textContent = joining ? 'Accept LAN invitation' : 'LAN sign-in';
      byId('localAccountDescription').textContent = lan.workspace + ' · ' + lan.address + '. ' +
        (joining ? 'Enter the invited email, the one-time code and a new password for this host.'
          : 'Use your account on this host. New here? Create an account with your invitation code.');
    }
    for (const [id, visible] of Object.entries({
      localTeamName: setup, localName: setup || joining, localEmail: !temporary,
      localJoinCode: joining || (login && Boolean(lan)), localTemporary: temporary, localConfirm: !login
    })) {
      const input = byId(id);
      input.closest('label').hidden = !visible;
      input.required = visible && (id !== 'localJoinCode' || Boolean(lan && joining));
      input.disabled = !visible;
    }
    byId('localPasswordLabel').textContent = temporary ? 'New password' : 'Password';
    byId('localPassword').autocomplete = login ? 'current-password' : 'new-password';
    byId('localAccountError').hidden = true;
    byId('localAccountSubmit').textContent = setup ? 'Create owner account' : joining ? 'Create account' : temporary ? 'Change password' : 'Sign in';
    byId('localAccountSwitch').textContent = setup ? 'Back to local hosts' : joining ? 'Back to sign-in' : temporary ? 'Sign out' : 'Create account or use an invitation code';
    form.querySelector('input:enabled').focus();
  }

  async function enter(result) {
    if (result.lan) state.setup.lan = result.lan;
    if (typeof result.primary === 'boolean') state.setup.primary = result.primary;
    applySetupState({ setupComplete: true, mode: 'local', session: result.session });
    if (state.setup.lan && !state.setup.lan.online) return lanUI.showJoin(state.setup.lan);
    if (!result.session) return signIn();
    if (result.session.mustChangePassword) return signIn('temporary');
    panel.classList.add('hidden');
    resetWorkspaceData();
    applyTeamSnapshot(result.teams);
    presence = await window.deployerx.localPresence();
    if (!state.teams.activeTeam || state.teams.teams.length > 1 || state.teams.invites.length) return showWorkspaceSetupPanel();
    await enterCloudWorkspace();
  }

  const cleanError = error => String(error?.message || error).replace(/^Error invoking remote method '[^']+':\s*(Error: )?/i, '');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const mode = form.dataset.mode;
    const password = byId('localPassword').value;
    const input = { email: byId('localEmail').value, password, displayName: byId('localName').value.trim(),
      code: byId('localJoinCode').value, workspaceName: byId('localTeamName').value.trim() };
    const api = window.deployerx;
    const button = byId('localAccountSubmit');
    if (button.disabled) return;
    try {
      if (mode !== 'login' && password !== byId('localConfirm').value) throw new Error('Passwords must match.');
      button.disabled = byId('localAccountSwitch').disabled = true;
      const result = mode === 'enable' ? await api.enableLocalAccounts(input)
        : mode === 'temporary' ? await api.changePassword({ currentPassword: byId('localTemporary').value, newPassword: password })
        : mode === 'register' ? await api.register(input) : await api.login(input);
      form.reset();
      if (mode === 'enable') state.setup.primary = true;
      await enter(result);
      if (mode === 'enable') {
        setSettingsTab('members');
        showView('team');
        if (result.migrationWarning) showAlert(result.migrationWarning);
      }
    } catch (error) {
      byId('localAccountError').textContent = cleanError(error);
      byId('localAccountError').hidden = false;
    } finally {
      button.disabled = byId('localAccountSwitch').disabled = false;
    }
  });
  byId('localAccountSwitch').addEventListener('click', async () => {
    const mode = form.dataset.mode;
    if (mode === 'temporary') return logout(false);
    if (mode === 'enable') {
      form.reset();
      panel.classList.add('hidden');
      return setSetupVisibility(false);
    }
    signIn(mode === 'login' ? 'register' : 'login');
  });

  function signOut() {
    dialog.close();
    setSetupVisibility(true);
    panel.classList.add('hidden');
    location.reload();
  }

  function initialize() {
    sharingUI.initialize();
    byId('localCloudSignIn').addEventListener('click', async () => {
      closeTopProfileMenu();
      if (!await confirmDangerousAction('Switch to cloud sign-in?',
        'Local sessions will close. Your local accounts and hosts stay on this device.', 'Continue')) return;
      try {
        await window.deployerx.setSetupMode('cloud');
        location.reload();
      } catch (error) { showAlert(cleanError(error)); }
    });
    byId('welcomeWorkspaces').addEventListener('click', async () => {
      await activateOfflineMode();
      if (state.setup.mode === 'offline') signIn('enable');
    });
    for (const gate of document.querySelectorAll('.settings-login-gate')) {
      const button = document.createElement('button');
      button.textContent = 'Set up local users';
      button.type = 'button';
      button.className = 'button solid local-setup';
      button.addEventListener('click', () => signIn('enable'));
      gate.prepend(button);
      const join = document.createElement('button');
      join.textContent = 'Join on LAN';
      join.type = 'button';
      join.className = 'button outline lan-join';
      join.dataset.joinLan = '';
      button.after(join);
    }
    lanUI.initialize();
    for (const id of ['openLocalWindow', 'memberWindow']) {
      byId(id).addEventListener('click', async () => {
        closeTopProfileMenu();
        try { await window.deployerx.openLocalWindow(); }
        catch (error) { showAlert(error.message); }
      });
    }
    window.deployerx?.onLocalPresence?.(people => {
      if (!enabled()) return;
      presence = people;
      renderLive();
    });
    window.deployerx?.onLocalChange?.(() => refresh().catch(error => showAlert(error.message)));
    window.deployerx?.onLocalSignOut?.(signOut);
  }

  function reset() {
    ++revision;
    presence = [];
    dialog.close();
    content.replaceChildren();
    renderLive();
  }

  async function refreshPresence() {
    const scope = activeProjectLoadWorkspaceId();
    const people = await window.deployerx.localPresence().catch(() => []);
    if (scope !== activeProjectLoadWorkspaceId()) return;
    presence = people;
    renderLive();
  }

  async function refresh() {
    if (!enabled() || !state.auth.session || state.auth.session.mustChangePassword) return;
    const request = ++revision;
    const scope = activeProjectLoadWorkspaceId();
    const result = await window.deployerx.authSession();
    if (request !== revision || scope !== activeProjectLoadWorkspaceId() || state.auth.session?.uid !== result.session?.uid) return;
    const before = state.teams.activeTeam;
    const after = result.teams.activeTeam;
    const accessChanged = JSON.stringify(before) !== JSON.stringify(after);
    if (accessChanged) {
      dialog.close();
      content.replaceChildren();
      if (!els.projectModal.classList.contains('hidden')) setModalVisible(false, els.projectModal);
      els.projectModalForm.reset();
      state.modalDraft = blankProject();
      state.modalSshUsers = [];
      state.modalFtpUsers = [];
      if (state.terminalUserPrompt) closeTerminalUserPrompt(null, { restoreFocus: false });
      if (!els.addWorkspaceUserModal.classList.contains('hidden')) closeAddWorkspaceUserModal();
      if (before?.id !== after?.id || !after) resetWorkspaceData();
    }
    state.auth.session = result.session;
    applyTeamSnapshot(result.teams);
    if (!after) {
      if (before || els.workspaceCreatePanel.classList.contains('hidden')) showWorkspaceSetupPanel();
      return;
    }
    await refreshProjects();
    if (request !== revision) return;
    renderTeamView();
    if (accessChanged) showView(state.currentView);
  }

  function settings() {
    sharingUI.sync();
    lanUI.sync();
    const local = enabled();
    const allowed = !local || (isDeviceOwner() && state.teams.activeTeam?.role === 'owner');
    byId('openLocalWindow').hidden = !local || !state.auth.session;
    byId('localCloudSignIn').hidden = !local || !isDeviceOwner();
    byId('localMemberInfo').hidden = !local;
    byId('localAccessSummary').textContent = local && state.teams.activeTeam
      ? workspaceRoleLabel(state.teams.activeTeam.role) + ' · ' +
        (state.teams.activeTeam.serverIds.includes('*') ? 'All hosts' : state.projects.length + ' assigned') +
        ' · ' + (activeWorkspaceCan('server.terminal.open') ? 'Interactive SSH' : activeWorkspaceCan('server.command.execute') ? 'Saved commands only' : 'No shell access') : '';
    byId('importLocalToCloudButton').closest('.backup-operation-row').hidden = local;
    byId('settingsExportAccountButton').disabled = !allowed;
    byId('settingsImportAccountButton').disabled = !allowed;
    for (const gate of document.querySelectorAll('.local-setup')) gate.hidden = state.setup.mode !== 'offline';
    for (const item of els.settingsNavItems) if (item.dataset.settingsTab === 'integrations') item.hidden = !allowed;
    if (!allowed && state.settingsTab === 'integrations') state.settingsTab = 'members';
    if (local) {
      byId('settingsMode').textContent = 'v' + state.app.version + (state.setup.lan ? ' · LAN workspace' : ' · Local accounts');
      byId('addWorkspaceUserPassword').minLength = 8;
      byId('addWorkspaceUserPassword').placeholder = 'At least 8 characters';
      const copy = byId('addWorkspaceUserMethodInvite').parentElement.querySelector('.workspace-user-method-copy');
      const emailInvitation = state.teams.activeTeam?.published || state.teams.activeTeam?.remote;
      copy.querySelector('strong').textContent = emailInvitation ? 'Email invitation' : 'Local invitation';
      if (!emailInvitation) copy.querySelector('small').textContent = 'Share a one-time code privately. Recipients can join on this computer or use the owner’s LAN link.';
      document.querySelector('.profile-password-hint').textContent = 'Minimum 8 characters';
      els.addWorkspaceUserBlockedCommands.closest('label').querySelector('small').textContent =
        'One exact command per line. Blocking commands also disables interactive SSH, desktop, credential changes, file writes and deletion.';
    }
  }

  function avatar(person) {
    const name = person.displayName || person.email || 'User';
    const color = [...person.uid].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 5;
    return '<span class="collab-avatar color-' + color + (person.connections ? ' is-live' : '') +
      (person.activity ? ' is-busy' : '') + '" title="' + escapeHtml(name) + '">' +
      escapeHtml(identityInitials(name)) + '</span>';
  }
  function stack(people, max = 3) {
    return '<span class="collab-stack">' + people.slice(0, max).map(avatar).join('') +
      (people.length > max ? '<span class="collab-avatar">+' + (people.length - max) + '</span>' : '') + '</span>';
  }
  function connectionText(person) {
    const action = person.activity === 'executing' ? 'Running command' : person.activity === 'typing' ? 'Typing…' : 'Connected';
    return action + (person.connections > 1 ? ' · ' + person.connections + ' sessions' : '');
  }
  function liveRows(people) {
    return people.map(user => '<div class="collab-user">' + avatar(user) + '<strong>' +
      escapeHtml(user.displayName) + (state.auth.session.uid === user.uid ? ' (you)' : '') +
      '</strong><small>' + connectionText(user) + '</small></div>').join('');
  }
  function hostBadge(id) {
    if (!enabled()) return '';
    const assigned = peopleFor(id);
    const online = activeFor(id);
    const people = online.length ? online : assigned;
    const label = online.length ? 'Connected' : 'Host access';
    const description = label + ' · ' + people.map(p => p.displayName + (p.activity ? ' (' + p.activity + ')' : '')).join(', ');
    return '<button type="button" class="host-access" data-host-action="access" title="' +
      escapeHtml(description) + '" aria-label="' + escapeHtml(description) + '">' + stack(people, 2) + '</button>';
  }
  function renderLive() {
    const button = byId('sshPresence');
    const list = byId('sshPresenceList');
    const active = activeFor(state.activeProject?.id);
    button.hidden = !enabled() || !active.length;
    if (button.hidden) {
      if (list.matches(':popover-open')) list.hidePopover();
      list.replaceChildren();
    } else {
      const busy = active.find(u => u.activity && u.uid !== state.auth.session.uid) || active.find(u => u.activity);
      const label = busy ? (busy.uid === state.auth.session.uid ? 'You' : busy.displayName.split(' ')[0]) +
        (busy.activity === 'typing' ? ' typing…' : ' running a command') : active.length + ' connected';
      button.innerHTML = stack(active) + '<span class="ellipsis">' + escapeHtml(label) + '</span>';
      button.title = active.map(user => user.displayName + ' · ' + connectionText(user)).join('\n');
      button.setAttribute('aria-label', button.title);
      list.innerHTML = '<strong>Connected to ' + escapeHtml(state.activeProject.name) + '</strong>' + liveRows(active);
    }
    for (const badge of document.querySelectorAll('.host-access')) {
      const id = badge.closest('[data-host-id]')?.dataset.hostId;
      if (id) badge.outerHTML = hostBadge(id);
    }
    if (dialog.open && dialog.dataset.host) {
      const host = state.projects.find(p => p.id === dialog.dataset.host);
      if (host) showAccess(host);
      else dialog.close();
    }
  }
  function details(title, html, id = '', symbol = 'terminal') {
    actionPrompt.setSymbol(dialog, id ? 'users' : symbol);
    const invite = symbol === 'mail';
    dialog.querySelector('.prompt-close').hidden = !invite;
    dialog.querySelector('footer [data-prompt-close]').hidden = invite;
    byId('copyLocalInvite').hidden = !invite;
    byId('draftLocalInvite').hidden = !invite || Boolean(state.setup.lan);
    byId('collaborationTitle').textContent = title;
    content.innerHTML = html;
    dialog.dataset.host = id;
    if (!dialog.open) dialog.showModal();
  }
  function showAccess(project) {
    const online = activeFor(project.id);
    const others = peopleFor(project.id).filter(user => !online.some(peer => peer.uid === user.uid));
    const capabilities = state.teams.permissionCatalog
      .filter(item => item.key.startsWith('server.') && item.key !== 'server.create' && activeWorkspaceCanUseServer(item.key, project.id))
      .map(item => escapeHtml(item.label));
    details(project.name + ' · Host access', '<h3>Your permissions</h3><p>' + capabilities.join(' · ') + '</p>' +
      (online.length ? '<h3>Connected now</h3>' + liveRows(online) : '') +
      (others.length ? '<h3>Assigned</h3>' + others.map(user => '<div class="collab-user">' + avatar(user) +
        '<strong>' + escapeHtml(user.displayName) + '</strong></div>').join('') : ''), project.id);
  }
  async function draftInvitation(invite) {
    try {
      await window.deployerx.composeTeamInvite({ teamId: invite.teamId, inviteId: invite.id });
    } catch {
      showAlert('Could not open your email app. Share the invitation details privately.');
    }
  }

  function invitation(code) {
    const invite = state.teams.teamInvites.find(item => item.canShare && item.code === code);
    if (!invite) return;
    details('Local invitation', '<p>Send this code to <strong>' + escapeHtml(invite.email) + '</strong>. The recipient can enter it at sign-up or under <strong>Workspace invitations</strong> after signing in.</p><code>' +
      escapeHtml(code) + '</code>', '', 'mail');
    byId('copyLocalInvite').textContent = 'Copy code';
    byId('draftLocalInvite').onclick = () => draftInvitation(invite);
    if (lanUI.hosting()) {
      const hint = document.createElement('p');
      hint.textContent = 'To join from another computer, also send the link from Manage LAN sharing.';
      content.append(hint);
    }
    byId('copyLocalInvite').onclick = async event => {
      await navigator.clipboard.writeText(code);
      event.target.textContent = 'Copied';
    };
  }
  async function runCommand(project, command) {
    if (!await confirmDangerousAction('Run on ' + project.name + '?', command, 'Run command')) return;
    const scope = activeProjectLoadWorkspaceId();
    details('Running on ' + project.name, '<pre>' + escapeHtml(command) + '</pre>');
    try {
      const result = await window.deployerx.runSavedCommand({ projectId: project.id, command });
      if (!dialog.open || activeProjectLoadWorkspaceId() !== scope) return;
      details(project.name + ' · Exit ' + (result.code ?? 'unknown'), '<pre>' +
        escapeHtml(result.output || 'No output') + (result.truncated ? '\nOutput truncated' : '') + '</pre>');
    } catch (error) {
      if (dialog.open) details('Command stopped', '<p>' + escapeHtml(cleanError(error)) + '</p>', '', 'error');
    }
  }
  function fillHost(project) {
    const field = byId('hostAssignment');
    const list = byId('hostAssignmentList');
    const editing = Boolean(project.id);
    const manage = !editing || activeWorkspaceCanUseServer('server.manage', project.id);
    field.hidden = !enabled() || !activeWorkspaceCan('members.update');
    list.replaceChildren();
    byId('hostCommandEditor').hidden = !enabled() || !manage || !activeWorkspaceCan('server.manage');
    byId('hostCommandEditor').open = false;
    byId('hostCommands').value = enabled() && manage ? project.commands.join('\n') : '';
    els.modalServerType.disabled = enabled() && !manage;
    els.projectModalForm.classList.toggle('metadata-only', enabled() && !manage);
    if (field.hidden) return;
    list.innerHTML = state.teams.members.map(user => {
      const all = user.serverIds.includes('*');
      const selected = all || user.serverIds.includes(project.id) || user.uid === state.auth.session.uid;
      const view = workspaceAccessCan(user, 'server.view') && (user.visibleModules.includes('*') || user.visibleModules.includes('hosts'));
      const locked = !user.manageable || !view || user.suspended;
      const reason = user.suspended ? 'Suspended' : !view ? 'No view access' : all ? 'All hosts' : workspaceRoleLabel(user.role);
      return '<label><input type="checkbox" data-assignee="' + escapeHtml(user.uid) + '" ' +
        (selected && view ? 'checked ' : '') + (locked ? 'disabled ' : '') + (all ? 'data-all ' : '') + '/>' +
        avatar(user) + '<span class="ellipsis">' + escapeHtml(user.displayName || user.email) + '</span><small>' + reason + '</small></label>';
    }).join('');
    list.onchange = () => {
      field.querySelector('small.field-note').textContent = list.querySelector('[data-all]:not(:checked):enabled')
        ? 'Removing an All hosts user converts their access to the other current hosts. Future hosts will need assignment.'
        : 'Workspace permissions still apply to every assigned user.';
    };
    list.onchange();
  }
  function readHost() {
    if (!enabled()) return {};
    const assignmentChanges = [...byId('hostAssignmentList').querySelectorAll('input:enabled')]
      .filter(input => input.checked !== input.defaultChecked)
      .map(input => ({ uid: input.dataset.assignee, assigned: input.checked }));
    const original = state.modalDraft.commands || [];
    const text = byId('hostCommands').value;
    const commands = isRdpModal() ? [] : text === original.join('\n') ? original : text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    return assignmentChanges.length ? { assignmentChanges, commands } : { commands };
  }
  return { initialize, signIn, signOut, enter, reset, settings, enabled, isDeviceOwner, refresh, hostBadge, showAccess,
    renderLive, refreshPresence, draftInvitation, invitation, runCommand, fillHost, readHost };
})();
