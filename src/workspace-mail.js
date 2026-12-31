const { createHash, randomBytes } = require('node:crypto');
const { emailAddress } = require('./local-workspaces');
const { requireAccess } = require('./local-access');

const digest = value => createHash('sha256').update(value).digest('hex');
const day = 86400000;
function mailbox(value) {
  const email = emailAddress(value);
  requireAccess(/^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9.-]+$/.test(email), 'Enter a single email address.');
  return email;
}

function sharingOrigin(value) {
  let url;
  try { url = new URL(String(value).trim()); } catch {}
  requireAccess(url && !url.username && !url.password && url.pathname === '/' && !url.hash && !url.search &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1')),
  'Enter just the HTTPS address from the invitation.');
  return url.origin;
}

function hostConfig(env = process.env) {
  return {
    origin: env.DEPLOYERX_SHARE_URL, port: env.DEPLOYERX_SHARE_PORT || 47831,
    host: env.DEPLOYERX_SMTP_HOST, smtpPort: env.DEPLOYERX_SMTP_PORT || 587,
    user: env.DEPLOYERX_SMTP_USER, password: env.DEPLOYERX_SMTP_PASS, from: env.DEPLOYERX_SMTP_FROM
  };
}

function smtpSender(config) {
  const from = mailbox(config.from);
  const port = Number(config.smtpPort);
  requireAccess(config.host && Number.isInteger(port) && port > 0 && port < 65536 &&
    Boolean(config.user) === Boolean(config.password), 'Check your SMTP configuration.');
  const transport = require('nodemailer').createTransport({
    host: config.host, port, secure: port === 465, requireTLS: true,
    auth: config.user ? { user: config.user, pass: config.password } : undefined,
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
    disableFileAccess: true, disableUrlAccess: true
  });
  const send = message => transport.sendMail({ ...message, from: { address: from, name: 'DeployerX' } });
  send.verify = () => transport.verify();
  return send;
}

