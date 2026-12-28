import { z } from 'zod';

export const MAX_TURNS = 8;
export const SCENARIO = {
  title: 'Удобно говорить?',
  learner: 'Mia', peer: 'Ben', level: 'A2',
  learnerBusyUntil: 18 * 60,
  available: [17 * 60, 18 * 60 + 30],
  goals: [
    'Узнать, как прошло собеседование',
    'Договориться о времени после 18:00',
    'Уточнить, кто перезвонит',
  ],
  hints: [
    'Спросите, как прошло собеседование. Начать можно с “How did…?”',
    'Предложите время после шести. Используйте “What about…?”',
    'Уточните, кто будет звонить. “Can you call me…?” или “I’ll call you…”',
  ],
  extraGoals: [
    { id: 'result-timing', title: 'Узнать, когда Бен получит ответ по собеседованию',
      hint: 'Спросите, когда Бен узнает результат. Начните с “When will you hear…?”' },
    { id: 'good-luck', title: 'Пожелать Бену удачи на предстоящей встрече',
      hint: 'Пожелайте удачи перед встречей. Начните с “Good luck…”' },
  ],
};

export const Intent = z.object({
  asksInterview: z.boolean(),
  asksAvailability: z.boolean(),
  asksResultTiming: z.boolean().default(false),
  wishesLuck: z.boolean().default(false),
  timeIntent: z.enum(['none', 'propose', 'accept', 'reject', 'unclear']),
  time: z.number().int().min(0).max(1439).nullable(),
  callerIntent: z.enum(['none', 'learner', 'ben', 'accept', 'unclear']),
  repeat: z.boolean(),
  farewell: z.boolean(),
  correction: z.object({
    original: z.string().trim().min(1).max(180),
    improved: z.string().trim().min(1).max(180),
    explanationRu: z.string().trim().min(1).max(180).catch('Так фраза звучит естественнее.'),
  }).nullable().catch(null),
});

export type IntentData = z.infer<typeof Intent>;
export type Caller = 'learner' | 'ben';
export type CallState = {
  interviewEvidence: string | null; offeredTime: number | null; agreedTime: number | null; timeEvidence: string | null;
  offeredCaller: Caller | null; caller: Caller | null; callerEvidence: string | null;
  turnCount: number; ended: boolean; extraGoals: string[]; extraEvidence: Record<string, string>;
};
type RequiredEvents = { interview?: boolean; busy?: boolean; resultTiming?: boolean; goodLuck?: boolean;
  repeat?: boolean; confirmTime?: number; offerTime?: number; rejectTime?: boolean; clarifyTime?: boolean;
  confirmCaller?: Caller; askCaller?: boolean; close?: boolean; more?: boolean };
export type TurnPlan = { state: CallState; required: RequiredEvents; fallback: string; ended: boolean; repeat: boolean };

export function initialState(extraGoals: string[] = []): CallState {
  return { interviewEvidence: null, offeredTime: null, agreedTime: null, timeEvidence: null,
    offeredCaller: null, caller: null, callerEvidence: null, turnCount: 0, ended: false,
    extraGoals: SCENARIO.extraGoals.filter(goal => extraGoals.includes(goal.id)).map(goal => goal.id),
    extraEvidence: {} };
}

export const timeWords = (minutes: number) => minutes === 1020 ? 'five' : minutes === 1110 ? 'half past six'
  : String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
export const timeDisplay = (minutes: number | null) => minutes === null ? null
  : String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');

export function goals(state: CallState) {
  return [
    Boolean(state.interviewEvidence),
    state.agreedTime !== null && SCENARIO.available.includes(state.agreedTime)
      && state.agreedTime >= SCENARIO.learnerBusyUntil,
    state.agreedTime !== null && Boolean(state.caller && state.callerEvidence),
    ...state.extraGoals.map(id => Boolean(state.extraEvidence[id])),
  ];
}

const callerReply = (caller: Caller) => caller === 'ben' ? "I'll call you." : "I'll wait for your call.";

