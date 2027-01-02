import assert from 'node:assert/strict';
import { createApp } from './app.js';
import { InMemoryAuthStore } from './store.js';
import { InMemoryEntitlementStore, applyPayment } from './entitlements.js';
import { InMemoryFeatureSettingsStore, GAME_FEATURE, TELEPHONING_FEATURE } from './featureSettings.js';
import { signAccess } from './tokens.js';

const owner = 'telephoning-tester-0001';
const other = 'telephoning-member-0002';
const admin = 'fixture-telephoning-admin-token';
Object.assign(process.env, {
  ADMIN_TOKEN: admin, TELEPHONING_ENABLED: 'true', AI_CALL_ENABLED: 'true', TELEPHONING_LOCAL_PREVIEW: 'false',
  TELEPHONING_S3_BUCKET: 'fixture-private-course', S3_KEY_ID: 'fixture-key', S3_SECRET: 'fixture-secret',
  S3_ENDPOINT: 'https://storage.example', S3_REGION: 'ru-central1',
  DEEPSEEK_API_KEY: 'fixture-ai-key', ELEVENLABS_API_KEY: 'fixture-voice-key',
});
const auth = new InMemoryAuthStore();
const entitlements = new InMemoryEntitlementStore();
const settings = new InMemoryFeatureSettingsStore();
const app = createApp(auth, undefined, undefined, entitlements, undefined, undefined, undefined, undefined, undefined, undefined, undefined, settings);
for (const id of [owner, other]) await auth.createAccount(id, 'fixture-verifier');
const ownerToken = (await signAccess(owner, 'fixture-device')).token;
const otherToken = (await signAccess(other, 'fixture-device')).token;
await entitlements.put(applyPayment(null, other, Date.now(), 30));
const request = (path: string, token?: string, body?: object) => app.request('/v1' + path, {
  method: body ? 'POST' : 'GET',
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const edit = (expectedRevision: number, mode: 'off' | 'testing', ids: string[]) => request('/admin/features/' + TELEPHONING_FEATURE, admin, { expectedRevision, mode, testAccountIds: ids });
const media = { paths: ['media/audio/tel-25.d01-call-abcdef.mp3', 'media/audio/call-ring-dd70bed23391.wav', 'media/images/leo-14737ebc.png'] };
async function denied(token?: string) {
  for (const response of [await request('/telephoning/updates', token), await request('/telephoning/pack', token), await request('/telephoning/media', token, media), await request('/ai-call/start', token, { scenarioId: 'leo-train', extraGoals: [] })]) {
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await response.json(), { error: { code: 'feature_unavailable' } });
  }
}
await denied(ownerToken);
assert.equal((await edit(0, 'testing', [owner])).status, 200);
await denied();
await denied(otherToken);
const features = await request('/features', ownerToken);
assert.equal(features.status, 200);
const snapshot = await features.json() as { features: Record<string, { allowed: boolean }> };
assert.equal(snapshot.features[TELEPHONING_FEATURE]?.allowed, true);
assert.equal(snapshot.features[GAME_FEATURE]?.allowed, false);
assert.ok(!JSON.stringify(snapshot).includes(owner));
const updates = await request('/telephoning/updates', ownerToken);
assert.equal(updates.status, 200);
assert.ok(new URL((await updates.json() as { url: string }).url).pathname.endsWith('/english-for-telephoning/updates.json'));
const bundle = await request('/telephoning/pack', ownerToken);
assert.equal(bundle.status, 200);
const packUrl = new URL((await bundle.json() as { url: string }).url);
assert.ok(packUrl.pathname.endsWith('/english-for-telephoning/bundle.json'));
assert.equal(packUrl.searchParams.get('X-Amz-Expires'), '120');
// A tester list alone must never advertise the course before the call service is configured.
process.env.AI_CALL_ENABLED = 'false';
const disabled = createApp(auth, undefined, undefined, entitlements, undefined, undefined, undefined, undefined, undefined, undefined, undefined, settings);
const disabledDecision = await disabled.request('/v1/features', { headers: { authorization: `Bearer ${ownerToken}` } });
assert.equal((await disabledDecision.json() as { features: Record<string, { allowed: boolean }> }).features[TELEPHONING_FEATURE]?.allowed, false);
process.env.AI_CALL_ENABLED = 'true';
const assets = await request('/telephoning/media', ownerToken, media);
assert.equal(assets.status, 200);
const urls = (await assets.json() as { urls: Record<string, string> }).urls;
for (const path of media.paths) {
  const url = new URL(urls[path]!);
  assert.ok(url.pathname.endsWith('/english-for-telephoning/' + path));
  assert.equal(url.searchParams.get('X-Amz-Expires'), '2700');
}
for (const path of ['../bundle.json', 'media/../../books/private.mp3', 'media/audio/../private.mp3', 'media/audio/secret.json', 'media/audio/%2e%2e.mp3']) {
  assert.equal((await request('/telephoning/media', ownerToken, { paths: [path] })).status, 400);
}
// Rollout and paid entitlement are independent, including a paid account outside the tester list.
assert.equal((await request('/ai-call/start', ownerToken, { scenarioId: 'leo-train' })).status, 402);
await entitlements.put(applyPayment(null, owner, Date.now(), 30));
delete process.env.ELEVENLABS_API_KEY;
const noVoice = await request('/features', ownerToken);
assert.equal((await noVoice.json() as { features: Record<string, { allowed: boolean }> }).features[TELEPHONING_FEATURE]?.allowed, true);
assert.equal((await request('/ai-call/start', ownerToken, { scenarioId: 'leo-train' })).status, 429);
assert.equal((await request('/ai-call/start', ownerToken, { scenarioId: 'leo-train', textOnly: true })).status, 200);
process.env.ELEVENLABS_API_KEY = 'fixture-voice-key';
assert.equal((await edit(1, 'off', [owner])).status, 200);
await denied(ownerToken);
for (const action of ['turn', 'translate', 'analyze', 'end']) assert.equal((await request('/ai-call/' + action, ownerToken, { sessionId: crypto.randomUUID() })).status, 403);
console.log('Telephoning: default off, owner only, paid nonmember denied, signed private assets, bounded scope, Pro check and revocation passed.');
