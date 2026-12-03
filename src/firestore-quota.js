const FIRESTORE_QUOTA_MESSAGE = 'Firestore quota exceeded. Check this project\'s billing status and Firestore quotas in Google Cloud Console. Cloud requests will retry with a longer delay.';

function firestoreDatabaseKey(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'firestore.googleapis.com') return '';
    return parsed.pathname.match(/^\/v1\/projects\/[^/]+\/databases\/[^/]+/)?.[0] || '';
  } catch { return ''; }
}

function createFirestoreQuotaGuard({ now = Date.now } = {}) {
  const databases = new Map();
  function quotaError(state) {
    return Object.assign(new Error(FIRESTORE_QUOTA_MESSAGE), {
      status: 429,
      code: 'FIRESTORE_QUOTA_EXCEEDED',
      retryAt: state.retryAt,
      body: { error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded.' } }
    });
  }
  return {
    async request(url, action) {
      const key = firestoreDatabaseKey(url);
      if (!key) return action();
      const state = databases.get(key);
      if (state && state.retryAt > now()) throw quotaError(state);
      try {
        const result = await action();
        if (databases.get(key) === state) databases.delete(key);
        return result;
      } catch (error) {
        const status = String(error?.body?.error?.status || '').toUpperCase();
        if (Number(error?.status) !== 429 && status !== 'RESOURCE_EXHAUSTED') throw error;
        const current = databases.get(key);
        if (current && current.retryAt > now()) throw quotaError(current);
        const failures = Math.min(6, (databases.get(key)?.failures || 0) + 1);
        const delay = Math.max(Math.min(30 * 60_000, 60_000 * 2 ** (failures - 1)), Number(error.retryAfterMs) || 0);
        const next = { failures, retryAt: now() + delay };
        databases.set(key, next);
        throw quotaError(next);
      }
    }
  };
}

module.exports = { createFirestoreQuotaGuard, FIRESTORE_QUOTA_MESSAGE };
