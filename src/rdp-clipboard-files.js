const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { nativeFileList, clipboardVersion } = require('./desktop-clipboard');
const { VncLocalFiles } = require('./vnc-local-files');

function relativeParts(file) {
  const parts = file.path ? file.path.split('\\') : [];
  if (parts.length > 64) throw new Error('Clipboard folder nesting too deep.');
  return [...parts, file.name];
}

function checkDescriptors(files) {
  if (!Array.isArray(files) || !files.length || files.length > 1000) throw new Error('Copy between 1 and 1,000 items at a time.');
  const names = new Set();
  let total = 0;
  const directories = new Set();
  for (const file of files) {
    const { size, isDirectory } = file;
    const parts = relativeParts(file);
    for (const name of parts) {
      if (typeof name !== 'string' || !name || name.length > 240 || /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name) ||
          /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\.|$)/i.test(name)) throw new Error('Unsupported clipboard file name.');
    }
    if (parts.length > 1 && !directories.has(file.path)) throw new Error('Missing clipboard parent folder.');
    if (isDirectory) directories.add(parts.join('\\'));
    const key = parts.join('\\').normalize('NFC').toLowerCase();
    if (names.has(key)) throw new Error('The clipboard contains duplicate file names.');
    names.add(key);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('Invalid clipboard file size.');
    total += size;
  }
  if (!Number.isSafeInteger(total)) throw new Error('Clipboard selection is too large.');
  return BigInt(total);
}

