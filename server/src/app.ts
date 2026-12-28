import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { authRoutes } from './routes/auth.js';
import { syncRoutes } from './routes/sync.js';
import { blobRoutes } from './routes/blobs.js';
import { accountRoutes } from './routes/account.js';
import { entitlementRoutes } from './routes/entitlement.js';
import { billingRoutes } from './routes/billing.js';
import { aiRoutes } from './routes/ai.js';
import { aiCallRoutes } from './routes/aiCall.js';
import { InMemoryCallDataStore } from './ai-call/store.js';
import { YdbCallDataStore } from './stores/ydbCallData.js';
import { voiceBudgetFromEnv } from './ai-call/voiceBudget.js';
import { speakCall } from './ai-call/voice.js';
import { totpRoutes } from './routes/totp.js';
import { adminRoutes, adminPage, ADMIN_TOKEN_MIN } from './routes/admin.js';
import { InMemoryAuthStore, type AuthStore } from './store.js';
import { InMemorySyncStore, type SyncStore } from './sync.js';
import { InMemoryBlobStore, type BlobStore } from './blobs.js';
import { InMemoryEntitlementStore, indexKeyConfigured, useEphemeralIndexKey, type EntitlementStore } from './entitlements.js';
import { InMemoryAiCacheStore, type AiCacheStore } from './ai.js';
import { InMemoryTotpStore, type TotpStore } from './totp.js';
import { InMemoryRecoveryNameStore, type RecoveryNameStore } from './recoveryName.js';
import { ydbConfigured } from './ydb.js';
import { YdbAuthStore } from './stores/ydbAuth.js';
import { YdbSyncStore } from './stores/ydbSync.js';
import { YcBlobStore } from './stores/ycBlob.js';
import { YdbEntitlementStore } from './stores/ydbEntitlement.js';
import { YdbAiCacheStore } from './stores/ydbAiCache.js';
import { YdbTotpStore } from './stores/ydbTotp.js';
import { YdbRecoveryNameStore } from './stores/ydbRecoveryName.js';
import { aiConfigured, AI_MODEL, createDeepseekCompleter, type Completer } from './aiProvider.js';
import { ProviderSpendBudget, spendLimitsFromEnv } from './aiSpendBudget.js';
import { jwks, bindAccessValidator } from './tokens.js';
import { ErrorCode } from './contract.js';
import { InMemoryAccessStore, type AccessStore, type CheckpointStore } from './accessStore.js';
import { YdbAccessStore } from './stores/ydbAccess.js';
import { AccessSecurity } from './accessSecurity.js';
import { AccountAccess } from './accountAccess.js';
import { accountAccessRoutes } from './routes/access.js';
import { InMemoryBillingCatalogStore, type BillingCatalogStore } from './billingCatalog.js';
import { YdbBillingCatalogStore } from './stores/ydbBillingCatalog.js';
import { gameCatalog, InMemoryGameStore, type GameStore } from './games.js';
import { YdbGameStore } from './stores/ydbGames.js';
import { gameRoutes } from './routes/games.js';
import { InMemoryFeatureSettingsStore, TELEPHONING_FEATURE, type FeatureSettingsStore } from './featureSettings.js';
import { YdbFeatureSettingsStore } from './stores/ydbFeatureSettings.js';
import { featureDecision, featureRoutes, privateResponse } from './routes/features.js';
import { telephoningRoutes } from './routes/telephoning.js';
import { privateCourseCatalogReady } from './ai-call/guidedCourseRemaining.js';
import { activityRoutes } from './routes/activity.js';

/** Build the API app. Storage is injectable (tests pass explicit stores); otherwise it picks the YDB +
 *  Object Storage impls when a real backend is configured (YDB_DATABASE set), else the in-memory skeleton
 *  (local/tests). Separated from index.ts so tests use `app.request(...)` in-process. */
