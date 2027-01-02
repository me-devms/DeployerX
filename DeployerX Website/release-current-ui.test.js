const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { buildWebsite } = require('./build-release');
const { fromGitHub } = require('./js/release');

const base = 'https://github.com/me-devms/DeployerX/releases';
function release(version) {
  return {
    tag_name: 'v' + version,
    published_at: '2030-03-04T00:15:00Z',
    html_url: base + '/tag/v' + version,
    body: '## Changes in ' + version + '\n\n- Added **tabs**\n- Better search\n- Fixed uploads\n- Fourth change',
    assets: ['Setup-x64.exe', 'arm64.dmg', 'x64.dmg', 'x86_64.AppImage'].map(suffix => {
      const name = 'DeployerX-' + version + '-' + suffix;
      return { name, size: 123456, state: 'uploaded', browser_download_url: base + '/download/v' + version + '/' + name };
    })
  };
}

function render(t, data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deployerx-website-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  buildWebsite(data, dir);
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const fallback = JSON.parse(html.match(/id="release-data">(.+?)<\/script>/)[1]);
  return { html, fallback, dir };
}

test('successive releases update all visible versions, dates, notes, links and metadata without source edits', t => {
  for (const version of ['2.9.99', '2.10.0']) {
    const data = release(version);
    const { html, fallback, dir } = render(t, data);
    assert.deepEqual([...html.matchAll(/data-latest-version>([^<]+)/g)].map(m => m[1]), Array(6).fill(data.tag_name));
    assert.match(html, /March 4, 2030/);
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(schema.softwareVersion, version);
    assert.equal(schema.downloadUrl, data.html_url);
    assert.equal(fallback.body, data.body);
    assert.equal(fallback.releaseDate, data.published_at);
    assert.equal(fallback.page, data.html_url);
    const summary = html.split('data-release-highlights>')[1].split('<footer>')[0];
    assert.match(summary, /Added tabs[\s\S]+Better search[\s\S]+Fixed uploads/);
    assert.doesNotMatch(summary, /Fourth change/);
    const links = [...html.matchAll(/href="([^"]+)" [^>]*data-(?:latest-release-link|release-notes-link)/g)];
    assert.equal(links.length, 4);
    assert.ok(links.every(([, url]) => url === data.html_url));
    for (const file of ['css/tokens.css', 'css/base.css', 'css/components.css', 'css/responsive.css', 'js/release.js', 'js/main.js']) {
      assert.ok(html.includes(file + '?v=' + version + '-'));
      assert.ok(fs.existsSync(path.join(dir, file)));
    }
    assert.deepEqual(fs.readdirSync(dir).sort(), ['_headers', 'assets', 'css', 'index.html', 'js']);
  }
});

test('offers one installer per platform and includes both Mac architectures offline', t => {
  const data = release('1.2.3');
  const { html, fallback } = render(t, data);
  assert.deepEqual([...html.matchAll(/href="([^"]+)" data-release-asset="([^"]+)"/g)].map(([, url, key]) => [key, url]), [
    ['windows', data.assets[0].browser_download_url],
    ['mac', data.assets[1].browser_download_url],
    ['linux', data.assets[3].browser_download_url]
  ]);
  for (const [i, key] of ['windows', 'arm64', 'x64', 'linux'].entries()) {
    assert.deepEqual(fallback.assets[key], { url: data.assets[i].browser_download_url, size: data.assets[i].size });
  }
});

test('rejects incomplete, non-stable or unrelated releases before deployment', () => {
  const data = release('3.4.5');
  for (const patch of [{ draft: true }, { prerelease: true }, { tag_name: 'v3.4.5-beta' }, { published_at: null },
    { html_url: 'https://example.com' }, { assets: data.assets.slice(1) }]) {
    assert.throws(() => fromGitHub({ ...data, ...patch }));
  }
  for (const patch of [{ state: 'starter' }, { size: 0 }, { browser_download_url: 'https://example.com/installer' }]) {
    const partial = release('3.4.5');
    Object.assign(partial.assets[2], patch);
    assert.throws(() => fromGitHub(partial), /Missing or invalid release download/);
  }
});

test('release text stays inert in HTML and round trips through the bundled JSON', t => {
  const data = release('4.5.6');
  data.body = '- </script><script>alert(1)</script> & $&\n- café';
  const { html, fallback } = render(t, data);
  assert.equal(fallback.body, data.body);
  assert.doesNotMatch(html, /<script>alert/);
  assert.ok(html.includes('&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; $&amp;'));
});

test('retains theme, menu, release controls and screenshots in the deployed files', t => {
  const { dir, html } = render(t, release('2.3.4'));
  assert.match(html, /class="icon-button theme-toggle"/);
  assert.match(html, /id="menu-overlay"/);
  assert.match(html, /id="release-notes-dialog"/);
  for (const view of ['hosts', 'terminal']) {
    assert.ok(html.includes('data-app-shot="' + view + '"'));
    for (const theme of ['dark', 'light']) {
      const image = fs.readFileSync(path.join(dir, 'assets', view + '-' + theme + '.png'));
      assert.equal(image.readUInt32BE(16), 1280);
      assert.equal(image.readUInt32BE(20), 770);
    }
  }
});
