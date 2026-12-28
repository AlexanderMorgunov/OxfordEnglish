import { randomUUID } from 'node:crypto';
import type { ChatMessage } from './aiPrompts.js';
import type { CallDataStore } from './ai-call/store.js';

export type SpendLimits = {
  globalMicros: number;
  accountMicros: number;
  inputMicrosPerMillion: number;
  outputMicrosPerMillion: number;
};
export type TokenUsage = { prompt_tokens?: number; completion_tokens?: number };
type Reservation = { id: string; owner: string; key: string; expiresAt: number; micros: number };

export class ProviderBudgetUnavailable extends Error {
  constructor() { super('Managed AI provider budget unavailable'); }
}

const positive = (value: string | undefined, fallback: number) => {
  const parsed = Number(value ?? fallback);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
};

// These are pilot ceilings in USD microdollars, deliberately above the audited Flash rates.
export function spendLimitsFromEnv(model: string): SpendLimits | null {
  const flash = model === 'deepseek-v4-flash';
  const limits = {
    globalMicros: positive(process.env.AI_DEEPSEEK_GLOBAL_MONTHLY_MICROS, 5_000_000),
    accountMicros: positive(process.env.AI_DEEPSEEK_ACCOUNT_MONTHLY_MICROS, 1_000_000),
    inputMicrosPerMillion: positive(process.env.AI_DEEPSEEK_INPUT_MICROS_PER_MILLION, flash ? 500_000 : 0),
    outputMicrosPerMillion: positive(process.env.AI_DEEPSEEK_OUTPUT_MICROS_PER_MILLION, flash ? 2_000_000 : 0),
  };
  return Object.values(limits).every(value => value > 0) ? limits : null;
}

const cost = (limits: SpendLimits, input: number, output: number) =>
  Math.ceil((input * limits.inputMicrosPerMillion + output * limits.outputMicrosPerMillion) / 1_000_000);

export class ProviderSpendBudget {
  constructor(private readonly store: CallDataStore, private readonly limits: SpendLimits | null) {}

  async reserve(owner: string | undefined, messages: ChatMessage[], maxTokens: number, now = Date.now()): Promise<Reservation> {
    if (!this.limits || !owner || !Number.isSafeInteger(maxTokens) || maxTokens <= 0 || !await this.store.available()) throw new ProviderBudgetUnavailable();
    const limits = this.limits;
    // UTF-8 bytes with extra tokenizer/framing allowance, charged at the uncached rate.
    const inputBound = 1024 + messages.reduce((sum, message) => sum + Buffer.byteLength(message.content, 'utf8') * 2 + 128, 0);
    const micros = cost(limits, inputBound, maxTokens);
    if (!Number.isSafeInteger(micros) || micros <= 0) throw new ProviderBudgetUnavailable();
    const date = new Date(now);
    const key = `deepseek-spend:${date.getUTCFullYear()}-${date.getUTCMonth() + 1}`;
    const expiresAt = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 3);
    const reservation: Reservation = { id: randomUUID(), owner, key, expiresAt, micros };
    return this.store.atomic(async () => {
      const existing = await this.store.get<Reservation>(owner, 'deepseek-attempt:' + reservation.id);
      if (existing) return existing;
      if (await this.store.get<boolean>('', key + ':paused')) throw new ProviderBudgetUnavailable();
      const global = await this.store.get<number>('', key) ?? 0;
      const account = await this.store.get<number>(owner, key) ?? 0;
      if (global + micros > limits.globalMicros || account + micros > limits.accountMicros) throw new ProviderBudgetUnavailable();
      await this.store.put('', key, global + micros, expiresAt);
      await this.store.put(owner, key, account + micros, expiresAt);
      await this.store.put(owner, 'deepseek-attempt:' + reservation.id, reservation, expiresAt);
      return reservation;
    });
  }

  async settle(reservation: Reservation, usage: TokenUsage | undefined): Promise<void> {
    if (!this.limits || !usage) return;
    const { prompt_tokens: input, completion_tokens: output } = usage;
    if (input == null || output == null || !Number.isSafeInteger(input) || !Number.isSafeInteger(output) || input < 0 || output < 0) return;
    const actual = cost(this.limits, input, output);
    if (!Number.isSafeInteger(actual) || actual <= 0) return;
    const delta = actual - reservation.micros;
    await this.store.atomic(async () => {
      const recordKey = 'deepseek-attempt:' + reservation.id;
      const record = await this.store.get<Reservation & { settled?: boolean }>(reservation.owner, recordKey);
      if (!record || record.settled) return;
      const global = await this.store.get<number>('', reservation.key);
      const account = await this.store.get<number>(reservation.owner, reservation.key);
      if (global == null || account == null) return;
      await this.store.put('', reservation.key, Math.max(0, global + delta), reservation.expiresAt);
      await this.store.put(reservation.owner, reservation.key, Math.max(0, account + delta), reservation.expiresAt);
      await this.store.put(reservation.owner, recordKey, { ...record, settled: true }, reservation.expiresAt);
      if (delta > 0) await this.store.put('', reservation.key + ':paused', true, reservation.expiresAt);
    });
  }
}
