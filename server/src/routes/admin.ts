/**
 * Owner-only admin: how many people are here, and hand someone Pro.
 *
 * Reachable only when `ADMIN_TOKEN` is set, and `createApp` does not mount this router at all without
 * one — a surface that was never mounted cannot be misconfigured. Deliberately NOT an IP check: the
 * server runs behind a serverless platform where the peer address is the platform's, so "is this
 * localhost" is not a question this process can answer honestly.
 *
 * The numbers it reports are whatever database the process is pointed at. Run against a dev server with
 * no `YDB_DATABASE` it answers zero, truthfully and uselessly — so the page states which backend it read.
 */
import { Hono } from 'hono';
import type { AuthStore } from '../store.js';
import { applyPayment, evaluate, grantAiBonus, PRO_AI_BONUS, PRO_AI_REQUESTS, type EntitlementStore } from '../entitlements.js';
import { computeStats } from '../adminStats.js';
import { constantTimeEqual } from '../secrets.js';
import { keyedHash, indexKeyConfigured } from '../indexHash.js';
import { normalizeLogin, validLogin } from '../accessPolicy.js';
import type { Context } from 'hono';
import { ErrorCode, IP_BUCKET_CAPACITY, IP_BUCKET_REFILL_PER_SEC } from '../contract.js';
import { ipBucketLimiter } from '../rateLimit.js';
import { CatalogEditSchema, CatalogValidationError, catalogAt, effectiveSettings, effectivePriceAt, type CatalogSettings, type BillingCatalogStore } from '../billingCatalog.js';
import { FeatureEditSchema, FeatureKeySchema, TesterIdSchema, TesterRosterSchema } from '../featureSettings.js';
import { featureReady, type GameRollout } from './features.js';
import type { AccessStore } from '../accessStore.js';
import type { AccessAccount } from '../accessSecurity.js';
import { activityHistory, activityKey, activitySummaries, activitySummary, type ActivityRecord } from '../adminActivity.js';
import type { CallDataStore } from '../ai-call/store.js';
import { readVoiceUsage, type VoiceBudget } from '../ai-call/voiceBudget.js';
export { adminPage } from '../adminPage.js';

/** Long enough that a shell-history token is not the only thing between the internet and a free plan. */
export const ADMIN_TOKEN_MIN = 24;

/** A granted period is added to whatever is already there, so the ceiling only bounds one mistake. There
 *  is no undo — `applyPayment` can only extend — which is the real reason to keep it small. */
const MAX_GRANT_DAYS = 400;

