import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from './app.js';
import { ADMIN_TOKEN_MIN } from './routes/admin.js';
import { SessionSchema, EntitlementSchema } from './contract.js';
import { ydbConfigured } from './ydb.js';
import { InMemoryAuthStore } from './store.js';
import { REFRESH_RECOVERY_MS } from './refreshRotation.js';

assert.equal(ydbConfigured(), false, 'Refresh recovery smoke requires an in-memory database');
process.env.ADMIN_TOKEN = 'a'.repeat(ADMIN_TOKEN_MIN);
const app = createApp();
const recoverable = '/v1/auth/refresh/recoverable';
const accountId = 'refresh-retry-fixture';
const verifier = 'test-verifier-refresh-retry';
const post = (path: string, body: unknown, token?: string) => app.request(path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
});
const register = await post('/v1/auth/register', { accountId, verifier });
assert.equal(register.status, 200);
const session = SessionSchema.parse(await register.json());
const grant = () => post('/v1/admin/grant', { accountId, days: 30 }, process.env.ADMIN_TOKEN);
assert.equal((await grant()).status, 200);
assert.equal((await grant()).status, 200);
const entitlement = await app.request('/v1/entitlement', { headers: { authorization: `Bearer ${session.accessToken}` } });
assert.equal(entitlement.status, 200);
assert.equal(EntitlementSchema.parse(await entitlement.json()).plan, 'pro');
console.log('✓ two admin grants preserve the existing access token');

assert.equal((await app.request('/health/auth-refresh')).status, 200);
// Auth remains usable even when the optional billing index key is missing or changes.
const originalIndexKey = process.env.INDEX_HMAC_KEY;
delete process.env.INDEX_HMAC_KEY;
const request = { refreshToken: session.refreshToken, rotationId: randomUUID() };
const first = await post(recoverable, request);
assert.equal(first.status, 200);
const rotated = SessionSchema.parse(await first.json());
assert.notEqual(rotated.refreshToken, session.refreshToken);
const legacy = await post('/v1/auth/refresh', { refreshToken: session.refreshToken });
assert.equal(legacy.status, 409);
assert.equal((await legacy.json() as { error: { code: string } }).error.code, 'refresh_pending');
process.env.INDEX_HMAC_KEY = 'not-a-valid-billing-key';
// The browser never receives the first response and restarts with the persisted request identity.
const retry = await post(recoverable, request);
assert.equal(retry.status, 200, 'A lost refresh response must not revoke the family');
const recovered = SessionSchema.parse(await retry.json());
assert.equal(recovered.refreshToken, rotated.refreshToken);
if (originalIndexKey != null) process.env.INDEX_HMAC_KEY = originalIndexKey;
else delete process.env.INDEX_HMAC_KEY;
console.log('✓ interrupted refresh recovers the same successor, including after a legacy retry and a billing-key error');

const next = { refreshToken: recovered.refreshToken, rotationId: randomUUID() };
const [nextResponse, concurrent] = await Promise.all([post(recoverable, next), post(recoverable, next)]);
assert.equal(nextResponse.status, 200);
const latest = SessionSchema.parse(await nextResponse.json());
assert.equal(concurrent.status, 200);
assert.equal(SessionSchema.parse(await concurrent.json()).refreshToken, latest.refreshToken);
const delayed = await post(recoverable, request);
assert.equal(delayed.status, 401);
assert.equal((await post(recoverable, next)).status, 200, 'A delayed exact duplicate must not revoke its active descendant');
console.log('✓ delayed duplicate cannot resurrect a retired token or revoke its descendant');

const replay = await post(recoverable, { ...next, rotationId: randomUUID() });
assert.equal(replay.status, 401);
assert.equal((await replay.json() as { error: { code: string } }).error.code, 'refresh_reused');
assert.equal((await post(recoverable, { refreshToken: latest.refreshToken, rotationId: randomUUID() })).status, 401);
console.log('✓ a different rotation identity still triggers family revocation');

const login = await post('/v1/auth/login', { accountId, verifier });
assert.equal(login.status, 200);
const fresh = SessionSchema.parse(await login.json());
const freshRequest = { refreshToken: fresh.refreshToken, rotationId: randomUUID() };
const freshRotated = await post(recoverable, freshRequest);
assert.equal(freshRotated.status, 200);
await post('/v1/auth/logout', { refreshToken: fresh.refreshToken });
assert.equal((await post(recoverable, freshRequest)).status, 401);
console.log('✓ explicit logout also closes refresh recovery');

const auth = new InMemoryAuthStore();
const predecessor = await auth.issueRefresh(accountId, 'expiry-device');
const rotationId = randomUUID();
const start = Date.now();
const realNow = Date.now;
try {
  Date.now = () => start;
  const result = await auth.rotateRefresh(predecessor, rotationId);
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') throw new Error('Expected a successor');
  Date.now = () => start + REFRESH_RECOVERY_MS - 1;
  assert.deepEqual(await auth.rotateRefresh(predecessor, rotationId), result);
  Date.now = () => start + REFRESH_RECOVERY_MS;
  assert.equal((await auth.rotateRefresh(predecessor, rotationId)).status, 'invalid');
  assert.equal((await auth.rotateRefresh(result.token, randomUUID())).status, 'ok');
} finally {
  Date.now = realNow;
}
console.log('✓ recovery expires after 24 hours without revoking the live successor');

class SchemaUnavailableAuth extends InMemoryAuthStore {
  override async refreshRecoveryReady() { return false; }
  override async rotateRefresh(): Promise<never> { throw new Error('Cannot rotate without schema'); }
}
const unavailable = createApp(new SchemaUnavailableAuth());
assert.equal((await unavailable.request('/health/auth-refresh')).status, 503);
const unavailableResponse = await unavailable.request(recoverable, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
assert.equal(unavailableResponse.status, 503);
console.log('✓ missing storage schema reports not-ready before rotation');
