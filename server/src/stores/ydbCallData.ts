import type { CallDataStore } from '../ai-call/store.js';
import { atomicQuery, query, TypedValues as T } from '../ydb.js';

export class YdbCallDataStore implements CallDataStore {
  private ready = false;
  async available(): Promise<boolean> {
    if (this.ready) return true;
    try {
      await query('SELECT account_id FROM ai_call_data LIMIT 0;');
      this.ready = true;
      return true;
    } catch (error) {
      if (error instanceof Error && /(?:path|table).*ai_call_data.*(?:does not exist|not found)|(?:cannot find|unknown) table.*ai_call_data/i.test(error.message)) return false;
      throw error;
    }
  }

  async get<T>(owner: string, key: string): Promise<T | undefined> {
    const [rows] = await query('DECLARE $a AS Utf8; DECLARE $k AS Utf8; SELECT payload, expires_at FROM ai_call_data WHERE account_id=$a AND record_key=$k;', { $a: T.utf8(owner), $k: T.utf8(key) });
    const row = rows[0];
    if (!row) return;
    const value = row.expires_at;
    const expiry = value instanceof Date ? value.getTime()
      : /^\d+$/.test(String(value)) ? Number(value) / 1000 : Date.parse(String(value));
    if (!Number.isFinite(expiry) || expiry <= Date.now()) return;
    return JSON.parse(String(row.payload)) as T;
  }

  async put<T>(owner: string, key: string, value: T, expiresAt: number): Promise<void> {
    await query('DECLARE $a AS Utf8; DECLARE $k AS Utf8; DECLARE $p AS Utf8; DECLARE $e AS Timestamp;' +
      'UPSERT INTO ai_call_data (account_id, record_key, payload, expires_at) VALUES ($a, $k, $p, $e);',
    { $a: T.utf8(owner), $k: T.utf8(key), $p: T.utf8(JSON.stringify(value)), $e: T.timestamp(new Date(expiresAt)) });
  }

  async purge(owner: string): Promise<void> {
    if (!await this.available()) return;
    await query('DECLARE $a AS Utf8; DELETE FROM ai_call_data WHERE account_id=$a;', { $a: T.utf8(owner) });
  }

  atomic<T>(work: () => Promise<T>): Promise<T> { return atomicQuery(work); }
}
