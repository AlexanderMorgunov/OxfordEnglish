import { z } from 'zod';
import { PLANS } from './billing.js';

const PriceSchema = z.number().int().positive().max(100_000_000);
const PricesSchema = z.object({
  pro_month: PriceSchema,
  pro_quarter: PriceSchema,
  pro_year: PriceSchema,
}).strict();
const TimeSchema = z.number().int().nonnegative().max(253402300799999);
export type Prices = z.infer<typeof PricesSchema>;
export const ScheduledPricesSchema = z.object({ startsAt: TimeSchema, prices: PricesSchema }).strict();
const PriceHistorySchema = z.object({
  kind: z.enum(['regular', 'scheduled', 'cancelled']),
  at: TimeSchema,
  prices: PricesSchema.optional(),
  startsAt: TimeSchema.optional(),
}).strict();
export const regularPrices = (): Prices => ({
  pro_month: PLANS.pro_month.priceKopecks,
  pro_quarter: PLANS.pro_quarter.priceKopecks,
  pro_year: PLANS.pro_year.priceKopecks,
});
export const CampaignSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,60}$/),
    title: z.string().trim().min(1).max(80),
    startsAt: TimeSchema,
    endsAt: TimeSchema,
    prices: PricesSchema,
  })
  .strict()
  .refine((c) => c.endsAt > c.startsAt, 'End must follow start');
export const CatalogSettingsSchema = z
  .object({
    revision: z.number().int().nonnegative().safe(),
    campaign: CampaignSchema.nullable(),
    regularPrices: PricesSchema.optional(),
    scheduledPrices: ScheduledPricesSchema.nullable().optional(),
    priceHistory: z.array(PriceHistorySchema).max(30).optional(),
  })
  .strict();
export type CatalogSettings = z.infer<typeof CatalogSettingsSchema>;
export const CatalogEditSchema = CatalogSettingsSchema.omit({ priceHistory: true }).extend({
  expectedEffectivePriceAt: TimeSchema.nullable().optional(),
});
export type CatalogPricing = Pick<CatalogSettings, 'regularPrices' | 'scheduledPrices'>;
export class CatalogValidationError extends Error {}

export function effectivePriceAt(settings: CatalogSettings, now: number): number | null {
  const start = settings.scheduledPrices?.startsAt;
  return start !== undefined && start <= now ? start : null;
}

export function effectiveSettings(settings: CatalogSettings, now: number): CatalogSettings {
  const scheduled = settings.scheduledPrices;
  return {
    ...settings,
    regularPrices: scheduled && scheduled.startsAt <= now
      ? scheduled.prices : settings.regularPrices ?? regularPrices(),
    scheduledPrices: scheduled && scheduled.startsAt > now ? scheduled : null,
  };
}

export function nextCatalogSettings(
  current: CatalogSettings, campaign: CatalogSettings['campaign'], pricing: CatalogPricing | undefined, now: number
): CatalogSettings {
  const effective = effectiveSettings(current, now);
  const next = CatalogSettingsSchema.parse({
    ...effective, ...pricing, revision: current.revision + 1, campaign,
  });
  const scheduled = next.scheduledPrices;
  if (scheduled && scheduled.startsAt <= now) throw new CatalogValidationError('scheduled_price_in_past');
  const base = next.regularPrices ?? regularPrices();
  const discountBelow = (prices: Prices) => !campaign ||
    Object.keys(prices).every(key => campaign.prices[key as keyof Prices] < prices[key as keyof Prices]);
  if (campaign && campaign.endsAt > now &&
      ((!scheduled || campaign.startsAt < scheduled.startsAt) && !discountBelow(base) ||
       scheduled && campaign.endsAt > scheduled.startsAt && !discountBelow(scheduled.prices))) {
    throw new CatalogValidationError('campaign_price_conflict');
  }
  const history = [...(effective.priceHistory ?? [])];
  const equalPrices = (a: Prices, b: Prices) =>
    a.pro_month === b.pro_month && a.pro_quarter === b.pro_quarter && a.pro_year === b.pro_year;
  if (!equalPrices(base, effective.regularPrices ?? regularPrices()))
    history.unshift({ kind: 'regular', at: now, prices: base });
  const previous = effective.scheduledPrices;
  if (scheduled && (!previous || previous.startsAt !== scheduled.startsAt || !equalPrices(previous.prices, scheduled.prices)))
    history.unshift({ kind: 'scheduled', at: now, startsAt: scheduled.startsAt, prices: scheduled.prices });
  else if (!scheduled && previous)
    history.unshift({ kind: 'cancelled', at: now, startsAt: previous.startsAt, prices: previous.prices });
  next.priceHistory = history.slice(0, 30);
  return next;
}
export const initialCatalogSettings = (): CatalogSettings => ({
  revision: 0,
  campaign: {
    id: 'pro-november-2026',
    title: 'Неделя Pro',
    startsAt: Date.parse('2026-11-03T00:00:00+03:00'),
    endsAt: Date.parse('2026-11-11T00:00:00+03:00'),
    prices: { pro_month: 15000, pro_quarter: 39900, pro_year: 99000 },
  },
});

export interface BillingCatalogStore {
  get(): Promise<CatalogSettings>;
  replace(
    expectedRevision: number,
    campaign: CatalogSettings['campaign'],
    pricing?: CatalogPricing,
    expectedEffectivePriceAt?: number | null
  ): Promise<CatalogSettings | null>;
}
export class InMemoryBillingCatalogStore implements BillingCatalogStore {
  constructor(private settings = initialCatalogSettings()) {}
  async get() {
    return structuredClone(this.settings);
  }
  async replace(
    expectedRevision: number,
    campaign: CatalogSettings['campaign'],
    pricing?: CatalogPricing,
    expectedEffectivePriceAt?: number | null
  ) {
    const now = Date.now();
    if (this.settings.revision !== expectedRevision ||
        expectedEffectivePriceAt !== undefined && expectedEffectivePriceAt !== effectivePriceAt(this.settings, now)) return null;
    this.settings = structuredClone(nextCatalogSettings(this.settings, campaign, pricing, now));
    return this.get();
  }
}

export function catalogAt(
  settings: CatalogSettings,
  now: number,
  available: boolean
) {
  const configured = settings.campaign;
  const campaign =
    configured && configured.startsAt <= now && now < configured.endsAt
      ? configured
      : null;
  const effective = effectiveSettings(settings, now);
  const prices = effective.regularPrices ?? regularPrices();
  const boundaries = [
    configured && now < configured.startsAt ? configured.startsAt : campaign?.endsAt,
    effective.scheduledPrices?.startsAt,
  ].filter((value): value is number => value != null);
  return {
    available,
    serverTime: now,
    validUntil: boundaries.length ? Math.min(...boundaries) : null,
    campaign: campaign
      ? { id: campaign.id, title: campaign.title, endsAt: campaign.endsAt }
      : null,
    plans: Object.values(PLANS).map((p) => ({
      code: p.code,
      days: p.days,
      title: p.title,
      priceKopecks: campaign?.prices[p.code] ?? prices[p.code],
      regularPriceKopecks: prices[p.code],
    })),
  };
}
