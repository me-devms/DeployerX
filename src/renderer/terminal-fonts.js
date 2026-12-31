// Keep the terminal toolbar and every open xterm pane in sync.
function createTerminalFonts({ storageKey, preferredFamily, onChange }) {
  const minSize = 8;
  const maxSize = 32;
  const clampSize = size => Math.max(minSize, Math.min(maxSize, size));
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    // Storage may be disabled for local files.
  }

  const canvas = document.createElement('canvas').getContext('2d');
  function width(name, text, fallback = 'monospace') {
    canvas.font = `32px ${JSON.stringify(name)}, ${fallback}`;
    return canvas.measureText(text).width;
  }

  // Without Local Font Access, only offer families that resolve independently
  // of the fallback. FontFaceSet.check alone also succeeds for missing fonts.
  const candidates = [
    preferredFamily, 'Cascadia Mono', 'Cascadia Code', 'Consolas', 'Courier New',
    'Lucida Console', 'Menlo', 'Monaco', 'SF Mono', 'DejaVu Sans Mono',
    'Liberation Mono', 'Ubuntu Mono', 'Noto Sans Mono', 'Fira Code',
    'JetBrains Mono', 'Source Code Pro', 'IBM Plex Mono', 'Roboto Mono'
  ];
  if (typeof saved?.family === 'string' && saved.family) candidates.push(saved.family);
  let families = [...new Set(candidates)].filter(name =>
    canvas && width(name, 'Wa1il', 'serif') === width(name, 'Wa1il', 'monospace')
  );
  let family = saved?.family === '' || families.includes(saved?.family) ? saved.family : families[0] || '';
  let size = Number.isInteger(saved?.size) ? clampSize(saved.size) : 13;
  let familySelect;
  let sizeSelect;
  const button = document.getElementById('terminalFontButton');
  const menu = document.getElementById('terminalFontMenu');
  const value = document.getElementById('terminalFontValue');
  const smaller = document.getElementById('terminalFontDecrease');
  const larger = document.getElementById('terminalFontIncrease');
  let loading = false;
  let loaded = false;

  function options() {
    return { fontFamily: family ? `${JSON.stringify(family)}, monospace` : 'monospace', fontSize: size };
  }

  function renderSize() {
    value.textContent = size + ' px';
    smaller.disabled = size <= minSize;
    larger.disabled = size >= maxSize;
  }

  function setConnected(connected) {
    if (!connected && menu.matches(':popover-open')) menu.hidePopover();
    button.hidden = !connected;
  }

  function update(nextFamily, nextSize) {
    if (family === nextFamily && size === nextSize) return;
    family = nextFamily;
    size = nextSize;
    if (familySelect?.isConnected) familySelect.value = family;
    if (sizeSelect?.isConnected) sizeSelect.value = String(size);
    renderSize();
    onChange?.(options());
    try {
      localStorage.setItem(storageKey, JSON.stringify({ family, size }));
    } catch {
      // Keep the selection for this session.
    }
  }

  function fillFamilies() {
    familySelect.replaceChildren(new Option('System monospace', ''),
      ...families.map(name => new Option(name, name)));
    familySelect.value = family;
  }

  async function loadFonts() {
    if (loaded || loading || !window.queryLocalFonts) return;
    loading = true;
    try {
      const fonts = await window.queryLocalFonts();
      const names = [...new Set(fonts.map(font => font.family.trim()).filter(Boolean))];
      if (!names.length) return;
      const mono = new Set(names.filter(name => canvas && width(name, 'i') === width(name, 'W')));
      families = names.sort((a, b) => Number(mono.has(b)) - Number(mono.has(a)) || a.localeCompare(b));
      loaded = true;
      if (family && !families.includes(family)) update('', size);
      if (familySelect?.isConnected) fillFamilies();
    } catch {
      // Browsers can deny font access. The locally detected choices remain usable.
    } finally {
      loading = false;
    }
  }

  function bind(font, fontSize) {
    familySelect = font;
    sizeSelect = fontSize;
    font.dataset.projectDropdownSearch = 'true';
    font.dataset.searchPlaceholder = 'Search fonts';
    font.dataset.searchEmpty = 'No matching fonts.';
    fillFamilies();
    fontSize.replaceChildren(...Array.from({ length: maxSize - minSize + 1 }, (_, i) =>
      new Option(`${i + minSize} px`, String(i + minSize))));
    fontSize.value = String(size);
    font.addEventListener('change', () => update(font.value, size));
    fontSize.addEventListener('change', () => update(family, Number(fontSize.value)));
    smaller.addEventListener('click', () => update(family, clampSize(size - 1)));
    larger.addEventListener('click', () => update(family, clampSize(size + 1)));
    renderSize();
  }

  function zoom(event) {
    if (!event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    event.stopPropagation();
    update(family, clampSize(size - Math.sign(event.deltaY)));
  }

  return { options, bind, loadFonts, zoom, setConnected };
}
