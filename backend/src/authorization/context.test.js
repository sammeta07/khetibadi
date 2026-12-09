import assert from 'node:assert/strict';
import test from 'node:test';
import { SignJWT } from 'jose';
import { createGraphQLContextFactory } from './context.js';

const secret = new TextEncoder().encode('test-only-secret-0123456789-abcdefgh');
const issuer = 'khetibadi-api';
const audience = 'khetibadi-client';

async function createTestContext() {
  const user = { id: 8, name: 'Test User', email: 'user@example.test', mobile: '+919876543210' };
  const factory = createGraphQLContextFactory({
    key: secret,
    findUser: async () => user,
    getFarmRoles: async () => ({
      farmRoles: new Map([[11, new Set(['OWNER'])], [12, new Set(['SUPERVISOR'])]]),
      farmChunkAccess: new Map([[12, { enabled: true, chunkIds: new Set([21, 22]) }]]),
      ownedFarmIds: new Set([11]),
      supervisorFarmIds: new Set([12]),
      workerFarmIds: new Set(),
    }),
  });
  const createToken = (tokenAudience = audience) =>
    new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(issuer)
      .setAudience(tokenAudience)
      .setSubject(String(user.id))
      .setIssuedAt()
      .setExpirationTime('2m')
      .sign(secret);

  return { factory, createToken, user };
}

test('verifies a signed, scoped Bearer token and loads contextual farm roles', async () => {
  const { factory, createToken, user } = await createTestContext();
  const token = await createToken();
  const context = await factory({ headers: { authorization: `Bearer ${token}` } });

  assert.equal(context.user, user);
  assert.equal(context.identity.email, user.email);
  assert.deepEqual([...context.ownedFarmIds], [11]);
  assert.deepEqual([...context.supervisorFarmIds], [12]);
  assert.deepEqual([...context.farmChunkAccess.get(12).chunkIds], [21, 22]);
});

test('does not trust an x-user-id header as authentication', async () => {
  const { factory } = await createTestContext();
  const context = await factory({ headers: { 'x-user-id': '8' } });

  assert.equal(context.user, null);
  assert.equal(context.identity, null);
});

test('rejects invalid JWT audiences', async () => {
  const { factory, createToken } = await createTestContext();
  const token = await createToken('other-audience');

  await assert.rejects(
    factory({ headers: { authorization: `Bearer ${token}` } }),
    (error) => error.extensions.code === 'UNAUTHENTICATED',
  );
});
