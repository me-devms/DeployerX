# Users and permissions in local workspaces

## Set up collaboration

To invite someone on another computer with automatic email delivery, see [Cross-device sharing](WORKSPACE_SHARING.md). The following manual invitation steps apply when cross-device sharing is off.

1. On a new installation choose **Set up local workspaces**. In an existing solo installation, open **Settings → Users & permissions → Set up local users**.
2. Create the first owner and choose a workspace name. Keep the password somewhere safe. This installation has no email recovery service. Setup closes old connections and moves the existing host records into that workspace.
3. Under **Users & permissions**, choose **Add user**. An invitation produces a code that a manager can copy or put into an email draft. Share it privately with the intended person. A new user can enter it at registration. An existing user signs in and enters the code under **Invitations**. Alternatively, create a user with a temporary password. That user must change it before accessing a workspace.
4. Set the role, capabilities, modules and host scope. New members start with view permission and no assigned hosts. **All hosts** includes future additions. You can also change assignments under **Workspace access** on the first step of the host editor.
5. Open **New sign-in window** from the account menu or Users & permissions. Sign in as the second person and select a workspace. Both users can open the same host. The avatar stack shows assigned people or active SSH users. Select it to see names, activity and your permissions.
6. To remove access, edit the person's permissions, suspend their membership, or remove them. Removing someone from a workspace leaves their independent account and other workspaces intact.

One installation uses a shared Electron main process. Each sign-in window has a separate principal and selected workspace. A person can own one workspace and be a restricted member in another. Local accounts and cloud accounts are separate. Switching to cloud sign-in does not upload local workspaces.

## Join from another computer on the LAN

Use the same LAN-capable DeployerX build on both computers. The computer with the workspace database serves as the host. It must stay awake, signed in and reachable on the private network. No Firebase, Supabase, SMTP account or internet relay is required. The local network connection is independent of the optional email-based sharing service.

### On the owner's computer

1. In the primary window, sign in as the local device owner and open a workspace you own. Go to **Settings → Users & permissions**.
2. Choose **Add user**. Invite Mohit's email, select only his assigned hosts and check the actions he needs. For interactive work enable **Interactive SSH**. For a narrower grant, use **Run saved commands** and approve those commands in the host editor. Keep the invitation code private. An existing member can use their account on this host.
3. Select **Share on LAN**, choose the Wi-Fi or Ethernet adapter on the same subnet as the laptop, and click **Start sharing**. The default TCP port is `48372`. If it is in use, select another free port. Only the selected private IPv4 address accepts connections.
4. Use **Copy LAN link**. Send the complete `dxlan://` link privately and give a new member their one-time code. The link includes a secret and the host key fingerprint. Treat it as sensitive. Anyone with the link on the same subnet can reach the workspace sign-in screen and see its name. Signing in still requires an active account or a valid invitation.

### On Mohit's laptop

1. Choose **Join on LAN** on the welcome screen, at local sign-in, or under **Settings → Users & permissions**. This opens an isolated window and leaves the laptop's own workspaces untouched.
2. Paste the full link and select **Connect**. Check the workspace name and host address. Only use links received from a trusted owner. The host authenticates your account. Use a unique password for it.
3. For a new invitation, choose **Create account or use an invitation code**, then enter the invited email, name, code and new password. An existing account on that host can sign in and enter a new invitation code on the same form. With an administrator-created account, sign in with the temporary password and replace it when prompted.
4. Open an assigned server. Both computers see the active users and typing or command status for the host. Each shell has its own private input and output. Access changes apply during the session.

If automatic email sharing is already enabled for this workspace, its email codes belong to that service. To add a local account for LAN access in that case, use **Add user → Create user** and share the temporary password privately.

### Scope, stopping and troubleshooting

