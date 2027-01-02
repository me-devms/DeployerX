// Persist only preferences and opaque IDs for notifications that can be
// reconstructed after a restart. Server and backup activity stays in memory.
const notificationCategories = {
  invitations: ['mail', 'Workspace invitations', 'Invitations sent to your account.'],
  sync: ['cloud', 'Cloud sync', 'Problems refreshing your workspace or hosts.'],
  backups: ['archive', 'Backups and restores', 'Completed account exports, restores and local imports.'],
  connections: ['activity', 'Host connections', 'MCP connections and failed connection attempts.'],
  transfers: ['folder-open', 'File transfers', 'Completed and failed uploads and downloads.'],
  updates: ['refresh', 'App updates', 'Show release alerts and unread counts. Pending updates stay in the header and inbox.']
};

class NotificationProfile {
  constructor(id) {
    this.id = id;
    this.preferences = {};
    this.states = new Map();
    this.activity = [];
    this.sequence = 0;
    this.syncIssue = null;
    this.lastInboxCheck = 0;
    if (!id) return;
    this.key = 'deployerx.notifications.v2.' + id;
    try {
      const saved = JSON.parse(window.localStorage.getItem(this.key) || '{}');
      for (const key of ['enabled', ...Object.keys(notificationCategories)]) {
        if (typeof saved?.preferences?.[key] === 'boolean') this.preferences[key] = saved.preferences[key];
      }
      if (Array.isArray(saved?.states)) {
        for (const entry of saved.states) {
          if (Array.isArray(entry) && typeof entry[0] === 'string' && ['read', 'cleared'].includes(entry[1])) {
            this.states.set(entry[0], entry[1]);
          }
        }
      }
    } catch {
      // Storage may be blocked or corrupt. Keep the in-memory profile usable.
    }
  }

  save() {
    if (!this.key) return;
    try {
      window.localStorage.setItem(this.key, JSON.stringify({
        preferences: this.preferences,
        states: [...this.states]
      }));
      this.sessionOnly = false;
    } catch {
      this.sessionOnly = true;
    }
  }

  allows(category) {
    return this.preferences.enabled !== false && this.preferences[category] !== false;
  }

  record(item) {
    if (!this.allows(item.category)) return;
    this.activity.unshift({ ...item, id: 'event:' + ++this.sequence, time: Date.now(), transient: true });
    if (this.activity.length > 50) this.activity.length = 50;
  }

  recordMcpConnection(projectId, protocol) {
    if (!this.allows('connections')) return;
    const index = this.activity.findIndex(item => item.mcp && item.projectId === projectId);
    if (index !== -1) {
      // Group parallel commands and short-lived file/metrics connections. Respect
      // read and dismiss actions until the host has been quiet for a minute.
      const [previous] = this.activity.splice(index, 1);
      const now = Date.now();
      if (now - previous.time >= 60000) previous.status = 'unread';
      previous.time = now;
      previous.protocol = protocol;
      this.activity.unshift(previous);
      return;
    }
    this.record({ category: 'connections', action: 'host', projectId, protocol, mcp: true, title: 'MCP connected' });
  }

  setStatus(items, status) {
    let persist = false;
    for (const item of items) {
      if (item.pinned && status === 'cleared') continue;
      if (item.transient) {
        item.status = status;
      } else {
        this.states.delete(item.id);
        if (status !== 'unread') this.states.set(item.id, status);
        persist = true;
      }
    }
    if (persist) {
      // Do not prune on empty startup, cached, or lightweight team snapshots.
      while (this.states.size > 500) this.states.delete(this.states.keys().next().value);
      this.save();
    }
  }

  visible(items) {
    return items.filter(item => {
      if (!item.transient) item.status = this.states.get(item.id);
      if (item.pinned) {
        if (!this.allows(item.category) || item.status === 'cleared') item.status = 'read';
        return true;
      }
      return this.allows(item.category) && item.status !== 'cleared';
    }).sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.time - a.time);
  }
}

function notificationTime(value, now = Date.now()) {
  const minutes = Math.floor((now - value) / 60000);
  if (minutes < 1) return 'Now';
  if (minutes < 60) return minutes + 'm';
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h';
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
