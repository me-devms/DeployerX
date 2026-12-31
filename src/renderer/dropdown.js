// All single-select fields, including dynamically inserted ones, use this UI.
// The optional fields map adds a leading icon or a footer action by select ID.
function initializeDropdowns(icon, fields = {}, selector = 'select') {
  const instances = new WeakMap();
  let nextId = 0;
  let active = null;

  function close({ restoreFocus = false, within } = {}) {
    if (!active || (within && !within.contains(active.button))) return;
    const { button, menu } = active;
    active = null;
    if (menu.matches(':popover-open')) menu.hidePopover();
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
  }

  function position({ button, menu }) {
    const rect = button.getBoundingClientRect();
    if (!rect.width || !rect.height) return close();
    const edge = 8;
    const gap = 6;
    // Compact lists (roles and font sizes) align with both edges of the trigger.
    const minWidth = menu.querySelector('.app-search, .dropdown-action') ? 180 : 0;
    const width = Math.min(Math.max(rect.width, minWidth), window.innerWidth - edge * 2);
    const left = Math.max(edge, Math.min(rect.left, window.innerWidth - width - edge));
    menu.style.width = `${width}px`;
    menu.style.left = `${left}px`;
    menu.style.removeProperty('--dropdown-space');
    const height = menu.getBoundingClientRect().height;
    const bounds = button.closest('.modal-body')?.getBoundingClientRect();
    let below = Math.min(window.innerHeight, bounds?.bottom ?? Infinity) - rect.bottom - gap - edge;
    let above = rect.top - Math.max(0, bounds?.top ?? 0) - gap - edge;
    // A short dialog may have too little room on either side for even one option.
    const minimum = menu.querySelector('.app-search, .dropdown-action') ? 96 : 56;
    if (bounds && Math.max(above, below) < Math.min(height, minimum)) {
      below = window.innerHeight - rect.bottom - gap - edge;
      above = rect.top - gap - edge;
    }
    const opensUp = below < height && above > below;
    const space = opensUp ? above : below;
    menu.style.setProperty('--dropdown-space', `${Math.max(0, space)}px`);
    menu.style.top = opensUp ? 'auto' : `${rect.bottom + gap}px`;
    menu.style.bottom = opensUp ? `${window.innerHeight - rect.top + gap}px` : 'auto';
  }

  function enhance(select) {
    if (select.multiple || select.size > 1 || instances.has(select)) return;
    const field = fields[select.id] || {};
    const id = field.id || select.id || `dropdown${++nextId}`;
    const sourceLabel = select.labels[0];
    const name = select.getAttribute('aria-label')
      || sourceLabel?.querySelector(':scope > span')?.textContent.trim()
      || sourceLabel?.textContent.trim()
      || 'Select option';
    const wrapper = document.createElement('div');
    wrapper.id = `${id}Dropdown`;
    wrapper.className = 'app-dropdown';
    const button = document.createElement('button');
    button.id = `${id}Button`;
    button.type = 'button';
    button.className = 'dropdown-trigger';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', `${id}Options`);
    button.innerHTML = `
      ${field.icon ? '<span class="dropdown-icon" aria-hidden="true"></span>' : ''}
      <span class="dropdown-label"></span>
      <span class="dropdown-chevron" aria-hidden="true">${icon('chevron-right')}</span>`;
    const label = button.querySelector('.dropdown-label');
    label.id = `${id}Label`;
    const leadingIcon = button.querySelector('.dropdown-icon');
    const menu = document.createElement('div');
    menu.id = `${id}Menu`;
    menu.className = 'dropdown-menu';
    // Use the top layer to avoid clipping by scrolling panels and table cells.
    menu.popover = 'manual';
    const list = document.createElement('div');
    list.id = `${id}Options`;
    list.className = 'dropdown-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', name);
    menu.append(list);
    const instance = { button, menu, refresh };
    instances.set(select, instance);

    let search;
    const status = document.createElement('div');
    status.className = 'dropdown-empty';
    status.setAttribute('role', 'status');
    status.id = `${id}Status`;
    menu.append(status);
    if (select.dataset.projectDropdownSearch === 'true') {
      const bar = document.createElement('div');
      bar.className = 'app-search';
      bar.innerHTML = `${icon('search')}<input type="search" maxlength="200" autocomplete="off" spellcheck="false" data-project-dropdown-search-input>`;
      search = bar.querySelector('input');
      search.placeholder = select.dataset.searchPlaceholder || 'Search options (regex)...';
      search.setAttribute('aria-label', search.placeholder);
      search.setAttribute('aria-controls', list.id);
      search.setAttribute('aria-describedby', status.id);
      search.addEventListener('input', filterOptions);
      menu.prepend(bar);
    }
    if (field.action) {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'dropdown-action';
      action.innerHTML = icon('plus');
      action.append(field.action.label);
      action.addEventListener('click', () => {
        close({ restoreFocus: true });
        field.action.run();
      });
      menu.append(action);
    }

    select.before(wrapper);
    wrapper.append(button, select, menu);
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    function filterOptions() {
      const query = search?.value.trim();
      let pattern;
      let invalid = false;
      try { if (query) pattern = new RegExp(query, 'i'); }
      catch { invalid = true; }
      let visible = 0;
      for (const item of list.children) {
        item.hidden = invalid || Boolean(pattern && !pattern.test(item.textContent));
        if (!item.hidden) visible++;
      }
      search?.setAttribute('aria-invalid', String(invalid));
      status.hidden = visible > 0;
      status.textContent = invalid ? 'Invalid regular expression.' : select.dataset.searchEmpty || 'No matching options.';
    }

    function renderOptions() {
      const focused = document.activeElement?.dataset.optionIndex;
      const items = [];
      for (const option of select.options) {
        if (option.hidden) continue;
        const item = document.createElement('button');
        item.type = 'button';
        item.tabIndex = -1;
        item.className = 'dropdown-option';
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(option.selected));
        item.dataset.optionIndex = option.index;
        item.disabled = option.matches(':disabled');
        item.title = option.label;
        const text = document.createElement('span');
        text.textContent = option.label;
        item.append(text);
        if (option.selected) item.insertAdjacentHTML('beforeend', icon('check'));
        items.push(item);
      }
      list.replaceChildren(...items);
      filterOptions();
      position(instance);
      if (focused !== undefined) focusOption(items.find(item => item.dataset.optionIndex === focused));
    }

    function refresh() {
      const selected = select.selectedOptions[0];
      const text = selected?.dataset.triggerLabel || selected?.label || 'Select option';
      if (label.textContent !== text) {
        label.textContent = text;
        button.title = text;
        button.setAttribute('aria-label', `${name}: ${text}`);
      }
      button.disabled = select.matches(':disabled') || button.classList.contains('is-loading');
      if (!select.matches(':invalid')) button.removeAttribute('aria-invalid');
      if (leadingIcon) {
        const iconName = typeof field.icon === 'function' ? field.icon(select.value) : field.icon;
        if (leadingIcon.dataset.icon !== iconName) {
          leadingIcon.dataset.icon = iconName;
          leadingIcon.innerHTML = icon(iconName);
        }
      }
      if (active !== instance) return;
      if (button.disabled || !button.getClientRects().length) close();
      else renderOptions();
    }

    function enabledItems() {
      return [...menu.querySelectorAll('button:not(:disabled):not([hidden])')];
    }

    function focusOption(preferred) {
      const items = enabledItems();
      const selected = items.find(item => item.getAttribute('aria-selected') === 'true');
      (items.includes(preferred) ? preferred : selected || items[0] || button).focus();
    }

    function open(last = false) {
      if (button.disabled || select.matches(':disabled') || active === instance) return;
      close();
      field.onOpen?.();
      active = instance;
      if (search) search.value = '';
      button.setAttribute('aria-expanded', 'true');
      menu.showPopover();
      renderOptions();
      if (search) search.focus();
      else focusOption(last ? enabledItems().at(-1) : null);
    }

    button.addEventListener('click', () => active === instance ? close() : open());
    button.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        open(event.key === 'ArrowUp');
      }
    });
    list.addEventListener('click', event => {
      const item = event.target.closest('[role="option"]');
      if (!item || item.disabled || select.matches(':disabled')) return;
      close({ restoreFocus: true });
      select.selectedIndex = Number(item.dataset.optionIndex);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    wrapper.addEventListener('keydown', event => {
      if (active !== instance) return;
      if (event.key === 'Escape' || event.key === 'Tab') {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
        }
        close({ restoreFocus: true });
        return;
      }
      if (!menu.contains(event.target)) return;
      const items = enabledItems();
      const index = items.indexOf(event.target);
      if (event.target === search && !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        (event.target === search ? items[0] : event.target)?.click();
        return;
      }
      let next;
      if (event.key === 'ArrowDown') next = items[index + 1] || items[0];
      else if (event.key === 'ArrowUp') next = index <= 0 ? items.at(-1) : items[index - 1];
      else if (event.key === 'Home') next = items[0];
      else if (event.key === 'End') next = items.at(-1);
      else return;
      event.preventDefault();
      next?.focus();
    });

    // Assigning these DOM properties does not notify MutationObserver or fire change.
    for (const key of ['value', 'selectedIndex']) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, key);
      Object.defineProperty(select, key, {
        ...descriptor,
        set(value) {
          descriptor.set.call(this, value);
          refresh();
        }
      });
    }
    // The field's change handler may also clear a custom validation error.
    select.addEventListener('change', () => queueMicrotask(refresh));
    select.addEventListener('focus', () => button.focus());
    select.addEventListener('invalid', event => {
      event.preventDefault();
      button.setAttribute('aria-invalid', 'true');
      button.focus();
    });
    new MutationObserver(refresh).observe(select, {
      childList: true, characterData: true, subtree: true,
      attributeFilter: ['class', 'disabled', 'hidden', 'label', 'required', 'selected', 'value']
    });
    refresh();
  }

  function enhanceAll(root) {
    if (root instanceof HTMLSelectElement && root.matches(selector)) enhance(root);
    else if (root.childElementCount) root.querySelectorAll(selector).forEach(enhance);
  }

  enhanceAll(document);
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element && node.isConnected) enhanceAll(node);
      }
    }
    if (active && !active.button.isConnected) close();
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('reset', event => {
    queueMicrotask(() => {
      if (event.defaultPrevented) return;
      for (const field of event.target.elements) {
        const instance = instances.get(field);
        if (!instance) continue;
        instance.button.removeAttribute('aria-invalid');
        instance.refresh();
      }
    });
  });
  function dismissOutside(event) {
    if (active && !active.button.parentElement.contains(event.target)) close();
  }
  document.addEventListener('click', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
  window.addEventListener('resize', () => {
    if (active) requestAnimationFrame(() => { if (active) position(active); });
  });
  window.addEventListener('scroll', event => {
    if (active && event.target.contains?.(active.button)) close();
  }, true);
  return { close };
}
