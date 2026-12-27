/**
 * Write-through layer (slice 2d). Every local mutation of a synced store goes through here so the row
 * is stamped with sync metadata (`updatedAt`/`updatedBy`, plus `statusUpdatedAt` for wordStatus and a
 * global `syncId` for the append-only stores) and, when an account is active, marked dirty for the next
 * push. Anonymous users get the stamp (keeping data sync-ready) but no dirty marker — on first login,
 * reconcile enqueues every local row wholesale, so nothing is missed.
 *
 * NOTE (deferred): hard deletes (removing a book/bookmark) do NOT yet propagate — a delete on one device
 * can be resurrected by a pull on another. Soft-delete + read-filtering + tombstones is a later slice.
 */
import { db, EPOCH_SENTINEL, type BookRecord, type Bookmark, type CheckpointResult, type ExerciseAttempt, type SettingRecord, type SrsCard, type WordStatus } from '@/db/db';
import { accountsEnabled } from '@/features/account/config';
import { useAccount } from '@/features/account/store';
import { getInstallId } from './meta';
import { markDirty, type SyncedRow } from './engine';
import { isDeleted, type SyncedStore } from './resolve';
import { nudgeSync } from './run';
import { captureDataScope, getDataOwnerRevision, requireDataScope } from '@/features/account/dataScope';

/** True when writes should be tracked for push (a backend is configured AND the user is signed in). */
export function isSyncing(): boolean {
  return accountsEnabled() && useAccount.getState().status === 'authenticated';
}
const syncActive = isSyncing;

/** Mark a row dirty and schedule a push — the single "this changed, sync it" call. */
async function dirty(store: Parameters<typeof markDirty>[0], row: object): Promise<void> {
  if (!syncActive()) return;
  await markDirty(store, row as SyncedRow);
  nudgeSync();
}

async function installId(): Promise<string> {
  try {
    return await getInstallId();
  } catch {
    return 'local';
  }
}

async function newSyncId(): Promise<string> {
  return `${await installId()}:${crypto.randomUUID()}`;
}

/** Natural creation time to backfill `updatedAt` for an imported row (never `now()` — F11). */
function importCreation(store: SyncedStore, r: Record<string, unknown>): number {
  if (store === 'wordStatus') return (r.firstSeenAt as number) ?? EPOCH_SENTINEL;
  if (store === 'books') return (r.addedAt as number) ?? EPOCH_SENTINEL;
  if (store === 'bookmarks') return (r.createdAt as number) ?? EPOCH_SENTINEL;
  if (store === 'srsCards') {
    const lr = (r.card as { last_review?: unknown } | undefined)?.last_review;
    return lr ? new Date(lr as string).getTime() : EPOCH_SENTINEL;
  }
  return (r.timestamp as number) ?? EPOCH_SENTINEL; // attempts / checkpoints
}

/**
 * Stamp sync-meta on rows being bulk-imported (backup restore / .online migration) so they carry a global
 * `syncId` (append-only) + meta and thus sync correctly later. Rows that ALREADY carry meta (a sync-aware
 * backup from another install) keep it — their identity/timing is preserved. Pure (takes a pre-fetched
 * install id) so it can run inside a Dexie transaction. See stampForImport's callers.
 */
export function stampImported<T extends object>(store: SyncedStore, rows: T[], installId: string): T[] {
  return rows.map((r) => {
    const out = { ...(r as Record<string, unknown>) };
    if (out.updatedBy == null) out.updatedBy = installId;
    if (out.updatedAt == null) out.updatedAt = importCreation(store, out);
    if (store === 'wordStatus' && out.statusUpdatedAt == null) out.statusUpdatedAt = out.updatedAt;
    if ((store === 'attempts' || store === 'checkpoints') && out.syncId == null) out.syncId = `${installId}:${crypto.randomUUID()}`;
    return out as T;
  });
}

/** After a restore, enqueue the given stores' rows for push (only when signed in). Broad by design —
 *  restore is a one-shot action, and markDirty dedupes, so re-queuing already-synced rows is harmless. */
