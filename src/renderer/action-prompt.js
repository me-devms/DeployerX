// Light DOM keeps form ownership, labels, focus and the existing event handlers intact.
// Each prompt supplies its copy, optional controls and actions to the same layout.
const actionPrompt = (() => {
  const template = document.createElement('template');
  template.innerHTML = `
    <svg class="connection-path" viewBox="0 0 260 40" aria-hidden="true">
      <use href="#connection-path"></use>
      <g class="connection-waiting">
        <path d="M119 20h23" stroke-width="3" stroke-dasharray="0 11" opacity=".55" />
        <circle class="connection-pulse" cx="130" cy="20" r="5" />
      </g>
      <g class="connection-alert">
        <circle cx="130" cy="20" r="12" />
        <path d="M130 14v7m0 5v.1" />
      </g>
      <g class="update-complete">
        <circle cx="130" cy="20" r="12" />
        <path d="m124.5 20 4 4 7.5-8" pathLength="1" />
      </g>
      <g class="disconnect-symbol" transform="translate(130 20) rotate(-45)">
        <path class="plug" d="M-15 0h5m10-6h-6a4 4 0 0 0-4 4v4a4 4 0 0 0 4 4H0ZM0-2.5h4M0 2.5h4" />
        <path class="socket" d="M15 0h-5M0-6h6a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H0Z" />
      </g>
      <use class="prompt-symbol" x="116" y="6" width="28" height="28"></use>
    </svg>
    <div class="prompt-copy"></div>
    <div class="prompt-body"></div>
    <footer></footer>`;
  const symbols = new Map([
    ['progress', '.connection-waiting'], ['error', '.connection-alert'],
    ['complete', '.update-complete'], ['disconnect', '.disconnect-symbol']
  ]);

  function setSymbol(card, name, tone = 'default') {
    const path = card.querySelector('.connection-path');
    const symbol = template.content.querySelector(symbols.get(name) || '.prompt-symbol').cloneNode(true);
    if (!symbols.has(name)) symbol.setAttribute('href', '#icon-' + name);
    path.lastElementChild.replaceWith(symbol);
    card.dataset.prompt = name;
    card.dataset.tone = tone;
  }

  function mount(card) {
    const layout = template.content.cloneNode(true);
    const copy = layout.querySelector('.prompt-copy');
    const body = layout.querySelector('.prompt-body');
    const footer = layout.querySelector('footer');
    layout.querySelectorAll('svg > g').forEach(node => node.remove());
    for (const node of [...card.children]) {
      if (node.matches('.prompt-close')) layout.prepend(node);
      else if (node.matches('h2, .connection-address, .connection-detail, div[role="status"]')) copy.append(node);
      else if (node.matches('button')) footer.append(node);
      else body.append(node);
    }
    card.classList.add('connection-card');
    card.replaceChildren(layout);
    for (const button of card.querySelectorAll('[data-prompt-close]')) {
      button.addEventListener('click', () => card.close());
    }
    setSymbol(card, card.dataset.prompt);
  }

  const actions = new Map([
    ['Delete', ['trash', 'danger']], ['Delete group', ['trash', 'danger']],
    ['Delete workspace', ['trash', 'danger']], ['Discard', ['trash', 'danger']],
    ['Remove', ['user', 'danger']], ['Revoke', ['mail', 'danger']],
    ['Suspend', ['user', 'danger']], ['Disable', ['lock', 'danger']],
    ['Forget', ['trash', 'danger']], ['Stop sharing', ['network', 'danger']],
    ['Disconnect', ['disconnect', 'danger']], ['Disconnect MCP', ['disconnect', 'danger']],
    ['Close terminal', ['terminal', 'danger']], ['Close tabs', ['terminal', 'danger']],
    ['Stop all sessions', ['stop', 'danger']], ['Sign out', ['log-out', 'danger']],
    ['Replace', ['swap', 'danger']], ['Rotate token', ['key', 'warning']],
    ['Trust certificate', ['shield', 'warning']], ['Trust server', ['shield', 'warning']],
    ['Run command', ['terminal', 'warning']], ['Reconnect', ['refresh']],
    ['Import hosts', ['import']], ['Import', ['import']], ['Send code', ['mail']],
    ['Continue', ['cloud']]
  ]);

  function setAction(card, label) {
    setSymbol(card, ...(actions.get(label) || ['alert', 'warning']));
  }

  document.querySelectorAll('[data-prompt]').forEach(mount);
  return { setSymbol, setAction };
})();
