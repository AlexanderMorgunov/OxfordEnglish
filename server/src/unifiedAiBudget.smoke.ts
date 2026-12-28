import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { applyPayment, consumeAi, evaluate, grantAiBonus, InMemoryEntitlementStore } from './entitlements.js';
import { aiCallRoutes } from './routes/aiCall.js';
import { aiRoutes } from './routes/ai.js';
import { InMemoryAiCacheStore } from './ai.js';
import { InMemoryCallDataStore } from './ai-call/store.js';
import { completeVoiceBudget, useVoiceBudget, voiceWindow, type VoiceBudget } from './ai-call/voiceBudget.js';
import { signAccess } from './tokens.js';
import { createDeepseekCompleter, type Completer } from './aiProvider.js';
import { ProviderBudgetUnavailable, ProviderSpendBudget } from './aiSpendBudget.js';

const now = Date.now();
const owner = 'quota-audit-fixture';
const access = (await signAccess(owner, 'fixture-device')).token;
const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + access };
const ent = new InMemoryEntitlementStore();
const row = { ...applyPayment(null, owner, now, 90), aiUsed: 100 };
await ent.put(row);

// A trial claim cannot reset an active Pro or clobber a concurrent debit/bonus.
await Promise.all([
  ent.claimTrial(owner, 'already-pro', now),
  ent.mutate(owner, current => ({ row: grantAiBonus(current, now)!, result: undefined })),
  ent.mutate(owner, current => {
    const debit = consumeAi(current, now, 50);
    assert.ok(debit.allowed);
    return { row: debit.row, result: undefined };
  }),
]);
let held = (await ent.get(owner))!;
assert.equal(held.aiUsed, 150);
assert.equal(held.aiBonus, 2000);
assert.equal(held.windowStartedAt, row.windowStartedAt);
assert.equal(held.aiRevision, (row.aiRevision ?? 0) + 2);
assert.equal(await ent.trialClaimed('already-pro'), false);
const claims = await Promise.all([ent.claimTrial('fixture-trial-one', 'same-install', now), ent.claimTrial('fixture-trial-two', 'same-install', now)]);
assert.equal(claims.filter(claim => claim.status === 'granted').length, 1);
assert.equal(claims.filter(claim => claim.status === 'already_claimed').length, 1);

// In a failed local transaction, the old lease and personal balance roll back together.
const calls = new InMemoryCallDataStore();
let reviewAttempts = 0;
const complete: Completer = async messages => {
  const system = messages[0]?.content ?? '';
  if (system.includes('supportive English teacher')) { reviewAttempts++; return 'invalid review'; }
  if (system.includes('intent classifier')) return JSON.stringify({ asksInterview: true, asksAvailability: true,
    timeIntent: 'none', time: null, callerIntent: 'none', repeat: false, farewell: false, correction: null });
  return 'It went well, thanks! I have a meeting. Can we talk at five?';
};
const app = aiCallRoutes(ent, complete, async () => { throw Error('unexpected synthesized voice'); }, calls, { globalChars: 30_000, accountChars: 30_000 });
const post = (action: string, body: object) => app.request('/v1/ai-call/' + action, { method: 'POST', headers, body: JSON.stringify(body) });
await ent.put({ ...row, aiUsed: 0 });
const startId = randomUUID();
const [a, b] = await Promise.all([post('start', { startId, textOnly: true }), post('start', { startId, textOnly: true })]);
assert.equal(a.status, 200); assert.equal(b.status, 200);
const { sessionId } = await a.json() as { sessionId: string };
assert.equal((await b.json() as { sessionId: string }).sessionId, sessionId);
assert.equal((await post('start', { startId, textOnly: false })).status, 409);
const sessionKey = 'session:' + sessionId;
const oldSession = (await calls.get<Record<string, unknown>>(owner, sessionKey))!;
await ent.put({ ...row, aiUsed: 9999 });
const expiredVoice = { token: 'expired', identity: 'other', until: now - 100, voiceCharge: { cost: 10, windowStartedAt: row.windowStartedAt } };
await calls.put(owner, sessionKey, { ...oldSession, leases: { turn: expiredVoice } }, now + 600_000);
const turn = { sessionId, turnId: randomUUID(), text: 'How was your interview?', source: 'text' };
for (let i = 0; i < 2; i++) {
  assert.equal((await post('turn', turn)).status, 429);
  assert.equal((await ent.get(owner))?.aiUsed, 9999);
}
await calls.put(owner, sessionKey, oldSession, now + 600_000);
await ent.put({ ...row, aiUsed: 0 });
assert.equal((await post('turn', turn)).status, 200);
assert.equal((await ent.get(owner))?.aiUsed, 18);
assert.equal((await post('end', { sessionId })).status, 200);
for (let i = 0; i < 5; i++) assert.equal((await post('analyze', { sessionId })).status, 503);
assert.equal(reviewAttempts, 3);
assert.equal((await ent.get(owner))?.aiUsed, 6);