- The sharing indicator opens the signed-in device list. **Stop sharing**, switching workspaces, signing out or quitting the host closes the LAN connections and invalidates that link. Starting again generates a new key and link. Closing a window to the system tray may leave the app running. Stop sharing explicitly when finished.
- During a network interruption, old shells are closed once the disconnect is detected. **Reconnect to previous host** is available in the same window. Sign in again to open a new shell. The last link is kept in memory only and cleared on sign-out.
- If connecting times out, verify both computers are on the same private IPv4 subnet, the selected IP still belongs to the host and the trusted network permits devices to reach one another. Guest Wi-Fi isolation and a blocked inbound TCP port can prevent this. Use a private-network firewall rule for the selected port if needed. Avoid public exposure or router port forwarding. The app does not change firewall settings.
- A LAN session is limited to the selected workspace and its current grants. The device owner signs in locally. Server provisioning, credential and endpoint changes, VNC/RDP, device files, native file transfers, backups and MCP stay on the host. Remote file browsing, terminal file editing, server metrics and approved commands use their own permission checks. Host metadata edits and assignments remain subject to the user's grants.
- The host verifies every operation through the main process. The guest uses an encrypted [ssh2 subsystem with host key verification](https://github.com/mscdex/ssh2#client-methods). The LAN listener does not provide an operating-system shell. The workspace host makes the downstream SSH connections with stored credentials. The application never needs to copy the host database to the guest.

## Audit findings and changes

| Area | Original behavior | Local collaboration behavior |
| --- | --- | --- |
| Identity | The offline path had no authenticated person. Cloud state was shared by the desktop. | The main process maps an authenticated account to each application window. No renderer-supplied role or user ID establishes identity. Sign-out, reload and window destruction release its connections. |
| Membership | Management screens required a cloud sign-in. Offline users could reach the same project list. | SQLite stores accounts, memberships, invitations and workspace-specific preferences. A sign-in lists active memberships and invitations separately. Registration alone grants no access to another workspace. |
| Assignment | The host editor and user scope editor could not jointly manage local access. | Both editors use membership host IDs. A host write and its assignment changes commit together. Removing a wildcard assignment retains other current host IDs and makes future assignments explicit. |
| Credentials | A connection could be initiated with renderer-supplied connection data. Editing a name and managing a login were not distinct local rights. | The main process resolves the scoped host and saved login ID. Non-managers receive redacted records. Metadata-only changes preserve the stored endpoint, credentials, variables and approved commands. |
| Actions | Controls in individual screens could not enforce access across alternate paths. | The IPC dispatcher validates the originating window and frame. It checks permissions for starts and subsequent input, file, monitor and desktop operations. Unclassified IPC actions are denied in protected mode. |
| Collaboration | Session events targeted a single window and there was no shared presence model. | A registry owns each session and routes private data to its originating window. Assigned viewers receive only a host ID, user ID, display name, connection count and activity state. Membership and assignment changes recheck active connections. |
| Device access | Local files, exports and integrations were device-wide operations. | Guests transfer files through an account and workspace specific directory. Native file pickers, file launchers, backups and the MCP controls have separate device restrictions. |

## Authority and high-impact grants

| Role | Effective scope |
| --- | --- |
| Owner | All hosts, workspace settings, user grants and workspace deletion. The owner cannot be suspended, demoted or removed through member editing. |
| Admin | Only granted actions, modules and hosts. An admin can manage members within their own grants. Managing another existing admin requires the owner. Creating or promoting an admin requires the promotion grant. |
| Member | Assigned resources and explicitly granted actions. A member can be allowed to view users. Membership administration requires an admin or owner. |

The device owner is the first local account. In the main window this account can access native device functions. Export, restore and MCP additionally require ownership of the selected workspace. Desktop viewing requires the desktop grant and the main window. The desktop client receives the saved desktop password. Guest file transfer is confined to the workspace transfer folder. Backups contain host data and credentials in readable JSON and must be kept private. They do not recreate accounts or grants.

- **View**, **create**, **edit details**, **manage credentials**, **delete**, **live metrics**, **interactive SSH**, **desktop**, **saved command execution**, and **read**, **write** and **delete files** have distinct checks. A user with scoped create permission receives access to their own new host.
- **Interactive SSH** gives the authority of the saved remote login. Someone who can run an unrestricted shell can change files or delete data with that login. Disabling a DeployerX file button cannot enforce a restriction inside a shell. Use separate least-privilege remote accounts and OS-side controls for such restrictions. Credentials, desktop access and file writes are also high-impact grants.
- For limited operations, grant **Run saved commands** without shell, desktop, credential management or writable file access. A manager defines approved commands under **Saved commands** on the host. The host menu runs a selected exact command using the default SSH login. A nonempty blocked command list also removes the unrestricted grants. Only approve commands that are safe for the selected login. Commands can themselves change data.
- SSH windows use independent shells. Typing status is derived from incoming input events and expires after inactivity. Enter marks an estimated running state. The supported shell prompt marker clears it, with a timeout fallback for shells that omit the marker. Separate saved-command sessions show activity for the lifetime of execution. No keystrokes, command output or terminal screens are shared with peers by the presence service. Closing a connection cannot undo an operation already performed remotely.

## Storage, recovery and trust

The main process stores the database in `workspaces.sqlite` under Electron's DeployerX user data directory. Passwords use salted scrypt. The OS credential store protects host payloads and invitation codes through Electron safeStorage. Account names, emails, membership metadata and preferences are local database records. Preserve the application profile and the OS credential store when moving or restoring the installation.

The opt-in migration commits the SQLite transaction before replacing the old `projects.json` host array. A migration receipt lets startup finish an interrupted cleanup only if the original file is unchanged. Other legacy fields are preserved. If the original file changed or could not be replaced, it may still contain plaintext host data. Keep it private and reconcile it before discarding any copy. Existing exports are unchanged.

This is application-level access control. Anyone controlling the host OS account, files, process or an unlocked signed-in window is inside the trust boundary. Use OS screen locking and sign out of unattended windows. In LAN mode the sharing computer is the authenticated backend. No email provider, Firebase or Supabase connection is needed for local collaboration.

The implementation follows [Electron's IPC sender guidance](https://www.electronjs.org/docs/latest/tutorial/security), the [safeStorage platform notes](https://www.electronjs.org/docs/latest/api/safe-storage) and [OWASP guidance on scrypt](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

## Provider boundary

- `src/workspace-permissions.js` and `src/local-access.js` define the capability catalog, role and scope rules, grant bounds and project projection.
- `src/local-workspaces.js` and `src/local-collaboration.js` implement the SQLite repository, per-window authentication, enrollment and transactional membership operations.
- `src/local-ipc.js` and `src/main.js` bind callers to principals, enforce actions and resolve trusted connection parameters. `src/workspace-sessions.js` keeps transient connection ownership and presence.
- `src/renderer/collaboration-ui.js` consumes snapshots and presence events. The renderer is a client of these checks.
- `src/workspace-mail.js` handles SMTP delivery and mailbox verification. `src/workspace-sharing.js` authenticates linked devices and reuses the permission and session registry on the host. `src/shared-workspace-client.js` combines the authenticated user's live workspace lists without copying databases. See [Cross-device sharing](WORKSPACE_SHARING.md) for configuration and tests.
- `src/lan-transport.js` handles network binding, the pinned connection, bounded messages and keepalives. `src/lan-workspace.js` binds a principal to each connection and limits the operations it can forward. `src/renderer/lan-ui.js` handles the host controls and isolated join window.

A future provider can supply the same account, membership, host and invitation operations and send invalidation events to the session registry. For multi-device use, enforce the contracts on a trusted service with transactional writes and authenticated, expiring presence subscriptions. Revalidate existing operations when access changes. The local SQLite schema and presence are not synchronized with the current cloud adapter.

## Verification

Run `node --test src/lan-workspace.test.js src/local-collaboration-electron.test.js` to exercise LAN sharing. Two Electron processes use separate disposable application profiles and a loopback-only adapter. They test invitation redemption, host visibility, simultaneous SSH shells, typing, running commands, revocation, reassignment and stopping the share. The transport tests also cover changed keys and tokens, membership limits, forbidden IPC, temporary passwords and connection loss. These tests do not verify a physical Wi-Fi network or its firewall.

Run `node --test src/local-collaboration.test.js src/local-collaboration-electron.test.js` with the repository dependencies installed. The Node suite covers grants, invitations, authentication, persistence, assignment rollback, direct IPC attempts, connection isolation and revocation. The Electron test uses a disposable profile, actual preload and renderer, two hidden windows and a loopback SSH server. It also verifies the original host migration, private workspace switching and live suspension. It does not contact production hosts or send email.
