<p align="center">
  <img src="assets/deployerx-logo.png" alt="" width="80">
</p>

<h1 align="center">DeployerX</h1>

<p align="center">
  Manage Linux and Windows servers from one desktop app.<br>
  Open SSH terminals, transfer files, connect over RDP or VNC, and inspect live metrics.
</p>

<p align="center">
  <a href="https://github.com/me-devms/DeployerX/releases/latest"><img src="https://img.shields.io/github/v/release/me-devms/DeployerX?display_name=tag&amp;style=flat-square&amp;color=087969" alt="Latest release"></a>
  <a href="https://github.com/me-devms/DeployerX/releases"><img src="https://img.shields.io/github/downloads/me-devms/DeployerX/total?style=flat-square&amp;color=376ba1" alt="Total downloads"></a>
</p>

<p align="center">
  <a href="https://github.com/me-devms/DeployerX/releases/latest"><strong>Download DeployerX</strong></a>
  &nbsp;·&nbsp; <a href="#connect-to-your-first-host">Quick start</a>
  &nbsp;·&nbsp; <a href="#run-from-source">Run from source</a>
  &nbsp;·&nbsp; <a href="https://github.com/me-devms/DeployerX/issues">Report an issue</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hosts-dark.png">
  <img src="docs/images/hosts-light.png" alt="DeployerX Hosts view with favorites, groups and two connected servers in the tab bar" width="100%">
</picture>