// An unsuccessful concurrent request reports its revised/refunded balance.
let unblock!: () => void;
let entered!: () => void;
const enteredPromise = new Promise<void>(resolve => { entered = resolve; });
const wait = new Promise<void>(resolve => { unblock = resolve; });
await ent.put({ ...row, aiUsed: 9998 });
process.env.DEEPSEEK_API_KEY = 'fixture-no-network';
const ai = aiRoutes(ent, new InMemoryAiCacheStore(), async messages => {
  if (messages.at(-1)?.content.includes('will fail')) { entered(); await wait; throw Error('synthetic'); }
  return 'перевод';
});
const translate = (text: string) => ai.request('/v1/ai', { method: 'POST', headers, body: JSON.stringify({ task: 'translate', text }) });
const failure = translate('will fail');
await enteredPromise;
const success = await translate('will succeed');
const successBody = await success.json() as { ai: { used: number; revision: number } };
assert.equal(successBody.ai.used, 10000);
unblock();
const failed = await failure;
assert.equal(failed.status, 503);
const failedBody = await failed.json() as { ai: { used: number; revision: number } };
assert.equal(failedBody.ai.used, 9999);
assert.ok(failedBody.ai.revision > successBody.ai.revision);

// Every actual provider attempt reserves funds, and measured settlement is idempotent.
const spendStore = new InMemoryCallDataStore();
const limits = { globalMicros: 2000, accountMicros: 1000, inputMicrosPerMillion: 500000, outputMicrosPerMillion: 2000000 };
const spend = new ProviderSpendBudget(spendStore, limits);
const messages = [{ role: 'user' as const, content: 'fixture' }];
const reservation = await spend.reserve(owner, messages, 100);
await assert.rejects(spend.reserve(owner, messages, 100), ProviderBudgetUnavailable);
await spend.settle(reservation, { prompt_tokens: 10, completion_tokens: 10 });
await spend.settle(reservation, { prompt_tokens: 10, completion_tokens: 10 });
const key = 'deepseek-spend:' + new Date().getUTCFullYear() + '-' + (new Date().getUTCMonth() + 1);
assert.equal(await spendStore.get<number>('', key), 25);
assert.equal(await spendStore.get<number>(owner, key), 25);
const retryBudget = new ProviderSpendBudget(new InMemoryCallDataStore(), limits);
let fetchCount = 0;
const oldFetch = globalThis.fetch;
try {
  globalThis.fetch = async () => { fetchCount++; return new Response('{"error":"fixture"}', { status: 503 }); };
  const deepseek = createDeepseekCompleter(retryBudget);
  await assert.rejects(deepseek(messages, { temperature: 0, maxTokens: 100, accountId: owner }), ProviderBudgetUnavailable);
  assert.equal(fetchCount, 1);
} finally { globalThis.fetch = oldFetch; }

