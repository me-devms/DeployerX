import { readDrop } from './desktop-drop.mjs';
import { addDesktopControls, dragSelection } from './desktop-controls.mjs';
import { remoteChild } from './vnc-file-transfer.mjs';

export function attachVncFiles(client) {
  const api = window.deployerx;
  const transfer = client.rfb?.fileTransfer;
  const controls = document.createElement('div');
  controls.className = 'vnc-file-controls';
  controls.innerHTML = '<button type="button" class="button outline compact" aria-expanded="false">Files & keys</button>';
  const toggle = controls.firstElementChild;
  const panel = document.createElement('section');
  panel.className = 'vnc-files-panel hidden';
  panel.setAttribute('aria-label', 'VNC files and keyboard');
  panel.innerHTML = `
    <div class="vnc-files-actions"><strong>Remote files</strong><button type="button" class="button plain compact" data-action="close">Close</button></div>
    <button type="button" class="button outline compact" data-action="type" hidden>Type clipboard text</button>
    <div class="vnc-files-actions" data-role="queued" hidden>
      <button type="button" class="button primary compact" data-action="send">Upload here</button>
      <button type="button" class="button outline compact" data-action="discard">Discard</button>
    </div>
    <p data-role="support">Drop files or folders, or paste with Ctrl+V. Uploads go to the folder selected here. Images upload as PNG files.</p>
    <label>Remote folder <input data-role="path" value="/" spellcheck="false" aria-label="Remote folder" /></label>
    <div class="vnc-files-actions"><button type="button" class="button outline compact" data-action="up">Up</button><button type="button" class="button outline compact" data-action="browse">Open folder</button><button type="button" class="button outline compact" data-action="upload">Upload files</button><button type="button" class="button outline compact" data-action="paste">Paste files / image</button></div>
    <label>When a name already exists<select data-role="conflict">
      <option value="rename">Keep both</option><option value="skip">Skip</option>
    </select></label>
    <input data-role="upload" type="file" multiple hidden />
    <div class="vnc-files-list" data-role="list" aria-label="Remote files"></div>
    <progress data-role="progress" max="100" value="0" aria-label="File transfer progress" hidden></progress>
    <p data-role="status" role="status" aria-live="polite"></p>
    <button type="button" class="button outline compact" data-action="cancel" hidden>Cancel transfer</button>`;
  addDesktopControls(panel, client);
  client.target.parentElement.append(controls, panel);
  const find = (role) => panel.querySelector(`[data-role="${role}"]`);
  const action = (name) => panel.querySelector(`[data-action="${name}"]`);
  const folder = find('path');
  const status = find('status');
  const progress = find('progress');
  const ready = dragSelection(panel, client);
  let queued;
  function discard() {
    queued?.release?.();
    queued = null;
    find('queued').hidden = true;
  }
  let currentPath = '/';
  let disposed = false;
  let busy = false;
  let cancelRequested = false;
  let visible = true;
  let panelOpen = false;
  const updateVisibility = () => {
    controls.classList.toggle('hidden', !visible);
    panel.classList.toggle('hidden', !visible || !panelOpen);
  };
  const supported = client.allowFiles && Boolean(transfer?.supported);
  if (!supported) find('support').textContent = 'File transfer requires TightVNC 2.x with file transfers enabled on the server.';
  if (!client.allowFiles) find('support').textContent = 'File transfer is restricted to the device owner. Text clipboard sharing is still available.';
  const setBusy = (value) => {
    busy = value;
    for (const name of ['up', 'browse', 'upload', 'paste']) action(name).disabled = value || !supported;
    action('send').disabled = value || currentPath === '/';
    folder.disabled = value || !supported;
    find('conflict').disabled = value || !supported;
    for (const button of find('list').querySelectorAll('button')) button.disabled = value;
    action('cancel').hidden = !value;
  };
  setBusy(false);
  const open = () => {
    panelOpen = true;
    updateVisibility();
    toggle.setAttribute('aria-expanded', 'true');
    if (visible && supported) folder.focus({ preventScroll: true });
  };
  const report = (error) => {
    status.textContent = error.message || String(error);
    status.scrollIntoView({ block: 'nearest' });
  };
  async function browse(path = folder.value) {
    if (busy || disposed || !supported) return;
    const normalized = path.replace(/\\/g, '/').replace(/\/$/, '') || '/';
    if (!normalized.startsWith('/') || normalized.includes('\0')) return report(new Error('Use a remote path such as /C:/Users.'));
    setBusy(true);
    cancelRequested = false;
    status.textContent = 'Loading folder…';
    try {
      const entries = await transfer.list(normalized);
      if (disposed || cancelRequested) return;
      currentPath = normalized;
      folder.value = normalized;
      find('list').replaceChildren(...entries.sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name)).map((entry) => {
        const row = document.createElement('div');
        row.className = 'vnc-file-row';
        const name = document.createElement('span');
        name.textContent = entry.name + (entry.directory ? '/' : '');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'button outline compact';
        button.textContent = entry.directory ? 'Open' : 'Download';
        button.setAttribute('aria-label', `${button.textContent} ${entry.name}`);
        button.onclick = () => entry.directory ? browse(remoteChild(currentPath, entry.name)) : download(entry);
        row.append(name, button);
        if (client.io?.begin && currentPath !== '/') {
          const copy = document.createElement('button');
          copy.className = 'button outline compact';
          copy.type = 'button';
          copy.textContent = 'Copy';
          copy.title = 'Copy to local clipboard and prepare for dragging';
          copy.onclick = () => copyRemote(entry);
          row.append(copy);
        }
        return row;
      }));
      status.textContent = entries.length ? `${entries.length} entries` : 'This folder is empty.';
    } catch (error) { report(error); }
    finally { if (!disposed) setBusy(false); }
  }
  function updateProgress(name, direction, done, total) {
    progress.hidden = false;
    progress.value = total ? Math.min(99, done / total * 100) : 0;
    status.textContent = `${direction} ${name}: ${(done / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`;
  }
  async function upload(files) {
    if (busy || disposed) throw new Error('Wait for the current transfer to finish.');
    if (!supported) throw new Error('File transfer is not supported by this server.');
    open();
    if (currentPath === '/') {
      discard();
      queued = { files };
      find('queued').hidden = false;
      await browse('/');
      status.textContent = 'Choose a destination folder and click Upload here for ' + files.length + ' item(s).';
      return;
    }
    if (files.some(f => f.isDirectory) && !transfer.canCreateFolder) throw new Error('Folder creation is unavailable on this server.');
    setBusy(true);
    cancelRequested = false;
    try {
      const names = new Set((await transfer.list(currentPath)).map(entry => entry.name.normalize('NFC').toLowerCase()));
      const roots = new Map();
      let skipped = 0;
      for (const file of files) {
        if (cancelRequested || disposed) throw new Error('Transfer cancelled.');
        const components = file.path ? file.path.split('\\') : [];
        let destination = currentPath;
        let name = file.name;
        if (!components.length) {
          const key = value => value.normalize('NFC').toLowerCase();
          if (names.has(key(name))) {
            if (find('conflict').value === 'skip') {
              roots.set(file.name, null);
              skipped++;
              continue;
            }
            const dot = file.isDirectory ? -1 : name.lastIndexOf('.');
            const base = dot > 0 ? name.slice(0, dot) : name;
            const extension = dot > 0 ? name.slice(dot) : '';
            for (let index = 2; names.has(key(name)); index++) name = base + ' (' + index + ')' + extension;
          }
          names.add(key(name));
          roots.set(file.name, name);
        } else {
          components[0] = roots.get(components[0]);
          if (!components[0]) { skipped++; continue; }
          for (const part of components) destination = remoteChild(destination, part);
        }
        destination = remoteChild(destination, name);
        if (file.isDirectory) {
          await transfer.mkdir(destination);
          continue;
        }
        await transfer.upload(destination, file.file || file,
          (done, total) => updateProgress(file.name, 'Uploading', done, total));
      }
      progress.value = 100;
      status.textContent = (files.length - skipped) + ' item(s) uploaded to ' + currentPath + '.' + (skipped ? ' Skipped ' + skipped + '.' : '');
    } finally { if (!disposed) setBusy(false); }
  }
  async function pasteClipboard(valid = () => true) {
    if (!client.preferences.send) throw new Error('Clipboard sending is turned off.');
    const content = await api.readVncClipboardFiles();
    const localFiles = content.files || [];
    const release = () => Promise.allSettled(localFiles.filter(file => file.id).map(file => api.finishVncFile(file.id)));
    let retained = false;
    try {
      if (disposed || !valid() || !client.preferences.send) return true;
      if (content.image) {
        try { await upload([new File([content.image], `Clipboard-${Date.now()}.png`, { type: 'image/png' })]); }
        catch (error) { if (!disposed) { open(); report(error); } }
        return true;
      }
      if (!localFiles.length) return false;
      const files = localFiles.map((file) => ({ ...file, slice: (start, end) => ({
        arrayBuffer: async () => {
          const data = await api.readVncFile(file.id, start, Math.min(end, file.size) - start);
          if (!data.length && start < file.size) throw new Error('Local file changed during upload.');
          return data;
        }
      }) }));
      try { await upload(files); }
      catch (error) { if (!disposed) { open(); report(error); } return true; }
      if (queued?.files === files) {
        retained = true;
        queued.release = release;
      }
      return true;
    } finally { if (!retained) await release(); }
  }
  async function copyRemote(entry) {
    if (busy || disposed) return;
    if (!client.preferences.receive) return report(new Error('Enable clipboard receiving to copy remote files.'));
    setBusy(true);
    cancelRequested = false;
    const io = client.io;
    let batch;
    const check = () => {
      if (disposed || !client.isActive() || !client.preferences.receive || cancelRequested) throw new Error('Copy cancelled.');
    };
    try {
      const version = await io.version();
      const descriptors = [];
      const sources = [];
      const visit = async (item, parent, path = '', depth = 0) => {
        check();
        if (depth > 64 || descriptors.length >= 1000) throw new Error('Copy up to 1,000 items and 64 folder levels.');
        const source = remoteChild(parent, item.name);
        descriptors.push({ name: item.name, path, size: item.directory ? 0 : item.size, isDirectory: item.directory });
        sources.push(source);
        if (item.directory) {
          const next = path ? path + '\\' + item.name : item.name;
          for (const child of await transfer.list(source)) await visit(child, source, next, depth + 1);
        }
      };
      await visit(entry, currentPath);
      check();
      batch = await io.begin(descriptors, version);
      for (const [index, item] of descriptors.entries()) {
        if (item.isDirectory) continue;
        check();
        let offset = 0;
        await transfer.download(sources[index], item.size, async bytes => {
          check();
          await io.append(batch, index, offset, bytes);
          offset += bytes.length;
        }, (done, total) => updateProgress(item.name, 'Copying', done, total));
      }
      check();
      await io.publish(batch);
      batch = null;
      ready(entry.name);
      progress.value = 100;
      status.textContent = 'Ready to paste locally or drag to a local folder.';
    } catch (error) { report(error); }
    finally {
      if (batch) await io.cancel(batch).catch(() => {});
      if (!disposed) setBusy(false);
    }
  }
  async function download(entry) {
    if (busy || disposed) return;
    setBusy(true);
    cancelRequested = false;
    let destination;
    try {
      destination = await api.openVncDownload(entry.name);
      if (!destination || disposed || cancelRequested) return;
      await transfer.download(remoteChild(currentPath, entry.name), entry.size,
        (bytes) => api.writeVncFile(destination.id, bytes),
        (done, total) => updateProgress(entry.name, 'Downloading', done, total));
      await api.finishVncFile(destination.id, true);
      destination = null;
      progress.value = 100;
      status.textContent = `${entry.name} downloaded.`;
    } catch (error) { report(error); }
    finally {
      if (destination) await api.finishVncFile(destination.id).catch(() => {});
      if (!disposed) setBusy(false);
    }
  }
  toggle.onclick = () => { if (panel.classList.contains('hidden')) { open(); if (supported && !find('list').children.length) browse(currentPath); } else action('close').click(); };
  action('close').onclick = () => { panelOpen = false; updateVisibility(); toggle.setAttribute('aria-expanded', 'false'); client.focus(); };
  action('browse').onclick = () => browse();
  action('up').onclick = () => browse(currentPath.slice(0, currentPath.lastIndexOf('/')) || '/');
  action('upload').onclick = () => find('upload').click();
  action('paste').onclick = () => pasteClipboard().then((handled) => { if (!handled) status.textContent = 'Copy files or an image on this PC first.'; }).catch(report);
  action('cancel').onclick = () => { cancelRequested = true; transfer.cancel(); status.textContent = 'Cancelling after the current chunk…'; };
  action('send').onclick = async () => {
    if (!queued || currentPath === '/' || busy) return;
    const pending = queued;
    queued = null;
    find('queued').hidden = true;
    try { await upload(pending.files); }
    catch (error) { report(error); }
    finally { pending.release?.(); }
  };
  action('discard').onclick = () => { discard(); status.textContent = 'Upload discarded.'; };
  action('type').onclick = () => {
    if (!client.preferences.send) return;
    const text = client.readClipboard();
    if (!text || /[\x00-\x1f\x7f]/.test(text) || text.length > 4096) {
      status.textContent = 'Typing supports a single line of up to 4,096 characters.';
      return;
    }
    action('close').click();
    if (!client.focused()) return;
    client.rfb.releaseKeys();
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      client.rfb.sendKey(cp <= 255 ? cp : 0x01000000 | cp);
    }
    action('type').hidden = true;
  };
  folder.onkeydown = (event) => { if (event.key === 'Enter') { event.preventDefault(); browse(); } };
  find('upload').onchange = () => { const files = [...find('upload').files]; find('upload').value = ''; if (files.length) upload(files).catch(report); };
  const drag = (event) => { if ([...event.dataTransfer.types].includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = supported && !busy ? 'copy' : 'none'; } };
  const drop = (event) => {
    event.preventDefault();
    if (!client.isActive() || !supported) return;
    readDrop(event.dataTransfer).then(files => {
      if (!disposed && client.isActive() && files.length) return upload(files);
    }).catch(error => { if (!disposed) { open(); report(error); } });
  };
  client.target.addEventListener('dragover', drag);
  client.target.addEventListener('drop', drop);
  const removeError = api?.onVncKeyboardError?.((message) => { open(); report(new Error(message)); });
  return {
    setVisible(value) { visible = Boolean(value); updateVisibility(); },
    pasteClipboard,
    offerTyping() { action('type').hidden = false; },
    settingsChanged() {
      if (!client.preferences.send) {
        discard();
        action('type').hidden = true;
      }
    },
    report(error) { open(); report(error); },
    dispose() {
      disposed = true;
      discard();
      transfer?.cancel();
      controls.remove();
      panel.remove();
      removeError?.();
      client.target.removeEventListener('dragover', drag);
      client.target.removeEventListener('drop', drop);
    }
  };
}
