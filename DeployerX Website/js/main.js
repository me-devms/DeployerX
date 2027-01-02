(() => {
  'use strict';

  const root = document.documentElement;
  const body = document.body;
  const navbar = document.querySelector('.navbar');
  const themeButton = document.querySelector('.theme-toggle');
  const menuButton = document.querySelector('.menu-button');
  const menuOverlay = document.querySelector('.menu-overlay');
  const menuLinks = [...menuOverlay.querySelectorAll('a')];
  const downloadDialog = document.querySelector('#download-dialog');
  const downloadDialogClose = downloadDialog?.querySelector('.download-dialog-close');
  const releaseNotesDialog = document.querySelector('#release-notes-dialog');
  const releaseNotesDialogClose = releaseNotesDialog?.querySelector('.release-dialog-close');
  const releaseNotesContent = releaseNotesDialog?.querySelector('[data-release-notes-content]');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let menuTrigger = null;
  let downloadTrigger = null;
  let currentReleaseVerified = false;
  let releaseNotesTrigger = null;

  const releaseAssets = {
    windows: { suffix: 'Setup-x64.exe', label: 'Setup · x64' },
    arm64: { suffix: 'arm64.dmg', label: 'DMG · Apple silicon' },
    x64: { suffix: 'x64.dmg', label: 'DMG · Intel' },
    linux: { suffix: 'x86_64.AppImage', label: 'AppImage · x64' }
  };

  const releaseFallback = {
    tag: 'v0.2.16',
    releaseDate: '2027-01-02',
    page: 'https://github.com/me-devms/DeployerX/releases/tag/v0.2.16',
    body: "## What's new in v0.2.16\n\n- Open a host and choose **SSH Terminal**, **SFTP**, or **FTP**. You can transfer files without starting a shell. The available options depend on your host settings and permissions.\n- Keep the host tab open after a connection drops. Reconnect from the same tab or close an idle host without a disconnect prompt.\n- Check the host group and login address in the terminal footer. The Files panel now reuses directory rows when you search, sort, or upload files.\n- Review MCP commands in a read-only tab that stays open between runs. An idle tab no longer counts as a live connection.\n- See one **MCP connected** alert per host for new command, file, and metrics connections. After a minute without a new connection, the next one marks the alert unread again. Successful manual connections stay in recent activity, and failed attempts still trigger alerts.\n\n## Upgrading\n\nFinish active commands and transfers before installing. If you installed DeployerX with Windows Setup, choose **Update Now** beside Search or in Notifications, then **Install Now**. For Windows Portable, macOS, and Linux, choose the matching package on [GitHub Releases](https://github.com/me-devms/DeployerX/releases/tag/v0.2.16).",
    assets: Object.fromEntries(Object.entries(releaseAssets).map(([key, { suffix }]) => [
      key, { url: `https://github.com/me-devms/DeployerX/releases/download/v0.2.16/DeployerX-0.2.16-${suffix}` }
    ]))
  };

  async function macArchitecture() {
    const hints = navigator.userAgentData;
    if (hints?.platform === 'macOS' && hints.getHighEntropyValues) {
      try {
        const { architecture } = await hints.getHighEntropyValues(['architecture']);
        if (architecture === 'x86') return 'x64';
      } catch {
        // The browser may withhold processor information.
      }
    }
    return 'arm64';
  }

  const macChip = macArchitecture();

  function formatFileSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return 'Size unavailable';
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function renderLatestRelease(release, verified, chip) {
    currentReleaseVerified = verified;
    document.querySelectorAll('[data-latest-version]').forEach((element) => {
      element.textContent = release.tag;
    });
    document.querySelectorAll('[data-latest-release-link]').forEach((link) => {
      link.href = release.page;
    });
    const releaseLink = document.querySelector('[data-release-notes-link]');
    if (releaseLink) releaseLink.href = release.page;
    const entry = document.querySelector('.release-entry');
    if (release.tag !== releaseFallback.tag) {
      entry.querySelector('header strong').textContent = release.tag;
      const date = entry.querySelector('time');
      date.dateTime = release.releaseDate;
      date.textContent = formatReleaseDate(release.releaseDate);
      const content = entry.querySelector('.release-content');
      content.className = 'release-notes-content';
      content.innerHTML = renderReleaseMarkdown(release.body);
    }
    const links = [...downloadDialog.querySelectorAll('[data-release-asset]')];
    let available = 0;
    for (const link of links) {
      const platform = link.dataset.releaseAsset;
      const key = platform === 'mac' ? chip : platform;
      const asset = release.assets[key];
      link.hidden = !asset;
      if (!asset) continue;
      available++;
      link.href = asset.url;
      link.removeAttribute('aria-disabled');
      const size = asset.size ? ' · ' + formatFileSize(asset.size) : '';
      link.querySelector('em').textContent = releaseAssets[key].label + size;
    }
    const status = downloadDialog.querySelector('[data-release-status]');
    status.textContent = verified ? available + ' downloads from GitHub' : 'Downloads for ' + release.tag;
  }

  function formatReleaseDate(value) {
    return new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  }

  async function fetchLatestRelease() {
    try {
      const response = await fetch('https://api.github.com/repos/me-devms/DeployerX/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw new Error('Latest release request failed.');
      const data = await response.json();
      const tag = data.tag_name;
      if (!/^v\d+\.\d+\.\d+$/.test(tag) || tag.localeCompare(releaseFallback.tag, 'en', { numeric: true }) < 0) {
        throw new Error('Missing or stale release.');
      }
      const version = tag.slice(1);
      const assets = Object.fromEntries(Object.entries(releaseAssets).map(([key, { suffix }]) => {
        const asset = data.assets.find(item => item.name === 'DeployerX-' + version + '-' + suffix);
        return [key, asset && { url: asset.browser_download_url, size: asset.size }];
      }));
      if (!Object.values(assets).some(Boolean)) throw new Error('Missing release assets.');
      const release = {
        tag, assets,
        releaseDate: data.published_at || data.created_at,
        page: data.html_url,
        body: data.body?.trim() || (tag === releaseFallback.tag ? releaseFallback.body : '')
      };
      renderLatestRelease(release, true, await macChip);
      return release;
    } catch {
      renderLatestRelease(releaseFallback, false, await macChip);
      return releaseFallback;
    }
  }

  // Make the correct installer available even while GitHub is responding.
  const latestReleasePromise = macChip.then(chip => {
    renderLatestRelease(releaseFallback, false, chip);
    return fetchLatestRelease();
  });

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderReleaseMarkdown(markdown = '') {
    const lines = String(markdown || '').replace(/\r/g, '').split('\n');
    const output = [];
    let list = null;
    const inline = (value) => escapeHtml(value)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    const closeList = () => { if (list) { output.push(`</ul>`); list = null; } };
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) { closeList(); continue; }
      const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (heading) { closeList(); output.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`); continue; }
      const item = trimmed.match(/^[-*]\s+(.+)$/);
      if (item) { if (!list) { output.push('<ul>'); list = true; } output.push(`<li>${inline(item[1])}</li>`); continue; }
      closeList();
      output.push(`<p>${inline(trimmed)}</p>`);
    }
    closeList();
    return output.join('') || '<p>No release notes were published for this version.</p>';
  }

  async function openReleaseNotes(trigger) {
    if (!releaseNotesDialog) return;
    releaseNotesTrigger = trigger;
    if (typeof releaseNotesDialog.showModal === 'function') releaseNotesDialog.showModal();
    root.classList.add('release-notes-open');
    body.classList.add('release-notes-open');
    const title = releaseNotesDialog.querySelector('[data-release-notes-title]');
    const version = releaseNotesDialog.querySelector('[data-release-notes-version]');
    const meta = releaseNotesDialog.querySelector('[data-release-notes-meta]');
    const status = releaseNotesDialog.querySelector('[data-release-notes-status]');
    if (releaseNotesContent) releaseNotesContent.innerHTML = '<p class="release-notes-loading">Loading the latest release notes...</p>';
    const release = await latestReleasePromise;
    if (version) version.textContent = release.tag || 'Latest';
    if (title) title.textContent = 'DeployerX ' + release.tag;
    if (meta) meta.textContent = release.releaseDate ? formatReleaseDate(release.releaseDate) : 'Latest published release';
    if (releaseNotesContent) releaseNotesContent.innerHTML = renderReleaseMarkdown(release.body);
    if (status) status.textContent = currentReleaseVerified ? 'Release notes fetched from GitHub.' : 'Showing the bundled release notes fallback.';
    releaseNotesDialogClose?.focus({ preventScroll: true });
  }

  function closeReleaseNotes() {
    if (!releaseNotesDialog?.open) return;
    releaseNotesDialog.close();
    root.classList.remove('release-notes-open');
    body.classList.remove('release-notes-open');
    releaseNotesTrigger?.focus({ preventScroll: true });
  }

  document.querySelectorAll('[data-release-notes-trigger]').forEach((trigger) => {
    trigger.addEventListener('click', (event) => { event.preventDefault(); openReleaseNotes(trigger); });
  });
  releaseNotesDialogClose?.addEventListener('click', closeReleaseNotes);
  releaseNotesDialog?.addEventListener('click', (event) => { if (event.target === releaseNotesDialog) closeReleaseNotes(); });
  releaseNotesDialog?.addEventListener('cancel', (event) => { event.preventDefault(); closeReleaseNotes(); });
  releaseNotesDialog?.addEventListener('close', () => {
    root.classList.remove('release-notes-open');
    body.classList.remove('release-notes-open');
    releaseNotesTrigger?.focus({ preventScroll: true });
  });

  function openDownloadDialog(trigger) {
    if (!downloadDialog) return;
    downloadTrigger = trigger;
    if (typeof downloadDialog.showModal === 'function') downloadDialog.showModal();
    body.classList.add('download-open');
    downloadDialogClose?.focus({ preventScroll: true });
  }

  function closeDownloadDialog() {
    if (!downloadDialog?.open) return;
    downloadDialog.close();
    body.classList.remove('download-open');
    downloadTrigger?.focus({ preventScroll: true });
  }

  document.querySelectorAll('[data-download-trigger]').forEach((trigger) => {
    trigger.addEventListener('click', () => openDownloadDialog(trigger));
  });

  downloadDialogClose?.addEventListener('click', closeDownloadDialog);
  downloadDialog?.addEventListener('click', (event) => {
    if (event.target === downloadDialog) closeDownloadDialog();
  });
  downloadDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDownloadDialog();
  });
  downloadDialog?.addEventListener('close', () => {
    body.classList.remove('download-open');
    downloadTrigger?.focus({ preventScroll: true });
  });

  async function refreshGitHubStars() {
    const counts = [...document.querySelectorAll('[data-github-stars]')];
    if (!counts.length) return;
    try {
      const response = await fetch('https://api.github.com/repos/me-devms/DeployerX', {
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (!response.ok) return;
      const repository = await response.json();
      if (!Number.isFinite(repository.stargazers_count)) return;
      const formatted = new Intl.NumberFormat('en', { notation: repository.stargazers_count >= 1000 ? 'compact' : 'standard' }).format(repository.stargazers_count);
      counts.forEach((count) => {
        count.textContent = formatted;
        count.closest('.github-stars')?.setAttribute('aria-label', `${repository.stargazers_count} GitHub stars`);
      });
    } catch {
      // The static fallback remains visible when GitHub is unavailable.
    }
  }

  refreshGitHubStars();

  async function refreshGitHubContributors() {
    const avatars = document.querySelector('[data-contributor-avatars]');
    const more = avatars?.querySelector('[data-contributor-more]');
    if (!avatars || !more) return;
    try {
      const response = await fetch('https://api.github.com/repos/me-devms/DeployerX/contributors?per_page=6&anon=0', {
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (!response.ok) return;
      const contributors = (await response.json())
        .filter((contributor) => contributor?.login && contributor?.html_url && contributor?.avatar_url)
        .slice(0, 5);
      if (!contributors.length) return;

      const links = contributors.map((contributor) => {
        const link = document.createElement('a');
        link.href = contributor.html_url;
        link.target = '_blank';
        link.rel = 'noreferrer';
        link.setAttribute('aria-label', `${contributor.login} on GitHub`);
        const image = document.createElement('img');
        image.src = contributor.avatar_url;
        image.width = 56;
        image.height = 56;
        image.alt = contributor.login;
        image.loading = 'lazy';
        image.decoding = 'async';
        link.appendChild(image);
        return link;
      });
      avatars.replaceChildren(...links, more);
    } catch {
      // The local contributor portraits remain visible when GitHub is unavailable.
    }
  }

  refreshGitHubContributors();

  const storedTheme = localStorage.getItem('deployerx-theme');
  const preferredTheme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';

  function setTheme(theme) {
    root.dataset.theme = theme;
    document.querySelectorAll('[data-app-shot]').forEach(link => {
      const url = 'assets/' + link.dataset.appShot + '-' + theme + '.png';
      link.href = url;
      link.querySelector('img').src = url;
    });
    themeButton.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`);
    document.querySelector('meta[name="theme-color"]').setAttribute('content', theme === 'dark' ? '#0b1118' : '#f5f8fb');
  }

  setTheme(storedTheme || preferredTheme);

  themeButton.addEventListener('click', () => {
    const nextTheme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    localStorage.setItem('deployerx-theme', nextTheme);
  });

  function focusableMenuItems() {
    return [...menuOverlay.querySelectorAll('a[href], button:not([disabled])')];
  }

  function openMenu() {
    menuTrigger = document.activeElement;
    body.classList.add('menu-open');
    menuOverlay.classList.add('is-open');
    menuOverlay.setAttribute('aria-hidden', 'false');
    menuButton.setAttribute('aria-expanded', 'true');
    menuButton.setAttribute('aria-label', 'Close menu');
    window.setTimeout(() => {
      if (menuOverlay.classList.contains('is-open')) menuLinks[0]?.focus({ preventScroll: true });
    }, 280);
  }

  function closeMenu({ restoreFocus = true } = {}) {
    body.classList.remove('menu-open');
    menuOverlay.classList.remove('is-open');
    menuOverlay.setAttribute('aria-hidden', 'true');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.setAttribute('aria-label', 'Open menu');
    if (restoreFocus) menuTrigger?.focus();
  }

  menuButton.addEventListener('click', () => {
    if (menuOverlay.classList.contains('is-open')) closeMenu();
    else openMenu();
  });

  menuLinks.forEach((link) => link.addEventListener('click', () => closeMenu({ restoreFocus: false })));

  document.addEventListener('keydown', (event) => {
    if (!menuOverlay.classList.contains('is-open')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusableMenuItems();
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  function updateHeader() {
    navbar.classList.toggle('is-scrolled', window.scrollY > 20);
  }
  updateHeader();
  window.addEventListener('scroll', updateHeader, { passive: true });

  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const panels = [...document.querySelectorAll('[role="tabpanel"]')];

  function selectTab(tab) {
    tabs.forEach((item) => {
      const active = item === tab;
      item.setAttribute('aria-selected', String(active));
      item.tabIndex = active ? 0 : -1;
    });
    panels.forEach((panel) => {
      panel.hidden = panel.id !== tab.getAttribute('aria-controls');
    });
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      let targetIndex = index;
      if (event.key === 'ArrowLeft') targetIndex = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'ArrowRight') targetIndex = (index + 1) % tabs.length;
      if (event.key === 'Home') targetIndex = 0;
      if (event.key === 'End') targetIndex = tabs.length - 1;
      selectTab(tabs[targetIndex]);
      tabs[targetIndex].focus();
    });
  });

  const copyStatus = document.querySelector('.copy-status');
  document.querySelectorAll('[data-copy-target]').forEach((button) => {
    button.addEventListener('click', async () => {
      const target = document.getElementById(button.dataset.copyTarget);
      const text = target?.innerText || '';
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(target);
        selection.removeAllRanges();
        selection.addRange(range);
        document.execCommand('copy');
        selection.removeAllRanges();
      }
      const label = button.querySelector('span');
      label.textContent = 'Copied';
      button.querySelector('use').setAttribute('href', '#icon-check');
      copyStatus.textContent = 'Source commands copied to clipboard.';
      window.setTimeout(() => {
        label.textContent = 'Copy';
        button.querySelector('use').setAttribute('href', '#icon-copy');
      }, 1800);
    });
  });

  document.querySelectorAll('.faq-item button').forEach((button) => {
    button.addEventListener('click', () => {
      const item = button.closest('.faq-item');
      const shouldOpen = !item.classList.contains('is-open');
      document.querySelectorAll('.faq-item').forEach((other) => {
        other.classList.remove('is-open');
        other.querySelector('button').setAttribute('aria-expanded', 'false');
      });
      if (shouldOpen) {
        item.classList.add('is-open');
        button.setAttribute('aria-expanded', 'true');
      }
    });
  });

  const revealItems = document.querySelectorAll('[data-reveal]');
  if (reduceMotion || !('IntersectionObserver' in window)) {
    revealItems.forEach((item) => item.classList.add('is-visible'));
  } else {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    revealItems.forEach((item) => revealObserver.observe(item));
  }

  document.getElementById('current-year').textContent = String(new Date().getFullYear());
})();
