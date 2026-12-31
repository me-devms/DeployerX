const CHUNK = 65536;

export class RdpFileClipboard {
  constructor(io, invoke, report, notify, canReceive = () => true, progress = () => {}) {
    this.io = io;
    this.canReceive = canReceive;
    this.progress = progress;
    this.invoke = invoke;
    this.report = report;
    this.notify = notify;
    this.local = [];
    this.locks = new Map();
    this.stream = 0;
    this.pending = new Map();
    this.revision = 0;
    this.closed = false;
  }

  register(add) {
    add('file_contents_request_callback', request => this.serve(request));
    add('file_contents_response_callback', reply => {
      const pending = this.pending.get(reply.streamId);
      if (!pending) return;
      if (reply.isError) pending.reject(new Error('The remote computer declined the clipboard file request.'));
      else pending.resolve(new Uint8Array(reply.data));
    });
    add('files_available_callback', (files, clipId) => {
      if (!this.canReceive()) return;
      this.invalidate();
      const revision = this.revision;
      this.receiving = revision;
      const timer = setTimeout(() => {
        if (!this.closed && revision === this.revision) this.notify?.('Preparing remote files for the local clipboard…');
      }, 750);
      this.receive(files, clipId, revision).then(() => {
        if (files.length && !this.closed && revision === this.revision) this.notify?.('Remote files are ready to paste locally.');
      }).catch(error => {
        if (revision === this.revision && !this.closed) this.report(error);
      }).finally(() => {
        clearTimeout(timer);
        if (this.receiving === revision) this.receiving = null;
      });
    });
    add('lock_callback', id => this.locks.set(id, this.local));
    add('unlock_callback', id => this.unlock(id));
    add('locks_expired_callback', ids => Array.from(ids).forEach(id => this.unlock(id)));
  }

  invalidate() {
    this.revision++;
    if (this.batch) this.io.cancel(this.batch).catch(() => {});
    this.batch = null;
    for (const pending of this.pending.values()) pending.reject(new Error('Clipboard changed.'));
  }

  release(files) {
    if (files.length && files !== this.local && !Array.from(this.locks.values()).includes(files)) {
      const ids = files.filter(file => file.id).map(file => file.id);
      if (ids.length) this.io.release(ids).catch(() => {});
    }
  }

  unlock(id) {
    const files = this.locks.get(id);
    this.locks.delete(id);
    if (files) this.release(files);
  }

  cancel() {
    this.invalidate();
    const previous = this.local;
    const held = new Set(this.locks.values());
    this.locks.clear();
    this.local = [];
    held.add(previous);
    for (const files of held) this.release(files);
  }

  async offer(dropped, valid = () => true) {
    const revision = this.revision;
    if (this.receiving === revision && !dropped) throw new Error('Wait for the remote clipboard download to finish.');
    const { files = [], remote } = dropped ? { files: dropped } : await this.io.local();
    if (this.closed || this.revision !== revision || !valid()) {
      this.release(files);
      throw new Error('Clipboard changed during paste.');
    }
    if (remote) return true;
    const previous = this.local;
    this.local = files;
    this.release(previous);
    if (!files.length) return false;
    this.invalidate();
    try {
      await this.invoke('initiate_file_copy', files.map(({ name, size, lastModified, path, isDirectory }) =>
        ({ name, size, lastModified, ...(path ? { path } : {}), ...(isDirectory ? { isDirectory: true } : {}) })));
    } catch (error) {
      if (this.local === files) {
        this.local = [];
        this.release(files);
      }
      throw error;
    }
    return true;
  }

  async serve({ dataId, index, streamId, flags, position, size }) {
    let data = new Uint8Array(0);
    let failed = false;
    try {
      const file = (dataId == null ? this.local : this.locks.get(dataId))?.[index];
      if (!file || file.isDirectory) throw new Error('Clipboard file is no longer available.');
      if (flags === 1) {
        data = new Uint8Array(8);
        new DataView(data.buffer).setBigUint64(0, BigInt(file.size), true);
      } else {
        if (flags !== 2 || !Number.isSafeInteger(position) || position < 0 || !Number.isSafeInteger(size) || size < 0) {
          throw new Error('Invalid file request.');
        }
        const length = Math.min(size, Math.max(0, file.size - position));
        if (length > 16 * 1024 * 1024) throw new Error('Clipboard range exceeds the transport limit.');
        data = new Uint8Array(length);
        for (let offset = 0; offset < length;) {
          const start = position + offset;
          const count = Math.min(CHUNK, length - offset);
          const bytes = file.file
            ? new Uint8Array(await file.file.slice(start, start + count).arrayBuffer())
            : await this.io.read(file.id, start, count);
          if (this.closed || (dataId == null ? this.local : this.locks.get(dataId))?.[index] !== file) throw new Error('Transfer cancelled.');
          if (!bytes.length) throw new Error('Local clipboard file changed during transfer.');
          data.set(bytes, offset);
          offset += bytes.length;
        }
        this.progress('Sending', file.name, position + length, file.size);
      }
    } catch { failed = true; data = new Uint8Array(0); }
    if (!this.closed) this.invoke('submit_file_contents', { stream_id: streamId, is_error: failed, data });
  }

  async request(index, flags, position, size, clipId) {
    const streamId = ++this.stream;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        this.pending.set(streamId, { resolve, reject });
        timer = setTimeout(() => reject(new Error('Timed out waiting for clipboard file contents.')), 30000);
        this.invoke('request_file_contents', {
          stream_id: streamId, file_index: index, flags, position, size, clip_data_id: clipId
        });
      });
    } finally {
      clearTimeout(timer);
      this.pending.delete(streamId);
    }
  }

  async receive(files, clipId, revision) {
    if (!files.length || this.closed) return;
    if (files.length > 1000) throw new Error('Copy up to 1,000 items at a time.');
    const check = () => {
      if (revision !== this.revision || this.closed || !this.canReceive(true)) throw new Error('Clipboard changed.');
    };
    const version = await this.io.version();
    const descriptors = [];
    for (const [index, file] of files.entries()) {
      check();
      if (file.isDirectory) {
        descriptors.push({ name: file.name, path: file.path, size: 0, isDirectory: true });
        continue;
      }
      const bytes = await this.request(index, 1, 0, 8, clipId);
      if (bytes.length !== 8) throw new Error('Invalid clipboard file size response.');
      descriptors.push({ name: file.name, path: file.path, size: Number(new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0, true)) });
    }
    check();
    const batch = await this.io.begin(descriptors, version);
    try {
      check();
      this.batch = batch;
      for (const [index, file] of descriptors.entries()) {
        for (let offset = 0; offset < file.size;) {
          check();
          const length = Math.min(CHUNK, file.size - offset);
          const bytes = await this.request(index, 2, offset, length, clipId);
          check();
          if (!bytes.length || bytes.length > length) throw new Error('Incomplete remote clipboard file.');
          await this.io.append(batch, index, offset, bytes);
          offset += bytes.length;
          this.progress('Receiving', file.name, offset, file.size);
        }
      }
      check();
      await this.io.publish(batch);
      if (!this.closed && revision === this.revision) this.onReady?.(files.length === 1 ? files[0].name : files.length + ' items');
    } catch (error) {
      await this.io.cancel(batch).catch(() => {});
      throw error;
    } finally {
      if (this.batch === batch) this.batch = null;
    }
  }

  close() {
    this.closed = true;
    this.invalidate();
    this.locks.clear();
    this.local = [];
  }
}
