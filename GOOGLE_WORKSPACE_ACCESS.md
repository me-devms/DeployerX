# Automatic Gmail access

Use a **cloud workspace** to give someone access on another laptop by Gmail address. Both devices need the updated DeployerX app, an internet connection and the same Firebase project. This flow uses Google sign-in and Firestore. It sends no invitation email and needs no SMTP setup, pairing link, code or acceptance button.

Local accounts, LAN sharing and self-hosted email invitations remain separate. Switching to cloud sign-in leaves local accounts and workspaces on the original device. Create or select the cloud workspace and verify its hosts before assigning them. No local credentials or hosts are uploaded by this change.

## One-time setup for the project administrator

1. Enable Google in Firebase Authentication and use the project's default Cloud Firestore database. Use a Google OAuth desktop client for DeployerX. [Firebase Google sign-in setup](https://firebase.google.com/docs/auth/web/google-signin)
2. Review [firestore.rules](firestore.rules) against the project's current rules, especially if other apps use the same database. Publish the reviewed rules in **Firebase Console → Firestore Database → Rules** before issuing grants. The matching rules enforce provider checks and one-time use. Earlier desktop versions used separate writes to accept invitations, so update both users' apps.
3. Alternatively, from this directory with an authenticated Firebase CLI, use the following command with your project ID. The included [firebase.json](firebase.json) selects this repository's rules file. The command replaces the project's active Firestore rules. [Firebase rules deployment guide](https://firebase.google.com/docs/rules/manage-deploy)

   ```powershell
   firebase deploy --only firestore:rules --project YOUR_PROJECT_ID
   ```

4. Configure each installation with the same project and Google desktop client. See [firebase.config.example.json](firebase.config.example.json). Use the Firebase web app values for `apiKey`, `authDomain` and `projectId`, and the desktop OAuth client's `googleClientId` and loopback redirect. Follow the desktop client's requirements for token exchange. Keep administrative credentials, service-account keys and web application secrets out of the desktop configuration.
5. On a fresh installation select **Sign in**. A local device owner can open the profile menu and select **Cloud sign-in**. On an unconfigured installation select **Choose Firebase configuration** on the sign-in screen and select the trusted client JSON. The portable build supplied with this change excludes private configuration.

## Assign access

1. As the workspace owner or an administrator with invitation permission, open **Settings → Users & permissions → Add user → Invite by email**.
2. Enter the exact primary Gmail address shown by Google. Matching ignores letter case. Dots, aliases, plus tags and domains are preserved.
3. Select **Member** or **Admin**, the intended permissions, visible modules, blocked commands and hosts. Google assignments begin with no hosts selected. To see a server, a member needs access to that host, the Hosts module and permission to view host details.
4. Review the host list and choose **Grant Google access**. Before the user signs in, **Invitations → Sent** shows **Waiting for Google sign-in**. Revoke the pending assignment there if necessary.
5. On the other computer, Mohit selects **Continue with Google** using the assigned account. A newly granted workspace opens on sign-in. Existing workspaces stay available in the workspace menu. An already signed-in user receives new access on the next background check, normally within a minute when the app is active. An open workspace stays selected.
6. After sign-in, manage the member under **Users & permissions**. Change their access, suspend them, or remove them. Signing in again cannot replay a consumed grant. To grant access again after removal, create a new assignment.

Other email domains and existing manual invitations retain their acceptance flow. To convert a pending invitation from an earlier version, revoke it and add the Gmail address again. A local or password login with the same address cannot use a Google grant.

## Trust and validation

The desktop app uses the Firebase session to find potential assignments. Firestore checks the authenticated identity, verified email, Google provider, live invitation and assigned scope. A single atomic commit creates the membership, marks the grant used, clears the inbox item and appends a workspace reference to the user's profile. Neither the inbox nor the profile authorizes access. [Firebase identity claims](https://firebase.google.com/docs/rules/rules-and-auth) and [atomic write validation](https://firebase.google.com/docs/firestore/security/rules-conditions)

Assign hosts only to trusted collaborators. The existing cloud design delivers encrypted host documents and workspace key material to authorized desktop clients. UI credential masking and command restrictions cannot isolate a reusable SSH secret from someone who controls their own client. Give shared hosts separate, least-privileged server accounts. Removing access blocks later Firestore reads. Rotate server credentials and end existing SSH sessions separately when required.

For a disposable test, set `FIRESTORE_EMULATOR_JAR` to the emulator JAR and `JAVA_HOME` to a compatible Java runtime. The emulator tests use a demo project on loopback and simulated provider claims. The Electron fixture uses a simulated sign-in response.

```powershell
node --test src/google-workspace-access.test.js src/workspace-firestore-emulator.test.js
.\node_modules\.bin\electron.cmd src/renderer/google-access.electron.test.js
```