*The screenshots use sample hosts. The interface may differ between the source build and the [latest published release](https://github.com/me-devms/DeployerX/releases/latest).*

## Download

Open [GitHub Releases](https://github.com/me-devms/DeployerX/releases/latest), expand **Assets**, and choose the package for your computer.

| Platform | Package |
| --- | --- |
| Windows x64 | **Setup** for installation and in-app updates, or **Portable** to run without installing |
| macOS | **DMG** or **ZIP** for Apple Silicon (`arm64`) or Intel (`x64`) |
| Linux x64 | **AppImage**, **DEB** for Debian or Ubuntu, or **RPM** for Fedora or RHEL |

Windows and macOS may display a warning for unsigned packages. Check that your download came from this repository’s release page.

## Connect to your first host

1. Choose **Continue locally** to try DeployerX without creating an account. Choose **Set up local workspaces** if you need separate users and permissions.
2. Open **Hosts**, select **+**, then **New host**. Give the host a name and choose its system and connection method.
3. Enter the address, port, and credentials. Save the host and select **Connect**.
4. For a shell or file transfer, choose **SSH Terminal**, **SFTP**, or **FTP** from the available options. You can transfer files without opening a terminal. If prompted, choose the account for this session.
5. Open another host with **+** or return to **Hosts** and choose **Resume** for a live session. Press `/` in the host library to search.

## Inside the workspace

| Area | What you can do |
| --- | --- |
| **Hosts** | Pin favorites, organize hosts into groups, and switch between tabs. A host can stay open while disconnected. |
| **SSH** | Open multiple terminals per host, split the view, run saved commands, and customize fonts and colors. |
| **Files** | Browse files beside a terminal, edit remote text, or open the SFTP workspace for transfers and transfer history. |
| **Remote desktop** | Connect through RDP or VNC, switch displays, and send keyboard shortcuts to the remote computer. |
| **Live metrics** | Check CPU, memory, disk, network, and uptime on supported hosts. |
| **Notifications** | Review invitations, failed connection attempts, MCP connections, transfers, backups, and pending app updates. |

![Two connected server tabs with an SSH terminal and the remote Files panel open](docs/images/terminal.png)

### Install updates when your work is finished

The Windows **Setup** build checks GitHub shortly after launch and every minute while running. When a newer release is available, choose **Update Now** beside Search or in Notifications. Both show download progress.

Once the download is verified, choose **Install Now** to restart DeployerX or **Later** to keep your sessions running. The update stays pinned even after **Clear all**. Quitting the app does not install a deferred update. Portable, macOS, and Linux users can download the next version from [Releases](https://github.com/me-devms/DeployerX/releases).

## Accounts and sharing

You can keep hosts on one computer, share selected hosts with teammates, or configure cloud workspaces. Switching workspaces closes the previous workspace’s connections in that window.

| Goal | Where to start |
| --- | --- |
| Work alone | Choose **Continue locally**. Firebase is optional. |
| Manage local users or share over a private network | Follow [Local accounts and LAN sharing](LOCAL_COLLABORATION.md). The first account owns the installation. |
| Invite users on other computers by email | Configure HTTPS and SMTP using [Cross-device sharing](WORKSPACE_SHARING.md). The hosting computer must stay online. |
| Use cloud workspaces | Review [Google sign-in and workspace access](GOOGLE_WORKSPACE_ACCESS.md) before configuring Firebase or granting access. |

**AI client integration.** Open **Settings → Integrations** to connect a supported client to the local Model Context Protocol (MCP) server. The server listens on `127.0.0.1` by default. Its token is scoped to one workspace. Switching workspaces does not move that token. Only connect trusted clients and review the hosts they can access.

With **Host connections** notifications enabled, DeployerX groups new MCP connections for commands, file transfers, and metrics into one alert per host. After a minute without a new connection, the next one marks the alert unread again. Successful manual connections appear in recent activity without triggering an alert.

## Run from source

Use Git, Node.js 22.13 or newer, and npm. From a terminal, run

```sh
git clone https://github.com/me-devms/DeployerX.git
cd DeployerX
npm ci
npm start
```

Use `npm run dev` to restart Electron when source files change. For cloud development, copy [firebase.config.example.json](firebase.config.example.json) to `firebase.config.json` and supply your own project settings. Keep credentials and local configuration out of Git.

### Test and build

Run the focused desktop checks from the repository root.

```sh
node --test src/app-updates.test.js src/renderer/confirm-dialog.test.js src/renderer/workspace-ui.test.js
```

The UI tests open hidden Electron windows with sample data. The Firestore rules test uses a local emulator and requires Java and `FIRESTORE_EMULATOR_JAR`.

For a local Windows package, configure `firebase.config.json` and run `npm run package:win:app`. The output goes into `dist/`.

The [multi-platform workflow](.github/workflows/build-all.yml) builds Windows, macOS, and Linux packages. Maintainers can run it manually with **Build all platforms** or use [build-all.bat](build-all.bat) with the GitHub CLI. The workflow requires the `FIREBASE_CONFIG_JSON_BASE64` repository secret.

- **Build only** — Run `build-all.bat 1.2.3` to build and download packages for the specified version.
- **Publish** — Add `--release` or push a stable version tag such as `v1.2.3`. The workflow checks the Windows installer, blockmap, and update manifest before publication. An ordinary branch push leaves the published desktop release unchanged.

### Website deployment

For custom release notes, add `docs/releases/vX.Y.Z.md` before publishing. Otherwise GitHub generates the notes. The website build reads the latest stable GitHub release, including its version, publication date, full notes, and download URLs. It uses the first three bullet points as highlights and embeds the release data in the page for visitors who cannot reach the GitHub API. No website files need a version bump.

After GitHub publishes the desktop packages, the build calls [Validate and deploy website](.github/workflows/deploy-website.yml). Publishing a stable release directly on GitHub also triggers deployment. Only the latest stable release goes to [deployer-x.everythingx.in](https://deployer-x.everythingx.in/). Website changes pushed to `master` run validation only.

The build checks that GitHub has uploaded Windows Setup, both Mac DMGs, and the Linux AppImage before replacing the live site. To refresh the site after editing notes or adding missing downloads, run **Validate and deploy website** from **Actions** on `master`. It uses the latest published version even if `package.json` has changed.

The workflow uses the repository secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. The token needs **Cloudflare Pages → Edit** on the EverythingX account.

## Contributing and attribution

For a bug report, include your operating system, app version, and steps to reproduce it in [GitHub Issues](https://github.com/me-devms/DeployerX/issues). Redact credentials, host addresses, and private terminal output. For UI contributions, see the [settings and shared prompt guide](SETTINGS_UI_GUIDE.md).

See [third-party notices](THIRD_PARTY_NOTICES.md) and [bundled licenses](third_party_licenses/) for dependency attribution. This repository does not include a top-level project license.

<p align="center">Maintained by <a href="https://everythingx.in/">EverythingX</a></p>
