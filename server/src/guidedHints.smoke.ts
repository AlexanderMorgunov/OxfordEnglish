import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { aiCallRoutes } from './routes/aiCall.js';
import { InMemoryEntitlementStore, applyPayment } from './entitlements.js';
import { signAccess } from './tokens.js';
import { InMemoryCallDataStore } from './ai-call/store.js';
import type { Completer } from './aiProvider.js';
import { GUIDED_SCENARIOS, getGuidedScenario, type GoalDefinition, type GuidedScenario } from './ai-call/guidedCatalog.js';
import { completePrivateCourseCatalog, COURSE_SCENARIOS, repeatableHint } from './ai-call/guidedCourseRemaining.js';
import { conversationSnapshot, farewellWords, initialConversation, isGuided, planGuidedTurn, chooseGuidedReply, type GuidedState } from './ai-call/guided.js';

function initial(scenario: GuidedScenario, extras = scenario.extras.map(goal => goal.id)): GuidedState {
  const state = initialConversation(scenario.id, extras);
  assert.ok(isGuided(state));
  return state;
}

function selectOnly(scenario: GuidedScenario, goal: GoalDefinition) {
  const state = initial(scenario);
  for (const other of [...scenario.goals, ...scenario.extras]) {
    if (other.id !== goal.id) state.evidence[other.id] = 'Previously completed';
  }
  return state;
}

let checked = 0;
let guarded = 0;
for (const scenario of GUIDED_SCENARIOS) {
  const goals = [...scenario.goals, ...scenario.extras];
  for (const goal of goals) {
    assert.ok(repeatableHint(goal.example), `${scenario.id}:${goal.id}`);
    const example = goal.example!;
    if (goal.evidence) assert.match(example, new RegExp(goal.evidence, 'i'), `${scenario.id}:${goal.id} should match its own criterion`);
    if (goal.hintContext) {
      guarded++;
      assert.ok(repeatableHint(goal.hintContext.fallback));
      const pending = selectOnly(scenario, goal);
      const before = conversationSnapshot(pending, [{ reply: "Just a moment, I'm checking." }]);
      assert.equal(before.nextHint?.example, goal.hintContext.fallback, scenario.id + ':' + goal.id);
      assert.equal(before.goalHints[goals.indexOf(goal)], goal.hintContext.fallback);
      const disclosures = goals.map(item => ({ reply: item.reply }));
      if (goal.hintContext.requires.every(pattern => disclosures.some(turn => new RegExp(pattern, 'i').test(turn.reply)))) {
        assert.equal(conversationSnapshot(pending, disclosures).nextHint?.example, example);
      }
    }
    if (scenario.id === 'leo-train') continue;
    const state = selectOnly(scenario, goal);
    const plan = planGuidedTurn(state, { hits: [{ id: goal.id, quote: example }], repeat: false, farewell: farewellWords.test(example) }, example, 'Previously discussed.');
    assert.ok(plan.state.evidence[goal.id], `${scenario.id}:${goal.id} actual example must satisfy deterministic checks`);
    checked++;
  }
  if (scenario.id === 'leo-train') continue;
  // A closing hint must never precede another available non-closing goal.
  for (const closing of goals.filter(goal => farewellWords.test(goal.example!))) {
    for (const other of goals.filter(goal => goal.id !== closing.id && !farewellWords.test(goal.example!))) {
      const state = selectOnly(scenario, closing);
      delete state.evidence[other.id];
      if ([...other.after ?? [], ...other.dependsOn ?? []].includes(closing.id)) continue;
      const snapshot = conversationSnapshot(state);
      const hint = snapshot.nextHint;
      assert.equal(snapshot.goalHints[snapshot.goals.indexOf(false)], hint?.example);
      assert.ok(hint && !farewellWords.test(hint.example), `${scenario.id}:${closing.id} before ${other.id}`);
    }
  }
}

