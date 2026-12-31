'use strict';

// Token decoding here only controls the client flow. Firestore authenticates the
// bearer token and re-checks the provider, email, grant and access in its rules.
function tokenClaims(idToken) {
  try {
    const parts = String(idToken || '').split('.');
    if (parts.length === 3) return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) || {};
  } catch {}
  return {};
}

function signInProvider(idToken) {
  return tokenClaims(idToken).firebase?.sign_in_provider || '';
}

function isGmail(email) {
  return /^[^\s@/]+@(gmail|googlemail)\.com$/i.test(String(email || '').trim());
}

function verifiedGoogleEmail(auth) {
  const claims = tokenClaims(auth?.idToken);
  const email = String(auth?.email || '').trim().toLowerCase();
  if (!isGmail(email) || !auth?.uid || !auth.emailVerified || claims.sub !== auth.uid
    || claims.firebase?.sign_in_provider !== 'google.com' || claims.email_verified !== true
    || String(claims.email || '').toLowerCase() !== email) return '';
  return email;
}

function documentId(value) {
  if (typeof value !== 'string' || !value || /[/\x00-\x1f]/.test(value) || ['.', '..'].includes(value)
    || Buffer.byteLength(value) > 1500) throw new Error('Invalid workspace document ID.');
  return value;
}

function googleGrantId(teamId, email) {
  return documentId('google_' + documentId(teamId) + '_' + documentId(email));
}

// The inbox provides discovery only. A single commit creates the membership,
// consumes the exact grant version and adds the workspace to the user's profile.
function cloudInvitations({ getDoc, commit, accessForStorage, inboxDocument, now }) {
  const invitePath = (teamId, id) => ['teams', documentId(teamId), 'invites', documentId(id)];
  const inboxPath = ({ emailLower, id }) => ['inviteInboxes', documentId(emailLower), 'items', documentId(id)];
  const pendingError = () => new Error('Access is already pending for this address. Revoke it before changing the assignment.');

  async function save(auth, invite) {
    const path = invitePath(invite.teamId, invite.id);
    const existing = invite.accessMethod === 'google' ? await getDoc(path) : null;
    if (existing) {
      if (existing.status !== 'accepted') throw pendingError();
      if (await getDoc(['teams', invite.teamId, 'members', documentId(existing.acceptedBy)])) {
        throw new Error('This account is already a member. Edit their existing access instead.');
      }
    }
    try {
      await commit(auth, [
        { path, data: invite, condition: existing ? { updateTime: existing.__updateTime } : { exists: false } },
        { path: inboxPath(invite), data: inboxDocument(invite) }
      ]);
    } catch (error) {
      if (error.status === 409 || error.status === 412) throw pendingError();
      throw error;
    }
  }

  async function claim(auth, teamId, id, automatic = false) {
    const path = invitePath(teamId, id);
    const memberPath = ['teams', teamId, 'members', documentId(auth.uid)];
    const email = String(auth.email || '').trim().toLowerCase();
    const unavailable = () => {
      if (automatic) return null;
      throw new Error('This invitation is no longer available.');
    };
    let invite;
    try {
      invite = await getDoc(path);
    } catch (error) {
      if (automatic && [403, 404].includes(error.status)) return null;
      throw error;
    }
    if (!invite || invite.teamId !== teamId || invite.id !== id || invite.emailLower !== email
      || !auth.emailVerified || !['member', 'admin'].includes(invite.role)) return unavailable();
    const google = invite.accessMethod === 'google';
    if (automatic && !google) return null;
    if (google && (!email || verifiedGoogleEmail(auth) !== email || id !== googleGrantId(teamId, email))) {
      throw new Error('Sign in with the assigned Google account to access this workspace.');
    }
    if (google && !['permissions', 'blockedCommands', 'serverIds', 'visibleModules'].every(key => Array.isArray(invite[key]))) {
      throw new Error('The assigned Google access is incomplete.');
    }
    const teamRef = { teamId, name: invite.teamName || 'Workspace', role: invite.role };
    const alreadyJoined = member => member?.uid === auth.uid && !member.suspended && member.acceptedInviteId === id;
    const existing = await getDoc(memberPath);
    if (existing) return automatic && alreadyJoined(existing) ? teamRef : unavailable();
    if (invite.status !== 'pending' || !invite.__updateTime) return unavailable();
    const access = accessForStorage(invite.role, invite.permissions, invite.blockedCommands, invite.visibleModules, invite.serverIds);
    const timestamp = now();
    const member = {
      uid: auth.uid, email: auth.email, emailLower: email, displayName: auth.displayName || '',
      ...(google ? { accessMethod: 'google' } : {}),
      ...access, acceptedInviteId: id, createdAt: timestamp, updatedAt: timestamp
    };
    try {
      await commit(auth, [
        { path: memberPath, data: member, condition: { exists: false } },
        { path, data: { status: 'accepted', acceptedBy: auth.uid, acceptedAt: timestamp, updatedAt: timestamp },
          merge: true, condition: { updateTime: invite.__updateTime } },
        { path: inboxPath(invite), remove: true },
        { path: ['users', auth.uid], appendTeam: teamRef }
      ]);
    } catch (error) {
      if (automatic && [400, 403, 404, 409, 412].includes(error.status)) {
        // Another laptop may have claimed the same version, or an owner revoked it.
        const current = await getDoc(memberPath);
        if (alreadyJoined(current)) return teamRef;
        if (current) return null;
        const latest = await getDoc(path).catch(e => {
          if ([403, 404].includes(e.status)) return null;
          throw e;
        });
        if (latest?.status !== 'pending') return null;
      }
      throw error;
    }
    return teamRef;
  }

  async function resolve(auth, pending) {
    const email = verifiedGoogleEmail(auth);
    const refs = [];
    const invites = [];
    let cloudError = '';
    for (const candidate of pending) {
      if (candidate.accessMethod !== 'google' || !email) {
        invites.push(candidate);
        continue;
      }
      try {
        if (candidate.emailLower !== email || candidate.id !== googleGrantId(candidate.teamId, email)) continue;
        const ref = await claim(auth, candidate.teamId, candidate.id, true);
        if (ref) refs.push(ref);
      } catch {
        cloudError = 'Could not sync Google workspace access. Check your connection and Firestore rules. DeployerX will retry.';
      }
    }
    return { refs, invites, cloudError };
  }

  return { save, claim, resolve };
}

function firestoreWrites(baseUrl, operations, toDocument, toValue) {
  const root = decodeURIComponent(new URL(baseUrl).pathname.replace(/^\/v1\//, ''));
  return operations.map(({ path, data, condition, merge, remove, appendTeam }) => {
    const name = [root, ...path.map(documentId)].join('/');
    if (remove) return { delete: name, ...(condition ? { currentDocument: condition } : {}) };
    if (appendTeam) {
      return { transform: { document: name, fieldTransforms: [
        { fieldPath: 'teams', appendMissingElements: { values: [toValue(appendTeam)] } },
        { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }
      ] } };
    }
    return {
      update: { name, ...toDocument(data) },
      ...(merge ? { updateMask: { fieldPaths: Object.keys(data) } } : {}),
      ...(condition ? { currentDocument: condition } : {})
    };
  });
}

module.exports = { signInProvider, isGmail, verifiedGoogleEmail, googleGrantId, cloudInvitations, firestoreWrites };
