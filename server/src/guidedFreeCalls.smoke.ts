import assert from 'node:assert/strict';
import { initialConversation, isGuided, planGuidedTurn, conversationSnapshot, conversationTurnLimit, chooseGuidedReply, type GuidedIntentData } from './ai-call/guided.js';
import { GUIDED_SCENARIOS } from './ai-call/guidedCatalog.js';
import { callModels } from './ai-call/models.js';

const noHit: GuidedIntentData = { hits: [], repeat: false, farewell: false };
const signal = AbortSignal.timeout(30000);
for (const scenario of GUIDED_SCENARIOS) {
  const state = initialConversation(scenario.id, []);
  assert.ok(isGuided(state));
  assert.ok(scenario.peerFacts.trim().length > 20, scenario.id);
  const plan = planGuidedTurn(state, noHit, 'Hello.');
  let request: Record<string, unknown> = {};
  const model = callModels(async messages => {
    request = JSON.parse(messages.at(-1)!.content);
    return 'Hello!';
  });
  await model.expressGuided('Hello.', plan, [], signal);
  assert.equal(request.ownRoleAndKnowledge, scenario.peerFacts, scenario.id + ': peer role must be passed');
  assert.ok(!Object.values(request).includes(scenario.facts), scenario.id + ': evaluator role leaked');
  assert.ok(!Object.values(request).includes(scenario.briefEn), scenario.id + ': learner brief leaked');
  assert.ok(!Object.values(request).includes(scenario.outcome), scenario.id + ': expected outcome leaked');
}
const ben = initialConversation('ben-interview', []);
assert.equal(conversationSnapshot(ben).nextHint?.example, 'Hi, Ben! How did your interview go?');
const leo = initialConversation('leo-train', []);
assert.ok(isGuided(leo));
assert.equal(conversationSnapshot(leo).nextHint?.example, "Hi, Leo! I'm at work until six. When can we talk?");
const greeting = planGuidedTurn(leo, noHit, 'hello hello Leo my name is Paulina');
assert.deepEqual(conversationSnapshot(greeting.state).goals, [false, false, false]);
assert.equal(greeting.ended, false);
const premature = planGuidedTurn(greeting.state, { ...noHit, resolution: 'ok' }, 'ok', greeting.fallback);
assert.equal(premature.ended, false);
console.log('Free call boundaries and greeting/acceptance regression passed.');

function leoTurn(previous: ReturnType<typeof initialConversation>, text: string, callback: GuidedIntentData['callback'], lastReply?: string, options: Partial<GuidedIntentData> = {}) {
  assert.ok(isGuided(previous));
  return planGuidedTurn(previous, { ...noHit, callback, ...options }, text, lastReply);
}
const cb = (timeIntent: NonNullable<GuidedIntentData['callback']>['timeIntent'], time: number | null, callerIntent: NonNullable<GuidedIntentData['callback']>['callerIntent'] = 'none', timeQuote?: string, callerQuote?: string) =>
  ({ timeIntent, time, callerIntent, timeQuote, callerQuote });