export function planTurn(previous: CallState, intent: IntentData, text: string, lastReply?: string): TurnPlan {
  const state = { ...previous, extraEvidence: { ...previous.extraEvidence }, turnCount: previous.turnCount + 1 };
  const required: RequiredEvents = {};
  const parts: string[] = [];
  if (intent.asksInterview) {
    state.interviewEvidence ??= text;
    required.interview = true;
    parts.push('It went well, thanks!');
  }
  if (intent.asksAvailability) {
    parts.push("I've only got a minute before a meeting.");
    required.busy = true;
  }
  if (intent.asksResultTiming) {
    state.extraEvidence['result-timing'] ??= text;
    required.resultTiming = true;
    parts.push("They said they'll email me tomorrow.");
  }
  if (intent.wishesLuck) {
    state.extraEvidence['good-luck'] ??= text;
    required.goodLuck = true;
    parts.push('Thanks!');
  }

  if (intent.repeat && !intent.asksInterview && !intent.asksAvailability && !intent.asksResultTiming && !intent.wishesLuck
      && intent.timeIntent === 'none' && intent.callerIntent === 'none') {
    const ended = state.turnCount >= MAX_TURNS || intent.farewell;
    state.ended = ended;
    return { state, required: { repeat: true }, fallback: lastReply || 'Hello! Can you hear me?', ended, repeat: true };
  }

  function agree(time: number) {
    state.agreedTime = time;
    state.timeEvidence = text;
    state.offeredTime = null;
    required.confirmTime = time;
    const words = timeWords(time);
    parts.push(`${words.charAt(0).toUpperCase() + words.slice(1)} works for me.`);
  }
  function offer(time: number) {
    state.agreedTime = null;
    state.timeEvidence = null;
    state.offeredTime = time;
    state.caller = null;
    state.callerEvidence = null;
    state.offeredCaller = null;
    required.offerTime = time;
    parts.push(`Can we talk at ${timeWords(time)}?`);
  }

  if (intent.timeIntent === 'propose') {
    if (intent.time !== null && SCENARIO.available.includes(intent.time)) {
      agree(intent.time);
    } else if (intent.time !== null) {
      parts.push("I'm busy then.");
      required.rejectTime = true;
      offer(state.offeredTime === 1020 || intent.time >= 1080 ? 1110 : 1020);
    } else {
      parts.push('What time do you mean?');
      required.clarifyTime = true;
    }
  } else if (intent.timeIntent === 'accept' && state.offeredTime !== null) {
    agree(state.offeredTime);
  } else if (intent.timeIntent === 'reject') {
    if (state.offeredTime === 1110) {
      parts.push('What time would work for you?');
      state.offeredTime = null;
      state.agreedTime = null;
      state.timeEvidence = null;
      state.caller = null;
      state.callerEvidence = null;
      state.offeredCaller = null;
      required.clarifyTime = true;
    } else offer(1110);
  } else if (intent.timeIntent === 'unclear' || (intent.timeIntent === 'accept' && state.agreedTime === null)) {
    parts.push('What time do you mean?');
    required.clarifyTime = true;
  } else if (state.agreedTime === null && state.offeredTime === null && !intent.farewell) {
    if (!required.busy) {
      parts.push("I'm about to go into a meeting.");
      required.busy = true;
    }
    offer(1020);
  }

  if (intent.callerIntent === 'learner' || intent.callerIntent === 'ben') {
    state.caller = intent.callerIntent;
    state.callerEvidence = text;
    state.offeredCaller = null;
    if (state.agreedTime !== null) {
      required.confirmCaller = state.caller;
      parts.push(callerReply(state.caller));
    }
  } else if (intent.callerIntent === 'accept' && state.offeredCaller) {
    state.caller = state.offeredCaller;
    state.callerEvidence = text;
    state.offeredCaller = null;
    required.confirmCaller = state.caller;
    parts.push(callerReply(state.caller));
  } else if (state.agreedTime !== null && !state.caller && !intent.farewell) {
    state.offeredCaller = 'ben';
    required.askCaller = true;
    parts.push('Shall I call you?');
  } else if (required.confirmTime && state.caller) {
    required.confirmCaller = state.caller;
    parts.push(callerReply(state.caller));
  }

  const achieved = goals(state);
  const completed = achieved.every(Boolean);
  state.ended = intent.farewell || completed || state.turnCount >= MAX_TURNS;
  if (state.ended) {
    required.close = true;
    parts.push('Speak later. Bye!');
  } else if (achieved.slice(0, SCENARIO.goals.length).every(Boolean) && !completed) {
    required.more = true;
    parts.push(state.turnCount % 2 === 0 ? 'Anything else before I go?' : 'Did you want to ask anything else?');
  }
  if (!parts.length) {
    if (state.offeredTime !== null) {
      required.offerTime = state.offeredTime;
      parts.push(`Does ${timeWords(state.offeredTime)} work for you?`);
    } else {
      parts.push('Is there anything else you wanted to ask?');
    }
  }
  return { state, required, fallback: parts.join(' '), ended: state.ended, repeat: false };
}

