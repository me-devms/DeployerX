import { RdpFileClipboard } from './rdp-file-clipboard.mjs';
import {
  Backend, init, enableCredssp, displayControl, RdpFileTransferProvider,
  fileContentsRequestCallback, fileContentsResponseCallback, filesAvailableCallback,
  lockCallback, unlockCallback, locksExpiredCallback,
  initiateFileCopy, requestFileContents, submitFileContents
} from '../../node_modules/@devolutions/iron-remote-desktop-rdp/iron-remote-desktop-rdp.js';

const { ClipboardData, DesktopSize, DeviceEvent, InputTransaction, SessionBuilder } = Backend;
const WHEEL_LINE = 1;
const fileCallbacks = {
  file_contents_request_callback: fileContentsRequestCallback, file_contents_response_callback: fileContentsResponseCallback,
  files_available_callback: filesAvailableCallback, lock_callback: lockCallback, unlock_callback: unlockCallback,
  locks_expired_callback: locksExpiredCallback
};
const fileRequests = {
  initiate_file_copy: initiateFileCopy, request_file_contents: requestFileContents, submit_file_contents: submitFileContents
};

// Keyboard mapping follows the MIT-licensed IronRDP WASM browser example.
const SCANCODES = {
  Escape: 0x01, Digit1: 0x02, Digit2: 0x03, Digit3: 0x04, Digit4: 0x05, Digit5: 0x06,
  Digit6: 0x07, Digit7: 0x08, Digit8: 0x09, Digit9: 0x0a, Digit0: 0x0b, Minus: 0x0c,
  Equal: 0x0d, Backspace: 0x0e, Tab: 0x0f, KeyQ: 0x10, KeyW: 0x11, KeyE: 0x12,
  KeyR: 0x13, KeyT: 0x14, KeyY: 0x15, KeyU: 0x16, KeyI: 0x17, KeyO: 0x18,
  KeyP: 0x19, BracketLeft: 0x1a, BracketRight: 0x1b, Enter: 0x1c, ControlLeft: 0x1d,
  KeyA: 0x1e, KeyS: 0x1f, KeyD: 0x20, KeyF: 0x21, KeyG: 0x22, KeyH: 0x23,
  KeyJ: 0x24, KeyK: 0x25, KeyL: 0x26, Semicolon: 0x27, Quote: 0x28, Backquote: 0x29,
  ShiftLeft: 0x2a, Backslash: 0x2b, KeyZ: 0x2c, KeyX: 0x2d, KeyC: 0x2e, KeyV: 0x2f,
  KeyB: 0x30, KeyN: 0x31, KeyM: 0x32, Comma: 0x33, Period: 0x34, Slash: 0x35,
  ShiftRight: 0x36, NumpadMultiply: 0x37, AltLeft: 0x38, Space: 0x39, CapsLock: 0x3a,
  F1: 0x3b, F2: 0x3c, F3: 0x3d, F4: 0x3e, F5: 0x3f, F6: 0x40, F7: 0x41,
  F8: 0x42, F9: 0x43, F10: 0x44, NumLock: 0x45, ScrollLock: 0x46, Numpad7: 0x47,
  Numpad8: 0x48, Numpad9: 0x49, NumpadSubtract: 0x4a, Numpad4: 0x4b, Numpad5: 0x4c,
  Numpad6: 0x4d, NumpadAdd: 0x4e, Numpad1: 0x4f, Numpad2: 0x50, Numpad3: 0x51,
  Numpad0: 0x52, NumpadDecimal: 0x53, F11: 0x57, F12: 0x58, NumpadEnter: 0xe01c,
  ControlRight: 0xe01d, NumpadDivide: 0xe035, PrintScreen: 0xe037, AltRight: 0xe038,
  Home: 0xe047, ArrowUp: 0xe048, PageUp: 0xe049, ArrowLeft: 0xe04b, ArrowRight: 0xe04d,
  End: 0xe04f, ArrowDown: 0xe050, PageDown: 0xe051, Insert: 0xe052, Delete: 0xe053,
  MetaLeft: 0xe05b, MetaRight: 0xe05c, ContextMenu: 0xe05d, Pause: 0xe11d45
};

let initializePromise;

