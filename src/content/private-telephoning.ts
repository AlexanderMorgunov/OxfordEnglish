import { courseOwner, installFiles, readFile } from './course-files';
import { isNativePlatform } from '@/shared/lib/platform';
import { z } from 'zod';
import { API_BASE } from '@/features/account/config';
import { captureAccountSessionOwner, useAccount } from '@/features/account/store';
import { invalidateTelephoningAvailability, refreshGameAvailability, telephoningAccessAllowed, useTelephoningAvailability } from '@/features/games/availability';
import { CourseIndex, Day, PackManifest } from './schema';
import type { LoadedPack } from './loader';
import type { Day as LessonDay } from './schema';

const SecureUrl = z.string().url().refine(value => value.startsWith('https://'));
const Bundle = z.object({ manifest: PackManifest, course: CourseIndex, days: z.array(Day) });
const MediaUrls = z.object({ urls: z.record(z.string(), SecureUrl) });

async function ensureAccess(ownsSession: () => boolean, signal: AbortSignal) {
  signal.throwIfAborted();
  if (ownsSession() && !telephoningAccessAllowed() && useTelephoningAvailability.getState().access === 'suspended') {
    await refreshGameAvailability();
  }
  signal.throwIfAborted();
  if (!ownsSession() || !telephoningAccessAllowed()) throw new Error('Course access changed');
}

async function privateRequest(path: string, signal: AbortSignal, body?: object) {
  const ownsSession = captureAccountSessionOwner();
  const token = await useAccount.getState().getAccessToken();
  await ensureAccess(ownsSession, signal);
  if (useAccount.getState().status === 'authenticated' && !token) throw new Error('Course access unavailable');
  const response = await fetch(`${API_BASE}/v1/telephoning/${path}`, {
    method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!ownsSession() || signal.aborted) throw new Error('Course access changed');
  if (response.status === 403 || response.status === 401) invalidateTelephoningAvailability();
  if (!response.ok) throw new Error('Private course request failed');
  const data: unknown = await response.json();
  await ensureAccess(ownsSession, signal);
  return data;
}

export async function fetchBundle(signal: AbortSignal, endpoint: 'pack' | 'updates' = 'pack') {
  const ownsSession = captureAccountSessionOwner();
  const { url } = z.object({ url: SecureUrl }).parse(await privateRequest(endpoint, signal));
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]), cache: 'no-store', credentials: 'omit' });
  if (!response.ok) throw new Error('Course content unavailable');
  const data = await response.blob();
  await ensureAccess(ownsSession, signal);
  return data;
}

export async function parseBundle(data: Blob): Promise<LoadedPack> {
  const bundle = Bundle.parse(JSON.parse(await data.text()));
  if (bundle.course.id !== 'english-for-telephoning' || bundle.manifest.id !== 'english-for-telephoning') throw new Error('Unexpected course pack');
  const days = new Map(bundle.days.map(day => [day.id, day]));
  const units = bundle.course.units.map(unit => ({ ...unit, days: unit.dayIds.map(id => {
    const day = days.get(id);
    if (!day) throw new Error(`Missing course day ${id}`);
    return day;
  }) }));
  return { manifest: bundle.manifest, course: bundle.course, units, days, grammar: [] };
}

export async function loadPrivateTelephoningPack(signal: AbortSignal): Promise<LoadedPack> {
  const owns = captureAccountSessionOwner();
  const data = isNativePlatform() ? await readFile('bundle', courseOwner(), signal) : await fetchBundle(signal);
  const pack = await parseBundle(data);
  await ensureAccess(owns, signal);
  return pack;
}

export function downloadTelephoning() {
  const owns = captureAccountSessionOwner();
  return installFiles({
    allowed: () => owns() && telephoningAccessAllowed(),
    bundle: async signal => {
      const data = await fetchBundle(signal);
      const pack = await parseBundle(data);
      return { data, version: pack.manifest.version, paths: [...pack.days.values()].flatMap(telephoningMediaPaths) };
    },
    urls: signedMedia,
  });
}

export function telephoningMediaPaths(day: LessonDay): string[] {
  const paths = new Set<string>();
  function collect(value: unknown) {
    if (!value || typeof value !== 'object') return;
    if ('src' in value && typeof value.src === 'string' && value.src.startsWith('media/')) paths.add(value.src);
    Object.values(value).forEach(collect);
  }
  collect(day);
  return [...paths];
}

export async function signedMedia(paths: string[], signal: AbortSignal): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { urls } = MediaUrls.parse(await privateRequest('media', signal, { paths }));
  if (paths.some(path => !urls[path])) throw new Error('Missing course media');
  return urls;
}

export async function loadTelephoningMediaPaths(paths: string[], signal: AbortSignal): Promise<Record<string, string>> {
  if (!isNativePlatform()) return signedMedia(paths, signal);
  const owns = captureAccountSessionOwner();
  const owner = courseOwner();
  const files = await Promise.all(paths.map(path => readFile(path, owner, signal)));
  await ensureAccess(owns, signal);
  const urls = files.map(file => URL.createObjectURL(file));
  signal.addEventListener('abort', () => urls.forEach(url => URL.revokeObjectURL(url)), { once: true });
  return Object.fromEntries(urls.map((url, index) => [paths[index], url]));
}

export function loadTelephoningMedia(day: LessonDay, signal: AbortSignal): Promise<Record<string, string>> {
  return loadTelephoningMediaPaths(telephoningMediaPaths(day), signal);
}
