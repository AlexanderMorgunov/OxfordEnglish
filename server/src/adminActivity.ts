import { z } from 'zod';
import type { AccessStore } from './accessStore.js';

export const ACTIVITY_RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;
const SLOT_MS = 30_000;
const SLOTS = DAY_MS / SLOT_MS;
const BIT_BYTES = SLOTS / 8;
export const activityKey = (id: string) => 'activity:' + id;
export const ActivityEventSchema = z.enum([
  'active', 'day_complete', 'practice_answered', 'book_open',
  'review_session_completed', 'text_translate_free_success', 'text_translate_ai_success',
]);
export const ActivityBatchSchema = z.object({
  samples: z.array(z.object({
    at: z.number().int().nonnegative().safe(),
    kind: ActivityEventSchema,
    platform: z.enum(['web', 'android']),
  }).strict()).min(1).max(50),
}).strict();
type ActivityKind = z.infer<typeof ActivityEventSchema>;
type Platform = 'web' | 'android';
type Field = ActivityKind | Platform;
type ActivityDay = { start: number; bits: Partial<Record<Field, string>> };
export type ActivityRecord = { firstSeen: number; lastSeen: number; days: ActivityDay[] };
export type ActivitySample = z.infer<typeof ActivityBatchSchema>['samples'][number];

function decode(value?: string): Buffer {
  return value ? Buffer.from(value, 'base64') : Buffer.alloc(BIT_BYTES);
}
function setSlot(day: ActivityDay, field: Field, slot: number) {
  const bits = decode(day.bits[field]);
  const byte = slot >> 3;
  const mask = 1 << (slot & 7);
  if ((bits[byte] & mask) !== 0) return;
  bits[byte] |= mask;
  day.bits[field] = bits.toString('base64');
}
function slots(value: string | undefined, start: number, from: number, to: number): number[] {
  if (!value || start + DAY_MS <= from || start >= to) return [];
  const bits = decode(value);
  const result: number[] = [];
  for (let byte = 0; byte < bits.length; byte++) {
    if (!bits[byte]) continue;
    for (let bit = 0; bit < 8; bit++) {
      const at = start + (byte * 8 + bit) * SLOT_MS;
      if (at >= from && at < to && (bits[byte] & (1 << bit))) result.push(at);
    }
  }
  return result;
}

export async function recordActivity(access: AccessStore, accountId: string, samples: ActivitySample[], now: number): Promise<void> {
  await access.atomic(async () => {
    const key = activityKey(accountId);
    const current = await access.get<ActivityRecord>(key);
    const valid = samples.filter(sample => sample.at >= now - 180_000 && sample.at <= now + 5000);
    if (!valid.length) return;
    const first = Math.min(now, ...valid.map(sample => sample.at));
    const record: ActivityRecord = current ?? { firstSeen: first, lastSeen: first, days: [] };
    const cutoff = Math.floor((now - ACTIVITY_RETENTION_DAYS * DAY_MS) / DAY_MS) * DAY_MS;
    record.days = record.days.filter(day => day.start >= cutoff);
    record.firstSeen = Math.max(record.firstSeen, cutoff);
    for (const sample of valid) {
      const at = Math.min(sample.at, now);
      const start = Math.floor(at / DAY_MS) * DAY_MS;
      let day = record.days.find(item => item.start === start);
      if (!day) { day = { start, bits: {} }; record.days.push(day); }
      const slot = Math.floor((at - start) / SLOT_MS);
      setSlot(day, sample.kind, slot);
      if (sample.kind === 'active') setSlot(day, sample.platform, slot);
      record.lastSeen = Math.max(record.lastSeen, at);
    }
    await access.put(key, record, { accountId, expiresAt: now + ACTIVITY_RETENTION_DAYS * DAY_MS });
  });
}