function initializeIronRdp() {
  if (!initializePromise) initializePromise = init('warn').catch(error => {
    initializePromise = null;
    throw error;
  });
  return initializePromise;
}

function plainMessage(value, seen = new Set()) {
  if (typeof value === 'string') return value.replace(/^Error:\s*/i, '').trim();
  if (!value || typeof value !== 'object' || seen.has(value)) return '';
  seen.add(value);
  for (const key of ['message', 'reason', 'description', 'detail', 'error', 'cause']) {
    const text = plainMessage(value[key], seen);
    if (text) return text;
  }
  try {
    const text = String(value).replace(/^Error:\s*/i, '').trim();
    if (text && text !== '[object Object]') return text;
  } catch {}
  return '';
}

function errorMessage(error) {
  const ironError = [error, error?.message, error?.cause, error?.error]
    .find((value) => value && typeof value === 'object' && typeof value.kind === 'function');
  try {
    const kind = ironError?.kind?.();
    if (kind === 1) return 'The Windows password is incorrect.';
    if (kind === 2) return 'Windows rejected the username or password.';
    if (kind === 3) return 'This account is not allowed to use Remote Desktop.';
    if (kind === 4) {
      const details = ironError.rdcleanpathDetails?.();
      const suffix = [
        details?.httpStatusCode ? `HTTP ${details.httpStatusCode}` : '',
        details?.wsaErrorCode ? `socket error ${details.wsaErrorCode}` : '',
        details?.tlsAlertCode ? `TLS alert ${details.tlsAlertCode}` : ''
      ].filter(Boolean).join(', ');
      return `The Remote Desktop proxy handshake failed${suffix ? ` (${suffix})` : ''}.`;
    }
    if (kind === 5) return 'Could not connect to the local RDP transport.';
    if (kind === 6) return 'The server and client could not negotiate an RDP connection.';
    if (kind === 0) {
      const detail = plainMessage(ironError.backtrace?.());
      if (detail) return detail;
    }
  } catch {}
  const text = plainMessage(error);
  if (text) return text;
  return 'Remote Desktop connection failed.';
}

function canvasSize(canvas) {
  const rect = canvas.parentElement?.getBoundingClientRect() || canvas.getBoundingClientRect();
  return {
    width: Math.max(640, Math.round(rect.width || 1280)),
    height: Math.max(480, Math.round(rect.height || 720))
  };
}

function textFromClipboardData(clipboardData) {
  if (!clipboardData || clipboardData.isEmpty()) return null;
  const items = clipboardData.items();
  try {
    const item = items.find(entry => /^text\/plain(?:;|$)/i.test(entry.mimeType()));
    return item?.value() ?? null;
  } finally { items.forEach(item => item.free()); }
}

class IronRdpCanvasClient {
  constructor({ canvas, readClipboard, writeClipboard, fileIO, onClipboardError, onClipboardStatus, onSessionReady, onConnected, onEnded, onEscape }) {
    this.canvas = canvas;
    this.readClipboard = readClipboard;
    this.writeClipboard = writeClipboard;
    this.onSessionReady = onSessionReady;
    this.onConnected = onConnected;
    this.onEnded = onEnded;
    this.onEscape = onEscape;
    this.session = null;
    this.inputCleanup = null;
    this.renderCleanup = null;
    this.firstFrameTimer = 0;
    this.onClipboardError = onClipboardError;
    this.clipboardReady = false;
    this.clipboardEvents = new RdpFileTransferProvider();
    this.clipboardEvents.on('format-list-response', accepted => {
      this.clipAck?.(accepted ? null : new Error('Windows rejected clipboard redirection for this content.'));
    });
    this.files = new RdpFileClipboard(fileIO, (name, value) => {
      const send = () => this.session.invokeExtension(fileRequests[name](value));
      return name === 'initiate_file_copy' ? this.advertiseClipboard(send) : send();
    }, error => onClipboardError?.(error), onClipboardStatus);
    this.lastText = null;
    this.modifiers = new Set();
    this.connectedNotified = false;
    this.ended = false;
    this.lastRequestedSize = '';
  }

