import type { CallDataStore } from './store.js';
import { readVoiceSubscription, type VoiceSubscription } from './voice.js';

export type VoiceBudget = {
  globalChars: number;
  accountChars: number;
  provider?: { subscription: (signal?: AbortSignal) => Promise<VoiceSubscription>; maxCreditsPerChar: number; reserveCredits: number };
};
export type VoiceWindow = {
  key: string;
  expiresAt: number;
  resetAt: number;
  checkedAt: number;
  freshUntil: number;
  remainingCredits: number;
  initialRemaining: number;
  completedBefore: number;
  completionObservations: { at: number; credits: number }[];
  carryoverCredits: number;
};
const SNAPSHOT = 'voice:provider-subscription';
const SNAPSHOT_MS = 60_000;
const RECONCILE_MS = 5 * 60_000;
const cycleKey = (resetAt: number) => 'voice:provider-cycle:' + resetAt;
const completedKey = (key: string) => key + ':completed-credits';
const creditsKey = (key: string) => key + ':credits';
const expiry = (resetAt: number) => resetAt + 3 * 86_400_000;

export function voiceBudgetFromEnv(production: boolean): VoiceBudget | null {
  const globalChars = Number(process.env.AI_CALL_VOICE_MONTHLY_CHARS ?? (production ? 0 : 30_000));
  const accountChars = Number(process.env.AI_CALL_VOICE_ACCOUNT_MONTHLY_CHARS ?? (production ? 0 : 3_000));
  if (!Number.isSafeInteger(globalChars) || !Number.isSafeInteger(accountChars) || globalChars <= 0 || accountChars <= 0) return null;
  if (!production && !process.env.ELEVENLABS_API_KEY) return { globalChars, accountChars };
  const maxCreditsPerChar = Number(process.env.AI_CALL_VOICE_MAX_CREDITS_PER_CHAR ?? 1);
  const reserveCredits = Number(process.env.AI_CALL_VOICE_RESERVE_CREDITS ?? 6_000);
  if (!Number.isFinite(maxCreditsPerChar) || maxCreditsPerChar <= 0 || !Number.isSafeInteger(reserveCredits) || reserveCredits < 0) return null;
  return { globalChars, accountChars, provider: { subscription: readVoiceSubscription, maxCreditsPerChar, reserveCredits } };
}

export async function voiceWindow(store: CallDataStore, budget: VoiceBudget, now = Date.now(), signal?: AbortSignal): Promise<VoiceWindow | undefined> {
  if (!budget.provider) return;
  const old = await store.get<VoiceWindow>('', SNAPSHOT);
  if (old && old.freshUntil > now && old.resetAt > now) return old;
  const completed = old ? await store.get<number>('', completedKey(old.key)) ?? 0 : 0;
  let subscription: VoiceSubscription;
  try { subscription = await budget.provider.subscription(signal); } catch { return; }
  if (!Number.isSafeInteger(subscription.resetAt) || subscription.resetAt <= now ||
      !Number.isSafeInteger(subscription.remainingCredits) || subscription.remainingCredits < 0) return;
  return store.atomic(async () => {
    const latest = await store.get<VoiceWindow>('', SNAPSHOT);
    if (latest && latest.checkedAt >= now && latest.freshUntil > now && latest.resetAt > now) return latest;
    const key = cycleKey(subscription.resetAt);
    const previous = latest ?? old;
    const sameCycle = previous?.key === key;
    let carryoverCredits = sameCycle ? previous?.carryoverCredits ?? 0 : 0;
    if (previous && !sameCycle) {
      const previousTotal = await store.get<number>('', creditsKey(previous.key)) ?? 0;
      // A response completed just before reset may be billed in the new cycle.
      carryoverCredits = Math.max(0, previousTotal - previous.completedBefore);
    }
    // Provider counters can lag completed HTTP responses. Only mature completion observations
    // can reduce the outstanding reservation against a later balance, and the initial ceiling
    // still bounds all reservations in this actual subscription cycle.
    const observations = sameCycle ? [...(previous?.completionObservations ?? [])] : [];
    observations.push({ at: now, credits: old?.key === key ? completed : 0 });
    const mature = observations.filter(value => value.at <= now - RECONCILE_MS);
    const completedBefore = Math.max(sameCycle ? previous?.completedBefore ?? 0 : 0, ...mature.map(value => value.credits), 0);
    const window: VoiceWindow = {
      key, expiresAt: expiry(subscription.resetAt), resetAt: subscription.resetAt,
      checkedAt: now, freshUntil: Math.min(now + SNAPSHOT_MS, subscription.resetAt),
      remainingCredits: subscription.remainingCredits,
      initialRemaining: sameCycle ? previous?.initialRemaining ?? subscription.remainingCredits : subscription.remainingCredits,
      completedBefore, completionObservations: observations.filter(value => value.at > now - RECONCILE_MS),
      carryoverCredits,
    };
    await store.put('', SNAPSHOT, window, window.expiresAt);
    return window;
  });
}