export function createApp(
  store?: AuthStore,
  sync?: SyncStore,
  blobs?: BlobStore,
  ent?: EntitlementStore,
  aiCache?: AiCacheStore,
  completer?: Completer,
  totp?: TotpStore,
  names?: RecoveryNameStore,
  access?: AccessStore,
  catalog?: BillingCatalogStore,
  games?: GameStore,
  features?: FeatureSettingsStore,
): Hono {
  const real = ydbConfigured();
  // Without a real database there is no Lockbox either; a per-process key keeps dev and the in-process
  // smokes on the same code path as production instead of special-casing the hash.
  if (!real) useEphemeralIndexKey();
  if (real && !indexKeyConfigured()) console.warn('[entitlements] INDEX_HMAC_KEY missing — billing and the trial will answer 503');
  const authStore = store ?? (real ? new YdbAuthStore() : new InMemoryAuthStore());
  const syncStore = sync ?? (real ? new YdbSyncStore() : new InMemorySyncStore());
  const blobStore = blobs ?? (real ? new YcBlobStore() : new InMemoryBlobStore());
  const entStore = ent ?? (real ? new YdbEntitlementStore() : new InMemoryEntitlementStore());
  const aiCacheStore = aiCache ?? (real ? new YdbAiCacheStore() : new InMemoryAiCacheStore());
  const totpStore = totp ?? (real ? new YdbTotpStore() : new InMemoryTotpStore());
  const nameStore = names ?? (real ? new YdbRecoveryNameStore() : new InMemoryRecoveryNameStore());
  const catalogStore = catalog ?? (real ? new YdbBillingCatalogStore() : new InMemoryBillingCatalogStore());
  const gamesEnabled = process.env.GAMES_ENABLED === 'true' || games !== undefined;
  const gamesStore = games ?? (real ? new YdbGameStore() : new InMemoryGameStore());
  const featureStore = features ?? (real ? new YdbFeatureSettingsStore() : new InMemoryFeatureSettingsStore());
  const callStore = real ? new YdbCallDataStore() : new InMemoryCallDataStore();
  const managedCompleter = completer ?? createDeepseekCompleter(new ProviderSpendBudget(callStore, spendLimitsFromEnv(AI_MODEL)));
  const gameRegistry = gamesEnabled ? gameCatalog() : [];
  const privateBucket = process.env.TELEPHONING_S3_BUCKET;
  const voiceBudget = voiceBudgetFromEnv(real);
  const aiCallEnabled = process.env.AI_CALL_ENABLED === 'true';
  const rollout = {
    ready: gamesEnabled && gameRegistry.length > 0,
    get telephoningReady() {
      return process.env.TELEPHONING_ENABLED === 'true' && Boolean(privateBucket) &&
        privateBucket !== process.env.S3_BUCKET && privateBucket !== process.env.GAMES_S3_BUCKET &&
        aiCallEnabled && aiConfigured() &&
        (privateCourseCatalogReady || (!real && process.env.NODE_ENV !== 'production'));
    },
    store: featureStore,
  };
  const participants: CheckpointStore[] = [];
  for (const participant of [authStore, totpStore, nameStore, featureStore]) {
    if ('checkpoint' in participant && typeof participant.checkpoint === 'function') participants.push(participant as CheckpointStore);
  }
  const accessStore = access ?? (real ? new YdbAccessStore() : new InMemoryAccessStore(participants));
  const accessSecurity = new AccessSecurity(accessStore, authStore);
  const accessService = new AccountAccess(accessSecurity, totpStore, nameStore);
  const app = new Hono();

  const origins = (process.env.CORS_ORIGINS ?? 'https://dayenglish.ru,https://www.dayenglish.ru')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  /**
   * Answer every origin, and answer a stranger with the canonical one rather than with nothing.
   *
   * Handed a LIST, Hono omits `Access-Control-Allow-Origin` entirely for an origin it does not know —
   * and the API Gateway in front of us fills that gap with `*`. Measured on the live host: a preflight
   * from `https://dayenglish.ru` comes back with itself, one from `https://evil.example` comes back with
   * `*`. That approves the preflight, so the browser goes on to send the real request; only the RESPONSE
   * is then hidden from the attacker's page. The request still ran, which is the whole problem — the
   * per-IP limiter on `/v1/totp/recover*` is meant to stop the attempt, not to hide its answer, and a
   * page on any domain could spend it from thousands of its visitors' addresses.
   *
   * Naming an origin the caller does not have is what a browser rejects, so nothing downstream runs.
   * Fixing it here rather than in the gateway spec, which lives only in the cloud and is version
   * controlled nowhere.
   */
  const allowOrigin = (origin: string): string => (origins.includes(origin) ? origin : origins[0]!);
  app.use(
    '/v1/*',
    // DELETE is here for /v1/account — without it the browser preflight for delete-account fails.
    // PUT is for the dev stand-in upload route (/v1/blobs/data/:key): prod PUTs the presigned storage URL
    // instead, so this is unused there, but without it book-file upload cannot be exercised in a browser
    // against a local server at all — which is how it stayed untested end to end.
    cors({ origin: allowOrigin, allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], allowHeaders: ['content-type', 'authorization'], maxAge: 86400 })
  );

  /**
   * Reject an oversized body before it is read, let alone parsed.
   *
   * Per-field `.max()` in the schemas is not enough on its own: the body is buffered before zod ever
   * sees it. On a 512 MB instance at concurrency 16, where argon2id already reserves 19 MiB per hash,
   * a few multi-megabyte requests are a cheap unauthenticated way to push it into OOM — and because the
   * platform timeout is per-INSTANCE, one stall takes every co-tenant request down with it.
   *
   * 1 MB clears the largest legitimate request by a wide margin: a sync push is 500 changes and the AI
   * route caps input at 8 000 characters.
   */
  const MAX_BODY_BYTES = 1024 * 1024;
  app.use('/v1/*', async (c, next) => {
    if (c.req.path === '/v1/features' || c.req.path.startsWith('/v1/games/') || c.req.path.startsWith('/v1/telephoning/') || c.req.path.startsWith('/v1/ai-call/') ||
        c.req.path.startsWith('/v1/admin/features')) privateResponse(c);
    bindAccessValidator(c.req, (claims) => accessSecurity.validAccess(claims));
    const declared = Number(c.req.header('content-length') ?? '0');
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      return c.json({ error: { code: ErrorCode.InputTooLarge } }, 413);
    }
    return next();
  });

  app.onError((e, c) => {
    // eslint-disable-next-line no-console
    console.error('[api error]', e);
    return c.json({ error: { code: 'internal' } }, 500);
  });

  app.get('/health', (c) => c.text('ok'));
  app.get('/v1/.well-known/jwks.json', async (c) => c.json(await jwks()));
  app.route('/', authRoutes(authStore, accessSecurity));
  app.route('/', accountAccessRoutes(accessService));
  app.route('/', syncRoutes(syncStore, entStore));
  app.route('/', blobRoutes(blobStore, entStore));
  app.route('/', accountRoutes(authStore, syncStore, blobStore, entStore, totpStore, nameStore, accessStore, gamesStore, featureStore, callStore));
  app.route('/', activityRoutes(authStore, accessStore));
  app.route('/', featureRoutes(rollout));
  app.route('/', telephoningRoutes(rollout));
  if (gamesEnabled) app.route('/', gameRoutes(gamesStore, entStore, gameRegistry, rollout));
  app.route('/', entitlementRoutes(entStore));
  app.route('/', billingRoutes(entStore, catalogStore));
  app.route('/', aiRoutes(entStore, aiCacheStore, managedCompleter));
  if (aiCallEnabled) {
    app.use('/v1/ai-call/*', async (c, next) => {
      if (!real && process.env.NODE_ENV !== 'production' && process.env.TELEPHONING_LOCAL_PREVIEW === 'true') return next();
      const decision = await featureDecision(c, rollout, TELEPHONING_FEATURE);
      if (decision.status !== 200) return c.json({ error: { code: decision.code } }, decision.status);
      if (!decision.allowed) return c.json({ error: { code: 'feature_unavailable' } }, 403);
      await next();
    });
    app.route('/', aiCallRoutes(entStore, managedCompleter, speakCall, callStore, voiceBudget));
  }
  app.route('/', totpRoutes(authStore, totpStore, nameStore, accessSecurity));

  // Read here, not at module scope: an import-time read would make "no token → 404" depend on import
  // order and pass or fail by accident. Below the minimum length the surface is NOT mounted — warning
  // and mounting anyway would leave a guessable token as the only thing in front of granting plans.
  const adminToken = process.env.ADMIN_TOKEN ?? '';
  if (adminToken && adminToken.length < ADMIN_TOKEN_MIN) {
    console.warn(`[admin] ADMIN_TOKEN shorter than ${ADMIN_TOKEN_MIN} characters — admin routes not mounted`);
  } else if (adminToken) {
    app.route('/', adminRoutes(new Hono(), adminToken, authStore, entStore, catalogStore, rollout, accessStore, callStore, voiceBudget));
    app.get('/admin', (c) => {
      c.header('Cache-Control', 'private, no-store');
      c.header('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
      return c.html(adminPage());
    });
    console.log('[admin] admin routes mounted (ADMIN_TOKEN is set)');
  }

  return app;
}