export async function enqueueForPush(stores: SyncedStore[]): Promise<void> {
  if (!isSyncing()) return;
  for (const store of stores) {
    const rows = (await db.table(store).toArray()) as SyncedRow[];
    for (const row of rows) {
      // Guard a malformed legacy row: an append-only row with no syncId would enqueue as id 'undefined'
      // and silently merge with every other such row. Skip it (v7/import stamping covers real rows).
      if ((store === 'attempts' || store === 'checkpoints') && !row.syncId) continue;
      await markDirty(store, row);
    }
  }
}

/** Read the stable install id (for stamping imports outside a store setter). */
export function currentInstallId(): Promise<string> {
  return installId();
}

/** Add an append-only event (attempt/checkpoint) with a fresh global `syncId` + meta. */
export async function addAttempt(
  attempt: Omit<ExerciseAttempt, 'id' | 'syncId'>,
  currentScope?: () => boolean
): Promise<void> {
  const ownerRevision = getDataOwnerRevision();
  const ownsData = currentScope ?? (() => getDataOwnerRevision() === ownerRevision);
  const row: ExerciseAttempt = { ...attempt, syncId: await newSyncId(), updatedAt: attempt.timestamp, updatedBy: await installId() };
  const syncing = syncActive();
  await db.transaction('rw', [db.attempts, db.pending], async () => {
    requireDataScope(ownsData);
    await db.attempts.add(row);
    if (syncing) await markDirty('attempts', row as unknown as SyncedRow);
    requireDataScope(ownsData);
  });
  if (syncing && ownsData()) nudgeSync();
}

export async function addCheckpoint(result: Omit<CheckpointResult, 'id' | 'syncId'>): Promise<void> {
  const row: CheckpointResult = { ...result, syncId: await newSyncId(), updatedAt: result.timestamp, updatedBy: await installId() };
  await db.checkpoints.add(row);
  await dirty('checkpoints', row);
}

/** Add a new SRS card (skips if it exists — never resets a live schedule), stamped + marked dirty. */
export async function addSrsCard(
  card: SrsCard,
  currentScope = captureDataScope()
): Promise<boolean> {
  const writer = await installId();
  const syncing = syncActive();
  const added = await db.transaction(
    'rw',
    [db.srsCards, db.pending],
    async () => {
      if (!currentScope() || (await db.srsCards.get(card.id))) return false;
      const row: SrsCard = {
        ...card,
        updatedAt: Date.now(),
        updatedBy: writer,
      };
      await db.srsCards.add(row);
      if (syncing) await markDirty('srsCards', row as unknown as SyncedRow);
      return true;
    }
  );
  if (added && syncing && currentScope()) nudgeSync();
  return added;
}

export async function putSrsCard(card: SrsCard): Promise<void> {
  const row: SrsCard = { ...card, updatedAt: Date.now(), updatedBy: await installId() };
  await db.srsCards.put(row);
  await dirty('srsCards', row);
}

export async function patchSrsCard(
  id: string,
  patch: Partial<SrsCard>
): Promise<void> {
  await mutateSrsCard(id, (current) => ({ ...current, ...patch }));
}

/** Serialize content, scheduling and deletion against the latest row, including dirty tracking. */
export async function mutateSrsCard(
  id: string,
  update: (
    current: SrsCard
  ) => SrsCard | undefined | Promise<SrsCard | undefined>,
  currentScope = captureDataScope(),
  after?: (row: SrsCard) => Promise<void>
): Promise<SrsCard | undefined> {
  const writer = await installId();
  const syncing = syncActive();
  const saved = await db.transaction(
    'rw',
    [db.srsCards, db.pending, db.wordStatus, db.reviewLog, db.translations],
    async () => {
      if (!currentScope()) return;
      const current = await db.srsCards.get(id);
      if (!current || isDeleted(current)) return;
      const next = await update(current);
      if (!next || !currentScope()) return;
      const row = {
        ...next,
        updatedAt: isDeleted(next)
          ? current.updatedAt
          : Math.max(Date.now(), (current.updatedAt ?? 0) + 1),
        updatedBy: writer,
      };
      await db.srsCards.put(row);
      if (syncing) await markDirty('srsCards', row as unknown as SyncedRow);
      if (after) await after(row);
      return row;
    }
  );
  if (saved && syncing && currentScope()) nudgeSync();
  return saved;
}