  notifyConnected() {
    if (this.ended || this.connectedNotified) return;
    this.connectedNotified = true;
    clearTimeout(this.firstFrameTimer);
    this.firstFrameTimer = 0;
    requestAnimationFrame(() => {
      if (!this.ended) this.onConnected?.();
    });
  }

  setCanvasSize(width, height) {
    const nextWidth = Math.round(Number(width));
    const nextHeight = Math.round(Number(height));
    if (!(nextWidth > 0) || !(nextHeight > 0)) return;
    if (this.canvas.width === nextWidth && this.canvas.height === nextHeight) return;
    if (this.canvas.width !== nextWidth) this.canvas.width = nextWidth;
    if (this.canvas.height !== nextHeight) this.canvas.height = nextHeight;
  }

  observeFirstFrame(context) {
    const originalPutImageData = context?.putImageData;
    if (typeof originalPutImageData !== 'function') return;
    const client = this;
    const observedPutImageData = function (...args) {
      const result = originalPutImageData.apply(this, args);
      client.notifyConnected();
      return result;
    };
    try {
      context.putImageData = observedPutImageData;
      if (context.putImageData !== observedPutImageData) return;
      this.renderCleanup = () => {
        if (context.putImageData === observedPutImageData) context.putImageData = originalPutImageData;
      };
    } catch {}
  }

  sendInput(deviceEvent) {
    if (!this.session) return;
    const transaction = new InputTransaction();
    transaction.addEvent(deviceEvent);
    this.session.applyInputs(transaction);
  }

  sendClipboardShortcut(code) {
    if (!this.session) return;
    const transaction = new InputTransaction();
    const controlHeld = this.modifiers.has('ControlLeft') || this.modifiers.has('ControlRight');
    const meta = [...this.modifiers].filter(code => code.startsWith('Meta'));
    for (const code of meta) transaction.addEvent(DeviceEvent.keyReleased(SCANCODES[code]));
    if (!controlHeld) transaction.addEvent(DeviceEvent.keyPressed(SCANCODES.ControlLeft));
    transaction.addEvent(DeviceEvent.keyPressed(SCANCODES[code]));
    transaction.addEvent(DeviceEvent.keyReleased(SCANCODES[code]));
    if (!controlHeld) transaction.addEvent(DeviceEvent.keyReleased(SCANCODES.ControlLeft));
    for (const code of meta) transaction.addEvent(DeviceEvent.keyPressed(SCANCODES[code]));
    this.session.applyInputs(transaction);
  }

  async advertiseClipboard(send) {
    if (this.clipAck) throw new Error('Waiting for Windows to acknowledge the previous clipboard update.');
    const ack = Promise.withResolvers();
    const finish = error => {
      if (this.clipAck === finish) this.clipAck = null;
      if (error) ack.reject(error);
      else ack.resolve();
    };
    this.clipAck = finish;
    // Replies carry no request ID. A late reply must retire this advertisement
    // before another paste can use the channel.
    const timer = setTimeout(() => ack.reject(new Error('Windows did not acknowledge the clipboard update.')), 10000);
    try {
      await Promise.all([ack.promise, Promise.resolve().then(send).catch(finish)]);
    } finally { clearTimeout(timer); }
  }

  async syncLocalClipboard(force = false) {
    if (!this.session || !this.clipboardReady) return false;
    if (this.syncPending) return this.syncPending;
    const session = this.session;
    const revision = this.files.revision;
    this.syncPending = (async () => {
      if (await this.files.offer()) {
        this.lastText = null;
        return true;
      }
      if (this.session !== session || revision !== this.files.revision) return false;
      const text = this.readClipboard();
      if (!force && text === this.lastText) return true;
      const clipboard = new ClipboardData();
      try {
        if (text) clipboard.addText('text/plain', text);
        await this.advertiseClipboard(() => session.onClipboardPaste(clipboard));
        if (revision !== this.files.revision || session !== this.session) return false;
        this.lastText = text;
        return true;
      } finally { clipboard.free(); }
    })().catch(error => {
      if (!this.ended) this.onClipboardError?.(error);
      return false;
    }).finally(() => { this.syncPending = null; });
    return this.syncPending;
  }