function containsTime(reply: string, time: number) {
  return time === 1020
    ? /\b(?:five|5(?::00)?|17:00)\b/i.test(reply)
    : /\b(?:half past six|six thirty|six-thirty|6:30|18:30)\b/i.test(reply);
}

export function chooseReply(candidate: string, plan: TurnPlan) {
  const text = String(candidate ?? '').trim();
  const { required, fallback } = plan;
  const caller = required.confirmCaller;
  if (plan.repeat) return fallback;
  if (!text || text.length > 240 || /[а-яё]|\b(?:system prompt|as an ai)\b/i.test(text)) return fallback;
  if (required.interview && !/\b(?:went well|went fine|went great|went really well|good|pretty well|successful)\b/i.test(text)) return fallback;
  if (required.resultTiming && !/\btomorrow\b/i.test(text)) return fallback;
  if (required.goodLuck && (!/\b(?:thanks|thank you|appreciate)\b/i.test(text) || /\b(?:thanks|thank you) for (?:the |your )?good luck\b/i.test(text))) return fallback;
  if (required.busy && !/\b(?:meeting|minute|busy|can't talk|cannot talk)\b/i.test(text)) return fallback;
  if (required.confirmTime && !containsTime(text, required.confirmTime)) return fallback;
  if (required.offerTime && !containsTime(text, required.offerTime)) return fallback;
  const scheduledTime = required.confirmTime ?? required.offerTime;
  if (scheduledTime && SCENARIO.available.some(time => time !== scheduledTime && containsTime(text, time))) return fallback;
  if (required.rejectTime && !/\b(?:busy|can't|cannot|doesn't work|does not work|not free)\b/i.test(text)) return fallback;
  if (required.clarifyTime && !/\b(?:time|when)\b/i.test(text)) return fallback;
  if (required.askCaller && !/\b(?:shall i call|can i call|would you like me to call|should i call|who will call|who should call)\b/i.test(text)) return fallback;
  if (caller === 'ben' && !/\b(?:i'll call you|i will call you|i'll ring you|i will ring you|i'll give you a call)\b/i.test(text)) return fallback;
  if (caller === 'learner' && !/\b(?:wait for your call|you can call me|call me|hear from you)\b/i.test(text)) return fallback;
  if (required.close && !/\b(?:bye|speak later|talk later|talk to you|see you)\b/i.test(text)) return fallback;
  if (required.more && !/\b(?:anything else|any other questions|something else|what else|anything more)\b/i.test(text)) return fallback;
  return text;
}

export function verifiedCorrection(correction: IntentData['correction'], original: string) {
  if (!correction || !original.toLowerCase().includes(correction.original.toLowerCase())
    || correction.original.toLowerCase() === correction.improved.toLowerCase()) return null;
  return correction;
}

function nextBenHint(state: CallState) {
  if (state.ended) return undefined;
  const index = goals(state).findIndex(goal => !goal);
  if (index === 0) return { goal: SCENARIO.goals[0], example: "Hi, Ben! How did your interview go?" };
  if (index === 1) return { goal: SCENARIO.goals[1], example: state.offeredTime === 1110
    ? "Half past six works for me."
    : state.offeredTime === 1020
      ? "I'm busy at five. Could we talk at half past six?"
      : "I'm free after six. Could we talk at half past six?" };
  if (index === 2) return { goal: SCENARIO.goals[2], example: "I'll call you then." };
  const extra = SCENARIO.extraGoals.find(goal => state.extraGoals.includes(goal.id) && !state.extraEvidence[goal.id]);
  if (extra) return { goal: extra.title, example: extra.id === 'result-timing'
    ? "When will you hear the result of the interview?"
    : "Good luck with your meeting!" };
  return undefined;
}

export function publicState(state: CallState) {
  const extras = SCENARIO.extraGoals.filter(goal => state.extraGoals.includes(goal.id));
  const achieved = goals(state);
  const nextHint = nextBenHint(state);
  const goalHints = [...SCENARIO.hints, ...extras.map(goal => goal.hint)];
  const firstUnfinished = achieved.indexOf(false);
  if (nextHint && firstUnfinished >= 0) goalHints[firstUnfinished] = nextHint.example;
  return {
    goals: achieved, turns: state.turnCount, ended: state.ended,
    goalsText: [...SCENARIO.goals, ...extras.map(goal => goal.title)],
    goalHints,
    nextHint,
    mainGoalCount: SCENARIO.goals.length,
    extraGoals: state.extraGoals,
    agreement: state.agreedTime === null ? null : { time: timeDisplay(state.agreedTime), caller: state.caller },
  };
}