/** Put a word status. `statusUpdatedAt` bumps only when the status value actually changes (F6). */
export async function putWordStatus(row: WordStatus, current = captureDataScope()): Promise<void> {
  const writer = await installId();
  const syncing = syncActive();
  await db.transaction('rw', [db.wordStatus, db.pending], async () => {
    requireDataScope(current);
    const existing = await db.wordStatus.get(row.word);
    requireDataScope(current);
    const now = Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1);
    const full: WordStatus = {
      ...row, updatedAt: now, updatedBy: writer,
      statusUpdatedAt: existing?.status !== row.status ? now : (existing?.statusUpdatedAt ?? now),
    };
    await db.wordStatus.put(full);
    if (syncing) await markDirty('wordStatus', { ...full });
    requireDataScope(current);
  });
  if (syncing && current()) nudgeSync();
}

export async function restoreSrsCard(id: string, current = captureDataScope()): Promise<SrsCard | undefined> {
  const writer = await installId(), syncing = syncActive();
  const saved = await db.transaction('rw', [db.srsCards, db.pending], async () => {
    requireDataScope(current);
    const previous = await db.srsCards.get(id);
    if (!previous || !isDeleted(previous)) return;
    const row: SrsCard = {
      ...previous, deletedAt: undefined,
      updatedAt: Math.max(Date.now(), (previous.updatedAt ?? 0) + 1, (previous.deletedAt ?? 0) + 1),
      updatedBy: writer,
    };
    await db.srsCards.put(row);
    if (syncing) await markDirty('srsCards', { ...row });
    requireDataScope(current);
    return row;
  });
  if (saved && syncing && current()) nudgeSync();
  return saved;
}

export async function addBook(record: BookRecord, current = captureDataScope()): Promise<void> {
  const row: BookRecord = { ...record, updatedAt: Date.now(), updatedBy: await installId() };
  const syncing = syncActive();
  await db.transaction('rw', [db.books, db.pending], async () => {
    requireDataScope(current);
    await db.books.add(row);
    if (syncing) await markDirty('books', { ...row });
    requireDataScope(current);
  });
  if (syncing && current()) nudgeSync();
}

export async function patchBook(id: string, patch: Partial<BookRecord>, owner = captureDataScope()): Promise<void> {
  requireDataScope(owner);
  const writer = await installId();
  const syncing = syncActive();
  await db.transaction('rw', [db.books, db.pending], async () => {
    requireDataScope(owner);
    const previous = await db.books.get(id);
    requireDataScope(owner);
    if (!previous || isDeleted(previous)) return;
    const row: BookRecord = { ...previous, ...patch, updatedAt: Math.max(Date.now(), (previous.updatedAt ?? 0) + 1), updatedBy: writer };
    await db.books.put(row);
    if (syncing) await markDirty('books', { ...row });
    requireDataScope(owner);
  });
  if (syncing && owner()) nudgeSync();
}

async function writeBookmarkAt(bookmark: Bookmark, toggle: boolean, current: () => boolean): Promise<{ bookmark: Bookmark; added: boolean }> {
  requireDataScope(current);
  const writer = await installId();
  const syncing = syncActive();
  const result = await db.transaction('rw', [db.bookmarks, db.pending], async () => {
    requireDataScope(current);
    const rows = await db.bookmarks.where('[bookKey+page+paragraph]')
      .equals([bookmark.bookKey, bookmark.page, bookmark.paragraph]).toArray();
    requireDataScope(current);
    const existing = rows.filter((row) => !isDeleted(row) && (row.sentence ?? null) === (bookmark.sentence ?? null));
    if (existing.length) {
      if (toggle) {
        for (const previous of existing) {
          if (syncing) {
            const row: Bookmark = { ...previous, deletedAt: Math.max(Date.now(), previous.updatedAt ?? 0, previous.deletedAt ?? 0), updatedBy: writer };
            await db.bookmarks.put(row);
            await markDirty('bookmarks', { ...row });
          } else await db.bookmarks.delete(previous.id);
        }
      }
      requireDataScope(current);
      return { bookmark: existing[0]!, added: false };
    }
    const row: Bookmark = { ...bookmark, updatedAt: Math.max(Date.now(), bookmark.updatedAt ?? 0), updatedBy: writer };
    await db.bookmarks.add(row);
    if (syncing) await markDirty('bookmarks', { ...row });
    requireDataScope(current);
    return { bookmark: row, added: true };
  });
  if (syncing && current() && (toggle || result.added)) nudgeSync();
  return result;
}

