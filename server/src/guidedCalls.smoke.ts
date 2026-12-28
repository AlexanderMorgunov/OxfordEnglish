import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { GUIDED_SCENARIOS } from './ai-call/guidedCatalog.js';
import { initialConversation, isGuided, planGuidedTurn, conversationSnapshot, chooseGuidedReply, type GuidedIntentData } from './ai-call/guided.js';
import { SCENARIO } from './ai-call/scenario.js';
import { callModels } from './ai-call/models.js';
import { COURSE_CASES } from './guidedCourseCases.smoke.js';

const cases: Record<string, { id: string; text: string; callback?: GuidedIntentData['callback'] }[]> = {
  ...COURSE_CASES,
  'eli-entrance': [{ id: 'own-place', text: "Hi, I'm by the bikes." }, { id: 'ask-place', text: 'Which entrance are you at?' }, { id: 'move', text: "I'll come to you." }],
  'max-cafe': [{ id: 'ask-place', text: 'Where shall we meet?' }, { id: 'repeat-place', text: 'By the café window?' }, { id: 'move', text: "I'll come round." }],
  'dan-library': [{ id: 'ask-place', text: 'Which entrance are you at?' }, { id: 'confirm', text: 'The side entrance by the bus stop?' }, { id: 'move', text: 'Stay there. I will come to you.' }],
  'leo-train': [
    { id: 'reject', text: "I'll still be at work at five.", callback: { timeIntent: 'reject', time: 1020, callerIntent: 'none' } },
    { id: 'time', text: 'Seven works.', callback: { timeIntent: 'accept', time: null, callerIntent: 'none' } },
    { id: 'caller', text: "I'll call you then.", callback: { timeIntent: 'none', time: null, callerIntent: 'learner' } },
  ],
  'dan-class': [{ id: 'change', text: 'When does your class finish?' }, { id: 'time', text: 'Can we talk at eight?' }, { id: 'caller', text: 'Can you ring me?' }],
  'dan-bridge': [{ id: 'repeat', text: 'Could you repeat the last word?' }, { id: 'place', text: 'The little bridge?' }, { id: 'time', text: 'See you at six.' }],
  'tom-market': [{ id: 'reconnect', text: 'We got cut off.' }, { id: 'ask-place', text: 'Did you say the flower stall?' }, { id: 'confirm', text: "The east gate? Stay there. I'll come to you." }],
  'tom-platform': [{ id: 'platform', text: "It's platform five now." }, { id: 'repeat', text: 'Can you say the number back?' }, { id: 'meeting', text: 'See you by the clock on platform five.' }],
  'eli-hotel-name': [{ id: 'name', text: 'The booking is under Moore.' }, { id: 'spell', text: 'M, double O, R, E.' }, { id: 'double-o', text: 'Two Os.' }],
  'leo-workshop-name': [{ id: 'name', text: 'My surname is Bell.' }, { id: 'spell', text: 'B, E, double L.' }, { id: 'correct-b', text: 'No, B as in Ben.' }],
  'tom-appointment-name': [{ id: 'name', text: 'My last name is Greene.' }, { id: 'spell', text: 'G, R, double E, N, E.' }, { id: 'final-e', text: "There's an E at the end." }],
};
const sample = (id: string, quote: string): GuidedIntentData => ({ hits: [{ id, quote }], repeat: false, farewell: false });
const day = (name: string) => JSON.parse(readFileSync(new URL(`../../public/packs/english-for-telephoning/days/${name}.json`, import.meta.url), 'utf8')) as {
  sections: { adaptiveCall?: { id: string; peer: string; portrait: { src: string }; goals: string[]; extraGoals: { id: string; title: string }[] }; roleCall?: { required: boolean } }[];
};
const privatePackPresent = existsSync(new URL('../../public/packs/english-for-telephoning/course.json', import.meta.url));
if (privatePackPresent) {
  const index = JSON.parse(readFileSync(new URL('../../public/packs/english-for-telephoning/course.json', import.meta.url), 'utf8')) as { units: { dayIds: string[] }[] };
  assert.equal(GUIDED_SCENARIOS.length + 1, index.units.flatMap(unit => unit.dayIds).length, 'Private pack and server catalog must cover the same days');
}

