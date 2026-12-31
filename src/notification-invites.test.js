const test = require('node:test');
const assert = require('node:assert/strict');
const { accessHarness } = require('./workspace-access-test-helpers');

const user = { uid: 'u1', email: 'Alex@example.test', emailVerified: true };
const invite = {
  id: 'i1', teamId: 't1', emailLower: 'alex@example.test', status: 'pending',
  teamName: 'Example', role: 'member', permissions: ['server.view']
};
const unavailable = async () => { throw new Error('Unavailable'); };

test('incoming invitations use the current verified identity and prefer the team record over stale inbox entries', async () => {
  const { call } = accessHarness({
    requireAuthSession: async () => user,
    listCollection: async path => {
      assert.equal(path.join('/'), 'inviteInboxes/alex@example.test/items');
      return [invite, { ...invite, id: 'i2' }, { ...invite, id: 'other', emailLower: 'other@example.test' }];
    },
    runFirestoreQuery: async query => {
      assert.equal(query.where.fieldFilter.value.stringValue, invite.emailLower);
      return [
        { ...invite, role: 'admin', __path: 'teams/t1/invites/i1' },
        { ...invite, id: 'i2', status: 'accepted' },
        { ...invite, __path: 'teams/t2/invites/i1' }
      ];
    }
  });
  const result = await call('teams:incomingInvites', { email: 'other@example.test' });
  assert.equal(result.uid, user.uid);
  assert.deepEqual(Array.from(result.invites, item => item.teamId), ['t1', 't2']);
  assert.equal(result.invites[0].role, 'admin');
  assert.equal('permissions' in result.invites[0], false);
  assert.equal('__path' in result.invites[0], false);
});

test('an unavailable inbox can fall back to the collection group and failed reads are distinct from empty inboxes', async () => {
  const { call, context } = accessHarness({
    requireAuthSession: async () => user, listCollection: unavailable, runFirestoreQuery: async () => [invite]
  });
  assert.equal((await call('teams:incomingInvites')).invites.length, 1);
  context.runFirestoreQuery = unavailable;
  assert.equal(await call('teams:incomingInvites'), null);
  context.listCollection = async () => [];
  assert.equal((await call('teams:incomingInvites')).invites.length, 0);
  context.requireAuthSession = async () => ({ ...user, emailVerified: false });
  assert.equal(await call('teams:incomingInvites'), null);
});