export async function addBookmark(bookmark: Bookmark, current = captureDataScope()): Promise<Bookmark> {
  return (await writeBookmarkAt(bookmark, false, current)).bookmark;
}

export async function toggleBookmark(bookmark: Bookmark, current = captureDataScope()): Promise<{ added: boolean }> {
  const { added } = await writeBookmarkAt(bookmark, true, current);
  return { added };
}

/** Mirror a synced setting (learner level, UI lang, reader toggles) into the `settings` table. Written
 *  even when anonymous — so a first login's reconcile carries locally-accumulated settings — but only
 *  marked dirty when signed in (like every other store). Coarse: one row per store, LWW. */
export async function stampSetting(key: string, value: unknown): Promise<void> {
  try {
    const row: SettingRecord = { key, value, updatedAt: Date.now(), updatedBy: await installId() };
    await db.settings.put(row);
    await dirty('settings', row);
  } catch {
    // best-effort — settings sync is non-critical and must never throw into a store setter
  }
}

/** Soft-delete a book (tombstone). Keeps the row so the delete PROPAGATES on sync; per H1 it sets
 *  `deletedAt` but does NOT bump `updatedAt`, so a later genuine re-add can still win the row back.
 *  Reads must filter these out (see reader listBooks). */
/** Same H1 rule as `softDeleteBook`: set `deletedAt` and leave `updatedAt` alone, or the row reads as
 *  edited-after-delete and comes back. A hard delete looked like it worked and did not — the server
 *  still held the row, so the next pull put the card straight back in the queue. */
export async function softDeleteSrsCard(id: string, currentScope = captureDataScope()): Promise<void> {
  await mutateSrsCard(id, (current) => ({
    ...current,
    deletedAt: Math.max(Date.now(), current.updatedAt ?? 0) + 1,
  }), currentScope);
}

export async function softDeleteBook(id: string, owner = captureDataScope()): Promise<void> {
  const writer = await installId();
  const syncing = syncActive();
  await db.transaction('rw', [db.books, db.pending], async () => {
    requireDataScope(owner);
    const current = await db.books.get(id);
    if (!current) return;
    const row: BookRecord = { ...current, deletedAt: Math.max(Date.now(), current.updatedAt ?? 0), updatedBy: writer };
    await db.books.put(row);
    if (syncing) await markDirty('books', { ...row });
    requireDataScope(owner);
  });
  if (syncing && owner()) nudgeSync();
}

/** Soft-delete a bookmark (tombstone) — same H1 semantics as softDeleteBook. Reads filter these out. */
export async function softDeleteBookmark(id: string, owner = captureDataScope()): Promise<void> {
  requireDataScope(owner);
  const writer = await installId();
  const syncing = syncActive();
  await db.transaction('rw', [db.bookmarks, db.pending], async () => {
    requireDataScope(owner);
    const previous = await db.bookmarks.get(id);
    if (!previous || isDeleted(previous)) return;
    requireDataScope(owner);
    const row: Bookmark = { ...previous, deletedAt: Math.max(Date.now(), previous.updatedAt ?? 0), updatedBy: writer };
    await db.bookmarks.put(row);
    if (syncing) await markDirty('bookmarks', { ...row });
    requireDataScope(owner);
  });
  if (syncing && owner()) nudgeSync();
}
