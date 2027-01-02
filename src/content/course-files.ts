import Dexie, { type Table } from 'dexie';
import { create } from 'zustand';
import { isNativePlatform } from '@/shared/lib/platform';
import { useAccount } from '@/features/account/store';

// Published 1.1.0 bundle and its 1,311 unique media files. Replaced with measured bytes after installation.
export const DOWNLOAD_BYTES = 119213829;
export const COURSE_ID = 'english-for-telephoning';
type FileRow = { key: string; owner: string; data: Blob; hash: string };
type Snapshot = { version: string; revision: number; files?: { path: string; hash: string }[] };
type Install = { snapshot?: Snapshot; owner: string; hash: string; bytes: number; total: number; ready: boolean; removed?: string[] };
export type Pending = { snapshot: Snapshot; owner: string; changed: { path: string; hash: string }[]; removed: string[]; bytes: number; hash: string };
class CourseFiles extends Dexie {
  files!: Table<FileRow, string>;
  pending!: Table<Pending, string>;
  installs!: Table<Install, string>;
  constructor() {
    super('dayenglish-course-files');
    this.version(1).stores({ files: 'key,owner', installs: 'owner' });
    this.version(2).stores({ pending: 'owner' });
  }
}
export const database = new CourseFiles();
type Phase = 'checking' | 'empty' | 'running' | 'paused' | 'ready' | 'error' | 'space' | 'removing';
export const useCourseFiles = create<{ phase: Phase; bytes: number; total: number }>(() => ({
  phase: 'checking', bytes: 0, total: DOWNLOAD_BYTES,
}));
const set = useCourseFiles.setState;
export function courseOwner() {
  const { accountId, status } = useAccount.getState();
  return JSON.stringify([COURSE_ID, status === 'authenticated' ? accountId : 'guest']);
}
export const key = (owner: string, path: string) => owner + '/' + path;
let request: AbortController | undefined;

export async function fingerprint(data: Blob) {
  const hash = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function readFile(path: string, owner: string, signal: AbortSignal) {
  const row = await database.files.get(key(owner, path));
  signal.throwIfAborted();
  if (!row || row.hash !== await fingerprint(row.data) || owner !== courseOwner() || signal.aborted) throw new Error('Course file unavailable');
  return row.data;
}

function begin() {
  request?.abort();
  request = new AbortController();
  return request;
}
export async function inspectFiles() {
  if (!isNativePlatform()) return;
  const { signal } = begin();
  const owner = courseOwner();
  set({ phase: 'checking', bytes: 0, total: DOWNLOAD_BYTES });
  try {
    const info = await database.installs.get(owner);
    if (signal.aborted || owner !== courseOwner()) return;
    set(info ? { bytes: info.bytes, total: info.total, phase: info.ready ? 'ready' : 'paused' } : { phase: 'empty' });
  } catch {
    if (!signal.aborted) set({ phase: 'error' });
  }
}

export function pauseFiles() {
  if (useCourseFiles.getState().phase !== 'running') return;
  request?.abort();
  set({ phase: 'paused' });
}

async function clear(owner: string) {
  await database.transaction('rw', database.files, database.installs, database.pending, async () => {
    await database.pending.delete(owner);
    await database.files.where('owner').anyOf(owner, 'stage:' + owner).delete();
    await database.installs.delete(owner);
  });
}

export async function removeFiles() {
  const { signal } = begin();
  const owner = courseOwner();
  set({ phase: 'removing' });
  try {
    await clear(owner);
    if (!signal.aborted) set({ phase: 'empty', bytes: 0, total: DOWNLOAD_BYTES });
  } catch {
    if (!signal.aborted) set({ phase: 'error' });
  }
}

type Source = {
  bundle: (signal: AbortSignal) => Promise<{ data: Blob; paths: string[]; version?: string }>;
  urls: (paths: string[], signal: AbortSignal) => Promise<Record<string, string>>;
  allowed: () => boolean;
};

export async function installFiles(source: Source) {
  if (!isNativePlatform() || !['empty', 'paused', 'error', 'space'].includes(useCourseFiles.getState().phase)) return;
  const controller = begin();
  const { signal } = controller;
  const owner = courseOwner();
  const check = () => {
    signal.throwIfAborted();
    if (owner !== courseOwner() || !source.allowed()) throw new Error('Course access changed');
  };
  set({ phase: 'running' });
  try {
    check();
    const { data, paths, version } = await source.bundle(signal);
    const hash = await fingerprint(data);
    const previous = await database.installs.get(owner);
    check();
    if (previous && previous.hash !== hash) await clear(owner);
    const existing = new Set(await database.files.where('owner').equals(owner).primaryKeys());
    const missing = [...new Set(paths)].filter(path => !existing.has(key(owner, path)));
    const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
    check();
    let bytes = previous?.hash === hash ? previous.bytes : 0;
    set({ bytes });
    if (estimate?.quota && estimate.quota - (estimate.usage ?? 0) < DOWNLOAD_BYTES - bytes) {
      set({ phase: 'space' });
      return;
    }
    const save = async (path: string, blob: Blob) => {
      const digest = await fingerprint(blob);
      check();
      await database.transaction('rw', database.files, database.installs, async () => {
        check();
        await database.files.put({ owner, key: key(owner, path), data: blob, hash: digest });
        bytes += blob.size;
        await database.installs.put({ owner, hash, bytes, total: DOWNLOAD_BYTES, ready: false });
      });
      check();
      set({ bytes });
    };
    if (!existing.has(key(owner, 'bundle'))) await save('bundle', data);
    for (let start = 0; start < missing.length; start += 80) {
      const batch = missing.slice(start, start + 80);
      const urls = await source.urls(batch, signal);
      check();
      const worker = async () => {
        while (batch.length) {
          check();
          const path = batch.pop();
          if (!path || !urls[path]) throw new Error('Missing asset');
          const response = await fetch(urls[path], {
            credentials: 'omit', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
          });
          if (!response.ok) throw new Error('Course media unavailable');
          const blob = await response.blob();
          if (!blob.size || blob.type.includes('text/html')) throw new Error('Invalid course file');
          await save(path, blob);
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, batch.length) }, worker));
    }
    check();
    await database.installs.put({ owner, hash, bytes, total: bytes, ready: true,
      snapshot: version ? { version, revision: 0 } : undefined });
    if (!signal.aborted && owner === courseOwner()) set({ phase: 'ready', bytes, total: bytes });
  } catch (error) {
    if (signal.aborted) return;
    controller.abort();
    set({ phase: error instanceof Error && error.name === 'QuotaExceededError' ? 'space' : navigator.onLine ? 'error' : 'paused' });
  }
}

export function handleNetworkLoss() {
  const { phase, bytes } = useCourseFiles.getState();
  if (phase === 'error' && bytes > 0) set({ phase: 'paused' });
  else pauseFiles();
}

export function connectCourseFiles() {
  if (!isNativePlatform()) return;
  void inspectFiles();
  useAccount.subscribe((next, prev) => {
    if (next.accountId !== prev.accountId || next.status !== prev.status || next.sessionRevision !== prev.sessionRevision) void inspectFiles();
  });
  window.addEventListener('offline', handleNetworkLoss);
  window.addEventListener('dayenglish-network-offline', handleNetworkLoss);
}
