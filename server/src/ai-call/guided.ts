import { z } from 'zod';
import { findEvidence } from './review.js';
import { MAX_TURNS, SCENARIO, initialState, publicState, type CallState } from './scenario.js';
import { getGuidedScenario, type GuidedScenario, type GoalDefinition } from './guidedCatalog.js';
import { planLeoCallback } from './leoCallback.js';

export const GuidedIntent = z.object({
  hits: z.array(z.object({ id: z.string().max(60), quote: z.string().max(320) })).max(8),
  repeat: z.boolean(), farewell: z.boolean(),
  resolution: z.string().min(1).max(320).nullable().optional(),
  keepOpen: z.boolean().optional(),
  callback: z.object({
    timeIntent: z.enum(['none', 'ask', 'propose', 'accept', 'reject', 'unclear']),
    time: z.number().int().min(0).max(1439).nullable(),
    callerIntent: z.enum(['none', 'learner', 'peer', 'accept', 'unclear']),
    rejectedTimes: z.array(z.number().int().min(0).max(1439)).max(8).optional(),
    timeQuote: z.string().max(320).nullable().optional(),
    callerQuote: z.string().max(320).nullable().optional(),
  }).optional(),
});
export type GuidedIntentData = z.infer<typeof GuidedIntent>;
export type CallbackState = { offeredTime: number | null; agreedTime: number | null; offeredCaller: 'learner' | 'peer' | null; caller: 'learner' | 'peer' | null; declinedTimes: number[] };
export type GuidedState = { scenarioId: string; evidence: Record<string, string>; extraGoals: string[]; turnCount: number; ended: boolean; callback?: CallbackState };
export type ConversationState = CallState | GuidedState;
export type GuidedPlan = { state: GuidedState; fallback: string; factualReply?: string; required: string[]; ended: boolean; repeat: boolean; priorReply?: string; replyContext?: string };
export const isGuided = (state: ConversationState): state is GuidedState => 'scenarioId' in state;

export function scenarioFor(state: GuidedState): GuidedScenario {
  const scenario = getGuidedScenario(state.scenarioId);
  if (!scenario) throw Error('Unknown scenario');
  return scenario;
}

export function conversationTurnLimit(state: ConversationState): number {
  return isGuided(state) && scenarioFor(state).level === 'C1' ? 12 : MAX_TURNS;
}

export function initialConversation(id: string, extras: string[]): ConversationState {
  if (id === 'ben-interview') return initialState(extras);
  const scenario = getGuidedScenario(id);
  if (!scenario) throw Error('Unknown scenario');
  return { scenarioId: scenario.id, evidence: {}, extraGoals: scenario.extras.filter(goal => extras.includes(goal.id)).map(goal => goal.id), turnCount: 0, ended: false,
    ...(scenario.id === 'leo-train' ? { callback: { offeredTime: null, agreedTime: null, offeredCaller: null, caller: null, declinedTimes: [] } } : {}) };
}

export function allowedExtras(id: string): string[] | undefined {
  return id === 'ben-interview' ? SCENARIO.extraGoals.map(goal => goal.id) : getGuidedScenario(id)?.extras.map(goal => goal.id);
}

function selectedGoals(state: GuidedState) {
  const scenario = scenarioFor(state);
  return [...scenario.goals, ...scenario.extras.filter(goal => state.extraGoals.includes(goal.id))];
}

type PeerHistory = readonly { reply: string }[];

function hintForGoal(goal: GoalDefinition, history: PeerHistory) {
  const context = goal.hintContext;
  if (context && !context.requires.every(pattern =>
    history.some(turn => new RegExp(pattern, 'i').test(turn.reply)))) return { goal: 'Уточнить детали у собеседника', example: context.fallback };
  return goal.example ? { goal: goal.title, example: goal.example } : undefined;
}

