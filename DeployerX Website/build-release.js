const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { fromGitHub, highlights } = require('./js/release');

function buildWebsite(data, destination) {
  const release = fromGitHub(data);
  const version = release.tag.slice(1);
  const date = new Date(release.releaseDate);
  const displayDate = date.toLocaleDateString('en-US', {
    timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric'
  });
  // Keep release Markdown inside the JSON script, even if it contains a closing tag.
  const json = JSON.stringify(release).replaceAll('<', '\\u003c');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8')
    .replace(/(href|src)="((?:css|js)\/[^"]+)"/g, (_, attribute, file) => {
      const hash = createHash('sha256').update(fs.readFileSync(path.join(__dirname, file))).digest('hex');
      return attribute + '="' + file + '?v=' + version + '-' + hash.slice(0, 10) + '"';
    })
    .replace('"applicationCategory":', '"softwareVersion": "' + version + '",\n        "applicationCategory":')
    .replace(/data-latest-version>[^<]*/g, 'data-latest-version>' + release.tag)
    .replace('<time data-release-date></time>', '<time data-release-date datetime="' + date.toISOString() + '">' + displayDate + '</time>')
    .replace(/href="[^"]+" data-release-asset="(\w+)"/g, (_, platform) => {
      const asset = release.assets[platform === 'mac' ? 'arm64' : platform];
      return 'href="' + asset.url + '" data-release-asset="' + platform + '"';
    })
    .replaceAll('https://github.com/me-devms/DeployerX/releases/latest', release.page)
    .replace('data-release-highlights></div>', () => 'data-release-highlights>' + highlights(release.body) + '</div>')
    .replace('id="release-data">null</script>', () => 'id="release-data">' + json + '</script>');

  fs.mkdirSync(destination, { recursive: true });
  for (const name of ['assets', 'css', 'js', '_headers']) {
    fs.cpSync(path.join(__dirname, name), path.join(destination, name), { recursive: true });
  }
  fs.writeFileSync(path.join(destination, 'index.html'), html);
}

if (require.main === module) {
  const [input, destination] = process.argv.slice(2);
  buildWebsite(JSON.parse(fs.readFileSync(input, 'utf8')), destination);
}

module.exports = { buildWebsite };