// Each session owns its open file handles. Only completed, published paths outlive it.
function registerRdpClipboard({ ipcMain, clipboard, protocol = 'rdp', dragIcon, getWindow, getSession, getCacheDirectory, fileList = nativeFileList, version = clipboardVersion }) {
  const uploads = new VncLocalFiles();
  const batches = new Map();
  let published;
  let cacheReady;
  async function prepareCache() {
    const clipboardCache = getCacheDirectory();
    await fs.mkdir(clipboardCache, { recursive: true, mode: 0o700 });
    // Keep current clipboard paths usable after disconnect or app exit. Reclaim
    // abandoned batches from earlier processes when another transfer starts.
    const entries = await fs.readdir(clipboardCache, { withFileTypes: true });
    const expired = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^batch-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
      const directory = path.join(clipboardCache, entry.name);
      const stat = await fs.stat(directory).catch(() => null);
      if (stat && Date.now() - stat.mtimeMs > 24 * 3600000) expired.push(directory);
    }
    if (expired.length) {
      const paths = await fileList(clipboard, null);
      const inUse = new Set(paths.map(p => path.dirname(p)));
      await Promise.allSettled(expired.filter(p => !inUse.has(p)).map(p => fs.rm(p, { recursive: true, force: true })));
    }
  }
  const handle = (name, fn) => ipcMain.handle(protocol + ':files-' + name, async (event, sessionId, ...args) => {
    const session = getSession();
    if (!session || session.id !== sessionId || event.sender !== getWindow()?.webContents) throw new Error('Desktop session changed.');
    return fn(session, ...args);
  });
  async function discard(batch) {
    if (!batch) return;
    batch.controller.abort();
    batches.delete(batch.id);
    await Promise.allSettled(batch.files.map(file => file.handle?.close()));
    await fs.rm(batch.directory, { recursive: true, force: true });
  }
  function current(id, session) {
    const batch = batches.get(id);
    if (!batch || batch.sessionId !== session.id) throw new Error('RDP clipboard transfer ended.');
    return batch;
  }
  handle('drag', session => {
    const window = getWindow();
    if (!window?.isFocused() || !dragIcon || published?.sessionId !== session.id || !published.paths.length) return false;
    window.webContents.startDrag({ file: published.paths[0], files: published.paths, icon: dragIcon });
    return true;
  });
  handle('content', () => {
    const image = clipboard.readImage();
    const png = image.isEmpty() ? null : image.toPNG();
    if (png?.length > 32 * 1024 * 1024) throw new Error('Clipboard image exceeds 32 MB.');
    return { text: clipboard.readText(), html: clipboard.readHTML(), png };
  });
  handle('write-content', (_session, { text, html, png }) => {
    if (!getWindow()?.isFocused()) return false;
    const content = {};
    if (typeof text === 'string') content.text = text;
    if (typeof html === 'string' && html) content.html = html;
    if (png instanceof Uint8Array && png.length && png.length <= 32 * 1024 * 1024) {
      const image = require('electron').nativeImage.createFromBuffer(Buffer.from(png));
      if (!image.isEmpty()) content.image = image;
    }
    if (!Object.keys(content).length) return false;
    clipboard.write(content);
    return true;
  });
  handle('local', async (session) => {
    const signal = session.controller.signal;
    const formats = clipboard.availableFormats();
    if (clipboard.readText() && !formats.some(f => /FileName|FileDrop|uri-list|file-url/i.test(f))) return { files: [] };
    const paths = await fileList(clipboard, null, signal);
    signal.throwIfAborted();
    if (published?.sessionId === session.id && JSON.stringify(paths) === JSON.stringify(published.paths)) return { remote: true };
    const files = await uploads.openSelection(paths, session.id, signal);
    try { if (files.length) checkDescriptors(files); }
    catch (error) {
      await Promise.allSettled(files.filter(f => f.id).map(f => uploads.finish(f.id, session.id)));
      throw error;
    }
    return { files };
  });
  handle('read', (s, id, offset, length) => uploads.read(id, s.id, offset, length));
  handle('release', (s, ids) => Promise.allSettled(ids.map(id => uploads.finish(id, s.id))));
  handle('version', s => version(clipboard, s.controller.signal));
  handle('begin', async (s, descriptors, expectedVersion) => {
    const required = checkDescriptors(descriptors);
    cacheReady ??= prepareCache().catch(error => { cacheReady = null; throw error; });
    await cacheReady;
    const disk = await fs.statfs(getCacheDirectory(), { bigint: true });
    if (disk.bavail * disk.bsize < required) throw new Error('Insufficient local disk space for the remote clipboard files.');
    const directory = await fs.mkdtemp(path.join(getCacheDirectory(), 'batch-'));
    const batch = { id: randomUUID(), sessionId: s.id, directory, files: [], controller: new AbortController(), expectedVersion };
    try {
      for (const descriptor of descriptors) {
        const destination = path.join(directory, ...relativeParts(descriptor));
        const file = { destination, root: !descriptor.path, size: descriptor.size, written: 0 };
        if (descriptor.isDirectory) await fs.mkdir(destination, { mode: 0o700 });
        else file.handle = await fs.open(destination, 'wx', 0o600);
        batch.files.push(file);
      }
      s.controller.signal.throwIfAborted();
      batches.set(batch.id, batch);
      return batch.id;
    } catch (error) { await discard(batch); throw error; }
  });
  handle('append', async (s, id, index, offset, bytes) => {
    const file = current(id, s).files[index];
    if (!file?.handle || file.busy || file.written !== offset || !(bytes instanceof Uint8Array) ||
        !bytes.length || bytes.length > 65536 || offset + bytes.length > file.size) throw new Error('Invalid clipboard file chunk.');
    file.busy = true;
    try {
      await file.handle.writeFile(bytes);
      file.written += bytes.length;
    } finally { file.busy = false; }
  });
  handle('cancel', (s, id) => discard(current(id, s)));
  handle('publish', async (s, id) => {
    const batch = current(id, s);
    if (getWindow()?.isFocused?.() === false) throw new Error('Desktop window lost focus.');
    if (batch.files.some(f => f.busy || f.written !== f.size)) throw new Error('Incomplete clipboard file transfer.');
    await Promise.all(batch.files.map(file => file.handle?.close()));
    const paths = batch.files.filter(file => file.root).map(file => file.destination);
    s.controller.signal.throwIfAborted();
    const signal = AbortSignal.any([s.controller.signal, batch.controller.signal]);
    await fileList(clipboard, paths, signal, batch.expectedVersion);
    signal.throwIfAborted();
    batches.delete(id);
    const previous = published;
    published = { ...batch, paths };
    await discard(previous).catch(() => {});
  });
  return { closeSession: id => Promise.allSettled([uploads.closeSession(id),
    ...Array.from(batches.values()).filter(b => b.sessionId === id).map(discard)]) };
}

module.exports = { registerRdpClipboard, checkDescriptors };
