/**
 * The managed AI upstream. Pinned to DeepSeek's OpenAI-compatible API with OUR key from Lockbox
 * (`DEEPSEEK_API_KEY`) — the key exists only here and never reaches a client. BYOK users keep calling
 * their provider straight from the browser; this path is the paid plan's "works out of the box".
 *
 * Model, temperature, token ceiling and reasoning-off are all server-decided. Reasoning in particular
 * MUST stay off: deepseek-v4-flash reasons by default, which on a one-sentence rewrite bills thousands
 * of tokens (the client's provider.ts records this as the ~1¢/sentence, 48k-token bug). A client-
 * controllable flag would let a paid account re-trigger that on our balance.
 */
import type { ChatMessage } from './aiPrompts.js';
import { InMemoryCallDataStore } from './ai-call/store.js';
import { ProviderSpendBudget, spendLimitsFromEnv } from './aiSpendBudget.js';

const BASE_URL = (process.env.AI_BASE_URL ?? 'https://api.deepseek.com').replace(/\/$/, '');

export const AI_MODEL = process.env.AI_MODEL ?? 'deepseek-v4-flash';

/**
 * Our own deadline for the whole upstream call, retries included. It MUST stay below the container's
 * `execution_timeout` (30 s), because the platform's timeout is not per-request: "если хотя бы один
 * вызов достигнет таймаута, он и все остальные вызовы, которые обрабатываются тем же экземпляром
 * контейнера, завершатся". At concurrency 16 that means one stalled DeepSeek call would kill up to
 * fifteen unrelated readers' taps. Aborting ourselves keeps the blast radius at one request.
 */
const UPSTREAM_DEADLINE_MS = Number(process.env.AI_UPSTREAM_DEADLINE_MS ?? 20_000);

export function aiConfigured(): boolean {
  return !!process.env.DEEPSEEK_API_KEY;
}

export type CompleteOpts = {
  temperature: number;
  maxTokens: number;
  json?: boolean;
  signal?: AbortSignal;
  /** Only for the usage log — the upstream never sees it. */
  task?: string;
  accountId?: string;
};
export type Completer = (messages: ChatMessage[], opts: CompleteOpts) => Promise<string>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class AiUpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiUpstreamError';
  }
}

export function createDeepseekCompleter(budget: ProviderSpendBudget): Completer {
  return async (messages, opts) => {
    const key = process.env.DEEPSEEK_API_KEY;
    if (!key) throw new AiUpstreamError('DEEPSEEK_API_KEY is not set');

    const deadline = AbortSignal.timeout(UPSTREAM_DEADLINE_MS);
    const signal = opts.signal ? AbortSignal.any([opts.signal, deadline]) : deadline;

    for (let attempt = 0; attempt < 3; attempt++) {
      if (signal.aborted) throw signal.reason;
      const reservation = await budget.reserve(opts.accountId, messages, opts.maxTokens);
      let res: Response;
      try {
        res = await fetch(`${BASE_URL}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model: AI_MODEL,
            messages,
            temperature: opts.temperature,
            max_tokens: opts.maxTokens,
            // DeepSeek rejects `reasoning_effort: none`; this is the form it accepts.
            thinking: { type: 'disabled' },
            ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
          }),
          signal,
        });
      } catch (e) {
        if (deadline.aborted) throw new AiUpstreamError('upstream deadline exceeded');
        throw e;
      }

      if (res.status === 429 || res.status >= 500) {
        // Shorter than the client's backoff on purpose: this runs inside a request the user is waiting on.
        // Give up rather than sleep past our own deadline and be killed by the platform instead.
        if (deadline.aborted) throw new AiUpstreamError('upstream deadline exceeded');
        await sleep(2 ** attempt * 600);
        continue;
      }
      if (!res.ok) throw new AiUpstreamError(`upstream ${res.status}: ${(await res.text()).slice(0, 200)}`);

      const data = (await res.json()) as {
        choices?: { message?: { content?: string }; finish_reason?: string }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number };
      };
      try { await budget.settle(reservation, data.usage); } catch { /* Retain the conservative reservation when settlement is uncertain. */ }
      const choice = data.choices?.[0];
      const content = choice?.message?.content?.trim();
      if (!content) throw new AiUpstreamError('empty completion');
      // A completion cut off at the token cap is a half-sentence. The route caches whatever it gets, in a
      // cache SHARED BY EVERY USER — so one truncated answer would be served forever to everyone asking
      // the same thing. Refuse it: the caller refunds the quota and the user sees a retryable error
      // instead of a permanent stub.
      if (choice?.finish_reason === 'length') throw new AiUpstreamError('completion truncated at the token cap');
      // Token counts only — never the prompt or the answer. This is what turns the provisional
      // TRIAL_AI_REQUESTS / PRO_AI_REQUESTS into measured numbers; it is also why it carries no account id.
      const u = data.usage;
      if (u) {
        // eslint-disable-next-line no-console
        console.log(
          `[ai-usage] task=${opts.task ?? '?'} model=${AI_MODEL} prompt=${u.prompt_tokens ?? 0} ` +
            `completion=${u.completion_tokens ?? 0} prefix_cached=${u.prompt_cache_hit_tokens ?? 0}`
        );
      }
      return content;
    }
    throw new AiUpstreamError('upstream rate-limited after retries');
  };
}

export const deepseekCompleter = createDeepseekCompleter(new ProviderSpendBudget(new InMemoryCallDataStore(), spendLimitsFromEnv(AI_MODEL)));
