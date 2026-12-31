import { desktopPreferences, chordEvents, pasteChord } from './desktop-controls.mjs';
import RFB from './vendor/novnc/core/rfb.js';
import { resolveVncDisplays } from './vnc-display-layout.mjs';
import { attachVncFiles } from './vnc-files-ui.mjs';

const VNC_HANDSHAKE_TIMEOUT_MS = 12000;

function eventMessage(event, fallback) {
  return String(event?.detail?.reason || event?.detail?.message || fallback || '').trim();
}

function securityFailureMessage(event) {
  const message = eventMessage(event, 'VNC authentication failed.');
  if (message.toLocaleLowerCase('en-US') === 'server is not configured properly') {
    return 'TightVNC Server rejected the connection because its Primary password is not configured. Configure a Primary password on the remote PC, then enter the same password in DeployerX.';
  }
  return message;
}

class VncClient {
  constructor({ target, allowFiles = true, fileIO, preferencesKey, readClipboard, writeClipboard, onConnected, onEnded, onEscape, onDisplaysChanged, verifyServer, isActive = () => true }) {
    this.target = target;
    this.allowFiles = allowFiles;
    this.io = fileIO;
    this.preferences = desktopPreferences(preferencesKey);
    this.focusGeneration = 0;
    this.isActive = isActive;
    this.verifyServer = verifyServer;
    this.readClipboard = readClipboard;
    this.writeClipboard = writeClipboard;
    this.onConnected = onConnected;
    this.onEnded = onEnded;
    this.onEscape = onEscape;
    this.onDisplaysChanged = onDisplaysChanged;
    this.rfb = null;
    this.screenLayout = [];
    this.framebufferSize = { width: 0, height: 0 };
    this.displays = [];
    this.selectedDisplayId = 'all';
    this.manualDisconnect = false;
    this.failureMessage = '';
    this.connectionTimer = null;
    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handlePaste = this.handlePaste.bind(this);
    this.handleMouseDown = this.handleMouseDown.bind(this);
    this.lastClipboardText = '';
    this.hasSyncedLocalClipboard = false;
    this.syncKeyboardFocus = this.syncKeyboardFocus.bind(this);
    this.keyboardFocused = false;
    this.nativeKeys = new Map();
  }

