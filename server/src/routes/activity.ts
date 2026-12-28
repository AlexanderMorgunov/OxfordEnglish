import { Hono } from 'hono';
import { bearerClaims } from '../tokens.js';
import type { AccessStore } from '../accessStore.js';
import type { AuthStore } from '../store.js';
import { ipBucketLimiter } from '../rateLimit.js';
import { ActivityBatchSchema, recordActivity } from '../adminActivity.js';

export function activityRoutes(auth: AuthStore, access: AccessStore) {
  const app = new Hono();
  app.use('/v1/activity', ipBucketLimiter(60, 4));
  app.post('/v1/activity', async c => {
    c.header('Cache-Control', 'private, no-store');
    const claims = await bearerClaims(c);
    if (!claims) return c.json({ error: { code: 'unauthorized' } }, 401);
    const body = ActivityBatchSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: { code: 'bad_request' } }, 400);
    if (!await access.available()) return c.json({ error: { code: 'unavailable' } }, 503);
    const recorded = await access.atomic(async () => {
      if (!await auth.getAccount(claims.sub)) return false;
      await recordActivity(access, claims.sub, body.data.samples, Date.now());
      return true;
    });
    return recorded ? c.json({ ok: true }) : c.json({ error: { code: 'unauthorized' } }, 401);
  });
  return app;
}
