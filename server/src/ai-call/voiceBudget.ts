import type { CallDataStore } from './store.js';

export type VoiceBudget = { globalChars: number; accountChars: number };

export function voiceBudgetFromEnv(production: boolean): VoiceBudget | null {
  const globalChars = Number(process.env.AI_CALL_VOICE_MONTHLY_CHARS ?? (production ? 0 : 30_000));
  const accountChars = Number(process.env.AI_CALL_VOICE_ACCOUNT_MONTHLY_CHARS ?? (production ? 0 : 3_000));
  if (!Number.isSafeInteger(globalChars) || !Number.isSafeInteger(accountChars) || globalChars <= 0 || accountChars <= 0) return null;
  return { globalChars, accountChars };
}

export async function useVoiceBudget(store: CallDataStore, limits: VoiceBudget, owner: string, chars: number, reserve: boolean, now = Date.now()): Promise<boolean> {
  const date = new Date(now);
  const key = `voice:${date.getUTCFullYear()}-${date.getUTCMonth() + 1}`;
  const expiresAt = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 2);
  return store.atomic(async () => {
    const total = await store.get<number>('', key) ?? 0;
    const personal = await store.get<number>(owner, key) ?? 0;
    if (total + chars > limits.globalChars || personal + chars > limits.accountChars) return false;
    if (reserve) {
      await store.put('', key, total + chars, expiresAt);
      await store.put(owner, key, personal + chars, expiresAt);
    }
    return true;
  });
}