  async connect({ proxyUrl, username = '', password = '' }) {
    this.disconnect();
    this.manualDisconnect = false;
    this.failureMessage = '';
    this.hasSyncedLocalClipboard = false;
    this.target.replaceChildren();
    const rfb = new RFB(this.target, proxyUrl, {
      credentials: { username, password },
      shared: true
    });
    this.rfb = rfb;
    rfb.scaleViewport = true;
    rfb.resizeSession = false;
    rfb.clipViewport = false;
    rfb.viewOnly = false;
    rfb.focusOnClick = true;
    rfb.background = '#101214';
    rfb.addEventListener('credentialsrequired', event => {
      if (this.rfb !== rfb) return;
      if (event.detail.types.some(type => !['username', 'password'].includes(type))) {
        this.fail('This VNC authentication method requires credentials this profile cannot supply.');
      } else rfb.sendCredentials({ username, password });
    });
    rfb.addEventListener('serververification', async event => {
      if (this.rfb !== rfb) return;
      this.clearConnectionTimer();
      try {
        const digest = await crypto.subtle.digest('SHA-256', event.detail.publickey);
        const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join(':');
        const trusted = await this.verifyServer?.(fingerprint);
        if (this.rfb !== rfb) return;
        if (!trusted) return this.fail('VNC server identity verification was cancelled.');
        this.startHandshakeTimer();
        rfb.approveServer();
      } catch {
        if (this.rfb === rfb) this.fail('Could not verify the VNC server identity.');
      }
    });
    rfb.addEventListener('clipboard', (event) => {
      if (this.rfb !== rfb || !this.focused() || !this.preferences.receive) return;
      this.focusGeneration++;
      this.delivery = null;
      try {
        const text = event.detail?.text || '';
        this.lastClipboardText = text;
        this.hasSyncedLocalClipboard = true;
        this.writeClipboard?.(text);
      } catch {}
    });
    rfb.addEventListener('securityfailure', (event) => {
      if (this.rfb === rfb) this.failureMessage = securityFailureMessage(event);
    });
    rfb.addEventListener('screenlayout', (event) => {
      if (this.rfb !== rfb) return;
      this.screenLayout = event.detail?.screens || [];
      this.updateDisplays();
    });
    rfb.addEventListener('framebuffersize', (event) => {
      if (this.rfb !== rfb) return;
      this.framebufferSize = {
        width: Number(event.detail?.width) || 0,
        height: Number(event.detail?.height) || 0
      };
      this.updateDisplays();
    });
    rfb.addEventListener('connect', () => {
      if (this.rfb !== rfb) return;
      this.clearConnectionTimer();
      this.filePanel = attachVncFiles(this);
      this.connected = true;
      this.onConnected?.();
      this.syncKeyboardFocus();
    });
    rfb.addEventListener('disconnect', (event) => {
      if (this.rfb !== rfb) return;
      this.rfb = null;
      this.clearConnectionTimer();
      this.removeInputListeners();
      this.target.replaceChildren();
      this.resetDisplays();
      if (!this.manualDisconnect) {
        const clean = Boolean(event.detail?.clean);
        this.onEnded?.(this.failureMessage || (clean ? 'VNC session ended.' : 'VNC connection was interrupted.'));
      }
    });
    window.addEventListener('keydown', this.handleKeyDown, true);
    window.addEventListener('focus', this.syncKeyboardFocus);
    window.addEventListener('blur', this.syncKeyboardFocus);
    document.addEventListener('focusin', this.syncKeyboardFocus);
    document.addEventListener('focusout', this.syncKeyboardFocus);
    this.visibilityObserver = new ResizeObserver(this.syncKeyboardFocus);
    this.visibilityObserver.observe(this.target);
    this.removeNativeKeyListener = window.deployerx?.onVncKey?.((key) => {
      if (!this.rfb || (key.down && (!this.capture || !this.focused()))) return;
      if (!key.down && !this.nativeKeys.has(key.code)) return;
      if (key.down) this.nativeKeys.set(key.code, key.keysym);
      else this.nativeKeys.delete(key.code);
      this.rfb.sendNativeKey(key.keysym, key.code, key.down);
    });
    this.target.addEventListener('paste', this.handlePaste);
    this.target.addEventListener('mousedown', this.handleMouseDown, true);
    this.startHandshakeTimer();
    requestAnimationFrame(() => { if (this.rfb === rfb) rfb.focus({ preventScroll: true }); });
  }

  startHandshakeTimer() {
    this.connectionTimer = setTimeout(() => {
      this.fail('The TCP connection opened but the VNC handshake timed out. Check the VNC listener and authentication settings.');
    }, VNC_HANDSHAKE_TIMEOUT_MS);
  }

  focused() {
    return this.isActive() && document.hasFocus() &&
      (this.target === document.activeElement || this.target.contains(document.activeElement));
  }

  settingsChanged() {
    this.focusGeneration++;
    this.rfb?.cancelClipboard();
    this.delivery = null;
    this.hasSyncedLocalClipboard = false;
    this.filePanel?.settingsChanged();
    this.syncKeyboardFocus();
  }

  sendChord(codes) {
    if (!this.rfb) return;
    const keys = {
      ControlLeft: 0xffe3, ControlRight: 0xffe4, ShiftLeft: 0xffe1, ShiftRight: 0xffe2,
      AltLeft: 0xffe9, AltRight: 0xffea, MetaLeft: 0xffeb, MetaRight: 0xffec,
      Escape: 0xff1b, Delete: 0xffff, Insert: 0xff63, Tab: 0xff09, F4: 0xffc1, PrintScreen: 0xff61
    };
    const held = new Set([...this.rfb.heldKeys, ...this.nativeKeys.keys()]);
    for (const [code, down] of chordEvents(codes, held)) {
      const symbol = keys[code] || code.slice(3).toLowerCase().charCodeAt(0);
      this.rfb.sendKey(symbol, code, down);
    }
  }