export function adminRoutes(app: Hono, token: string, auth: AuthStore, ent: EntitlementStore, catalog: BillingCatalogStore, rollout: GameRollout, access: AccessStore, calls?: CallDataStore, voiceBudget?: VoiceBudget | null): Hono {
  const err = (code: ErrorCode, status: 400 | 401 | 404) => Response.json({ error: code }, { status });
  const billingView = (settings: CatalogSettings, now: number) => ({
    settings: effectiveSettings(settings, now), catalog: catalogAt(settings, now, true),
    effectivePriceAt: effectivePriceAt(settings, now),
  });

  // Wrong tokens consume the guessing budget. Authorized list scans have their own bounded budget.
  const authorized = (c: Context) => {
    const header = c.req.header('authorization') ?? '';
    return constantTimeEqual(header.startsWith('Bearer ') ? header.slice(7) : '', token);
  };
  app.use('/v1/admin/*', ipBucketLimiter(IP_BUCKET_CAPACITY, IP_BUCKET_REFILL_PER_SEC, c => !authorized(c)));

  app.use('/v1/admin/*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    // Length is checked inside `constantTimeEqual`, which is what keeps `timingSafeEqual` from throwing
    // on a short token and answering through the exception instead of the comparison.
    if (!authorized(c)) return err(ErrorCode.Unauthorized, 401);
    await next();
  });
  const listLimit = ipBucketLimiter(64, 2);
  const ownerLimit = ipBucketLimiter(30, 1);
  app.use('/v1/admin/*', (c, next) =>
    (c.req.method === 'GET' && c.req.path === '/v1/admin/accounts' ? listLimit : ownerLimit)(c, next));

  app.get('/v1/admin/stats', async (c) => {
    const [accounts, rows] = await Promise.all([auth.countAccounts(), ent.statsRows()]);
    return c.json(computeStats(accounts, rows, Date.now()));
  });

  app.get('/v1/admin/billing', async (c) => {
    c.header('Cache-Control', 'no-store');
    const settings = await catalog.get();
    return c.json(billingView(settings, Date.now()));
  });
  app.post('/v1/admin/billing', async (c) => {
    const body = CatalogEditSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(ErrorCode.BadRequest, 400);
    const { revision, campaign, regularPrices, scheduledPrices, expectedEffectivePriceAt } = body.data;
    if ((regularPrices !== undefined || scheduledPrices !== undefined) && expectedEffectivePriceAt === undefined)
      return err(ErrorCode.BadRequest, 400);
    let settings;
    try {
      settings = await catalog.replace(revision, campaign, {
        ...(regularPrices !== undefined ? { regularPrices } : {}),
        ...(scheduledPrices !== undefined ? { scheduledPrices } : {}),
      }, expectedEffectivePriceAt);
    } catch (error) {
      if (error instanceof CatalogValidationError) return c.json({ error: error.message }, 400);
      throw error;
    }
    if (!settings) return c.json({ error: 'catalog_conflict' }, 409);
    c.header('Cache-Control', 'no-store');
    return c.json(billingView(settings, Date.now()));
  });

  app.get('/v1/admin/accounts', async (c) => {
    const after = c.req.query('after') ?? '';
    const limit = Number(c.req.query('limit') ?? '100');
    const now = Number(c.req.query('asOf') ?? Date.now());
    if (after.length > 256 || !Number.isSafeInteger(limit) || limit < 1 || limit > 200 ||
        !Number.isSafeInteger(now) || now > Date.now() || now < Date.now() - 86_400_000)
      return err(ErrorCode.BadRequest, 400);
    const accounts = await auth.listAdminAccounts(after, limit + 1);
    const page = accounts.slice(0, limit);
    const ids = page.map(row => row.accountId);
    const available = await access.available();
    const [entitlements, profiles, activity, roster] = await Promise.all([
      ent.getMany(ids),
      available ? access.getMany<AccessAccount>(ids.map(id => 'account:' + id)) : new Map<string, AccessAccount>(),
      available ? activitySummaries(access, ids, now) : new Map<string, ReturnType<typeof activitySummary>>(),
      rollout.store.exists().then(exists => exists ? rollout.store.getTesterRoster() : null),
    ]);
    return c.json({
      accounts: page.map(account => ({
        ...account, login: profiles.get('account:' + account.accountId)?.login ?? null,
        entitlement: evaluate(entitlements.get(account.accountId), now),
        tester: roster?.configured ? roster.accountIds.includes(account.accountId) : null,
        activity: activity.get(account.accountId) ?? null,
      })),
      nextCursor: accounts.length > limit ? page[page.length - 1].accountId : null,
      serverTime: now,
    });
  });

  app.get('/v1/admin/accounts/lookup', async c => {
    const query = c.req.query('query')?.trim() ?? '';
    if (!query || query.length > 256) return err(ErrorCode.BadRequest, 400);
    const available = await access.available();
    const id = await auth.getAdminAccount(query) ? query :
      available && indexKeyConfigured() && validLogin(query) ? await access.get<string>('login:' + keyedHash('access-login', normalizeLogin(query))) : undefined;
    if (!id || !await auth.getAdminAccount(id)) return err(ErrorCode.NoSuchAccount, 404);
    return c.json({ accountId: id, login: available ? (await access.get<AccessAccount>('account:' + id))?.login ?? null : null });
  });

  app.get('/v1/admin/accounts/:id', async (c) => {
    const id = c.req.param('id');
    const account = await auth.getAdminAccount(id);
    if (!account) return err(ErrorCode.NoSuchAccount, 404);
    const available = await access.available();
    const now = Date.now();
    const period = Number(c.req.query('period') ?? 30);
    if (![7, 30, 90].includes(period)) return err(ErrorCode.BadRequest, 400);
    const voiceAvailable = voiceBudget && calls && await calls.available();
    const [row, profile, activity, devices, roster, voiceUsed] = await Promise.all([
      ent.get(id),
      available ? access.get<AccessAccount>('account:' + id) : undefined,
      available ? access.get<ActivityRecord>(activityKey(id)) : undefined,
      auth.listDevices(id),
      rollout.store.exists().then(exists => exists ? rollout.store.getTesterRoster() : null),
      voiceAvailable && calls && voiceBudget ? readVoiceUsage(calls, voiceBudget, id, now) : null,
    ]);
    return c.json({
      ...account, login: profile?.login ?? null, entitlement: evaluate(row, now),
      tester: roster?.configured ? roster.accountIds.includes(id) : null,
      activity: activitySummary(activity, now), ...activityHistory(activity, now, period), historyPeriod: period, devices,
      voice: voiceUsed,
      supportBonus: { credits: PRO_AI_BONUS, baseLimit: PRO_AI_REQUESTS },
      serverTime: now,
    });
  });

  app.get('/v1/admin/accounts/:id/history', async c => {
    const id = c.req.param('id');
    const now = Number(c.req.query('asOf'));
    const before = Number(c.req.query('before'));
    const period = Number(c.req.query('period'));
    if (![7, 30, 90].includes(period) || !Number.isSafeInteger(now) || now > Date.now() ||
        now < Date.now() - 86_400_000 || !Number.isSafeInteger(before) || before > now || before < now - period * 86_400_000)
      return err(ErrorCode.BadRequest, 400);
    if (!await auth.getAdminAccount(id)) return err(ErrorCode.NoSuchAccount, 404);
    const activity = await access.available() ? await access.get<ActivityRecord>(activityKey(id)) : undefined;
    return c.json(activityHistory(activity, now, period, before));
  });

  const rosterView = async (roster: Awaited<ReturnType<typeof rollout.store.getTesterRoster>>) => {
    const profiles = await access.available() ? await access.getMany<AccessAccount>(roster.accountIds.map(id => 'account:' + id)) : new Map<string, AccessAccount>();
    return { ...roster, members: roster.accountIds.map(accountId => ({ accountId, login: profiles.get('account:' + accountId)?.login ?? null })) };
  };
  app.get('/v1/admin/testers', async c => c.json(await rosterView(await rollout.store.getTesterRoster())));
  app.post('/v1/admin/testers', async c => {
    const edit = TesterRosterSchema.safeParse(await c.req.json().catch(() => null));
    if (!edit.success) return err(ErrorCode.BadRequest, 400);
    const result = await access.atomic(async () => {
      for (const id of edit.data.accountIds) if (!await auth.getAccount(id)) return { missing: id } as const;
      const roster = await rollout.store.replaceTesterRoster(edit.data);
      return { roster: roster ? await rosterView(roster) : null } as const;
    });
    if ('missing' in result) return c.json({ error: 'no_such_account', accountId: result.missing }, 400);
    if (!result.roster) return c.json({ error: 'tester_conflict' }, 409);
    return c.json(result.roster);
  });

  app.get('/v1/admin/features', async (c) => {
    try {
      const features = await Promise.all(FeatureKeySchema.options.map(async (key) => ({
        key, ready: featureReady(rollout, key), settings: await rollout.store.get(key),
      })));
      return c.json({ features });
    } catch {
      return c.json({ error: 'feature_settings_unavailable' }, 503);
    }
  });
  app.post('/v1/admin/features/:key/check-account', async (c) => {
    if (!FeatureKeySchema.safeParse(c.req.param('key')).success)
      return c.json({ error: 'not_found' }, 404);
    const body = await c.req.json().catch(() => null);
    const id = TesterIdSchema.safeParse(body?.accountId);
    if (!id.success) return c.json({ error: 'bad_request' }, 400);
    return (await auth.getAccount(id.data))
      ? c.json({ exists: true })
      : c.json({ error: 'no_such_account' }, 404);
  });
  app.post('/v1/admin/features/:key', async (c) => {
    const key = FeatureKeySchema.safeParse(c.req.param('key'));
    if (!key.success) return c.json({ error: 'not_found' }, 404);
    const edit = FeatureEditSchema.safeParse(await c.req.json().catch(() => null));
    if (!edit.success) return c.json({ error: 'bad_request' }, 400);
    try {
      const result = await access.atomic(async () => {
        const current = await rollout.store.get(key.data);
        if (current.revision !== edit.data.expectedRevision) return { kind: 'conflict' } as const;
        const roster = await rollout.store.getTesterRoster();
        const next = roster.configured ? { ...edit.data, testAccountIds: [] } : edit.data;
        for (const id of next.testAccountIds) {
          if (!(await auth.getAccount(id))) return { kind: 'missing', id } as const;
        }
        const settings = await rollout.store.replace(key.data, next);
        return settings ? { kind: 'saved', settings } as const : { kind: 'conflict' } as const;
      });
      if (result.kind === 'missing') return c.json({ error: 'no_such_account', accountId: result.id }, 400);
      if (result.kind === 'conflict') return c.json({ error: 'feature_conflict' }, 409);
      return c.json({ key: key.data, ready: featureReady(rollout, key.data), settings: result.settings });
    } catch {
      return c.json({ error: 'feature_settings_unavailable' }, 503);
    }
  });

  app.post('/v1/admin/ai-bonus', async (c) => {
    const body = await c.req.json().catch(() => null);
    const id = TesterIdSchema.safeParse(body?.accountId);
    if (!id.success) return err(ErrorCode.BadRequest, 400);
    if (!await auth.getAccount(id.data)) return err(ErrorCode.NoSuchAccount, 404);
    const now = Date.now();
    const row = await ent.mutate(id.data, current => {
      const next = grantAiBonus(current, now);
      return { row: next ?? undefined, result: next };
    });
    if (!row) return c.json({ error: 'active_pro_required' }, 409);
    return c.json({ accountId: id.data, entitlement: evaluate(row, now) });
  });

  app.post('/v1/admin/grant', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { accountId?: unknown; days?: unknown; expectedPaidUntil?: unknown } | null;
    const id = typeof body?.accountId === 'string' ? body.accountId.trim() : '';
    const days = typeof body?.days === 'number' ? Math.trunc(body.days) : NaN;
    if (!id || !Number.isFinite(days) || days < 1 || days > MAX_GRANT_DAYS) return err(ErrorCode.BadRequest, 400);
    const expected = body?.expectedPaidUntil;
    if (expected !== undefined && expected !== null && (typeof expected !== 'number' || !Number.isSafeInteger(expected))) return err(ErrorCode.BadRequest, 400);

    // Existence lives in the AUTH store: an entitlement row is only created by a trial or a payment, so
    // `ent.get` answers null for a typo and for an ordinary free user alike. Without this a mistyped id
    // writes an orphan row for an account that cannot exist, and the real buyer is told it worked.
    // `mutate`, not get → put: the store's own contract says a plain read-modify-write is not good
    // enough for spending money. A grant issued while the user is burning AI quota would otherwise
    // write back a whole row and erase one of the two.
    const now = Date.now();
    const result = await access.atomic(async () => {
      if (!await auth.getAccount(id)) return { kind: 'missing' } as const;
      const row = await ent.mutate(id, (current) => {
        if (expected !== undefined && (current?.paidUntil ?? null) !== expected) return { result: null };
        const next = applyPayment(current, id, now, days);
        return { row: next, result: next };
      });
      return row ? { kind: 'granted', row } as const : { kind: 'conflict' } as const;
    });
    if (result.kind === 'missing') return err(ErrorCode.NoSuchAccount, 404);
    if (result.kind === 'conflict') return c.json({ error: 'grant_conflict' }, 409);
    const { row } = result;
    console.log(`[admin] granted ${days}d to ${id}, paid until ${new Date(row.paidUntil ?? 0).toISOString()}`);
    return c.json({ accountId: id, entitlement: evaluate(row, now) });
  });

  return app;
}
