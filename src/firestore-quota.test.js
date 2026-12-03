const test = require('node:test');
const assert = require('node:assert/strict');
const { createFirestoreQuotaGuard } = require('./firestore-quota');
const url = 'https://firestore.googleapis.com/v1/projects/project-a/databases/(default)/documents/teams/team-a/projects';
const quota = () => Object.assign(new Error('Quota exceeded.'), { status: 429 });

test('blocks both reads and runQuery calls in the same database during cooldown', async () => {
  let clock = 1000;
  const guard = createFirestoreQuotaGuard({ now: () => clock });
  let calls = 0;
  const fail = async () => { calls++; throw quota(); };
  await assert.rejects(guard.request(url, fail), error => error.retryAt === 61000 && /billing status/.test(error.message));
  await assert.rejects(guard.request(url.replace('/documents/teams/team-a/projects', '/documents:runQuery'), fail), { code: 'FIRESTORE_QUOTA_EXCEEDED' });
  assert.equal(calls, 1);
  clock = 61000;
  await assert.rejects(guard.request(url, fail), error => error.retryAt === 181000);
  assert.equal(calls, 2);
});

test('authentication and other databases remain available', async () => {
  const guard = createFirestoreQuotaGuard();
  await assert.rejects(guard.request(url, async () => { throw quota(); }));
  assert.equal(await guard.request('https://securetoken.googleapis.com/v1/token', async () => 'auth'), 'auth');
  assert.equal(await guard.request(url.replace('project-a', 'project-b'), async () => 'other'), 'other');
});

test('successful retry restores requests and resets exponential delay', async () => {
  let clock = 0;
  const guard = createFirestoreQuotaGuard({ now: () => clock });
  await assert.rejects(guard.request(url, async () => { throw quota(); }));
  clock = 60000;
  assert.equal(await guard.request(url, async () => 'restored'), 'restored');
  await assert.rejects(guard.request(url, async () => { throw quota(); }), error => error.retryAt === 120000);
});

test('permission failures retain their original identity and do not cause a cooldown', async () => {
  const guard = createFirestoreQuotaGuard();
  const denied = Object.assign(new Error('Permission denied'), { status: 403 });
  await assert.rejects(guard.request(url, async () => { throw denied; }), error => error === denied);
  assert.equal(await guard.request(url, async () => 'ok'), 'ok');
});

test('honors a server delay and caps exponential cooldown at thirty minutes', async () => {
  let clock = 0;
  const guard = createFirestoreQuotaGuard({ now: () => clock });
  await assert.rejects(guard.request(url, async () => { throw Object.assign(quota(), { retryAfterMs: 3600000 }); }), error => error.retryAt === 3600000);
  clock = 3600000;
  for (let i = 0; i < 8; i++) {
    let retryAt;
    await assert.rejects(guard.request(url, async () => { throw quota(); }), error => { retryAt = error.retryAt; return true; });
    assert.ok(retryAt - clock <= 1800000);
    clock = retryAt;
  }
});

test('a previously pending successful call cannot clear a newer quota cooldown', async () => {
  const guard = createFirestoreQuotaGuard({ now: () => 0 });
  let finish;
  const pending = guard.request(url, () => new Promise(resolve => { finish = resolve; }));
  await assert.rejects(guard.request(url, async () => { throw quota(); }));
  finish('ok');
  await pending;
  await assert.rejects(guard.request(url, async () => { throw new Error('must not run'); }), { code: 'FIRESTORE_QUOTA_EXCEEDED' });
});

test('parallel failures share one cooldown instead of multiplying the backoff', async () => {
  const guard = createFirestoreQuotaGuard({ now: () => 0 });
  const failures = await Promise.allSettled(Array.from({ length: 12 }, () => guard.request(url, async () => { throw quota(); })));
  assert.ok(failures.every(result => result.status === 'rejected' && result.reason.retryAt === 60000));
});