  handleKeyDown(event) {
    if (!this.rfb || !this.isActive() || !this.target.contains(document.activeElement)) return;
    const paste = pasteChord(event);
    const exit = event.key === 'F12' && event.ctrlKey && event.altKey && event.shiftKey;
    const secure = event.code === 'End' && event.ctrlKey && event.altKey;
    const command = /Mac/.test(navigator.platform) && event.metaKey && !event.altKey && !event.shiftKey &&
      ['KeyC', 'KeyX', 'KeyA', 'KeyZ', 'KeyF', 'KeyS'].includes(event.code);
    if (!paste && !exit && !secure && !command) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (exit) {
      this.rfb.releaseKeys();
      this.onEscape?.();
    } else if (secure) this.sendChord(['ControlLeft', 'AltLeft', 'Delete']);
    else if (command) this.sendChord(['ControlLeft', event.code]);
    else if (!this.pastePending && this.filePanel) {
      const generation = this.focusGeneration;
      const rfb = this.rfb;
      const valid = () => this.rfb === rfb && this.focused() && generation === this.focusGeneration;
      this.pastePending = (async () => {
        if (this.preferences.send) {
          if (this.allowFiles && await this.filePanel.pasteClipboard(valid)) return;
          if (!valid()) return;
          if (!await this.syncLocalClipboard() || !valid()) {
            if (valid() && !rfb.extendedClipboardText) throw new Error('This VNC server only accepts Latin-1. Use Type clipboard text for single-line Unicode input.');
            if (valid()) throw new Error('VNC did not request the clipboard text. Check server clipboard settings and try again.');
            return;
          }
        }
        if (valid()) this.sendChord(paste);
      })().catch(error => { if (valid()) this.filePanel?.report(error); })
        .finally(() => { this.pastePending = null; });
    }
  }

  syncKeyboardFocus() {
    const visible = this.isActive() && this.target.getClientRects().length > 0;
    this.filePanel?.setVisible(visible);
    const focused = Boolean(this.connected && this.rfb && visible && this.focused());
    if (!focused && this.keyboardFocused) {
      this.focusGeneration++;
      this.rfb?.releaseKeys();
      this.rfb?.cancelClipboard();
      this.delivery = null;
      this.hasSyncedLocalClipboard = false;
      for (const [code, keysym] of this.nativeKeys) this.rfb?.sendKey(keysym, code, false);
      this.nativeKeys.clear();
    }
    const capture = focused && this.preferences.capture;
    if (this.capture !== capture) {
      this.capture = capture;
      window.deployerx?.setVncKeyboardFocus?.(capture);
    }
    const entering = focused && !this.keyboardFocused;
    this.keyboardFocused = focused;
    if (entering) this.syncLocalClipboard();
  }

  syncLocalClipboard() {
    if (!this.rfb || !this.focused() || !this.preferences.send || !this.readClipboard) return false;
    let text;
    try { text = this.readClipboard(); } catch { return false; }
    if (typeof text !== 'string') return false;
    if (!text) return true;
    if (this.hasSyncedLocalClipboard && text === this.lastClipboardText) return this.delivery ?? true;
    if (!this.rfb.extendedClipboardText && /[^\x00-\xff]/.test(text)) {
      this.filePanel?.offerTyping(text);
      return false;
    }
    this.lastClipboardText = text;
    this.hasSyncedLocalClipboard = true;
    const delivery = Promise.resolve(this.rfb.clipboardPasteFrom(text));
    this.delivery = delivery;
    delivery.then(ok => {
      if (this.delivery !== delivery) return;
      this.delivery = null;
      if (!ok) this.hasSyncedLocalClipboard = false;
    });
    return delivery;
  }

