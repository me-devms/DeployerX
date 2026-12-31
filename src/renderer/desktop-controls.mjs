const shortcuts = {
  'Ctrl+Alt+Delete': ['ControlLeft', 'AltLeft', 'Delete'],
  'Task Manager': ['ControlLeft', 'ShiftLeft', 'Escape'],
  'Alt+Tab': ['AltLeft', 'Tab'],
  'Alt+F4': ['AltLeft', 'F4'],
  'Windows key': ['MetaLeft'],
  'Win+R': ['MetaLeft', 'KeyR'],
  'Win+E': ['MetaLeft', 'KeyE'],
  'Win+D': ['MetaLeft', 'KeyD'],
  'Print Screen': ['PrintScreen']
};

export function desktopPreferences(key) {
  const storageKey = key && 'desktop-controls:' + key;
  let saved;
  try { if (storageKey) saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  return {
    monitors: saved?.monitors === 'dual' ? 'dual' : 'single',
    clipboard: ['both', 'send', 'receive', 'off'].includes(saved?.clipboard) ? saved.clipboard : 'both',
    keyboard: ['remote', 'local', 'fullscreen'].includes(saved?.keyboard) ? saved.keyboard : 'remote',
    get send() { return ['both', 'send'].includes(this.clipboard); },
    get receive() { return ['both', 'receive'].includes(this.clipboard); },
    get capture() {
      return this.keyboard === 'remote' || (this.keyboard === 'fullscreen' && !!document.querySelector('.rdp-fullscreen'));
    },
    save() {
      if (!storageKey) return;
      try { localStorage.setItem(storageKey, JSON.stringify({ monitors: this.monitors, clipboard: this.clipboard, keyboard: this.keyboard })); } catch {}
    }
  };
}

export function addDesktopControls(panel, client) {
  const section = document.createElement('section');
  section.className = 'desktop-settings';
  section.innerHTML = `
    <div class="vnc-files-actions" aria-label="Send keys"></div>
    <label>System shortcuts<select data-pref="keyboard">
      <option value="remote">Remote while focused</option>
      <option value="fullscreen">Remote in full view only</option>
      <option value="local">Keep on this computer</option>
    </select></label>
    <label>Clipboard sharing<select data-pref="clipboard">
      <option value="both">Both directions</option><option value="send">Send only</option>
      <option value="receive">Receive only</option><option value="off">Off</option>
    </select></label>
    <p>Ctrl+Alt+Shift+F12 exits full view. Ctrl+Alt+End sends Ctrl+Alt+Delete.</p>`;
  for (const [label, codes] of Object.entries(shortcuts)) {
    const button = document.createElement('button');
    button.className = 'button outline compact';
    button.type = 'button';
    button.textContent = label;
    button.onclick = () => {
      panel.querySelector('[data-close], [data-action=close]').click();
      client.sendChord(codes);
    };
    section.firstElementChild.append(button);
  }
  for (const select of section.querySelectorAll('select')) {
    const key = select.dataset.pref;
    select.value = client.preferences[key];
    select.onchange = () => {
      client.preferences[key] = select.value;
      client.preferences.save();
      client.settingsChanged();
    };
  }
  panel.firstElementChild.after(section);
}

export function pasteChord(event) {
  if (event.altKey) return null;
  if (event.code === 'Insert' && event.shiftKey && !event.ctrlKey && !event.metaKey) return ['ShiftLeft', 'Insert'];
  if (event.code !== 'KeyV' || !(event.ctrlKey || (event.metaKey && /Mac/.test(navigator.platform)))) return null;
  return event.shiftKey ? ['ControlLeft', 'ShiftLeft', 'KeyV'] : ['ControlLeft', 'KeyV'];
}

// Restore physically held modifiers after an asynchronous paste or toolbar action.
export function chordEvents(codes, held) {
  const side = code => code.replace(/(Left|Right)$/, '');
  const mods = [...held].filter(code => /^(Control|Shift|Alt|Meta)(Left|Right)$/.test(code));
  const remove = mods.filter(code => !codes.some(key => side(key) === side(code)));
  const press = codes.filter(key => !mods.some(code => side(key) === side(code)));
  return [...remove.map(key => [key, false]), ...press.map(key => [key, true]),
    ...press.reverse().map(key => [key, false]), ...remove.map(key => [key, true])];
}

export function dragSelection(panel, client) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button outline compact';
  button.hidden = true;
  button.draggable = true;
  button.ondragstart = event => {
    event.preventDefault();
    if (client.isActive() && client.preferences.receive) client.io.drag().catch(error => {
      panel.querySelector('[role=status]').textContent = error.message;
    });
  };
  panel.append(button);
  return label => {
    button.textContent = 'Drag to this computer · ' + label;
    button.hidden = !client.io?.drag;
  };
}