/** Read-only owner projection of the same usage key that the reservation path uses. */
export async function readVoiceUsage(store: CallDataStore, budget: VoiceBudget, owner: string, now: number) {
  const date = new Date(now);
  if (budget.provider) {
    const window = await store.get<VoiceWindow>('', SNAPSHOT);
    if (!window || window.resetAt <= now) return null;
    return { used: await store.get<number>(owner, window.key) ?? 0, limit: budget.accountChars, resetsAt: window.resetAt, providerCycle: true };
  }
  const key = `voice:${date.getUTCFullYear()}-${date.getUTCMonth() + 1}`;
  return { used: await store.get<number>(owner, key) ?? 0, limit: budget.accountChars, resetsAt: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1), providerCycle: false };
}

export async function useVoiceBudget(store: CallDataStore, limits: VoiceBudget, owner: string, chars: number,
  reserve: boolean, now = Date.now(), window?: VoiceWindow): Promise<boolean> {
  if (!Number.isSafeInteger(chars) || chars <= 0) return false;
  const date = new Date(now);
  const key = window?.key ?? `voice:${date.getUTCFullYear()}-${date.getUTCMonth() + 1}`;
  const expiresAt = window?.expiresAt ?? Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 2);
  return store.atomic(async () => {
    const total = await store.get<number>('', key) ?? 0;
    const personal = await store.get<number>(owner, key) ?? 0;
    if (total + chars > limits.globalChars || personal + chars > limits.accountChars) return false;
    if (limits.provider) {
      const latest = await store.get<VoiceWindow>('', SNAPSHOT);
      if (!window || !latest || latest.key !== key || latest.freshUntil <= now || latest.resetAt <= now) return false;
      const credits = await store.get<number>('', creditsKey(key)) ?? 0;
      const next = Math.ceil(chars * limits.provider.maxCreditsPerChar);
      const reserveCredits = limits.provider.reserveCredits + latest.carryoverCredits;
      if (credits + next + reserveCredits > latest.initialRemaining ||
          Math.max(0, credits - latest.completedBefore) + next + reserveCredits > latest.remainingCredits) return false;
      if (reserve) await store.put('', creditsKey(key), credits + next, expiresAt);
    }
    if (reserve) {
      await store.put('', key, total + chars, expiresAt);
      await store.put(owner, key, personal + chars, expiresAt);
    }
    return true;
  });
}

// A successful response is known to have completed before a later balance observation.
// Unknown/failed provider attempts remain outstanding for the rest of the cycle.
export async function completeVoiceBudget(store: CallDataStore, budget: VoiceBudget, window: VoiceWindow | undefined, reservationId: string, chars: number) {
  if (!window || !budget.provider) return;
  const credits = Math.ceil(chars * budget.provider.maxCreditsPerChar);
  await store.atomic(async () => {
    const key = window.key + ':done:' + reservationId;
    if (await store.get<boolean>('', key)) return;
    const completed = await store.get<number>('', completedKey(window.key)) ?? 0;
    await store.put('', completedKey(window.key), completed + credits, window.expiresAt);
    await store.put('', key, true, window.expiresAt);
  });
}