// The grant and outbox entry commit together. Only proof delivered to the
// mailbox may link a computer. No inviter can retrieve a device login code.
class WorkspaceMail {
  constructor(service) {
    this.service = service;
    this.db = service.db;
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS published_teams (teamId TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE);' +
      'CREATE TABLE IF NOT EXISTS email_access (teamId TEXT, uid TEXT, PRIMARY KEY(teamId,uid), FOREIGN KEY(teamId,uid) REFERENCES members(teamId,uid) ON DELETE CASCADE);' +
      'CREATE TABLE IF NOT EXISTS invitation_mail (id TEXT PRIMARY KEY REFERENCES invites(id) ON DELETE CASCADE, status TEXT, updated INTEGER);' +
      'CREATE TABLE IF NOT EXISTS mailbox_codes (hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER, inviteId TEXT REFERENCES invites(id) ON DELETE CASCADE);' +
      "UPDATE invitation_mail SET status='queued' WHERE status='sending';"
    );
    this.recent = new Map();
  }

  published(teamId) {
    return Boolean(this.db.prepare('SELECT 1 FROM published_teams WHERE teamId=?').get(teamId));
  }

  pending(uid, teamId, id) {
    return this.db.prepare('SELECT 1 FROM invites i JOIN invitation_mail USING(id) JOIN published_teams USING(teamId) ' +
      "JOIN shared_accounts g ON i.email=g.email WHERE g.uid=? AND i.teamId=? AND i.id=? AND status!='unsent'").get(uid, teamId, id);
  }

  incoming(uid) {
    // recipientUid names a password account on this installation. A linked
    // computer proves the mailbox independently and has a distinct principal.
    return this.db.prepare('SELECT i.id,i.teamId,w.name AS teamName,w.avatar,i.email,i.access,i.createdAt ' +
      'FROM invites i JOIN invitation_mail USING(id) JOIN published_teams USING(teamId) ' +
      'JOIN workspaces w ON w.id=i.teamId JOIN shared_accounts g ON i.email=g.email ' +
      "WHERE g.uid=? AND status!='unsent'").all(uid)
      .map(({ access, ...invite }) => ({ ...invite, role: JSON.parse(access).role, status: 'pending', requiresCode: false }));
  }

  emailed(id) {
    return Boolean(this.db.prepare('SELECT 1 FROM invitation_mail WHERE id=?').get(id));
  }

  decorate(snapshot) {
    const team = snapshot.activeTeam;
    team.published = this.published(team.id);
    if (team.role === 'owner') {
      team.sharingAddress = this.origin || '';
      team.sharingError = this.error || '';
      team.sharingConfigured = Boolean(this.config?.origin);
      team.sharingAvailable = Boolean(this.sendMail);
      team.canConfigureSharing = !this.server && !this.db.prepare('SELECT 1 FROM published_teams').get();
      if (team.published) {
        for (const member of snapshot.members) {
          if (member.role === 'owner' || member.mustChangePassword ||
              this.db.prepare('SELECT 1 FROM shared_accounts WHERE uid=?').get(member.uid)) continue;
          member.emailAccess = Boolean(this.db.prepare('SELECT 1 FROM email_access WHERE teamId=? AND uid=?').get(team.id, member.uid));
        }
      }
    }
    for (const invite of snapshot.teamInvites) {
      const row = this.db.prepare('SELECT status FROM invitation_mail WHERE id=?').get(invite.id);
      if (team.published || row) {
        invite.delivery = row?.status || 'unsent';
        invite.canShare = false;
        delete invite.code;
      }
    }
  }

  enqueue(teamId, id, email) {
    if (!this.published(teamId)) return;
    mailbox(email);
    requireAccess(this.sendMail, 'Sharing is offline. Check the sharing address and mail settings.');
    this.db.prepare("INSERT OR REPLACE INTO invitation_mail VALUES(?, 'queued', ?)").run(id, Date.now());
    queueMicrotask(() => this.flush());
  }

  resend(client, { teamId, inviteId }) {
    const snapshot = this.service.snapshot(client);
    const invite = snapshot.teamInvites.find(item => item.id === inviteId && item.teamId === teamId);
    requireAccess(invite && this.published(teamId));
    const previous = this.db.prepare('SELECT * FROM invitation_mail WHERE id=?').get(inviteId);
    requireAccess(!previous || ['failed', 'unsent'].includes(previous.status) || previous.status === 'sent' &&
      Date.now() - previous.updated >= 60000, 'Wait one minute before sending another invitation.');
    this.service.store.transaction(() => {
      this.db.prepare('DELETE FROM mailbox_codes WHERE inviteId=?').run(inviteId);
      this.enqueue(teamId, inviteId, invite.email);
    });
    this.service.notify(client);
    return this.service.snapshot(client);
  }

  async deliver(email, invite, existingTeam) {
    const code = randomBytes(15).toString('base64url');
    const hash = digest(code);
    this.db.prepare('DELETE FROM mailbox_codes WHERE expires<=?').run(Date.now());
    this.db.prepare('INSERT INTO mailbox_codes VALUES(?,?,?,?)')
      .run(hash, email, Date.now() + (invite ? day : 600000), invite?.id || null);
    try {
      const title = invite ? 'Invitation to ' + invite.name : 'Verify your computer';
      const text = [
        existingTeam ? 'You can now open ' + existingTeam + ' from another computer.'
          : invite ? 'You have been invited to ' + invite.name + ' as ' + JSON.parse(invite.access).role + '.'
          : 'Someone requested a code to connect DeployerX on a new computer.',
        '', 'Open DeployerX and sign in or set up local users with ' + email + '.',
        'Select “Join shared workspace” on the workspace screen or in Settings → Workspace.',
        '', 'Workspace address: ' + this.origin, 'One-time code: ' + code, '',
        'The code expires in ' + (invite ? '24 hours' : '10 minutes') + '. It links your computer to this address.',
        'Accept any pending invitation or select your existing workspace. Never forward this code.',
        'If you did not expect this message, you can ignore it.'
      ].join('\r\n');
      await this.sendMail({ to: { address: email }, subject: 'DeployerX · ' + title, text });
    } catch {
      this.db.prepare('DELETE FROM mailbox_codes WHERE hash=?').run(hash);
      throw new Error('Email delivery failed.');
    }
  }

  async flush() {
    if (this.sending || !this.sendMail) return;
    this.sending = true;
    try {
      while (this.sendMail) {
        const row = this.db.prepare('SELECT i.*,w.name FROM invitation_mail m JOIN invites i USING(id) ' +
          "JOIN published_teams USING(teamId) JOIN workspaces w ON i.teamId=w.id WHERE m.status='queued' ORDER BY m.updated LIMIT 1").get();
        if (!row) break;
        this.db.prepare("UPDATE invitation_mail SET status='sending' WHERE id=?").run(row.id);
        let status = 'sent';
        try { await this.deliver(row.email, row); } catch { status = 'failed'; }
        if (this.db.prepare("UPDATE invitation_mail SET status=?,updated=? WHERE id=? AND status='sending'").run(status, Date.now(), row.id).changes)
          this.service.notify(null, row.teamId, [row.email]);
      }
    } finally {
      this.sending = false;
    }
  }

  eligible(email) {
    return this.db.prepare("SELECT 1 FROM invites JOIN invitation_mail USING(id) JOIN published_teams USING(teamId) WHERE email=? AND status!='unsent' " +
      'UNION ALL SELECT 1 FROM shared_accounts JOIN members USING(uid) JOIN published_teams USING(teamId) WHERE email=? AND suspended=0 ' +
      'UNION ALL SELECT 1 FROM email_access JOIN members USING(teamId,uid) JOIN published_teams USING(teamId) JOIN accounts USING(uid) WHERE email=? AND suspended=0')
      .get(email, email, email);
  }

  // Keep responses identical for absent, rate-limited and eligible addresses.
  requestCode(email) {
    const now = Date.now();
    for (const [key, until] of this.recent) if (until <= now) this.recent.delete(key);
    if (this.recent.size < 40 && !this.recent.has(email) && this.eligible(email)) {
      this.recent.set(email, now + 60000);
      this.deliver(email).catch(() => {});
    }
    return true;
  }
}

module.exports = { WorkspaceMail, hostConfig, smtpSender, sharingOrigin, digest, mailbox, day };
