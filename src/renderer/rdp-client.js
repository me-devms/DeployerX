import { readDrop } from './desktop-drop.mjs';
import { attachRdpControls, chordEvents, desktopPreferences, pasteChord } from './desktop-controls.mjs';
import { RdpFileClipboard } from './rdp-file-clipboard.mjs';
import {
  Backend, init, enableCredssp, displayControl, monitorLayout, monitorLayoutCallback, RdpFileTransferProvider,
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
  IntlBackslash: 0x56, IntlRo: 0x73, IntlYen: 0x7d, Convert: 0x79, NonConvert: 0x7b, KanaMode: 0x70,
  F13: 0x64, F14: 0x65, F15: 0x66, F16: 0x67, F17: 0x68, F18: 0x69,
  F19: 0x6a, F20: 0x6b, F21: 0x6c, F22: 0x6d, F23: 0x6e, F24: 0x76,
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

function clipboardContent(data) {
  if (!data || data.isEmpty()) return {};
  const items = data.items();
  try {
    const read = mime => items.find(item => item.mimeType().split(';')[0].toLowerCase() === mime)?.value();
    return { text: read('text/plain'), html: read('text/html'), png: read('image/png') };
  } finally { items.forEach(item => item.free()); }
}

export function remotePoint(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height);
  if (!scale) return null;
  const axis = (pixel, extent, size) => Math.max(0, Math.min(size - 1, Math.floor((pixel - (extent - size * scale) / 2) / scale)));
  return { x: axis(event.clientX - rect.left, rect.width, canvas.width), y: axis(event.clientY - rect.top, rect.height, canvas.height) };
}

