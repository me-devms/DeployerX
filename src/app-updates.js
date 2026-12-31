const fs = require('node:fs');

// Only stable release tags are candidates. electron-updater independently checks
// compatibility, rollout eligibility and the downloaded artifact.
function newerVersion(tag, current) {
  const version = String(tag || '').replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) return '';
  const installed = current.split(/[+-]/)[0];
  const order = version.localeCompare(installed, 'en', { numeric: true });
  return order > 0 || (order === 0 && current.includes('-')) ? version : '';
}

function createAppUpdates({ updater, version, releasesUrl, pendingFile, publish, fetchRelease = fetch }) {
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  let checking;
  let downloading;
  let verifiedVersion = '';
  let saved = {};
  let state = { enabled: true, status: 'idle', message: 'Checking for GitHub releases.' };
  try {
    const marker = JSON.parse(fs.readFileSync(pendingFile, 'utf8'));
    const pending = newerVersion(marker.version, version);
    if (pending) {
      saved = { version: pending, downloaded: marker.downloaded === true };
      state = { ...state, status: 'available', availableVersion: pending, message: 'Checking the pending update.' };
    } else fs.unlinkSync(pendingFile);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not restore the pending update.', error.message);
  }

  function set(patch) {
    state = { ...state, ...patch };
    publish(state);
  }

  // Never persist installer paths or trust the marker as permission to install.
  function remember(pending, downloaded = false) {
    if (saved.version === pending && saved.downloaded === downloaded) return;
    saved = { version: pending, downloaded };
    try {
      if (pending) fs.writeFileSync(pendingFile, JSON.stringify(saved));
      else fs.rmSync(pendingFile, { force: true });
    } catch (error) {
      console.warn('Could not save the pending update.', error.message);
    }
  }

  function current() {
    verifiedVersion = '';
    remember('');
    set({ status: 'up-to-date', availableVersion: '', downloadedVersion: '', downloadPercent: 0,
      releaseName: '', releaseDate: '', error: '', message: 'You are on the latest available release.' });
  }

  async function findUpdate(manual) {
    const pending = state.availableVersion;
    set({ lastCheckedAt: new Date().toISOString(), ...(!pending && manual
      ? { status: 'checking', error: '', message: 'Checking GitHub releases…' } : {}) });
    let candidate = '';
    try {
      // Use GitHub's lightweight latest-tag response for polling. Only request
      // the feed and installer manifest when there is a new release.
      const response = await fetchRelease(releasesUrl + '/latest', {
        headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error('Release check failed (' + response.status + ').');
      const tag = (await response.json()).tag_name;
      if (!tag) throw new Error('Missing GitHub release tag.');
      candidate = newerVersion(tag, version);
      if (!candidate) return current();
      if (candidate === verifiedVersion && !manual) return;
      // checkForUpdates can replace the updater's internal download target.
      // Only allow a download after the new target matches GitHub's tag.
      verifiedVersion = '';
      const result = await updater.checkForUpdates();
      if (!result) throw new Error('Update service unavailable.');
      if (!result.isUpdateAvailable) return current();
      const info = result.updateInfo;
      if (info.version !== candidate) throw new Error('The published manifest does not match the release.');
      verifiedVersion = candidate;
      const restore = saved.version === candidate && saved.downloaded;
      remember(candidate, restore);
      set({ status: 'available', availableVersion: candidate, releaseName: info.releaseName || '',
        releaseDate: info.releaseDate || '', downloadPercent: 0, error: '',
        message: 'DeployerX ' + candidate + ' is available. Select Update Now to download it.' });
      if (restore) await transfer(true);
    } catch (error) {
      if (candidate && (error.code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' || /cannot find latest\.yml/i.test(error.message))) {
        verifiedVersion = '';
        remember(candidate);
        set({ status: 'manual-update', availableVersion: candidate, error: '',
          message: 'The release has no Windows update manifest. Open GitHub Releases to download the setup file.' });
      } else {
        const message = 'Could not check GitHub releases. Please try again.';
        if (pending && !manual) return;
        if (pending) set({ error: message });
        else set({ status: 'error', message, error: message });
      }
    }
  }

  function check(manual = false) {
    if (checking) return checking;
    if (downloading || state.status === 'downloaded') return;
    checking = findUpdate(manual).finally(() => { checking = null; });
    return checking;
  }

  updater.on('download-progress', progress => {
    if (state.status !== 'downloading') return;
    const percent = Math.min(100, Math.max(0, Math.floor(Number(progress.percent) || 0)));
    if (percent > state.downloadPercent) set({ downloadPercent: percent });
  });

  function transfer(restoring) {
    const pending = verifiedVersion;
    set({ status: 'downloading', downloadPercent: 0, restoring, error: '',
      message: restoring ? 'Checking the saved download…' : 'Downloading DeployerX ' + pending + '…' });
    downloading = Promise.resolve().then(() => updater.downloadUpdate()).then(() => {
      remember(pending, true);
      set({ status: 'downloaded', downloadedVersion: pending, downloadPercent: 100, error: '',
        message: 'DeployerX ' + pending + ' is ready. Restart to install it.' });
    }).catch(() => {
      verifiedVersion = '';
      remember(pending);
      set({ status: 'available', restoring: false, downloadPercent: 0,
        error: 'Download failed. Select Update Now to retry.' });
    }).finally(() => { downloading = null; });
    return downloading;
  }

  async function download() {
    if (state.status !== 'available') return;
    if (checking) await checking;
    if (!verifiedVersion && state.status === 'available') await check(true);
    if (verifiedVersion && !downloading && state.status === 'available') await transfer(false);
  }

  publish(state);
  return { check, download };
}

module.exports = { createAppUpdates };
