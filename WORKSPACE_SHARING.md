# Share a DeployerX workspace by email

The computer that owns Company A serves its workspace while DeployerX is running in local mode. Mohit can keep Freelance on his own computer and connect to Company A with his Gmail address. Each computer needs a build with **Join shared workspace**. Firebase, Supabase and Google sign-in are optional.

## Set up the hosting computer once

1. Pick a stable HTTPS address that your teammates can reach. Point it to a trusted reverse proxy on the hosting computer. It must support WebSocket upgrades, and both computers must trust the certificate. A private address reachable over your company VPN also works.
2. Forward only `/deployerx/workspaces/v1` to `127.0.0.1:47831` on the hosting computer. Leave the database, SSH credentials, MCP port and other desktop services private. The app listens on loopback. Use the same port in the app and proxy. For example, the following Caddyfile forwards the exact WebSocket path. [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy), [request matchers](https://caddyserver.com/docs/caddyfile/matchers).

   ```caddyfile
   work.example.com {
       reverse_proxy /deployerx/workspaces/v1 127.0.0.1:47831
   }
   ```

3. Sign in as the device owner in the primary window. Open a workspace you own and choose **Settings → Workspace → Cross-device sharing**.
4. Enter your HTTPS address, such as `https://work.example.com`, without the path. Enter the SMTP server, port, sender address and the credentials supplied by your mail provider. Port 465 uses implicit TLS. Other ports such as 587 require STARTTLS. Use a dedicated sender and any app password required by the provider. [Nodemailer SMTP options](https://nodemailer.com/smtp).
5. Choose **Enable sharing**. The app checks the SMTP connection and saves the settings using Electron safeStorage. The SMTP check does not send a message or verify that your teammates can reach the HTTPS address. Test with a recipient you control before inviting teammates.
6. Enable each additional workspace separately in its own settings. All local workspace owners on this installation can use the configured sender when they enable sharing. Choose a trusted host and restrict who can use its desktop. To replace the saved mail or address configuration, stop sharing all workspaces first.

For deployment through environment variables, set `DEPLOYERX_SHARE_URL`, `DEPLOYERX_SHARE_PORT` (default 47831), `DEPLOYERX_SMTP_HOST`, `DEPLOYERX_SMTP_PORT` (default 587), `DEPLOYERX_SMTP_FROM`, `DEPLOYERX_SMTP_USER` and `DEPLOYERX_SMTP_PASS` before launching DeployerX. An environment-supplied URL selects the environment configuration at startup. Keep secrets out of version control. The workspace owner still needs to enable sharing.

## Invite Mohit to Company A

1. Choose **Company A → Settings → Users & permissions → Add user → Invite by email**.
2. Enter Mohit's Gmail address. Choose his role, permitted actions and specific hosts. Give **Interactive SSH** only if he needs an unrestricted shell on those hosts.
3. Send the invitation. The app queues an email automatically. **Workspace → Invitations → Sent** shows progress, delivery failures and controls for resending or revoking. A sent status means the SMTP relay accepted the email. Check the spam folder and sender configuration if delivery is delayed. Use **Send email** to send a pending local invitation created before sharing was enabled. This retires its original local code.

## On Mohit's computer

1. Sign in with the same email address. If this is a new installation, choose **Set up local workspaces**, create a local password and name the personal workspace. An existing Freelance account can keep its current password. Gmail is used to receive the code. DeployerX never asks the recipient for a Gmail password.
2. Select **Join shared workspace** on the chooser or in **Settings → Workspace**. Verify the address with the owner, then paste the address and code from the email. Choose **Link computer**. The code expires in 24 hours and can be used once.
3. Choose **Accept** for Company A. The chooser and workspace menu now show both Freelance and Company A. New invitations at the same linked address appear automatically. Repeat the linking step for a different hosting address.
4. On another device or after the 90-day device credential expires, use **Email a new code** with the same address. Recovery codes last 10 minutes. Only pending recipients and active verified members can receive a code. Existing members can reconnect without accepting again.

## Operations and limits

- The host is the source of workspace data. Keep it awake, reachable and in local mode. Sharing continues when the host user signs out and resumes after an app restart. **Stop sharing** disconnects guests and keeps memberships. Pending emails must be resent after sharing is enabled again.
- If a host goes offline, its workspaces disappear from the available list. Use **Join shared workspace → Retry** once the host is available. Local workspaces remain available throughout. Switching closes the previous workspace's sessions.
- **Forget** removes a link after switching away from that host. When online, it also revokes that device credential at the host. A workspace administrator can remove or suspend a member to end their access across devices immediately.
- The host checks memberships, assignments and actions. SSH, allowed saved commands, monitoring, remote file operations and presence run through the host. Endpoint provisioning, credential editing, local file transfers, RDP/VNC, backups and device integrations require an on-device session. Treat the hosting computer and TLS proxy as trusted systems.
- For an **existing local or LAN member**, the owner can choose **Users & permissions → Edit access → Enable email access** after sharing the workspace. Confirm the exact mailbox before sending the code. The member keeps their existing permissions and preferences. This grants access only to the selected workspace. **Disable email access** disconnects their linked computers and preserves their local login.
- Private installations with sharing disabled can still use local invitation codes and email drafts as described in [Local collaboration](LOCAL_COLLABORATION.md).

## Local verification

Run `node --test src/shared-workspaces.test.js src/local-collaboration-electron.test.js`. The tests use separate SQLite stores, isolated Electron profiles, loopback SSH, a local SMTP inbox and an ephemeral TLS proxy. The TLS test uses the OpenSSL CLI and a Node runtime with process-local CA support. No message is sent to an external mail provider.