// The examples that used to end calls early now advance their goal and leave both extras open.
for (const [id, goalId, heard] of [
  ['dan-bridge', 'time', 'We are meeting by the little bridge at six.'],
  ['tom-platform', 'meeting', 'Yes, platform five.'],
  ['tel-23-d03-free', 'confirm-final-time', 'Pickup is Tuesday at 4pm.'],
] as const) {
  const scenario = getGuidedScenario(id);
  if (!scenario) continue;
  const state = initial(scenario);
  for (const goal of scenario.goals) if (goal.id !== goalId) state.evidence[goal.id] = 'Completed';
  const hint = conversationSnapshot(state, [{ reply: heard }]).nextHint;
  assert.equal(hint?.example, scenario.goals.find(goal => goal.id === goalId)?.example);
  assert.ok(hint && !farewellWords.test(hint.example));
  const plan = planGuidedTurn(state, { hits: [{ id: goalId, quote: hint.example }], repeat: false, farewell: false }, hint.example, heard);
  assert.ok(plan.state.evidence[goalId]);
  assert.equal(plan.ended, false);
  assert.ok(conversationSnapshot(plan.state, [{ reply: heard }]).nextHint);
  assert.ok(scenario.extras.every(goal => !plan.state.evidence[goal.id]));
}

const numberCall = getGuidedScenario('tel-05-d01-free');
if (numberCall) {
  const state = initial(numberCall, []);
  const askNumber = planGuidedTurn(state, { hits: [{ id: 'ask-number', quote: 'Could you give me the phone number?' }], repeat: false, farewell: false }, 'Could you give me the phone number?');
  const askExtension = planGuidedTurn(askNumber.state, { hits: [{ id: 'ask-extension', quote: "What's the extension?" }], repeat: false, farewell: false }, "What's the extension?", "I'm looking for it.");
  assert.equal(chooseGuidedReply("Let me check the phone number.", askNumber), askNumber.fallback);
  assert.equal(chooseGuidedReply("I'm looking for the extension.", askExtension), askExtension.fallback);
  const vague = [{ reply: 'Let me check the phone number.' }, { reply: "I'm looking for the extension." }];
  const withoutFacts = conversationSnapshot(askExtension.state, vague);
  assert.equal(withoutFacts.nextHint?.example, 'Could you give me the full phone number and extension, please?');
  assert.doesNotMatch(withoutFacts.goalHints.join(' '), /0388|double eight|fourteen/i);
  const partial = [...vague, { reply: "It's 555-0388." }];
  assert.equal(conversationSnapshot(askExtension.state, partial).nextHint?.example, withoutFacts.nextHint?.example);
  const full = [...partial, { reply: 'The extension is fourteen.' }];
  assert.match(conversationSnapshot(askExtension.state, full).nextHint!.example, /double eight.*fourteen/i);
  assert.match(conversationSnapshot(askExtension.state, [{ reply: 'Five five five, oh three eight eight, extension 14.' }]).nextHint!.example, /double eight.*fourteen/i);
  assert.equal(conversationSnapshot(askExtension.state, vague).nextHint?.example, withoutFacts.nextHint?.example, 'replaying a prior turn must not disclose subsequent information');
}

const supplier = getGuidedScenario('tel-26-d01-free');
if (supplier) {
  const first = initial(supplier, []);
  first.evidence['state-need'] = 'We need fifty-five.';
  assert.equal(conversationSnapshot(first, [{ reply: 'Let me check what I can do.' }]).nextHint?.example, 'Is there another delivery option within my budget?');
  first.evidence['ask-alternatives'] = 'Any other option?';
  const vague = conversationSnapshot(first, [{ reply: 'I can check with transport.' }]);
  assert.doesNotMatch(vague.goalHints.join(' '), /fifteen (?:pounds )?extra|midday tomorrow/i);
  const onOffer = conversationSnapshot(first, [{ reply: 'I could do fifty-five on Friday and the last five on Monday, for fifteen extra — if you confirm by midday tomorrow.' }]);
  assert.match(onOffer.nextHint!.example, /fifteen pounds extra/);
}