function nextGuidedHint(state: GuidedState, goals: ReturnType<typeof selectedGoals>, history: PeerHistory) {
  if (state.ended) return undefined;
  const eligible = goals.filter(goal => !state.evidence[goal.id] &&
    [...goal.after ?? [], ...goal.dependsOn ?? []].every(id => Boolean(state.evidence[id])));
  const goal = eligible.find(goal => !farewellWords.test(hintForGoal(goal, history)?.example ?? '')) ?? eligible[0];
  if (!goal) return goals.every(goal => Boolean(state.evidence[goal.id]))
    ? { goal: 'Завершить разговор', example: 'Thanks for your help. Talk to you later!' }
    : { goal: 'Уточнить детали', example: 'Could you repeat that, please?' };
  if (state.scenarioId === 'leo-train' && state.callback) {
    const { offeredTime, agreedTime } = state.callback;
    if (goal.id === 'reject' && offeredTime === null && agreedTime === null) {
      return { goal: goal.title, example: "Hi, Leo! I'm at work until six. When can we talk?" };
    }
    if (goal.id === 'reject' && (offeredTime === 19 * 60 || agreedTime === 19 * 60)) {
      return { goal: goal.title, example: "I'm busy at five, but seven works for me." };
    }
    if (goal.id === 'time' && offeredTime === 19 * 60) {
      return { goal: goal.title, example: "Seven works for me." };
    }
  }
  return hintForGoal(goal, history);
}

export function conversationSnapshot(state: ConversationState, history: PeerHistory = []) {
  if (!isGuided(state)) return { ...publicState(state), scenarioId: 'ben-interview', outcome: null as string | null };
  const scenario = scenarioFor(state);
  const selected = selectedGoals(state);
  const goals = selected.map(goal => Boolean(state.evidence[goal.id]));
  const nextHint = nextGuidedHint(state, selected, history);
  const goalHints = selected.map(goal => hintForGoal(goal, history)?.example ?? goal.hint);
  // Older clients display the hint at the first unfinished index.
  const firstUnfinished = goals.indexOf(false);
  if (nextHint && firstUnfinished >= 0) goalHints[firstUnfinished] = nextHint.example;
  return { scenarioId: state.scenarioId, goals,
    turns: state.turnCount, ended: state.ended, goalsText: selected.map(goal => goal.title), goalHints,
    nextHint, mainGoalCount: scenario.goals.length, extraGoals: state.extraGoals, agreement: null,
    outcome: state.callback?.agreedTime != null && state.callback.caller
      ? `${String(Math.floor(state.callback.agreedTime / 60)).padStart(2, '0')}:${String(state.callback.agreedTime % 60).padStart(2, '0')} · ${state.callback.caller === 'learner' ? 'вы позвоните Лео' : 'Лео позвонит вам'}`
      : scenario.goals.every(goal => Boolean(state.evidence[goal.id])) && !state.callback ? scenario.outcome : null };
}