// Keep both the windowed and full-view actions outside the remote input surface.
export function attachDesktopFileActions(onToggle) {
  const buttons = ['rdpHeaderFullscreenButton', 'rdpFullscreenButton'].map(id => {
    const anchor = document.getElementById(id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button outline icon-only desktop-files-action';
    button.setAttribute('aria-label', 'Files & keys');
    button.setAttribute('aria-expanded', 'false');
    if (anchor.dataset.tooltip !== undefined) {
      button.classList.add('project-action-button');
      button.dataset.tooltip = 'Files & keys';
    } else {
      button.title = 'Files & keys';
    }
    button.innerHTML = '<svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-keyboard"></use></svg>';
    button.onclick = onToggle;
    anchor.before(button);
    return button;
  });
  return {
    setVisible(visible) { buttons.forEach(button => button.classList.toggle('hidden', !visible)); },
    setExpanded(open) { buttons.forEach(button => button.setAttribute('aria-expanded', String(open))); },
    containsFocus() { return buttons.includes(document.activeElement); },
    dispose() { buttons.forEach(button => button.remove()); }
  };
}

export function attachRdpControls(client) {
  const parent = client.canvas.parentElement;
  if (!parent || !document.createElement) return;
  const panel = document.createElement('section');
  panel.className = 'vnc-files-panel hidden';
  panel.setAttribute('aria-label', 'Remote Desktop files and keyboard');
  panel.innerHTML = `
    <div class="vnc-files-actions"><strong>Remote Desktop</strong><button class="button plain compact" data-close>Close</button></div>
    <label>Remote displays after reconnect<select data-monitors>
      <option value="single">One adaptive display</option><option value="dual">Two side-by-side displays</option>
    </select></label>
    <p data-files>Open the destination folder in Windows. Drop files or folders on the screen to paste there. Copy remote files to paste them locally.</p>
    <div class="vnc-files-actions">
      <button class="button outline compact" data-cancel>Cancel transfer</button>
      <button class="button outline compact" data-reconnect>Reconnect</button>
    </div><p role="status"></p>`;
  addDesktopControls(panel, client);
  let open = false;
  const show = value => {
    open = value;
    panel.classList.toggle('hidden', !value);
    controls.setExpanded(value);
    if (!value) client.focus();
  };
  const controls = attachDesktopFileActions(() => show(!open));
  if (!client.allowFiles) {
    panel.querySelector('[data-files]').textContent = 'Only the device owner can share files. Text clipboard sharing is still available.';
    panel.querySelector('[data-cancel]').hidden = true;
  }
  const monitors = panel.querySelector('[data-monitors]');
  monitors.value = client.preferences.monitors;
  monitors.onchange = () => { client.preferences.monitors = monitors.value; client.preferences.save(); };
  panel.querySelector('[data-close]').onclick = () => show(false);
  panel.querySelector('[data-cancel]').onclick = () => client.cancelTransfer();
  panel.querySelector('[data-reconnect]').onclick = () => client.reconnect?.();
  parent.append(panel);
  return {
    ready: dragSelection(panel, client),
    containsFocus: () => controls.containsFocus() || panel.contains(document.activeElement),
    status(text) { panel.querySelector('[role=status]').textContent = text; },
    setVisible(visible) {
      controls.setVisible(visible);
      panel.classList.toggle('hidden', !visible || !open);
    },
    dispose() { controls.dispose(); panel.remove(); }
  };
}