class IronRdpCanvasClient {
  constructor({ canvas, allowFiles = true, preferencesKey, isActive = () => true, reconnect, onDisplaysChanged, readClipboard, writeClipboard, fileIO, onClipboardError, onClipboardStatus, onSessionReady, onConnected, onEnded, onEscape }) {
    this.canvas = canvas;
    this.allowFiles = allowFiles;
    if (!allowFiles) fileIO = { local: async () => ({ files: [] }) };
    this.preferences = desktopPreferences(preferencesKey);
    this.isActive = isActive;
    this.reconnect = reconnect;
    this.onDisplaysChanged = onDisplaysChanged;
    this.displays = [];
    this.selectedDisplayId = 'all';
    this.io = fileIO;
    this.notify = onClipboardStatus;
    this.focusGeneration = 0;
    this.syncKeyboardFocus = this.syncKeyboardFocus.bind(this);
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
    this.onClipboardError = error => {
      if (error?.code === 'CLIPBOARD_TIMEOUT' && this.reconnect && this.focused()) {
        Promise.resolve(this.reconnect(error.message)).catch(failure => onClipboardError?.(failure));
      } else onClipboardError?.(error);
    };
    this.clipboardReady = false;
    this.clipboardEvents = new RdpFileTransferProvider();
    this.clipboardEvents.on('format-list-response', accepted => {
      this.clipAck?.(accepted ? null : new Error('Windows rejected clipboard redirection for this content.'));
    });
    this.files = new RdpFileClipboard(fileIO, (name, value) => {
      const send = () => this.session.invokeExtension(fileRequests[name](value));
      return name === 'initiate_file_copy' ? this.advertiseClipboard(send) : send();
    }, this.onClipboardError, onClipboardStatus,
    started => this.allowFiles && this.preferences.receive && (this.focused() ||
      (started && this.isActive() && document.hasFocus() && this.controls?.containsFocus())),
    (action, name, done, total) => this.controls?.status(action + ' ' + name + ' · ' + Math.round(done / (total || 1) * 100) + '%'));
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

  focus() {
    this.canvas.focus({ preventScroll: true });
    this.syncKeyboardFocus();
  }

  focused() {
    return !this.ended && this.isActive() && document.hasFocus() && document.activeElement === this.canvas;
  }

  syncKeyboardFocus() {
    this.controls?.setVisible(this.isActive());
    const focused = this.focused();
    if (focused && !this.wasFocused && !this.dropping && !this.pastePending && !this.clipTimedOut && !this.files.receiving) this.syncLocalClipboard();
    const capture = focused && this.preferences.capture;
    if (!focused && this.wasFocused) {
      this.focusGeneration++;
      this.release();
    }
    this.wasFocused = focused;
    if (this.capture !== capture) {
      this.capture = capture;
      window.deployerx?.setRdpKeyboardFocus?.(capture);
    }
  }

  release() {
    this.modifiers.clear();
    this.lockState = null;
    try { this.session?.releaseAllInputs(); } catch {}
  }

  settingsChanged() {
    this.lastText = null;
    this.focusGeneration++;
    if (!this.preferences.send || !this.preferences.receive) this.files.cancel();
    this.syncKeyboardFocus();
  }

  cancelTransfer() {
    this.focusGeneration++;
    this.files.cancel();
    this.controls?.status('Transfer cancelled.');
  }

  sendChord(codes) {
    if (!this.session || !this.focused()) return;
    const transaction = new InputTransaction();
    for (const [key, down] of chordEvents(codes, this.modifiers)) {
      transaction.addEvent(down ? DeviceEvent.keyPressed(SCANCODES[key]) : DeviceEvent.keyReleased(SCANCODES[key]));
    }
    this.session.applyInputs(transaction);
  }

  async paste(codes, dropped) {
    const generation = this.focusGeneration;
    const valid = () => this.focused() && generation === this.focusGeneration;
    if (this.preferences.send) {
      if (!this.clipboardReady) throw new Error('Clipboard redirection is unavailable. Check the Windows host policy or reconnect.');
      if (this.syncPending && !await this.syncPending) return;
      if (!valid()) return;
      if (dropped) {
        const files = await dropped;
        if (!valid() || !files.length) return;
        if (files.length > 1000) throw new Error('Drop up to 1,000 items at a time.');
        this.lastText = null;
        await this.files.offer(files);
      } else if (!await this.syncLocalClipboard()) return;
    } else if (dropped) throw new Error('Enable sending in Files & keys before dropping files.');
    if (valid()) this.sendChord(codes);
  }

  startPaste(codes, dropped) {
    if (this.pastePending) return;
    this.pastePending = this.paste(codes, dropped).catch(error => {
      if (!this.ended) this.onClipboardError?.(error);
    }).finally(() => { this.pastePending = null; });
  }

  async advertiseClipboard(send) {
    if (this.clipTimedOut) throw new Error('Clipboard replies stalled. Use Files & keys → Reconnect to reset the channel.');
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
    const timer = setTimeout(() => {
      this.clipTimedOut = true;
      this.clipAck = () => {
        this.clipAck = null;
        this.clipTimedOut = false;
        this.lastText = null;
        if (!this.ended) this.controls?.status('Clipboard available. Paste again.');
      };
      const message = 'No Windows clipboard reply. Reconnect from Files & keys if this persists.';
      this.controls?.status(message);
      ack.reject(Object.assign(new Error(message), { code: 'CLIPBOARD_TIMEOUT' }));
    }, 10000);
    try {
      await Promise.all([ack.promise, Promise.resolve().then(send).catch(finish)]);
    } finally { clearTimeout(timer); }
  }

  async syncLocalClipboard(force = false) {
    if (!this.session || !this.clipboardReady || !this.preferences.send || !this.focused()) return false;
    if (this.syncPending) return this.syncPending;
    const session = this.session;
    const revision = this.files.revision;
    const generation = this.focusGeneration;
    const valid = () => this.focused() && this.preferences.send && this.focusGeneration === generation;
    this.syncPending = (async () => {
      if (await this.files.offer(undefined, valid)) {
        this.lastText = null;
        return true;
      }
      if (this.session !== session || revision !== this.files.revision) return false;
      const { text, html, png } = this.io.content ? await this.io.content() : { text: this.readClipboard() };
      if (!valid() || revision !== this.files.revision) return false;
      if (!text && !html && !png) return true;
      if (!force && !png && !html && text === this.lastText) return true;
      const clipboard = new ClipboardData();
      try {
        if (text) clipboard.addText('text/plain', text);
        if (html) clipboard.addText('text/html', html);
        if (png) clipboard.addBinary('image/png', new Uint8Array(png));
        await this.advertiseClipboard(() => session.onClipboardPaste(clipboard));
        if (revision !== this.files.revision || session !== this.session) return false;
        this.lastText = html || png ? null : text;
        return true;
      } finally { clipboard.free(); }
    })().catch(error => {
      if (valid()) this.onClipboardError?.(error);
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
    this.controls = attachRdpControls(this);
    this.files.onReady = label => this.controls?.ready(label);
    this.syncKeyboardFocus();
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
      event.preventDefault();
      event.stopPropagation();
      if (!this.focused()) return;
      const code = event.code;
      if (event.ctrlKey && event.altKey && ((event.shiftKey && code === 'F12') || code === 'End')) {
        clipboardKeys.add(code);
        if (!event.repeat) {
          if (code === 'End') this.sendChord(['ControlLeft', 'AltLeft', 'Delete']);
          else { this.release(); this.onEscape?.(); }
        }
        return;
      }
      const paste = pasteChord(event);
      if (paste) {
        clipboardKeys.add(code);
        if (!event.repeat) this.startPaste(paste);
        return;
      }
      if (event.metaKey && /Mac/.test(navigator.platform) && !event.altKey && !event.shiftKey && ['KeyC', 'KeyX', 'KeyA', 'KeyZ', 'KeyS', 'KeyF'].includes(code)) {
        clipboardKeys.add(code);
        if (!event.repeat) this.sendChord(['ControlLeft', code]);
        return;
      }
      if (!this.lockState && event.getModifierState && !['CapsLock', 'NumLock', 'ScrollLock'].includes(code)) {
        this.session?.synchronizeLockKeys?.(...['ScrollLock', 'NumLock', 'CapsLock', 'KanaMode'].map(k => event.getModifierState(k)));
        this.lockState = true;
      }
      if (/^(Meta|Control|Shift|Alt)(Left|Right)$/.test(code)) this.modifiers.add(code);
      if (SCANCODES[code] !== undefined) this.sendInput(DeviceEvent.keyPressed(SCANCODES[code]));
      else if (event.key && [...event.key].length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        this.sendInput(DeviceEvent.unicodePressed(event.key));
        this.sendInput(DeviceEvent.unicodeReleased(event.key));
      }
    });
    listen('keyup', event => {
      event.preventDefault();
      event.stopPropagation();
      this.modifiers.delete(event.code);
      if (clipboardKeys.delete(event.code)) return;
      const scancode = SCANCODES[event.code];
      if (scancode !== undefined) this.sendInput(DeviceEvent.keyReleased(scancode));
    });
    listen('dragover', event => {
      if (![...event.dataTransfer.types].includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = this.allowFiles && this.preferences.send && !this.pastePending ? 'copy' : 'none';
    });
    listen('drop', event => {
      event.preventDefault();
      if (!this.allowFiles || !this.isActive() || this.pastePending || !this.preferences.send || !this.clipboardReady) {
        this.notify?.('Check clipboard redirection and wait for any pending paste.');
        return;
      }
      // The drop itself supplies the clipboard. Do not advertise the old local selection on focus.
      this.dropping = true;
      try { this.focus(); } finally { this.dropping = false; }
      const files = readDrop(event.dataTransfer);
      files.catch(() => {}); // Traversal can fail while another clipboard update is finishing.
      this.startPaste(['ControlLeft', 'KeyV'], files);
    });
    const buttons = new Set();
    listen('pointermove', event => {
      pendingMousePosition = remotePoint(canvas, event);
      if (!mouseFrame) mouseFrame = requestAnimationFrame(flushMouseMove);
    });
    listen('pointerdown', event => {
      event.preventDefault();
      this.focus();
      if (event.button === 2) this.syncLocalClipboard();
      canvas.setPointerCapture?.(event.pointerId);
      pendingMousePosition = remotePoint(canvas, event);
      flushMouseMove();
      buttons.add(event.button);
      this.sendInput(DeviceEvent.mouseButtonPressed(event.button));
    });
    listen('pointerup', event => {
      event.preventDefault();
      pendingMousePosition = remotePoint(canvas, event);
      flushMouseMove();
      buttons.delete(event.button);
      this.sendInput(DeviceEvent.mouseButtonReleased(event.button));
    });
    listen('lostpointercapture', () => {
      for (const button of buttons) this.sendInput(DeviceEvent.mouseButtonReleased(button));
      buttons.clear();
    });
    listen('wheel', (event) => {
      event.preventDefault();
      if (event.deltaY) this.sendInput(DeviceEvent.wheelRotations(true, event.deltaY > 0 ? -1 : 1, WHEEL_LINE));
      if (event.deltaX) this.sendInput(DeviceEvent.wheelRotations(false, event.deltaX > 0 ? -1 : 1, WHEEL_LINE));
    }, { passive: false });
    listen('contextmenu', (event) => event.preventDefault());
    const onFocus = this.syncKeyboardFocus;
    const onBlur = () => {
      this.focusGeneration++;
      this.release();
      clipboardKeys.clear();
      buttons.clear();
      this.wasFocused = false;
      this.capture = false;
      window.deployerx?.setRdpKeyboardFocus?.(false);
    };
    listen('focus', onFocus);
    listen('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    const removeKey = window.deployerx?.onVncKey?.(({ code, down }) => {
      if (!this.capture || !this.focused() || !SCANCODES[code]) return;
      if (code.startsWith('Meta')) {
        if (down) this.modifiers.add(code);
        else this.modifiers.delete(code);
      }
      this.sendInput(down ? DeviceEvent.keyPressed(SCANCODES[code]) : DeviceEvent.keyReleased(SCANCODES[code]));
    });
    const removeError = window.deployerx?.onVncKeyboardError?.(message => this.notify?.(message));
    this.inputCleanup = () => {
      onBlur();
      this.controls?.dispose();
      removeKey?.();
      removeError?.();
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      if (mouseFrame) cancelAnimationFrame(mouseFrame);
      listeners.splice(0).forEach(remove => remove());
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
    builder.extension(monitorLayoutCallback(monitors => {
      if (this.ended) return;
      this.displays = monitors.map((monitor, index) => ({ ...monitor, id: String(index + 1) }));
      this.selectedDisplayId = 'all';
      this.onDisplaysChanged?.(this.displays, 'all');
      this.fitDisplay();
    }));
    if (this.preferences.monitors === 'dual') {
      const width = Math.min(4096, initialSize.width) & ~1;
      const height = Math.min(2160, initialSize.height);
      builder.extension(monitorLayout([0, 1].map(i => ({
        left: i * width, top: 0, right: (i + 1) * width - 1, bottom: height - 1, primary: i === 0
      }))));
    }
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
      if (!this.focused() || !this.preferences.receive) return;
      const content = clipboardContent(clipboardData);
      if (content.text == null && !content.png && !content.html) return;
      this.files.invalidate();
      this.lastText = content.png || content.html ? null : content.text;
      if (this.io['write-content']) this.io['write-content'](content).catch(error => this.onClipboardError?.(error));
      else if (typeof content.text === 'string') this.writeClipboard(content.text);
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

  selectDisplay(id) {
    if (id !== 'all' && !this.displays.some(display => display.id === id)) return false;
    this.selectedDisplayId = id;
    this.fitDisplay();
    this.onDisplaysChanged?.(this.displays, id);
    this.focus();
    return true;
  }

  fitDisplay() {
    const canvas = this.canvas;
    const selected = this.displays.find(display => display.id === this.selectedDisplayId);
    if (!selected) {
      canvas.style.transform = '';
      canvas.style.clipPath = '';
      return;
    }
    const viewport = canvas.parentElement.getBoundingClientRect();
    const width = selected.right - selected.left + 1;
    const height = selected.bottom - selected.top + 1;
    const x = selected.left - Math.min(...this.displays.map(display => display.left));
    const y = selected.top - Math.min(...this.displays.map(display => display.top));
    const fit = Math.min(viewport.width / canvas.width, viewport.height / canvas.height);
    if (!fit) return;
    const scale = Math.min(viewport.width / width, viewport.height / height);
    const dx = (canvas.width / 2 - x - width / 2) * scale;
    const dy = (canvas.height / 2 - y - height / 2) * scale;
    canvas.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale / fit + ')';
    const left = (viewport.width - canvas.width * fit) / 2 + x * fit;
    const top = (viewport.height - canvas.height * fit) / 2 + y * fit;
    canvas.style.clipPath = 'inset(' + [top, viewport.width - left - width * fit, viewport.height - top - height * fit, left].map(n => n + 'px').join(' ') + ')';
  }

  resize() {
    if (!this.session) return;
    if (this.displays.length > 1) return this.fitDisplay();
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
    this.selectedDisplayId = 'all';
    this.fitDisplay();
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
