const { pathToFileURL, fileURLToPath } = require('node:url');
const { execFile } = require('node:child_process');
const run = require('node:util').promisify(execFile);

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

module.exports = { nativeFileList, clipboardVersion };