const eventKinds = ActivityEventSchema.options.filter(kind => kind !== 'active');
type DailyActivity = { date: number; seconds: number; webSeconds: number; androidSeconds: number; events: Record<string, number>; active: boolean };
export function activitySummary(record: ActivityRecord | undefined, now: number) {
  if (!record) return null;
  const from = now - ACTIVITY_RETENTION_DAYS * DAY_MS;
  const to = now + 1;
  const periods = [1, 7, 30, 90].map(days => ({
    days, seconds: 0, active: false, sessions: 0, activityDays: 0, events: 0, previous: 0,
    firstDay: null as DailyActivity | null,
  }));
  const days = record.days.filter(day => day.start + DAY_MS > from).sort((a, b) => a.start - b.start).map(day => {
    const active = slots(day.bits.active, day.start, from, to);
    const eventTimes = eventKinds.map(kind => [kind, slots(day.bits[kind], day.start, from, to)] as const);
    const events = Object.fromEntries(eventTimes.filter(([, times]) => times.length).map(([kind, times]) => [kind, times.length]));
    const points = [...new Set([...active, ...eventTimes.flatMap(([, times]) => times)])].sort((a,b) => a-b);
    for (const period of periods) {
      const since = now - period.days * DAY_MS;
      if (day.start + DAY_MS <= since) continue;
      const observed = points.filter(at => at >= since);
      const seconds = active.filter(at => at >= since).length * SLOT_MS / 1000;
      const events = Object.fromEntries(eventTimes.map(([kind, times]) => [kind, times.filter(at => at >= since).length] as const).filter(([, count]) => count > 0));
      if (day.start < since) period.firstDay = {
        date: day.start, seconds, events, active: observed.length > 0,
        webSeconds: slots(day.bits.web, day.start, since, to).length * SLOT_MS / 1000,
        androidSeconds: slots(day.bits.android, day.start, since, to).length * SLOT_MS / 1000,
      };
      period.seconds += seconds;
      period.events += Object.values(events).reduce((n, count) => n + count, 0);
      if (observed.length) {
        period.activityDays++;
        period.active = true;
      }
      for (const at of observed) {
        if (!period.previous || at - period.previous > 5 * 60_000) period.sessions++;
        period.previous = at;
      }
    }
    return {
      date: day.start,
      seconds: active.length * SLOT_MS / 1000,
      webSeconds: slots(day.bits.web, day.start, from, to).length * SLOT_MS / 1000,
      androidSeconds: slots(day.bits.android, day.start, from, to).length * SLOT_MS / 1000,
      events, active: points.length > 0,
    };
  });
  return { firstSeen: record.firstSeen, lastSeen: record.lastSeen, days, periods: periods.map(({ previous: _previous, ...period }) => period) };
}

export async function activitySummaries(access: AccessStore, ids: string[], now: number) {
  const summaries = new Map<string, ReturnType<typeof activitySummary>>();
  // A fully populated 90-day bitmap record can approach 400 KB.
  const batchSize = 8;
  for (let offset = 0; offset < ids.length; offset += batchSize * 4) {
    const batches = Array.from({ length: 4 }, (_, i) =>
      ids.slice(offset + i * batchSize, offset + (i + 1) * batchSize)).filter(batch => batch.length);
    await Promise.all(batches.map(async batch => {
      const records = await access.getMany<ActivityRecord>(batch.map(activityKey));
      for (const id of batch) summaries.set(id, activitySummary(records.get(activityKey(id)), now));
    }));
  }
  return summaries;
}

export function activityHistory(record: ActivityRecord | undefined, now: number, period = 30, before = now + 1, limit = 30) {
  const from = now - period * DAY_MS;
  const to = Math.min(now + 1, before);
  const sessions: { startedAt: number; endedAt: number; seconds: number; eventCount: number; events: { at: number; kind: ActivityKind }[] }[] = [];
  if (!record) return { sessions, nextCursor: null };
  for (const day of [...record.days].sort((a,b) => b.start-a.start)) {
    const points = ActivityEventSchema.options.flatMap(kind =>
      slots(day.bits[kind], day.start, from, to).map(at => ({ at, kind }))).sort((a,b) => b.at-a.at);
    for (const point of points) {
      let session = sessions[sessions.length - 1];
      if (!session || session.startedAt - point.at > 5 * 60_000) {
        if (sessions.length >= limit) return { sessions, nextCursor: session.startedAt };
        session = { startedAt: point.at, endedAt: point.at, seconds: 0, eventCount: 0, events: [] };
        sessions.push(session);
      }
      session.startedAt = point.at;
      if (point.kind === 'active') session.seconds += SLOT_MS / 1000;
      else {
        session.eventCount++;
        if (session.events.length < 100) session.events.push(point);
      }
    }
  }
  return { sessions, nextCursor: null };
}
