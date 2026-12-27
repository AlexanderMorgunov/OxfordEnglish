import { Hono, type Context } from 'hono';
import { bearerClaims } from '../tokens.js';
import {
  featureAllowed, FEATURE_VALID_FOR_MS, GAME_FEATURE, TELEPHONING_FEATURE, initialFeatureSettings, type FeatureSettingsStore, type FeatureKey,
} from '../featureSettings.js';

export type GameRollout = {
  ready: boolean;
  telephoningReady?: boolean;
  store: FeatureSettingsStore;
};

export function featureReady(rollout: GameRollout, key: FeatureKey): boolean {
  return key === GAME_FEATURE ? rollout.ready : rollout.telephoningReady === true;
}

export function privateResponse(c: Context): void {
  c.header('Cache-Control', 'private, no-store');
  const vary = new Set((c.res.headers.get('Vary') ?? '').split(',').map((value) => value.trim().toLowerCase()));
  if (!vary.has('origin')) c.header('Vary', 'Origin', { append: true });
  if (!vary.has('authorization')) c.header('Vary', 'Authorization', { append: true });
}

export async function featureDecision(c: Context, rollout: GameRollout, key: FeatureKey) {
  try {
    const claims = await bearerClaims(c);
    if (c.req.header('authorization') !== undefined && !claims)
      return { status: 401, code: 'unauthorized' } as const;
    const ready = featureReady(rollout, key);
    const settings = ready ? await rollout.store.get(key) : initialFeatureSettings();
    return {
      status: 200,
      allowed: ready && featureAllowed(settings, claims?.sub),
      androidEnabled: settings.androidEnabled,
      revision: settings.revision,
      claims,
    } as const;
  } catch {
    return { status: 503, code: 'unavailable' } as const;
  }
}

export const gameDecision = (c: Context, rollout: GameRollout) => featureDecision(c, rollout, GAME_FEATURE);

export function featureRoutes(rollout: GameRollout) {
  return new Hono().get('/v1/features', async (c) => {
    const [game, telephoning] = await Promise.all([gameDecision(c, rollout), featureDecision(c, rollout, TELEPHONING_FEATURE)]);
    if (game.status !== 200) return c.json({ error: { code: game.code } }, game.status);
    if (telephoning.status !== 200) return c.json({ error: { code: telephoning.code } }, telephoning.status);
    return c.json({
      version: 1,
      validForMs: FEATURE_VALID_FOR_MS,
      features: {
        [GAME_FEATURE]: {
          allowed: game.allowed,
          androidAllowed: game.allowed && game.androidEnabled,
          revision: game.revision,
        },
        [TELEPHONING_FEATURE]: {
          allowed: telephoning.allowed,
          androidAllowed: telephoning.allowed && telephoning.androidEnabled,
          revision: telephoning.revision,
        },
      },
    });
  });
}