const c1 = getGuidedScenario('tel-29-d02-free');
if (c1) {
  const snapshot = conversationSnapshot(initial(c1, []));
  assert.doesNotMatch(JSON.stringify(snapshot.goalHints), /two weeks/i);
  assert.match(snapshot.nextHint!.example, /how much testing time/i);
}
const meeting = getGuidedScenario('tel-10-d02-free');
if (meeting) {
  const hint = conversationSnapshot(initial(meeting, [])).nextHint!;
  assert.match(hint.example, /Hi Max/i);
  assert.doesNotMatch(hint.example, /Hi Dan|it's Max/i);
}
const receptionist = getGuidedScenario('tel-15-d02-free');
if (receptionist) {
  assert.equal(receptionist.peer, 'Leo');
  assert.match(receptionist.peerFacts, /You are Leo/i);
  assert.match(conversationSnapshot(initial(receptionist, [])).nextHint!.example, /Hi Leo/i);
}
const movedDesk = getGuidedScenario('tel-19-d01-free');
if (movedDesk) {
  const transition = movedDesk.goals.find(goal => goal.id === 'transition-to-meeting')!;
  const hint = conversationSnapshot(selectOnly(movedDesk, transition)).nextHint!;
  assert.match(hint.example, /Tuesday at ten/i);
  assert.match(hint.example, /calendar invite/i);
  assert.match(hint.example, /prepare the agenda/i);
}

if (COURSE_SCENARIOS.length) {
  assert.equal(completePrivateCourseCatalog(COURSE_SCENARIOS), true);
  const stale = COURSE_SCENARIOS.map(scenario => ({ ...scenario, goals: scenario.goals.map(goal => ({ ...goal, example: undefined })) }));
  assert.equal(completePrivateCourseCatalog(stale), false);
}
console.log(`Guided hints: ${checked} actual examples checked, ${guarded} disclosure guards, closing priority and stale catalog verified.`);

if (numberCall) {
  const owner = 'hint-history-smoke';
  const ent = new InMemoryEntitlementStore();
  await ent.put(applyPayment(null, owner, Date.now(), 30));
  const token = (await signAccess(owner, 'device')).token;
  const completer: Completer = async messages => {
    const system = messages[0]?.content ?? '';
    if (system.includes('independent assessor')) {
      const data = JSON.parse(messages.at(-1)!.content) as { learnerMessage: string };
      const id = data.learnerMessage.includes('extension') ? 'ask-extension' : 'ask-number';
      return JSON.stringify({ hits: [{ id, quote: data.learnerMessage }], repeat: false, farewell: false, keepOpen: true });
    }
    return "I'm checking the details.";
  };
  const app = aiCallRoutes(ent, completer, async () => { throw Error('No voice in text mode'); }, new InMemoryCallDataStore(), { globalChars: 1000, accountChars: 1000 });
  const post = async (action: string, body: object) => {
    const response = await app.request('/v1/ai-call/' + action, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body),
    });
    assert.equal(response.status, 200, action + ': ' + await response.clone().text());
    return await response.json() as { sessionId: string; nextHint?: { example: string }; goalHints: string[]; transcript: { reply: string }[] };
  };
  const started = await post('start', { scenarioId: numberCall.id, textOnly: true });
  assert.doesNotMatch(started.goalHints[2]!, /double eight|fourteen/i);
  const firstInput = { sessionId: started.sessionId, turnId: randomUUID(), text: 'Could you give me the phone number?', source: 'text' };
  const first = await post('turn', firstInput);
  assert.match(first.transcript[0]!.reply, /five five five/i);
  assert.doesNotMatch(first.goalHints[2]!, /double eight|fourteen/i);
  const second = await post('turn', { ...firstInput, turnId: randomUUID(), text: "What's the extension?" });
  assert.match(second.transcript[1]!.reply, /fourteen/i);
  assert.match(second.nextHint!.example, /double eight.*fourteen/i);
  const replay = await post('turn', firstInput);
  assert.deepEqual(replay.transcript, first.transcript);
  assert.deepEqual(replay.goalHints, first.goalHints);
  assert.deepEqual(replay.nextHint, first.nextHint);
  console.log('HTTP hint snapshots use only the transcript available at that turn.');
}