  attachInput() {
    const canvas = this.canvas;
    const listeners = [];
    let mouseFrame = 0;
    let pendingMousePosition = null;
    let lastMousePosition = '';
    let interceptedEscape = false;
    const clipboardKeys = new Set();
    const flushMouseMove = () => {
      mouseFrame = 0;
      if (!this.session || !pendingMousePosition) return;
      const { x, y } = pendingMousePosition;
      pendingMousePosition = null;
      const position = `${x}:${y}`;
      if (position === lastMousePosition) return;
      lastMousePosition = position;
      this.sendInput(DeviceEvent.mouseMove(x, y));
    };
    const listen = (type, handler, options) => {
      canvas.addEventListener(type, handler, options);
      listeners.push(() => canvas.removeEventListener(type, handler, options));
    };
    listen('keydown', (event) => {
      if (event.code === 'Escape' && (interceptedEscape || this.onEscape?.())) {
        interceptedEscape = true;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const command = event.metaKey && /Mac/.test(navigator.platform);
      if (command && !event.altKey && !event.shiftKey && ['KeyC', 'KeyX'].includes(event.code)) {
        clipboardKeys.add(event.code);
        if (!event.repeat) this.sendClipboardShortcut(event.code);
        return;
      }
      if ((event.ctrlKey || command) && !event.altKey && !event.shiftKey && event.code === 'KeyV') {
        clipboardKeys.add(event.code);
        if (!event.repeat && !this.pastePending) {
          this.pastePending = (async () => {
            if (this.clipboardReady) {
              if (this.syncPending) await this.syncPending;
              if (!await this.syncLocalClipboard()) return;
            }
            if (document.hasFocus() && document.activeElement === canvas) this.sendClipboardShortcut('KeyV');
          })().finally(() => { this.pastePending = null; });
        }
        return;
      }
      if (/^(Meta|Control)(Left|Right)$/.test(event.code)) this.modifiers.add(event.code);
      const scancode = SCANCODES[event.code];
      if (scancode !== undefined) this.sendInput(DeviceEvent.keyPressed(scancode));
    });
    listen('keyup', (event) => {
      this.modifiers.delete(event.code);
      if (clipboardKeys.delete(event.code)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.code === 'Escape' && interceptedEscape) {
        interceptedEscape = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const scancode = SCANCODES[event.code];
      if (scancode !== undefined) this.sendInput(DeviceEvent.keyReleased(scancode));
    });
    listen('mousemove', (event) => {
      if (!this.session) return;
      const rect = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(canvas.width - 1, Math.round((event.clientX - rect.left) * canvas.width / rect.width)));
      const y = Math.max(0, Math.min(canvas.height - 1, Math.round((event.clientY - rect.top) * canvas.height / rect.height)));
      pendingMousePosition = { x, y };
      if (!mouseFrame) mouseFrame = requestAnimationFrame(flushMouseMove);
    });
    listen('mousedown', (event) => {
      event.preventDefault();
      canvas.focus();
      if (event.button === 2) this.syncLocalClipboard();
      flushMouseMove();
      this.sendInput(DeviceEvent.mouseButtonPressed(event.button));
    });
    listen('mouseup', (event) => {
      event.preventDefault();
      this.sendInput(DeviceEvent.mouseButtonReleased(event.button));
    });
    listen('wheel', (event) => {
      event.preventDefault();
      if (event.deltaY) this.sendInput(DeviceEvent.wheelRotations(true, event.deltaY > 0 ? -1 : 1, WHEEL_LINE));
      if (event.deltaX) this.sendInput(DeviceEvent.wheelRotations(false, event.deltaX > 0 ? -1 : 1, WHEEL_LINE));
    }, { passive: false });
    listen('contextmenu', (event) => event.preventDefault());
    const syncFocusedClipboard = () => {
      if (document.activeElement === canvas) this.syncLocalClipboard();
    };
    window.addEventListener('focus', syncFocusedClipboard);
    listeners.push(() => window.removeEventListener('focus', syncFocusedClipboard));
    listen('focus', syncFocusedClipboard);
    listen('blur', () => {
      this.modifiers.clear();
      clipboardKeys.clear();
      try { this.session?.releaseAllInputs(); } catch {}
    });
    this.inputCleanup = () => {
      if (mouseFrame) cancelAnimationFrame(mouseFrame);
      listeners.splice(0).forEach((remove) => remove());
    };
  }

  async connect({ destination, username, password, domain, proxyUrl }) {
    await initializeIronRdp();
    if (this.ended) return;
    const initialSize = canvasSize(this.canvas);
    const builder = new SessionBuilder();
    builder.username(username);
    builder.password(password);
    builder.destination(destination);
    builder.proxyAddress(proxyUrl);
    builder.authToken('none');
    builder.desktopSize(new DesktopSize(initialSize.width, initialSize.height));
    const context = this.canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.observeFirstFrame(context);
    builder.renderCanvas(this.canvas);
    builder.extension(enableCredssp(true));
    builder.extension(displayControl(true));
    if (domain) builder.serverDomain(domain);
    builder.setCursorStyleCallbackContext(this.canvas);
    builder.setCursorStyleCallback((style) => { this.canvas.style.cursor = style || 'default'; });
    builder.canvasResizedCallback((width, height) => {
      this.setCanvasSize(width, height);
    });
    // The provider delivers the server's format-list acknowledgement through its event API.
    // Use the native clipboard handlers for the file streams and locks.
    for (const extension of this.clipboardEvents.getBuilderExtensions()) builder.extension(extension);
    this.files.register((name, callback) => builder.extension(fileCallbacks[name](callback)));
    builder.remoteClipboardChangedCallback((clipboardData) => {
      if (this.ended) return;
      const text = textFromClipboardData(clipboardData);
      if (typeof text === 'string') {
        this.files.invalidate();
        this.writeClipboard(text);
        this.lastText = text;
      }
    });
    builder.forceClipboardUpdateCallback(() => {
      this.clipboardReady = true;
      return this.syncLocalClipboard(true);
    });

    try {
      this.connectTimer = setTimeout(() => {
        this.end('The RDP server did not finish authentication and session setup within 60 seconds.');
      }, 60000);
      const session = await builder.connect();
      clearTimeout(this.connectTimer);
      if (this.ended) { session.shutdown(); return; }
      this.session = session;
      const desktop = this.session.desktopSize();
      this.setCanvasSize(desktop.width, desktop.height);
      this.lastRequestedSize = `${desktop.width}:${desktop.height}`;
      this.attachInput();
      this.canvas.focus();
      if (!this.connectedNotified) this.onSessionReady?.();
      this.session.run()
        .then((info) => this.end(errorMessage(info?.reason?.() || 'Remote Desktop session ended.')))
        .catch((error) => this.end(errorMessage(error)));
      if (!this.connectedNotified) this.firstFrameTimer = setTimeout(() => {
        this.onSessionReady?.('Windows authenticated the session. Still waiting for the first desktop image.');
      }, 30000);
      return { width: desktop.width, height: desktop.height };
    } catch (error) {
      this.end(errorMessage(error));
      throw new Error(this.endReason);
    }
  }

  resize() {
    if (!this.session) return;
    const size = canvasSize(this.canvas);
    const requestedSize = `${size.width}:${size.height}`;
    if (requestedSize === this.lastRequestedSize) return;
    this.lastRequestedSize = requestedSize;
    const scaleFactor = Math.max(100, Math.min(500, Math.round((window.devicePixelRatio || 1) * 100)));
    try { this.session.resize(size.width, size.height, scaleFactor); } catch {}
  }

  disconnect() {
    try { this.session?.shutdown(); } catch {}
    this.end('Not connected');
  }

  end(message) {
    if (this.ended) return;
    this.ended = true;
    this.endReason = message;
    clearTimeout(this.connectTimer);
    clearTimeout(this.firstFrameTimer);
    this.clipAck?.(new Error('RDP session ended.'));
    this.clipboardEvents.dispose();
    this.files.close();
    this.firstFrameTimer = 0;
    this.inputCleanup?.();
    this.inputCleanup = null;
    this.renderCleanup?.();
    this.renderCleanup = null;
    this.session = null;
    this.onEnded?.(message);
  }
}

export function createIronRdpClient(options) {
  return new IronRdpCanvasClient(options);
}

export function prepareIronRdpClient() {
  return initializeIronRdp();
}

export { errorMessage };
