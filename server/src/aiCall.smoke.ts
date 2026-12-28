import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { aiCallRoutes } from './routes/aiCall.js';
import { InMemoryEntitlementStore, applyPayment } from './entitlements.js';
import { signAccess } from './tokens.js';
import type { Completer } from './aiProvider.js';
import { InMemoryCallDataStore } from './ai-call/store.js';
import { useVoiceBudget } from './ai-call/voiceBudget.js';
import { MAX_CALL_AUDIO_BYTES } from './ai-call/voice.js';
import { GUIDED_SCENARIOS } from './ai-call/guidedCatalog.js';

const ent = new InMemoryEntitlementStore();
const owner = 'call-smoke-owner';
const stranger = 'call-smoke-stranger';
const access = (await signAccess(owner, 'device')).token;
const other = (await signAccess(stranger, 'device')).token;
let voices = 0;
let fail = false;
const completer: Completer = async messages => {
  const prompt = messages[0]?.content ?? '';
  if (fail) throw Error('upstream failure');
  if (prompt.includes('intent classifier')) {
    const repeat = JSON.parse(messages.at(-1)!.content).learnerMessage === 'Could you repeat that?';
    return JSON.stringify({ asksInterview: !repeat, asksAvailability: !repeat,
      timeIntent: 'none', time: null, callerIntent: 'none', repeat, farewell: false, correction: null });
  }
  if (prompt.includes('Translate the exact')) return 'Как прошло собеседование?';
  if (prompt.includes('supportive English teacher')) return JSON.stringify({ summaryRu: 'Хороший вопрос.', strengths: [], corrections: [], nextStepRu: 'Повторите вопрос.' });
  return "It went well, thanks! I've only got a minute before a meeting. Can we talk at five?";
};
const store = new InMemoryCallDataStore();
const synthesize = async () => { voices++; return 'data:audio/mpeg;base64,AAAA'; };
const budget = { globalChars: 30_000, accountChars: 3_000 };
const app = aiCallRoutes(ent, completer, synthesize, store, budget);
const secondInstance = aiCallRoutes(ent, completer, synthesize, store, budget);
const post = (action: string, body: object, token = access, target = app) => target.request('/v1/ai-call/' + action, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
assert.equal((await post('start', {}, '')).status, 401);
assert.equal((await post('start', {})).status, 402);
await ent.put(applyPayment(null, owner, Date.now(), 30));
await ent.put(applyPayment(null, stranger, Date.now(), 30));
const started = await post('start', { extraGoals: ['good-luck'] });
assert.equal(started.status, 200);
const { sessionId } = await started.json() as { sessionId: string };
assert.equal((await post('end', { sessionId }, other)).status, 404);
const input = { sessionId, turnId: randomUUID(), text: 'How interview went?', source: 'voice' };
fail = true;
assert.equal((await post('turn', input)).status, 503);
assert.equal((await ent.get(owner))?.aiUsed, 0);
fail = false;
const [first, duplicate] = await Promise.all([post('turn', input), post('turn', input, access, secondInstance)]);
assert.equal(first.status, 200);
assert.equal(duplicate.status, 200);
assert.equal(voices, 1);
const firstBody = await first.json() as { reply: string };
assert.deepEqual(firstBody, await duplicate.json());
const firstCost = 18 + Math.ceil(Array.from(firstBody.reply).length / 5);
assert.equal((await ent.get(owner))?.aiUsed, firstCost);
const repeat = await post('turn', { ...input, turnId: randomUUID(), text: 'Could you repeat that?' });
assert.equal(repeat.status, 200);
assert.equal((await repeat.json() as { reply: string }).reply, firstBody.reply);
assert.equal(voices, 1);
assert.equal((await ent.get(owner))?.aiUsed, firstCost + 6);
assert.equal((await post('turn', { ...input, text: 'Different text' })).status, 409);
const translate = { sessionId, turnId: input.turnId, speaker: 'ben' };
assert.equal((await post('translate', translate)).status, 200);
assert.equal((await post('translate', translate, access, secondInstance)).status, 200);
assert.equal((await ent.get(owner))?.aiUsed, firstCost + 7);
assert.equal((await post('analyze', { sessionId })).status, 409);
assert.equal((await post('end', { sessionId }, access, secondInstance)).status, 200);
// The review was paid by the first turn and must remain available after the plan lapses.
const paid = (await ent.get(owner))!;
await ent.put({ ...paid, paidUntil: Date.now() - 1 });
assert.equal((await post('analyze', { sessionId })).status, 200);
assert.equal((await post('analyze', { sessionId })).status, 200);
assert.equal((await ent.get(owner))?.aiUsed, firstCost + 7);
await store.purge(owner);
assert.equal((await post('analyze', { sessionId })).status, 404);
await ent.put(applyPayment(null, owner, Date.now(), 30));
const blocked = aiCallRoutes(ent, completer, synthesize, store, { globalChars: 239, accountChars: 239 });
assert.equal((await post('start', {}, access, blocked)).status, 429);
const textStart = await post('start', { textOnly: true }, access, blocked);
assert.equal(textStart.status, 200);
const textSession = await textStart.json() as { sessionId: string; textOnly: boolean };
assert.equal(textSession.textOnly, true);
const beforeTextVoices = voices;
const textTurn = await post('turn', { ...input, sessionId: textSession.sessionId, turnId: randomUUID() }, access, blocked);
assert.equal(textTurn.status, 200);
assert.equal((await textTurn.json() as { audio: { audioUrl: string | null } }).audio.audioUrl, null);
assert.equal(voices, beforeTextVoices);
assert.equal((await ent.get(owner))?.aiUsed, 18);
await post('end', { sessionId: textSession.sessionId }, access, blocked);

// Personal text budget remains usable even when the generated audio would exceed it.
await ent.put({ ...applyPayment(null, owner, Date.now(), 30), aiUsed: 9980 });
const lowStart = await post('start', {});
assert.equal(lowStart.status, 200);
const lowSession = await lowStart.json() as { sessionId: string };
const lowTurn = await post('turn', { ...input, sessionId: lowSession.sessionId, turnId: randomUUID() });
assert.equal(lowTurn.status, 200);
const lowBody = await lowTurn.json() as { textOnly: boolean; audio: { audioUrl: string | null } };
assert.equal(lowBody.audio.audioUrl, null);
assert.equal(lowBody.textOnly, true);
assert.equal((await ent.get(owner))?.aiUsed, 9998);
assert.equal(voices, beforeTextVoices);
assert.equal((await post('turn', { ...input, sessionId: lowSession.sessionId, turnId: randomUUID() })).status, 429);
assert.equal((await post('end', { sessionId: lowSession.sessionId })).status, 200);
assert.equal((await post('analyze', { sessionId: lowSession.sessionId })).status, 200);

// Upstream voice errors refund only the voice debit and retain the successful text.
await ent.put(applyPayment(null, owner, Date.now(), 30));
const failedVoice = aiCallRoutes(ent, completer, async () => { throw Error('voice failure'); }, store, budget);
const failedStart = await post('start', {}, access, failedVoice);
assert.equal(failedStart.status, 200);
const failedSession = await failedStart.json() as { sessionId: string };
const fallback = await post('turn', { ...input, sessionId: failedSession.sessionId, turnId: randomUUID() }, access, failedVoice);
assert.equal(fallback.status, 200);
assert.equal((await ent.get(owner))?.aiUsed, 18);
assert.equal((await fallback.json() as { textOnly: boolean }).textOnly, true);
await post('end', { sessionId: failedSession.sessionId }, access, failedVoice);
const budgetStore = new InMemoryCallDataStore();
const small = { globalChars: 200, accountChars: 160 };
const reservations = await Promise.all([
  useVoiceBudget(budgetStore, small, owner, 160, true),
  useVoiceBudget(budgetStore, small, stranger, 160, true),
]);
assert.equal(reservations.filter(Boolean).length, 1);
assert.equal(await useVoiceBudget(budgetStore, small, reservations[0] ? owner : stranger, 1, true), false);

// Maximum-length C1 session with independently synthesized maximum-sized audio on every turn.
const baseScenario = GUIDED_SCENARIOS[0]!;
GUIDED_SCENARIOS.push({ ...baseScenario, id: 'fixture-c1-size', level: 'C1' });
const maxAudio = 'data:audio/mpeg;base64,' + Buffer.alloc(MAX_CALL_AUDIO_BYTES, 1).toString('base64');
const longStore = new InMemoryCallDataStore();
const longEnt = new InMemoryEntitlementStore();
await longEnt.put(applyPayment(null, owner, Date.now(), 30));
let longVoices = 0;
const longCompleter: Completer = async messages => {
  if (messages[0]?.content.includes('independent assessor')) return JSON.stringify({ hits: [], repeat: false, farewell: false, keepOpen: true });
  const data = JSON.parse(messages.at(-1)!.content) as { ended?: boolean; dialogue?: unknown[] };
  return data.ended ? 'Thank you. Bye!' : `Could you explain a little more about point ${(data.dialogue?.length ?? 0) + 1}?`;
};
const longApp = aiCallRoutes(longEnt, longCompleter, async () => { longVoices++; return maxAudio; }, longStore, { globalChars: 30_000, accountChars: 30_000 });
const longStart = await post('start', { scenarioId: 'fixture-c1-size' }, access, longApp);
assert.equal(longStart.status, 200);
const longSession = await longStart.json() as { sessionId: string; maxTurns: number };
assert.equal(longSession.maxTurns, 12);
for (let turn = 1; turn <= longSession.maxTurns; turn++) {
  const response = await post('turn', { sessionId: longSession.sessionId, turnId: randomUUID(), text: `Can we discuss another option, number ${turn}?`, source: 'text' }, access, longApp);
  assert.equal(response.status, 200);
  const payload = await response.text();
  assert.ok(Buffer.byteLength(payload) < 2_000_000, `Gateway payload at turn ${turn} exceeds safe size`);
  const data = JSON.parse(payload) as { ended: boolean; transcript: { audioUrl: string }[] };
  assert.equal(data.transcript.length, turn);
  assert.equal(data.transcript.at(-1)?.audioUrl, maxAudio);
  assert.equal(data.ended, turn === longSession.maxTurns);
}
assert.equal(longVoices, 12);
const closed = await post('end', { sessionId: longSession.sessionId }, access, longApp);
assert.equal(closed.status, 200);
assert.ok(Buffer.byteLength(await closed.text()) < 2_000_000);
console.log('AI call: authentication, plan, cross-instance idempotency, refund, translation, prepaid review, deletion and voice budget passed.');
