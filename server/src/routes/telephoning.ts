import { Hono } from 'hono';
import { z } from 'zod';
import { TELEPHONING_FEATURE } from '../featureSettings.js';
import { signPrivateAsset, type GameAssetSigner } from '../stores/gameAssets.js';
import { featureDecision, type GameRollout } from './features.js';

export const TELEPHONING_PREFIX = 'english-for-telephoning';
const MediaPath = z.string().regex(/^media\/(?:audio\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(?:mp3|wav)|images\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(?:png|jpg|svg))$/);
const MediaRequest = z.object({ paths: z.array(MediaPath).min(1).max(100) }).strict();
const MEDIA_TTL = 45 * 60;

const sign: GameAssetSigner = (path, ttl) => signPrivateAsset(process.env.TELEPHONING_S3_BUCKET, `${TELEPHONING_PREFIX}/${path}`, ttl);

export function telephoningRoutes(rollout: GameRollout, signAsset = sign) {
  const app = new Hono();
  app.use('/v1/telephoning/*', async (c, next) => {
    const decision = await featureDecision(c, rollout, TELEPHONING_FEATURE);
    if (decision.status !== 200) return c.json({ error: { code: decision.code } }, decision.status);
    if (!decision.allowed) return c.json({ error: { code: 'feature_unavailable' } }, 403);
    await next();
  });
  app.on('GET', ['/v1/telephoning/pack', '/v1/telephoning/updates'], async (c) => {
    try {
      const url = await signAsset(c.req.path.endsWith('/updates') ? 'updates.json' : 'bundle.json', 120);
      return url ? c.json({ url }) : c.json({ error: { code: 'unavailable' } }, 503);
    } catch {
      return c.json({ error: { code: 'unavailable' } }, 503);
    }
  });
  app.post('/v1/telephoning/media', async (c) => {
    const parsed = MediaRequest.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: { code: 'bad_request' } }, 400);
    try {
      const entries = await Promise.all([...new Set(parsed.data.paths)].map(async path => {
        const url = await signAsset(path, MEDIA_TTL);
        if (!url) throw new Error('Private asset unavailable');
        return [path, url];
      }));
      return c.json({ urls: Object.fromEntries(entries) });
    } catch {
      return c.json({ error: { code: 'unavailable' } }, 503);
    }
  });
  return app;
}
