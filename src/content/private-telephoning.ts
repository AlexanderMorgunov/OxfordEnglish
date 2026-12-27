import { z } from 'zod';
import { API_BASE } from '@/features/account/config';
import { captureAccountSessionOwner, useAccount } from '@/features/account/store';
import { invalidateTelephoningAvailability, telephoningAccessAllowed } from '@/features/games/availability';
import { CourseIndex, Day, PackManifest } from './schema';
import type { LoadedPack } from './loader';
import type { Day as LessonDay } from './schema';

const SecureUrl = z.string().url().refine(value => value.startsWith('https://'));
const Bundle = z.object({ manifest: PackManifest, course: CourseIndex, days: z.array(Day) });
const MediaUrls = z.object({ urls: z.record(z.string(), SecureUrl) });

async function privateRequest(path: string, signal: AbortSignal, body?: object) {
  const ownsSession = captureAccountSessionOwner();
  const token = await useAccount.getState().getAccessToken();
  if (!ownsSession() || !telephoningAccessAllowed() || (useAccount.getState().status === 'authenticated' && !token)) throw new Error('Course access unavailable');
  const response = await fetch(`${API_BASE}/v1/telephoning/${path}`, {
    method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!ownsSession() || !telephoningAccessAllowed()) throw new Error('Course access changed');
  if (response.status === 403 || response.status === 401) invalidateTelephoningAvailability();
  if (!response.ok) throw new Error('Private course request failed');
  const data: unknown = await response.json();
  if (!ownsSession() || !telephoningAccessAllowed()) throw new Error('Course access changed');
  return data;
}

export async function loadPrivateTelephoningPack(signal: AbortSignal): Promise<LoadedPack> {
  const ownsSession = captureAccountSessionOwner();
  const { url } = z.object({ url: SecureUrl }).parse(await privateRequest('pack', signal));
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]), cache: 'no-store', credentials: 'omit' });
  if (!response.ok) throw new Error('Course content unavailable');
  const bundle = Bundle.parse(await response.json());
  if (!ownsSession() || !telephoningAccessAllowed()) throw new Error('Course access changed');
  if (bundle.course.id !== 'english-for-telephoning' || bundle.manifest.id !== 'english-for-telephoning') throw new Error('Unexpected course pack');
  const days = new Map(bundle.days.map(day => [day.id, day]));
  const units = bundle.course.units.map(unit => ({ ...unit, days: unit.dayIds.map(id => {
    const day = days.get(id);
    if (!day) throw new Error(`Missing course day ${id}`);
    return day;
  }) }));
  return { manifest: bundle.manifest, course: bundle.course, units, days, grammar: [] };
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

export async function loadTelephoningMediaPaths(paths: string[], signal: AbortSignal): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { urls } = MediaUrls.parse(await privateRequest('media', signal, { paths }));
  if (paths.some(path => !urls[path])) throw new Error('Missing course media');
  return urls;
}

export function loadTelephoningMedia(day: LessonDay, signal: AbortSignal): Promise<Record<string, string>> {
  return loadTelephoningMediaPaths(telephoningMediaPaths(day), signal);
}
