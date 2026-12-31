const sharingUI = (() => {
  const el = id => document.getElementById(id);
  const api = window.deployerx;
  const dialog = el('sharingDialog');
  const join = el('sharedJoinForm');
  const host = el('sharingHostForm');
  const config = el('sharingConfig');
  const edit = el('sharingEdit').querySelector('input');
  const toggle = el('sharingToggle');
  const links = () => state.teams.linkedHosts || [];
  const clean = error => String(error?.message || error).replace(/^Error invoking remote method '[^']+':\s*(Error: )?/i, '');
  let busy = false;

  function message(text, error = false) {
    const box = el('sharingMessage');
    box.hidden = !text;
    box.textContent = text || '';
    box.classList.toggle('error', error);
  }

  function sync() {
    const team = state.teams.activeTeam;
    const local = state.setup.mode === 'local' && !state.setup.lan && Boolean(state.auth.session);
    el('sharedJoinSettings').hidden = el('sharedJoinChoice').hidden = !local;
    el('sharedHostSettings').hidden = !local || team?.role !== 'owner' || Boolean(team?.remote);
    el('sharedHostStatus').textContent = team?.published
      ? team.sharingAddress ? 'Enabled · ' + team.sharingAddress : 'Offline · Check your sharing settings'
      : 'Host this workspace and send invitations automatically.';
    const offline = links().filter(link => !link.online).length;
    el('sharedJoinChoice').textContent = 'Join shared workspace' + (offline ? ' · ' + offline + ' offline' : '');
    el('sharedHostCount').textContent = links().length
      ? links().length + ' linked · ' + offline + ' offline' : 'Use the address and code from your invitation.';
    const inviteHelp = document.querySelector('.workspace-user-method-copy small');
    if (inviteHelp) inviteHelp.textContent = state.setup.mode === 'cloud'
      ? 'Gmail users get access automatically when they sign in with Google. Other addresses receive an in-app invitation.'
      : team?.published || team?.remote
      ? 'An email with the workspace address and a one-time code will be sent automatically.'
      : 'Share the local code yourself, or enable cross-device sharing in Workspace settings.';
    if (dialog.open && (!local || !host.hidden && host.dataset.team !== team?.id)) dialog.close();
  }

  async function run(task) {
    if (busy) return;
    busy = true;
    message();
    const form = join.hidden ? host : join;
    const buttons = [...form.elements].filter(element => element instanceof HTMLButtonElement);
    for (const button of buttons) button.disabled = true;
    try { await task(); }
    catch (error) { message(clean(error), true); }
    finally {
      busy = false;
      for (const button of buttons) button.disabled = false;
    }
  }

  function apply(snapshot) {
    applyTeamSnapshot(snapshot);
    if (!els.setupModal.classList.contains('hidden')) renderWorkspaceSetupPanel();
    sync();
  }

  function renderLinks() {
    const list = el('sharedLinks');
    list.replaceChildren();
    for (const link of links()) {
      const row = document.createElement('div');
      row.className = 'shared-link';
      const label = document.createElement('span');
      label.textContent = link.origin + ' · ' + (link.online ? 'Connected' : link.error || 'Offline');
      row.append(label);
      if (!link.online) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'button outline compact';
        retry.textContent = 'Retry';
        retry.onclick = () => run(async () => {
          apply(await api.reconnectWorkspaces());
          renderLinks();
        });
        row.append(retry);
      }
      if (link.origin !== state.teams.activeTeam?.origin) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'button plain danger compact';
        remove.textContent = 'Forget';
        remove.onclick = async () => {
          const confirmed = await confirmDangerousAction('Forget this computer?',
            'You’ll need a new code to reconnect.', 'Forget', { address: link.origin });
          if (!confirmed || !dialog.open || !remove.isConnected) return;
          run(async () => {
            apply(await api.forgetWorkspaceHost(link.origin));
            renderLinks();
          });
        };
        row.append(remove);
      }
      list.append(row);
    }
  }

  function openJoin() {
    message();
    el('sharingTitle').textContent = 'Join shared workspace';
    el('sharedJoinHelp').textContent = 'Link this computer as ' + state.auth.session.email +
      '. Use the address and code sent to that email. Only connect to a host you trust.';
    join.reset();
    join.hidden = false;
    host.hidden = true;
    el('sharedLinkComputer').hidden = false;
    toggle.hidden = true;
    dialog.dataset.tone = 'default';
    renderLinks();
    dialog.showModal();
    join.elements.origin.focus();
  }

  function openHost() {
    const team = state.teams.activeTeam;
    host.reset();
    host.dataset.team = team.id;
    join.hidden = true;
    host.hidden = false;
    el('sharedLinkComputer').hidden = true;
    dialog.dataset.tone = team.published ? 'danger' : 'default';
    el('sharingTitle').textContent = 'Cross-device sharing';
    const configure = collaboration.isDeviceOwner() && team.canConfigureSharing;
    el('sharingEdit').hidden = !configure || !team.sharingConfigured;
    edit.checked = !team.sharingConfigured && configure;
    config.hidden = config.disabled = !edit.checked;
    toggle.hidden = !team.published && !team.sharingConfigured && !configure;
    toggle.textContent = team.published ? 'Stop sharing' : 'Enable sharing';
    el('sharingDescription').textContent = team.published
      ? team.name + ' · ' + (team.sharingAddress || 'Offline') + '. Keep DeployerX running in local mode. Use Invite by email in Users & permissions. Existing invitations can be sent from Invitations.'
      : toggle.hidden ? 'Ask the device owner to configure the sharing address and email sender in their workspace first.'
      : 'Share ' + team.name + ' while DeployerX is running in local mode. New email invitations will be sent automatically. Only invited members can connect.';
    message(team.sharingError, true);
    dialog.showModal();
  }

  function initialize() {
    el('sharedJoinChoice').onclick = el('sharedJoinSettings').onclick = openJoin;
    el('sharedHostSettings').onclick = openHost;
    edit.onchange = () => { config.hidden = config.disabled = !edit.checked; };
    dialog.onclose = () => { join.reset(); host.reset(); };
    el('sharedSendCode').onclick = () => {
      if (!join.elements.origin.reportValidity()) return;
      run(async () => {
        await api.requestWorkspaceCode(join.elements.origin.value);
        message('If this email has an invitation or membership, check your inbox for a new code.');
      });
    };
    join.onsubmit = event => {
      event.preventDefault();
      run(async () => {
        const snapshot = await api.linkWorkspace(Object.fromEntries(new FormData(join)));
        dialog.close();
        apply(snapshot);
        if (els.setupModal.classList.contains('hidden') && snapshot.invites.length) openWorkspaceInvitesModal();
        else showToast('Computer linked');
      });
    };
    host.onsubmit = async event => {
      event.preventDefault();
      const team = state.teams.activeTeam;
      if (host.dataset.team !== team?.id) return dialog.close();
      if (team.published) {
        const confirmed = await confirmDangerousAction('Stop sharing this workspace?',
          'Connected guests will be disconnected. Memberships will be kept.', 'Stop sharing', { address: team.name });
        if (!confirmed || !dialog.open || team.id !== state.teams.activeTeam?.id) return;
      }
      run(async () => {
        const snapshot = await api.setWorkspaceSharing({ teamId: team.id, enabled: !team.published,
          settings: config.disabled ? undefined : Object.fromEntries(new FormData(host)) });
        dialog.close();
        apply(snapshot);
        showToast(team.published ? 'Sharing stopped' : 'Cross-device sharing enabled');
      });
    };
  }

  async function resend(invite) {
    try {
      const snapshot = await api.resendWorkspaceInvite({ teamId: invite.teamId, inviteId: invite.id });
      if (state.teams.activeTeamId === invite.teamId) apply(snapshot);
      showToast('Invitation queued');
    } catch (error) { showAlert(clean(error)); }
  }

  async function memberAccess(member) {
    const teamId = state.teams.activeTeamId;
    const enabled = !member.emailAccess;
    const confirmed = await confirmDangerousAction(enabled ? 'Enable email access?' : 'Disable email access?',
      enabled ? 'Send a sign-in code to ' + member.email + '? Anyone with access to this mailbox can use the saved workspace permissions on another computer.'
        : 'Disconnect ' + member.email + ' from this workspace on linked computers? Local sign-in will still work.',
      enabled ? 'Send code' : 'Disable');
    if (!confirmed || teamId !== state.teams.activeTeamId) return;
    try {
      const snapshot = await api.setMemberEmailAccess({ teamId, uid: member.uid, enabled });
      if (teamId === state.teams.activeTeamId) apply(snapshot);
      showToast(enabled ? 'Sign-in code sent' : 'Email access disabled');
    } catch (error) { showAlert(clean(error)); }
  }

  return { initialize, sync, resend, memberAccess };
})();
