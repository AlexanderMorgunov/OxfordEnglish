import { Hono } from 'hono';
import { ErrorCode, AiTaskRequestSchema, AI_MAX_INPUT_CHARS, IP_BUCKET_CAPACITY, IP_BUCKET_REFILL_PER_SEC } from '../contract.js';
import { bearerClaims } from '../tokens.js';
import { consumeAi, refundAi, evaluate, type EntitlementStore } from '../entitlements.js';
import { TASKS, aiCost, buildMessages, cacheKey, inputSize, type AiCacheStore } from '../ai.js';
import { deepseekCompleter, aiConfigured, AI_MODEL, type Completer } from '../aiProvider.js';
import { ipBucketLimiter } from '../rateLimit.js';
import { ProviderBudgetUnavailable } from '../aiSpendBudget.js';
import { completeWordSenses, parseWordSenses, WordSensesValidationError } from '../wordSenses.js';

const err = (code: string, status: 400 | 401 | 402 | 413 | 429 | 503, ai?: ReturnType<typeof evaluate>['ai']) =>
  Response.json({ error: { code }, ...(ai && { ai }) }, { status });

/**
 * `POST /v1/ai` — the managed-AI path for paid/trial accounts.
 *
 * Order matters: reject oversized input before spending anything, charge the quota BEFORE doing work,
 * then try the shared cache, then the upstream. A failed upstream call is refunded; a cache hit is NOT
 * free (see AI_COST_PER_CALL). The charge and the refund each go through one atomic store mutation —
 * charging first only bounds spend if concurrent calls cannot all read the same pre-charge balance.
 */
export function aiRoutes(ent: EntitlementStore, cache: AiCacheStore, completer: Completer = deepseekCompleter): Hono {
  const app = new Hono();
  // The one expensive route with no limiter at all. Quota bounds the MONTH; this bounds the moment — a
  // subscriber firing their whole budget 50 at a time can otherwise occupy the container's entire
  // concurrency allowance from inside a perfectly legitimate plan, and one stalled call takes every
  // co-tenant request down with it.
  const burstLimiter = ipBucketLimiter(IP_BUCKET_CAPACITY, IP_BUCKET_REFILL_PER_SEC);

  app.post('/v1/ai', burstLimiter, async (c) => {
    const claims = await bearerClaims(c);
    if (!claims) return err(ErrorCode.Unauthorized, 401);
    if (!aiConfigured()) return err(ErrorCode.AiUnavailable, 503);

    const body = AiTaskRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(ErrorCode.BadRequest, 400);
    const req = body.data;
    if (inputSize(req) > AI_MAX_INPUT_CHARS) return err(ErrorCode.InputTooLarge, 413);

    const now = Date.now();
    const cost = aiCost(req.task);
    // One atomic read-decide-write. A get→put pair here let concurrent calls from one account all read
    // the same `aiUsed`, all pass the limit, and all write the same result — N calls charged once, with
    // us paying upstream for every one of them.
    const charge = await ent.mutate(claims.sub, (row) => {
      const res = consumeAi(row, now, cost);
      return { row: res.allowed ? res.row : undefined, result: res };
    });
    if (!charge.allowed) {
      return charge.reason === 'no_plan' ? err(ErrorCode.NoPlan, 402, charge.entitlement.ai) : err(ErrorCode.QuotaExhausted, 429, charge.entitlement.ai);
    }

    const refund = () => ent.mutate(claims.sub, row => {
      const next = row?.windowStartedAt === charge.row.windowStartedAt ? refundAi(row, cost) ?? undefined : undefined;
      return { row: next, result: evaluate(next ?? row, Date.now()).ai };
    });
    const spec = TASKS[req.task];
    const key = spec.cacheable ? cacheKey(req, AI_MODEL) : null;
    if (req.task === 'wordSenses') {
      if (key) {
        try {
          const hit = await cache.get(key);
          if (hit) {
            parseWordSenses(hit, req.term);
            return c.json({ content: hit, cached: true, ai: charge.entitlement.ai });
          }
        } catch {
          // A corrupt or unavailable cache must not become a charged failure.
        }
      }
      let content: string;
      try {
        content = await completeWordSenses(req.term, (messages, signal) => completer(messages, {
          temperature: spec.temperature, maxTokens: spec.maxTokens, task: req.task, accountId: claims.sub, signal,
        }));
      } catch (error) {
        const reason = error instanceof WordSensesValidationError ? 'invalid_output'
          : error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name) ? 'timeout' : 'upstream';
        // eslint-disable-next-line no-console
        console.error(`[ai] wordSenses failed reason=${reason}`);
        return err(error instanceof ProviderBudgetUnavailable ? ErrorCode.AiProviderBudget : ErrorCode.AiUnavailable, 503, await refund());
      }
      if (key) {
        try { await cache.put(key, req.task, content); } catch { /* Best-effort shared cache. */ }
      }
      return c.json({ content, cached: false, ai: charge.entitlement.ai });
    }
    if (key) {
      try {
        const hit = await cache.get(key);
        if (hit) return c.json({ content: hit, cached: true, ai: charge.entitlement.ai });
      } catch {
        // Cache availability must not turn a charged request into a failure.
      }
    }

    let content: string;
    try {
      content = await completer(buildMessages(req), {
        temperature: spec.temperature,
        maxTokens: spec.maxTokens,
        task: req.task, accountId: claims.sub,
      });
    } catch (e) {
      // WHY the upstream failed, or a total outage is indistinguishable from a bad key in the logs —
      // which cost an hour of guessing once. `AiUpstreamError` messages carry the upstream status and a
      // clipped upstream body, never the prompt, the answer or the key.
      // eslint-disable-next-line no-console
      console.error(`[ai] upstream failed task=${req.task}: ${e instanceof Error ? e.message : 'unknown'}`);
      // Atomic for the same reason: a refund read outside a transaction could observe a pre-charge
      // `aiUsed` and write back a value that erases someone else's successful charge.
      return err(e instanceof ProviderBudgetUnavailable ? ErrorCode.AiProviderBudget : ErrorCode.AiUnavailable, 503, await refund());
    }

    if (key) {
      try { await cache.put(key, req.task, content); } catch { /* Best-effort shared cache. */ }
    }
    return c.json({ content, cached: false, ai: charge.entitlement.ai });
  });

  return app;
}
