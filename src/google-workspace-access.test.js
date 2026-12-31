const assert = require('node:assert/strict');
const test = require('node:test');
const { cloudInvitations, firestoreWrites, googleGrantId, signInProvider, verifiedGoogleEmail } = require('./google-workspace-access');

const email = 'mohit.example@gmail.com';
const id = googleGrantId('studio', email);

function session(override = {}) {
  const claims = { sub:'guest', email, email_verified:true, firebase:{sign_in_provider:'google.com'}, ...override };
  return { uid:'guest', email:email.toUpperCase(), emailVerified:true, provider:'google.com',
    idToken:'fixture.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture' };
}

test('only an exact, verified Gmail Google sign-in triggers automatic access', () => {
  assert.equal(verifiedGoogleEmail(session()), email);
  assert.equal(signInProvider(session({firebase:{sign_in_provider:'password'}}).idToken), 'password');
  for (const changes of [
    {sub:'different'}, {email_verified:false}, {email_verified:'true'}, {email:'mohitexample@gmail.com'},
    {email:'mohit.example+test@gmail.com'}, {firebase:{sign_in_provider:'password'}}, {firebase:{}}
  ]) assert.equal(verifiedGoogleEmail(session(changes)), '');
  assert.equal(verifiedGoogleEmail({...session(), emailVerified:false}), '');
  assert.equal(verifiedGoogleEmail({...session(), idToken:'bad token'}), '');
  const account = 'mohit@company.example';
  assert.equal(verifiedGoogleEmail({...session({email:account}),email:account}), '');
});

test('unexpected document segments cannot change a commit target', () => {
  const base = 'https://example.test/v1/projects/demo/databases/(default)/documents';
  for (const invalid of ['.', '..', 'studio/invites/id', '', null, 'a'.repeat(1501)]) {
    assert.throws(() => googleGrantId(invalid, email), /document ID/);
    assert.throws(() => firestoreWrites(base, [{path:['teams',invalid], remove:true}]), /document ID/);
  }
});

test('an inbox copy cannot supply the grant, overwrite an account or override its assigned servers', async () => {
  const pending = { id, accessMethod:'google', emailLower:email, teamId:'studio', role:'admin',
    status:'pending', serverIds:['*'], permissions:['server.delete'], blockedCommands:[], visibleModules:['*'] };
  let canonical, existing, writes;
  const service = cloudInvitations({
    getDoc: async path => path[2] === 'members' ? existing : canonical,
    commit: async (_, ops) => { writes = ops; }, now: () => 'fixture',
    accessForStorage: (role, permissions, blockedCommands, visibleModules, serverIds) =>
      ({ role, permissions, blockedCommands, visibleModules, serverIds })
  });
  const run = () => service.resolve(session(), [pending]);
  assert.equal((await run()).refs.length, 0);
  canonical = { ...pending, __updateTime:'v1', role:'member', permissions:['server.view'], serverIds:['first'] };
  existing = {uid:'guest', suspended:true};
  assert.equal((await run()).refs.length, 0);
  assert.equal(writes, undefined);
  existing = null;
  assert.equal((await run()).refs[0].role, 'member');
  assert.deepEqual(writes[0].data.serverIds, ['first']);
  assert.deepEqual(writes[0].condition, {exists:false});
  assert.deepEqual(writes[1].condition, {updateTime:'v1'});
  assert.equal(writes[1].data.acceptedBy, 'guest');
  assert.equal(writes[2].remove, true);
  assert.equal(writes[3].appendTeam.teamId, 'studio');
});