  handlePaste(event) {
    if (!this.focused()) return;
    event.preventDefault();
    this.syncLocalClipboard();
  }

  handleMouseDown(event) {
    if (event.button === 2) this.syncLocalClipboard();
  }

  resize() {
    if (!this.rfb) return;
    const rfb = this.rfb;
    rfb.scaleViewport = false;
    rfb.scaleViewport = true;
    requestAnimationFrame(() => {
      if (this.rfb === rfb) rfb.refresh();
    });
  }

  updateDisplays() {
    const { width, height } = this.framebufferSize;
    const nextDisplays = resolveVncDisplays(this.screenLayout, width, height);
    const selectedStillExists = nextDisplays.some((display) => display.id === this.selectedDisplayId);
    if (nextDisplays.length && (!selectedStillExists || this.selectedDisplayId === 'all')) {
      this.selectedDisplayId = nextDisplays[0].id;
    }
    this.displays = nextDisplays;
    this.applyDisplaySelection();
    this.onDisplaysChanged?.(this.displays.map((display) => ({ ...display })), this.selectedDisplayId);
  }

  applyDisplaySelection() {
    if (!this.rfb) return;
    const display = this.displays.find((item) => item.id === this.selectedDisplayId);
    this.rfb.viewRegion = display || null;
  }

  selectDisplay(displayId = 'all') {
    const nextId = String(displayId);
    if (nextId !== 'all' && !this.displays.some((display) => display.id === nextId)) return false;
    this.selectedDisplayId = nextId;
    this.applyDisplaySelection();
    this.onDisplaysChanged?.(this.displays.map((display) => ({ ...display })), this.selectedDisplayId);
    this.focus();
    return true;
  }

  resetDisplays() {
    this.screenLayout = [];
    this.framebufferSize = { width: 0, height: 0 };
    this.displays = [];
    this.selectedDisplayId = 'all';
    this.onDisplaysChanged?.([], 'all');
  }

  focus() {
    if (this.rfb) this.rfb.focus({ preventScroll: true });
    else this.target.focus({ preventScroll: true });
    this.syncKeyboardFocus();
  }

  removeInputListeners() {
    this.connected = false;
    this.focusGeneration++;
    this.capture = false;
    this.delivery = null;
    this.filePanel?.dispose();
    this.filePanel = null;
    this.visibilityObserver?.disconnect();
    this.visibilityObserver = null;
    window.removeEventListener('focus', this.syncKeyboardFocus);
    window.removeEventListener('blur', this.syncKeyboardFocus);
    document.removeEventListener('focusin', this.syncKeyboardFocus);
    document.removeEventListener('focusout', this.syncKeyboardFocus);
    window.deployerx?.setVncKeyboardFocus?.(false);
    this.removeNativeKeyListener?.();
    this.removeNativeKeyListener = null;
    this.keyboardFocused = false;
    this.nativeKeys.clear();
    window.removeEventListener('keydown', this.handleKeyDown, true);
    this.target.removeEventListener('paste', this.handlePaste);
    this.target.removeEventListener('mousedown', this.handleMouseDown, true);
  }

  clearConnectionTimer() {
    clearTimeout(this.connectionTimer);
    this.connectionTimer = null;
  }

  fail(message) {
    this.failureMessage ||= eventMessage({ detail: { message } }, 'VNC connection failed.');
    if (this.rfb) this.rfb.disconnect();
  }

  disconnect() {
    this.clearConnectionTimer();
    this.removeInputListeners();
    if (!this.rfb) return;
    this.manualDisconnect = true;
    const rfb = this.rfb;
    this.rfb = null;
    rfb.disconnect();
    this.target.replaceChildren();
    this.resetDisplays();
  }
}

export function createVncClient(options) {
  return new VncClient(options);
}
