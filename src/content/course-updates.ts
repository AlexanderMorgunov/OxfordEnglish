import { registerPlugin } from '@capacitor/core';
import { create } from 'zustand';
import { telephoningAccessAllowed, usesCourseDownloads, useTelephoningAvailability } from '@/features/games/availability';
import { courseOwner, database, useCourseFiles } from './course-files';
import { activate, finishDelta, GENERAL, parseRelease, planDelta, prepareGeneral, stageFile, type Delta } from './course-delta';
import { fetchBundle, signedMedia } from './private-telephoning';

const network = registerPlugin<{
  status(): Promise<{ wifi: boolean }>;
  read(options: { path: string; hash?: string; wifiOnly?: boolean }): Promise<{ data: string }>;
}>('CourseNetwork');
const wifi = async () => network.status().then(result => result.wifi).catch(() => false);
async function publicFile(path: string, hash?: string, wifiOnly = false) {
  const { data } = await network.read({ path, hash, wifiOnly });
  const type = path.endsWith('.mp3') ? 'audio/mpeg' : path.endsWith('.wav') ? 'audio/wav' :
    path.endsWith('.png') ? 'image/png' : path.endsWith('.jpg') ? 'image/jpeg' :
      path.endsWith('.svg') ? 'image/svg+xml' : 'application/json';
  return new Blob([Uint8Array.from(atob(data), ch => ch.charCodeAt(0))], { type });
}

type Course = 'general' | 'phone';
type Status = { phase: 'idle' | 'checking' | 'current' | 'available' | 'loading' | 'paused' | 'failed' | 'ready';
  delta?: Delta; loaded?: number };
const setting = 'dayenglish.courseUpdates.wifi';
export const useUpdates = create<Record<Course, Status> & { auto: boolean }>(() => ({
  auto: false, general: { phase: 'idle' }, phone: { phase: 'idle' },
}));
const jobs = new Map<Course, { controller: AbortController; auto: boolean }>();
const checked = new Map<Course, number>();
const eligible = (course: Course) => course === 'general' || (useCourseFiles.getState().phase === 'ready' &&
  useTelephoningAvailability.getState().access === 'allowed' && telephoningAccessAllowed());
const show = (course: Course, status: Status) => useUpdates.setState({ [course]: status });

export function pauseUpdate(course: Course) {
  if (jobs.get(course)?.auto) checked.delete(course);
  jobs.get(course)?.controller.abort();
  jobs.delete(course);
  const { phase, delta } = useUpdates.getState()[course];
  if (phase === 'loading' || phase === 'checking') show(course, delta ? { phase: 'paused', delta } : { phase: 'idle' });
}

export async function checkCourse(course: Course, download = false, background = false) {
  if (!usesCourseDownloads() || !eligible(course) || jobs.has(course) || useUpdates.getState()[course].phase === 'ready') return;
  const controller = new AbortController();
  const { signal } = controller;
  const general = course === 'general';
  const owner = general ? GENERAL : courseOwner();
  const job = { controller, auto: false };
  jobs.set(course, job);
  const check = () => {
    signal.throwIfAborted();
    if (!eligible(course) || (!general && owner !== courseOwner())) throw new Error('Access changed');
  };
  const guard = async () => {
    if (job.auto && (!useUpdates.getState().auto || !await wifi())) {
      if (!signal.aborted) pauseUpdate(course);
    }
    check();
  };
  let delta = useUpdates.getState()[course].delta;
  show(course, { phase: 'checking', delta });
  try {
    if (await database.pending.get(owner)) {
      check();
      show(course, { phase: 'ready' });
      return;
    }
    check();
    const raw = general ? await publicFile('updates.json') : await fetchBundle(signal, 'updates');
    const release = parseRelease(JSON.parse(await raw.text()), general);
    const offered = delta;
    delta = await planDelta(owner, release);
    check();
    checked.set(course, Date.now());
    if (!delta.changed.length && !delta.removed.length) {
      show(course, { phase: 'current' });
      return;
    }
    const revised = download && (!offered || delta.bytes > offered.bytes ||
      JSON.stringify(offered.release.files) !== JSON.stringify(release.files));
    if (revised || (!download && !(useUpdates.getState().auto && await wifi()))) {
      check();
      show(course, { phase: 'available', delta });
      return;
    }
    check();
    job.auto = !download;
    let loaded = 0;
    show(course, { phase: 'loading', delta, loaded });
    for (let i = 0; i < delta.missing.length; i += 60) {
      await guard();
      const batch = delta.missing.slice(i, i + 60);
      const urls = general ? {} : await signedMedia(batch.map(f => f.path).filter(path => path !== 'bundle'), signal);
      const worker = async () => {
        while (batch.length) {
          await guard();
          const file = batch.pop();
          if (!file) return;
          let data: Blob;
          if (general) data = await publicFile(file.path, file.hash, job.auto);
          else if (file.path === 'bundle') data = await fetchBundle(signal);
          else {
            const response = await fetch(urls[file.path]!, { credentials: 'omit', cache: 'no-store',
              signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]) });
            if (!response.ok) throw new Error('Missing media');
            data = await response.blob();
          }
          await stageFile(owner, file, data, check);
          check();
          loaded += file.bytes;
          show(course, { phase: 'loading', delta, loaded });
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, batch.length) }, worker));
    }
    await guard();
    await finishDelta(delta, check);
    check();
    show(course, { phase: 'ready' });
  } catch {
    if (signal.aborted) return;
    controller.abort();
    show(course, { phase: background && !delta ? 'idle' : 'failed', delta });
  } finally {
    if (jobs.get(course) === job) jobs.delete(course);
  }
}

function scan(force = false) {
  for (const course of ['general', 'phone'] as const) {
    if (force || Date.now() - (checked.get(course) ?? 0) > 6 * 3600000)
      void checkCourse(course, false, true);
  }
}

export function setAutoUpdates(auto: boolean) {
  try { localStorage.setItem(setting, String(auto)); } catch { /* Session only. */ }
  useUpdates.setState({ auto });
  if (auto) scan(true);
  else for (const [course, job] of jobs) if (job.auto) pauseUpdate(course);
}

export async function initUpdates() {
  if (!usesCourseDownloads()) return;
  try { useUpdates.setState({ auto: localStorage.getItem(setting) === 'true' }); } catch { /* Opt in only. */ }
  await Promise.allSettled([prepareGeneral(), activate(courseOwner())]);
  useCourseFiles.subscribe((next, prev) => {
    if (next.phase === prev.phase) return;
    if (next.phase === 'ready') scan();
    else {
      pauseUpdate('phone');
      checked.delete('phone');
      show('phone', { phase: 'idle' });
    }
  });
  useTelephoningAvailability.subscribe((next, prev) => {
    if (next.access === prev.access) return;
    if (next.access === 'allowed') scan();
    else pauseUpdate('phone');
  });
  const offline = () => { pauseUpdate('general'); pauseUpdate('phone'); };
  const online = () => scan(true);
  window.addEventListener('offline', offline);
  window.addEventListener('dayenglish-network-offline', offline);
  window.addEventListener('online', online);
  window.addEventListener('dayenglish-network-online', online);
  let wasWifi = false;
  window.addEventListener('dayenglish-network-change', async () => {
    const now = await wifi();
    if (!now) {
      for (const [course, job] of jobs) if (job.auto) pauseUpdate(course);
    } else if (!wasWifi && useUpdates.getState().auto) scan(true);
    wasWifi = now;
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scan(); });
  scan();
}
