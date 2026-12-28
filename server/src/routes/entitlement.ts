import { Hono } from 'hono';
import { ErrorCode, TrialClaimRequestSchema, RedeemRequestSchema } from '../contract.js';
import { bearerClaims } from '../tokens.js';
import { evaluate, installHash, indexKeyConfigured, type EntitlementStore } from '../entitlements.js';

const err = (code: string, status: 400 | 401 | 409 | 503) => Response.json({ error: { code } }, { status });

/** Mount `/v1/entitlement`. Every gate reads the store rather than a token claim — entitlement can drop
 *  mid-token (refund, lapse, quota) and an hour-long access token cannot be revoked. */
export function entitlementRoutes(store: EntitlementStore): Hono {
  const app = new Hono();

  app.get('/v1/entitlement', async (c) => {
    const claims = await bearerClaims(c);
    if (!claims) return err(ErrorCode.Unauthorized, 401);
    return c.json(evaluate(await store.get(claims.sub), Date.now()));
  });

  app.post('/v1/entitlement/trial', async (c) => {
    const claims = await bearerClaims(c);
    if (!claims) return err(ErrorCode.Unauthorized, 401);
    const body = TrialClaimRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(ErrorCode.BadRequest, 400);

    // Minting a trial without the key would write an install marker bound to nobody.
    if (!indexKeyConfigured()) return err(ErrorCode.BillingUnavailable, 503);
    const now = Date.now();
    const result = await store.claimTrial(claims.sub, installHash(body.data.installId), now);
    if (result.status === 'already_claimed') return err(ErrorCode.TrialAlreadyClaimed, 409);
    return c.json(evaluate(result.row, now));
  });

  app.post('/v1/entitlement/redeem', async (c) => {
    const claims = await bearerClaims(c);
    if (!claims) return err(ErrorCode.Unauthorized, 401);
    const body = RedeemRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(ErrorCode.BadRequest, 400);

    const now = Date.now();
    const res = await store.redeemInto(body.data.grantToken, claims.sub, now);
    if (res.status === 'invalid') return err(ErrorCode.GrantInvalid, 400);
    // `already` is not a failure: the grant is this account's own and its days are on the row. Saying
    // "invalid" here is what left a buyer whose answer was lost retrying a purchase they already had.
    return c.json(evaluate(res.row, now));
  });

  return app;
}