// No new provider pool at the calendar boundary, or before an actual provider reset.
const voiceStore = new InMemoryCallDataStore();
const date = new Date(now);
const nextMonth = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 2, 1);
const before = nextMonth - 1000;
const middle = nextMonth + 1000;
let resetAt = middle + 86_400_000;
const voice: VoiceBudget = {
  globalChars: 5000, accountChars: 5000,
  provider: { subscription: async () => ({ resetAt, remainingCredits: 30_000 }), maxCreditsPerChar: 1, reserveCredits: 6000 },
};
let window = await voiceWindow(voiceStore, voice, before);
assert.ok(window);
assert.equal(await useVoiceBudget(voiceStore, voice, owner, 5000, true, before, window), true);
await completeVoiceBudget(voiceStore, voice, window, 'fixture-reservation', 5000);
await completeVoiceBudget(voiceStore, voice, window, 'fixture-reservation', 5000);
window = await voiceWindow(voiceStore, voice, middle);
assert.equal(await useVoiceBudget(voiceStore, voice, owner, 1, true, middle, window), false);
const boundary = resetAt + 1000;
assert.equal(await voiceWindow(voiceStore, voice, boundary), undefined);
assert.equal(await useVoiceBudget(voiceStore, voice, owner, 1, true, boundary), false);
resetAt += 30 * 86_400_000;
window = await voiceWindow(voiceStore, voice, boundary);
assert.ok(window);
assert.equal(await useVoiceBudget(voiceStore, voice, owner, 5000, true, boundary, window), true);
// A successful provider request can take minutes to appear in subscription stats.
const delayedStore = new InMemoryCallDataStore();
const delayed: VoiceBudget = { globalChars: 1000, accountChars: 1000,
  provider: { subscription: async () => ({ resetAt, remainingCredits: 100 }), maxCreditsPerChar: .25, reserveCredits: 0 } };
const delayedTime = boundary + 1000;
let delayedWindow = await voiceWindow(delayedStore, delayed, delayedTime);
assert.ok(delayedWindow);
assert.equal(await useVoiceBudget(delayedStore, delayed, owner, 240, true, delayedTime, delayedWindow), true);
await completeVoiceBudget(delayedStore, delayed, delayedWindow, 'done', 240);
delayedWindow = await voiceWindow(delayedStore, delayed, delayedTime + 65_000);
assert.equal(await useVoiceBudget(delayedStore, delayed, owner, 200, true, delayedTime + 65_000, delayedWindow), false);
assert.equal(await useVoiceBudget(delayedStore, delayed, owner, 159, true, delayedTime + 65_000, delayedWindow), true);
assert.equal(await useVoiceBudget(delayedStore, delayed, owner, 1, true, delayedTime + 65_000, delayedWindow), false);
const crossingStore = new InMemoryCallDataStore();
const oldReset = boundary + 120_000;
let crossingReset = oldReset;
const crossing: VoiceBudget = { globalChars: 100, accountChars: 100,
  provider: { subscription: async () => ({ resetAt: crossingReset, remainingCredits: 100 }), maxCreditsPerChar: 1, reserveCredits: 0 } };
const closeToReset = oldReset - 1000;
const oldWindow = await voiceWindow(crossingStore, crossing, closeToReset);
assert.ok(oldWindow);
assert.equal(await useVoiceBudget(crossingStore, crossing, owner, 100, true, closeToReset, oldWindow), true);
await completeVoiceBudget(crossingStore, crossing, oldWindow, 'completed-before-boundary', 100);
crossingReset = oldReset + 30 * 86_400_000;
const newWindow = await voiceWindow(crossingStore, crossing, oldReset + 1000);
assert.equal(newWindow?.carryoverCredits, 100);
assert.equal(await useVoiceBudget(crossingStore, crossing, owner, 1, true, oldReset + 1000, newWindow), false);
assert.equal(evaluate(held, now).ai.limit, 12000);

console.log('Unified AI budget review cases: trial race, lease rollback, start idempotency, review cap/refund, live refund snapshots, DeepSeek attempt accounting, provider cycle passed.');
