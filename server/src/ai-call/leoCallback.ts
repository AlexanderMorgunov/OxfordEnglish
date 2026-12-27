import type { GuidedScenario } from './guidedCatalog.js';
import type { CallbackState, GuidedIntentData, GuidedPlan, GuidedState } from './guided.js';
import { findEvidence } from './review.js';
import { MAX_TURNS } from './scenario.js';

const slots = [17 * 60, 19 * 60];
const timeWords = (minutes: number) => minutes === slots[0] ? 'five' : 'seven';
const timePattern = (minutes: number) => minutes === slots[0]
  ? '\\b(?:five|5(?::00)?|17:00)\\b' : '\\b(?:seven|7(?::00)?|19:00)\\b';
const quote = (text: string, id: string, intent: GuidedIntentData) => {
  const hit = intent.hits.find(item => item.id === id);
  return hit && findEvidence(text, hit.quote);
};

export function planLeoCallback(
  state: GuidedState, intent: GuidedIntentData, text: string, scenario: GuidedScenario,
  lastReply: string | undefined, farewell: boolean, resolved: boolean,
): GuidedPlan {
  const previous: CallbackState = state.callback ?? { offeredTime: null, agreedTime: null, offeredCaller: null, caller: null, declinedTimes: [] };
  const callback = { ...previous, declinedTimes: [...(previous.declinedTimes ?? [])] };
  const next = { ...state, callback, evidence: { ...state.evidence }, turnCount: state.turnCount + 1 };
  const replies: string[] = [];
  const required: string[] = [];
  const request: NonNullable<GuidedIntentData['callback']> = { ...(intent.callback ?? { timeIntent: 'none', time: null, callerIntent: 'none' }) };
  const timeQuote = request.timeQuote === undefined ? text : request.timeQuote && findEvidence(text, request.timeQuote);
  const callerQuote = request.callerQuote === undefined ? text : request.callerQuote && findEvidence(text, request.callerQuote);
  if (!timeQuote) request.timeIntent = 'none';
  if (!callerQuote) request.callerIntent = 'none';
  if (request.timeIntent === 'propose' && request.time !== null &&
      !/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight|\d{1,2}(?::\d{2})?)\b/i.test(timeQuote || '')) request.timeIntent = 'unclear';
  if (request.timeIntent === 'reject' && !/\b(?:no|not|busy|work|can.t|cannot|won.t|unavailable|later|after|until|finish|another|different|sorry|impossible|inconvenient|bad)\b/i.test(timeQuote || '')) request.timeIntent = 'none';
  if (request.timeIntent === 'accept' && !/\b(?:yes|yeah|yep|ok(?:ay)?|sure|fine|great|good|works?|perfect|deal|sounds|can|will|could|that|right|five|seven)\b/i.test(timeQuote || '') && !/\d/.test(timeQuote || '')) request.timeIntent = 'none';
  if ((request.callerIntent === 'learner' || request.callerIntent === 'peer') &&
      !/\b(?:call|ring|phone|telephone|dial|reach|contact)\b/i.test(callerQuote || '')) request.callerIntent = 'none';
  if (request.callerIntent === 'accept' && !/\b(?:yes|yeah|yep|ok(?:ay)?|sure|fine|great|good|perfect|deal|sounds|please|right)\b/i.test(callerQuote || '')) request.callerIntent = 'none';
  const rejection = quote(text, 'reject', intent);
  const rejectsFive = Boolean(rejection && /\b(?:no|not|busy|work|can.t|cannot|unavailable|until|finish|impossible)\b/i.test(rejection));
  const mentionedRejections = (request.rejectedTimes ?? []).filter(time => slots.includes(time) && new RegExp(timePattern(time), 'i').test(text));
  for (const time of mentionedRejections) if (!callback.declinedTimes.includes(time)) callback.declinedTimes.push(time);
  if (rejectsFive && !callback.declinedTimes.includes(slots[0]!)) callback.declinedTimes.push(slots[0]!);
  if (rejectsFive || mentionedRejections.includes(slots[0]!)) next.evidence.reject = rejection || text;
  if (callback.offeredTime !== null && callback.declinedTimes.includes(callback.offeredTime)) callback.offeredTime = null;
  if (request.timeIntent === 'none' && (rejectsFive || mentionedRejections.length)) request.timeIntent = 'reject';
  if (request.timeIntent === 'accept' && request.time !== null && request.time !== previous.offeredTime &&
      slots.includes(request.time) && new RegExp(timePattern(request.time), 'i').test(timeQuote || text)) request.timeIntent = 'propose';
  if (request.timeIntent === 'none' && previous.offeredTime !== null && /^(?:yes|yeah|ok(?:ay)?|sure|fine|sounds good|great|perfect)[.!\s]*$/i.test(text.trim()) && !intent.repeat) request.timeIntent = 'accept';
  if (request.callerIntent === 'none' && previous.offeredCaller && /^(?:yes|yeah|ok(?:ay)?|sure|fine|sounds good|great|perfect)[.!\s]*$/i.test(text.trim()) && !intent.repeat) request.callerIntent = 'accept';

  function offer(time: number) {
    callback.offeredTime = time;
    callback.agreedTime = null;
    replies.push(`Could we talk at ${timeWords(time)}?`);
    required.push(timePattern(time));
  }
  function agree(time: number) {
    callback.declinedTimes = callback.declinedTimes.filter(value => value !== time);
    callback.agreedTime = time;
    callback.offeredTime = null;
    const word = timeWords(time);
    replies.push(`${word[0]!.toUpperCase() + word.slice(1)} works for me.`);
    required.push(timePattern(time));
  }
  function offerAvailable() {
    const available = slots.find(time => !callback.declinedTimes.includes(time));
    if (available !== undefined) offer(available);
    else replies.push('Neither of those times seems to work. When else could we talk?');
  }

  if (request.timeIntent === 'propose' && request.time !== null) {
    if (slots.includes(request.time)) agree(request.time);
    else {
      replies.push("I'm not free then.");
      required.push("not free|busy|can.t|doesn.t work");
      if (callback.agreedTime === null) offerAvailable();
    }
  } else if (request.timeIntent === 'accept' && previous.offeredTime !== null) {
    agree(previous.offeredTime);
  } else if (request.timeIntent === 'reject') {
    const rejected = request.time ?? previous.offeredTime ?? previous.agreedTime;
    if (rejected !== null && !callback.declinedTimes.includes(rejected)) callback.declinedTimes.push(rejected);
    if (rejected === slots[0] || mentionedRejections.includes(slots[0]!) || rejectsFive) {
      if (!callback.declinedTimes.includes(slots[0]!)) callback.declinedTimes.push(slots[0]!);
      next.evidence.reject = text;
    }
    if (callback.agreedTime === rejected) callback.agreedTime = null;
    callback.offeredTime = null;
    offerAvailable();
  } else if (request.timeIntent === 'unclear' || (request.timeIntent === 'accept' && previous.agreedTime === null)) {
    replies.push('What time do you mean?');
    required.push('time|when');
  } else if (request.timeIntent === 'ask' && callback.agreedTime === null) {
    offerAvailable();
  } else if (!lastReply && !farewell && !intent.repeat) {
    replies.push("I'm on the train, so I can only talk briefly.");
    offerAvailable();
  }

  if (request.callerIntent === 'learner' || request.callerIntent === 'peer') {
    callback.caller = request.callerIntent;
    callback.offeredCaller = null;
  } else if (request.callerIntent === 'accept' && previous.offeredCaller) {
    callback.caller = previous.offeredCaller;
    callback.offeredCaller = null;
  }
  if (callback.agreedTime !== null && callback.caller) {
    if (request.callerIntent !== 'none' || request.timeIntent === 'accept' || request.timeIntent === 'propose') {
      replies.push(callback.caller === 'learner' ? "I'll wait for your call." : "I'll call you.");
      required.push(callback.caller === 'learner' ? 'wait for your call|you can call me|call me|hear from you' : "i.ll (call|ring) you|i will (call|ring) you");
    }
  } else if (callback.agreedTime !== null && !farewell && !intent.repeat) {
    callback.offeredCaller = 'peer';
    replies.push('Shall I call you?');
    required.push('who|shall i call|would you like me to call|can i call|call you');
  }

  if (callback.agreedTime === slots[1]) next.evidence.time ??= text;
  else delete next.evidence.time;
  if (callback.agreedTime !== null && callback.caller === 'learner') next.evidence.caller ??= text;
  else delete next.evidence.caller;

  for (const goal of scenario.extras) {
    const evidence = quote(text, goal.id, intent);
    if (!evidence || goal.evidence && !new RegExp(goal.evidence, 'i').test(evidence)) continue;
    next.evidence[goal.id] ??= evidence;
    replies.push(goal.reply);
    required.push(...goal.required ?? []);
  }
  const agreement = callback.agreedTime !== null && callback.caller !== null;
  const allExtras = next.extraGoals.every(id => Boolean(next.evidence[id]));
  const agreedNow = agreement && (request.timeIntent === 'propose' || request.timeIntent === 'accept' || request.callerIntent !== 'none');
  next.ended = farewell || next.turnCount >= MAX_TURNS || (agreement && allExtras && !intent.keepOpen && (agreedNow || resolved));
  if (intent.repeat && !replies.length && lastReply && !next.ended) return { state: next, fallback: lastReply, required: [], ended: false, repeat: true };
  if (next.ended) {
    replies.push('Talk to you later. Bye!');
    required.push('bye|talk to you|speak later');
  }
  if (!replies.length) {
    const followUp = 'Is there anything else you wanted to talk about?';
    replies.push(!lastReply ? 'Hello! How are you?' : lastReply === followUp ? 'What would you like to talk about?' : followUp);
  }
  const replyContext = callback.agreedTime !== null
    ? `The caller agreed to ${timeWords(callback.agreedTime)} this evening. ${callback.caller ? `Agreed caller: ${callback.caller === 'peer' ? 'Leo' : 'the other person'}.` : 'Caller is still undecided; ask who calls.'}`
    : callback.offeredTime !== null
      ? `${callback.offeredTime !== previous.offeredTime || !lastReply ? 'In your reply now, offer' : 'Your pending offer is'} ${timeWords(callback.offeredTime)} this evening, as an unanswered question rather than a confirmed time. Respond naturally to any greeting or explicit question first. Do not ask who will call until the time is agreed.`
      : 'No agreed time. Do not claim an arrangement.';
  return { state: next, fallback: replies.join(' '), replyContext, required, ended: next.ended, repeat: false, priorReply: lastReply };
}