const open = leoTurn(leo, 'Hello Leo, my name is Paulina.', cb('none', null));
assert.equal(open.state.callback?.offeredTime, 1020);
assert.match(conversationSnapshot(open.state).nextHint!.example, /work at five/i);
assert.equal(open.state.callback?.agreedTime, null);
assert.doesNotMatch(open.fallback, /busy until six|you work|seven/i);
assert.equal(chooseGuidedReply("Great, I'll call you at five.", open), open.fallback, 'a proposal must not sound confirmed');
const acceptedFive = leoTurn(open.state, 'ok', cb('accept', null, 'none', 'ok'), open.fallback);
assert.equal(acceptedFive.state.callback?.agreedTime, 1020);
assert.equal(acceptedFive.state.callback?.caller, null);
assert.equal(acceptedFive.ended, false);
assert.deepEqual(conversationSnapshot(acceptedFive.state).goals, [false, false, false]);
assert.match(acceptedFive.fallback, /Shall I call you/);
const fiveCaller = leoTurn(acceptedFive.state, "Yes, please call me.", cb('none', null, 'peer', undefined, 'please call me'), acceptedFive.fallback);
assert.equal(fiveCaller.ended, true);
assert.equal(conversationSnapshot(fiveCaller.state).outcome, '17:00 · Лео позвонит вам');
assert.deepEqual(conversationSnapshot(fiveCaller.state).goals, [false, false, false]);
assert.doesNotMatch(fiveCaller.fallback, /seven|wait for your call/i);
const busy = leoTurn(open.state, "I work until six.", cb('reject', null, 'none', 'I work until six'), open.fallback);
assert.equal(busy.state.callback?.offeredTime, 1140);
assert.equal(busy.state.callback?.agreedTime, null);
assert.deepEqual(conversationSnapshot(busy.state).goals, [true, false, false]);
assert.match(busy.fallback, /seven/i);
assert.equal(conversationSnapshot(busy.state).nextHint?.example, "Seven works for me.");
const seven = leoTurn(busy.state, "Seven is fine and I'll call you.", cb('accept', null, 'learner', 'Seven is fine', "I'll call you"), busy.fallback);
assert.deepEqual(conversationSnapshot(seven.state).goals, [true, true, true]);
assert.equal(seven.ended, true);
assert.equal(conversationSnapshot(seven.state).outcome, '19:00 · вы позвоните Лео');
const direct = leoTurn(leo, 'Can we speak at seven? Can you call me?', cb('propose', 1140, 'peer', 'Can we speak at seven?', 'Can you call me?'));
assert.equal(conversationSnapshot(direct.state).outcome, '19:00 · Лео позвонит вам');
assert.deepEqual(conversationSnapshot(direct.state).goals, [false, true, false]);
const impossible = leoTurn(open.state, 'Could we talk at eight?', cb('propose', 1200, 'none', 'Could we talk at eight?'), open.fallback);
assert.equal(impossible.state.callback?.agreedTime, null);
assert.match(impossible.fallback, /not free/);
const neither = leoTurn(open.state, 'Neither five nor seven works for me, sorry.', { ...cb('reject', 1020, 'none', 'Neither five nor seven works for me, sorry.'), rejectedTimes: [1020, 1140] }, open.fallback);
assert.equal(neither.state.callback?.agreedTime, null);
assert.equal(neither.state.callback?.offeredTime, null);
assert.match(neither.fallback, /Neither of those times/);
const ambiguous = leoTurn(open.state, 'Maybe five or seven, I am not sure.', cb('unclear', null, 'none', 'Maybe five or seven'), open.fallback);
assert.equal(ambiguous.ended, false);
assert.equal(ambiguous.state.callback?.agreedTime, null);
const fake = leoTurn(leo, 'Hello!', cb('propose', 1140, 'learner', 'I can call you at seven', 'I can call you'), undefined);
assert.equal(fake.state.callback?.agreedTime, null);
assert.equal(fake.state.callback?.caller, null);
const repeat = leoTurn(open.state, 'Could you repeat that?', cb('none', null), open.fallback, { repeat: true });
assert.equal(repeat.repeat, true);
assert.equal(repeat.fallback, open.fallback);
const followUp = leoTurn(busy.state, "Seven is fine, I'll call you. Did you catch the train?", cb('accept', null, 'learner', 'Seven is fine', "I'll call you"), busy.fallback, { hits: [{ id: 'leo-train-train', quote: 'Did you catch the train?' }], keepOpen: true });
assert.equal(followUp.ended, false);
assert.match(followUp.fallback, /Just in time/i);
const bye = leoTurn(followUp.state, 'Bye!', cb('none', null), followUp.fallback, { farewell: true });
assert.equal(bye.ended, true);
assert.equal(conversationSnapshot(bye.state).outcome, '19:00 · вы позвоните Лео');

// Free exchanges with learner-owned information across different roles.
const privateCases = [
  { id: 'tel-06-d03-free', secret: 'town_room@example.com', prompt: 'Hello, I need to update my details.' },
  { id: 'tel-09-d01-free', secret: '555 0173', prompt: 'Hello, I would like to leave a message.' },
  { id: 'tel-17-d01-free', secret: 'steady green power light', prompt: 'Hi, my internet is not working.' },
  { id: 'tel-20-d02-free', secret: 'old posters', prompt: 'Hello, I am calling about my order.' },
  { id: 'tel-24-d01-free', secret: '£240', prompt: 'Hi. Can we discuss this order?' },
];
const privateCatalogPresent = GUIDED_SCENARIOS.some(item => item.id.startsWith('tel-05-'));
for (const item of privateCatalogPresent ? privateCases : []) {
  const state = initialConversation(item.id, []);
  assert.ok(isGuided(state));
  let body: Record<string, unknown> = {};
  const models = callModels(async messages => {
    body = JSON.parse(messages.at(-1)!.content);
    return 'Sure, how can I help?';
  });
  await models.expressGuided(item.prompt, planGuidedTurn(state, noHit, item.prompt), [], signal);
  assert.ok(!JSON.stringify(body).includes(item.secret), item.id);
  assert.deepEqual(Object.keys(body).sort(), ['character','dialogue','ended','learnerMessage','level','ownRoleAndKnowledge'].sort());
}
if (!privateCatalogPresent) console.log('Private scenario probes are checked with the private release catalog.');
console.log('Callback alternatives, explicit caller, ambiguous/invalid times, evidence, repeats, follow-up and cross-scenario private-role checks passed.');

for (const scenario of GUIDED_SCENARIOS.filter(item => item.level === 'C1')) {
  let state = initialConversation(scenario.id, []);
  assert.ok(isGuided(state));
  assert.equal(conversationTurnLimit(state), 12);
  let previousReply: string | undefined;
  for (let turn = 1; turn <= 12; turn++) {
    const plan = planGuidedTurn(state, noHit, 'Could you tell me a little more?', previousReply);
    assert.equal(plan.ended, turn === 12, scenario.id);
    state = plan.state;
    previousReply = plan.fallback;
  }
}
