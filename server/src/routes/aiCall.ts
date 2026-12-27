import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { bearerClaims } from '../tokens.js';
import { consumeAi, evaluate, refundAi, type EntitlementStore } from '../entitlements.js';
import { deepseekCompleter, aiConfigured, type Completer } from '../aiProvider.js';
import { callModels, type CallTurn } from '../ai-call/models.js';
import { planTurn } from '../ai-call/scenario.js';
import { allowedExtras, conversationSnapshot, conversationTurnLimit, initialConversation, isGuided, planGuidedTurn, type ConversationState } from '../ai-call/guided.js';
import { callVoiceConfigured, speakCall } from '../ai-call/voice.js';
import { InMemoryCallDataStore, type CallDataStore } from '../ai-call/store.js';
import { useVoiceBudget, voiceBudgetFromEnv, type VoiceBudget } from '../ai-call/voiceBudget.js';
import { ipBucketLimiter } from '../rateLimit.js';
import { IP_BUCKET_CAPACITY, IP_BUCKET_REFILL_PER_SEC } from '../contract.js';

const TTL = 45 * 60_000;
const LEASE_MS = 40_000;
const TURN_COST = 4;
const REVIEW_COST = 2;
const id = z.string().uuid();
const turnInput = z.object({ sessionId: id, turnId: id, text: z.string().trim().min(1).max(320), source: z.enum(['voice', 'text']) });
const startInput = z.object({ scenarioId: z.string().max(60).default('ben-interview'), extraGoals: z.array(z.string().max(60)).max(2).default([]) });
const translateInput = z.object({ sessionId: id, turnId: id, speaker: z.enum(['learner', 'ben']) });
const sessionInput = z.object({ sessionId: id });
type TurnInput = z.infer<typeof turnInput>;
type StoredTurn = CallTurn & { stateAfter: ConversationState };
type Charge = { cost: number; windowStartedAt: number };
type Lease = { token: string; identity: string; until: number; charge?: Charge };
type Session = { id: string; expiresAt: number; state: ConversationState; history: StoredTurn[]; closed: boolean;
  leases: Record<string, Lease>; text: Record<string, object> };
type Operation = { key: string; identity: string; cost: number; cached?: object;
  execute?: (session: Session) => Promise<(current: Session) => object> };
