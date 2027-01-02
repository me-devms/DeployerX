// Shared by the Pages build and the live release check in the browser.
const DeployerXRelease = (() => {
  const repository = 'https://github.com/me-devms/DeployerX';
  const platforms = {
    windows: { suffix: 'Setup-x64.exe', label: 'Setup · x64' },
    arm64: { suffix: 'arm64.dmg', label: 'DMG · Apple silicon' },
    x64: { suffix: 'x64.dmg', label: 'DMG · Intel' },
    linux: { suffix: 'x86_64.AppImage', label: 'AppImage · x64' }
  };

  function fromGitHub(data) {
    const tag = data.tag_name;
    if (data.draft || data.prerelease || !/^v\d+\.\d+\.\d+$/.test(tag) ||
        !data.published_at || !Number.isFinite(Date.parse(data.published_at))) {
      throw new Error('Expected a published stable DeployerX release.');
    }
    const page = repository + '/releases/tag/' + tag;
    if (data.html_url !== page) throw new Error('Unexpected GitHub release URL.');
    const assets = {};
    for (const [key, { suffix }] of Object.entries(platforms)) {
      const name = 'DeployerX-' + tag.slice(1) + '-' + suffix;
      const asset = data.assets.find(item => item.name === name);
      if (asset?.state !== 'uploaded' || !(asset.size > 0) ||
          asset.browser_download_url !== repository + '/releases/download/' + tag + '/' + name) {
        throw new Error('Missing or invalid release download: ' + name);
      }
      assets[key] = { url: asset.browser_download_url, size: asset.size };
    }
    return { tag, page, assets, releaseDate: data.published_at, body: (data.body || '').trim() };
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function highlights(body) {
    const lines = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const bullets = lines.filter(line => /^[-*+]\s+/.test(line));
    const items = bullets.length ? bullets : lines.filter(line => !line.startsWith('#'));
    if (!items.length) return '<p>No release notes were published for this version.</p>';
    return items.slice(0, 3).map((line, i) => {
      const text = line.replace(/^[-*+]\s+/, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\*\*|`/g, '');
      return '<div><span class="change-label improved">0' + (i + 1) + '</span><p>' + escapeHtml(text) + '</p></div>';
    }).join('\n');
  }

  return { platforms, fromGitHub, escapeHtml, highlights };
})();

if (typeof module !== 'undefined') module.exports = DeployerXRelease;
