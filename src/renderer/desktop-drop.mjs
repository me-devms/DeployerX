// Capture entries synchronously. The browser clears DataTransfer after drop returns.
export async function readDrop(transfer) {
  const items = Array.from(transfer.items || []).filter(item => item.kind === 'file');
  const roots = items.length ? items.map(item => item.webkitGetAsEntry?.() || item.getAsFile()) : [...transfer.files];
  const result = [];
  async function visit(entry, path = '', depth = 0) {
    if (!entry) throw new Error('Could not read a dropped item.');
    if (depth > 64 || result.length >= 1000) throw new Error('Drop up to 1,000 items and 64 folder levels.');
    const name = entry.name;
    if (!name || /[\\/:]/.test(name) || name === '.' || name === '..') throw new Error('Invalid dropped filename.');
    if (entry.isDirectory) {
      result.push({ name, path, isDirectory: true, size: 0, lastModified: 0 });
      const reader = entry.createReader();
      for (;;) {
        const children = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
        if (!children.length) break;
        for (const child of children) await visit(child, path ? path + '\\' + name : name, depth + 1);
      }
    } else {
      const file = entry.isFile ? await new Promise((resolve, reject) => entry.file(resolve, reject)) : entry;
      result.push({ file, name, path, size: file.size, lastModified: file.lastModified });
    }
  }
  for (const root of roots) await visit(root);
  return result;
}