export const farewellWords = /\b(?:bye|goodbye|see you|speak (?:to you )?(?:later|soon)|talk (?:to you )?(?:later|soon)|got to go|have to go|that['’]s (?:all|everything)|that is all)\b/i;
const simpleAcceptance = /^(?:\s*(?:yes|yeah|yep|ok(?:ay)?|sure|right|fine|great|thanks|thank you)[,!.?\s]*)+$/i;
const greetingOnly = /^(?:\s*(?:hi|hello|hey|good morning|good afternoon|good evening)[,!.?\s]*)+$/i;

function explicitResolution(intent: GuidedIntentData, text: string, lastReply?: string) {
  return Boolean(lastReply && intent.resolution && findEvidence(text, intent.resolution) &&
    !simpleAcceptance.test(text) && !greetingOnly.test(text) && !intent.keepOpen);
}

export function planGuidedTurn(previous: GuidedState, intent: GuidedIntentData, text: string, lastReply?: string): GuidedPlan {
  const scenario = scenarioFor(previous);
  if (previous.scenarioId === 'leo-train') {
    return planLeoCallback(previous, intent, text, scenario, lastReply, intent.farewell && farewellWords.test(text), explicitResolution(intent, text, lastReply));
  }
  const state = { ...previous, evidence: { ...previous.evidence }, turnCount: previous.turnCount + 1 };
  const responses: string[] = [];
  const required: string[] = [];
  for (const goal of [...scenario.goals, ...scenario.extras]) {
    if (state.evidence[goal.id]) continue;
    const fallbackMatch = goal.fallbackEvidence && new RegExp(goal.fallbackEvidence, 'i').exec(text.trim());
    const hit = intent.hits.find(item => item.id === goal.id) ??
      (fallbackMatch ? { id: goal.id, quote: fallbackMatch[0] } : undefined);
    if (!hit || (greetingOnly.test(text) && !lastReply) || (simpleAcceptance.test(text) && !lastReply) || goal.after?.some(id => !previous.evidence[id]) || goal.dependsOn?.some(id => !state.evidence[id])) continue;
    const quote = findEvidence(text, hit.quote);
    if (!quote || goal.evidence && !new RegExp(goal.evidence, 'i').test(quote)) continue;
    state.evidence[goal.id] = quote;
    if (!responses.includes(goal.reply)) responses.push(goal.reply);
    required.push(...goal.required ?? []);
  }
  const remaining = selectedGoals(state).filter(goal => !state.evidence[goal.id]);
  const resolved = explicitResolution(intent, text, lastReply);
  const factualReply = !resolved && responses.length ? responses.join(' ') : undefined;
  state.ended = (intent.farewell && farewellWords.test(text)) || resolved || (remaining.length === 0 && !intent.keepOpen) || state.turnCount >= conversationTurnLimit(state);
  if (intent.repeat && !responses.length && lastReply && !state.ended) {
    return { state, fallback: lastReply, required: [], ended: false, repeat: true };
  }
  if (state.ended) {
    // A natural conclusion confirms an already established plan. The peer is
    // free to acknowledge it without repeating facts that were already shared.
    if (resolved) required.length = 0;
    if (!responses.some(reply => /\bbye\b|see you|speak later/i.test(reply))) responses.push('Bye!');
    required.push('bye|see you|speak later|talk later');
  } else if (!responses.length) {
    // Only use a scenario opener before the peer has spoken. Missing scores must not
    // become compulsory questions after a natural exchange has started.
    responses.push(!lastReply && remaining[0] ? remaining[0].prompt : 'Is there anything else?');
  }
  const fallback = responses.join(' ');
  return { state, fallback: !state.ended && fallback === lastReply && !required.length
    ? 'Sorry, could you tell me a little more?' : fallback, factualReply, required, ended: state.ended, repeat: false, priorReply: lastReply };
}

export function chooseGuidedReply(candidate: string, plan: GuidedPlan): string {
  const reply = candidate.trim();
  if (!reply || reply.length > 300 || /[а-яё]|\b(?:system prompt|as an ai)\b/i.test(reply)) return plan.fallback;
  if (!plan.ended && /\b(?:bye|goodbye|have a nice day|talk to you (?:then|later)|speak to you later)\b/i.test(reply)) return plan.fallback;
  if (!plan.repeat && plan.priorReply && reply.toLowerCase() === plan.priorReply.trim().toLowerCase()) return plan.fallback;
  if (plan.state.callback?.offeredTime != null && plan.state.callback.agreedTime === null &&
      /\b(?:we (?:are|have) agreed|that's settled|(?:i'll|i will) call you at|(?:i'll|i will) wait for your call at)\b/i.test(reply) && !reply.includes('?')) return plan.fallback;
  if (plan.state.callback?.offeredTime != null && plan.state.callback.agreedTime === null &&
      /\b(?:who (?:will|should|can) call|shall i (?:call|ring) you|should i (?:call|ring) you|will you (?:call|ring) me)\b/i.test(reply)) return plan.fallback;
  const scheduledTime = plan.state.callback?.agreedTime ?? plan.state.callback?.offeredTime;
  if (scheduledTime != null) {
    const five = /\b(?:five|5(?::00)?|17:00)\b/i.test(reply);
    const seven = /\b(?:seven|7(?::00)?|19:00)\b/i.test(reply);
    if ((scheduledTime === 1020 && seven && !five) || (scheduledTime === 1140 && five && !seven)) return plan.fallback;
  }
  if (plan.required.some(pattern => !new RegExp(pattern, 'i').test(reply))) return plan.fallback;
  return reply;
}
