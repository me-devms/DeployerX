const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { execFile } = require('node:child_process');
const run = require('node:util').promisify(execFile);
const { VncLocalFiles } = require('./vnc-local-files');

const readSequence = "Add-Type -Namespace DX -Name Clip -MemberDefinition '[System.Runtime.InteropServices.DllImport(\"user32.dll\")] public static extern uint GetClipboardSequenceNumber();'; ";
async function clipboardVersion(clipboard, signal) {
  const options = { windowsHide: true, timeout: 10000, signal };
  if (process.platform === 'win32') {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', readSequence + '[DX.Clip]::GetClipboardSequenceNumber()'], options);
    return stdout.trim();
  }
  if (process.platform === 'darwin') {
    const { stdout } = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', "ObjC.import('AppKit'); $.NSPasteboard.generalPasteboard.changeCount"], options);
    return stdout.trim();
  }
  return JSON.stringify([clipboard.availableFormats(), clipboard.readText(), clipboard.readBuffer('text/uri-list').toString()]);
}

async function nativeFileList(clipboard, paths, signal, version) {
  const options = { windowsHide: true, timeout: 10000, signal,
    env: { ...process.env, RDP_FILE_LIST: JSON.stringify(paths || []), RDP_CLIP_VERSION: String(version ?? '') } };
  if (process.platform === 'win32') {
    const command = paths
      ? readSequence + 'if ([DX.Clip]::GetClipboardSequenceNumber() -ne [uint32]$env:RDP_CLIP_VERSION) {throw "Local clipboard changed during transfer."}; $f = New-Object Collections.Specialized.StringCollection; $f.AddRange([string[]](ConvertFrom-Json $env:RDP_FILE_LIST)); [Windows.Forms.Clipboard]::SetFileDropList($f)'
      : 'ConvertTo-Json -Compress -InputObject @([Windows.Forms.Clipboard]::GetFileDropList())';
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command',
      "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; " + command], options);
    return paths || JSON.parse(stdout.trim() || '[]');
  }
  if (process.platform === 'darwin') {
    const script = paths
      ? "const files=JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('RDP_FILE_LIST'))); const p=$.NSPasteboard.generalPasteboard; if (String(p.changeCount) !== ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('RDP_CLIP_VERSION'))) throw Error('Local clipboard changed during transfer.'); p.clearContents; if (!p.writeObjects($(files.map(f=>$.NSURL.fileURLWithPath(f))))) throw Error('Could not publish clipboard files')"
      : "const urls=$.NSPasteboard.generalPasteboard.readObjectsForClassesOptions($([$.NSURL]), $({NSPasteboardURLReadingFileURLsOnlyKey:true})); const paths=[]; for (let i=0; urls && i<urls.count; i++) paths.push(ObjC.unwrap(urls.objectAtIndex(i).path)); JSON.stringify(paths)";
    const { stdout } = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', "ObjC.import('AppKit'); " + script], options);
    return paths || JSON.parse(stdout.trim() || '[]');
  }
  if (paths) {
    if (await clipboardVersion(clipboard, signal) !== version) throw new Error('Local clipboard changed during transfer.');
    clipboard.writeBuffer('text/uri-list', Buffer.from(paths.map(p => pathToFileURL(p).href).join('\r\n')));
    return paths;
  }
  return clipboard.readBuffer('text/uri-list').toString().split(/\r?\n/).filter(u => /^file:\/\//i.test(u)).map(u => fileURLToPath(u));
}

function checkDescriptors(files) {
  if (!Array.isArray(files) || !files.length || files.length > 100) throw new Error('Copy between 1 and 100 files at a time.');
  const names = new Set();
  let total = 0;
  for (const { name, size, isDirectory } of files) {
    if (isDirectory) throw new Error('Copy the files inside the folder.');
    if (typeof name !== 'string' || !name || name.length > 240 || /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name) ||
        /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\.|$)/i.test(name)) throw new Error('Unsupported clipboard file name.');
    const key = name.normalize('NFC').toLowerCase();
    if (names.has(key)) throw new Error('The clipboard contains duplicate file names.');
    names.add(key);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('Invalid clipboard file size.');
    total += size;
  }
  if (!Number.isSafeInteger(total)) throw new Error('Clipboard selection is too large.');
  return BigInt(total);
}

// Each session owns its open file handles. Only completed, published paths outlive it.
function registerRdpClipboard({ ipcMain, clipboard, getWindow, getSession, getCacheDirectory, fileList = nativeFileList, version = clipboardVersion }) {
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
  const handle = (name, fn) => ipcMain.handle('rdp:files-' + name, async (event, sessionId, ...args) => {
    const session = getSession();
    if (!session || session.id !== sessionId || event.sender !== getWindow()?.webContents) throw new Error('RDP session changed.');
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
  handle('local', async (session) => {
    const signal = session.controller.signal;
    const formats = clipboard.availableFormats();
    if (clipboard.readText() && !formats.some(f => /FileName|FileDrop|uri-list|file-url/i.test(f))) return { files: [] };
    const paths = await fileList(clipboard, null, signal);
    signal.throwIfAborted();
    if (published?.sessionId === session.id && JSON.stringify(paths) === JSON.stringify(published.paths)) return { remote: true };
    if (paths.length > 100) throw new Error('Copy up to 100 files at a time.');
    const files = [];
    try {
      for (const p of paths) {
        files.push(await uploads.openUpload(p, session.id));
        signal.throwIfAborted();
      }
      return { files };
    } catch (error) {
      await Promise.allSettled(files.map(f => uploads.finish(f.id, session.id)));
      throw error;
    }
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
      for (const { name, size } of descriptors) {
        const destination = path.join(directory, name);
        const handle = await fs.open(destination, 'wx', 0o600);
        batch.files.push({ destination, size, handle, written: 0 });
      }
      s.controller.signal.throwIfAborted();
      batches.set(batch.id, batch);
      return batch.id;
    } catch (error) { await discard(batch); throw error; }
  });
  handle('append', async (s, id, index, offset, bytes) => {
    const file = current(id, s).files[index];
    if (!file || file.busy || file.written !== offset || !(bytes instanceof Uint8Array) ||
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
    if (batch.files.some(f => f.busy || f.written !== f.size)) throw new Error('Incomplete clipboard file transfer.');
    await Promise.all(batch.files.map(file => file.handle.close()));
    const paths = batch.files.map(file => file.destination);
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