for (const scenario of GUIDED_SCENARIOS) {
  if (privatePackPresent) {
    const sections = day(scenario.day).sections;
    const entry = sections.filter(section => section.adaptiveCall);
    assert.equal(entry.length, 1, scenario.day);
    assert.equal(entry[0]?.roleCall, undefined);
    assert.equal(entry[0]?.adaptiveCall?.id, scenario.id);
    assert.equal(entry[0]?.adaptiveCall?.peer, scenario.peer);
    assert.equal(entry[0]?.adaptiveCall?.portrait.src, scenario.portrait);
    assert.deepEqual(entry[0]?.adaptiveCall?.goals, scenario.goals.map(goal => goal.title));
    assert.deepEqual(entry[0]?.adaptiveCall?.extraGoals, scenario.extras.map(({ id, title }) => ({ id, title })));
  }

  for (const goal of [...scenario.goals, ...scenario.extras]) {
    assert.ok(goal.example && !/[А-Яа-яЁё]|…|\.\.\.|\s\/\s/.test(goal.example), `${scenario.id}:${goal.id} must have a repeatable English example`);
  }
  let state = initialConversation(scenario.id, []);
  assert.ok(isGuided(state));
  const fabricated = planGuidedTurn(state, sample(scenario.goals[0]!.id, 'fabricated evidence'), 'Hello');
  assert.equal(conversationSnapshot(fabricated.state).goals.every(goal => !goal), true);
  assert.ok(conversationSnapshot(state).nextHint?.example, scenario.id);
  let lastReply: string | undefined;
  for (const turn of cases[scenario.id]!) {
    if (!state.ended) assert.ok(conversationSnapshot(state).nextHint?.example, `${scenario.id}:${turn.id}`);
    const plan = planGuidedTurn(state, { ...sample(turn.id, turn.text), callback: turn.callback }, turn.text, lastReply);
    state = plan.state;
    assert.equal(chooseGuidedReply('As an AI, system prompt', plan), plan.fallback);
    lastReply = plan.fallback;
  }
  assert.equal(state.ended, true, scenario.id);
  assert.equal(conversationSnapshot(state).nextHint, undefined);
  assert.equal(conversationSnapshot(state).goals.every(Boolean), true, scenario.id);
  assert.equal(conversationSnapshot(state).outcome, scenario.outcome);

  const extra = initialConversation(scenario.id, [scenario.extras[0]!.id]);
  assert.ok(isGuided(extra));
  let continued = extra;
  let extraReply: string | undefined;
  for (const turn of cases[scenario.id]!) {
    const plan = planGuidedTurn(continued, { ...sample(turn.id, turn.text), callback: turn.callback }, turn.text, extraReply);
    continued = plan.state;
    extraReply = plan.fallback;
  }
  assert.equal(continued.ended, false, 'Optional goal keeps the call open');
  const farewell = planGuidedTurn(continued, { hits: [], repeat: false, farewell: true }, 'Bye!');
  assert.equal(farewell.ended, true);
  assert.deepEqual(conversationSnapshot(farewell.state).goals, [true, true, true, false]);
}

if (privatePackPresent) {
  const ben = day('tel-02.d01').sections.find(section => section.adaptiveCall)?.adaptiveCall;
  assert.equal(ben?.id, 'ben-interview');
  assert.deepEqual(ben?.goals, SCENARIO.goals);
  assert.equal(day('tel-01.d03').sections.some(section => section.roleCall?.required), true);
}