type Claim = { kind: 'cached'; body: object } | { kind: 'wait' } | { kind: 'run'; session: Session; lease: Lease; operation: Operation };
const sessionKey = (value: string) => 'session:' + value;
const publicTurn = ({ turnId, learner, source, reply, audioUrl }: StoredTurn): CallTurn => ({ turnId, learner, source, reply, audioUrl });
const snapshot = (session: Session) => ({ sessionId: session.id, ...conversationSnapshot(session.state), transcript: session.history.map(publicTurn) });
const turnResponse = (session: Session, index: number) => {
  const turn = session.history[index]!;
  return { sessionId: session.id, ...conversationSnapshot(turn.stateAfter), transcript: session.history.slice(0, index + 1).map(publicTurn),
    turnId: turn.turnId, reply: turn.reply, audio: { audioUrl: turn.audioUrl } };
};
const fail = (code: string, status: number) => Response.json({ error: { code } }, { status, headers: { 'Cache-Control': 'no-store' } });
class CallFailure extends Error { constructor(readonly code: string, readonly status: number) { super(code); } }
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function aiCallRoutes(ent: EntitlementStore, complete: Completer = deepseekCompleter, voice = speakCall,
  store: CallDataStore = new InMemoryCallDataStore(), budget: VoiceBudget | null = voiceBudgetFromEnv(false)): Hono {
  const app = new Hono();
  const models = callModels(complete);
  const ready = () => budget && (complete !== deepseekCompleter || aiConfigured()) && (voice !== speakCall || callVoiceConfigured());
  // Closing a call and requesting its already-paid review must not compete with turn generation.
  app.use('/v1/ai-call/start', ipBucketLimiter(IP_BUCKET_CAPACITY, IP_BUCKET_REFILL_PER_SEC));
  app.use('/v1/ai-call/turn', ipBucketLimiter(IP_BUCKET_CAPACITY, IP_BUCKET_REFILL_PER_SEC));
  app.use('/v1/ai-call/translate', ipBucketLimiter(24, IP_BUCKET_REFILL_PER_SEC));
  app.use('/v1/ai-call/analyze', ipBucketLimiter(IP_BUCKET_CAPACITY, IP_BUCKET_REFILL_PER_SEC));
  app.use('/v1/ai-call/end', ipBucketLimiter(32, 1));
  app.use('/v1/ai-call/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next(); });

  async function get(owner: string, sessionId: string) {
    const session = await store.get<Session>(owner, sessionKey(sessionId));
    if (!session) throw new CallFailure('call_not_found', 404);
    return session;
  }
  function save(owner: string, session: Session) { return store.put(owner, sessionKey(session.id), session, session.expiresAt); }

  async function charge(owner: string, cost: number): Promise<Charge | undefined> {
    if (!cost) return;
    const charged = await ent.mutate(owner, row => {
      const result = consumeAi(row, Date.now(), cost);
      return { row: result.allowed ? result.row : undefined, result };
    });
    if (!charged.allowed) throw new CallFailure(charged.reason === 'no_plan' ? 'no_plan' : 'quota_exhausted', charged.reason === 'no_plan' ? 402 : 429);
    return { cost, windowStartedAt: charged.row.windowStartedAt };
  }

  async function refund(owner: string, charged?: Charge) {
    if (!charged) return;
    await ent.mutate(owner, row => ({ row: row?.windowStartedAt === charged.windowStartedAt ? refundAi(row, charged.cost) ?? undefined : undefined, result: undefined }));
  }

  async function claim(owner: string, sessionId: string, prepare: (session: Session) => Operation): Promise<Claim> {
    return store.atomic(async () => {
      const session = await get(owner, sessionId);
      const operation = prepare(session);
      if (operation.cached) return { kind: 'cached', body: operation.cached };
      const previous = session.leases[operation.key];
      if (previous && previous.until > Date.now()) {
        if (previous.identity !== operation.identity) throw new CallFailure('call_conflict', 409);
        return { kind: 'wait' };
      }
      // An interrupted upstream operation may have billed already. A retry with the same identity reuses its charge.
      if (operation.cost && !(evaluate(await ent.get(owner), Date.now()).active)) throw new CallFailure('no_plan', 402);
      const charged = previous?.identity === operation.identity ? previous.charge : await charge(owner, operation.cost);
      const lease: Lease = { token: randomUUID(), identity: operation.identity, until: Date.now() + LEASE_MS, charge: charged };
      session.leases[operation.key] = lease;
      await save(owner, session);
      return { kind: 'run', session, lease, operation };
    });
  }

  async function run(owner: string, sessionId: string, prepare: (session: Session) => Operation): Promise<object> {
    const deadline = Date.now() + 3_000;
    let acquired = await claim(owner, sessionId, prepare);
    while (acquired.kind === 'wait' && Date.now() < deadline) {
      await delay(200);
      acquired = await claim(owner, sessionId, prepare);
    }
    if (acquired.kind === 'cached') return acquired.body;
    if (acquired.kind === 'wait') throw new CallFailure('call_busy', 409);
    const { session, lease, operation } = acquired;
    try {
      if (!operation.execute) throw Error('Missing operation');
      const finish = await operation.execute(session);
      return await store.atomic(async () => {
        const current = await get(owner, sessionId);
        if (current.leases[operation.key]?.token !== lease.token) throw new CallFailure('call_conflict', 409);
        const body = finish(current);
        delete current.leases[operation.key];
        await save(owner, current);
        return body;
      });
    } catch (error) {
      await store.atomic(async () => {
        const current = await store.get<Session>(owner, sessionKey(sessionId));
        if (current?.leases[operation.key]?.token !== lease.token) return;
        delete current.leases[operation.key];
        await refund(owner, lease.charge);
        await save(owner, current);
      });
      throw error;
    }
  }

  function turnOperation(owner: string, input: TurnInput, session: Session): Operation {
    const index = session.history.findIndex(turn => turn.turnId === input.turnId);
    const base = { key: 'turn', identity: JSON.stringify([input.turnId, input.text, input.source]), cost: TURN_COST + (session.history.length ? 0 : REVIEW_COST) };
    if (index >= 0) {
      const previous = session.history[index]!;
      if (previous.learner !== input.text || previous.source !== input.source) throw new CallFailure('call_conflict', 409);
      return { ...base, cached: turnResponse(session, index) };
    }
    if (session.closed || session.state.ended) throw new CallFailure('call_conflict', 409);
    return { ...base, execute: async current => {
      const signal = AbortSignal.timeout(25_000);
      let nextState: ConversationState;
      let reply: string;
      if (isGuided(current.state)) {
        const intent = await models.classifyGuided(input.text, current.state, current.history, signal);
        const plan = planGuidedTurn(current.state, intent, input.text, current.history.at(-1)?.reply);
        nextState = plan.state;
        reply = await models.expressGuided(input.text, plan, current.history, signal);
      } else {
        const intent = await models.classify(input.text, current.state, current.history, signal);
        const plan = planTurn(current.state, intent, input.text, current.history.at(-1)?.reply);
        nextState = plan.state;
        reply = await models.express(input.text, plan, current.history, signal);
      }
      let audioUrl = current.history.find(turn => turn.reply === reply && turn.audioUrl)?.audioUrl ?? null;
      // Reserve the provider cost before synthesis. An uncertain upstream failure may still have billed it.
      const allowed = !audioUrl && budget && await store.atomic(async () => {
        const saved = await get(owner, input.sessionId);
        if (saved.closed || saved.state.ended || saved.leases.turn?.token !== current.leases.turn?.token) throw new CallFailure('call_conflict', 409);
        return useVoiceBudget(store, budget, owner, Array.from(reply).length, true);
      });
      if (allowed) {
        try { audioUrl = await voice(reply, signal); } catch { /* The text response remains available. */ }
      }
      return saved => {
        if (saved.closed || saved.state.ended) throw new CallFailure('call_conflict', 409);
        saved.history.push({ turnId: input.turnId, learner: input.text, source: input.source, reply, audioUrl, stateAfter: nextState });
        saved.state = nextState;
        return turnResponse(saved, saved.history.length - 1);
      };
    } };
  }

  function textOperation(session: Session, key: string, cost: number, load: () => Promise<object>): Operation {
    return { key, identity: key, cost, cached: session.text[key], execute: async () => {
      const result = await load();
      return saved => { saved.text[key] = result; return result; };
    } };
  }

  app.post('/v1/ai-call/:action', async c => {
    const claims = await bearerClaims(c);
    if (!claims) return fail('unauthorized', 401);
    const owner = claims.sub;
    const action = c.req.param('action');
    const raw: unknown = await c.req.json().catch(() => null);
    try {
      if (!await store.available()) return fail('ai_unavailable', 503);
      if (action === 'start') {
        const parsed = startInput.safeParse(raw);
        if (!parsed.success) return fail('bad_request', 400);
        const extras = allowedExtras(parsed.data.scenarioId);
        if (!extras || parsed.data.extraGoals.some(id => !extras.includes(id))) return fail('bad_request', 400);
        const plan = evaluate(await ent.get(owner), Date.now());
        if (!plan.active) return fail('no_plan', 402);
        if (plan.ai.limit - plan.ai.used < TURN_COST + REVIEW_COST) return fail('quota_exhausted', 429);
        if (!ready() || !budget) return fail('ai_unavailable', 503);
        if (!await useVoiceBudget(store, budget, owner, 240, false)) return fail('call_voice_quota', 429);
        const session = await store.atomic(async () => {
          if (!evaluate(await ent.get(owner), Date.now()).active) throw new CallFailure('no_plan', 402);
          const active = await store.get<string[]>(owner, 'active') ?? [];
          const remaining: string[] = [];
          for (const sessionId of active) {
            const old = await store.get<Session>(owner, sessionKey(sessionId));
            if (old && !old.state.ended) remaining.push(sessionId);
          }
          if (remaining.length >= 2) throw new CallFailure('rate_limited', 429);
          const next: Session = { id: randomUUID(), expiresAt: Date.now() + TTL, state: initialConversation(parsed.data.scenarioId, parsed.data.extraGoals), history: [], closed: false, leases: {}, text: {} };
          await save(owner, next);
          await store.put(owner, 'active', [...remaining, next.id], next.expiresAt);
          return next;
        });
        return c.json({ ...snapshot(session), maxTurns: conversationTurnLimit(session.state) });
      }
      const parsed = sessionInput.safeParse(raw);
      if (!parsed.success) return fail('bad_request', 400);
      const { sessionId } = parsed.data;
      if (action === 'end') return c.json(await store.atomic(async () => {
        const session = await get(owner, sessionId);
        session.closed = true;
        session.state.ended = true;
        await save(owner, session);
        return snapshot(session);
      }));
      let body: object;
      if (action === 'turn') {
        const request = turnInput.safeParse(raw);
        if (!request.success) return fail('bad_request', 400);
        body = await run(owner, sessionId, session => turnOperation(owner, request.data, session));
      } else if (action === 'translate') {
        const request = translateInput.safeParse(raw);
        if (!request.success) return fail('bad_request', 400);
        const { turnId, speaker } = request.data;
        body = await run(owner, sessionId, session => {
          const index = session.history.findIndex(turn => turn.turnId === turnId);
          const turn = session.history[index];
          if (!turn) throw new CallFailure('bad_request', 400);
          return textOperation(session, `translation:${turnId}:${speaker}`, 1, () => models.translate(speaker === 'ben' ? turn.reply : turn.learner, speaker, session.history.slice(Math.max(0, index - 2), index + 1), AbortSignal.timeout(18_000)));
        });
      } else if (action === 'analyze') {
        body = await run(owner, sessionId, session => {
          if (!session.state.ended || !session.history.length) throw new CallFailure('call_conflict', 409);
          // The first successful turn includes the final review, even if the plan expires mid-call.
          return textOperation(session, 'review', 0, () => models.review(session.history, session.state, AbortSignal.timeout(22_000)));
        });
      } else return fail('bad_request', 400);
      return c.json({ ...body, ai: evaluate(await ent.get(owner), Date.now()).ai });
    } catch (error) {
      if (error instanceof CallFailure) return fail(error.code, error.status);
      return fail('ai_unavailable', 503);
    }
  });
  return app;
}
