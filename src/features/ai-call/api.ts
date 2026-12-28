import { z } from 'zod';
import { API_BASE } from '@/features/account/config';
import { useAccount } from '@/features/account/store';
import { captureDataScope } from '@/features/account/dataScope';
import { EntitlementSchema } from '@/features/account/contract';
import { useEntitlement } from '@/features/account/entitlement';
import { invalidateTelephoningAvailability } from '@/features/games/availability';

export const localCallPilot = import.meta.env.DEV && __AI_CALL_LOCAL_PILOT__;
export const adaptiveCallsEnabled = localCallPilot || import.meta.env.VITE_AI_CALL_ENABLED === 'true';
const root = localCallPilot ? '/__ai_call_pilot/api' : `${API_BASE}/v1/ai-call`;
const turn = z.object({ turnId: z.string(), learner: z.string(), source: z.enum(['voice', 'text']), reply: z.string(), audioUrl: z.string().nullable(), voiceStatus: z.enum(['text', 'budget', 'unavailable']).optional() });
const snapshot = z.object({ sessionId: z.string(), goals: z.array(z.boolean()), goalsText: z.array(z.string()), goalHints: z.array(z.string()),
  nextHint: z.object({ goal: z.string(), example: z.string() }).optional(), mainGoalCount: z.number(), extraGoals: z.array(z.string()), turns: z.number(), ended: z.boolean(),
  textOnly: z.boolean().optional(), scenarioId: z.string().optional(), outcome: z.string().nullable().optional(),
  agreement: z.object({ time: z.string(), caller: z.enum(['learner', 'ben']).nullable() }).nullable(), transcript: z.array(turn) });
const analysis = z.object({ review: z.object({ summaryRu: z.string(), strengths: z.array(z.object({ turnId: z.string(), quote: z.string(), explanationRu: z.string() })),
  corrections: z.array(z.object({ turnId: z.string(), original: z.string(), improved: z.string(), explanationRu: z.string(), kind: z.enum(['error', 'suggestion']) })), nextStepRu: z.string() }) });

export type CallSnapshot = z.infer<typeof snapshot>;
export type CallTurn = z.infer<typeof turn>;
export type CallReview = z.infer<typeof analysis>['review'];
export type CallSource = CallTurn['source'];

export class CallError extends Error {
  constructor(readonly code: string) { super(code); }
}

async function request<T>(action: string, payload: object, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  const current = captureDataScope();
  const token = localCallPilot ? null : await useAccount.getState().getAccessToken();
  if (!current() || signal?.aborted) throw new CallError('canceled');
  if (!localCallPilot && !token) throw new CallError('unauthorized');
  const response = await fetch(`${root}/${action}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(payload), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(40_000)]) : AbortSignal.timeout(40_000),
  }).catch(error => {
    if (!localCallPilot && current() && !signal?.aborted) void useEntitlement.getState().load(true);
    throw error;
  });
  if (!current()) throw new CallError('canceled');
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = z.object({ error: z.object({ code: z.string() }) }).safeParse(json);
    if (!localCallPilot) {
      const usage = z.object({ ai: EntitlementSchema.shape.ai }).safeParse(json);
      if (error.success && error.data.error.code === 'no_plan') void useEntitlement.getState().load(true);
      else if (usage.success) useEntitlement.getState().applyUsage(usage.data.ai);
      else if (response.status >= 500 || (error.success && ['quota_exhausted', 'no_plan', 'call_voice_budget'].includes(error.data.error.code))) void useEntitlement.getState().load(true);
    }
    if (!localCallPilot && error.success && error.data.error.code === 'feature_unavailable') invalidateTelephoningAvailability();
    throw new CallError(error.success ? error.data.error.code : response.status === 404 ? 'call_not_found' : 'ai_unavailable');
  }
  if (!localCallPilot) {
    const usage = z.object({ ai: EntitlementSchema.shape.ai }).safeParse(json);
    if (usage.success) useEntitlement.getState().applyUsage(usage.data.ai);
  }
  return schema.parse(json);
}

export const calls = {
  start: (scenarioId: string, extraGoals: string[], signal?: AbortSignal, textOnly = false, startId?: string) => request('start', { scenarioId, extraGoals, textOnly, startId }, snapshot, signal),
  turn: (sessionId: string, turnId: string, text: string, source: CallSource, signal?: AbortSignal) =>
    request('turn', { sessionId, turnId, text, source }, snapshot, signal),
  end: (sessionId: string, signal?: AbortSignal) => request('end', { sessionId }, snapshot, signal),
  translate: (sessionId: string, turnId: string, speaker: 'learner' | 'ben', signal?: AbortSignal) =>
    request('translate', { sessionId, turnId, speaker }, z.object({ translation: z.string() }), signal),
  review: (sessionId: string, signal?: AbortSignal) => request('analyze', { sessionId }, analysis, signal),
};

export function callAudioUrl(url: string): string {
  return localCallPilot && url.startsWith('/audio/') ? '/__ai_call_pilot' + url : url;
}