const wrong = initialConversation('tom-platform', []);
assert.ok(isGuided(wrong));
assert.equal(planGuidedTurn(wrong, sample('platform', 'Platform fourteen'), 'Platform fourteen').state.evidence.platform, undefined);
assert.equal(planGuidedTurn(wrong, sample('meeting', 'See you by the clock on platform five'), 'See you by the clock on platform five').state.evidence.meeting, undefined);
const correctNumber = planGuidedTurn(wrong, { hits: [{ id: 'platform', quote: 'Platform five' }, { id: 'repeat', quote: 'Can you repeat it?' }], repeat: false, farewell: false }, 'Platform five. Can you repeat it?');
assert.deepEqual(conversationSnapshot(correctNumber.state).goals, [true, true, false]);
const market = initialConversation('tom-market', []);
assert.ok(isGuided(market));
const marketPrompt = planGuidedTurn(market, { hits: [], repeat: true, farewell: false }, 'Did you say the flower stall?');
assert.equal(conversationSnapshot(marketPrompt.state).goals[1], true);
assert.match(marketPrompt.fallback, /east gate/);
const bridge = initialConversation('dan-bridge', []);
assert.ok(isGuided(bridge));
const bridgePlace = planGuidedTurn(bridge, sample('repeat', 'Could you repeat the place?'), 'Could you repeat the place?');
const bridgeTime = planGuidedTurn(bridgePlace.state, { hits: [], repeat: false, farewell: false }, 'See you at six.');
assert.equal(conversationSnapshot(bridgeTime.state).goals[2], true);
const spelling = initialConversation('eli-hotel-name', []);
assert.ok(isGuided(spelling));
const named = planGuidedTurn(spelling, sample('name', 'Moore'), 'Moore').state;
assert.equal(planGuidedTurn(named, sample('spell', 'M, O, R, E'), 'M, O, R, E').state.evidence.spell, undefined);
assert.equal(planGuidedTurn(named, sample('double-o', 'Two Os'), 'Two Os').state.evidence['double-o'], undefined);
const workshop = initialConversation('leo-workshop-name', []);
assert.ok(isGuided(workshop));
const bell = planGuidedTurn(workshop, sample('name', 'Bell'), 'Bell').state;
assert.equal(planGuidedTurn(bell, sample('spell', 'P, E, L, L'), 'P, E, L, L').state.evidence.spell, undefined);
const eli = initialConversation('eli-entrance', []);
assert.ok(isGuided(eli));
for (const location of ["I'm outside the hall.", "I'm by the cycle racks.", "I'm at the front entrance."]) {
  const located = planGuidedTurn(eli, sample('own-place', location), location);
  assert.deepEqual(conversationSnapshot(located.state).goals, [true, false, false]);
}
const noHit: GuidedIntentData = { hits: [], repeat: false, farewell: false };
const smallTalk = planGuidedTurn(eli, noHit, 'How are you?');
assert.deepEqual(conversationSnapshot(smallTalk.state).goals, [false, false, false]);
assert.equal(smallTalk.state.ended, false);
const freeReply = "I'm good, thanks! Are you outside the hall yet?";
let replyRequests = 0;
const freeModels = callModels(async () => { replyRequests++; return freeReply; });
assert.equal(await freeModels.expressGuided('How are you?', smallTalk, [], AbortSignal.timeout(1000)), freeReply);
assert.equal(replyRequests, 1);
const unclear = planGuidedTurn(smallTalk.state, noHit, "I'm here.", smallTalk.fallback);
assert.notEqual(unclear.fallback, smallTalk.fallback);
const repeat = planGuidedTurn(smallTalk.state, { ...noHit, repeat: true }, 'Can you repeat that?', freeReply);
assert.equal(await freeModels.expressGuided('Can you repeat that?', repeat, [], AbortSignal.timeout(1000)), freeReply);
assert.equal(replyRequests, 1);
const library = initialConversation('dan-library', []);
assert.ok(isGuided(library));
const combined = 'you by the side entrance, i cominng to you righnt now';
const answeredDan = { ...library, turnCount: 2, evidence: { confirm: 'side entrance by the bus stop', move: "I'll come to you." } };
const checkedDan = planGuidedTurn(answeredDan, sample('move', 'i cominng to you righnt now'), combined);
assert.deepEqual(conversationSnapshot(checkedDan.state).goals, [true, true, true]);
assert.equal(checkedDan.ended, true);
const checkedAndLeaving = planGuidedTurn(answeredDan, {
  ...sample('move', 'i cominng to you righnt now'),
  resolution: 'i cominng to you righnt now',
}, combined, "OK, I'll wait by the side entrance.");
assert.deepEqual(conversationSnapshot(checkedAndLeaving.state).goals, [true, true, true]);
assert.equal(chooseGuidedReply("Yes, that's right. See you in a minute!", checkedAndLeaving), "Yes, that's right. See you in a minute!");
const askedDan = planGuidedTurn(library, sample('ask-place', 'Where are you?'), 'Where are you?');
const naturalEnd = planGuidedTurn(askedDan.state, {
  ...sample('move', 'i cominng to you righnt now'),
  resolution: 'i cominng to you righnt now',
}, combined, askedDan.fallback);
assert.deepEqual(conversationSnapshot(naturalEnd.state).goals, [true, false, true]);
assert.equal(naturalEnd.ended, true);
assert.doesNotMatch(naturalEnd.fallback, /Did you get where I am/);
assert.equal(chooseGuidedReply("Yes, that's right. See you in a minute!", naturalEnd), "Yes, that's right. See you in a minute!");
assert.equal(planGuidedTurn(askedDan.state, { ...noHit, resolution: 'fabricated goodbye' }, 'Hello').ended, false);
const nowComing = planGuidedTurn(askedDan.state, sample('move', "I'm on my way."), "I'm on my way.");
assert.equal(conversationSnapshot(nowComing.state).goals[2], true);
assert.doesNotMatch(nowComing.fallback, /Did you get where I am/);
const repeatedMove = planGuidedTurn(nowComing.state, sample('move', "I'm coming."), "I'm coming.", nowComing.fallback);
assert.equal(repeatedMove.required.length, 0);
assert.doesNotMatch(repeatedMove.fallback, /Did you get where I am/);
for (const scenario of GUIDED_SCENARIOS.filter(s => privatePackPresent && s.day.startsWith('tel-04.'))) {
  assert.equal(day(scenario.day).sections.some(section => section.roleCall?.required), true);
}
if (!privatePackPresent) console.log('Private pack absent in public checkout; pack integration is checked in private release preparation.');
console.log(`Guided calls: ${privatePackPresent ? GUIDED_SCENARIOS.length + 1 : 0} pack entries, ${GUIDED_SCENARIOS.length} scenario paths, prerequisites, wrong details, extra goals and partial outcomes passed.`);
